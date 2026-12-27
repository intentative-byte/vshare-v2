# VSHARES: levels, quizzes, the Growth Board and VAI

Built and tested locally. Nothing here is on a hosted project.

## 1. Subjects

Nineteen categories. The eight original ones keep their ids, slugs and cards.
Eleven are new: mathematics, languages, science, engineering, sports, cooking,
history, culture, arts, trades and life skills. Financial literacy and
technology were already there.

## 2. Value Levels

| Level | Ages |
|---|---|
| Discover | 5–8 |
| Explore | 9–12 |
| Grow | 13–15 |
| Apply | 16–17 |
| Master | 18+ |

- **Age suitability and difficulty are separate.** A card has a difficulty
  (beginner to advanced) and, once a reviewer has judged that exact version, the
  youngest level it suits. An advanced card can suit a twelve-year-old.
- A card nobody has judged says "Age suitability not yet reviewed" and appears
  only under Master. A new version has to be judged again.
- Any reader may choose any level. The choice is in the page address, never saved.
- A card can carry an explanation per level, written by staff and approved by a
  different person.

**Children.** Accounts are for adults; the sign-in form says so. There is no age
question, child account, profile, leaderboard, advert or messaging. Anybody can
read and practise without an account, and nothing about that is stored.
**Before VSHARES is promoted to under-18s, get advice on the ICO Children's Code
and write a data protection impact assessment.** The Code can apply to a site
children are likely to use even when accounts are for adults. This is an open
launch decision, not something the code settles.

## 3. Quizzes

- Kinds: one answer, several answers, true or false, a number, and reflection.
  Reflection has no right answer: it is never marked, sent or stored.
- Every factual question needs an answer, an explanation, a source link and the
  passage relied on. A quiz version cannot be edited, only replaced, and its
  author cannot approve it, and a high-impact card needs two approvers. Example: `docs/learning/quiz.example.json`.
- Answers never reach the browser before the learner has answered.
- **Practise** keeps nothing. **Start and keep my result** needs an account.
- One answer per question per attempt. A repeated press or request returns the
  first result. Reloading resumes the same attempt.
- A wrong answer is told "Not quite, and that's useful to know", with the reason
  and the source.
- An attempt finished implausibly fast is kept but not counted.
- Reviews are due after 1, 3, 7, 14, 30 and 60 days, multiplied by the learner's
  pace (section 5). A miss starts the question again.

## 4. The Value Score

One score per subject, private to the learner. Definition: `src/modules/learning/score.ts`.

| Part | Weight | Measured as | Least evidence |
|---|---|---|---|
| Understanding | 40% | Right the first time a question was met | 5 first answers |
| Remembering | 30% | Right when asked again at least 3 days later | 5 such answers |
| Using it | 20% | Right the first time on a "use it" question | 3 such answers |
| Improvement | 10% | Share of the gap to full marks closed between the first and latest attempt at the same quiz version, 3 or more days apart. Full marks kept is 100%; a fall is 0%, never negative | 2 quizzes |

- **Normalisation:** each part is a percentage from 0 to 100, from the latest 20
  answers.
- **Missing evidence:** a part below its minimum reads "Not enough evidence" with
  the count so far. Unless all four are measured there is **no score**. The
  weight is never shared out and the gap is never a zero.
- Time spent, visits, streaks, saves and likes are not inputs.
- **Known limits.** Scores are not corrected for guessing, so a true-or-false
  question is easier to get right by luck. The minimums are engineering choices
  that keep one lucky answer from moving a score much; they are not validated
  psychometrics. Check them against real answers before relying on them.

## 5. What VAI adapts

| Change | Evidence |
|---|---|
| Suggest a harder level | At least 5 answers at this level, 80% or more right, unless later memory is under 60% |
| Suggest a simpler level | At least 5 answers, under 50% right |
| Reviews closer together (0.7×) | At least 5 delayed answers, under 60% right |
| Reviews further apart (1.3×) | At least 5 delayed answers, 90% or more right |

