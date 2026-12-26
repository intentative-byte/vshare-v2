import { z } from "zod";

/**
 * The VSHARES Originals intake contract, version 1.0.
 *
 * One manifest describes one piece of our own work: what it is, what it
 * teaches, what it rests on, who owns every part of it, and the exact files.
 * Every producer uses the same one. Nothing optional is silently absent: a
 * field that does not apply is an explicit null, with a reason where the
 * absence matters. docs/VSHARES_ORIGINALS_INTAKE.md is the guide.
 */

export const MANIFEST_VERSION = "1.0";

/** Limits shared by the schema, the upload route and the storage bucket. */
export const MEDIA_LIMITS = {
  videoBytes: 50 * 1024 * 1024,
  imageBytes: 8 * 1024 * 1024,
  captionsBytes: 200 * 1024,
  posterBytes: 1024 * 1024,
  videoSeconds: 600,
  batchItems: 20,
} as const;

/** "TODO" is not evidence. */
const placeholder = /^\W*(todo|tbc|tbd|tba|unknown|n\/?a|none|placeholder|lorem ipsum|xxx+|\?+|\.+)\W*$/i;

const text = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !placeholder.test(value), "Replace the placeholder with the real information.");

const slug = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lower-case words joined by single hyphens.");

const httpsUrl = z
  .string()
  .max(2000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.username === "" && url.password === "";
    } catch {
      return false;
    }
  }, "Use a full https address.");

const sha256 = z.string().regex(/^[0-9a-f]{64}$/, "A SHA-256 is 64 lower-case hex characters.");
const filename = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/, "Use letters, digits, dot, dash and underscore.");
const reference = slug(1, 40);

const source = z.strictObject({
  id: reference,
  url: httpsUrl,
  title: text(2, 200),
  publisher: text(2, 120),
  author: text(2, 120).nullable(),
  kind: z.enum(["primary", "secondary"]),
  /** The day the producer actually opened the page. */
  retrieved_on: z.iso.date(),
});

const claim = z.strictObject({
  id: reference,
  claim: text(10, 400),
  source_id: reference,
  /** The passage from the source, word for word, that supports the claim. */
  passage: text(10, 1500),
});

const quote = z.strictObject({
  text: text(5, 1000),
  author: text(2, 120),
  work: text(2, 200),
  translator: text(2, 120).nullable(),
  /** Whoever reads it aloud, when it is spoken. */
  reader: text(2, 120).nullable(),
  source_id: reference,
  /** Why we may use these words. */
  rights_basis: text(10, 400),
});

const component = z.strictObject({
  /** Script, artwork, voice, music, font, recording and so on. */
  what: text(2, 120),
  holder: text(2, 120),
  licence: text(2, 200),
  url: httpsUrl.nullable(),
  permits_publication: z.boolean(),
});

const media = z.strictObject({
  filename,
  mime: z.enum(["video/mp4", "image/png", "image/jpeg", "image/webp"]),
  bytes: z.int().min(1).max(MEDIA_LIMITS.videoBytes),
  sha256,
  width: z.int().min(1).max(8192),
  height: z.int().min(1).max(8192),
  duration_seconds: z.number().positive().max(MEDIA_LIMITS.videoSeconds).nullable(),
});

