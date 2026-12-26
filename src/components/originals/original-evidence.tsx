import type { OriginalMedia } from "@/modules/originals";
import { OriginalDetails } from "./original-details";
import { OriginalPlayer } from "./original-player";

/** What a reviewer needs beside the card's words: the work itself and its evidence. */
export function OriginalEvidence({ media, title }: { media: OriginalMedia; title: string }) {
  const sources = new Map(media.disclosure.sources.map((source) => [source.id, source]));

  return (
    <div className="mt-4 border-t border-border pt-4">
      <h3 className="text-sm font-bold text-white">The work under review</h3>
      <p className="mt-1 text-xs break-all text-silver-dim">
        SHA-256 {media.sha256} · {media.width} by {media.height}
        {media.durationSeconds ? ` · ${media.durationSeconds} s` : ""} · for {media.disclosure.audience}
      </p>
      <div className="mt-3 max-w-xs">
        <OriginalPlayer media={media} title={title} />
      </div>
      <p className="mt-2 text-xs text-silver">
        <strong className="text-white">Description for people who cannot see it:</strong> {media.altText}
      </p>
      <h4 className="mt-4 text-sm font-bold text-white">Claims and evidence</h4>
      {media.disclosure.claims.length === 0 ? (
        <p className="mt-1 text-xs text-silver">None declared: {media.disclosure.noClaimsReason}</p>
      ) : (
        <ol className="mt-2 grid gap-2">
          {media.disclosure.claims.map((claim) => (
            <li key={claim.id} className="rounded-[var(--radius-control)] border border-border p-2 text-xs text-silver">
              <p className="text-white">{claim.claim}</p>
              <blockquote className="mt-1 border-l-2 border-border-strong pl-2">{claim.passage}</blockquote>
              <a
                href={sources.get(claim.source_id)?.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 block break-words text-blue underline"
              >
                {sources.get(claim.source_id)?.title}
              </a>
            </li>
          ))}
        </ol>
      )}
      <OriginalDetails media={media} />
    </div>
  );
}