Format preference comes from session reviews, as before. Every change is listed on
the Growth Board with its evidence and an Undo button; a subject, or everything,
can be reset, which deletes the answers behind it. A level the learner set
themselves is left alone, as is everybody who has turned personalisation off. VAI
does not assume a "learning style", optimise watch time or infer anything
sensitive. All of this is arithmetic in the database: no model is involved.

## 6. Optional AI drafting

Off by default. When on, a reviewer sees "Draft with AI" for a level
explanation, and **nothing else changes**: learners never talk to a model, and
no learner data is sent to one.

A draft must quote the card's own passages word for word, use no number they do
not contain, and stay within length. Anything else is thrown away: a refusal, a
cut-off reply, invalid output, a timeout. There is no retry and no second model,
because the safe fallback is the reviewed text already on the card and because
one reservation must cover exactly one call. A second person still approves
every draft.

Each call is reserved at its worst-case price before it is made. The database
refuses it if the day's limit would be passed, across all servers, and keeps
the model, prompt version, reply, cost and reasons for staff to audit.

| Setting | Meaning |
|---|---|
| `AI_PROVIDER` | `off` (default), `mock` (refused in production) or `anthropic` |
| `AI_MODEL` | `claude-opus-5-6` (default), `claude-sonnet-5-6` or `claude-haiku-5-5` |
| `AI_DAILY_BUDGET_USD` | Required, above zero, to switch on |
| `ANTHROPIC_API_KEY` | Server only; set in the host's secret store, never in the repository |

The default model needs 30-day data retention at Anthropic. Card text is all it
receives.

### The benchmark

```bash
node scripts/benchmark-vai.mjs
```

60 explanations (12 real cards at 5 levels) plus two hostile sources, against
the reviewed text VSHARES shows without a model. **Only the free stand-in has
been run.** It proves the harness and the gate, and says nothing about a real
model's quality, cost or speed. In that run 55 of 60 passed; five were
correctly discarded as too long for their level.

### When API credits become useful

Not for launch, and not for anything a learner sees today. The precise point:

1. the hosted migrations are applied and staff can use `/admin/learning`; and
2. at least one card is published and reviewers are writing level explanations
   by hand and finding that slow.

Then run the live benchmark once:

```bash
node scripts/benchmark-vai.mjs --live --budget 5 --out benchmark-live.md
```

Expected cost, **estimated, not measured**: about $0.03 to $0.05 a draft on the
default model at $4 in and $20 out per million tokens, so roughly $2 to $3, with
$5 as a hard stop. $5 is also the smallest purchase. Turn drafting on only if
the drafts pass the gate and a reviewer prefers them side by side.

## Worked example

`fixtures/staging/engineering-path.json` is the smallest path that earns a score: two cards,
two quizzes, six understanding and four "use it" questions. Taken twice, three or more days
apart, it gives 5 of 6, 9 of 10, 3 of 4 and one of two quizzes improved, so
33.3 + 27 + 15 + 5 = **80**. `tests/e2e/engineering-path.spec.ts` proves it in the browser,
with the days simulated. On staging they have to pass.

## Ancient engineering drafts

`content/drafts/ancient-engineering.json`: three cards, two quizzes (six understanding, four
"use it" questions), three explanations and 26 quotations checked word for word. All are
AI-assisted drafts awaiting an independent reviewer.

- The owner's own card text was not supplied. The screw and aqueduct cards follow the owner's
  corrections; the third, on lifting machines, is a stand-in for whatever the third card was.
- The ship account says one man pumped the hold with an "engine" devised by Archimedes. It
  does not say "screw", so the card does not either.
- Subject and topic IDs are made separately in each database, so the importer looks them up by
  name and refuses a topic that is not in Engineering.
- Rights for each translation are listed in the file.

```bash
node scripts/import-card-drafts.mjs content/drafts/ancient-engineering.json --verify-sources
```
