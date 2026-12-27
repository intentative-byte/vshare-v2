import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { asService, localEnv, signInAs, TEST_IDENTITIES } from "./support/local-supabase";

/**
 * One piece of real work from each producer, from upload to release and back.
 *
 * Real services on 127.0.0.1 (scripts/local-stack.mjs), a real browser, a real
 * video and a real artwork. The media is never stored in Git, so the suite
 * reads it from ORIGINALS_FIXTURES and skips, saying so, when it is not there.
 * docs/VSHARES_ORIGINALS_INTAKE.md has the commands.
 */

const env = localEnv();
const folder = process.env.ORIGINALS_FIXTURES ?? "";
const secret = process.env.INTAKE_WORKER_SECRET ?? "";
const databaseUrl = process.env.LOCAL_DATABASE_URL ?? "";
const SHADOW = "the-measure-of-a-shadow";
const SPROUT = "from-the-tiniest-sprout";
const VIDEO = "wisdom-files-the-measure-of-a-shadow";
const ready = env !== null && secret !== "" && databaseUrl !== "" && existsSync(join(folder, `${VIDEO}.mp4`));

const run = promisify(execFile);
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const manifestOf = (id: string) => JSON.parse(readFileSync(`docs/intake/${id}.json`, "utf8"));

test.describe.configure({ mode: "serial" });

