import { type NextRequest, NextResponse } from "next/server";
import { accessRefused } from "@/platform/access-gate";
import { botCheck, botCheckOrigins } from "@/platform/auth/bot-protection";
import { refreshSessionCookies } from "@/platform/auth/session";
import { getEnv } from "@/platform/env";

/**
 * Runs before every page request. Three jobs:
 *
 *  1. On a staging copy, ask for the shared password before anything else.
 *  2. Set a Content-Security-Policy carrying a per-request nonce, so no
 *     inline script runs without one.
 *  3. Keep the session cookie fresh.
 *
 * Beyond that password it is NOT a security boundary. Every action authenticates and authorises
 * again on the server, and the database enforces the same rules a third
 * time. Nothing here decides who may do what
 * (docs/VSHARES_SECURITY.md T1).
 */

function contentSecurityPolicy(nonce: string, isDevelopment: boolean): string {
  // Empty unless the owner has switched a bot check on.
  const check = botCheckOrigins(botCheck()).map((origin) => ` ${origin}`).join("");
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${isDevelopment ? "'unsafe-eval'" : ""}`.trim(),
    // Style still needs 'unsafe-inline': the framework injects un-nonced
    // inline styles. Documented exception, docs/VSHARES_SECURITY.md T7.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${check}`,
    `frame-src 'self'${check}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    ...(isDevelopment ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // The host's health check has no password, and learns only "ok".
  if (pathname !== "/api/health") {
    const refused = accessRefused(request.headers.get("authorization"));
    if (refused) return refused;
  }
  // Media, resized or not, sets its own headers and needs no session refresh.
  if (pathname.startsWith("/media/") || pathname === "/_next/image") return NextResponse.next();

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(nonce, process.env.NODE_ENV !== "production");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", policy);

  const build = () => {
    const next = NextResponse.next({ request: { headers: requestHeaders } });
    next.headers.set("content-security-policy", policy);
    if (getEnv().ACCESS_GATE === "password") next.headers.set("x-robots-tag", "noindex, nofollow");
    return next;
  };

  return refreshSessionCookies(request, build(), build);
}

export const config = {
  // The producer interface and the scheduled job are not pages: each checks its
  // own credential, and a proxied upload would be cut at 10 MB.
  matcher: ["/((?!_next/static|favicon.ico|api/intake/|api/internal/).*)"],
};
