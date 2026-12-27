import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { manifestJsonSchema, manifestSchema, type Manifest } from "@/modules/originals/manifest";
import { interleaveByCategory } from "@/modules/originals/interleave";
import { manifest } from "./fixtures";

const problems = (value: unknown) => {
  const result = manifestSchema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
};

describe("the intake manifest", () => {
  it("accepts the published example", () => {
    expect(problems(manifest())).toEqual([]);
  });

  it("has a published JSON Schema that matches the code", () => {
    // Regenerate with: UPDATE_SCHEMA=1 npx vitest run tests/unit/originals
    const path = "docs/intake/manifest.schema.json";
    const current = `${JSON.stringify(manifestJsonSchema(), null, 2)}\n`;
    if (process.env.UPDATE_SCHEMA === "1") {
      writeFileSync(path, current);
    }
    expect(readFileSync(path, "utf8")).toBe(current);
  });

  it("requires every top-level field", () => {
    for (const key of Object.keys(manifest())) {
      const without = { ...manifest() } as Record<string, unknown>;
      delete without[key];
      expect(problems(without), key).not.toEqual([]);
    }
  });

  const video = (m: Manifest) => {
    m.kind = "video";
    m.files.media = { ...m.files.media, mime: "video/mp4", duration_seconds: 30 };
  };

  it.each<[string, string, (m: Manifest) => void]>([
    ["an unknown field", "", (m) => Object.assign(m, { api_key: "x" })],
    ["a placeholder instead of evidence", "sources.0.publisher", (m) => void ((m.sources[0] as { publisher: string }).publisher = "TODO")],
    ["unconfirmed rights", "rights.confirmed", (m) => void ((m.rights as { confirmed: boolean }).confirmed = false)],
    ["another creator name", "credits.created_by", (m) => void ((m.credits as { created_by: string }).created_by = "Someone")],
    ["a source that is not https", "sources.0.url", (m) => void ((m.sources[0] as { url: string }).url = "http://example.org")],
    ["a password inside an address", "sources.0.url", (m) => void ((m.sources[0] as { url: string }).url = "https://a:b@example.org")],
    ["a claim with no source", "claims.0.source_id", (m) => void ((m.claims[0] as { source_id: string }).source_id = "nowhere")],
    ["no claims and no reason", "no_factual_claims_reason", (m) => void (m.claims = [])],
    ["fiction that does not say so", "fiction.notice", (m) => void (m.fiction = { is_fiction: true, notice: null })],
    ["AI use with no tools named", "ai_disclosure.tools", (m) => void (m.ai_disclosure.tools = [])],
    ["a video without captions", "files.captions", video],
    ["a file name with a path", "files.media.filename", (m) => void (m.files.media.filename = "../x.png")],
    ["a type that does not fit the kind", "files.media.mime", (m) => void (m.kind = "video")],
  ])("refuses %s", (_name, path, change) => {
    expect(problems(manifest(change))).toContain(path);
  });
});

describe("interleaveByCategory", () => {
  it("gives every category a turn before any gets a second", () => {
    const items = ["a", "a", "a", "b", "c"].map((categorySlug, n) => ({ categorySlug, n }));
    expect(interleaveByCategory(items, 4).map((i) => i.n)).toEqual([0, 3, 4, 1]);
    expect(interleaveByCategory([], 4)).toEqual([]);
  });
});
