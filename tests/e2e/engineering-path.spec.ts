import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { localEnv, signInAs, TEST_IDENTITIES } from "./support/local-supabase";

/**
 * One complete engineering path, on a throwaway local copy. LEARNING_PATH=fixtures
 * uses the staging fixtures alone; LEARNING_PATH=ancient uses the ancient
 * engineering drafts beside the ten existing ones. A test reviewer approves and publishes it in that copy only, a learner reads two cards, takes
 * two quizzes, comes back days later, and gets a Value Score made of all four
 * kinds of evidence. Only the days are simulated, by backdating the learner's
 * own rows in the local database.
 */
const env = localEnv();
const databaseUrl = process.env.LOCAL_DATABASE_URL ?? "";
const LEARNER = "e2e-engineer@vshares.local";
const PATHS = {
  fixtures: ["fixtures/staging/engineering-path.json", "scripts/load-staging-fixtures.mjs", "--confirm"],
  ancient: ["content/drafts/ancient-engineering.json", "scripts/import-card-drafts.mjs", "content/drafts/ancient-engineering.json", "--confirm"],
};
const [file, ...load] = PATHS[process.env.LEARNING_PATH === "ancient" ? "ancient" : "fixtures"] as [string, ...string[]];
type Question = { concept: string; purpose: string; kind: string; stem: string; options: Array<{ id: string; text: string }>; answer: string[] | { value: number } };
type Step = { card: { slug: string; title: string }; quiz: { title: string; questions: Question[] } | null; explanations?: unknown[] };
const all = (JSON.parse(readFileSync(file, "utf8")) as { steps: Step[] }).steps;
const steps = all.filter((step): step is Step & { quiz: NonNullable<Step["quiz"]> } => step.quiz !== null);
const ours = `slug in (${all.map((s) => `'${s.card.slug}'`).join(", ")})`;
const pick = (step: number, purpose: string) => steps[step]!.quiz.questions.find((q) => q.purpose === purpose)!.concept;
const psql = (...args: string[]) => promisify(execFile)("psql", ["-X", "-q", "-tA", "-v", "ON_ERROR_STOP=1", databaseUrl, ...args]).then((r) => r.stdout.trim());
const mine = `(select id from auth.users where email = '${LEARNER}')`;

test.describe.configure({ mode: "serial" });

