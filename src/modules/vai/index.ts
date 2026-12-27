/**
 * VAI — Value Artificial Intelligence.
 *
 * The intelligence layer, built as our own application logic. In this
 * version VAI is a deterministic recommendation engine, not a generative
 * model: the same inputs always produce the same order, every score breaks
 * down into named components, and every explanation is generated from the
 * components that actually applied.
 *
 * A hosted model can draft explanations for staff to review, behind
 * `ModelProvider` in ./server. It is switched off by default, no feature needs
 * it, and nothing here calls it.
 *
 * Implemented: the ranker, session assembly, explanations, the next best
 * move, and adaptation of level and review pace from proven answers.
 */

export {
  rankCandidates,
  scoreCandidate,
  declaredInterestComponent,
  learnedAffinityComponent,
  qualityComponent,
  levelFitComponent,
  engagementQualityComponent,
  freshnessComponent,
  timeFitComponent,
  type Candidate,
  type LearnerContext,
  type Level,
  type RankingConfig,
  type RankingParams,
  type RankingWeights,
  type ScoreComponents,
  type ScoredCandidate,
} from "./ranker";

export { assembleSession, type AssembledSession, type SessionItem } from "./session";
export { explain, type Explanation } from "./explain";
export {
  nextBestMove,
  type NextBestFacts,
  type NextBestMove,
  type NextBestRule,
} from "./next-best";
export { explainChange, type RecordedChange } from "./adaptive";
export type { ModelProvider, ModelRequest, Passage } from "./model-provider";
