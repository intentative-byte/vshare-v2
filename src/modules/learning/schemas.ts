import { z } from "zod";
import { slugSchema, sourceUrlSchema, valueLevels, type ValueLevel } from "@/modules/content";

export const valueLevelSchema = z.enum(valueLevels.map((level) => level.id) as [ValueLevel, ...ValueLevel[]]);
export const answerSchema = z.union([z.array(z.string().min(1).max(20)).min(1).max(6), z.number()]);

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const base = {
  concept: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).min(2).max(60),
  purpose: z.enum(["understanding", "application"]),
  stem: text(8, 500),
  explanation: text(20, 1000),
  /** Where the answer comes from, with the passage that says so. */
  source: z.strictObject({ url: sourceUrlSchema, title: text(2, 200), passage: text(10, 1500) }),
};

const question = z.discriminatedUnion("kind", [
  z.strictObject({
    ...base,
    kind: z.literal("numeric"),
    options: z.array(z.never()).max(0),
    answer: z.strictObject({ value: z.number(), tolerance: z.number().min(0) }),
  }),
  z
    .strictObject({
      ...base,
      kind: z.enum(["single_choice", "multiple_choice", "true_false"]),
      options: z.array(z.strictObject({ id: z.string().min(1).max(20), text: text(1, 200) })).min(2).max(6),
      answer: z.array(z.string()).min(1).max(6),
    })
    .superRefine((q, context) => {
      const ids = new Set(q.options.map((option) => option.id));
      if (ids.size !== q.options.length) context.addIssue({ code: "custom", path: ["options"], message: "Option ids must be unique." });
      if (q.answer.some((id) => !ids.has(id))) context.addIssue({ code: "custom", path: ["answer"], message: "The answer is not one of the options." });
      if (q.kind !== "multiple_choice" && q.answer.length !== 1) context.addIssue({ code: "custom", path: ["answer"], message: "Give exactly one answer." });
    }),
]);

export const quizDraftSchema = z
  .strictObject({
    slug: slugSchema,
    title: text(5, 120),
    valueLevel: valueLevelSchema,
    difficulty: z.enum(["beginner", "intermediate", "advanced"]),
    reflection: text(10, 400).nullable(),
    aiAssisted: z.boolean(),
    questions: z.array(question).min(3).max(20),
  })
  .refine((quiz) => new Set(quiz.questions.map((q) => q.concept)).size === quiz.questions.length, {
    path: ["questions"],
    message: "Each question needs its own concept.",
  });

export type QuizDraft = z.infer<typeof quizDraftSchema>;
