import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { asSeparateVisitor } from "./support/live";
import { asService, localEnv, signInAs, TEST_IDENTITIES } from "./support/local-supabase";

/**
 * The dashboard with real figures, and the journey that produces them: a
 * visitor finishes a card, the day is rolled up by the real function, and a
 * real moderator reads it. Needs a stack on 127.0.0.1.
 */

const env = localEnv();

test.describe("admin measurement dashboard", () => {
  test.skip(!env, "needs the local stack (scripts/local-stack.mjs)");
  asSeparateVisitor(test);

  test.beforeAll(async () => {
    await rollUpToday();
  });

  const asModerator = (page: Page) => signInAs(page, env!, TEST_IDENTITIES.moderatorB, ["moderator"]);
  const finishOne = async (page: Page) => {
    await page.goto("/start/budgeting");
    await page.getByRole("button", { name: "Got it" }).click();
    await expect(page.getByText("Your first win")).toBeVisible();
  };
  const rollUpToday = () =>
    asService(env!, "/rest/v1/rpc/rollup_day", { method: "POST", body: { p_day: new Date().toISOString().slice(0, 10) } });

  test("a moderator sees the dashboard and every figure carries its definition", async ({
    page,
  }) => {
    await asModerator(page);
    await page.goto("/admin/metrics");
    await expect(page.getByRole("heading", { name: "Measurement" })).toBeVisible();
    await expect(page.getByText("Cards completed", { exact: true })).toBeVisible();
    await expect(page.getByText("not a measure of understanding").first()).toBeVisible();
  });

  test("the period filter changes the window", async ({ page }) => {
    await asModerator(page);
    await page.goto("/admin/metrics?days=7");
    await expect(page.getByRole("link", { name: "Last 7 days" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("application and outcome show no number", async ({ page }) => {
    await asModerator(page);
    await page.goto("/admin/metrics");
    await expect(page.getByText("Both are empty")).toBeVisible();
  });

  test("a topic with fewer than five completions is shown as withheld", async ({ page }) => {
    await asModerator(page);
    await page.goto("/admin/metrics");
    await expect(page.getByText("withheld").first()).toBeVisible();
  });

  test("every chart has the same numbers available as a table", async ({ page }) => {
    await asModerator(page);
    await page.goto("/admin/metrics");
    await page.getByRole("button", { name: "The same figures as a table" }).click();
    await expect(page.getByRole("table")).toBeVisible();
  });

  test("a learner completing a card moves the day's figures", async ({ page }) => {
    const completed = async () => {
      await rollUpToday();
      const day = new Date().toISOString().slice(0, 10);
      const [row] = await asService<Array<{ count: number }>>(
        env!,
        `/rest/v1/analytics_daily?select=count&name=eq.cards_completed&dimension=eq.all&day=eq.${day}`,
      );
      return Number(row?.count ?? 0);
    };
    const before = await completed();
    await finishOne(page);
    // At least one more: other tests may be finishing cards at the same time.
    expect(await completed()).toBeGreaterThan(before);
  });

  test("the first-win time is recorded once, and a reload does not report a faster one", async ({ page }) => {
    await finishOne(page);
    // The timing is sent in the background, so let it leave before navigating.
    await page.waitForLoadState("networkidle");
    await page.goto("/start/budgeting");
    await page.getByRole("button", { name: "Got it" }).click();
    await expect(page.getByText("Your first win")).toBeVisible();

    await page.goto("/you/data");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /download/i }).click(),
    ]);
    const text = await readFile(await download.path(), "utf8");
    // The export is what we hold: one timing, however often they came back.
    expect(text.match(/first_completion_seconds/g) ?? []).toHaveLength(1);
  });

  test("a learner cannot reach the dashboard even when signed in", async ({ page }) => {
    await signInAs(page, env!, TEST_IDENTITIES.ordinary);
    const response = await page.goto("/admin/metrics");
    expect(response?.status()).toBe(404);
  });
});
