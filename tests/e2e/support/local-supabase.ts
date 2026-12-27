import { createHash } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import type { Page } from "@playwright/test";

/**
 * Helpers for the authenticated editorial E2E (Phase 10.13 T7).
 *
 * These drive a REAL LOCAL Supabase stack (PostgREST + GoTrue) — never the hosted
 * project, and never by bypassing the app's own authorization. They are a no-op
 * unless the local stack is configured, so the suite skips cleanly where it is
 * not available (e.g. a container without Docker). Test identities are explicit,
 * labelled, local-only accounts.
 */

export type LocalEnv = {
  supabaseUrl: string;
  /** LOCAL service-role key — used only to create labelled test users and read fixtures. */
  serviceKey: string;
  anonKey: string;
};

/** Reads the local-stack configuration, or null when it is not available. */
export function localEnv(): LocalEnv | null {
  const supabaseUrl = process.env.E2E_SUPABASE_URL;
  const serviceKey = process.env.E2E_SUPABASE_SERVICE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (process.env.E2E_LOCAL_SUPABASE !== "1" || !supabaseUrl || !serviceKey || !anonKey) {
    return null;
  }
  // These helpers create accounts and grant roles, so nothing hosted, ever.
  if (new URL(supabaseUrl).hostname !== "127.0.0.1") {
    throw new Error("The authenticated suites run only against a stack on 127.0.0.1.");
  }
  return { supabaseUrl, serviceKey, anonKey };
}

/** Explicit, labelled local test identities. Never real users, never hosted. */
export const TEST_IDENTITIES = {
  adminA: "e2e-admin-a@vshares.local",
  moderatorB: "e2e-moderator-b@vshares.local",
  ordinary: "e2e-ordinary@vshares.local",
} as const;

/** Calls the LOCAL stack as the service, for test setup and for reading back what happened. */
export async function asService<T>(env: LocalEnv, path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
  const res = await fetch(`${env.supabaseUrl}${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: env.serviceKey,
      Authorization: `Bearer ${env.serviceKey}`,
      ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(init.prefer ? { Prefer: init.prefer } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path}: ${res.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : null) as T;
}

/**
 * Signs a labelled test identity in, creating it first if this stack is new.
 *
 * The session is a real one, issued by the LOCAL auth service, and stored in the cookies the app's own library
 * writes. Nothing in the app is bypassed: it verifies the session as always.
 */
export async function signInAs(page: Page, env: LocalEnv, email: string, roles: Array<"admin" | "moderator"> = []): Promise<string> {
  // Stable for one local stack, whose keys are random, so suites can run side by side.
  const password = createHash("sha256").update(`${env.serviceKey}:${email}`).digest("hex");
  const find = async () =>
    (await asService<{ users: Array<{ id: string; email: string }> }>(env, "/auth/v1/admin/users?per_page=200")).users.find(
      (user) => user.email === email,
    )?.id;
  const id =
    (await find()) ??
    (await asService<{ id: string }>(env, "/auth/v1/admin/users", { method: "POST", body: { email, password, email_confirm: true } }).then(
      (user) => user.id,
      // Another worker created it first.
      find,
    ));
  if (!id) throw new Error(`could not create ${email}`);
  for (const role of roles) {
    await asService(env, "/rest/v1/user_roles", { method: "POST", body: { user_id: id, role }, prefer: "resolution=ignore-duplicates" });
  }

  const jar: Array<{ name: string; value: string }> = [];
  const client = createServerClient(env.supabaseUrl, env.anonKey, {
    cookies: { getAll: () => jar, setAll: (cookies) => void jar.push(...cookies) },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`could not sign in ${email}: ${error.message}`);
  const url = new URL(process.env.E2E_PORT ? `http://127.0.0.1:${process.env.E2E_PORT}` : "http://127.0.0.1:3100");
  await page.context().addCookies(jar.map(({ name, value }) => ({ name, value, url: url.origin })));
  return id;
}

export async function signOut(page: Page): Promise<void> {
  await page.context().clearCookies();
}
