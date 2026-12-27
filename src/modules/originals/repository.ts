import "server-only";

import { createPrivilegedClient, createPublicClient, createRequestClient } from "@/platform/db/server";
import type { GateReport } from "./gate";
import type { Manifest } from "./manifest";
import type { IntakeOverview, OriginalForStaff, OriginalListing, OriginalMedia, SubmissionStatus } from "./types";

/**
 * Every statement about our own media.
 *
 * Three identities, never mixed:
 *   producer calls use the server's client, and the database authenticates the
 *     producer's token itself in every function;
 *   the job uses the server's client and functions only the server may run;
 *   people, staff and the public are read under row-level security.
 */

export class IntakeError extends Error {
  constructor(
    readonly code: "UNAUTHENTICATED" | "CLOSED" | "CONFLICT" | "UNAVAILABLE",
    message: string,
  ) {
    super(message);
  }
}

async function serverCall<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await createPrivilegedClient().rpc(name, args);
  if (error) {
    if (error.message === "intake: credential not accepted") throw new IntakeError("UNAUTHENTICATED", error.message);
    if (error.message === "intake: closed") throw new IntakeError("CLOSED", error.message);
    if (error.message.startsWith("conflict: ")) throw new IntakeError("CONFLICT", error.message.slice(10));
    throw new IntakeError("UNAVAILABLE", `${name}: ${error.message}`);
  }
  return data as T;
}

// ------------------------------------------------------------- producer --

export type FileSlot = {
  mime: string;
  bytes: number;
  sha256: string;
  storageKey: string;
  stored: boolean;
  open: boolean;
};

export const whoami = (token: string) =>
  serverCall<{ producerId: string; producer: string; intakeEnabled: boolean }>("intake_whoami", { p_token: token });

export const openBatch = (
  token: string,
  key: string,
  requestSha256: string,
  items: Array<{ manifest: Manifest; manifestSha256: string }>,
) =>
  serverCall<{ batchId: string; items: SubmissionStatus[] }>("intake_open_batch", {
    p_token: token,
    p_idempotency_key: key,
    p_request_sha256: requestSha256,
    p_items: items,
  });

export const fileSlot = (token: string, submissionId: string, role: string) =>
  serverCall<FileSlot | null>("intake_file_slot", { p_token: token, p_submission_id: submissionId, p_role: role });

export const markStored = (token: string, submissionId: string, role: string) =>
  serverCall<null>("intake_file_stored", { p_token: token, p_submission_id: submissionId, p_role: role });

export const completeSubmission = (token: string, submissionId: string) =>
  serverCall<SubmissionStatus | null>("intake_complete", { p_token: token, p_submission_id: submissionId });

export const submissionStatus = (token: string, submissionId: string | null) =>
  serverCall<SubmissionStatus[]>("intake_status", { p_token: token, p_submission_id: submissionId });

// ------------------------------------------------------------------ job --

export type ClaimedJob = {
  submissionId: string;
  leaseId: string;
  attempt: number;
  manifest: Manifest;
  files: Partial<Record<"media" | "captions" | "poster", { storageKey: string; bytes: number; sha256: string }>>;
  otherTitles: string[];
};

export const claimJob = () => serverCall<ClaimedJob | null>("intake_claim", { p_lease_seconds: 300 });

export const finishJob = (
  job: ClaimedJob,
  outcome: "accept" | "quarantine" | "retry",
  extra: { report?: GateReport; highImpact?: boolean; measured?: unknown; error?: string },
) =>
  serverCall<string>("intake_finish", {
    p_submission_id: job.submissionId,
    p_lease_id: job.leaseId,
    p_outcome: outcome,
    p_report: extra.report ?? null,
    p_high_impact: extra.highImpact ?? false,
    p_measured: extra.measured ?? null,
    p_error: extra.error ?? null,
  });

export const expireSubmissions = () => serverCall<string[]>("intake_expire", {});

export const runPublisher = () =>
  serverCall<{ ran: boolean; reason?: string; items: Array<{ contentId: string; result: string }> }>("run_publisher", {});

// -------------------------------------------------------- media delivery --

const mediaColumns =
  "id, kind, mime, sha256, width, height, duration_seconds, poster_sha256, alt_text, transcript, language, series_name, episode, disclosure";

