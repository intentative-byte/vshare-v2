import { getEnv, type Env } from "@/platform/env";

/**
 * An optional check that a visitor is a person, asked for only when somebody
 * creates a guest account or requests a sign-in link.
 *
 * Off until the owner chooses a provider. The auth service verifies the token
 * itself with a secret this application never holds, so skipping the widget
 * gains nothing: without a valid token the account is not created.
 */
export type BotCheck = { provider: "turnstile" | "hcaptcha"; siteKey: string };

export function botCheck(env: Env = getEnv()): BotCheck | null {
  if (env.BOT_PROTECTION === "off" || !env.BOT_PROTECTION_SITE_KEY) return null;
  return { provider: env.BOT_PROTECTION, siteKey: env.BOT_PROTECTION_SITE_KEY };
}

/** Where the chosen provider may load from. Nothing is allowed while it is off. */
export function botCheckOrigins(check: BotCheck | null): string[] {
  if (!check) return [];
  return check.provider === "turnstile"
    ? ["https://challenges.cloudflare.com"]
    : ["https://hcaptcha.com", "https://*.hcaptcha.com"];
}
