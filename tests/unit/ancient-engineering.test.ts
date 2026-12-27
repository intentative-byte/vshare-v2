import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { quizDraftSchema, type QuizDraft } from "@/modules/learning/schemas";

vi.mock("server-only", () => ({}));

type Cited = { url: string; title: string; passage: string };
type Step = {
  card: { slug: string; title: string; summary: string; takeaways: string[] };
  claims: Array<{ claim: string; sources: Cited[] }>;
  explanations: Array<{ level: string; body: string }>;
  quiz: QuizDraft | null;
};
const { subject, steps, sources } = JSON.parse(readFileSync("content/drafts/ancient-engineering.json", "utf8")) as { subject: string; steps: Step[]; sources: Array<{ url: string }> };
const [screw, aqueduct] = steps as [Step, Step, Step];
const words = (s: Step) => [s.card.title, s.card.summary, ...s.card.takeaways, ...s.explanations.map((e) => e.body)].join(" ");
const questions = steps.flatMap((s) => s.quiz?.questions ?? []);
const answer = (concept: string) => (questions.find((q) => q.concept === concept)!.answer as { value: number }).value;

describe("the ancient engineering drafts", () => {
  it("is three cards in Engineering and two distinct, valid quizzes", () => {
    expect(subject).toBe("engineering");
    expect(steps).toHaveLength(3);
    const quizzes = steps.flatMap((s) => (s.quiz ? [quizDraftSchema.parse(s.quiz)] : []));
    expect(new Set(quizzes.map((q) => q.slug)).size).toBe(2);
    expect(new Set(questions.map((q) => q.concept)).size).toBe(questions.length);
    // Enough for every part of the Value Score, and more than the brief's minimum.
    expect(questions.filter((q) => q.purpose === "application").length).toBeGreaterThanOrEqual(3);
    expect(questions.filter((q) => q.purpose === "understanding").length).toBeGreaterThanOrEqual(5);
  });

  it("cites a listed source for every claim and question", () => {
    const listed = new Set(sources.map((s) => s.url));
    for (const step of steps) for (const { sources: cited } of step.claims) expect(cited.length).toBeGreaterThan(0);
    for (const cited of [...steps.flatMap((s) => s.claims.flatMap((c) => c.sources)), ...questions.map((q) => q.source)]) {
      expect(listed).toContain(cited.url);
      expect(cited.passage.length).toBeGreaterThan(20);
    }
    for (const step of steps) for (const takeaway of step.card.takeaways) expect(takeaway).toMatch(/\((Vitruvius |Dalley|\d)/);
  });

  it("keeps to the editorial corrections", () => {
    expect(words(screw)).toContain("attributed to Archimedes");
    expect(words(screw)).not.toMatch(/no effort|effortless|almost no|invented by Archimedes/i);
    expect(aqueduct.card.summary).toContain("not advice for building anything today");
    expect(aqueduct.explanations.find((e) => e.level === "grow")!.body).toContain("not modern construction advice");
  });

  it("does the sums that the text states", () => {
    const slope = 0.25 / (100 * 12);
    expect(1 / slope).toBeCloseTo(4800);
    expect(400 * 12 * slope).toBeCloseTo(answer("fall-over-400-feet"));
    expect(100_000 * slope).toBeCloseTo(answer("fall-over-a-kilometre"), 1);
    expect(0.5 / 100 / slope).toBeCloseTo(24);
    expect((20 / 5) * 3).toBe(answer("height-of-the-head"));
    expect(24 / 8).toBe(answer("width-from-length"));
  });
});