type MediaRow = {
  id: string;
  kind: "video" | "image";
  mime: string;
  sha256: string;
  width: number;
  height: number;
  duration_seconds: number | null;
  poster_sha256: string | null;
  alt_text: string;
  transcript: string;
  language: string;
  series_name: string | null;
  episode: number | null;
  disclosure: OriginalMedia["disclosure"];
};

function toMedia(row: MediaRow): OriginalMedia {
  return {
    id: row.id,
    kind: row.kind,
    mime: row.mime,
    sha256: row.sha256,
    width: row.width,
    height: row.height,
    durationSeconds: row.duration_seconds === null ? null : Number(row.duration_seconds),
    hasPoster: row.poster_sha256 !== null,
    altText: row.alt_text,
    transcript: row.transcript,
    language: row.language,
    seriesName: row.series_name,
    episode: row.episode,
    disclosure: row.disclosure,
  };
}

/**
 * Whether this viewer may have this file, decided by row-level security: first
 * as a member of the public, then as whoever is signed in (staff previews).
 */
export async function viewerMayReadMedia(id: string): Promise<boolean> {
  for (const client of [createPublicClient(), await createRequestClient()]) {
    const { data } = await client.from("first_party_media").select("id").eq("id", id).maybeSingle();
    if (data) return true;
  }
  return false;
}

export type MediaObject = { key: string; mime: string; sha256: string };

/** Where the file is kept. Call only after viewerMayReadMedia has said yes. */
export async function mediaObject(id: string, asset: "file" | "captions" | "poster"): Promise<MediaObject | null> {
  const { data, error } = await createPrivilegedClient()
    .from("first_party_media")
    .select("storage_key, mime, sha256, captions_key, captions_sha256, poster_key, poster_mime, poster_sha256")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  if (asset === "file") return { key: data.storage_key, mime: data.mime, sha256: data.sha256 };
  if (asset === "captions") {
    return data.captions_key && { key: data.captions_key, mime: "text/vtt; charset=utf-8", sha256: data.captions_sha256 };
  }
  return data.poster_key && { key: data.poster_key, mime: data.poster_mime, sha256: data.poster_sha256 };
}

// --------------------------------------------------------- public reads --

/** The media of one published card, or null. Row-level security decides. */
export async function findPublicMedia(contentId: string): Promise<OriginalMedia | null> {
  const { data, error } = await createPublicClient()
    .from("first_party_media")
    .select(mediaColumns)
    .eq("content_id", contentId)
    .maybeSingle();
  return error || !data ? null : toMedia(data as unknown as MediaRow);
}

/** Recently published originals. An empty list on any error, so /learn never breaks. */
export async function listPublicOriginals(limit: number): Promise<OriginalListing[]> {
  const { data, error } = await createPublicClient()
    .from("content_items")
    .select(
      `slug, level, published_at,
       topic:topics!content_items_primary_topic_id_fkey ( name, category:categories ( slug, name ) ),
       version:content_versions!content_items_current_version_fkey ( title, summary, next_step ),
       media:first_party_media!inner ( ${mediaColumns} )`,
    )
    .eq("status", "published")
    .eq("origin", "creator")
    .order("published_at", { ascending: false })
    .limit(limit);
  if (error || !data) return [];

  return data.flatMap((row) => {
    const topic = row.topic as unknown as { name: string; category: { slug: string; name: string } } | null;
    const version = row.version as unknown as { title: string; summary: string; next_step: string } | null;
    const media = (row.media as unknown as MediaRow[])[0];
    if (!topic || !version || !media) return [];
    return [
      {
        slug: row.slug as string,
        title: version.title,
        summary: version.summary,
        nextStep: version.next_step,
        topicName: topic.name,
        categorySlug: topic.category.slug,
        categoryName: topic.category.name,
        level: row.level as string,
        publishedAt: row.published_at as string,
        media: toMedia(media),
      },
    ];
  });
}

// ---------------------------------------------------- people and staff --

/** Runs a function as the signed-in person. Returns the database's message on refusal. */
export async function callAsViewer<T>(name: string, args: Record<string, unknown>): Promise<{ data: T } | { error: string }> {
  const { data, error } = await (await createRequestClient()).rpc(name, args);
  return error ? { error: error.message } : { data: data as T };
}

