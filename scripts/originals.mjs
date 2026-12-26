// Prepares and submits VSHARES Originals from the command line. It uses the
// same interface as the studio page. docs/VSHARES_ORIGINALS_INTAKE.md
//
//   node scripts/originals.mjs prepare <manifest.json> --media <file> [--captions <file.vtt|.srt>] [--poster <file>]
//       Fills in `files` from the real files: name, type, size, hash, dimensions.
//       Changes nothing else, and never fills in evidence for you.
//   node scripts/originals.mjs submit <manifest.json>... [--dir <folder holding the files>]
//   node scripts/originals.mjs status
//
// submit and status read the credential from VSHARES_INTAKE_TOKEN and the
// address from VSHARES_INTAKE_URL. The credential is never printed or stored.
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { inspect, parseCaptions } from "../src/modules/originals/inspect.ts";

const [command, ...rest] = process.argv.slice(2);
const options = {};
const paths = [];
for (let i = 0; i < rest.length; i += 1) {
  if (rest[i].startsWith("--")) options[rest[i].slice(2)] = rest[(i += 1)];
  else paths.push(rest[i]);
}

const stop = (message) => {
  console.error(message);
  process.exit(1);
};
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function srtToVtt(text) {
  return `WEBVTT\n\n${text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2")
    .trim()}\n`;
}

function prepare() {
  const [path] = paths;
  if (!path || !options.media) stop("Usage: prepare <manifest.json> --media <file> [--captions <file>] [--poster <file>]");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  const describe = (file) => {
    const bytes = readFileSync(file);
    return { filename: basename(file), bytes: bytes.length, sha256: sha256(bytes), data: bytes };
  };

  const media = describe(options.media);
  const found = inspect(media.data);
  const files = {
    media: {
      filename: media.filename, mime: found.mime, bytes: media.bytes, sha256: media.sha256,
      width: found.width, height: found.height, duration_seconds: found.durationSeconds,
    },
    captions: null,
    poster: null,
  };
  if (options.captions) {
    let file = options.captions;
    if (file.endsWith(".srt")) {
      const converted = file.replace(/\.srt$/, ".vtt");
      writeFileSync(converted, srtToVtt(readFileSync(file, "utf8")));
      file = converted;
    }
    const captions = describe(file);
    parseCaptions(captions.data);
    files.captions = { filename: captions.filename, mime: "text/vtt", bytes: captions.bytes, sha256: captions.sha256 };
  }
  if (options.poster) {
    const poster = describe(options.poster);
    files.poster = { filename: poster.filename, mime: inspect(poster.data).mime, bytes: poster.bytes, sha256: poster.sha256 };
  }
  writeFileSync(path, `${JSON.stringify({ ...manifest, files }, null, 2)}\n`);
  for (const note of found.notes) console.log(`Note: ${note}`);
  console.log(`${path}: described ${Object.values(files).filter(Boolean).length} file(s).`);
}

async function call(method, path, body) {
  const base = process.env.VSHARES_INTAKE_URL;
  const token = process.env.VSHARES_INTAKE_TOKEN;
  if (!base || !token) stop("Set VSHARES_INTAKE_URL and VSHARES_INTAKE_TOKEN.");
  const { protocol, hostname } = new URL(base);
  if (protocol !== "https:" && hostname !== "127.0.0.1" && hostname !== "localhost") stop("Use an https address.");
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(new URL(`/api/intake/v1/${path}`, base), {
        method, body, headers: { authorization: `Bearer ${token}` },
      });
      if (response.status < 500 || attempt === 4) return await response.json();
    } catch (error) {
      if (attempt === 4) throw error;
    }
    // Every step is safe to repeat.
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
  }
}

const show = (item) => {
  console.log(`${item.contentId ?? "(no content_id)"}: ${item.state}${item.lastError ? ` (${item.lastError})` : ""}`);
  if (item.reason) console.log(`  ${item.reason}`);
  for (const [field, text] of Object.entries(item.fields ?? {})) console.log(`  ${field}: ${text}`);
  for (const check of item.report?.checks ?? []) if (check.status === "fail") console.log(`  ${check.id}: ${check.detail}`);
};

async function submit() {
  if (paths.length === 0) stop("Usage: submit <manifest.json>... [--dir <folder>]");
  const manifests = paths.map((path) => ({ path, manifest: JSON.parse(readFileSync(path, "utf8")) }));
  const batch = await call("POST", "batches", JSON.stringify({ idempotency_key: randomUUID(), items: manifests.map((m) => m.manifest) }));
  if (!batch.ok) stop(batch.error.message);

  let refused = 0;
  for (const [index, item] of batch.data.items.entries()) {
    let result = item;
    if (item.state === "receiving") {
      const { path, manifest } = manifests[index];
      for (const [role, file] of Object.entries(manifest.files)) {
        if (!file || item.files[role]?.stored) continue;
        const sent = await call("PUT", `submissions/${item.submissionId}/files/${role}`, readFileSync(join(options.dir ?? dirname(path), file.filename)));
        if (!sent.ok) {
          result = { ...item, reason: `${file.filename}: ${sent.error.message}` };
          refused += 1;
        }
      }
      if (!result.reason) {
        const done = await call("POST", `submissions/${item.submissionId}/complete`);
        result = done.ok ? done.data : { ...item, reason: done.error.message };
      }
    }
    if (result.state === "refused") refused += 1;
    show(result);
  }
  if (refused > 0) process.exit(1);
}

if (command === "prepare") prepare();
else if (command === "submit") await submit();
else if (command === "status") {
  const list = await call("GET", "submissions");
  if (!list.ok) stop(list.error.message);
  list.data.submissions.forEach(show);
} else stop("Usage: node scripts/originals.mjs prepare|submit|status");
