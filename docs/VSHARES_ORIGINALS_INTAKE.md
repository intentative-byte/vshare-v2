# VSHARES Originals: intake and first-upload runbook

How a finished video or picture from Dot or Claude becomes a public card. Both use
the same queue. **Nothing is hosted yet, so there is no live address.** On staging it
is `https://<staging host>/api/intake/v1/batches`, and Dot's page is `/studio`.

## 1. The path

1. A producer sends a manifest and its files.
2. The files are checked against the manifest (size, SHA-256, real type, dimensions,
   length, captions against transcript, each claim against its passage, safety,
   rights, disclosure). A failure quarantines the item with reasons.
3. A pass becomes a **draft card** with an unchangeable version. It is not approved.
4. People review that exact version. The producer's own approval never counts;
   high-impact subjects need two reviewers.
5. The source links are checked.
6. An administrator approves the release of that exact file, now or at a set time.
7. The publisher releases it, if it is switched on. It is **off by default**.

A changed file is a new revision: a live card comes down until it is reviewed.

## 2. The manifest

Schema: `docs/intake/manifest.schema.json`. Real examples:
`the-measure-of-a-shadow.json` (video) and `from-the-tiniest-sprout.json` (picture).
`content_id` is the permanent name and `revision` goes up by one. Fiction is
labelled as fiction. Rights and AI use are stated for each part; leave a field out
rather than guess, and the item is refused with the name of the missing field.

| File | Limit |
|---|---|
| Video | MP4, H.264 with AAC sound, 50 MB, 10 minutes; captions required |
| Picture | PNG, JPEG or WebP, 8 MB; description required |
| Captions / poster | WebVTT, 200 KB / 1 MB |
| Batch | 20 items |

## 3. The interface

Every request: `Authorization: Bearer <producer credential>`. Every reply:
`{ ok: true, data }` or `{ ok: false, error: { code, message, fields? } }`.

| Request | Does |
|---|---|
| `POST /api/intake/v1/batches` with `{ idempotency_key, items: [manifest] }` | Opens submissions. Each item answers separately: `receiving`, its existing state, or `refused` with fields |
| `PUT /api/intake/v1/submissions/{id}/files/{media\|captions\|poster}` | Sends one file's bytes. Size and hash must match |
| `POST /api/intake/v1/submissions/{id}/complete` | Queues the checks |
| `GET /api/intake/v1/submissions` and `/{id}` | State and report |

Every step can be repeated safely: the same item sent twice is one submission.
States: receiving, queued, checking, in review, quarantined, failed. Limits: 600
requests an hour per credential. An unfinished upload expires after 24 hours.

**Access.** An administrator creates a producer and a credential at
`/admin/originals`. It is shown once, stored only as a hash, lasts at most 90 days
and can be revoked at once. It can submit and read its own items, nothing else.
Dot signs in and uses `/studio`, with no credential to handle.

**The clock.** Something must call `POST /api/internal/originals` once a minute with
`Authorization: Bearer <INTAKE_WORKER_SECRET>`. Until it does, items wait safely.

## 4. Hosting and cost

Prices read on 2026-12-26, before tax.

- **Vercel does not fit as built.** It accepts 4.5 MB per request, or 20 MiB in a
  beta; the first video is 22.1 MB. Uploads would have to go straight to storage.
- **A container host such as Render fits.** Its pages state no
  request-size or timeout limit, so upload a 50 MB file on staging before relying on it.

| | Staging | Pilot (recommended) |
|---|---|---|
| Supabase | $0: 1 GB files, 5 GB traffic, **no backups, pauses after a week idle** | Pro $25: 100 GB files, 250 GB traffic, daily backups |
| Render web service | $7: 0.5 CPU, 512 MB | $25: 1 CPU, 2 GB |
| Render workspace | Hobby $0, 5 GB traffic, then $0.15 per GB | the same |
| Sign-in email (Resend) | $0: 3,000 a month, 100 a day | $0 |
| Render scheduled job, once a minute | none until an original goes there | about $1 to $2 |
| Turnstile | $0 | $0 |
| Anthropic | $0, off | $0, off |
| **A month** | **$7**  | **about $52, plus video traffic and a domain** |

512 MB is enough for one person: a 50 MB upload, its checks and a phone session peaked at
256 MB. It is not enough for a pilot: the app reached 505 MB while every browser suite ran
at once. The scheduled job is $0.00016 a minute of running time with a $1 minimum; its
shortest interval is not stated.

**Video traffic.** One full play of a 22 MB video is counted twice: out of storage and
out of the app. 1,000 full plays is about 22 GB, so about $2.50 on Render and nothing
extra on Supabase Pro. 10,000 is about 220 GB: about $32. The free Supabase plan
stops at roughly 225 plays a month. Above about 20,000 plays, put a CDN in front.

## 5. First-upload runbook

Before starting: the hosted migration plan is done; the app is on staging; two people
other than the producer have staff accounts; the video and its rights are final.

1. In the host's secret store set `INTAKE_WORKER_SECRET` (32 or more random
   characters), the Supabase settings and `TRUSTED_PROXY_HOPS`.
2. Set up the once-a-minute call in section 3.
3. Give the owner both roles. An administrator who is not also a moderator cannot
   review.

   ```bash
   node scripts/bootstrap-staff.mjs <owner email> admin
   ```

   ```bash
   node scripts/bootstrap-staff.mjs <owner email> moderator
   ```

4. At `/admin/originals` create the producer `claude`, issue a credential, and turn
   **Intake** on. Leave **Publisher** off.
5. Check the files against the manifest, then submit. `VSHARES_INTAKE_URL` and
   `VSHARES_INTAKE_TOKEN` are set in the shell only.

   ```bash
   node scripts/originals.mjs submit docs/intake/the-measure-of-a-shadow.json --dir <folder with the files>
   ```

   ```bash
   node scripts/originals.mjs status
   ```

6. When it says `in_review`, a reviewer opens `/admin/editorial`, watches it to the
   end, reads every claim against its source, sets the age label at
   `/admin/learning`, and records a decision.
7. Check its links.

   ```bash
   node scripts/check-links.mjs --slug=the-measure-of-a-shadow
   ```

8. **Founder decision.** An administrator chooses **Approve release** for that exact
   file, then turns **Publisher** on. It appears within a minute.
9. On a signed-out phone, watch it with captions. If anything is wrong, use **Take
   down** or the **Emergency stop** at `/admin/originals`, which stops playback at once.
10. Turn **Publisher** off again.

## 6. What has been proven

Locally, through the real pages and command line, with the real 58-second video "The
Measure of a Shadow" and the real artwork "From the Tiniest Sprout": upload, checks,
review, release, playing on a phone, take-down and revocation (14 of 14 tests). The
first attempt was **quarantined**, correctly: three claims were worded too far from
their passages. The claims were corrected, not the check.

**Not tested: Genesis 02 and 06.** Those files were never supplied. The rejected
Genesis Chapter 1 narrator is no longer used anywhere in the tests. No original is
approved for release.