export async function myProducer(): Promise<{ slug: string; displayName: string } | null> {
  const result = await callAsViewer<{ slug: string; displayName: string } | null>("my_producer", {});
  return "data" in result ? result.data : null;
}

/** The current media of each card, for reviewers. Staff only, by policy. */
export async function mediaForReview(contentIds: string[]): Promise<Map<string, OriginalMedia>> {
  const found = new Map<string, OriginalMedia>();
  if (contentIds.length === 0) return found;
  const { data } = await (await createRequestClient())
    .from("first_party_media")
    .select(`content_id, content_version_id, item:content_items!inner ( current_version_id ), ${mediaColumns}`)
    .in("content_id", contentIds);
  for (const row of data ?? []) {
    const item = row.item as unknown as { current_version_id: string };
    if (item.current_version_id === row.content_version_id) {
      found.set(row.content_id as string, toMedia(row as unknown as MediaRow));
    }
  }
  return found;
}

/** Everything the staff page shows. Each table is filtered by policy. */
export async function intakeOverview(): Promise<IntakeOverview | null> {
  const db = await createRequestClient();
  const [controls, submissions, producers, credentials, originals, approvals] = await Promise.all([
    db.from("release_controls").select("intake_enabled, publisher_enabled, emergency_stop").maybeSingle(),
    db
      .from("intake_submissions")
      .select("id, content_key, revision, state, last_error, report, created_at")
      .order("created_at", { ascending: false })
      .limit(50),
    db.from("producers").select("id, slug, display_name, active, user_id").order("slug"),
    db
      .from("producer_credentials")
      .select("id, producer_id, label, expires_at, revoked_at, last_used_at")
      .neq("label", "studio session")
      .order("created_at", { ascending: false }),
    db
      .from("content_items")
      .select(
        `id, slug, status, current_version_id,
         version:content_versions!content_items_current_version_fkey ( title ),
         media:first_party_media ( content_version_id, revoked_at, ${mediaColumns} )`,
      )
      .eq("origin", "creator")
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("release_approvals")
      .select("content_version_id, expires_at, last_result")
      .is("cancelled_at", null)
      .is("released_at", null),
  ]);
  if (!controls.data) return null;

  const rows = await Promise.all(
    (originals.data ?? []).map(async (row): Promise<OriginalForStaff | null> => {
      const media = (row.media as unknown as Array<MediaRow & { content_version_id: string; revoked_at: string | null }>).find(
        (m) => m.content_version_id === row.current_version_id,
      );
      if (!media) return null;
      const blockers = await callAsViewer<string[]>("first_party_release_blockers", { p_content_id: row.id });
      const approval = approvals.data?.find((a) => a.content_version_id === row.current_version_id);
      return {
        contentId: row.id as string,
        versionId: row.current_version_id as string,
        slug: row.slug as string,
        title: (row.version as unknown as { title: string } | null)?.title ?? "",
        status: row.status as string,
        sha256: media.sha256,
        blockers: "data" in blockers ? blockers.data : ["could_not_check"],
        approval: approval
          ? { expiresAt: approval.expires_at as string, lastResult: approval.last_result as string | null }
          : null,
        media: toMedia(media),
        revoked: media.revoked_at !== null,
      };
    }),
  );

  return {
    controls: {
      intakeEnabled: controls.data.intake_enabled as boolean,
      publisherEnabled: controls.data.publisher_enabled as boolean,
      emergencyStop: controls.data.emergency_stop as boolean,
    },
    submissions: (submissions.data ?? []).map((s) => ({
      id: s.id as string,
      contentId: s.content_key as string,
      revision: s.revision as number,
      state: s.state as IntakeOverview["submissions"][number]["state"],
      lastError: s.last_error as string | null,
      report: s.report as GateReport | null,
      createdAt: s.created_at as string,
    })),
    producers: (producers.data ?? []).map((p) => ({
      id: p.id as string,
      slug: p.slug as string,
      displayName: p.display_name as string,
      active: p.active as boolean,
      linked: p.user_id !== null,
    })),
    credentials: (credentials.data ?? []).map((c) => ({
      id: c.id as string,
      producerId: c.producer_id as string,
      label: c.label as string,
      expiresAt: c.expires_at as string,
      revokedAt: c.revoked_at as string | null,
      lastUsedAt: c.last_used_at as string | null,
    })),
    originals: rows.filter((row): row is OriginalForStaff => row !== null),
  };
}
