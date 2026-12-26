import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { getEnv, isDatabaseConfigured } from "@/platform/env";
import { logger, newRequestId } from "@/platform/logger";
import { clientRefFrom } from "@/platform/client-ref";
import { checkRateLimit, rateLimitRules } from "@/platform/rate-limit";
import { defaultMessages, fail, failWithDefault, ok, type ErrorCode, type Result } from "@/platform/result";
import { openObject, putObject, readObject, removeObjects } from "@/platform/storage";
import { runGate, type GateFiles } from "./gate";
import { InspectionError, inspect, parseCaptions } from "./inspect";
import { batchSchema, manifestSchema, type Manifest } from "./manifest";
import {
  claimJob,
  completeSubmission,
  expireSubmissions,
  fileSlot,
  finishJob,
  IntakeError,
  markStored,
  mediaObject,
  openBatch,
  runPublisher,
  submissionStatus,
  viewerMayReadMedia,
  whoami,
  type ClaimedJob,
} from "./repository";
import type { BatchItemResult, SubmissionStatus } from "./types";

/**
 * The producer interface, the checking job and media delivery.
 *
 * Producer requests follow the same order as every other mutation: rate limit,
 * authenticate, validate, authorise, execute, record, uniform result. The
 * caller is a credential rather than a signed-in person, which is the only
 * reason this is not a server action.
 */

const sha256 = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");

const statusFor: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  VALIDATION: 422,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UNAVAILABLE: 503,
};

function respond<T>(result: Result<T>, requestId: string): Response {
  const headers: Record<string, string> = { "cache-control": "no-store", "x-request-id": requestId };
  if (!result.ok && result.error.retryAfterSeconds) headers["retry-after"] = String(result.error.retryAfterSeconds);
  if (!result.ok && result.error.code === "UNAUTHENTICATED") headers["www-authenticate"] = "Bearer";
  return Response.json(result, { status: result.ok ? 200 : statusFor[result.error.code], headers });
}

async function producerRequest<T>(
  name: string,
  request: Request,
  handler: (token: string) => Promise<Result<T>>,
): Promise<Response> {
  const requestId = newRequestId();
  const startedAt = Date.now();
  const base = { event: "intake", route: name, requestId };
  let result: Result<T>;
  try {
    if (!isDatabaseConfigured()) return respond(failWithDefault("UNAVAILABLE"), requestId);

    const token = /^Bearer (vsi_[0-9a-f]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1];
    const client = clientRefFrom(request.headers.get("x-forwarded-for"), getEnv().TRUSTED_PROXY_HOPS);
    for (const [bucket, subject, rule] of [
      ["intake.client", client, rateLimitRules.intakePerClient],
      ["intake.credential", token ? sha256(token) : client, rateLimitRules.intakePerCredential],
    ] as const) {
      const decision = await checkRateLimit(bucket, subject, rule);
      if (!decision.allowed) {
        logger.warn({ ...base, outcome: "rate_limited" });
        return respond(failWithDefault("RATE_LIMITED", { retryAfterSeconds: decision.retryAfterSeconds }), requestId);
      }
    }

    result = token
      ? await handler(token)
      : fail("UNAUTHENTICATED", "Send your producer credential as a bearer token.");
  } catch (error) {
    if (error instanceof IntakeError && error.code === "UNAUTHENTICATED") {
      result = fail("UNAUTHENTICATED", "This credential is not valid. It may have expired or been revoked.");
    } else if (error instanceof IntakeError && error.code === "CLOSED") {
      result = fail("UNAVAILABLE", "Intake is switched off. Nothing was accepted.");
    } else if (error instanceof IntakeError && error.code === "CONFLICT") {
      result = fail("CONFLICT", error.message);
    } else {
      logger.error({ ...base, outcome: "exception", message: error instanceof Error ? error.message : "unknown" });
      result = failWithDefault("UNAVAILABLE");
    }
  }
  logger.info({
    ...base,
    outcome: result.ok ? "ok" : "error",
    ...(result.ok ? {} : { code: result.error.code }),
    durationMs: Date.now() - startedAt,
  });
  return respond(result, requestId);
}

