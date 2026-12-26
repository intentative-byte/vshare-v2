import { type NextRequest, NextResponse } from "next/server";
import { botCheck, botCheckOrigins } from "@/platform/auth/bot-protection";
import { refreshSessionCookies } from "@/platform/auth/session";

/**
 * Runs before every page request. Two jobs:
 *
 *  1. Set a Content-Security-Policy carrying a per-request nonce, so no
 *     inline script runs without one.
 *  2. Keep the session cookie fresh.
 *
 * It is NOT a security boundary. Every action authenticates and authorises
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
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(nonce, process.env.NODE_ENV !== "production");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", policy);

  const build = () => {
    const next = NextResponse.next({ request: { headers: requestHeaders } });
    next.headers.set("content-security-policy", policy);
    return next;
  };

  return refreshSessionCookies(request, build(), build);
}

export const config = {
  // Our own media, the producer interface and the scheduled job are not pages:
  // they set their own headers, and a proxied upload would be cut at 10 MB.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|media/|api/intake/|api/internal/).*)"],
};
