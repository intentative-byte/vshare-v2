/**
 * The Value Score, in one place.
 *
 *   40% understanding   right first time, on questions about the idea
 *   30% retention       right when asked again at least three days later
 *   20% application     right first time, on questions that use the idea
 *   10% improvement     the same questions, first attempt against latest
 *
 * Each part is a percentage from 0 to 100 of the latest twenty answers. A part
 * with too few answers has no value, and without all four there is no score:
 * a gap in the evidence is reported as a gap, never as a zero and never by
 * quietly sharing its weight among the others.
 *
 * Only answers to factual questions count. Time spent, visits, streaks, saves
 * and likes are not inputs to anything here.
 */

export type Tally = { n: number; correct: number };
export type Comparison = { quiz: string; total: number; before: number; after: number };
export type SubjectEvidence = {
  id: string;
  slug: string;
  name: string;
  understanding: Tally;
  retention: Tally;
  application: Tally;
  comparisons: Comparison[];
};

export type Metric = "understanding" | "retention" | "application" | "improvement";

export const metrics: Record<Metric, { weight: number; minimum: number; name: string; means: string; needs: string }> = {
  understanding: {
    weight: 40,
    minimum: 5,
    name: "Understanding",
    means: "How often you were right the first time you met a question about an idea.",
    needs: "first answers",
  },
  retention: {
    weight: 30,
    minimum: 5,
    name: "Remembering",
    means: "How often you were still right when asked again, at least three days later.",
    needs: "answers after a gap of three days or more",
  },
  application: {
    weight: 20,
    minimum: 3,
    name: "Using it",
    means: "How often you were right the first time a question asked you to use an idea.",
    needs: "first answers to “use it” questions",
  },
  improvement: {
    weight: 10,
    minimum: 2,
    name: "Improvement",
    means: "How much of the gap you closed when you took the same quiz again, at least three days later. Staying at full marks counts as full marks.",
    needs: "quizzes taken twice, three days or more apart",
  },
};

export type Reading =
  | { metric: Metric; status: "measured"; value: number; from: string }
  | { metric: Metric; status: "not_enough"; have: number; need: number };

export type SubjectScore = { readings: Reading[]; score: number | null };

/** The share of the distance to full marks that was closed. Never negative. */
export function gain({ before, after, total }: Comparison): number {
  if (before >= total) return after >= total ? 1 : 0;
  return Math.max(0, (after - before) / (total - before));
}

function fromTally(metric: Metric, { n, correct }: Tally): Reading {
  const need = metrics[metric].minimum;
  return n < need
    ? { metric, status: "not_enough", have: n, need }
    : { metric, status: "measured", value: (100 * correct) / n, from: `${correct} of ${n}` };
}

export function scoreSubject(evidence: SubjectEvidence): SubjectScore {
  const pairs = evidence.comparisons;
  const need = metrics.improvement.minimum;
  const readings: Reading[] = [
    fromTally("understanding", evidence.understanding),
    fromTally("retention", evidence.retention),
    fromTally("application", evidence.application),
    pairs.length < need
      ? { metric: "improvement", status: "not_enough", have: pairs.length, need }
      : {
          metric: "improvement",
          status: "measured",
          value: (100 * pairs.reduce((sum, pair) => sum + gain(pair), 0)) / pairs.length,
          from: `${pairs.length} quizzes taken again`,
        },
  ];

  let score = 0;
  for (const reading of readings) {
    if (reading.status === "not_enough") return { readings, score: null };
    score += (reading.value * metrics[reading.metric].weight) / 100;
  }
  return { readings, score: Math.round(score) };
}
