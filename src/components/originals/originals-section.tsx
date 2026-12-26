import { ButtonLink } from "@/components/ui/button";
import { interleaveByCategory, type OriginalListing } from "@/modules/originals";
import { OriginalDetails } from "./original-details";
import { OriginalPlayer } from "./original-player";

/** A short list with an end. More would be scrolling for its own sake. */
const SHOWN = 6;

/** Published VSHARES Originals on /learn. Renders nothing when there are none. */
export function OriginalsSection({ originals }: { originals: OriginalListing[] }) {
  const shown = interleaveByCategory(originals, SHOWN);
  if (shown.length === 0) return null;

  return (
    <section aria-labelledby="originals" className="mt-10">
      <h2 id="originals" className="text-lg text-white">
        VSHARES Originals
      </h2>
      <p className="mt-1 text-sm text-silver">Nothing plays until you press play.</p>
      <ul className="mt-4 grid gap-8">
        {shown.map((item) => (
          <li key={item.media.id}>
            <article aria-labelledby={`original-${item.media.id}`}>
              <OriginalPlayer media={item.media} title={item.title} />
              <p className="tabular mt-3 flex flex-wrap gap-x-3 text-xs font-semibold tracking-wide text-gold uppercase">
                <span>{item.categoryName}</span>
                <span className="text-silver-dim">{item.level}</span>
              </p>
              <h3 id={`original-${item.media.id}`} className="mt-1 font-display text-xl font-bold text-white">
                {item.title}
              </h3>
              <p className="mt-2 text-silver">{item.summary}</p>
              <p className="mt-3 rounded-[var(--radius-control)] border border-gold/30 bg-raised p-3 text-sm text-text">
                <strong className="font-semibold text-white">Next step.</strong> {item.nextStep}
              </p>
              <OriginalDetails media={item.media} />
              <ButtonLink href={`/c/${item.slug}`} variant="secondary" className="mt-4">
                Open this card
              </ButtonLink>
            </article>
          </li>
        ))}
      </ul>
      <p className="mt-8 text-sm text-silver-dim">That is all of them for now.</p>
    </section>
  );
}