/** Reads a body, stopping as soon as it is larger than it may be. */
async function readBody(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get("content-length") ?? 0) > limit) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (request.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return all;
}

function fieldErrors(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of issues) fields[issue.path.map(String).join(".") || "_"] ??= issue.message;
  return fields;
}

// -------------------------------------------------------------- routes --

export function handleOpenBatch(request: Request): Promise<Response> {
  return producerRequest<{ batchId: string | null; items: BatchItemResult[] }>("intake.openBatch", request, async (token) => {
    // Recognised before the body is read, so a stranger learns nothing.
    await whoami(token);
    const body = await readBody(request, 2 * 1024 * 1024);
    if (!body) return fail("VALIDATION", "A batch of manifests may be up to 2 MB.");
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
    } catch {
      return fail("VALIDATION", "The body is not valid JSON.");
    }
    const batch = batchSchema.safeParse(raw);
    if (!batch.success) return failWithDefault("VALIDATION", { fields: fieldErrors(batch.error.issues) });

    const results: Array<BatchItemResult | null> = [];
    const good: Array<{ manifest: Manifest; manifestSha256: string }> = [];
    for (const item of batch.data.items) {
      const parsed = manifestSchema.safeParse(item);
      if (parsed.success) {
        // The stored manifest is the parsed one, so its hash has one spelling.
        good.push({ manifest: parsed.data, manifestSha256: sha256(JSON.stringify(parsed.data)) });
        results.push(null);
      } else {
        const id = (item as { content_id?: unknown } | null)?.content_id;
        results.push({
          contentId: typeof id === "string" ? id.slice(0, 90) : null,
          state: "refused",
          reason: "The manifest is not complete or not valid.",
          fields: fieldErrors(parsed.error.issues),
        });
      }
    }
    if (good.length === 0) return ok({ batchId: null, items: results as BatchItemResult[] });

    const opened = await openBatch(token, batch.data.idempotency_key, sha256(JSON.stringify(good.map((g) => g.manifestSha256))), good);
    const queue = [...opened.items];
    return ok({ batchId: opened.batchId, items: results.map((result) => result ?? (queue.shift() as SubmissionStatus)) });
  });
}

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function handleUpload(request: Request, submissionId: string, role: string): Promise<Response> {
  return producerRequest("intake.upload", request, async (token) => {
    const slot = uuid.test(submissionId) ? await fileSlot(token, submissionId, role) : null;
    if (!slot) return fail("NOT_FOUND", "This submission has no such file.");
    if (slot.stored) return ok({ role, stored: true });
    if (!slot.open) return fail("CONFLICT", "This submission is no longer receiving files.");

    const bytes = await readBody(request, slot.bytes);
    if (!bytes || bytes.byteLength !== slot.bytes) {
      return fail("VALIDATION", `The manifest says this file is ${slot.bytes} bytes.`);
    }
    if (sha256(bytes) !== slot.sha256) return fail("VALIDATION", "The SHA-256 does not match the manifest.");
    // Refused here rather than stored: a renamed file never enters the bucket.
    try {
      if (role === "captions") parseCaptions(bytes);
      else if (inspect(bytes).mime !== slot.mime) throw new InspectionError(`it is not really ${slot.mime}`);
    } catch (error) {
      if (!(error instanceof InspectionError)) throw error;
      return fail("VALIDATION", `This file was refused: ${error.message}.`);
    }

    await putObject(slot.storageKey, bytes, role === "captions" ? "text/vtt" : slot.mime);
    await markStored(token, submissionId, role);
    return ok({ role, stored: true });
  });
}

export function handleComplete(request: Request, submissionId: string): Promise<Response> {
  return producerRequest("intake.complete", request, async (token) => {
    const status = uuid.test(submissionId) ? await completeSubmission(token, submissionId) : null;
    return status ? ok(status) : failWithDefault("NOT_FOUND");
  });
}

export function handleStatus(request: Request, submissionId: string | null): Promise<Response> {
  return producerRequest<SubmissionStatus | { submissions: SubmissionStatus[] }>("intake.status", request, async (token) => {
    if (submissionId === null) return ok({ submissions: await submissionStatus(token, null) });
    const [status] = uuid.test(submissionId) ? await submissionStatus(token, submissionId) : [];
    return status ? ok(status) : failWithDefault("NOT_FOUND");
  });
}