test.describe("a complete engineering path", () => {
  test.skip(!env || !process.env.LEARNING_PATH, "needs a local stack loaded for it (LEARNING_PATH=fixtures or ancient)");
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "stateful: runs once, on the phone profile"));

  const as = async (browser: Browser, email: string, roles: Array<"admin" | "moderator"> = []) => {
    const page = await (await browser.newContext({ baseURL: "http://127.0.0.1:3100" })).newPage();
    await signInAs(page, env!, email, roles);
    return page;
  };
  const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  async function take(page: Page, questions: Question[], wrong: string[]) {
    await page.getByRole("button", { name: "Start and keep my result" }).click();
    await expect(page.getByRole("heading", { name: questions[0]!.stem })).toBeVisible();
    // As if read at an ordinary pace: answers given implausibly fast do not count.
    await psql("-c", `update public.quiz_attempts set started_at = now() - interval '3 minutes' where finished_at is null and user_id = ${mine}`);
    for (const [i, q] of questions.entries()) {
      await expect(page.getByRole("heading", { name: q.stem })).toBeVisible();
      const miss = wrong.includes(q.concept);
      if (Array.isArray(q.answer)) {
        const right = q.answer;
        await page.getByLabel(q.options.find((o) => right.includes(o.id) !== miss)!.text, { exact: true }).check();
      } else {
        await page.getByLabel("Your answer").fill(String(miss ? q.answer.value + 7 : q.answer.value));
      }
      await page.getByRole("button", { name: "Check my answer" }).click();
      await expect(page.getByText(miss ? "Not quite, and that’s useful to know." : "That’s right.")).toBeVisible();
      await page.getByRole("button", { name: i < questions.length - 1 ? "Next question" : "Finish" }).click();
    }
    await expect(page.getByRole("heading", { name: `${questions.length - wrong.length} of ${questions.length} right` })).toBeVisible();
  }

  test("the fixtures arrive as drafts and cannot be loaded over anything", async ({ page }) => {
    expect(await psql("-c", `select count(*) || ' ' || string_agg(distinct i.status::text || ' ' || c.slug, ',') from public.content_items i
      join public.topics t on t.id = i.primary_topic_id join public.categories c on c.id = t.category_id where i.${ours}`)).toBe(`${all.length} draft engineering`);
    expect(await psql("-c", "select count(*) from public.user_roles")).toBe("0");
    const again = await promisify(execFile)("node", load, { env: { ...process.env, DATABASE_URL: databaseUrl } }).catch((e: { stderr: string }) => e);
    expect(again.stderr).toMatch(/Nothing was (loaded|imported)/);
    for (const { card } of all) expect((await page.goto(`/c/${card.slug}`))?.status()).toBe(404);
  });

  test("one reviewer who did not write them reads, approves and publishes", async ({ browser, page }) => {
    const reviewer = await as(browser, TEST_IDENTITIES.adminA, ["admin", "moderator"]);
    for (const { card, quiz, explanations = [] } of all) {
      const id = await psql("-c", `select id from public.content_items where slug = '${card.slug}'`);
      // The link checker's job; its own tests cover it.
      await psql("-c", `select public.record_link_check('${id}', true)`);
      await reviewer.goto("/admin/editorial");
      const item = reviewer.locator("details").filter({ hasText: card.title }).first();
      await item.locator("summary").first().click();
      await item.getByLabel("Decision", { exact: true }).selectOption("approve");
      await item.getByLabel("Rationale").fill("Compared with the cited page, sentence by sentence.");
      await item.getByRole("button", { name: "Record decision" }).click();
      await expect(item.getByText(/now meets the approval quorum/)).toBeVisible();
      await reviewer.goto("/admin/learning");
      for (let left = explanations.length; left > 0; left -= 1) {
        await reviewer.getByLabel("Card", { exact: true }).selectOption(id);
        const approve = reviewer.getByRole("button", { name: "Approve this explanation" });
        await expect(approve).toHaveCount(left);
        await approve.first().click();
        await expect(approve).toHaveCount(left - 1);
      }
      if (quiz) {
        await reviewer.getByRole("article").filter({ hasText: quiz.title }).getByRole("button", { name: "Approve this quiz" }).click();
        await expect(reviewer.getByRole("status")).toHaveText("Quiz approved.");
      }
      await reviewer.goto(`/admin/cards/${id}`);
      await reviewer.getByRole("button", { name: "Publish", exact: true }).click();
      await expect.poll(async () => (await page.goto(`/c/${card.slug}`))?.status()).toBe(200);
    }
    await page.goto("/explore/engineering");
    for (const { card } of all) await expect(page.getByRole("link", { name: new RegExp(card.title) })).toBeVisible();
    await accessible(page);
  });

  test("day one: two cards, two quizzes, and no score yet", async ({ browser }) => {
    const learner = await as(browser, LEARNER);
    for (const [i, { card, quiz }] of steps.entries()) {
      await learner.goto("/explore/engineering");
      await learner.getByRole("link", { name: new RegExp(card.title) }).click();
      await expect(learner.getByRole("heading", { name: card.title })).toBeVisible();
      await take(learner, quiz.questions, [i === 0 ? pick(0, "understanding") : pick(1, "application")]);
    }
    await learner.goto("/you/growth");
    await expect(learner.getByText("From 5 of 6.", { exact: false })).toBeVisible();
    await expect(learner.getByText("From 3 of 4.", { exact: false })).toBeVisible();
    await expect(learner.getByText("0 of the 5 answers after a gap of three days or more needed.", { exact: false })).toBeVisible();
    await expect(learner.getByText("Not enough evidence yet")).toBeVisible();
    await accessible(learner);
    await learner.screenshot({ path: `test-results/${process.env.LEARNING_PATH}-day-one.png`, fullPage: true });
  });

  test("four days later: delayed recall completes the evidence, and the score adds up", async ({ browser }) => {
    await psql("-c", `alter table public.quiz_responses disable trigger user;
      update public.quiz_attempts set started_at = started_at - interval '4 days', finished_at = finished_at - interval '4 days' where user_id = ${mine};
      update public.quiz_responses set answered_at = answered_at - interval '4 days' where user_id = ${mine};
      alter table public.quiz_responses enable trigger user;
      update public.review_items set due_at = due_at - interval '4 days' where user_id = ${mine};`);
    const learner = await as(browser, LEARNER);
    for (const [i, { card, quiz }] of steps.entries()) {
      await learner.goto("/you/growth");
      await expect(learner.getByRole("heading", { name: "Ready to review" })).toBeVisible();
      await learner.locator(`a[href^="/c/${card.slug}"]`).first().click();
      await expect(learner.getByRole("heading", { name: card.title })).toBeVisible();
      await take(learner, quiz.questions, i === 0 ? [] : [pick(1, "understanding")]);
    }
    await learner.goto("/you/growth");
    // 40% of 5/6, 30% of 9/10, 20% of 3/4 and 10% of one quiz improved out of two: 33.3 + 27 + 15 + 5.
    for (const evidence of ["From 5 of 6.", "From 9 of 10.", "From 3 of 4.", "From 2 quizzes taken again."]) {
      await expect(learner.getByText(evidence, { exact: false })).toBeVisible();
    }
    await expect(learner.getByText("Not enough evidence")).toHaveCount(0);
    await expect(learner.getByText("80", { exact: true })).toBeVisible();
    await expect(learner.getByRole("heading", { name: "What VAI changed, and why" })).toBeVisible();
    await accessible(learner);
    await learner.screenshot({ path: `test-results/${process.env.LEARNING_PATH}-day-five.png`, fullPage: true });
  });

  test("nobody else can see it, and practice without an account keeps nothing", async ({ browser, page }) => {
    const staff = await as(browser, TEST_IDENTITIES.adminA, ["admin", "moderator"]);
    await staff.goto("/you/growth");
    await expect(staff.getByText("No evidence yet")).toBeVisible();
    const before = await psql("-c", "select count(*) from public.quiz_responses");
    await page.goto(`/c/${steps[0]!.card.slug}`);
    await page.getByRole("button", { name: "Practise" }).click();
    const first = steps[0]!.quiz.questions[0]!;
    await page.getByLabel(first.options.find((o) => (first.answer as string[]).includes(o.id))!.text, { exact: true }).check();
    await page.getByRole("button", { name: "Check my answer" }).click();
    await expect(page.getByText("That’s right.")).toBeVisible();
    expect(await psql("-c", "select count(*) from public.quiz_responses")).toBe(before);
  });
});
