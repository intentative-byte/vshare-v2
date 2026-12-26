# VAI Learning Intelligence 01: gap analysis and pilot protocol

2026-12-26. **Design only. Nothing here is built, switched on or tested on anybody.**
The gap analysis was read-only. Staging and launch stay first; this must not delay them.

**In one paragraph.** VSHARES can already measure a subject. It cannot yet say whether one
*idea* is understood, retained and applied, because each idea has only one question. The
pilot adds a small set of equivalent questions and asks one thing: does being asked again
after three real days help people use an idea a week later, compared with reading it again
for the same number of visits? It needs about 65 adults to finish, 36 reviewed questions,
no AI and no change to the Value Score.

## 1. Gap analysis

| Area | What the code does today | Where | Gap for this pilot |
|---|---|---|---|
| Value Score | 40/30/20/10, minimums 5, 5, 3 and 2, no score if any part is missing | `src/modules/learning/score.ts:35`, `:81` | None. **Leave it alone** |
| Evidence counts | Latest 20 answers of each kind, per subject | `my_learning_evidence()`, `supabase/migrations/20261226140000_growth_and_adaptation.sql:201` | Per subject only; nothing per idea |
| What counts | `first`, `delayed` (3 days or more) or `repeat`, set by the server clock | `answer_question()`, `20261226130000_quizzes.sql:381`, `:422` | Good. The pilot copies the rule |
| One question per idea | `unique (quiz_version_id, concept_key)` | `20261226130000_quizzes.sql:55`; `src/modules/learning/schemas.ts` (the "own concept" check) | **Main gap.** No equivalent or unseen second question; an idea is either "understanding" or "application", never both |
| Ideas have no identity | `concept_key` means something only inside one quiz | `20261226130000_quizzes.sql:45`, `:418` | Cannot link an idea across a card, a review and a later question |
| Review schedule | 1, 3, 7, 14, 30, 60 days, times a pace of 0.7, 1 or 1.3 | `finish_quiz_attempt()`, `20261226140000...sql:128`, `:137` | Everybody gets it, so there is no comparison. One due idea brings back the whole quiz |
| Adaptation | Changes review pace and level from recent answers | `app.adapt()`, `20261226140000...sql:51` | Would change the timing during a test |
| Recommendation | First rule that applies, with its reason; a due review comes first | `src/modules/vai/next-best.ts:50` | Good. No choose, skip or stop, and no record of a skip |
| Growth Board | Scores, due reviews, changes with Undo, reset | `src/components/learning/growth-board.tsx:37` | No idea-level view |
| Consent | Records one kind only, `analytics` | `consent_events`, `20261114170000_data_rights.sql:35` | Needs its own, separate learning-pilot consent |
| Adults | Accounts are for adults by self-declaration; guests are refused | `app.require_learner()`, `20261226130000_quizzes.sql:343` | Ask again at enrolment. Age is still not verified |
| Privacy | Staff cannot see anybody's answers | `20261226130000_quizzes.sql:140` | Good, so results need a function that returns totals only |
| Export, reset, deletion | All cover today's tables | `export_my_data()`, `reset_learning()`, `20261226140000...sql:307`, `:274` | New tables must be added to each and tested |
| Experiments | None | | No assignment, study switch or stopping rule |

**A defect found, not changed.** If a quiz is clicked through too fast, the attempt is rightly
not counted, but its answers still use up "first" (`20261226130000_quizzes.sql:414` looks at
every attempt). A proper retake straight afterwards is then a "repeat" and scores nothing. It was
confirmed on a local database: ten answers, none scored. It never inflates a score, but it can
leave a learner stuck at "not enough evidence". Suggested fix, separately: ignore uncounted attempts there.

**Content gap.** No engineering card is published. The three ancient-engineering drafts hold ten
ideas with one question each. The pilot needs twelve ideas with three.

## 2. The idea-level evidence view

Words, never a number, percentage, rank or badge. Each of the three lines is judged alone.

| Line | Uses |
|---|---|
| Understood | First answers to understanding questions |
| Retained | Answers at least three real days after that idea was last seen |
| Applied | First answers to application questions not shown before |

| Shown as | Rule |
|---|---|
| Not enough evidence | Fewer than two counted answers, on different questions |
| Shown | The latest two are both right |
| Mixed evidence | One of the latest two is right |
| Not shown yet | Neither is right |

- So **one answer never decides anything**. "Retained" needs two answers on different days.
- Rushed, repeated and practice answers do not count. Nor do self-ratings, time spent or visits.
- Each line lists its answers and dates, so a learner can check it.
- It never feeds the Value Score. Today every idea would read "not enough evidence", which is correct.

## 3. Experiment 1: being asked again, or reading again

**Question.** After three real days, does answering a question about an idea lead to better use
of that idea a week later than re-reading the question with its answer?