export const manifestSchema = z
  .strictObject({
    manifest_version: z.literal(MANIFEST_VERSION),
    /** Permanent. It becomes the public address, /c/<content_id>. */
    content_id: slug(8, 90),
    /** Raise it by one for every corrected submission. */
    revision: z.int().min(1).max(10_000),
    producer: slug(2, 40),
    kind: z.enum(["video", "image"]),
    title: text(10, 120),
    series: z
      .strictObject({ id: slug(2, 60), name: text(2, 100), episode: z.int().min(0).max(9999), chapter: text(1, 100).nullable() })
      .nullable(),
    category: slug(2, 60),
    topic: slug(2, 60),
    tags: z.array(slug(2, 40)).min(1).max(10),
    audience: text(5, 200),
    level: z.enum(["beginner", "intermediate", "advanced"]),
    language: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, "Use a language tag such as en-GB."),
    summary: text(40, 600),
    value_learned: z.array(text(10, 240)).min(1).max(3),
    reflection: text(10, 300),
    fiction: z.strictObject({
      is_fiction: z.boolean(),
      /** What is invented and what is real. Shown to the public. */
      notice: text(10, 500).nullable(),
    }),
    sources: z.array(source).min(1).max(20),
    claims: z.array(claim).max(30),
    /** Required, and shown to reviewers, when `claims` is empty. */
    no_factual_claims_reason: text(20, 500).nullable(),
    quotes: z.array(quote).max(20),
    credits: z.strictObject({
      created_by: z.literal("Dot Davinci"),
      others: z.array(z.strictObject({ role: text(2, 80), name: text(2, 120) })).max(20),
    }),
    rights: z.strictObject({
      /** Someone has checked every component below and may legally publish them. */
      confirmed: z.literal(true, "Rights must be confirmed before anything is submitted."),
      confirmed_by: text(2, 120),
      components: z.array(component).min(1).max(30),
    }),
    ai_disclosure: z.strictObject({
      used: z.boolean(),
      statement: text(10, 500),
      tools: z.array(z.strictObject({ name: text(2, 120), used_for: text(3, 200), licence: text(2, 200) })).max(20),
    }),
    /** Every word spoken, or every word shown on a still image. */
    transcript: text(3, 20_000),
    /** What someone who cannot see it needs to know. */
    alt_text: text(20, 1000),
    files: z.strictObject({
      media,
      captions: z
        .strictObject({
          filename,
          mime: z.literal("text/vtt"),
          bytes: z.int().min(10).max(MEDIA_LIMITS.captionsBytes),
          sha256,
        })
        .nullable(),
      poster: z
        .strictObject({
          filename,
          mime: z.enum(["image/png", "image/jpeg", "image/webp"]),
          bytes: z.int().min(1).max(MEDIA_LIMITS.posterBytes),
          sha256,
        })
        .nullable(),
    }),
  })
  .superRefine((m, context) => {
    const problem = (path: (string | number)[], message: string) =>
      context.addIssue({ code: "custom", path, message });

    const isVideo = m.kind === "video";
    if (isVideo !== (m.files.media.mime === "video/mp4")) {
      problem(["files", "media", "mime"], "The file type does not match `kind`.");
    }
    if (isVideo && m.files.captions === null) problem(["files", "captions"], "A video needs captions.");
    if (isVideo && m.files.media.duration_seconds === null) {
      problem(["files", "media", "duration_seconds"], "A video needs its duration.");
    }
    if (!isVideo) {
      if (m.files.media.duration_seconds !== null) problem(["files", "media", "duration_seconds"], "Use null for an image.");
      if (m.files.captions !== null) problem(["files", "captions"], "Use null for an image.");
      if (m.files.poster !== null) problem(["files", "poster"], "Use null for an image.");
      if (m.files.media.bytes > MEDIA_LIMITS.imageBytes) problem(["files", "media", "bytes"], "Images may be up to 8 MB.");
    }

    const ids = new Set(m.sources.map((s) => s.id));
    if (ids.size !== m.sources.length) problem(["sources"], "Source ids must be unique.");
    m.claims.forEach((c, i) => {
      if (!ids.has(c.source_id)) problem(["claims", i, "source_id"], "No source has this id.");
    });
    if (new Set(m.claims.map((c) => c.id)).size !== m.claims.length) problem(["claims"], "Claim ids must be unique.");
    m.quotes.forEach((q, i) => {
      if (!ids.has(q.source_id)) problem(["quotes", i, "source_id"], "No source has this id.");
    });

    if ((m.claims.length === 0) !== (m.no_factual_claims_reason !== null)) {
      problem(["no_factual_claims_reason"], "Give a reason when there are no claims, and null when there are.");
    }
    if (m.fiction.is_fiction && m.fiction.notice === null) {
      problem(["fiction", "notice"], "Say what is invented and what is real.");
    }
    if (m.ai_disclosure.used !== m.ai_disclosure.tools.length > 0) {
      problem(["ai_disclosure", "tools"], "List the tools used, or set `used` to false.");
    }
  });

export type Manifest = z.infer<typeof manifestSchema>;
export type FileRole = keyof Manifest["files"];

export const batchSchema = z.strictObject({
  idempotency_key: z.string().regex(/^[A-Za-z0-9._:-]{8,100}$/),
  /** Checked one by one, so a mistake in one item does not refuse the others. */
  items: z.array(z.unknown()).min(1).max(MEDIA_LIMITS.batchItems),
});

/** The published JSON Schema (docs/intake/manifest.schema.json). */
export function manifestJsonSchema() {
  return z.toJSONSchema(manifestSchema, { io: "input" });
}
