import type { ZodType } from "zod";
import { failWithDefault, ok, type ErrorCode, type Result } from "@/platform/result";
import { logger, newRequestId, userRef } from "@/platform/logger";
import { currentClientRef } from "@/platform/client-ref";
import { checkRateLimit, type RateLimitRule, type RateLimitStore } from "@/platform/rate-limit";
import type { Role, Viewer } from "@/platform/auth/types";

/**
 * The one pipeline every mutation goes through, so no step can be forgotten:
 *
 *   rate limit -> authenticate -> validate -> authorise -> execute -> record -> respond
 *
 * docs/VSHARES_ARCHITECTURE.md section 4.
 */

export type Access =
  | "public" // no session required
  | "viewer" // any account, including a guest
  | "account" // a registered (non-guest) account
  | Role; // moderator or admin

export type ActionContext = {
  requestId: string;
  viewer: Viewer | null;
};

export type ActionDefinition<Input, Output> = {
  /** Stable name used for logs, rate-limit buckets and audit entries. */
  name: string;
  access: Access;
  input: ZodType<Input>;
  /** Per account, or per network address for a signed-out caller. */
  rateLimit?: RateLimitRule;
  /** A second limit on something in the input, such as an address being emailed. */
  inputLimit?: { rule: RateLimitRule; key: (input: Input) => string };
  handler: (input: Input, context: ActionContext) => Promise<Result<Output>>;
};

/**
 * How the pipeline learns who is calling. The authentication adapter
 * registers itself here in Milestone 2; until then nothing is authenticated
 * and actions that require an account correctly refuse.
 */
type ViewerResolver = () => Promise<Viewer | null>;

/**
 * The default resolver loads the authentication adapter on first use. The
 * import is deferred so that unit tests, which register their own resolver,
 * never pull server-only code into a plain Node environment.
 */
let resolveViewer: ViewerResolver = async () => {
  const { getViewer } = await import("@/platform/auth/provider");
  return getViewer();
};

export function setViewerResolver(resolver: ViewerResolver): void {
  resolveViewer = resolver;
}

/**
 * What rate limiting depends on. Set here and only here: an action is called
 * over the network, so every argument it accepts is the caller's to choose,
 * and a caller who chose the clock or their own identity would have no limit.
 */
type LimitContext = { clientRef: () => Promise<string>; store?: RateLimitStore; nowMs?: () => number };

let limits: LimitContext = { clientRef: currentClientRef };

export function setLimitContext(context: LimitContext): void {
  limits = context;
}

function meetsAccess(access: Access, viewer: Viewer | null): ErrorCode | null {
  if (access === "public") {
    return null;
  }

  if (!viewer) {
    return "UNAUTHENTICATED";
  }

  if (access === "viewer") {
    return null;
  }

  if (access === "account") {
    return viewer.isGuest ? "FORBIDDEN" : null;
  }

  // A role-gated action. An admin is a superset of a moderator, so an admin
  // satisfies a "moderator" requirement — the same rule the database enforces
  // through app.is_staff() (= has_role('moderator') or has_role('admin')).
  // Without this, an admin is denied the moderation queue and other
  // moderator-gated actions while a moderator is allowed. A "moderator" never
  // satisfies an "admin" requirement.
  if (viewer.isGuest) {
    return "FORBIDDEN";
  }

  if (!viewer.roles.includes(access) && !viewer.roles.includes("admin")) {
    return "FORBIDDEN";
  }

  return null;
}

export function defineAction<Input, Output>(definition: ActionDefinition<Input, Output>) {
  return async function run(rawInput: unknown): Promise<Result<Output>> {
    const requestId = newRequestId();
    const startedAt = Date.now();
    const base = { event: "action", route: definition.name, requestId };

    try {
      const viewer = await resolveViewer();
      const check = (bucket: string, subject: string, rule: RateLimitRule) =>
        checkRateLimit(bucket, subject, rule, { store: limits.store, nowMs: limits.nowMs?.() });

      // 1. Rate limit.
      if (definition.rateLimit) {
        const subject = viewer?.userId ?? (await limits.clientRef());
        const decision = await check(definition.name, subject, definition.rateLimit);

        if (!decision.allowed) {
          logger.warn({ ...base, outcome: "rate_limited" });
          return failWithDefault("RATE_LIMITED", { retryAfterSeconds: decision.retryAfterSeconds });
        }
      }

      // 2 and 4. Authenticate and authorise. Validation sits between them so a
      // caller without access learns nothing about the expected input shape.
      const accessFailure = meetsAccess(definition.access, viewer);

      if (accessFailure) {
        logger.warn({ ...base, outcome: "denied", code: accessFailure });
        return failWithDefault(accessFailure);
      }

      // 3. Validate.
      const parsed = definition.input.safeParse(rawInput);

      if (!parsed.success) {
        const fields: Record<string, string> = {};

        for (const issue of parsed.error.issues) {
          const key = issue.path.join(".") || "_";
          fields[key] ??= issue.message;
        }

        logger.info({ ...base, outcome: "invalid" });
        return failWithDefault("VALIDATION", { fields });
      }

      if (definition.inputLimit) {
        const { rule, key } = definition.inputLimit;
        const decision = await check(`${definition.name}.input`, key(parsed.data), rule);

        if (!decision.allowed) {
          logger.warn({ ...base, outcome: "rate_limited" });
          return failWithDefault("RATE_LIMITED", { retryAfterSeconds: decision.retryAfterSeconds });
        }
      }

      // 5. Execute.
      const context: ActionContext = { requestId, viewer };
      const result = await definition.handler(parsed.data, context);

      // 6 and 7. Record and respond.
      logger.info({
        ...base,
        ...(viewer ? { userRef: userRef(viewer.userId) } : {}),
        outcome: result.ok ? "ok" : "error",
        ...(result.ok ? {} : { code: result.error.code }),
        durationMs: Date.now() - startedAt,
      });

      return result;
    } catch (error) {
      // Internal detail is logged, never returned.
      logger.error({
        ...base,
        outcome: "exception",
        durationMs: Date.now() - startedAt,
        message: error instanceof Error ? error.message : "unknown error",
      });

      return failWithDefault("UNAVAILABLE");
    }
  };
}

export { ok };
