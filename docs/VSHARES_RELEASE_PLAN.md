# VSHARES — Release Plan (MVP)

- Version: 0.1 (plan; nothing is deployed) · Date: 2026-11-14
- No deployment, paid service or production operation happens without explicit owner authorisation.

## 0. Current plan, 2026-12-26

Replaces sections 2, 4, 4a and 7 below. **Nothing here has been done.** Each stage needs
its own approval.

### Stage A: private staging, fixtures only

A **new, separate** Supabase project and one web service. The existing project and its
ten drafts are not used, connected or changed: no password or key for them is entered
anywhere in this stage. Upgrading them is a different approval,
`VSHARES_HOSTED_MIGRATION_PLAN.md`.

**What it holds.** Two cards and two quizzes in Engineering, each titled "Test fixture",
quoted from NASA teaching pages (`fixtures/staging/engineering-path.json`), plus whatever
the owner does there. No originals, no real users, no catalogue.

| Step | Who | Do | Undo |
|---|---|---|---|
| 1 | Owner | Create a free Supabase project named `vshares-staging`, Central EU (Frankfurt). The free plan allows two active projects | Delete the project |
| 2 | Owner | Save a Supabase access token limited to that project, through Claude's secure form | Revoke it |
| 3 | Claude | Create the tables and subjects, the private 50 MB store, and the fixtures | Delete the project |
| 4 | Owner | Create a Render web service, Frankfurt, 0.5 CPU and 512 MB, from the approved commit. Automatic deploys **off** | Delete the service |
| 5 | Owner | Enter the settings below in Render, never in chat or the repository | Remove them |
| 6 | Claude | Allow the staging address for sign-in; turn guest sign-in on | Remove it |
| 7 | Owner, then Claude | Sign in once; that account is then made the administrator | Remove the role |
| 8 | Claude | Run `scripts/check-staging.mjs --upload`: strangers refused, 50 MB accepted. Intake is on only while it runs, for a test producer whose key lasts an hour. Claude never needs the staging password. The test file stays in the private store, 5% of its free space. | Delete the service |
| 9 | Owner | Read both fixtures, approve and publish them, then take the path | Archive them |

Step 3, for a project whose database port cannot be reached, is
`apply-to-project.mjs --subjects --print` then `load-staging-fixtures.mjs --print`. Each is
one transaction and refuses a project that is not empty. **Never use `--seed` here**: it
loads the ten real drafts.

**Addresses.** Expected `https://vshares-staging.onrender.com`. Render may add letters if
the name is taken, so use the one it shows.

| Page | Path |
|---|---|
| Home, and the learning feed | `/`, `/learn` |
| Engineering | `/explore/engineering` |
| First and second step | `/c/fixture-turning-force`, `/c/fixture-balance-point` |
| Growth Board | `/you/growth` |
| Reviewing | `/admin/editorial`, `/admin/learning` |
| Health, the only open address | `/api/health` |

Render settings: build `npm ci --include=dev && npm run build`; start `npm run start`;
health check `/api/health`; one instance. Node 22 comes from `package.json`.

| Setting | Value | Secret |
|---|---|---|
| `ACCESS_GATE` | `password`. A site with a public address will not start until this is chosen | |
| `ACCESS_GATE_PASSWORD` | 20 or more random characters | **Yes** |
| `NEXT_PUBLIC_SITE_URL` | The staging address. Needed at build time, so rebuild after changing it | |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | From the **new** project. Also build-time | |
| `SUPABASE_SERVICE_ROLE_KEY` | From the **new** project | **Yes** |
| `MEDIA_BUCKET` | `vshares-originals` | |
| `TRUSTED_PROXY_HOPS` | `1`, then confirmed on staging: too high lets a visitor fake their address | |
| `AI_PROVIDER`, `BOT_PROTECTION` | `off` | |

**Who can see it.** Chrome asks for the staging password before any page, image, video or
form. Without it everything but the health check answers "not allowed", and search engines
are told to stay out. Inside, the usual rules still apply: sign-in by email link, adults
only, practice without an account keeps nothing, and only reviewed cards are public. The
file upload and scheduled-job addresses are outside the password because each needs its own
key. It is one shared password: change it if it is passed on.

**Sign-in email.** Supabase's own sender allows two messages an hour, only to members of the
Supabase organisation. That is enough for the owner. Anybody else needs an email service first.

**Intake, publishing and AI stay off** apart from step 8, which makes no card. No scheduled job runs until an original goes on staging.

### Stage B: first original

`VSHARES_ORIGINALS_INTAKE.md` §5. Needs one reviewer who did not make it, or two if it
is high impact.

### Stage C: pilot

The existing project, upgraded by its own plan, on the Pro plan. Staging stays separate, so
test data never mixes with real people's. Then a domain, a verified email sender, bot protection, the privacy notice, the
DPIA and the scheduled jobs. Ten people first, then the rest.

