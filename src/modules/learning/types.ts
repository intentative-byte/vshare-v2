import type { ValueLevel } from "@/modules/content";
import type { SubjectEvidence } from "./score";

export type QuestionKind = "single_choice" | "multiple_choice" | "true_false" | "numeric";
export type Difficulty = "beginner" | "intermediate" | "advanced";
/** The ids chosen, or the number given. */
export type Answer = string[] | number;

export type Question = {
  id: string;
  kind: QuestionKind;
  purpose: "understanding" | "application";
  stem: string;
  options: Array<{ id: string; text: string }>;
};

export type Quiz = {
  id: string;
  slug: string;
  title: string;
  valueLevel: ValueLevel;
  difficulty: Difficulty;
  version: number;
  reflection: string | null;
  aiAssisted: boolean;
  questions: Question[];
};

export type Marked = {
  questionId: string;
  answer: Answer;
  correct: boolean;
  rightAnswer: Answer;
  explanation: string;
  source: { url: string; title: string; passage: string };
};

export type AttemptResult = {
  correct: number;
  total: number;
  counted: boolean;
  notCountedReason: "too_fast" | null;
  nextReviewAt: string | null;
};

export type Adaptation = {
  id: string;
  topic: string;
  what: "level" | "review_pace";
  from: string;
  to: string;
  rule: "ready_for_harder" | "needs_simpler" | "forgetting" | "remembering" | "steady_memory";
  evidence: Record<string, number>;
  at: string;
  undone: boolean;
};

export type DueReview = { quizId: string; title: string; cardSlug: string; ideas: number };

export type LearningEvidence = { subjects: SubjectEvidence[]; dueReviews: DueReview[]; changes: Adaptation[] };

/** A quiz version as staff review it, answers and sources included. */
export type QuizForReview = {
  quizId: string;
  versionId: string;
  title: string;
  slug: string;
  valueLevel: ValueLevel;
  difficulty: Difficulty;
  versionNo: number;
  reflection: string | null;
  isAiAssisted: boolean;
  approvedAt: string | null;
  mine: boolean;
  questions: Array<Question & { answer: unknown; explanation: string; source: Marked["source"] }>;
};

export type CardForLevels = {
  id: string;
  slug: string;
  title: string;
  status: string;
  versionId: string;
  valueLevel: ValueLevel | null;
  explanations: Array<{ id: string; level: ValueLevel; body: string; approvedAt: string | null; isAiAssisted: boolean }>;
};
