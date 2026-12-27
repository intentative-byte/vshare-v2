import { describe, expect, it, vi } from "vitest";

// The schemas come through the content barrel, which reaches server actions.
vi.mock("server-only", () => ({}));

import { gain, metrics, scoreSubject, type SubjectEvidence } from "@/modules/learning/score";
import { quizDraftSchema } from "@/modules/learning/schemas";
import { suits } from "@/modules/content/value-levels";
import { explainChange } from "@/modules/vai";

const evidence = (over: Partial<SubjectEvidence> = {}): SubjectEvidence => ({
  id: "s",
  slug: "mathematics",
  name: "Mathematics",
  understanding: { n: 10, correct: 8 },
  retention: { n: 10, correct: 7 },
  application: { n: 5, correct: 3 },
  comparisons: [
    { quiz: "a", total: 4, before: 2, after: 3 },
    { quiz: "b", total: 4, before: 0, after: 4 },
  ],
  ...over,
});

describe("the Value Score", () => {
  it("weighs the four parts 40, 30, 20 and 10", () => {
    expect(Object.values(metrics).map((m) => m.weight)).toEqual([40, 30, 20, 10]);
    // 80*0.4 + 70*0.3 + 60*0.2 + 75*0.1 = 72.5
    expect(scoreSubject(evidence()).score).toBe(73);
  });

  it.each([
    ["understanding", { understanding: { n: 4, correct: 4 } }],
    ["retention", { retention: { n: 0, correct: 0 } }],
    ["application", { application: { n: 2, correct: 2 } }],
    ["improvement", { comparisons: [{ quiz: "a", total: 4, before: 1, after: 4 }] }],
  ] as const)("gives no score at all when %s lacks evidence", (metric, over) => {
    const { score, readings } = scoreSubject(evidence(over as Partial<SubjectEvidence>));
    expect(score).toBeNull();
    const reading = readings.find((r) => r.metric === metric)!;
    expect(reading.status).toBe("not_enough");
    expect(reading).not.toHaveProperty("value");
    // The other three are still shown for what they are.
    expect(readings.filter((r) => r.status === "measured")).toHaveLength(3);
  });

  it("reports a real zero as zero, which is not the same as no evidence", () => {
    const { readings } = scoreSubject(evidence({ understanding: { n: 5, correct: 0 } }));
    expect(readings[0]).toMatchObject({ status: "measured", value: 0 });
  });

  it("stays between 0 and 100", () => {
    const all = (n: number, correct: number) =>
      evidence({ understanding: { n, correct }, retention: { n, correct }, application: { n, correct } });
    expect(scoreSubject({ ...all(20, 20), comparisons: [1, 2].map((q) => ({ quiz: `${q}`, total: 5, before: 5, after: 5 })) }).score).toBe(100);
    expect(scoreSubject({ ...all(20, 0), comparisons: [1, 2].map((q) => ({ quiz: `${q}`, total: 5, before: 3, after: 1 })) }).score).toBe(0);
  });

  it("measures improvement as the share of the gap closed", () => {
    expect(gain({ quiz: "q", total: 4, before: 2, after: 3 })).toBe(0.5);
    expect(gain({ quiz: "q", total: 4, before: 3, after: 2 })).toBe(0);
    expect(gain({ quiz: "q", total: 4, before: 4, after: 4 })).toBe(1);
    expect(gain({ quiz: "q", total: 4, before: 4, after: 3 })).toBe(0);
  });
});

describe("age suitability", () => {
  it("shows younger material to older people, never the reverse", () => {
    expect(suits("discover", "apply")).toBe(true);
    expect(suits("apply", "discover")).toBe(false);
  });
  it("never offers an unreviewed card as suitable for a child", () => {
    expect(suits(null, "discover")).toBe(false);
    expect(suits(null, "apply")).toBe(false);
    expect(suits(null, "master")).toBe(true);
  });
});

describe("what VAI says it changed", () => {
  it("quotes the counts the rule was decided on", () => {
    const { change, because } = explainChange({
      topic: "Measurement",
      what: "level",
      to: "intermediate",
      rule: "ready_for_harder",
      evidence: { answers: 5, correct: 5 },
    });
    expect(change).toContain("intermediate");
    expect(because).toContain("5 of your last 5");
  });
});

describe("the quiz file", () => {
  const question = (concept: string) => ({
    concept,
    purpose: "understanding",
    kind: "single_choice",
    stem: "Which of these is right?",
    options: [{ id: "a", text: "This" }, { id: "b", text: "That" }],
    answer: ["a"],
    explanation: "Because the source says this one is right.",
    source: { url: "https://example.org/x", title: "A source", passage: "This one is the right one." },
  });
  const quiz = (questions: unknown[]) => ({
    slug: "a-little-quiz", title: "A quiz", valueLevel: "explore", difficulty: "beginner", reflection: null, aiAssisted: false, questions,
  });

  it("accepts a complete one", () => {
    expect(quizDraftSchema.safeParse(quiz(["one", "two", "three"].map(question))).success).toBe(true);
  });
  it("refuses an answer that is not an option, a missing source and a repeated concept", () => {
    const three = ["one", "two", "three"].map(question);
    expect(quizDraftSchema.safeParse(quiz([{ ...three[0], answer: ["z"] }, three[1], three[2]])).success).toBe(false);
    expect(quizDraftSchema.safeParse(quiz([{ ...three[0], source: undefined }, three[1], three[2]])).success).toBe(false);
    expect(quizDraftSchema.safeParse(quiz([three[0], three[0], three[2]])).success).toBe(false);
  });
});
