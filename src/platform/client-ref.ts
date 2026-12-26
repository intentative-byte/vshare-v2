import { createHash } from "node:crypto";
import { getEnv } from "@/platform/env";

/**
 * Who a signed-out request came from, for rate limiting only.
 *
 * Each proxy appends the address it saw, so the entries on the right are the
 * ones our own infrastructure wrote and anything further left may be invented
 * by the caller. TRUSTED_PROXY_HOPS says how many of our proxies there are.
 * Only a digest leaves this function; an address is never logged or stored.
 */
export function clientRefFrom(forwardedFor: string | null, trustedHops: number): string {
  const seen = (forwardedFor ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  const address = seen[Math.max(0, seen.length - trustedHops)] ?? "direct";
  return createHash("sha256").update(address).digest("hex").slice(0, 32);
}

/** The same, for the request being served now. */
export async function currentClientRef(): Promise<string> {
  const { headers } = await import("next/headers");
  return clientRefFrom((await headers()).get("x-forwarded-for"), getEnv().TRUSTED_PROXY_HOPS);
}