**Design.** Each person is their own comparison. Twelve ideas, four from each ancient-engineering
card, are put into six pairs of similar difficulty before the study starts. For each person and
pair, the server tosses a coin: one idea is asked again, the other re-read.

| Step | Earliest, by the server clock | Both ideas in a pair get | Difference |
|---|---|---|---|
| 1. Learn | Day 0 | The same card, worked example and one question with feedback | None |
| 2. Come back | 3 days after step 1 | One screen on the idea | **Asked** and given feedback, or **shown** the same question and answer |
| 3. Use it | 7 days after step 2 | One application question never shown before | None |
| 4. Recall | Straight after step 3 | The step 2 question again | None |

Step 3 comes before step 4 so that recall questions cannot give hints. Questions are in random
order. Step 2 stays open for 4 days and step 3 for 7; later than that is recorded as missed.

**Equal conditions.** Same first learning, same visits, same days. The two step 2 screens may
still take different time. Total time per kind is measured for the study only, never shown or
rewarded, and reported beside the result.

**Real time only.** The server refuses an early step. No setting, role or test account can shorten
the gap. Automated tests backdate rows in a disposable local database, and those rows can never
be counted as results.

**Keeping it clean.** Pilot answers live in their own tables, so they do not touch the Value Score,
review schedule or VAI's levels. Only people who have not answered those cards' quizzes may join. If
someone takes an ordinary quiz on a pilot card later, it is noted and a second analysis leaves them out.

### Measures

| | Measure |
|---|---|
| **Primary, one only** | Share right on unseen application questions: asked again minus re-read, per person |
| Secondary | The same for recall in step 4 |
| Check | Step 1 results should be about equal between the two |
| Safety | People who stop, skip or report a problem |
| Never a success measure | Visits, minutes, streaks, clicks, number of cards |

**Analysis, fixed before the first person joins.** Everybody who finishes step 3 is counted under
the condition they were given, even if they skipped step 2. The test is a sign-flip permutation test
on each person's difference, two-sided at 5%, with a 95% interval. There is one look at the result,
at the end. Everything secondary is labelled exploratory.

### How many people

Simulated 1,500 studies per setting. Chance of detecting a true gain:

| True gain | 30 finish | 40 | 60 | 80 | 100 |
|---|---|---|---|---|---|
| 10 points, 6 pairs | 48% | 60% | 79% | 87% | 95% |
| 15 points, 6 pairs | 81% | 91% | 99% | 99% | 100% |
| 10 points, 4 pairs | 35% | 44% | 61% | 76% | 83% |
| No gain (false alarm) | 5% | 5% | 5% | 5% | 5% |

- **Target: 65 people finishing**, for about an 80% chance of seeing a 10-point gain.
- Assuming 60% finish, invite about **110**. That rate is a guess; replace it after ten people.
- With fewer than 30, report only whether the process worked, never whether it helped.
- Assumed: 50% right when re-reading, and spreads of 1.0 between people, 0.8 between questions and
  0.5 in how much people benefit, in log-odds. These are assumptions, not data. After 20 people, check the spread
  with the two conditions still hidden, and change the target only on that.

### What the result would mean

| Result | Do |
|---|---|
| Interval wholly above zero, gain of 5 points or more | Keep spaced questions; plan a repeat with another subject |
| Interval includes zero | Say "not shown". Do not call it "no effect" unless the interval also rules out 10 points |
| Interval wholly below zero | Stop using it for these cards and say so |

### Stop or invalidate

- Any person sees another's data, or a guest's answer is stored: stop at once.
- A pilot question proves wrong or ambiguous: drop that pair for everybody and report it.
- Step 1 differs by more than 10 points between conditions: the assignment is suspect; investigate first.
- More than half leave before step 3, or leaving is clearly tied to step 2: report feasibility only.
- Fewer than 9 in 10 recorded gaps meet the minimum: a fault in the clock rule; results are void.

## 4. Experiment 2: mixing problem types

Separate study, separate consent, other ideas, and **not before Experiment 1 has reported**.

**Question.** After guided practice on each type, does mixing types help people choose the right
method a week later, compared with practising one type at a time?

- Two matched sets of three easily confused problem types. For each person one set is mixed and
  the other blocked, by coin toss, with the order balanced.
- **Guided practice first**: a worked example, then two right in a row on each type. Only then does
  the mixed or blocked practice start, with the same questions, number and day.
- Primary measure: unseen questions seven or more days later, where the learner must first choose
  the method. Mixing often feels harder, so how it feels is not the measure.
- Sample size is worked out from Experiment 1's real spread. No figure is claimed now.
- Both sets still have to be written. Three cards do not hold enough distinct problem types.

## 5. What the learner sees

> **A suggestion from VAI.** You learned this three days ago. Coming back after a gap may help it
> stick. We are testing whether that is true. About 5 minutes.
> **[Do it now] [Skip this one] [Leave the pilot]**

