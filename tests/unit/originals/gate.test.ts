import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { coverage, runGate, type GateFiles } from "@/modules/originals/gate";
import { inspect, parseCaptions } from "@/modules/originals/inspect";
import type { Manifest } from "@/modules/originals/manifest";
import { manifest, mp4, png, vtt } from "./fixtures";

const file = (bytes: Buffer) => ({ bytes: new Uint8Array(bytes), sha256: createHash("sha256").update(bytes).digest("hex") });

/** A manifest that truthfully describes these bytes, then any change to it. */
function image(change: (m: Manifest) => void = () => {}, bytes = png()) {
  const media = file(bytes);
  const m = manifest((d) => {
    d.files.media = { filename: "a.png", mime: "image/png", bytes: bytes.length, sha256: media.sha256, width: 1080, height: 1350, duration_seconds: null };
    change(d);
  });
  return runGate(m, { media }, []);
}

const script = "The tree which fills the arms grew from the tiniest sprout. Begin small and keep going every day.";
function video(change: (m: Manifest) => void = () => {}, media = mp4(), captions = vtt(script)) {
  const files: GateFiles = { media: file(media), captions: file(captions) };
  const m = manifest((d) => {
    d.kind = "video";
    d.transcript = script;
    d.files.media = { filename: "a.mp4", mime: "video/mp4", bytes: media.length, sha256: files.media!.sha256, width: 720, height: 1280, duration_seconds: 30 };
    d.files.captions = { filename: "a.vtt", mime: "text/vtt", bytes: captions.length, sha256: files.captions!.sha256 };
    change(d);
  });
  return runGate(m, files, []);
}

describe("what a file really is", () => {
  it("reads real dimensions and duration", () => {
    expect(inspect(png())).toMatchObject({ mime: "image/png", width: 1080, height: 1350 });
    expect(inspect(mp4())).toMatchObject({ mime: "video/mp4", width: 720, height: 1280, durationSeconds: 30, notes: [] });
    expect(inspect(mp4({ indexLast: true })).notes).toHaveLength(1);
  });

  it.each<[string, Buffer]>([
    ["a web page renamed to .png", Buffer.from("<!doctype html><script>alert(1)</script>")],
    ["an empty file", Buffer.alloc(0)],
    ["a picture with something hidden after it", Buffer.concat([png(), Buffer.from("PK\x03\x04 hidden")])],
    ["a damaged picture", Buffer.from(png()).fill(1, 20, 24)],
    ["a truncated picture", png().subarray(0, 50)],
    ["an animated picture", png(10, 10, [["acTL", Buffer.alloc(8)]])],
    ["a picture with no size", png(0, 0)],
    ["a truncated video", mp4().subarray(0, 200)],
    ["a video with something after it", Buffer.concat([mp4(), Buffer.from("%PDF-1.7 hidden")])],
    ["a video phones may not play", mp4({ codec: "hvc1" })],
    ["a video with unusual sound", mp4({ audio: "ac-3" })],
    ["a video with a hidden data track", mp4({ extraTrack: true })],
  ])("refuses %s", (_name, bytes) => {
    expect(() => inspect(bytes)).toThrow();
  });

  it.each<[string, string]>([
    ["no header", "1\n00:00.000 --> 00:01.000\nHi"],
    ["markup", "WEBVTT\n\n00:00.000 --> 00:01.000\n<b>Hi</b>"],
    ["a style block", "WEBVTT\n\nSTYLE\n::cue { background: url(https://x.org) }"],
    ["times that go backwards", "WEBVTT\n\n00:02.000 --> 00:01.000\nHi"],
    ["no cues", "WEBVTT"],
  ])("refuses captions with %s", (_name, text) => {
    expect(() => parseCaptions(Buffer.from(text))).toThrow();
  });
});

describe("the quality gate", () => {
  it("hands good work to people and never approves it", () => {
    for (const { report } of [image(), video()]) {
      expect(report.failed).toEqual([]);
      expect(report.verdict).toBe("review");
      expect(report.confersApproval).toBe(false);
    }
  });

  it("quarantines a file that is not the one described", () => {
    expect(image((m) => void (m.files.media.sha256 = "0".repeat(64))).report.failed).toContain("media-hash");
    expect(image((m) => void (m.files.media.width = 999)).report.failed).toContain("media-dimensions");
    expect(video((m) => void (m.files.media.duration_seconds = 40)).report.failed).toContain("media-duration");
    expect(runGate(manifest(), {}, []).report.failed).toContain("media-hash");
  });

  it("quarantines a spoofed file even when its hash is right", () => {
    expect(image(undefined, Buffer.from("<svg onload=alert(1)>")).report.failed).toContain("media-type");
  });

  it("quarantines captions that do not match or overrun", () => {
    expect(video(undefined, mp4(), vtt("Something completely different is written here.")).report.failed).toContain("captions-transcript");
    expect(video(undefined, mp4(), vtt(script, "00:45.000")).report.failed).toContain("captions-timing");
  });

  it("quarantines a claim its own passage does not support", () => {
    const { report } = image((m) => void (m.claims[0]!.claim = "Bridges are usually built from steel and concrete in modern cities."));
    expect(report.failed).toContain("claim-act-early");
  });

  it("quarantines a claim its passage contradicts", () => {
    const { report } = image((m) => {
      m.claims[0]!.claim = "The journey of a thousand li commenced with 5 steps.";
      m.claims[0]!.passage = "The journey of a thousand li commenced with 1 step.";
    });
    expect(report.failed).toContain("claim-act-early");
  });

  it("quarantines a misquotation and a part we may not publish", () => {
    expect(image((m) => void (m.quotes[0]!.text = "The tree grew from a tiny seed.")).report.failed).toContain("quote-1");
    expect(image((m) => void (m.rights.components[0]!.permits_publication = false)).report.failed).toContain("rights");
  });

  it("asks for two reviewers when the words are sensitive", () => {
    expect(image().highImpact).toBe(false);
    expect(image((m) => void (m.summary += " Ask about medication and dosage first.")).highImpact).toBe(true);
    expect(image((m) => void (m.category = "personal-finance")).highImpact).toBe(true);
  });

  it("points a reviewer at what a machine cannot judge", () => {
    const attention = image().report.checks.filter((c) => c.status === "attention").map((c) => c.id);
    expect(attention).toEqual(expect.arrayContaining(["source-legge-1891", "disclosure"]));
  });

  it("measures how much of one text is in another", () => {
    expect(coverage("one two three four", "four three two one")).toBe(1);
    expect(coverage("one one", "one")).toBe(0.5);
  });
});