test.describe("originals, from upload to release", () => {
  test.skip(!ready, "needs the local stack, a worker secret and the media in ORIGINALS_FIXTURES");
  // One pass through a shared database. Phones come first, so it runs as one.
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "stateful: runs once, on the phone profile"));

  let claude = "";
  let media: Record<string, string> = {};

  const tick = async (request: APIRequestContext) => {
    const response = await request.post("/api/internal/originals", { headers: { authorization: `Bearer ${secret}` } });
    expect(response.status()).toBe(200);
    return (await response.json()).data as { checked: Array<{ contentId: string; state: string }>; publisher: { ran: boolean; reason?: string; items: Array<{ contentId: string; result: string }> } };
  };
  const api = (request: APIRequestContext, method: string, path: string, data?: unknown, token = claude) =>
    request.fetch(`/api/intake/v1/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(Buffer.isBuffer(data) ? { "content-type": "application/octet-stream" } : {}) },
      data: data as string | Buffer | undefined,
    });
  const batch = (items: unknown[], key = `e2e-${Date.now()}-${Math.random()}`) => ({ idempotency_key: key, items });
  const card = async (slug: string) =>
    (await asService<Array<{ id: string; status: string; current_version_id: string }>>(env!, `/rest/v1/content_items?slug=eq.${slug}&select=id,status,current_version_id`))[0]!;
  const as = async (browser: Browser, email: string, roles: Array<"admin" | "moderator">) => {
    const page = await (await browser.newContext({ baseURL: "http://127.0.0.1:3100" })).newPage();
    await signInAs(page, env!, email, roles);
    return page;
  };
  const founder = (browser: Browser) => as(browser, TEST_IDENTITIES.adminA, ["admin", "moderator"]);
  const reviewer = (browser: Browser) => as(browser, TEST_IDENTITIES.moderatorB, ["moderator"]);
  const accessible = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  test("an administrator opens intake and creates the producers", async ({ browser, page }) => {
    for (const path of ["/admin/originals", "/studio"]) expect((await page.goto(path))?.status()).toBe(404);
    await signInAs(page, env!, TEST_IDENTITIES.ordinary);
    for (const path of ["/admin/originals", "/studio"]) expect((await page.goto(path))?.status()).toBe(404);

    const admin = await founder(browser);
    await admin.goto("/admin/originals");
    await admin.getByRole("button", { name: "Turn intake on" }).click();
    await expect(admin.getByRole("status")).toHaveText("Intake is now on.");
    for (const [slug, name, mine] of [["dot", "Dot Davinci", true], ["claude", "Claude", false]] as const) {
      await admin.getByLabel("Producer id").fill(slug);
      await admin.getByLabel("Name", { exact: true }).fill(name);
      await admin.getByLabel("This producer is me").setChecked(mine);
      await admin.getByRole("button", { name: "Save producer" }).click();
      await expect(admin.getByText(`${name} (${slug})`)).toBeVisible();
    }
    await admin.getByRole("button", { name: "Create a 30-day credential for claude" }).click();
    claude = (await admin.locator("code").textContent()) ?? "";
    expect(claude).toMatch(/^vsi_[0-9a-f]{64}$/);
    await accessible(admin);
  });

  test("strangers and bad requests are turned away", async ({ request }) => {
    expect((await request.post("/api/intake/v1/batches", { data: batch([{}]) })).status()).toBe(401);
    expect((await api(request, "POST", "batches", batch([{}]), `vsi_${"0".repeat(64)}`)).status()).toBe(401);
    expect((await request.post("/api/internal/originals")).status()).toBe(404);
    expect((await request.post("/api/internal/originals", { headers: { authorization: "Bearer wrong" } })).status()).toBe(404);
    expect((await api(request, "POST", "batches", "{not json")).status()).toBe(422);

    const incomplete = manifestOf(SPROUT);
    delete incomplete.rights;
    const mixed = await (await api(request, "POST", "batches", batch([incomplete, { ...manifestOf(SPROUT), producer: "dot" }, "words"]))).json();
    expect(mixed.data.items.map((i: { state: string }) => i.state)).toEqual(["refused", "refused", "refused"]);
    expect(Object.keys(mixed.data.items[0].fields)).toContain("rights");
  });

  test("Claude submits an artwork from the command line, twice, safely", async ({ request }) => {
    const [item] = (await (await api(request, "POST", "batches", batch([manifestOf(SPROUT)]))).json()).data.items;
    expect(item.state).toBe("receiving");
    const path = `submissions/${item.submissionId}/files/media`;
    const real = readFileSync(join(folder, `${SPROUT}.jpg`));

    const changed = Buffer.from(real);
    changed[changed.length - 100]! ^= 1;
    const wrong = await api(request, "PUT", path, changed);
    expect(wrong.status()).toBe(422);
    expect((await wrong.json()).error.message).toContain("SHA-256");
    expect((await api(request, "PUT", path, real.subarray(0, 1000))).status()).toBe(422);
    expect((await api(request, "PUT", path, Buffer.concat([real, Buffer.from("x")]))).status()).toBe(422);
    expect((await api(request, "POST", `submissions/${item.submissionId}/complete`)).status()).toBe(409);

    const submit = () =>
      run("node", ["scripts/originals.mjs", "submit", `docs/intake/${SPROUT}.json`, "--dir", folder], {
        env: { ...process.env, VSHARES_INTAKE_URL: "http://127.0.0.1:3100", VSHARES_INTAKE_TOKEN: claude },
      });
    expect((await submit()).stdout).toContain(`${SPROUT}: queued`);
    expect((await submit()).stdout).toContain(`${SPROUT}: queued`);
    expect(await asService(env!, `/rest/v1/intake_submissions?content_key=eq.${SPROUT}&select=id`)).toHaveLength(1);
  });

  test("a renamed file is refused even with a matching hash", async ({ request }) => {
    const page = Buffer.from("<!doctype html><script>alert(document.domain)</script>");
    const manifest = manifestOf(SPROUT);
    manifest.content_id = "a-renamed-web-page";
    manifest.files.media = { ...manifest.files.media, bytes: page.length, sha256: sha256(page) };
    const [item] = (await (await api(request, "POST", "batches", batch([manifest]))).json()).data.items;
    const response = await api(request, "PUT", `submissions/${item.submissionId}/files/media`, page);
    expect(response.status()).toBe(422);
    expect((await response.json()).error.message).toContain("refused");
  });

  test("Dot uploads the video in the studio", async ({ browser }) => {
    const page = await founder(browser);
    await page.goto("/studio");
    await accessible(page);
    // The committed manifest says Claude made it. The studio sends as the
    // person signed in, so this copy differs in that one field.
    const manifest = {
      name: `${SHADOW}.json`,
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...manifestOf(SHADOW), producer: "dot" })),
    };
    const file = (end: string, mimeType: string) => ({ name: VIDEO + end, mimeType, buffer: readFileSync(join(folder, VIDEO + end)) });
    await page.getByLabel("Manifests and files").setInputFiles(manifest);
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "not chosen" })).toBeVisible();
    await page.getByLabel("Manifests and files").setInputFiles([manifest, file(".mp4", "video/mp4"), file(".vtt", "text/vtt")]);
    await page.getByRole("button", { name: "Submit for review" }).click();
    await expect(page.getByText("Received. Waiting to be checked")).toBeVisible();
  });

  test("a lost file and a dead worker are both recovered from", async ({ request }) => {
    const [sub] = await asService<Array<{ id: string }>>(env!, `/rest/v1/intake_submissions?content_key=eq.${SHADOW}&select=id`);
    const [stored] = await asService<Array<{ storage_key: string }>>(env!, `/rest/v1/intake_files?submission_id=eq.${sub!.id}&role=eq.captions&select=storage_key`);
    const object = `/storage/v1/object/vshares-originals/${stored!.storage_key}`;
    await asService(env!, object, { method: "DELETE" });

    const first = await tick(request);
    expect(first.checked).toContainEqual({ contentId: SHADOW, state: "queued" });
    expect(first.checked).toContainEqual({ contentId: SPROUT, state: "in_review" });

    await fetch(`${env!.supabaseUrl}${object}`, {
      method: "POST",
      headers: { apikey: env!.serviceKey, authorization: `Bearer ${env!.serviceKey}`, "content-type": "text/vtt" },
      body: readFileSync(join(folder, `${VIDEO}.vtt`)),
    });
    await asService(env!, `/rest/v1/intake_submissions?id=eq.${sub!.id}`, { method: "PATCH", body: { next_attempt_at: new Date().toISOString() } });
    // A worker takes the job and dies: its one-second lease runs out.
    await asService(env!, "/rest/v1/rpc/intake_claim", { method: "POST", body: { p_lease_seconds: 1 } });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect((await tick(request)).checked).toEqual([{ contentId: SHADOW, state: "in_review" }]);
  });

  test("drafts are invisible to the public, by every route", async ({ request, page }) => {
    media = {};
    for (const slug of [SHADOW, SPROUT]) {
      const { id, status } = await card(slug);
      expect(status).toBe("draft");
      const [row] = await asService<Array<{ id: string; storage_key: string }>>(env!, `/rest/v1/first_party_media?content_id=eq.${id}&select=id,storage_key`);
      media[slug] = row!.id;
      expect((await request.get(`/c/${slug}`)).status()).toBe(404);
      for (const asset of ["file", "captions", "poster", "../file"]) expect((await request.get(`/media/${row!.id}/${asset}`)).status()).toBe(404);
      const anon = { apikey: env!.anonKey, authorization: `Bearer ${env!.anonKey}` };
      for (const kind of ["public", "authenticated"]) {
        const direct = await fetch(`${env!.supabaseUrl}/storage/v1/object/${kind}/vshares-originals/${row!.storage_key}`, { headers: anon });
        expect(direct.ok).toBe(false);
      }
      expect(await (await fetch(`${env!.supabaseUrl}/rest/v1/first_party_media?select=id`, { headers: anon })).json()).toEqual([]);
    }
    await page.goto("/learn");
    await expect(page.getByRole("heading", { name: "VSHARES Originals" })).toHaveCount(0);
  });

  test("reviewers see the work itself and decide on that exact revision", async ({ browser }) => {
    const decide = async (page: Page, title: string, rationale: string) => {
      await page.goto("/admin/editorial");
      const item = page.locator("details").filter({ hasText: title }).first();
      await item.locator("summary").first().click();
      await expect(item.getByText("The work under review")).toBeVisible();
      await item.getByLabel(/^decision/i).selectOption("approve");
      await item.getByLabel(/rationale/i).fill(rationale);
      await item.getByRole("button", { name: /record decision/i }).click();
      await expect(item.getByText(/meets the approval quorum/i).first()).toBeVisible();
      return item;
    };
    const independent = await reviewer(browser);
    const item = await decide(independent, "The Measure of a Shadow", "Watched it through and compared every number with the sources.");
    // Staff can preview a draft: the file loads for them and nobody else.
    await expect.poll(() => item.locator("video").evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0);
    await decide(await founder(browser), "From the Tiniest Sprout", "Checked the line against Legge and looked at the artwork.");
  });

  test("nothing is released until links are checked and an administrator says so", async ({ browser, request }) => {
    const admin = await founder(browser);
    await admin.goto("/admin/originals");
    await expect(admin.getByRole("button", { name: /Approve release of From the Tiniest Sprout/ })).toBeDisabled();
    // The real check, against the real sources, one named card at a time.
    for (const slug of [SHADOW, SPROUT]) {
      const { stdout } = await run("node", ["scripts/check-links.mjs", `--slug=${slug}`], { env: { ...process.env, DATABASE_URL: databaseUrl } });
      expect(stdout).toContain("1/1 reachable");
    }
    await admin.reload();
    for (const title of ["The Measure of a Shadow", "From the Tiniest Sprout"]) {
      await admin.getByRole("button", { name: new RegExp(`Approve release of .*${title}`) }).click();
      await expect(admin.getByRole("status")).toHaveText("Release approved for this exact file.");
    }
    expect((await tick(request)).publisher).toMatchObject({ ran: false, reason: "publisher_disabled" });
    expect((await card(SPROUT)).status).toBe("draft");
    await admin.getByRole("button", { name: "Turn publisher on" }).click();
    await expect(admin.getByRole("status")).toHaveText("Publisher is now on.");
    const { publisher } = await tick(request);
    expect(publisher.items.map((i) => i.result)).toEqual(["released", "released"]);
  });

  test("a signed-out phone can watch, read and use it", async ({ page, request }) => {
    const requested: string[] = [];
    page.on("request", (r) => requested.push(r.url()));
    await page.goto("/learn");
    await expect(page.getByRole("heading", { name: "VSHARES Originals" })).toBeVisible();
    await expect(page.getByText("That is all of them for now.")).toBeVisible();
    const video = page.locator("video");
    await expect(video).toHaveCount(1);
    await page.waitForTimeout(1000);
    expect(await video.evaluate((v: HTMLVideoElement) => [v.paused, v.autoplay, v.loop, v.currentTime])).toEqual([true, false, false, 0]);
    await accessible(page);

    await page.goto(`/c/${SHADOW}`);
    await expect(page.getByText(/^Fiction\./)).toBeVisible();
    await expect(page.getByText(/Created by Dot Davinci/)).toBeVisible();
    await accessible(page);
    const player = page.locator("video");
    await player.evaluate((v: HTMLVideoElement) => {
      v.muted = true;
      return v.play();
    });
    await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.5);
    expect(await player.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight, Math.round(v.duration)])).toEqual([1080, 1920, 58]);
    await expect.poll(() => player.evaluate((v: HTMLVideoElement) => [v.textTracks[0]?.mode, v.textTracks[0]?.cues?.length])).toEqual(["showing", 17]);
    await player.evaluate((v: HTMLVideoElement) => void (v.currentTime = 40));
    await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(40);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await player.evaluate((v: HTMLVideoElement) => v.pause());
    await page.getByRole("button", { name: "Read the transcript" }).click();
    await expect(page.getByText("Find one honest piece").last()).toBeVisible();
    await page.screenshot({ path: "test-results/originals-video-mobile.png" });

    await page.goto(`/c/${SPROUT}`);
    const art = page.getByRole("img", { name: /small bright green sprout/ });
    await expect.poll(() => art.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(2160);
    await accessible(page);
    await page.screenshot({ path: "test-results/originals-sprout-mobile.png" });
    expect(requested.every((url) => url.startsWith("http://127.0.0.1:3100") || url.startsWith("data:") || url.startsWith("blob:"))).toBe(true);

    const file = `/media/${media[SHADOW]}/file`;
    const whole = await request.get(file);
    expect(sha256(await whole.body())).toBe(manifestOf(SHADOW).files.media.sha256);
    if (process.env.E2E_ACCESS_PASSWORD) {
      // Behind the staging password, released media is still closed to anyone without it.
      for (const path of [file, `/media/${media[SHADOW]}/captions`, `/_next/image?url=${encodeURIComponent(file)}&w=640&q=75`]) {
        expect((await fetch(`http://127.0.0.1:3100${path}`)).status).toBe(401);
      }
    }
    const part = await request.get(file, { headers: { range: "bytes=100-199" } });
    expect([part.status(), (await part.body()).length, part.headers()["content-range"]]).toEqual([206, 100, `bytes 100-199/${manifestOf(SHADOW).files.media.bytes}`]);
    expect((await request.get(file, { headers: { "if-none-match": whole.headers().etag! } })).status()).toBe(304);
    expect(whole.headers()).toMatchObject({ "content-type": "video/mp4", "x-content-type-options": "nosniff", "cache-control": "private, no-cache" });
  });

  test("the emergency stop ends playback at once and can be lifted", async ({ browser, request }) => {
    const admin = await founder(browser);
    await admin.goto("/admin/originals");
    await admin.getByRole("button", { name: "Turn emergency stop on" }).click();
    await expect(admin.getByRole("status")).toHaveText("Emergency stop is now on.");
    const file = `/media/${media[SHADOW]}/file`;
    expect((await request.get(file)).status()).toBe(404);
    expect((await request.get(file, { headers: { "if-none-match": `"${manifestOf(SHADOW).files.media.sha256}"` } })).status()).toBe(404);
    expect((await api(request, "POST", "batches", batch([manifestOf(SPROUT)]))).status()).toBe(503);
    await admin.getByRole("button", { name: "Turn emergency stop off" }).click();
    await expect(admin.getByRole("status")).toHaveText("Emergency stop is now off.");
    expect((await request.get(file)).status()).toBe(200);
  });

  test("a changed file is a new revision, and takes the live card down until reviewed", async ({ request }) => {
    const manifest = { ...manifestOf(SPROUT), revision: 2, reflection: "Name one small thing and give it ten minutes before tonight." };
    const before = await card(SPROUT);
    const [item] = (await (await api(request, "POST", "batches", batch([manifest]))).json()).data.items;
    expect((await api(request, "PUT", `submissions/${item.submissionId}/files/media`, readFileSync(join(folder, `${SPROUT}.jpg`)))).status()).toBe(200);
    await api(request, "POST", `submissions/${item.submissionId}/complete`);
    await tick(request);
    const after = await card(SPROUT);
    expect(after.status).toBe("pending");
    expect(after.current_version_id).not.toBe(before.current_version_id);
    expect((await request.get(`/c/${SPROUT}`)).status()).toBe(404);
    expect((await request.get(`/media/${media[SPROUT]}/file`)).status()).toBe(404);
  });

  test("a faulty video is taken down, and its history stays", async ({ browser, request, page }) => {
    const admin = await founder(browser);
    await admin.goto("/admin/originals");
    const row = admin.getByRole("listitem").filter({ hasText: SHADOW }).first();
    await row.getByLabel("Reason for taking it down").fill("The caption at the end is wrong.");
    await row.getByRole("button", { name: "Take down and revoke the file" }).click();
    await expect(admin.getByRole("status")).toContainText("can no longer be played");
    expect((await request.get(`/media/${media[SHADOW]}/file`)).status()).toBe(404);
    expect((await request.get(`/c/${SHADOW}`)).status()).toBe(404);
    await page.goto("/learn");
    await expect(page.locator("video")).toHaveCount(0);
    const { id } = await card(SHADOW);
    expect(await asService(env!, `/rest/v1/editorial_decisions?content_id=eq.${id}&select=id`)).toHaveLength(1);
    const actions = await asService<Array<{ action: string }>>(env!, `/rest/v1/audit_log?target_id=eq.${id}&select=action&order=id`);
    expect(actions.map((a) => a.action)).toEqual(["card.link_check", "release.approved", "card.approve", "card.archive", "media.revoked"]);
  });

  test("a revoked credential stops working at once", async ({ browser, request }) => {
    expect((await api(request, "GET", "submissions")).status()).toBe(200);
    const admin = await founder(browser);
    await admin.goto("/admin/originals");
    await admin.getByRole("button", { name: "Revoke claude service" }).click();
    await expect(admin.getByRole("status")).toHaveText("Credential revoked.");
    expect((await api(request, "GET", "submissions")).status()).toBe(401);
  });
});
