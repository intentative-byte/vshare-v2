/**
 * The AI model boundary.
 *
 * VAI is our own intelligence layer. A hosted model is an optional,
 * replaceable detail behind this interface, so no feature depends on a
 * provider and the product works in full without one.
 *
 * Rules that outlive any provider choice:
 *   - A model never grades an answer, awards progress or decides a rank.
 *   - A model never asserts a fact that is not in the passages it was given.
 *   - Every call is metered against a budget before it is made.
 *   - Nothing about a learner is ever sent.
 */
export type Passage = { id: string; title: string; text: string };

export type ModelRequest = {
  /** Which product feature is asking, for metering. */
  feature: "explain_card";
  promptVersion: string;
  system: string;
  prompt: string;
  /** The only facts the reply may use. */
  grounding: Passage[];
  maxWords: number;
};

export type ModelReply = {
  text: string;
  /** Exact words from the passages that support the text. */
  evidence: Array<{ passageId: string; quote: string }>;
};

export type ModelOutcome =
  | { ok: true; reply: ModelReply; raw: string; usage: Usage }
  | { ok: false; reason: string; raw?: string; usage?: Usage };

export type Usage = { inputTokens: number; outputTokens: number; costUsd: number };

export type ModelProvider = {
  readonly name: string;
  readonly model: string;
  /** The most one call could cost, before making it. */
  worstCaseUsd(request: ModelRequest): number;
  complete(request: ModelRequest): Promise<ModelOutcome>;
};
