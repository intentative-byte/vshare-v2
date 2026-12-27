// Checks a private staging copy from outside: that strangers get nothing, that
// the password lets you in, and that a 50 MB upload survives the host.
//
//   STAGING_PASSWORD=... node scripts/check-staging.mjs https://<address>
//   STAGING_PASSWORD=... VSHARES_INTAKE_TOKEN=... node scripts/check-staging.mjs https://<address> --upload
//
// Without STAGING_PASSWORD it checks only what a stranger and an upload meet, so
// nobody has to be given the password; it says what it left out.
//
// --upload needs Intake switched on and the key of a producer named "claude", as
// in docs/intake. It sends one 50 MB test file and never submits it for checking,
// so no card is made. The scheduled job deletes the file after a day; without
// that job it stays in the private store.
// Neither secret is printed.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const base = process.argv[2];
const password = process.env.STAGING_PASSWORD;
if (!base) {
  console.error("Give the address.");
  process.exit(2);
}
const local = ["127.0.0.1", "localhost"].includes(new URL(base).hostname);
if (!local && !base.startsWith("https://")) {
  console.error("Use an https address.");
  process.exit(2);
}

let failures = 0;
const check = (name, pass, detail = "") => {
  if (!pass) failures += 1;
  console.log(`  ${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`);
};
const basic = (value) => ({ authorization: `Basic ${Buffer.from(`staging:${value}`).toString("base64")}` });
const get = (path, headers = {}, init = {}) => fetch(new URL(path, base), { redirect: "manual", headers, ...init });

console.log("A stranger");
const id = "00000000-0000-4000-8000-000000000000";
for (const path of ["/", "/learn", "/explore", "/explore/mathematics", "/c/any-card", "/you/growth", "/admin", "/studio", "/sign-in",
  "/auth/callback?code=x", `/media/${id}/file`, `/_next/image?url=%2Fmedia%2F${id}%2Ffile&w=640&q=75`, "/api/ready", "/no-such-page"]) {
  const response = await get(path);
  const body = await response.text();
  check(`${path} is closed`, response.status === 401 && body.length < 200, response.status);
}
check("a page action is closed", (await get("/learn", { "next-action": "x" }, { method: "POST", body: "[]" })).status === 401);
check("a wrong password is refused", (await get("/", basic("not-the-password-at-all"))).status === 401);
const health = await get("/api/health");
check("the host's health check answers, and says only ok", health.status === 200 && (await health.text()) === '{"status":"ok"}');
check("uploads need a producer credential", (await get("/api/intake/v1/submissions")).status === 401);
check("the scheduled job does not exist without its secret", (await get("/api/internal/originals", {}, { method: "POST" })).status === 404);
if (!local) {
  const plain = await fetch(base.replace("https:", "http:"), { redirect: "manual" });
  check("plain http is sent to https", plain.status >= 301 && plain.status <= 308 && plain.headers.get("location")?.startsWith("https:"), plain.status);
}

if (password) {
  console.log("With the password");
  const home = await get("/", basic(password));
  check("the home page opens", home.status === 200, home.status);
  check("search engines are told to stay away", home.headers.get("x-robots-tag")?.includes("noindex"));
  check("the security headers are there", ["content-security-policy", "strict-transport-security", "x-content-type-options"].every((h) => home.headers.has(h)));
  check("it is ready, with its database", (await get("/api/ready", basic(password))).status === 200);
  const subjects = await (await get("/explore", basic(password))).text();
  const count = new Set(subjects.match(/href="\/explore\/[a-z-]+"/g)).size;
  check("all nineteen subjects are there", count === 19, count);
  check("staff pages still need a staff account", (await get("/admin", basic(password))).status === 404);
  check("a draft stays hidden", (await get("/c/getting-to-sleep-nhs-guidance", basic(password))).status === 404);
} else {
  console.log("With the password: NOT CHECKED, no STAGING_PASSWORD was given. Look at these pages yourself.");
}

