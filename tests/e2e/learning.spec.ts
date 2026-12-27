import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { localEnv, signInAs, TEST_IDENTITIES } from "./support/local-supabase";

/**
 * Quizzes, age labels, explanations, the Growth Board and VAI's changes, from a
 * staff draft to a learner's result, on the local stack. Time is moved by
 * backdating rows in the local database: nobody can wait three days in a test.
 */
const env = localEnv();
const databaseUrl = process.env.LOCAL_DATABASE_URL ?? "";
const sql = async (query: string) => (await promisify(execFile)("psql", ["-X", "-q", "-tA", "-v", "ON_ERROR_STOP=1", databaseUrl, "-c", query])).stdout.trim();
const LEARNER = "e2e-learner@vshares.local";
const OTHER = "e2e-other-learner@vshares.local";
const quiz = JSON.parse(readFileSync("docs/learning/quiz.example.json", "utf8")) as {
  title: string;
  questions: Array<{ kind: string; stem: string; options: Array<{ id: string; text: string }>; answer: string[] | { value: number } }>;
};

test.describe.configure({ mode: "serial" });

test.describe("learning, from a staff draft to a learner's result", () => {
  test.skip(!env || databaseUrl === "", "needs the local stack and its seeded cards");
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "stateful: runs once, on the phone profile"));

  let slug = "";
  const as = async (browser: Browser, email: string, roles: Array<"admin" | "moderator"> = []) => {
    const page = await (await browser.newContext({ baseURL: "http://127.0.0.1:3100", viewport: { width: 390, height: 844 } })).newPage();
    await signInAs(page, env!, email, roles);
    return page;
  };
  const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  /** Answers every question, getting the ones listed wrong. */
  async function take(page: Page, wrong: number[] = []) {
    for (const [i, q] of quiz.questions.entries()) {
      await expect(page.getByRole("heading", { name: q.stem })).toBeFocused();
      const miss = wrong.includes(i);
      if (q.kind === "numeric") {
        await page.getByLabel("Your answer").fill(miss ? "7" : (q.answer as { value: number }).value.toLocaleString("en-GB"));
      } else {
        const right = q.answer as string[];
        const pick = miss ? q.options.filter((o) => !right.includes(o.id)).slice(0, 1) : q.options.filter((o) => right.includes(o.id));
        for (const option of pick) await page.getByLabel(option.text, { exact: true }).check();
      }
      await page.getByRole("button", { name: "Check my answer" }).click();
      await expect(page.getByText(miss ? "Not quite, and that’s useful to know." : "That’s right.")).toBeVisible();
      await page.getByRole("button", { name: i < quiz.questions.length - 1 ? "Next question" : "Finish" }).click();
    }
    await expect(page.getByRole("heading", { name: `${quiz.questions.length - wrong.length} of ${quiz.questions.length} right` })).toBeFocused();
  }
  /** As if the learner did all this some days ago, at an ordinary reading pace. */
  const age = (days: number) =>
    sql(`alter table public.quiz_responses disable trigger user;
         update public.quiz_attempts set started_at = started_at - interval '${days} days', finished_at = finished_at - interval '${days} days'
           where user_id = (select id from auth.users where email = '${LEARNER}');
         update public.quiz_responses set answered_at = answered_at - interval '${days} days'
           where user_id = (select id from auth.users where email = '${LEARNER}');
         alter table public.quiz_responses enable trigger user;
         update public.review_items set due_at = due_at - interval '${days} days'
           where user_id = (select id from auth.users where email = '${LEARNER}');`);
  const slowDown = () =>
    sql(`update public.quiz_attempts set started_at = now() - interval '5 minutes' where finished_at is null
           and user_id = (select id from auth.users where email = '${LEARNER}')`);

  test("only staff can open the learning desk, and drafting with AI is off", async ({ browser, page }) => {
    // So the suite can run again on the same local database.
    await sql(`delete from public.quizzes; delete from public.content_value_levels; delete from public.learning_adaptations;
               alter table public.level_explanations disable trigger user; delete from public.level_explanations;
               alter table public.level_explanations enable trigger user;`);
    expect((await page.goto("/admin/learning"))?.status()).toBe(404);
    const ordinary = await as(browser, TEST_IDENTITIES.ordinary);
    expect((await ordinary.goto("/admin/learning"))?.status()).toBe(404);
    slug = await sql("select slug from public.content_items where status = 'published' and origin <> 'creator' and not is_high_impact order by slug limit 1");

    const staff = await as(browser, TEST_IDENTITIES.adminA, ["admin", "moderator"]);
    await staff.goto("/admin/learning");
    await expect(staff.getByRole("button", { name: "Draft with AI" })).toHaveCount(0);
    await accessible(staff);
  });

  test("a writer labels, explains and drafts, but cannot approve their own work", async ({ browser, page }) => {
    await page.goto(`/c/${slug}`);
    await expect(page.getByText("Age suitability not yet reviewed")).toBeVisible();

    const writer = await as(browser, TEST_IDENTITIES.adminA, ["admin", "moderator"]);
    await writer.goto("/admin/learning");
    const id = await sql(`select id from public.content_items where slug = '${slug}'`);
    await writer.getByLabel("Card", { exact: true }).selectOption(id);
    await writer.getByLabel("Youngest age it suits").selectOption("explore");
    await writer.getByLabel("Why", { exact: true }).fill("Plain words and one idea at a time.");
    await writer.getByRole("button", { name: "Save age label" }).click();
    await expect(writer.getByRole("status")).toHaveText("Age label saved.");

    await writer.getByLabel("Explain it for").selectOption("discover");
    await writer.getByLabel("Explanation", { exact: true }).fill("You can find out how big something is by measuring one small part of it first.");
    await writer.getByRole("button", { name: "Save explanation draft" }).click();
    await expect(writer.getByRole("status")).toContainText("Somebody else has to approve it");
    await writer.getByRole("button", { name: "Approve this explanation" }).click();
    await expect(writer.getByRole("status")).not.toHaveText("Explanation approved.");

    await writer.getByLabel("Quiz file").fill('{"slug": 1}');
    await writer.getByRole("button", { name: "Save quiz draft" }).click();
    await expect(writer.getByText(/^slug: /)).toBeVisible();
    await writer.getByLabel("Quiz file").fill(JSON.stringify(quiz));
    await writer.getByRole("button", { name: "Save quiz draft" }).click();
    await expect(writer.getByText("You wrote this, so somebody else has to approve it.")).toBeVisible();

    await page.reload();
    await expect(page.getByText("Explore: suits ages 9–12 and up")).toBeVisible();
    await expect(page.getByText(quiz.title)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Explained your way" })).toHaveCount(0);
  });

  test("a second reviewer approves both", async ({ browser }) => {
    const reviewer = await as(browser, TEST_IDENTITIES.moderatorB, ["moderator"]);
    await reviewer.goto("/admin/learning");
    await reviewer.getByLabel("Card", { exact: true }).selectOption(await sql(`select id from public.content_items where slug = '${slug}'`));
    await reviewer.getByRole("button", { name: "Approve this explanation" }).click();
    await expect(reviewer.getByRole("status")).toHaveText("Explanation approved.");
    await expect(reviewer.getByText("Answer: One-fiftieth", { exact: false })).toBeVisible();
    await reviewer.getByRole("button", { name: "Approve this quiz" }).click();
    await expect(reviewer.getByRole("status")).toHaveText("Quiz approved.");
    await accessible(reviewer);
  });

  test("anybody can practise, with reasons and sources, and nothing is kept", async ({ page }) => {
    const answers: string[] = [];
    page.on("response", async (r) => r.url().includes(`/c/${slug}`) && answers.push(await r.text().catch(() => "")));
    await page.goto(`/c/${slug}`);
    await expect(page.getByRole("heading", { name: "Explained your way" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Discover" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Start and keep my result" })).toHaveCount(0);
    // The answers are not in the page for somebody to find.
    expect(answers.join("")).not.toContain("A full circle is 360 degrees");
    await page.getByRole("button", { name: "Practise" }).click();
    await accessible(page);

    const first = quiz.questions[0]!;
    await expect(page.getByRole("button", { name: "Check my answer" })).toBeDisabled();
    // With the keyboard alone.
    await page.getByLabel("One-fifth", { exact: true }).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByText("That’s right.")).toBeVisible();
    await expect(page.getByText("360 divided by 7.2 is 50")).toBeVisible();
    await expect(page.getByRole("link", { name: /Eratosthenes, Wikipedia/ })).toHaveAttribute("href", "https://en.wikipedia.org/wiki/Eratosthenes");
    await accessible(page);
    await page.screenshot({ path: "test-results/learning-feedback.png" });
    expect(first.stem).toContain("7.2 degrees");

    await page.reload();
    await page.getByRole("button", { name: "Practise" }).click();
    await take(page, [1, 4]);
    await expect(page.getByText("There is no right answer to this one.", { exact: false })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await sql("select (select count(*) from public.quiz_attempts) + (select count(*) from public.quiz_responses)")).toBe("0");
  });

  test("the level filter shows only reviewed cards to younger readers, and stores nothing", async ({ page }) => {
    const category = await sql(`select c.slug from public.categories c join public.topics t on t.category_id = c.id
      join public.content_items i on i.primary_topic_id = t.id where i.slug = '${slug}'`);
    const card = page.locator(`main a[href="/c/${slug}"]`);
    await page.goto(`/explore/${category}`);
    await expect(card).toBeVisible();
    await page.getByRole("link", { name: "Explore 9–12" }).click();
    await expect(card).toBeVisible();
    await expect(page.getByRole("link", { name: "Explore 9–12" })).toHaveAttribute("aria-current", "true");
    await accessible(page);
    await page.getByRole("link", { name: "Discover 5–8" }).click();
    await expect(card).toHaveCount(0);
    await expect(page.locator('main a[href^="/c/"]')).toHaveCount(0);
  });

  test("a signed-out visitor and a new learner see no invented progress", async ({ browser, page }) => {
    await page.goto("/you/growth");
    await expect(page.getByText("Growth Boards need an account")).toBeVisible();
    await accessible(page);
    const learner = await as(browser, LEARNER);
    await learner.goto("/you/growth");
    await expect(learner.getByText("No evidence yet")).toBeVisible();
  });

  test("one attempt is kept once, shows its gaps and gives no score", async ({ browser }) => {
    const learner = await as(browser, LEARNER);
    await learner.goto(`/c/${slug}`);
    await learner.getByRole("button", { name: "Start and keep my result" }).click();
    await expect(learner.getByRole("heading", { name: quiz.questions[0]!.stem })).toBeVisible();
    // Leaving part-way loses nothing: the same attempt is picked up again.
    await learner.getByLabel("One-fiftieth", { exact: true }).check();
    await learner.getByRole("button", { name: "Check my answer" }).click();
    await expect(learner.getByText("That’s right.")).toBeVisible();
    await learner.reload();
    await learner.getByRole("button", { name: "Start and keep my result" }).click();
    await expect(learner.getByRole("heading", { name: quiz.questions[1]!.stem })).toBeVisible();
    await slowDown();
    for (const q of quiz.questions.slice(1)) {
      if (q.kind === "numeric") await learner.getByLabel("Your answer").fill("7");
      else for (const o of q.options.filter((o) => (q.answer as string[]).includes(o.id))) await learner.getByLabel(o.text, { exact: true }).check();
      // A double press is one answer.
      await learner.getByRole("button", { name: "Check my answer" }).dblclick();
      await learner.getByRole("button", { name: /Next question|Finish/ }).click();
    }
    await expect(learner.getByRole("heading", { name: "4 of 6 right" })).toBeVisible();
    await expect(learner.getByText(/Kept, privately\. First review:/)).toBeVisible();
    expect(await sql("select (select count(*) from public.quiz_attempts) || ' ' || (select count(*) from public.quiz_responses)")).toBe("1 6");

    await learner.getByRole("link", { name: "My Growth Board" }).click();
    await expect(learner.getByText("Not enough evidence yet")).toBeVisible();
    await expect(learner.getByText("0 of the 5 answers after a gap of three days or more needed.", { exact: false })).toBeVisible();
    await expect(learner.getByText("0%", { exact: true })).toHaveCount(0);
    await accessible(learner);
  });

  test("retaking it straight away raises nothing", async ({ browser }) => {
    const learner = await as(browser, LEARNER);
    const evidence = () => sql("select count(*) from app.scored_responses");
    const before = await evidence();
    await learner.goto(`/c/${slug}`);
    await learner.getByRole("button", { name: "Start and keep my result" }).click();
    await expect(learner.getByRole("heading", { name: quiz.questions[0]!.stem })).toBeVisible();
    await slowDown();
    await take(learner);
    expect(await evidence()).toBe(before);
  });

  test("days later: a review is due, VAI explains itself and can be undone", async ({ browser }) => {
    await age(8);
    const learner = await as(browser, LEARNER);
    await learner.goto("/you/growth");
    await expect(learner.getByRole("heading", { name: "Ready to review" })).toBeVisible();
    await learner.getByRole("link", { name: "Review", exact: true }).click();
    await learner.getByRole("button", { name: "Start and keep my result" }).click();
    await expect(learner.getByRole("heading", { name: quiz.questions[0]!.stem })).toBeVisible();
    await slowDown();
    await take(learner);
    await learner.goto("/you/growth");
    await expect(learner.getByText("From 6 of 6.", { exact: false })).toBeVisible();
    // Three parts are not four, so there is still no score.
    await expect(learner.getByText("Not enough evidence yet")).toBeVisible();
    await expect(learner.getByRole("heading", { name: "What VAI changed, and why" })).toBeVisible();
    await expect(learner.getByText("You were right on 6 of 6 questions asked again after a few days", { exact: false })).toBeVisible();
    await accessible(learner);
    await learner.screenshot({ path: "test-results/learning-growth.png", fullPage: true });
    await learner.getByRole("button", { name: /^Undo:/ }).first().click();
    await expect(learner.getByText("Undone").first()).toBeVisible();
  });

  test("nobody else can see it: not another learner, not staff", async ({ browser }) => {
    for (const [email, roles] of [[OTHER, []], [TEST_IDENTITIES.adminA, ["admin", "moderator"]]] as const) {
      const page = await as(browser, email, [...roles]);
      await page.goto("/you/growth");
      await expect(page.getByText("No evidence yet")).toBeVisible();
    }
  });

  test("resetting a subject deletes it for good, after asking", async ({ browser }) => {
    const learner = await as(browser, LEARNER);
    await learner.goto("/you/growth");
    await learner.getByRole("button", { name: /^Reset / }).click();
    await learner.getByRole("button", { name: "Keep them" }).click();
    await learner.getByRole("button", { name: /^Reset / }).click();
    await learner.getByRole("button", { name: "Delete them" }).click();
    await expect(learner.getByText("No evidence yet")).toBeVisible();
    expect(await sql("select (select count(*) from public.quiz_responses) + (select count(*) from public.review_items) + (select count(*) from public.learning_adaptations)")).toBe("0");
  });

  test("a withdrawn quiz disappears from the card", async ({ browser, page }) => {
    const staff = await as(browser, TEST_IDENTITIES.moderatorB, ["moderator"]);
    await staff.goto("/admin/learning");
    await staff.getByLabel("Reason for withdrawing it").fill("End of the test.");
    await staff.getByRole("button", { name: "Withdraw quiz" }).click();
    await expect(staff.getByRole("status")).toHaveText("Quiz withdrawn.");
    await page.goto(`/c/${slug}`);
    await expect(page.getByText(quiz.title)).toHaveCount(0);
  });
});
