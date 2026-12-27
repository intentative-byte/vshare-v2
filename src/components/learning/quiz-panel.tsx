"use client";

import { useEffect, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextField } from "@/components/ui/text-field";
import { valueLevel } from "@/modules/content";
import {
  answerQuestion,
  checkAnswer,
  finishAttempt,
  startAttempt,
  type Answer,
  type AttemptResult,
  type Marked,
  type Question,
  type Quiz,
} from "@/modules/learning";

type Mode = { kind: "practice" } | { kind: "kept"; attemptId: string };

function inWords(question: Question, answer: Answer): string {
  if (typeof answer === "number") return String(answer);
  return question.options.filter((option) => answer.includes(option.id)).map((option) => option.text).join(", ");
}

/**
 * An optional quiz. One question at a time, no clock, no lives, no streak.
 *
 * Practising stores nothing. Somebody with an account can choose to keep the
 * attempt, which is what schedules reviews and feeds their Growth Board.
 */
export function QuizPanel({ quiz, canKeep }: { quiz: Quiz; canKeep: boolean }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [marked, setMarked] = useState<Record<string, Marked>>({});
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const level = valueLevel(quiz.valueLevel);
  const question = quiz.questions[index];

  // Move a screen reader and the keyboard on to each new step.
  useEffect(() => {
    if (mode) heading.current?.focus();
  }, [mode, index, result]);

  async function run<T>(work: () => Promise<{ ok: true; data: T } | { ok: false; error: { message: string } }>): Promise<T | null> {
    setBusy(true);
    setProblem(null);
    const outcome = await work().catch(() => ({ ok: false as const, error: { message: "That did not send. Check your connection and try again." } }));
    setBusy(false);
    if (outcome.ok) return outcome.data;
    setProblem(outcome.error.message);
    return null;
  }

  async function start(keep: boolean) {
    setResult(null);
    setIndex(0);
    setMarked({});
    if (!keep) return setMode({ kind: "practice" });
    const started = await run(() => startAttempt({ quizId: quiz.id }));
    if (!started) return;
    setMarked(Object.fromEntries(started.answered.map((m) => [m.questionId, m])));
    const next = quiz.questions.findIndex((q) => !started.answered.some((m) => m.questionId === q.id));
    setIndex(next === -1 ? quiz.questions.length - 1 : next);
    setMode({ kind: "kept", attemptId: started.attemptId });
  }

  async function answer(given: Answer) {
    if (!mode || !question) return;
    const reply = await run<Marked>(() =>
      mode.kind === "kept"
        ? answerQuestion({ attemptId: mode.attemptId, questionId: question.id, answer: given })
        : checkAnswer({ questionId: question.id, answer: given }),
    );
    if (reply) setMarked((all) => ({ ...all, [question.id]: reply }));
  }

  async function next() {
    if (index < quiz.questions.length - 1) return setIndex(index + 1);
    if (mode?.kind === "kept") {
      const finished = await run(() => finishAttempt({ attemptId: mode.attemptId }));
      if (finished) setResult(finished);
      return;
    }
    const correct = Object.values(marked).filter((m) => m.correct).length;
    setResult({ correct, total: quiz.questions.length, counted: false, notCountedReason: null, nextReviewAt: null });
  }

  const title = "text-lg text-white focus:outline-none";

  return (
    <Card as="section" className="mt-6">
      {!mode ? (
        <>
          <h3 className={title}>{quiz.title}</h3>
          <p className="mt-1 text-sm text-silver">
            {quiz.questions.length} questions · {level.name}, ages {level.ages} · {quiz.difficulty}
          </p>
          <p className="mt-3 text-sm text-silver">
            Optional, with no timer. Every answer comes with the reason and the source.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {canKeep ? (
              <Button disabled={busy} onClick={() => void start(true)}>
                Start and keep my result
              </Button>
            ) : null}
            <Button variant={canKeep ? "secondary" : "primary"} disabled={busy} onClick={() => void start(false)}>
              Practise
            </Button>
          </div>
          <p className="mt-3 text-xs text-silver-dim">
            {canKeep
              ? "Practice is not recorded. A kept result is private to you and brings ideas back for review when you are likely to forget them."
              : "Practice is not recorded. Adults with an account can choose to keep results."}
          </p>
        </>
      ) : result ? (
        <Finished
          heading={
            <h3 ref={heading} tabIndex={-1} className={title}>
              {result.correct} of {result.total} right
            </h3>
          }
          result={result}
          kept={mode.kind === "kept"}
          reflection={quiz.reflection}
          onAgain={() => setMode(null)}
        />
      ) : question ? (
        <>
          <p className="tabular text-xs font-semibold tracking-wide text-gold uppercase">
            Question {index + 1} of {quiz.questions.length}
            {mode.kind === "practice" ? " · practice" : ""}
          </p>
          <h3 ref={heading} tabIndex={-1} className={`mt-1 ${title}`} id={`stem-${question.id}`}>
            {question.stem}
          </h3>
          {marked[question.id] ? (
            <Feedback question={question} marked={marked[question.id]!}>
              <Button className="mt-5" disabled={busy} onClick={() => void next()}>
                {index < quiz.questions.length - 1 ? "Next question" : "Finish"}
              </Button>
            </Feedback>
          ) : (
            <AnswerForm key={question.id} question={question} busy={busy} onAnswer={(given) => void answer(given)} />
          )}
        </>
      ) : null}
      <p role="alert" className="mt-3 text-sm text-danger">
        {problem}
      </p>
    </Card>
  );
}

