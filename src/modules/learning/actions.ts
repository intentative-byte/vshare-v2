"use server";

import { z } from "zod";
import { slugSchema, valueLevel } from "@/modules/content";
import { draftExplanation, isDraftingAvailable } from "@/modules/vai/server";
import { defineAction } from "@/platform/action";
import { rateLimitRules } from "@/platform/rate-limit";
import { fail, failWithDefault, ok, type Result } from "@/platform/result";
import { callAsPublic, callAsViewer, readGrounding } from "./repository";
import { answerSchema, quizDraftSchema, valueLevelSchema } from "./schemas";
import type { AttemptResult, Marked } from "./types";

const id = z.uuid();
const learner = rateLimitRules.quizAnswer;
const staff = rateLimitRules.staffWritePerUser;

/** The database names the kind of refusal; anything else is an outage. */
function reply<T>(result: { data: T } | { error: string }): Result<T> {
  if ("data" in result) return ok(result.data);
  const [, kind, message] = /^(not_found|invalid|conflict|account): (.*)$/.exec(result.error) ?? [];
  if (kind === "not_found") return fail("NOT_FOUND", message!);
  if (kind === "invalid") return fail("VALIDATION", message!);
  if (kind === "conflict") return fail("CONFLICT", message!);
  if (kind === "account" || /access required/.test(result.error)) return failWithDefault("FORBIDDEN");
  return failWithDefault("UNAVAILABLE");
}

/** Practice: marked and explained, with nothing kept and no account needed. */
export const checkAnswer = defineAction({
  name: "learning.checkAnswer",
  access: "public",
  input: z.strictObject({ questionId: id, answer: answerSchema }),
  rateLimit: learner,
  handler: async (input) => reply(await callAsPublic<Marked>("check_answer", { p_question_id: input.questionId, p_answer: input.answer })),
});

export const startAttempt = defineAction({
  name: "learning.startAttempt",
  access: "account",
  input: z.strictObject({ quizId: id }),
  rateLimit: learner,
  handler: async (input) =>
    reply(await callAsViewer<{ attemptId: string; answered: Marked[] }>("start_quiz_attempt", { p_quiz_id: input.quizId })),
});

export const answerQuestion = defineAction({
  name: "learning.answerQuestion",
  access: "account",
  input: z.strictObject({ attemptId: id, questionId: id, answer: answerSchema }),
  rateLimit: learner,
  handler: async (input) =>
    reply(
      await callAsViewer<Marked & { duplicate: boolean }>("answer_question", {
        p_attempt_id: input.attemptId,
        p_question_id: input.questionId,
        p_answer: input.answer,
      }),
    ),
});

export const finishAttempt = defineAction({
  name: "learning.finishAttempt",
  access: "account",
  input: z.strictObject({ attemptId: id }),
  rateLimit: learner,
  handler: async (input) => reply(await callAsViewer<AttemptResult>("finish_quiz_attempt", { p_attempt_id: input.attemptId })),
});

export const undoAdaptation = defineAction({
  name: "learning.undoAdaptation",
  access: "account",
  input: z.strictObject({ id }),
  rateLimit: learner,
  handler: async (input) => reply(await callAsViewer<null>("undo_adaptation", { p_id: input.id })),
});

export const resetLearning = defineAction({
  name: "learning.resetLearning",
  access: "account",
  input: z.strictObject({ subjectId: id.nullable() }),
  rateLimit: learner,
  handler: async (input) => reply(await callAsViewer<null>("reset_learning", { p_category_id: input.subjectId })),
});

// --------------------------------------------------------------- staff --

export const saveQuizDraft = defineAction({
  name: "learning.saveQuizDraft",
  access: "moderator",
  input: z.strictObject({ contentId: id, quiz: quizDraftSchema }),
  rateLimit: staff,
  handler: async (input) => reply(await callAsViewer<string>("save_quiz_draft", { p_content_id: input.contentId, p_quiz: input.quiz })),
});

export const approveQuiz = defineAction({
  name: "learning.approveQuiz",
  access: "moderator",
  input: z.strictObject({ versionId: id }),
  rateLimit: staff,
  handler: async (input) => reply(await callAsViewer<boolean>("approve_quiz_version", { p_version_id: input.versionId })),
});

export const retireQuiz = defineAction({
  name: "learning.retireQuiz",
  access: "moderator",
  input: z.strictObject({ quizId: id, reason: z.string().trim().min(3).max(500) }),
  rateLimit: staff,
  handler: async (input) => reply(await callAsViewer<null>("retire_quiz", { p_quiz_id: input.quizId, p_reason: input.reason })),
});

export const setValueLevel = defineAction({
  name: "learning.setValueLevel",
  access: "moderator",
  input: z.strictObject({ versionId: id, level: valueLevelSchema, rationale: z.string().trim().min(10).max(500) }),
  rateLimit: staff,
  handler: async (input) =>
    reply(await callAsViewer<null>("set_value_level", { p_content_version_id: input.versionId, p_level: input.level, p_rationale: input.rationale })),
});

export const addExplanation = defineAction({
  name: "learning.addExplanation",
  access: "moderator",
  input: z.strictObject({ versionId: id, level: valueLevelSchema, body: z.string().trim().min(40).max(2000), isAiAssisted: z.boolean() }),
  rateLimit: staff,
  handler: async (input) =>
    reply(
      await callAsViewer<string>("add_level_explanation", {
        p_content_version_id: input.versionId,
        p_level: input.level,
        p_body: input.body,
        p_is_ai_assisted: input.isAiAssisted,
      }),
    ),
});

/** Fills the box with a draft. It is saved, reviewed and approved like any other. */
export const draftWithModel = defineAction({
  name: "learning.draftWithModel",
  access: "moderator",
  input: z.strictObject({ slug: slugSchema, level: valueLevelSchema }),
  rateLimit: rateLimitRules.modelDraftPerUser,
  handler: async (input) => {
    if (!isDraftingAvailable()) return fail("UNAVAILABLE", "AI drafting is switched off.");
    const grounding = await readGrounding(input.slug);
    const draft = await draftExplanation(grounding, valueLevel(input.level));
    if (draft.ok) return ok(draft.reply.text);
    return fail("UNAVAILABLE", `No draft was usable (${draft.reasons.join(", ").replaceAll("_", " ")}). Write it by hand.`);
  },
});

export const approveExplanation = defineAction({
  name: "learning.approveExplanation",
  access: "moderator",
  input: z.strictObject({ id }),
  rateLimit: staff,
  handler: async (input) => reply(await callAsViewer<boolean>("approve_level_explanation", { p_id: input.id })),
});
