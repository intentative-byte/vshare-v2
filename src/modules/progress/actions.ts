"use server";

import { z } from "zod";
import { defineAction } from "@/platform/action";
import { failWithDefault, ok } from "@/platform/result";
import { rateLimitRules } from "@/platform/rate-limit";
import { createRequestClient } from "@/platform/db/server";

/**
 * What someone did with a card.
 *
 * Opening and completing are different things and are recorded separately.
 * Only completion counts as progress, and only the person can say they have
 * completed something — it is never inferred from how long a page was open.
 */

export type InteractionState = {
  opened: boolean;
  completed: boolean;
  saved: boolean;
  liked: boolean;
  skipped: boolean;
  feedback: "useful" | "not_useful" | null;
  changed: boolean;
};

const interactionInput = z
  .object({
    contentId: z.string().uuid(),
    kind: z.enum(["open", "complete", "save", "like", "skip", "useful", "not_useful"]),
    value: z.boolean().optional(),
  })
  .strict();

export const setInteraction = defineAction({
  name: "progress.setInteraction",
  // A guest may learn and save; the account is created by this first write.
  access: "viewer",
  input: interactionInput,
  rateLimit: rateLimitRules.interactionPerUser,
  handler: async ({ contentId, kind, value }) => {
    const supabase = await createRequestClient();

    const { data, error } = await supabase.rpc("set_interaction", {
      p_content_id: contentId,
      p_kind: kind,
      p_value: value ?? true,
    });

    if (error) {
      return failWithDefault("UNAVAILABLE");
    }

    return ok(data as unknown as InteractionState);
  },
});

export const listSaved = defineAction({
  name: "progress.listSaved",
  access: "viewer",
  input: z.object({}).strict(),
  handler: async () => {
    const supabase = await createRequestClient();

    const { data, error } = await supabase
      .from("content_interactions")
      .select(
        `content_id, saved_at,
         content:content_items (
           slug, level, estimated_minutes,
           topic:topics!content_items_primary_topic_id_fkey ( name ),
           version:content_versions!content_items_current_version_fkey ( title, summary )
         )`,
      )
      .not("saved_at", "is", null)
      .order("saved_at", { ascending: false })
      .limit(100);

    if (error || !data) {
      return failWithDefault("UNAVAILABLE");
    }

    return ok(
      data.map((row) => {
        const content = row.content as unknown as {
          slug: string;
          level: string;
          estimated_minutes: number;
          topic: { name: string } | null;
          version: { title: string; summary: string } | null;
        } | null;

        return {
          contentId: row.content_id as string,
          slug: content?.slug ?? "",
          title: content?.version?.title ?? "",
          summary: content?.version?.summary ?? "",
          topicName: content?.topic?.name ?? "",
          level: content?.level ?? "beginner",
          estimatedMinutes: content?.estimated_minutes ?? 0,
          savedAt: row.saved_at as string,
        };
      }),
    );
  },
});

/**
 * The facts behind the next best move: what was started and left, and what
 * was saved and never opened.
 */
export const getNextBestFacts = defineAction({
  name: "progress.getNextBestFacts",
  access: "viewer",
  input: z.object({}).strict(),
  handler: async () => {
    const supabase = await createRequestClient();

    const { data, error } = await supabase
      .from("content_interactions")
      .select(
        `content_id, opened_at, completed_at, saved_at,
         content:content_items (
           slug,
           version:content_versions!content_items_current_version_fkey ( title )
         )`,
      )
      .is("completed_at", null)
      .limit(100);

    if (error || !data) {
      return failWithDefault("UNAVAILABLE");
    }

    const cardOf = (row: (typeof data)[number]) => {
      const content = row.content as unknown as { slug: string; version: { title: string } | null } | null;
      return { slug: content?.slug ?? "", title: content?.version?.title ?? "" };
    };

    // A card that has since been withdrawn is not something to send anyone to.
    const isReadable = (row: (typeof data)[number]) => cardOf(row).slug !== "";

    const startedNotFinished = data
      .filter((row) => row.opened_at !== null && isReadable(row))
      .sort((a, b) => String(b.opened_at).localeCompare(String(a.opened_at)))
      .map((row) => ({
        contentId: row.content_id as string,
        ...cardOf(row),
        openedAt: row.opened_at as string,
      }));

    const savedNotOpened = data
      .filter((row) => row.saved_at !== null && row.opened_at === null && isReadable(row))
      .sort((a, b) => String(b.saved_at).localeCompare(String(a.saved_at)))
      .map((row) => ({
        contentId: row.content_id as string,
        ...cardOf(row),
        savedAt: row.saved_at as string,
      }));

    return ok({ startedNotFinished, savedNotOpened });
  },
});

export const getProgressSummary = defineAction({
  name: "progress.getProgressSummary",
  access: "viewer",
  input: z.object({}).strict(),
  handler: async () => {
    const supabase = await createRequestClient();

    const { data, error } = await supabase
      .from("content_interactions")
      .select("completed_at, completed_minutes, saved_at")
      .not("completed_at", "is", null);

    if (error || !data) {
      return failWithDefault("UNAVAILABLE");
    }

    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const completedThisWeek = data.filter(
      (row) => new Date(row.completed_at as string).getTime() >= weekAgo,
    );

    const minutes = (rows: typeof data) =>
      rows.reduce((total, row) => total + ((row.completed_minutes as number) ?? 0), 0);

    const activeDays = new Set(
      data.map((row) => (row.completed_at as string).slice(0, 10)),
    ).size;

    const savedResult = await supabase
      .from("content_interactions")
      .select("content_id, content:content_items ( primary_topic_id )")
      .not("saved_at", "is", null);

    const topicsResult = await supabase
      .from("content_interactions")
      .select("content:content_items ( primary_topic_id )")
      .not("completed_at", "is", null);

    const topicIds = new Set(
      (topicsResult.data ?? [])
        .map((row) => (row.content as unknown as { primary_topic_id: string } | null)?.primary_topic_id)
        .filter((value): value is string => Boolean(value)),
    );

    // Every number here comes from a completion record. Nothing counts
    // impressions, opens or time on the page.
    return ok({
      week: { completed: completedThisWeek.length, minutes: minutes(completedThisWeek) },
      allTime: {
        completed: data.length,
        minutes: minutes(data),
        activeDays,
        topicsExplored: topicIds.size,
        saved: (savedResult.data ?? []).length,
      },
    });
  },
});
