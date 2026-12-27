"use server";

import { z } from "zod";
import { defineAction } from "@/platform/action";
import { rateLimitRules } from "@/platform/rate-limit";
import { fail, failWithDefault, ok, type Result } from "@/platform/result";
import { callAsViewer } from "./repository";

/**
 * What people do with originals. Each step is checked here and again inside
 * the database function it calls, which also writes the audit entry.
 */

const rateLimit = rateLimitRules.staffWritePerUser;
const id = z.uuid();
const reason = z.string().trim().min(3).max(500);

async function call<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const result = await callAsViewer<T>(name, args);
  if ("data" in result) return ok(result.data);
  if (result.error.startsWith("conflict: ")) return fail("CONFLICT", result.error.slice(10));
  if (/access required|not linked/.test(result.error)) return failWithDefault("FORBIDDEN");
  if (/duplicate key|only a quarantined|not a first-party/.test(result.error)) return failWithDefault("CONFLICT");
  return failWithDefault("UNAVAILABLE");
}

/** A one-hour credential for the signed-in producer's own browser. */
export const openStudioSession = defineAction({
  name: "originals.openStudioSession",
  access: "account",
  input: z.strictObject({}),
  rateLimit: rateLimitRules.interactionPerUser,
  handler: () => call<string>("open_studio_session", {}),
});

export const retrySubmission = defineAction({
  name: "originals.retrySubmission",
  access: "moderator",
  input: z.strictObject({ submissionId: id }),
  rateLimit,
  handler: (input) => call<null>("retry_submission", { p_submission_id: input.submissionId }),
});

export const withdrawOriginal = defineAction({
  name: "originals.withdraw",
  access: "moderator",
  input: z.strictObject({ contentId: id, reason, revokeMedia: z.boolean() }),
  rateLimit,
  handler: (input) =>
    call<null>("withdraw_original", {
      p_content_id: input.contentId,
      p_reason: input.reason,
      p_revoke_media: input.revokeMedia,
    }),
});

export const setReleaseControls = defineAction({
  name: "originals.setReleaseControls",
  access: "admin",
  input: z.strictObject({ intakeEnabled: z.boolean(), publisherEnabled: z.boolean(), emergencyStop: z.boolean() }),
  rateLimit,
  handler: (input) =>
    call<null>("set_release_controls", {
      p_intake_enabled: input.intakeEnabled,
      p_publisher_enabled: input.publisherEnabled,
      p_emergency_stop: input.emergencyStop,
    }),
});

export const approveRelease = defineAction({
  name: "originals.approveRelease",
  access: "admin",
  input: z.strictObject({ contentId: id, versionId: id, sha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  rateLimit,
  handler: (input) =>
    call<string>("approve_release", {
      p_content_id: input.contentId,
      p_content_version_id: input.versionId,
      p_media_sha256: input.sha256,
    }),
});

export const cancelRelease = defineAction({
  name: "originals.cancelRelease",
  access: "admin",
  input: z.strictObject({ contentId: id }),
  rateLimit,
  handler: (input) => call<null>("cancel_release", { p_content_id: input.contentId }),
});

export const issueCredential = defineAction({
  name: "originals.issueCredential",
  access: "admin",
  input: z.strictObject({ producerId: id, label: z.string().trim().min(2).max(80), days: z.int().min(1).max(90) }),
  rateLimit,
  handler: (input) =>
    call<string>("issue_producer_credential", { p_producer_id: input.producerId, p_label: input.label, p_days: input.days }),
});

export const revokeCredential = defineAction({
  name: "originals.revokeCredential",
  access: "admin",
  input: z.strictObject({ credentialId: id }),
  rateLimit,
  handler: (input) => call<null>("revoke_producer_credential", { p_credential_id: input.credentialId }),
});

/** Creates a producer. `linkToMe` ties it to the signed-in administrator's own account. */
export const createProducer = defineAction({
  name: "originals.createProducer",
  access: "admin",
  input: z.strictObject({
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).min(2).max(40),
    displayName: z.string().trim().min(2).max(80),
    linkToMe: z.boolean(),
  }),
  rateLimit,
  handler: (input, context) =>
    call<string>("upsert_producer", {
      p_slug: input.slug,
      p_display_name: input.displayName,
      p_user_id: input.linkToMe ? (context.viewer?.userId ?? null) : null,
    }),
});
