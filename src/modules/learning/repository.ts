import "server-only";

import { createPublicClient, createRequestClient } from "@/platform/db/server";
import { logger } from "@/platform/logger";
import type { ValueLevel } from "@/modules/content";
import type { Passage } from "@/modules/vai";
import type { CardForLevels, LearningEvidence, Question, Quiz, QuizForReview } from "./types";

type Reply<T> = { data: T } | { error: string };

async function call<T>(client: Awaited<ReturnType<typeof createRequestClient>> | ReturnType<typeof createPublicClient>, name: string, args: Record<string, unknown>): Promise<Reply<T>> {
  const { data, error } = await client.rpc(name, args);
  return error ? { error: error.message } : { data: data as T };
}

/** As whoever is signed in. The database checks who that is. */
export const callAsViewer = async <T>(name: string, args: Record<string, unknown>) =>
  call<T>(await createRequestClient(), name, args);

/** As nobody at all, for practice that must leave no trace. */
export const callAsPublic = <T>(name: string, args: Record<string, unknown>) => call<T>(createPublicClient(), name, args);

export async function listQuizzes(contentId: string): Promise<Quiz[]> {
  const result = await callAsPublic<Quiz[]>("quizzes_for_card", { p_content_id: contentId });
  if ("data" in result) return result.data;
  logger.error({ event: "quizzes_unavailable", detail: result.error });
  return [];
}

export async function readEvidence(): Promise<LearningEvidence | null> {
  const result = await callAsViewer<LearningEvidence>("my_learning_evidence", {});
  return "data" in result ? result.data : null;
}

type QuestionRow = {
  id: string;
  position: number;
  kind: Question["kind"];
  purpose: Question["purpose"];
  stem: string;
  options: Question["options"];
  explanation: string;
  source_url: string;
  source_title: string;
  source_passage: string;
  key: { answer: unknown } | null;
};

/** For staff. Row-level security returns nothing to anybody else. */
export async function listForReview(viewerId: string): Promise<{ cards: CardForLevels[]; quizzes: QuizForReview[] }> {
  const client = await createRequestClient();
  const [cards, versions] = await Promise.all([
    client
      .from("content_items")
      .select(
        `id, slug, status, current_version_id,
         version:content_versions!content_items_current_version_fkey ( title, age:content_value_levels ( value_level ),
           explanations:level_explanations ( id, value_level, body, approved_at, retired_at, is_ai_assisted ) )`,
      )
      .not("current_version_id", "is", null)
      .neq("status", "archived")
      .order("created_at", { ascending: false })
      .limit(100),
    client
      .from("quiz_versions")
      .select(
        `id, version_no, reflection, is_ai_assisted, created_by, approved_at,
         quiz:quizzes ( id, slug, title, value_level, difficulty ),
         questions:quiz_questions ( id, position, kind, purpose, stem, options, explanation, source_url, source_title, source_passage,
           key:quiz_answer_keys ( answer ) )`,
      )
      .is("retired_at", null)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  for (const { error } of [cards, versions]) {
    if (error) logger.error({ event: "learning_review_unavailable", detail: error.message });
  }

  return {
    cards: (cards.data ?? []).map((row) => {
      const version = row.version as unknown as {
        title: string;
        age: { value_level: ValueLevel } | null;
        explanations: Array<{ id: string; value_level: ValueLevel; body: string; approved_at: string | null; retired_at: string | null; is_ai_assisted: boolean }>;
      };
      return {
        id: row.id as string,
        slug: row.slug as string,
        status: row.status as string,
        title: version.title,
        versionId: row.current_version_id as string,
        valueLevel: version.age?.value_level ?? null,
        explanations: version.explanations
          .filter((e) => e.retired_at === null)
          .map((e) => ({ id: e.id, level: e.value_level, body: e.body, approvedAt: e.approved_at, isAiAssisted: e.is_ai_assisted })),
      };
    }),
    quizzes: (versions.data ?? []).map((row) => {
      const quiz = row.quiz as unknown as { id: string; slug: string; title: string; value_level: ValueLevel; difficulty: Quiz["difficulty"] };
      return {
        quizId: quiz.id,
        versionId: row.id as string,
        slug: quiz.slug,
        title: quiz.title,
        valueLevel: quiz.value_level,
        difficulty: quiz.difficulty,
        versionNo: row.version_no as number,
        reflection: row.reflection as string | null,
        isAiAssisted: row.is_ai_assisted as boolean,
        approvedAt: row.approved_at as string | null,
        mine: row.created_by === viewerId,
        questions: (row.questions as unknown as QuestionRow[])
          .sort((a, b) => a.position - b.position)
          .map((q) => ({
            id: q.id,
            kind: q.kind,
            purpose: q.purpose,
            stem: q.stem,
            options: q.options,
            answer: q.key?.answer,
            explanation: q.explanation,
            source: { url: q.source_url, title: q.source_title, passage: q.source_passage },
          })),
      };
    }),
  };
}

/**
 * What a draft may be based on: the card's own words and the source passages
 * its quizzes quote. Nothing about any person.
 */
export async function readGrounding(slug: string): Promise<Passage[]> {
  const client = await createRequestClient();
  const { data } = await client
    .from("content_items")
    .select(
      `version:content_versions!content_items_current_version_fkey ( title, summary, takeaways ),
       quizzes ( versions:quiz_versions ( retired_at, questions:quiz_questions ( id, source_title, source_passage ) ) )`,
    )
    .eq("slug", slug)
    .maybeSingle();
  if (!data?.version) return [];
  const version = data.version as unknown as { title: string; summary: string; takeaways: string[] };
  const quizzes = data.quizzes as unknown as Array<{
    versions: Array<{ retired_at: string | null; questions: Array<{ id: string; source_title: string; source_passage: string }> }>;
  }>;
  const quoted = new Map(
    quizzes
      .flatMap((quiz) => quiz.versions.filter((v) => v.retired_at === null).flatMap((v) => v.questions))
      .map((q) => [q.source_passage, q.source_title]),
  );
  return [
    { id: "card", title: version.title, text: [version.summary, ...version.takeaways].join("\n") },
    ...[...quoted].slice(0, 8).map(([text, title], i) => ({ id: `source-${i + 1}`, title, text })),
  ];
}
