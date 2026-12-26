import { test, expect, type Locator, type Page } from "@playwright/test";
import { asService, localEnv, signInAs, signOut, TEST_IDENTITIES } from "./support/local-supabase";

/**
 * Authenticated editorial end-to-end tests (Phase 10.13 T7).
 *
 * These require a REAL LOCAL Supabase stack (PostgREST + GoTrue), the app pointed
 * at it, the batch-1 seed applied, and two labelled staff identities granted
 * (one admin, one moderator). Setup: docs/VSHARES_T7_LOCAL_EDITORIAL_E2E.md.
 *
 * They SKIP cleanly when the local stack is not configured (E2E_LOCAL_SUPABASE=1
 * + E2E_SUPABASE_URL + E2E_SUPABASE_SERVICE_KEY), so this file never fails a
 * normal CI run and NEVER fabricates a result. They never touch hosted Supabase
 * and never bypass the app's authorization — the app verifies every session and
 * the database enforces every rule.
 */

const env = localEnv();

test.describe("authenticated editorial workbench", () => {
  test.skip(!env, "requires a local Supabase stack — see docs/VSHARES_T7_LOCAL_EDITORIAL_E2E.md");

  // Each test builds on the ledger the one before it wrote.
  test.describe.configure({ mode: "serial" });
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "stateful: runs once, on the phone profile"));

  test.afterEach(async ({ page }) => {
    await signOut(page);
  });

  test("an administrator can open the editorial board", async ({ page }) => {
    await signInAs(page, env!, TEST_IDENTITIES.adminA, ["admin", "moderator"]);
    const res = await page.goto("/admin/editorial");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: /editorial review/i })).toBeVisible();
  });

  test("a moderator can open the editorial board", async ({ page }) => {
    await signInAs(page, env!, TEST_IDENTITIES.moderatorB, ["moderator"]);
    const res = await page.goto("/admin/editorial");
    expect(res?.status()).toBe(200);
  });

  test("a non-staff account is rejected (404)", async ({ page }) => {
    await signInAs(page, env!, TEST_IDENTITIES.ordinary);
    const res = await page.goto("/admin/editorial");
    expect(res?.status()).toBe(404);
  });

  const open = async (page: Page, title: string | RegExp) => {
    await page.goto("/admin/editorial");
    const item = page.locator("details").filter({ hasText: title }).first();
    await item.locator("summary").first().click();
    return item;
  };
  const decide = async (item: Locator, decision: string, rationale: string) => {
    await item.getByLabel("Decision", { exact: true }).selectOption(decision);
    await item.getByLabel("Rationale").fill(rationale);
    await item.getByRole("button", { name: "Record decision" }).click();
  };
  const drafts = (highImpact: boolean) =>
    asService<Array<{ id: string; current_version_id: string; version: { title: string } }>>(
      env!,
      `/rest/v1/content_items?status=eq.draft&is_high_impact=is.${highImpact}&order=created_at,slug&limit=1&select=id,current_version_id,version:content_versions!content_items_current_version_fkey(title)`,
    ).then((rows) => rows[0]!);

  test("a draft shows its current immutable revision", async ({ page }) => {
    const draft = await drafts(false);
    await signInAs(page, env!, TEST_IDENTITIES.moderatorB, ["moderator"]);
    const item = await open(page, draft.version.title);
    // Each item names the exact revision it binds decisions to.
    await expect(item.getByText("the exact revision under review", { exact: false })).toContainText(draft.current_version_id.slice(0, 8));
  });

  test("a moderator records a decision and it persists in the audit ledger", async ({ page }) => {
    const draft = await drafts(false);
    const rationale = "The first takeaway needs a source-grounded rewrite before approval.";
    await signInAs(page, env!, TEST_IDENTITIES.moderatorB, ["moderator"]);
    await decide(await open(page, draft.version.title), "request_revision", rationale);
    await expect(page.getByText("Decision recorded in the audit ledger.")).toBeVisible();
    // Persisted: a fresh load still shows the decision from the database.
    await expect((await open(page, draft.version.title)).getByRole("listitem").filter({ hasText: rationale })).toBeVisible();
  });

  test("high-impact content needs two distinct reviewers (quorum)", async ({ page, browser }) => {
    const draft = await drafts(true);
    await signInAs(page, env!, TEST_IDENTITIES.adminA, ["admin", "moderator"]);
    const first = await open(page, draft.version.title);
    await decide(first, "approve", "Reviewer A approves; a second independent reviewer is still required.");
    await expect(first.getByText("Decision recorded in the audit ledger.")).toBeVisible();
    await expect(first.getByText("not met", { exact: true })).toBeVisible();

    const context = await browser.newContext({ baseURL: "http://127.0.0.1:3100" });
    const other = await context.newPage();
    await signInAs(other, env!, TEST_IDENTITIES.moderatorB, ["moderator"]);
    const second = await open(other, draft.version.title);
    await decide(second, "approve", "Independent second reviewer B approves this revision.");
    await expect(second.getByText("quorum met", { exact: true })).toBeVisible();
    await context.close();
  });

  test("the same reviewer cannot approve the same revision twice (duplicate rejection)", async ({ page }) => {
    const draft = await drafts(true);
    await signInAs(page, env!, TEST_IDENTITIES.adminA, ["admin", "moderator"]);
    const item = await open(page, draft.version.title);
    await decide(item, "approve", "Reviewer A attempts a second approval of the same revision.");
    await expect(item.getByText(/already approved this revision/i)).toBeVisible();
  });

  test("a superseded revision no longer establishes eligibility (stale decision)", async ({ page }) => {
    const draft = await drafts(true);
    const [old] = await asService<Array<Record<string, unknown>>>(
      env!,
      `/rest/v1/content_versions?id=eq.${draft.current_version_id}&select=content_id,summary,takeaways,next_step,source_name`,
    );
    const title = "A corrected high-impact card title";
    const [next] = await asService<Array<{ id: string }>>(env!, "/rest/v1/content_versions?select=id", {
      method: "POST",
      body: { ...old, title, version_no: 2 },
      prefer: "return=representation",
    });
    await asService(env!, `/rest/v1/content_items?id=eq.${draft.id}`, { method: "PATCH", body: { current_version_id: next!.id } });

    await signInAs(page, env!, TEST_IDENTITIES.moderatorB, ["moderator"]);
    const item = await open(page, title);
    await expect(item.getByText("not met", { exact: true })).toBeVisible();
    await expect(item.getByText("(superseded)")).toHaveCount(2);
  });

  test("a card is published only after somebody else approved that exact version", async ({ page, browser }) => {
    const [draft] = await asService<Array<{ id: string; slug: string; version: { title: string } }>>(
      env!,
      "/rest/v1/content_items?status=eq.draft&is_high_impact=is.false&order=created_at.desc,slug.desc&limit=1&select=id,slug,version:content_versions!content_items_current_version_fkey(title)",
    );
    await asService(env!, "/rest/v1/rpc/record_link_check", { method: "POST", body: { p_content_id: draft!.id, p_reachable: true } });
    await signInAs(page, env!, TEST_IDENTITIES.adminA, ["admin", "moderator"]);
    await page.goto(`/admin/cards/${draft!.id}`);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText(/has not been approved in Editorial yet/)).toBeVisible();
    const visitor = await (await browser.newContext({ baseURL: "http://127.0.0.1:3100" })).newPage();
    expect((await visitor.goto(`/c/${draft!.slug}`))?.status()).toBe(404);

    await decide(await open(page, draft!.version.title), "approve", "Compared the card with its source, line by line.");
    await expect(page.getByText(/now meets the approval quorum/)).toBeVisible();
    await page.goto(`/admin/cards/${draft!.id}`);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect.poll(async () => (await visitor.goto(`/c/${draft!.slug}`))?.status()).toBe(200);

    // New words leave the public until somebody else has read them.
    await page.getByRole("button", { name: "New version" }).click();
    await page.getByRole("button", { name: "Save new version" }).click();
    await expect.poll(async () => (await visitor.goto(`/c/${draft!.slug}`))?.status()).toBe(404);
    await visitor.context().close();
  });

  test("session expiry is handled without a false success", async ({ page }) => {
    await signInAs(page, env!, TEST_IDENTITIES.moderatorB, ["moderator"]);
    await page.goto("/admin/editorial");
    await signOut(page); // drop the session cookie mid-flow
    const res = await page.goto("/admin/editorial");
    // With no session the staff gate denies access (404), never a silent success.
    expect(res?.status()).toBe(404);
  });

  test("a dead source link is replaced on a draft, as a new version nobody has checked", async ({ page }) => {
    const read = async () =>
      (await asService<Array<{ id: string; source_url: string; status: string; link_checked_at: string | null }>>(
        env!, "/rest/v1/content_items?slug=eq.asking-for-your-own-data&select=id,source_url,status,link_checked_at"))[0]!;
    const before = await read();
    await signInAs(page, env!, TEST_IDENTITIES.moderatorB, ["moderator"]);
    await page.goto(`/admin/cards/${before.id}`);
    await page.getByRole("button", { name: "New version" }).click();
    await page.getByLabel("Publisher").fill("GOV.UK");
    await page.getByLabel("Source link").fill("https://www.gov.uk/data-protection/find-out-what-data-an-organisation-has-about-you");
    await page.getByRole("button", { name: "Save new version" }).click();
    await expect(page.getByRole("button", { name: "New version" })).toBeVisible();
    await expect.poll(async () => (await read()).source_url).toContain("www.gov.uk/data-protection/");
    expect(await read()).toMatchObject({ status: "draft", link_checked_at: null });
  });
});
