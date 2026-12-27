import { NextResponse, type NextRequest } from "next/server";
import { completeSignIn } from "@/platform/auth/provider";
import { safeNextPath } from "@/platform/auth/redirect";
import { getEnv } from "@/platform/env";

export const dynamic = "force-dynamic";

/**
 * Completes a magic-link or provider sign-in.
 *
 * The redirect is always built on the configured, validated site origin
 * (NEXT_PUBLIC_SITE_URL), never on the request URL. Behind a proxy the request
 * origin is the internal bind address (e.g. http://0.0.0.0:10000 on Render),
 * so redirecting to `request.url`'s origin sends the browser to an
 * unreachable host. The same configured origin is used to mint the sign-in
 * links (platform/auth/provider), so the two always agree.
 *
 * The destination path is only ever a same-site path: an absolute URL, a
 * scheme-relative one or a backslash form all fall back to the default
 * (docs/VSHARES_SECURITY.md T5). A failed exchange returns to the sign-in
 * page with a code rather than a message, so nothing internal is echoed back.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const origin = new URL(getEnv().NEXT_PUBLIC_SITE_URL).origin;
  const code = url.searchParams.get("code");
  const next = safeNextPath(url.searchParams.get("next"));

  if (!code) {
    return NextResponse.redirect(new URL("/sign-in?error=callback", origin));
  }

  const signedIn = await completeSignIn(code);

  if (!signedIn) {
    return NextResponse.redirect(new URL("/sign-in?error=callback", origin));
  }

  return NextResponse.redirect(new URL(next, origin));
}
