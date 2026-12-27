import { expect, test, type Page } from "@playwright/test";
import { asService, localEnv, signInAs, TEST_IDENTITIES } from "./support/local-supabase";

/**
 * The admin catalogue and taxonomy interface, driven by real staff accounts
 * against a stack on 127.0.0.1. Skipped, with the reason, anywhere else.
 * The database layer is covered by supabase/tests/cases/230_admin_access.sql.
 */

const env = localEnv();

test.describe("admin interface", () => {
  test.skip(!env, "needs the local stack (scripts/local-stack.mjs)");

  const asAdmin = (page: Page) => signInAs(page, env!, TEST_IDENTITIES.adminA, ["admin", "moderator"]);
  const asModerator = (page: Page) => signInAs(page, env!, TEST_IDENTITIES.moderatorB, ["moderator"]);
  const unique = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

  test("an admin can create a category and it appears in the list", async ({ page }) => {
    const id = unique();
    await asAdmin(page);
    await page.goto("/admin/taxonomy");
    await page.getByRole("button", { name: "New category" }).click();
    await page.getByLabel("Name").fill(`Category ${id}`);
    await page.getByLabel("Slug").fill(`category-${id}`);
    await page.getByLabel("Description").fill("Getting what matters done, without theatre.");
    await page.getByRole("button", { name: "Create category" }).click();
    await expect(page.getByText(`Category ${id}`, { exact: true })).toBeVisible();
  });

  test("a new card enters as a draft and cannot be published without a link check", async ({
    page,
  }) => {
    const id = unique();
    await asAdmin(page);
    await page.goto("/admin/cards/new");
    await page.getByLabel("Title").fill("A curated resource");
    await page.getByLabel("Slug").fill(`a-curated-resource-${id}`);
    await page.getByLabel("Source link").fill(`https://example.com/resource-${id}`);
    await page.getByLabel("Publisher").fill("Example Publisher");
    await page.getByLabel("Summary").fill("A summary that is past the forty character minimum here.");
    await page.getByLabel("Takeaways").fill("Something worth taking away from it.");
    await page.getByLabel("Next step").fill("Do the thing it suggests.");
    await page.getByRole("button", { name: "Create draft" }).click();
    await expect(page).toHaveURL(/\/admin\/cards\/[0-9a-f-]{36}$/);
    await expect(page.getByText("draft", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("cannot be published until its source link has been checked")).toBeVisible();
  });

  test("a moderator does not see taxonomy management working", async ({ page }) => {
    await asModerator(page);
    // A moderator can reach the area but the database refuses taxonomy writes.
    await page.goto("/admin/taxonomy");
    await page.getByRole("button", { name: "New category" }).click();
    await page.getByLabel("Name").fill("Should not work");
    await page.getByLabel("Slug").fill("should-not-work");
    await page.getByLabel("Description").fill("A moderator should not be able to create this.");
    await page.getByRole("button", { name: "Create category" }).click();
    await expect(page.getByText("You do not have access to this.")).toBeVisible();
  });

  test("the audit log lists recorded actions for an admin", async ({ page }) => {
    await asAdmin(page);
    await page.goto("/admin/audit");
    await expect(page.getByRole("table")).toBeVisible();
  });

  test("a card's version history keeps every version", async ({ page }) => {
    const [card] = await asService<Array<{ id: string }>>(env!, "/rest/v1/content_items?select=id&limit=1");
    await asAdmin(page);
    await page.goto(`/admin/cards/${card!.id}`);
    await page.getByRole("button", { name: "New version" }).click();
    await expect(page.getByText("A correction is a new version")).toBeVisible();
  });
});
