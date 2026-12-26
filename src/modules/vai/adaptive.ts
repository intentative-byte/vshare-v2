/**
 * What VAI changed, in words.
 *
 * The decision is made by the database when an attempt is finished
 * (app.adapt), from proven answers only: right first time, and still right
 * days later. This turns the recorded rule and its counts into a sentence, so
 * the reason shown is the reason it happened.
 *
 * There is no "learning style" here, no guess about who somebody is, and
 * nothing that rewards staying longer.
 */
export type RecordedChange = {
  topic: string;
  what: "level" | "review_pace";
  to: string;
  rule: "ready_for_harder" | "needs_simpler" | "forgetting" | "remembering" | "steady_memory";
  evidence: Record<string, number>;
};

export function explainChange({ topic, to, rule, evidence }: RecordedChange): { change: string; because: string } {
  const recent = `You were right on ${evidence.correct} of your last ${evidence.answers} answers at this level`;
  const later = `You were right on ${evidence.laterCorrect} of ${evidence.laterAnswers} questions asked again after a few days`;
  switch (rule) {
    case "ready_for_harder":
      return { change: `${topic}: suggesting ${to} cards now.`, because: `${recent}.` };
    case "needs_simpler":
      return {
        change: `${topic}: suggesting ${to} cards for now.`,
        because: `${recent}. A simpler explanation first usually makes the next step easier.`,
      };
    case "forgetting":
      return { change: `${topic}: reviews come round sooner.`, because: `${later}.` };
    case "remembering":
      return { change: `${topic}: reviews are spaced further apart.`, because: `${later}, so you need them less often.` };
    case "steady_memory":
      return { change: `${topic}: reviews are back to the usual gap.`, because: `${later}.` };
  }
}
