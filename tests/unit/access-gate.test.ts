import { describe, expect, it } from "vitest";
import { accessRefused } from "@/platform/access-gate";
import { parseEnv } from "@/platform/env";

const password = "correct horse battery staple";
const gated = parseEnv({ ACCESS_GATE: "password", ACCESS_GATE_PASSWORD: password });
const basic = (value: string) => `Basic ${Buffer.from(value).toString("base64")}`;

describe("the staging password", () => {
  it("lets nobody in without it", () => {
    for (const header of [null, "", "Basic", basic(""), basic("user:"), basic("user:wrong"), basic(password), `Bearer ${password}`]) {
      const refused = accessRefused(header, gated);
      expect(refused?.status, String(header)).toBe(401);
      expect(refused?.headers.get("www-authenticate")).toMatch(/^Basic /);
      expect(refused?.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("lets the right password in, whatever the user name", () => {
    expect(accessRefused(basic(`dot:${password}`), gated)).toBeNull();
    expect(accessRefused(basic(`:${password}`), gated)).toBeNull();
  });

  it("asks for nothing when it is off", () => {
    expect(accessRefused(null, parseEnv({}))).toBeNull();
  });

  it("stops the site rather than open it by mistake", () => {
    expect(() => parseEnv({ ACCESS_GATE: "password" })).toThrowError(/ACCESS_GATE_PASSWORD/);
    expect(() => parseEnv({ ACCESS_GATE: "password", ACCESS_GATE_PASSWORD: "short" })).toThrowError(/ACCESS_GATE_PASSWORD/);
    expect(() => parseEnv({ NEXT_PUBLIC_SITE_URL: "https://staging.example.com" })).toThrowError(/Set ACCESS_GATE/);
    expect(parseEnv({ NEXT_PUBLIC_SITE_URL: "https://www.example.com", ACCESS_GATE: "off" }).ACCESS_GATE).toBe("off");
  });
});
