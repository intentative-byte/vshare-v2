import {
  buildEvidence,
  classifySafety,
  grade,
  NEAR_DUPLICATE_THRESHOLD,
  titleSimilarity,
  verifySource,
} from "@/factory";
import { classifyClaimSupport } from "@/factory/live/verify-support";
import { InspectionError, inspect, parseCaptions, type Inspection } from "./inspect";
import type { FileRole, Manifest } from "./manifest";

/**
 * The automated quality gate.
 *
 * It can refuse, and it can hand over to people; it cannot approve. A pass
 * here only means a draft is worth a reviewer's time. It reuses the Content
 * Factory's checks for support, sources, safety and usefulness, and adds the
 * ones only a real file can have. Pure, so every rule is tested without a
 * server.
 */

export type Check = {
  id: string;
  /** `fail` quarantines. `attention` is a question for the human reviewer. */
  status: "pass" | "attention" | "fail";
  detail: string;
};

export type GateReport = {
  version: 1;
  verdict: "review" | "quarantine";
  failed: string[];
  checks: Check[];
  /** Always false: only people approve. */
  confersApproval: false;
};

export type GateResult = {
  report: GateReport;
  highImpact: boolean;
  measured: { width: number; height: number; durationSeconds: number | null } | null;
};

export type GateFiles = Partial<Record<FileRole, { bytes: Uint8Array; sha256: string }>>;

const words = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/** Share of the words of `a` that also appear, as often, in `b`. */
export function coverage(a: string, b: string): number {
  const counts = new Map<string, number>();
  for (const word of words(b)) counts.set(word, (counts.get(word) ?? 0) + 1);
  const list = words(a);
  let found = 0;
  for (const word of list) {
    const left = counts.get(word) ?? 0;
    if (left > 0) {
      found += 1;
      counts.set(word, left - 1);
    }
  }
  return list.length === 0 ? 0 : found / list.length;
}

