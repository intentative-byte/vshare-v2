"use client";

import type { OriginalMedia } from "@/modules/originals";

/**
 * Plays one of our own videos, or shows one of our images.
 *
 * Nothing starts by itself, nothing loops, and starting one video pauses any
 * other. Captions are on from the start and the browser's own controls keep
 * keyboard, screen-reader and full-screen support.
 */
export function OriginalPlayer({ media, title }: { media: OriginalMedia; title: string }) {
  const frame = "mx-auto block max-h-[80svh] w-full rounded-[var(--radius-card)] border border-border bg-black object-contain";

  if (media.kind === "image") {
    return (
      // The file is private and checked per request, so it cannot go through the image optimiser.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/media/${media.id}/file`}
        alt={media.altText}
        width={media.width}
        height={media.height}
        loading="lazy"
        decoding="async"
        className={frame}
        style={{ height: "auto" }}
      />
    );
  }

  return (
    <video
      controls
      playsInline
      preload={media.hasPoster ? "none" : "metadata"}
      poster={media.hasPoster ? `/media/${media.id}/poster` : undefined}
      width={media.width}
      height={media.height}
      aria-label={title}
      aria-describedby={`about-${media.id}`}
      className={frame}
      style={{ aspectRatio: `${media.width} / ${media.height}` }}
      onPlay={(event) => {
        for (const other of document.querySelectorAll("video")) {
          if (other !== event.currentTarget) other.pause();
        }
      }}
    >
      <source src={`/media/${media.id}/file`} type={media.mime} />
      <track kind="captions" src={`/media/${media.id}/captions`} srcLang={media.language} label="Captions" default />
    </video>
  );
}
