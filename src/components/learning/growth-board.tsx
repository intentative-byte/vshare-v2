"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Disclosure } from "@/components/ui/disclosure";
import { metrics, resetLearning, scoreSubject, undoAdaptation, type LearningEvidence, type Reading } from "@/modules/learning";
import { explainChange } from "@/modules/vai";

function ReadingRow({ reading }: { reading: Reading }) {
  const metric = metrics[reading.metric];
  const measured = reading.status === "measured";
  return (
    <li className="py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold text-text">
          {metric.name} <span className="text-xs font-normal text-silver-dim">{metric.weight}% of the score</span>
        </span>
        <span className="tabular text-right text-sm text-white">
          {measured ? `${Math.round(reading.value)}%` : "Not enough evidence"}
        </span>
      </div>
      {measured ? (
        <div aria-hidden className="mt-2 h-2 overflow-hidden rounded-full bg-raised">
          <div className="h-full rounded-full bg-gold" style={{ width: `${reading.value}%` }} />
        </div>
      ) : null}
      <p className="mt-1 text-xs text-silver-dim">
        {metric.means} {measured ? `From ${reading.from}.` : `${reading.have} of the ${reading.need} ${metric.needs} needed.`}
      </p>
    </li>
  );
}

/** Private progress, subject by subject. Nobody else can open this, staff included. */
export function GrowthBoard({ evidence }: { evidence: LearningEvidence }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);

  async function act(work: () => Promise<{ ok: boolean; error?: { message: string } }>, done: string) {
    setBusy(true);
    const result = await work();
    setBusy(false);
    setAsking(null);
    setMessage(result.ok ? done : (result.error?.message ?? "That did not work."));
    router.refresh();
  }

  return (
    <>
      <p role="status" className="mb-3 text-sm text-silver">
        {message}
      </p>

      {evidence.dueReviews.length > 0 ? (
        <Card emphasis className="mb-6">
          <CardTitle>Ready to review</CardTitle>
          <ul className="mt-3 grid gap-3">
            {evidence.dueReviews.map((due) => (
              <li key={due.quizId} className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-text">
                  {due.title}{" "}
                  <span className="text-sm text-silver-dim">
                    {due.ideas} {due.ideas === 1 ? "idea" : "ideas"}
                  </span>
                </span>
                <ButtonLink href={`/c/${due.cardSlug}#quiz`} variant="secondary">
                  Review
                </ButtonLink>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-silver-dim">They will still be here tomorrow. Nothing is lost by waiting.</p>
        </Card>
      ) : null}

      {evidence.subjects.map((subject) => {
        const { readings, score } = scoreSubject(subject);
        return (
          <Card key={subject.id} as="section" className="mb-6">
            <div className="flex items-start justify-between gap-4">
              <CardTitle>{subject.name}</CardTitle>
              <p className="text-right">
                <span className="block text-xs font-semibold tracking-wide text-silver-dim uppercase">Value Score</span>
                <span className={score === null ? "text-sm text-silver" : "tabular text-2xl font-bold text-gold"}>
                  {score === null ? "Not enough evidence yet" : score}
                </span>
              </p>
            </div>
            <ul className="mt-2 divide-y divide-border">
              {readings.map((reading) => (
                <ReadingRow key={reading.metric} reading={reading} />
              ))}
            </ul>
            {asking === subject.id ? (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p className="text-sm text-text">Delete every {subject.name} answer, review and score? This cannot be undone.</p>
                <Button variant="danger" disabled={busy} onClick={() => void act(() => resetLearning({ subjectId: subject.id }), `${subject.name} was reset.`)}>
                  Delete them
                </Button>
                <Button variant="ghost" onClick={() => setAsking(null)}>
                  Keep them
                </Button>
              </div>
            ) : (
              <Button variant="ghost" className="mt-2" onClick={() => setAsking(subject.id)}>
                Reset {subject.name}
              </Button>
            )}
          </Card>
        );
      })}

      {evidence.changes.length > 0 ? (
        <Card as="section" className="mb-6">
          <CardTitle>What VAI changed, and why</CardTitle>
          <ul className="mt-3 divide-y divide-border">
            {evidence.changes.map((item) => {
              const { change, because } = explainChange(item);
              return (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-text">{change}</p>
                    <p className="text-sm text-silver">{because}</p>
                  </div>
                  {item.undone ? (
                    <span className="text-sm text-silver-dim">Undone</span>
                  ) : (
                    <Button variant="ghost" disabled={busy} aria-label={`Undo: ${change}`} onClick={() => void act(() => undoAdaptation({ id: item.id }), "Put back.")}>
                      Undo
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

      <Disclosure label="How the Value Score works">
        <p>
          The score is 40% understanding, 30% remembering, 20% using it and 10% improvement, from your latest twenty
          answers of each kind. It appears only when all four have enough evidence; a gap is shown as a gap and never
          counted as zero.
        </p>
        <p className="mt-2">
          An answer counts only if you had not just seen it, so retaking a quiz straight away is good practice but does
          not raise anything. Time spent, visits, saves and streaks are never used. It describes your answers here, not
          how clever you are.
        </p>
      </Disclosure>
    </>
  );
}
