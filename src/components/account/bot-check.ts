"use client";

import { ensureGuest } from "@/modules/profiles";
import type { Result } from "@/platform/result";

/**
 * The client half of guest accounts.
 *
 * Reading needs no account. The first thing worth keeping creates a guest
 * account and then happens, so nobody meets a sign-up wall. If the owner has
 * switched bot protection on, the check appears at that moment and no sooner.
 */

type Challenge = { status: "challenge"; provider: "turnstile" | "hcaptcha"; siteKey: string };
type Widget = {
  render(
    element: HTMLElement,
    options: { sitekey: string; theme: string; callback: (token: string) => void; "error-callback": () => void },
  ): unknown;
};

const scripts = {
  turnstile: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
  hcaptcha: "https://js.hcaptcha.com/1/api.js?render=explicit",
} as const;

async function load(provider: Challenge["provider"]): Promise<Widget> {
  const found = () => (window as unknown as Record<string, Widget | undefined>)[provider];
  if (!found()) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = scripts[provider];
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("The check could not load."));
      document.head.append(script);
    });
  }
  const widget = found();
  if (!widget) throw new Error("The check could not load.");
  return widget;
}

/** Shows the provider's own widget in a dialog. Null means it was not passed. */
async function solve(challenge: Challenge): Promise<string | null> {
  const dialog = document.createElement("dialog");
  dialog.className = "m-auto rounded-[var(--radius-card)] border border-border bg-surface p-5 text-text backdrop:bg-black/70";
  dialog.setAttribute("aria-labelledby", "bot-check-title");
  const title = document.createElement("h2");
  title.id = "bot-check-title";
  title.className = "mb-3 text-lg font-bold text-white";
  title.textContent = "Quick check before we save this";
  const holder = document.createElement("div");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "mt-3 min-h-11 text-sm font-semibold text-blue";
  cancel.textContent = "Not now";
  dialog.append(title, holder, cancel);
  document.body.append(dialog);

  try {
    return await new Promise<string | null>((resolve) => {
      dialog.addEventListener("close", () => resolve(null));
      cancel.addEventListener("click", () => dialog.close());
      dialog.showModal();
      load(challenge.provider).then(
        (widget) =>
          widget.render(holder, {
            sitekey: challenge.siteKey,
            theme: "dark",
            callback: resolve,
            "error-callback": () => resolve(null),
          }),
        () => resolve(null),
      );
    });
  } finally {
    dialog.remove();
  }
}

/** Runs an action that may ask for the check first, and answers it once. */
export async function withBotCheck<T extends { status: string }>(
  call: (botToken?: string) => Promise<Result<T | Challenge>>,
): Promise<Result<T>> {
  const first = await call();
  if (!first.ok || first.data.status !== "challenge") return first as Result<T>;
  const token = await solve(first.data as Challenge);
  const second = token ? await call(token) : null;
  if (second && (!second.ok || second.data.status !== "challenge")) return second as Result<T>;
  return { ok: false, error: { code: "FORBIDDEN", message: "The check was not completed, so nothing was saved." } };
}

// Two quick taps must not create two accounts.
let starting: Promise<Result<{ status: "ready" }>> | null = null;

/** Does something that needs an account, creating a guest account first if there is none. */
export async function asGuest<T>(action: () => Promise<Result<T>>): Promise<Result<T>> {
  const first = await action();
  if (first.ok || first.error.code !== "UNAUTHENTICATED") return first;
  starting ??= withBotCheck<{ status: "ready" }>((botToken) => ensureGuest(botToken ? { botToken } : {})).finally(() => {
    starting = null;
  });
  const started = await starting;
  return started.ok ? action() : started;
}
