"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { SelectField } from "@/components/ui/select-field";
import { TextArea } from "@/components/ui/text-area";
import { TextField } from "@/components/ui/text-field";
import { valueLevel, valueLevels, type ValueLevel } from "@/modules/content";
import {
  addExplanation,
  approveExplanation,
  approveQuiz,
  draftWithModel,
  quizDraftSchema,
  retireQuiz,
  saveQuizDraft,
  setValueLevel,
  type CardForLevels,
  type QuizForReview,
} from "@/modules/learning";

type Outcome = { ok: true; data: unknown } | { ok: false; error: { message: string } };
type Act = (work: () => Promise<Outcome>, done: string) => void;

const levelOptions = valueLevels.map((level) => ({ value: level.id, label: `${level.name}, ages ${level.ages}` }));

export function LearningAdmin({ cards, quizzes, canDraft }: { cards: CardForLevels[]; quizzes: QuizForReview[]; canDraft: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [cardId, setCardId] = useState(cards[0]?.id ?? "");
  const card = cards.find((c) => c.id === cardId);

  const act: Act = (work, done) =>
    startTransition(async () => {
      const result = await work();
      setMessage(
        !result.ok
          ? result.error.message
          : result.data === false
            ? "Your approval is recorded. This card is high impact, so one more reviewer is needed."
            : done,
      );
      router.refresh();
    });

  return (
    <>
      <p role="status" className="my-4 min-h-5 text-sm font-semibold text-text">
        {message}
      </p>

      <Card as="section">
        <CardTitle>Cards</CardTitle>
        <SelectField
          id="learning-card"
          className="mt-3"
          label="Card"
          value={cardId}
          onChange={(event) => setCardId(event.target.value)}
          options={cards.map((c) => ({ value: c.id, label: `${c.title} (${c.status}, ${c.valueLevel ?? "age not assessed"})` }))}
        />
        {card ? <CardLevels key={card.id} card={card} pending={pending} act={act} canDraft={canDraft} /> : null}
      </Card>

      <section aria-labelledby="quizzes" className="mt-8">
        <h2 id="quizzes" className="text-lg text-white">
          Quizzes
        </h2>
        {quizzes.length === 0 ? <p className="mt-2 text-sm text-silver">None yet.</p> : null}
        {quizzes.map((quiz) => (
          <QuizReview key={quiz.versionId} quiz={quiz} pending={pending} act={act} />
        ))}
      </section>
    </>
  );
}

function CardLevels({ card, pending, act, canDraft }: { card: CardForLevels; pending: boolean; act: Act; canDraft: boolean }) {
  const [level, setLevel] = useState<ValueLevel>(card.valueLevel ?? "master");
  const [why, setWhy] = useState("");
  const [explainFor, setExplainFor] = useState<ValueLevel>("discover");
  const [body, setBody] = useState("");
  const [ai, setAi] = useState(false);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  function submitQuiz() {
    let parsed;
    try {
      parsed = quizDraftSchema.safeParse(JSON.parse(draft));
    } catch {
      return setProblem("That is not valid JSON.");
    }
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      return setProblem(`${issue.path.join(".")}: ${issue.message}`);
    }
    setProblem(null);
    const quiz = parsed.data;
    act(() => saveQuizDraft({ contentId: card.id, quiz }), "Draft saved. Somebody else has to approve it.");
  }

  return (
    <div className="mt-5 grid grid-cols-1 gap-6">
      <div className="grid grid-cols-1 gap-3">
        <SelectField id="level" label="Youngest age it suits" value={level} onChange={(e) => setLevel(e.target.value as ValueLevel)} options={levelOptions} />
        <TextField id="level-why" label="Why" hint="Shown to readers." value={why} onChange={(e) => setWhy(e.target.value)} />
        <div>
          <Button
            variant="secondary"
            disabled={pending || why.trim().length < 10}
            onClick={() => act(() => setValueLevel({ versionId: card.versionId, level, rationale: why }), "Age label saved.")}
          >
            Save age label
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {card.explanations.map((e) => (
          <div key={e.id} className="rounded-[var(--radius-control)] border border-border p-3">
            <p className="text-xs font-semibold text-gold uppercase">
              {valueLevel(e.level).name} · {e.approvedAt ? "live" : "draft"}
              {e.isAiAssisted ? " · AI-assisted" : ""}
            </p>
            <p className="mt-1 text-sm whitespace-pre-line text-text">{e.body}</p>
            {e.approvedAt ? null : (
              <Button className="mt-2" variant="secondary" disabled={pending} onClick={() => act(() => approveExplanation({ id: e.id }), "Explanation approved.")}>
                Approve this explanation
              </Button>
            )}
          </div>
        ))}
        <SelectField id="explain-for" label="Explain it for" value={explainFor} onChange={(e) => setExplainFor(e.target.value as ValueLevel)} options={levelOptions} />
        {canDraft ? (
          <div>
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() =>
                act(async () => {
                  const result = await draftWithModel({ slug: card.slug, level: explainFor });
                  if (result.ok) {
                    setBody(result.data);
                    setAi(true);
                  }
                  return result;
                }, "Draft ready. Check every word against the source before saving.")
              }
            >
              Draft with AI
            </Button>
          </div>
        ) : null}
        <TextArea id="explain-body" label="Explanation" hint={valueLevel(explainFor).voice} value={body} onChange={(e) => setBody(e.target.value)} />
        <label className="flex items-center gap-2 text-sm text-text">
          <input type="checkbox" checked={ai} onChange={(e) => setAi(e.target.checked)} className="size-4" />
          Drafted with AI assistance
        </label>
        <div>
          <Button
            variant="secondary"
            disabled={pending || body.trim().length < 40}
            onClick={() => act(() => addExplanation({ versionId: card.versionId, level: explainFor, body, isAiAssisted: ai }), "Draft saved. Somebody else has to approve it.")}
          >
            Save explanation draft
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3">
        <TextArea id="quiz-json" label="Quiz file" hint="Paste the JSON. The format is docs/learning/quiz.example.json." value={draft} onChange={(e) => setDraft(e.target.value)} error={problem ?? undefined} />
        <div>
          <Button variant="secondary" disabled={pending || draft.trim() === ""} onClick={submitQuiz}>
            Save quiz draft
          </Button>
        </div>
      </div>
    </div>
  );
}