- The reason is the rule that fired, with its date. Nothing says "you're falling behind".
- Skipping costs nothing, sends no reminder and is recorded only as a skip.
- "Show me the answer instead" is always allowed. The idea is still analysed as it was assigned.
- They are told that two ways are being compared, but not which one an idea is in until the end.

## 6. Consent and data

- Off by default, adults only, invitation only, separate from analytics consent, never pre-ticked.
- Asks for "I am 18 or over" and says what is kept, why, for how long and how to leave.
- **Kept:** which idea, condition, step, answer, right or wrong, server times, skip, total screen time.
  **Not kept:** device, location, typing, or anything about health.
- Guests and practice: nothing stored, as now. No rankings and no rewards.
- Leaving offers "stop, keep my answers" or "stop and delete". Deleting the account or resetting
  Engineering deletes them too. Export includes every row.
- Results come from one administrator function that returns totals, only at 20 or more finishers,
  with no names or IDs. Totals already reported cannot be un-reported; the consent text says so.
- Raw pilot answers are deleted 90 days after the report (proposed).
- **Before anybody joins:** add this to the data protection impact assessment and have the consent
  text reviewed.

## 7. Research notes

These papers are the reason to test, **not proof that it works here**. Their details were checked
against the publisher index; the papers were not re-read, and no effect sizes are quoted from memory.

| Topic | Paper |
|---|---|
| Being tested against restudying | Rowland (2014), doi 10.1037/a0037559 |
| Whether that carries over to new uses | Pan and Rickard (2018), doi 10.1037/bul0000151 |
| Spacing | Cepeda and others (2006), doi 10.1037/0033-2909.132.3.354 |
| Interleaving | Brunmair and Richter (2019), doi 10.1037/bul0000209 |

**Two design ideas, not laws of learning.** Neither changes the Value Score or decides anything alone.

- *We only ever see part of what somebody knows.* So the idea view names its evidence, says
  "not enough" readily and never sums a person up.
- *How hard something feels may depend on how complex it is and what the learner already knows.*
  So pairs are matched on complexity, and step 1 results are used to check for prior knowledge.

An optional "how hard was that?" could be added later and would never count as mastery. No
health or food content is included.

## 8. Implementation plan

Only after staging is live and the plan is approved. Each step can stop on its own.

| Step | Work | Where |
|---|---|---|
| 1 | Twelve ideas, six pairs, 36 cited questions, independently reviewed; the three cards approved | `content/drafts/`, checked by `scripts/import-card-drafts.mjs` |
| 2 | One new migration, no change to existing rows: `pilot_studies` (status `off`), `pilot_items`, `pilot_answer_keys`, `pilot_enrolments`, `pilot_assignments`, `pilot_responses` | `supabase/migrations/`, a new file |
| 3 | Functions: join, next step, respond, skip, leave; idea evidence; totals. Row-level security; users read only their own rows and no table is written directly | Same file |
| 4 | Add to export, reset and consent kinds | `export_my_data()`, `reset_learning()`, `consent_events` |
| 5 | Pure rules: evidence words, reasons | New `src/modules/learning/concepts.ts`, beside `score.ts`, not inside it |
| 6 | Screens: consent, one step, idea view | `src/components/learning/`, `/you/growth` |
| 7 | Switch: `LEARNING_PILOT=off` in `src/platform/env.ts` **and** the database status. Both are needed | |

**Tests before anyone is invited**

| Test | Proves |
|---|---|
| `value-score.test.ts` unchanged, and the same learner's score before and after the pilot | The score is untouched |
| Zero, one, two agreeing and two disagreeing answers | One answer decides nothing |
| 2 days 23 hours refused, 3 days accepted; no role can bypass it | Real elapsed time |
| 10,000 assignments are balanced, and a retry does not re-toss | Fair assignment |
| Two learners, a guest, staff and signed-out | Isolation; guests store nothing |
| Leave, reset and delete the account, then count rows; export compared with the tables | Deletion and export |
| Study off, or switch off: every function refuses | Off by default |
| The analysis on simulated data with a known gain and with none | The analysis finds what is there and no more |
| Phone, keyboard and accessibility checks | Usable by everybody |

## 9. Limits

- About 65 invited adults and three cards show whether it helps *them* with *this*. Not everybody, not every subject.
- A person sees both conditions, so doing well on one idea may help its partner. That would hide a gain, not invent one.
- Re-reading is a fair comparison, not "doing nothing". The gain over doing nothing is not measured.
- Two application answers are thin evidence about one idea. The view says so by its rule.

## 10. Decisions for the owner

1. Approve this protocol, or change it, before any code.
2. Fix the rushed-attempt defect as its own small change: recommended.
3. Who writes and who independently reviews the 36 questions.
