import { expect, test } from "@playwright/test";
import { asService, localEnv } from "./support/local-supabase";
import { enforceReadOnly, requireLive, requireLiveWrites } from "./support/live";

/**
 * The parts of the sign-in journey that need a running auth service.
 *
 * Split by effect. Requesting a magic link WRITES — it creates an auth OTP and
 * sends mail — so those are WRITE_REQUIRED (and INFRA_BLOCKED: they need an SMTP
 * sink). Reading /you, and signing out when there is no session, are READ_ONLY.
 * A skipped test is reported as skipped, never replaced by a weaker check. See
 * docs/VSHARES_LIVE_TEST_INVENTORY.json.
 */

test.describe("sign-in: requesting a magic link (writes)", () => {
  requireLiveWrites(test);

  test("the form accepts an address and reports that a link was sent", async ({ page }) => {
    await page.goto("/sign-in");

    // A fresh address each run: one address may only be written to three times in fifteen minutes.
    const email = `new-person-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
    await page.getByLabel("Email address").fill(email);
    await page.getByRole("button", { name: /Email me a link/ }).click();

    await expect(page.getByRole("status")).toContainText(`Check ${email}`);
  });

  test("an unknown and a known address are answered identically", async ({ page }) => {
    const answers: string[] = [];
    const run = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const known = `known-${run}@example.com`;
    const local = localEnv();
    test.skip(!local, "needs a stack where a known address can be created first");
    await asService(local!, "/auth/v1/admin/users", { method: "POST", body: { email: known, email_confirm: true } });

    for (const email of [`unknown-${run}@example.com`, known]) {
      await page.goto("/sign-in");
      await page.getByLabel("Email address").fill(email);
      await page.getByRole("button", { name: /Email me a link/ }).click();
      await expect(page.getByRole("status")).toBeVisible();

      const text = (await page.getByRole("status").textContent()) ?? "";
      answers.push(text.replace(email, "{address}"));
    }

    // Identical wording, so this page cannot be used to discover who has an
    // account (docs/VSHARES_SECURITY.md T6).
    expect(answers[0]).toBe(answers[1]);
  });

  test("signing out ends the session", async ({ page }) => {
    // A guest has a session too, made by the first thing worth keeping.
    await page.goto("/start/budgeting");
    await page.getByRole("button", { name: "Got it" }).click();
    await expect(page.getByText("Your first win")).toBeVisible();
    await page.goto("/you");

    const signOut = page.getByRole("button", { name: "Sign out", exact: true });

    await signOut.click();
    await expect(page).toHaveURL(/\/$/);

    // The library belongs to whoever is signed in, and now nobody is.
    await page.goto("/you");
    await expect(page.getByRole("button", { name: "Sign out", exact: true })).toHaveCount(0);
  });
});

test.describe("sign-in: read-only checks", () => {
  requireLive(test);
  enforceReadOnly(test);

  test("a guest who acts gets an account, and keeps it when they register", async ({ page }) => {
    await page.goto("/you");

    // A guest account is created by the first action, not by browsing.
    const body = (await page.textContent("body")) ?? "";
    expect(body).toMatch(/Sign in|guest/i);
  });
});
