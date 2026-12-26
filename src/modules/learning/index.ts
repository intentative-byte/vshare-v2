/**
 * Learning module: quizzes, spaced review and the private Growth Board.
 *
 * Anyone may practise and nothing is kept. Keeping results needs a registered
 * account, which is for adults, so no record of a child's ability is ever made.
 * Answer keys stay in the database: marking happens there.
 *
 * Safe for client components. Database reads live in ./server.
 */
export {
  addExplanation,
  answerQuestion,
  approveExplanation,
  approveQuiz,
  checkAnswer,
  draftWithModel,
  finishAttempt,
  resetLearning,
  retireQuiz,
  saveQuizDraft,
  setValueLevel,
  startAttempt,
  undoAdaptation,
} from "./actions";
export { gain, metrics, scoreSubject, type Metric, type Reading, type SubjectEvidence, type SubjectScore } from "./score";
export { quizDraftSchema, type QuizDraft } from "./schemas";
export type {
  Adaptation,
  Answer,
  AttemptResult,
  CardForLevels,
  DueReview,
  LearningEvidence,
  Marked,
  Question,
  Quiz,
  QuizForReview,
} from "./types";