function QuizReview({ quiz, pending, act }: { quiz: QuizForReview; pending: boolean; act: Act }) {
  const [reason, setReason] = useState("");
  const right = (q: QuizForReview["questions"][number]) =>
    Array.isArray(q.answer)
      ? q.options.filter((o) => (q.answer as string[]).includes(o.id)).map((o) => o.text).join(", ")
      : JSON.stringify(q.answer);

  return (
    <Card as="article" className="mt-4">
      <h3 className="text-white">
        {quiz.title} <span className="text-sm text-silver-dim">version {quiz.versionNo}</span>
      </h3>
      <p className="text-sm text-silver">
        {valueLevel(quiz.valueLevel).name} · {quiz.difficulty} · {quiz.approvedAt ? "live" : "waiting for approval"}
        {quiz.isAiAssisted ? " · AI-assisted" : ""}
      </p>
      <ol className="mt-3 grid list-decimal gap-4 pl-5">
        {quiz.questions.map((q) => (
          <li key={q.id} className="text-sm text-silver">
            <p className="text-text">{q.stem}</p>
            {q.options.length > 0 ? <p>Options: {q.options.map((o) => o.text).join(" / ")}</p> : null}
            <p>
              Answer: <strong className="text-white">{right(q)}</strong> ({q.purpose})
            </p>
            <p>{q.explanation}</p>
            <blockquote className="mt-1 border-l-2 border-gold/50 pl-3">{q.source.passage}</blockquote>
            <a href={q.source.url} target="_blank" rel="noreferrer nofollow" className="text-blue underline">
              {q.source.title}
            </a>
          </li>
        ))}
      </ol>
      {quiz.approvedAt ? (
        <div className="mt-4 grid grid-cols-1 gap-3">
          <TextField id={`retire-${quiz.versionId}`} label="Reason for withdrawing it" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div>
            <Button variant="danger" disabled={pending || reason.trim().length < 3} onClick={() => act(() => retireQuiz({ quizId: quiz.quizId, reason }), "Quiz withdrawn.")}>
              Withdraw quiz
            </Button>
          </div>
        </div>
      ) : quiz.mine ? (
        <p className="mt-4 text-sm text-silver">You wrote this, so somebody else has to approve it.</p>
      ) : (
        <Button className="mt-4" disabled={pending} onClick={() => act(() => approveQuiz({ versionId: quiz.versionId }), "Quiz approved.")}>
          Approve this quiz
        </Button>
      )}
    </Card>
  );
}
