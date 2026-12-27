import { z } from "zod";

/**
 * Environment configuration.
 *
 * Validated once, at the point of first use, against an explicit schema. The
 * application never falls back to demo data or guesses a value: a malformed
 * variable is a startup failure with a readable message.
 *
 * Database variables are optional at this milestone because no feature reads
 * the database yet. They are required through `requireDatabaseEnv()` wherever
 * a database client is created, and they become mandatory at boot in
 * Milestone 2. docs/VSHARES_ARCHITECTURE.md section 8.
 */

/**
 * A URL that a browser can actually fetch. `new URL()` accepts things like
 * "localhost:54321" as a valid URL with scheme "localhost:", so the protocol
 * is checked explicitly.
 */
const httpUrl = z
  .string()
  .url()
  .refine(
    (value) => {
      try {
        const { protocol } = new URL(value);
        return protocol === "http:" || protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "must be an http or https URL" },
  );

const booleanish = z
  .enum(["true", "false", "1", "0", ""])
  .transform((value) => value === "true" || value === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_SITE_URL: httpUrl.default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: httpUrl.optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
  DEV_TOOLS_ENABLED: booleanish.optional(),
  /** Private bucket holding our own media. */
  MEDIA_BUCKET: z.string().regex(/^[a-z0-9-]{3,60}$/).default("vshares-originals"),
  /** Lets the scheduler run the checking job and the publisher. Unset: the endpoint does not exist. */
  INTAKE_WORKER_SECRET: z.string().min(32).optional(),
  /** Proxies of ours in front of the app, so a visitor cannot choose their own address. */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(1).max(5).default(1),
  /** A password in front of the whole site, for staging. A site with a public address has to say which it is. */
  ACCESS_GATE: z.enum(["off", "password"]).optional(),
  ACCESS_GATE_PASSWORD: z.string().min(20).max(200).optional(),
  /** A check for people when a guest account or sign-in link is asked for. Off until a provider is chosen. */
  BOT_PROTECTION: z.enum(["off", "turnstile", "hcaptcha"]).default("off"),
  BOT_PROTECTION_SITE_KEY: z.string().min(10).max(200).optional(),
  /** A hosted AI model that drafts explanations for staff to review. Off: the product does not need one. */
  AI_PROVIDER: z.enum(["off", "mock", "anthropic"]).default("off"),
  AI_MODEL: z.enum(["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"]).default("claude-opus-5-6"),
  /** The most all servers together may spend in a UTC day. Zero allows nothing. */
  AI_DAILY_BUDGET_USD: z.coerce.number().min(0).max(100).default(0),
  ANTHROPIC_API_KEY: z.string().min(20).optional(),
});

export type Env = z.infer<typeof schema>;

/** Any source of raw variables: `process.env`, or a plain object in tests. */
export type EnvSource = Record<string, string | undefined>;

/** Treats empty strings as absent, so a blank line in a template is not a value. */
function readRawEnv(source: EnvSource): Record<string, string> {
  const keys = Object.keys(schema.shape);
  const raw: Record<string, string> = {};

  for (const key of keys) {
    const value = source[key];

    if (typeof value === "string" && value.trim() !== "") {
      raw[key] = value;
    }
  }

  return raw;
}

export function parseEnv(source: EnvSource): Env {
  const result = schema.safeParse(readRawEnv(source));

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");

    throw new Error(
      `Invalid environment configuration. Fix these variables (see .env.example):\n${details}`,
    );
  }

  if (result.data.BOT_PROTECTION !== "off" && !result.data.BOT_PROTECTION_SITE_KEY) {
    throw new Error("BOT_PROTECTION is on but BOT_PROTECTION_SITE_KEY is missing.");
  }

  const { ACCESS_GATE, ACCESS_GATE_PASSWORD, NEXT_PUBLIC_SITE_URL } = result.data;
  if (ACCESS_GATE === "password" && !ACCESS_GATE_PASSWORD) {
    throw new Error("ACCESS_GATE is password but ACCESS_GATE_PASSWORD is missing.");
  }
  // Forgetting the gate must stop the site, not open it.
  if (ACCESS_GATE === undefined && !["localhost", "127.0.0.1"].includes(new URL(NEXT_PUBLIC_SITE_URL).hostname)) {
    throw new Error("Set ACCESS_GATE to password (staging) or off (open to everyone) for a site with a public address.");
  }

  const { AI_PROVIDER, AI_DAILY_BUDGET_USD, ANTHROPIC_API_KEY, NODE_ENV } = result.data;
  if (AI_PROVIDER === "mock" && NODE_ENV === "production") {
    throw new Error("AI_PROVIDER=mock is for tests. Use off in production.");
  }
  if (AI_PROVIDER === "anthropic" && (!ANTHROPIC_API_KEY || AI_DAILY_BUDGET_USD === 0)) {
    throw new Error("AI_PROVIDER is anthropic but ANTHROPIC_API_KEY or a daily budget in AI_DAILY_BUDGET_USD is missing.");
  }

  return result.data;
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

/** For tests only: forget the memoised value. */
export function resetEnvCache(): void {
  cached = undefined;
}

export type DatabaseEnv = {
  url: string;
  anonKey: string;
};

/**
 * Database configuration, or a clear failure. Called by the database clients,
 * never by feature code, so a missing variable surfaces at the boundary that
 * needs it rather than as a confusing downstream error.
 */
export function requireDatabaseEnv(): DatabaseEnv {
  const env = getEnv();

  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error(
      "Database configuration is missing. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY " +
        "(run `npm run db:start` for local values). See .env.example.",
    );
  }

  return {
    url: env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

export function requireServiceRoleKey(): string {
  const env = getEnv();

  if (!env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is required for this operation but is not set.");
  }

  return env.SUPABASE_SERVICE_ROLE_KEY;
}

/**
 * Whether the database and auth service are configured.
 *
 * Used to show an honest "unavailable" state rather than a crash, and to
 * mark the environment as not ready. It is never used to substitute demo
 * data for real data.
 */
export function isDatabaseConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export function isProduction(): boolean {
  return getEnv().NODE_ENV === "production";
}

/** The component gallery and other developer routes are never served in production. */
export function areDevToolsEnabled(): boolean {
  const env = getEnv();
  return env.DEV_TOOLS_ENABLED ?? env.NODE_ENV !== "production";
}