// ----------------------------------------------------------------- job --

async function check(job: ClaimedJob): Promise<string> {
  try {
    const files: GateFiles = {};
    for (const [role, file] of Object.entries(job.files) as Array<[keyof GateFiles, { storageKey: string }]>) {
      const bytes = await readObject(file.storageKey);
      files[role] = { bytes, sha256: sha256(bytes) };
    }
    const { report, highImpact, measured } = runGate(manifestSchema.parse(job.manifest), files, job.otherTitles);
    return await finishJob(job, report.verdict === "review" ? "accept" : "quarantine", { report, highImpact, measured });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    logger.error({ event: "intake_job_failed", submission: job.submissionId, attempt: job.attempt, message });
    return finishJob(job, "retry", { error: message.slice(0, 300) });
  }
}

/**
 * One turn of the scheduled job: check what is waiting, clear what has run out
 * of time, then let the publisher release what an administrator has approved.
 */
export async function handleTick(request: Request): Promise<Response> {
  const secret = getEnv().INTAKE_WORKER_SECRET;
  const given = request.headers.get("authorization") ?? "";
  const matches =
    secret !== undefined && timingSafeEqual(Buffer.from(sha256(given), "hex"), Buffer.from(sha256(`Bearer ${secret}`), "hex"));
  if (!matches || !isDatabaseConfigured()) return new Response(null, { status: 404 });

  const requestId = newRequestId();
  try {
    const checked: Array<{ contentId: string; state: string }> = [];
    const stopAt = Date.now() + 45_000;
    while (checked.length < 20 && Date.now() < stopAt) {
      const job = await claimJob();
      if (!job) break;
      checked.push({ contentId: job.manifest.content_id, state: await check(job) });
    }
    const expired = await expireSubmissions();
    // Left-over private files cost a little space; they must not stop a release.
    await removeObjects(expired).catch((error: unknown) =>
      logger.error({ event: "intake_cleanup_failed", requestId, files: expired.length, message: error instanceof Error ? error.message : "unknown" }),
    );
    const publisher = await runPublisher();
    logger.info({ event: "intake_tick", requestId, checked: checked.length, expired: expired.length, published: publisher.items.length });
    return respond(ok({ checked, expiredFiles: expired.length, publisher }), requestId);
  } catch (error) {
    logger.error({ event: "intake_tick_failed", requestId, message: error instanceof Error ? error.message : "unknown" });
    return respond({ ok: false, error: { code: "UNAVAILABLE", message: defaultMessages.UNAVAILABLE } }, requestId);
  }
}

// --------------------------------------------------------------- media --

/**
 * One file of one piece of media. The database decides whether this viewer may
 * have it, on every request, so a withdrawal takes effect immediately: the
 * browser may keep a copy but has to ask before using it again.
 */
export async function handleMedia(request: Request, id: string, asset: string): Promise<Response> {
  const missing = () => new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  if (!isDatabaseConfigured() || !uuid.test(id) || !["file", "captions", "poster"].includes(asset)) return missing();

  try {
    if (!(await viewerMayReadMedia(id))) return missing();
    const found = await mediaObject(id, asset as "file" | "captions" | "poster");
    if (!found) return missing();

    const etag = `"${found.sha256}"`;
    const headers: Record<string, string> = {
      "content-type": found.mime,
      "content-disposition": "inline",
      "cache-control": "private, no-cache",
      vary: "Cookie",
      etag,
      "accept-ranges": "bytes",
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
    };
    if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });

    const wanted = request.headers.get("range");
    const condition = request.headers.get("if-range");
    const range = wanted && /^bytes=\d*-\d*$/.test(wanted) && (!condition || condition === etag) ? wanted : null;
    const object = await openObject(found.key, range, request.signal);
    if (object.contentLength) headers["content-length"] = object.contentLength;
    if (object.contentRange) headers["content-range"] = object.contentRange;
    return new Response(object.body, { status: object.status, headers });
  } catch (error) {
    if (!request.signal.aborted) {
      logger.error({ event: "media_failed", message: error instanceof Error ? error.message : "unknown" });
    }
    return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
