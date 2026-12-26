import { createHash, timingSafeEqual } from "node:crypto";
import { getEnv, type Env } from "@/platform/env";

/**
 * A shared password in front of the whole site, for a staging copy.
 *
 * It decides only who may reach the site at all. Signing in, roles and every
 * database rule still apply behind it, and knowing the password grants none of
 * them. The browser's own prompt is used, so no page of ours is served first.
 */
const digest = (value: string) => createHash("sha256").update(value).digest();

/** Null when this request may pass. */
export function accessRefused(authorization: string | null, env: Env = getEnv()): Response | null {
  if (env.ACCESS_GATE !== "password") return null;
  const encoded = /^Basic ([A-Za-z0-9+/=]{1,400})$/i.exec(authorization ?? "")?.[1] ?? "";
  const given = Buffer.from(encoded, "base64").toString("utf8");
  // Any user name will do; only the password is checked.
  const password = given.slice(given.indexOf(":") + 1);
  if (env.ACCESS_GATE_PASSWORD && given.includes(":") && timingSafeEqual(digest(password), digest(env.ACCESS_GATE_PASSWORD))) {
    return null;
  }
  return new Response("This is a private test site. Ask its owner for the password.\n", {
    status: 401,
    headers: {
      "www-authenticate": 'Basic realm="VSHARES private test site", charset="UTF-8"',
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}
