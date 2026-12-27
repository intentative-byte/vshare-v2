import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The provider is server-only and talks to the auth service; the callback
// route only needs to know whether the code exchange succeeded.
vi.mock("@/platform/auth/provider", () => ({
  completeSignIn: vi.fn(),
}));

import { completeSignIn } from "@/platform/auth/provider";
import { resetEnvCache } from "@/platform/env";
import { GET } from "@/app/auth/callback/route";

const SITE = "https://staging.vshares.app";

// A request as it reaches the app behind Render's proxy: the internal bind
// address, which must never appear in a redirect.
function callbackRequest(query: string): NextRequest {
  return new NextRequest(`http://0.0.0.0:10000/auth/callback${query}`);
}

function locationOf(response: Response): string {
  return response.headers.get("location") ?? "";
}

beforeEach(() => {
  vi.mocked(completeSignIn).mockReset();
  process.env.NEXT_PUBLIC_SITE_URL = SITE;
  // A public site address requires the gate to be set explicitly.
  process.env.ACCESS_GATE = "off";
  resetEnvCache();
});

afterEach(() => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
  delete process.env.ACCESS_GATE;
  resetEnvCache();
});

describe("auth callback redirect", () => {
  it("redirects to the configured site origin, not the proxied request host", async () => {
    vi.mocked(completeSignIn).mockResolvedValue(true);

    const response = await GET(callbackRequest("?code=abc&next=%2Fyou"));

    expect(locationOf(response)).toBe(`${SITE}/you`);
    // The internal bind address must never leak into a redirect.
    expect(locationOf(response)).not.toContain("0.0.0.0");
    expect(locationOf(response)).not.toContain("10000");
  });

  it("falls back to the default path when the code exchange fails", async () => {
    vi.mocked(completeSignIn).mockResolvedValue(false);

    const response = await GET(callbackRequest("?code=bad&next=%2Fyou"));

    expect(locationOf(response)).toBe(`${SITE}/sign-in?error=callback`);
  });

  it("sends a request with no code back to sign-in on the configured origin", async () => {
    const response = await GET(callbackRequest("?next=%2Fyou"));

    expect(locationOf(response)).toBe(`${SITE}/sign-in?error=callback`);
    expect(completeSignIn).not.toHaveBeenCalled();
  });

  it("refuses an absolute-URL next and uses the safe default (no open redirect)", async () => {
    vi.mocked(completeSignIn).mockResolvedValue(true);

    const response = await GET(callbackRequest("?code=abc&next=https%3A%2F%2Fevil.example%2Fx"));

    // Same-origin, default path — never the attacker's host.
    expect(locationOf(response)).toBe(`${SITE}/learn`);
    expect(locationOf(response)).not.toContain("evil.example");
  });

  it("refuses a protocol-relative next and uses the safe default", async () => {
    vi.mocked(completeSignIn).mockResolvedValue(true);

    const response = await GET(callbackRequest("?code=abc&next=%2F%2Fevil.example"));

    expect(locationOf(response)).toBe(`${SITE}/learn`);
    expect(locationOf(response)).not.toContain("evil.example");
  });

  it("keeps a valid same-site next path", async () => {
    vi.mocked(completeSignIn).mockResolvedValue(true);

    const response = await GET(callbackRequest("?code=abc&next=%2Fadmin%2Fqueue"));

    expect(locationOf(response)).toBe(`${SITE}/admin/queue`);
  });
});