if (process.argv.includes("--upload")) {
  console.log("A 50 MB upload");
  const token = process.env.VSHARES_INTAKE_TOKEN;
  if (!token) {
    console.error("Set VSHARES_INTAKE_TOKEN.");
    process.exit(2);
  }
  const size = 50 * 1024 * 1024;
  const file = testVideo(size);
  const captions = Buffer.from("WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nAn upload test.\n");
  const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const example = JSON.parse(readFileSync(new URL("../docs/intake/the-measure-of-a-shadow.json", import.meta.url), "utf8"));
  const name = `staging-upload-test-${Date.now()}`;
  const manifest = {
    ...example, content_id: name, title: `Upload test ${Date.now()}, not content`,
    files: {
      media: { filename: "upload-test.mp4", mime: "video/mp4", bytes: size, sha256: sha256(file), width: 1080, height: 1920, duration_seconds: 1 },
      captions: { filename: "upload-test.vtt", mime: "text/vtt", bytes: captions.length, sha256: sha256(captions) },
      poster: null,
    },
  };
  const api = async (method, path, body) => {
    const response = await fetch(new URL(`/api/intake/v1/${path}`, base), { method, body, headers: { authorization: `Bearer ${token}` } });
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      // The host answered in our place: this is the failure being looked for.
      return { ok: false, error: { message: `HTTP ${response.status} from the host` } };
    }
  };
  const batch = await api("POST", "batches", JSON.stringify({ idempotency_key: name, items: [manifest] }));
  const item = batch.data?.items[0];
  check("a submission opens", item?.state === "receiving", batch.error?.message ?? JSON.stringify(item?.state === "receiving" ? item.state : item));
  if (item?.state === "receiving") {
    const started = Date.now();
    const damaged = Buffer.from(file);
    damaged[size - 1] ^= 1;
    const wrong = await api("PUT", `submissions/${item.submissionId}/files/media`, damaged);
    check("a damaged copy is refused by its hash", !wrong.ok && /SHA-256/.test(wrong.error.message), wrong.error?.message);
    const larger = await api("PUT", `submissions/${item.submissionId}/files/media`, Buffer.concat([file, Buffer.alloc(1)])).catch(() => ({ ok: false }));
    check("a larger file is refused", !larger.ok);
    const sent = await api("PUT", `submissions/${item.submissionId}/files/media`, file);
    check("exactly 50 MB is stored", sent.ok, sent.error?.message ?? `${Math.round((Date.now() - started) / 1000)}s for all three`);
    const state = await api("GET", `submissions/${item.submissionId}`);
    check("it is waiting, and nothing was submitted for review", state.data?.state === "receiving", state.data?.state);
  }
}

console.log(failures ? `\n${failures} failed. Do not use this copy yet.` : "\nAll passed.");
process.exit(failures ? 1 : 0);

/** A valid one-second MP4 header with filler where the picture would be. */
function testVideo(size) {
  const box = (type, ...parts) => {
    const body = Buffer.concat(parts);
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length + 8);
    head.write(type, 4, "latin1");
    return Buffer.concat([head, body]);
  };
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(1000, 16);
  const hdlr = Buffer.alloc(25);
  hdlr.write("vide", 8, "latin1");
  const entry = Buffer.alloc(86);
  entry.writeUInt32BE(86);
  entry.write("avc1", 4, "latin1");
  entry.writeUInt16BE(1080, 32);
  entry.writeUInt16BE(1920, 34);
  const stsd = Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]), entry]);
  const head = Buffer.concat([
    box("ftyp", Buffer.from("isom\0\0\0\0isom", "latin1")),
    box("moov", box("mvhd", mvhd), box("trak", box("mdia", box("hdlr", hdlr), box("minf", box("stbl", box("stsd", stsd)))))),
  ]);
  return Buffer.concat([head, box("mdat", Buffer.alloc(size - head.length - 8, 0x5a))]);
}
