"use client";

import { useState } from "react";
import { cn } from "@/components/ui/cn";
import { valueLevel } from "@/modules/content";
import type { Explanation } from "@/modules/content/server";

/** The same idea in different words. Anybody can choose any of them. */
export function Explanations({ items }: { items: Explanation[] }) {
  const [chosen, setChosen] = useState(items[0]!.level);
  const current = items.find((item) => item.level === chosen) ?? items[0]!;

  return (
    <section className="mt-8" aria-labelledby="explained">
      <h2 id="explained" className="text-lg text-white">
        Explained your way
      </h2>
      <p className="mt-1 text-sm text-silver">Pick whichever is clearest. A simpler one is not a lesser one.</p>
      <div role="group" aria-label="How it is explained" className="mt-3 flex flex-wrap gap-2">
        {items.map((item) => (
          <button
            key={item.level}
            type="button"
            aria-pressed={item.level === chosen}
            onClick={() => setChosen(item.level)}
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm font-semibold",
              item.level === chosen ? "border-gold bg-raised text-white" : "border-border-strong text-silver hover:text-white",
            )}
          >
            {valueLevel(item.level).name}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="mt-3 rounded-[var(--radius-card)] border border-border bg-surface p-4">
        <p className="whitespace-pre-line text-text">{current.body}</p>
        {current.isAiAssisted ? (
          <p className="mt-3 text-xs text-silver-dim">Drafted with AI assistance and approved by a person.</p>
        ) : null}
      </div>
    </section>
  );
}
