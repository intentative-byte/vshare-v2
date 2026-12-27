import { describe, expect, it } from "vitest";
import { botCheck, botCheckOrigins } from "@/platform/auth/bot-protection";
import { clientRefFrom } from "@/platform/client-ref";
import { parseEnv } from "@/platform/env";

describe("clientRefFrom", () => {
  it("uses the address our own proxy wrote, not one the caller invented", () => {
    const real = clientRefFrom("203.0.113.9", 1);
    expect(clientRefFrom("1.1.1.1, 203.0.113.9", 1)).toBe(real);
    expect(clientRefFrom("2.2.2.2, 203.0.113.9", 1)).toBe(real);
    expect(clientRefFrom("1.1.1.1, 203.0.113.9, 10.0.0.1", 2)).toBe(real);
  });

  it("tells visitors apart and never returns the address", () => {
    expect(clientRefFrom("203.0.113.9", 1)).not.toBe(clientRefFrom("203.0.113.10", 1));
    expect(clientRefFrom("203.0.113.9", 1)).not.toContain("203");
    expect(clientRefFrom(null, 1)).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe("bot protection", () => {
  it("is off by default and then allows no third party at all", () => {
    expect(botCheck(parseEnv({}))).toBeNull();
    expect(botCheckOrigins(null)).toEqual([]);
  });

  it("refuses to start half configured", () => {
    expect(() => parseEnv({ BOT_PROTECTION: "turnstile" })).toThrow(/SITE_KEY/);
    expect(() => parseEnv({ BOT_PROTECTION: "something" })).toThrow();
  });

  it("allows only the provider that was chosen", () => {
    const check = botCheck(parseEnv({ BOT_PROTECTION: "turnstile", BOT_PROTECTION_SITE_KEY: "0x0000000000" }));
    expect(botCheckOrigins(check)).toEqual(["https://challenges.cloudflare.com"]);
  });
});
