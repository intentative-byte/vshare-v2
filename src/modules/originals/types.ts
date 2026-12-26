import type { GateReport } from "./gate";
import type { Manifest } from "./manifest";

export type SubmissionState = "receiving" | "queued" | "checking" | "in_review" | "quarantined" | "failed" | "expired";

export type SubmissionStatus = {
  submissionId: string;
  contentId: string;
  revision: number;
  state: SubmissionState;
  manifestSha256: string;
  attempts: number;
  lastError: string | null;
  report: GateReport | null;
  expiresAt: string;
  createdAt: string;
  files: Partial<Record<"media" | "captions" | "poster", { stored: boolean; bytes: number; sha256: string }>>;
  duplicate?: boolean;
};

export type BatchItemResult =
  | SubmissionStatus
  | { contentId: string | null; state: "refused"; reason: string; fields?: Record<string, string> };

/** What the public is told about a piece of our own work. */
export type OriginalMedia = {
  id: string;
  kind: "video" | "image";
  mime: string;
  sha256: string;
  width: number;
  height: number;
  durationSeconds: number | null;
  hasPoster: boolean;
  altText: string;
  transcript: string;
  language: string;
  seriesName: string | null;
  episode: number | null;
  disclosure: {
    credits: Manifest["credits"];
    quotes: Manifest["quotes"];
    rights: Manifest["rights"];
    ai: Manifest["ai_disclosure"];
    fiction: Manifest["fiction"];
    sources: Manifest["sources"];
    claims: Manifest["claims"];
    noClaimsReason: string | null;
    audience: string;
    tags: string[];
  };
};

export type OriginalListing = {
  slug: string;
  title: string;
  summary: string;
  nextStep: string;
  topicName: string;
  categorySlug: string;
  categoryName: string;
  level: string;
  publishedAt: string;
  media: OriginalMedia;
};

export type OriginalForStaff = {
  contentId: string;
  versionId: string;
  slug: string;
  title: string;
  status: string;
  sha256: string;
  blockers: string[];
  approval: { expiresAt: string; lastResult: string | null } | null;
  media: OriginalMedia;
  revoked: boolean;
};

export type IntakeOverview = {
  controls: { intakeEnabled: boolean; publisherEnabled: boolean; emergencyStop: boolean };
  submissions: Array<{
    id: string;
    contentId: string;
    revision: number;
    state: SubmissionState;
    lastError: string | null;
    report: GateReport | null;
    createdAt: string;
  }>;
  producers: Array<{ id: string; slug: string; displayName: string; active: boolean; linked: boolean }>;
  /** Admin only; empty for a moderator. */
  credentials: Array<{
    id: string;
    producerId: string;
    label: string;
    expiresAt: string;
    revokedAt: string | null;
    lastUsedAt: string | null;
  }>;
  originals: OriginalForStaff[];
};