export function runGate(manifest: Manifest, files: GateFiles, otherTitles: string[]): GateResult {
  const checks: Check[] = [];
  const add = (id: string, status: Check["status"], detail: string) => checks.push({ id, status, detail });
  const verdict = (id: string, ok: boolean, good: string, bad: string) => add(id, ok ? "pass" : "fail", ok ? good : bad);

  // 1. The files are the ones the manifest describes.
  for (const role of ["media", "captions", "poster"] as const) {
    const declared = manifest.files[role];
    if (!declared) continue;
    const file = files[role];
    verdict(
      `${role}-hash`,
      file !== undefined && file.sha256 === declared.sha256 && file.bytes.byteLength === declared.bytes,
      "size and SHA-256 match the manifest",
      "the stored file is not the one the manifest describes",
    );
  }

  // 2. They are what they claim to be.
  const look = (id: string, bytes: Uint8Array): Inspection | null => {
    try {
      const found = inspect(bytes);
      for (const note of found.notes) add(`${id}-note`, "attention", note);
      return found;
    } catch (error) {
      if (!(error instanceof InspectionError)) throw error;
      add(`${id}-type`, "fail", error.message);
      return null;
    }
  };

  const declared = manifest.files.media;
  const found = files.media ? look("media", files.media.bytes) : null;
  if (found) {
    verdict("media-type", found.mime === declared.mime, `really is ${found.mime}`, `says ${declared.mime} but is ${found.mime}`);
    verdict(
      "media-dimensions",
      found.width === declared.width && found.height === declared.height,
      `${found.width} by ${found.height}`,
      `the manifest says ${declared.width} by ${declared.height}; the file is ${found.width} by ${found.height}`,
    );
    const short = Math.min(found.width, found.height);
    verdict("media-resolution", short >= (manifest.kind === "video" ? 480 : 800), "large enough to read on a phone", "too small to read on a phone");
    if (manifest.kind === "video") {
      const off = Math.abs((found.durationSeconds ?? 0) - (declared.duration_seconds ?? 0));
      verdict("media-duration", off <= 0.5, `${found.durationSeconds} seconds`, `the file lasts ${found.durationSeconds} seconds, not ${declared.duration_seconds}`);
      const rate = (declared.bytes * 8) / Math.max(found.durationSeconds ?? 1, 1) / 1e6;
      if (rate > 4) add("media-weight", "attention", `${rate.toFixed(1)} Mbit/s is heavy for mobile data; under 4 is comfortable`);
    } else if (declared.bytes > 2 * 1024 * 1024) {
      add("media-weight", "attention", `${(declared.bytes / 1048576).toFixed(1)} MB is heavy for a phone; a JPEG or WebP under 2 MB would do`);
    }
  }
  if (files.poster) {
    const poster = look("poster", files.poster.bytes);
    if (poster) verdict("poster-type", poster.mime === manifest.files.poster?.mime, "poster is a real image", "the poster is not the type it says");
  }

  // 3. People who cannot hear or see it still get it.
  if (files.captions) {
    try {
      const cues = parseCaptions(files.captions.bytes);
      const length = found?.durationSeconds ?? 0;
      verdict("captions-timing", (cues.at(-1)?.end ?? 0) <= length + 0.5, `${cues.length} captions inside the video`, "the captions run past the end of the video");
      const spoken = cues.map((cue) => cue.text).join(" ");
      const both = Math.min(coverage(spoken, manifest.transcript), coverage(manifest.transcript, spoken));
      verdict("captions-transcript", both >= 0.9, "captions and transcript agree", `captions and transcript share only ${Math.round(both * 100)}% of their words`);
    } catch (error) {
      if (!(error instanceof InspectionError)) throw error;
      add("captions-type", "fail", error.message);
    }
  }

  // 4. What it says is supported by what it cites.
  for (const claim of manifest.claims) {
    const support = classifyClaimSupport(claim.claim, [claim.passage]);
    const id = `claim-${claim.id}`;
    if (support.supportClass === "contradiction" || support.supportClass === "insufficient_evidence") {
      add(id, "fail", `not supported by the passage given: ${support.note}`.slice(0, 400));
    } else {
      add(
        id,
        support.supportClass === "partial_support" ? "attention" : "pass",
        support.supportClass === "partial_support"
          ? "the passage supports this only in part; compare them"
          : "the wording of the passage supports this; confirm the passage is really in the source",
      );
    }
  }
  if (manifest.claims.length === 0) {
    add("claims", "attention", `the producer says there are no factual claims: ${manifest.no_factual_claims_reason}`);
  }
  for (const source of manifest.sources) {
    const result = verifySource({ url: source.url, publisher: source.publisher });
    if (result.reasons.some((reason) => reason.includes("blocked"))) add(`source-${source.id}`, "fail", result.reasons.join("; "));
    else if (!result.ok) add(`source-${source.id}`, "attention", "not on our list of recognised publishers; judge it yourself");
    else add(`source-${source.id}`, "pass", `recognised publisher (${result.sourceClass})`);
  }
  const said = words(manifest.transcript).join(" ");
  manifest.quotes.forEach((quote, index) => {
    verdict(`quote-${index + 1}`, said.includes(words(quote.text).join(" ")), "quoted exactly as in the transcript", "the quotation does not appear word for word in the transcript");
  });

  // 5. We may publish every part of it.
  const barred = manifest.rights.components.filter((part) => !part.permits_publication);
  verdict("rights", barred.length === 0, `${manifest.rights.components.length} components cleared by ${manifest.rights.confirmed_by}`, `no permission to publish: ${barred.map((part) => part.what).join(", ")}`);
  add("disclosure", "attention", `check this is true and complete: "${manifest.ai_disclosure.statement}"`);
  if (manifest.fiction.is_fiction) add("fiction", "attention", `labelled as fiction: "${manifest.fiction.notice}"`);

  // 6. It is safe, useful and not something we already have.
  const first = manifest.sources[0] as Manifest["sources"][number];
  const draft = {
    slug: manifest.content_id,
    category: manifest.category,
    topic: manifest.topic,
    level: manifest.level,
    format: manifest.kind === "video" ? ("video" as const) : ("article" as const),
    objective: manifest.value_learned[0] as string,
    title: manifest.title,
    summary: manifest.summary,
    takeaways: manifest.value_learned,
    nextStep: manifest.reflection,
    estimatedMinutes: 1,
    source: { url: first.url, publisher: first.publisher },
  };
  const safety = classifySafety({ ...draft, summary: `${draft.summary} ${manifest.transcript}` });
  add("safety", safety.isHighImpact ? "attention" : "pass", safety.isHighImpact ? `high impact, so two independent reviewers: ${safety.riskNotes.join("; ") || "sensitive subject"}` : "no safety flags");

  const nearest = Math.max(0, ...otherTitles.map((title) => titleSimilarity(title, manifest.title)));
  if (nearest >= NEAR_DUPLICATE_THRESHOLD) add("duplicate", "attention", "another card has nearly the same title");

  const quality = grade(draft, buildEvidence(draft), { isDuplicate: false, reason: "", nearestTitleSimilarity: nearest }, safety);
  add("usefulness", quality.scores.usefulness >= 4 ? "pass" : "attention", `${quality.reasons.usefulness}; ${quality.reasons.practicalApplication}`);

  const failed = checks.filter((check) => check.status === "fail").map((check) => check.id);
  return {
    report: { version: 1, verdict: failed.length === 0 ? "review" : "quarantine", failed, checks, confersApproval: false },
    highImpact: safety.isHighImpact,
    measured: found && { width: found.width, height: found.height, durationSeconds: found.durationSeconds },
  };
}
