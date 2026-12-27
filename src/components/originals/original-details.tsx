import { Disclosure } from "@/components/ui/disclosure";
import type { OriginalMedia } from "@/modules/originals";

const link = "break-words text-blue underline";

/** Who made it, what it rests on, what is invented and what a machine did. */
export function OriginalDetails({ media }: { media: OriginalMedia }) {
  const d = media.disclosure;

  return (
    <div className="mt-4 grid gap-3 text-sm text-silver">
      {media.kind === "video" ? <p id={`about-${media.id}`} className="sr-only">{media.altText}</p> : null}
      <p>
        {media.seriesName ? `${media.seriesName}${media.episode === null ? "" : `, episode ${media.episode}`}. ` : ""}
        Created by <span className="font-semibold text-white">{d.credits.created_by}</span>.
        {d.credits.others.map((credit) => ` ${credit.role}: ${credit.name}.`).join("")}
      </p>
      {d.fiction.is_fiction ? (
        <p>
          <strong className="text-white">Fiction.</strong> {d.fiction.notice}
        </p>
      ) : null}
      {d.quotes.map((quote) => (
        <p key={quote.text}>
          Quoted: {quote.author}, <cite>{quote.work}</cite>
          {quote.translator ? `, translated by ${quote.translator}` : ""}
          {quote.reader ? `, read by ${quote.reader}` : ""}.
        </p>
      ))}
      <p>
        <strong className="text-white">{d.ai.used ? "Made with AI help." : "No AI used."}</strong> {d.ai.statement}
      </p>

      <Disclosure label="Read the transcript">
        <p lang={media.language} className="whitespace-pre-line">
          {media.transcript}
        </p>
      </Disclosure>
      <Disclosure label="Sources and rights">
        <ul className="grid gap-2">
          {d.sources.map((source) => (
            <li key={source.id}>
              <a href={source.url} target="_blank" rel="noopener noreferrer" className={link}>
                {source.title}
              </a>
              {`, ${source.author ? `${source.author}, ` : ""}${source.publisher}`}
            </li>
          ))}
        </ul>
        <ul className="mt-3 grid gap-1 text-silver-dim">
          {d.rights.components.map((part) => (
            <li key={part.what}>
              {part.what}: {part.holder}. {part.licence}
            </li>
          ))}
        </ul>
      </Disclosure>
    </div>
  );
}