function AnswerForm({ question, busy, onAnswer }: { question: Question; busy: boolean; onAnswer: (answer: Answer) => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [number, setNumber] = useState("");
  const many = question.kind === "multiple_choice";
  const parsed = Number(number.replaceAll(",", ""));
  const ready = question.kind === "numeric" ? number.trim() !== "" && Number.isFinite(parsed) : chosen.length > 0;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onAnswer(question.kind === "numeric" ? parsed : chosen);
      }}
    >
      {question.kind === "numeric" ? (
        <TextField id={`answer-${question.id}`} className="mt-4" label="Your answer" hint="A number." inputMode="decimal" value={number} onChange={(event) => setNumber(event.target.value)} />
      ) : (
        <fieldset aria-labelledby={`stem-${question.id}`} className="mt-4 grid gap-2">
          {many ? <p className="text-sm text-silver">Choose every one that is right.</p> : null}
          {question.options.map((option) => (
            <label
              key={option.id}
              className="flex min-h-12 cursor-pointer items-center gap-3 rounded-[var(--radius-control)] border border-border-strong bg-raised px-4 py-2 text-text has-checked:border-gold"
            >
              <input
                type={many ? "checkbox" : "radio"}
                name={question.id}
                value={option.id}
                checked={chosen.includes(option.id)}
                onChange={(event) =>
                  setChosen(many ? (event.target.checked ? [...chosen, option.id] : chosen.filter((c) => c !== option.id)) : [option.id])
                }
                className="size-5 shrink-0 accent-[var(--color-gold)]"
              />
              {option.text}
            </label>
          ))}
        </fieldset>
      )}
      <Button type="submit" className="mt-4" disabled={busy || !ready}>
        Check my answer
      </Button>
    </form>
  );
}

function Feedback({ question, marked, children }: { question: Question; marked: Marked; children: React.ReactNode }) {
  return (
    <>
      <div role="status" className="mt-4 rounded-[var(--radius-card)] border border-border-strong bg-raised p-4">
        <p className={`font-semibold ${marked.correct ? "text-success" : "text-white"}`}>
          {marked.correct ? "That’s right." : "Not quite, and that’s useful to know."}
        </p>
        <p className="mt-2 text-sm text-text">
          You said: {inWords(question, marked.answer)}
          {marked.correct ? null : (
            <>
              <br />
              The answer: <strong className="text-white">{inWords(question, marked.rightAnswer)}</strong>
            </>
          )}
        </p>
        <p className="mt-3 text-text">{marked.explanation}</p>
        <blockquote className="mt-3 border-l-2 border-gold/50 pl-3 text-sm text-silver">{marked.source.passage}</blockquote>
        <p className="mt-2 text-sm">
          <a href={marked.source.url} target="_blank" rel="noreferrer nofollow" className="font-semibold text-blue underline">
            {marked.source.title}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      </div>
      {children}
    </>
  );
}

function Finished({ heading, result, kept, reflection, onAgain }: { heading: React.ReactNode; result: AttemptResult; kept: boolean; reflection: string | null; onAgain: () => void }) {
  return (
    <>
      {heading}
      <p className="mt-2 text-silver">
        {result.correct === result.total
          ? "Every one. The real test is whether it is still there next week."
          : "The ones you missed are the ones worth another look."}
      </p>
      {kept ? (
        <p className="mt-2 text-sm text-silver">
          {result.counted
            ? "Kept, privately. "
            : "This one was faster than the questions can be read, so it is kept but does not count towards your Growth Board. "}
          {result.nextReviewAt
            ? `First review: ${new Date(result.nextReviewAt).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}.`
            : null}
        </p>
      ) : null}
      {reflection ? (
        <div className="mt-4 rounded-[var(--radius-card)] border border-gold/30 bg-raised p-4">
          <p className="text-xs font-semibold tracking-wide text-gold uppercase">Something to think about</p>
          <p className="mt-1 text-text">{reflection}</p>
          <p className="mt-2 text-xs text-silver-dim">There is no right answer to this one. It is not marked and nothing is sent.</p>
        </div>
      ) : null}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button variant="secondary" onClick={onAgain}>
          Go again
        </Button>
        {kept ? (
          <ButtonLink href="/you/growth" variant="ghost">
            My Growth Board
          </ButtonLink>
        ) : null}
      </div>
    </>
  );
}