### Rolling back

| Problem | Do | Loses |
|---|---|---|
| A bad app version | Render: Deploys, **Rollback** on the last good one. It reuses the old build and keeps the last 5 on the free workspace | Nothing |
| A bad original | **Take down**, or **Emergency stop** at `/admin/originals` | Nothing |
| A bad card | **Archive** | Nothing |
| A bad migration | It rolls itself back. If found later, fix forward | Nothing |
| Lost or damaged data | Restore the newest backup into a new project | Everything since that backup |

An older version of the app is still held to the release gate, because the gate is in the
database. It only shows a plainer error when a review is missing.

### Backups

Staging holds nothing that cannot be loaded again, so it has no backup. For the existing
project see `VSHARES_HOSTED_MIGRATION_PLAN.md`. The pilot's Pro plan keeps seven daily
backups; also take the same three files weekly and before each migration. None of this covers uploaded
files, so keep every master video and manifest.

### Monthly cost

Read on Render's and Supabase's own pages on 2026-12-26, before tax.

| | Staging | Pilot |
|---|---|---|
| Supabase | $0 | $25 |
| Render web service | $7 (0.5 CPU, 512 MB) | $25 (1 CPU, 2 GB) |
| Render scheduled job | none | about $1 to $2 |
| Render workspace, email, Turnstile, AI | $0 | $0 |
| **Total** | **$7** | **about $52, plus traffic and a domain** |

- Render bills by the second, so a part month costs less. Included: 5 GB of traffic, then
  $0.15 per GB; 500 build minutes.
- A free Supabase project sleeps after a week unused and is woken by hand.
- Adding the scheduled job later is at least $1 a month.
- One person opening pages and uploading 50 MB peaked at 256 MB of the 512 MB, measured
  on a copy held to that size.

**Not stated on Render's pages:** its request-size and timeout limits, whether a card is
needed, and what a suspended service costs. Step 7 settles the first. Deleting the service
is the certain way to stop the charge.

### First-upload checklist

- [ ] Final video, H.264, at most 50 MB, and captions that match every spoken word
- [ ] Rights for the voice, music, images and characters, in writing
- [ ] AI disclosure: what was generated, and with which tool
- [ ] Each factual claim, with a source and the passage that supports it
- [ ] The manifest, with the hash and size of each file
- [ ] One reviewer with their own account who did not make it, or two if high impact
- [ ] Intake on, Publisher off
- [ ] After release: watched on a signed-out phone, with captions, to the end

## 1. Release objective

Put the MVP in front of roughly 100 invited users and measure the validation targets in the master spec §B1.

## 2. Current state of environments

| Environment | State | Evidence |
|---|---|---|
| Local development | Works for the legacy app without a database | Build verified 2026-11-14 |
| Local Supabase | Not yet set up for the rebuild | Planned in M1 |
| Hosted Supabase project | **Unknown** | No credentials or project reference in the repository or this environment |
| Render deployment | **Unknown** | `render.yaml` exists; whether a service was ever created from it cannot be checked from here |
| Lovable beta | Historical reference only. Not used for hosting, deployment or any production function (permanent owner decision) | — |

The plan assumes no production environment exists. If one does, it is inventoried before anything is changed, and existing data is neither migrated nor deleted without approval.

## 3. Environments to establish

| Environment | Purpose | Data | Who can access |
|---|---|---|---|
| Local | Development and automated tests | Seed data only | Developers |
| CI | Every push: tests against an ephemeral local Supabase | Fixtures | Automated |
| Preview | Owner review of milestones | Seed data; no real users | Owner, invited reviewers |
| Production | The pilot | Real users | Public by invitation |

Preview and production are separate Supabase projects with separate keys. Secrets live only in the hosting provider's and GitHub's secret stores.

## 4. Decisions and approvals needed before release

| Item | Options | Cost note |
|---|---|---|
| Hosting | To be selected and approved separately. Candidates: Render (existing blueprint), Vercel, or any Node/container host — the build is host-agnostic. Lovable is excluded | Free tiers sleep or carry usage limits; a paid tier is advisable for a pilot |
| Supabase plan | Free or Pro | Free has no point-in-time recovery, limited backups and pauses inactive projects — not recommended for real user data |
| Supabase region | London or an EU region | — |
| Email delivery for magic links | A transactional email provider with a verified sending domain | Supabase's built-in sender is rate-limited and for testing only |
| Domain | Owner to provide | Registration cost |
| Google OAuth client | Owner creates in Google Cloud | Free |
| CAPTCHA for guest sign-in | Provider choice | Free tiers exist |
| Error tracking and uptime monitoring | Optional third-party services | Free tiers exist |

Exact prices are not quoted here because they were not verified in this session; an itemised, checked cost sheet will be presented for approval in M8.

## 4a. Milestone 8 — the hardening plan

Written at the end of Milestone 7, in the order the work has to happen.
Nothing here can start until the owner chooses a deployment platform and a
development project exists, because most of it needs a running service.

### Stage 1 — unblock verification (needs: a development project)

1. Create the development project (`VSHARES_SUPABASE_SETUP.md`). URL and
   publishable key only; the service-role key never enters chat or the repository.
2. Run the 62 live checks in `VSHARES_LIVE_VERIFICATION.md`, in the order given
   there. Record each result with its date and environment in the test report.
3. **Measure the 60-second first-win benchmark on a real journey.** It is the
   product's own acceptance criterion and has never been measured. If it is not
   met, that is a finding to act on, not a number to adjust.
4. **Verify account erasure end to end, through a real sign-in.** Until this
   passes, full erasure stays unclaimed.

### Stage 2 — make the catalogue operable (needs: nothing new)

5. Check the first ten source links where the web is reachable, then publish
   them. No card can be published until this happens.
6. Owner's editorial review of batch 1, then batch 2.
7. **Build the admin catalogue and taxonomy interface.** A release blocker:
   today a moderator cannot add a topic without a database session.

### Stage 3 — security and accessibility (needs: stages 1 and 2)

8. ASVS Level 2 walk-through, recorded item by item in the security document.
9. Accessibility audit including a **manual screen-reader pass** — axe is
   automated coverage, not an audit.
10. Performance budget check on the learner-facing path, with Lighthouse on a
    mobile profile. The analytics path is already measured; this one is not.
11. Dependency audit re-run, and the one moderate dev-only advisory re-checked.

### Stage 4 — operations (needs: a deployment platform)

12. Configure the scheduler in `VSHARES_SCHEDULED_JOBS.md`: the nightly rollup
    and the **approved** guest dry run. The destructive purge stays off.
13. **Backup and restore drill**, performed and recorded. Not a documented
    procedure — an executed one.
14. Runbook: what to do when the rollup fails, when reconciliation reports a
    mismatch it cannot explain, when a report of harmful content arrives, and
    when someone asks for their data outside the self-service path.
15. Incident and breach procedure, with the 72-hour ICO notification path.

### Stage 5 — legal and launch readiness (needs: owner and, where chosen, legal)

16. Privacy notice and terms drafts, from `VSHARES_SECURITY.md` §6 and the data
    inventory. Owner or legal sign-off.
17. A short DPIA, which §6 recommends because the product profiles learning
    behaviour.
18. Region decision and the processor list, once the platform is chosen.
19. Release checklist walked through on the staging environment.
20. Owner go/no-go.

### What would make Milestone 8 fail

- Any live check still skipped.
- Full erasure still unverified end to end.
- The admin catalogue interface still missing.
- An unexecuted backup drill.
- Any open critical or high defect.

None of these is negotiable against a date.

## 5. Release gates

All must be true, and recorded in `VSHARES_TEST_REPORT.md`:

1. Every MVP acceptance criterion (spec §B5) has a passing automated test.
2. CI green on the release commit: lint, typecheck, unit, database, integration, E2E, accessibility, audit, secret scan.
3. Security: ASVS L2 walk-through complete; no open critical or high findings.
3a. **Release blocker:** the eight live authentication tests pass against a real auth service. Procedure in `VSHARES_VERIFICATION_PROCEDURE.md`. Until then authentication is implemented, not verified.
3b. **Release blocker:** every published card has a recorded successful link check. Enforced by the database, so it cannot be skipped.
4. Privacy: privacy notice and terms approved by the owner; consent behaviour verified; export and deletion verified on the preview environment.
5. Content: launch catalogue reviewed and approved by the owner; every link checked within 7 days of launch.
6. Operations: backups enabled and one restore drill performed; health and readiness checks monitored; runbook written; first admin account bootstrapped.
7. Performance budget met on a mid-range mobile profile for the home and first-card pages (targets set in M1 and measured, not assumed).
8. Owner go/no-go recorded.

## 6. Rollout

1. Deploy to preview; owner walkthrough using the first-user test script.
2. Deploy to production behind an invite flag; internal smoke test.
3. Invite the first 10 users; watch errors and the first-session funnel for 48 hours.
4. Fix, then invite the rest in batches.
5. Weekly validation review against the spec targets.

## 7. Rollback

- Application: redeploy the previous build (kept by the host).
- Database: migrations are forward-only and additive during the pilot; a destructive migration requires a backup taken immediately before and owner approval.
- Feature flags switch off submission, guest accounts or analytics independently if any misbehaves.

## 8. After release

Incident process, weekly dependency updates, and a decision point at the end of the pilot: proceed to R2, iterate on the MVP, or stop.
