# Hosted migration plan: the eight new migrations

**Not applied. Needs the owner's explicit approval.** Assumes the hosted project has
migrations 1 to 11 (up to `20261120120000`) and its ten draft cards, as recorded.

| # | Migration | Adds | Changes to existing rows |
|---|---|---|---|
| 12 | `20261226100000_editorial_ledger_core_hash` | Fixes recording of editorial decisions, which fails on hosted Supabase today | None |
| 13 | `20261226110000_originals_intake` | Producers, uploads, media, release controls (all off) | None |
| 14 | `20261226120000_value_levels` | Eleven subjects, age labels, level explanations | None; adds categories and topics |
| 15 | `20261226130000_quizzes` | Quizzes, attempts, answers | None |
| 16 | `20261226140000_growth_and_adaptation` | Learning evidence, adaptation, export of both | None |
| 17 | `20261226150000_model_calls` | The AI budget and audit record | None |
| 18 | `20261226160000_revise_card_source` | Replacing a draft's source link | None |
| 19 | `20261226170000_editorial_release_gate` | No publication without independent review of the exact version | Marks a card high impact if its subject is; returns any published card without the approvals to review. The hosted project has no published cards |

## Steps

1. **Freeze.** Nobody edits cards while this runs. It takes under a minute locally.
2. **Back up.** The free plan has no automatic backups, so this file is the only way back.

   ```bash
   pg_dump "$DATABASE_URL" --format=custom --file=vshares-before-20261226.dump
   ```

3. **Record the starting point**, and compare after step 5.

   ```sql
   select slug, status, current_version_id, md5(row_to_json(c)::text) from public.content_items c order by slug;
   ```

4. **Look, without changing anything.**

   ```bash
   node scripts/apply-to-project.mjs --after=20261120120000 --dry-run
   ```

5. **Apply.** One transaction: all eight or none.

   ```bash
   node scripts/apply-to-project.mjs --after=20261120120000 --confirm
   ```

   **Never add `--seed`.** The ten drafts are already there.

6. **Check.** Step 3's query gives the same ten rows; then

   ```sql
   select count(*) from public.categories;                                   -- 19
   select count(*) from pg_tables where schemaname='public' and not rowsecurity; -- 0
   select intake_enabled, publisher_enabled, emergency_stop from public.release_controls; -- false, false, false
   ```

7. **Create the private file store** (changes storage settings; part of the same approval).

   ```bash
   node scripts/setup-media-bucket.mjs --confirm
   ```

`DATABASE_URL` is the direct connection string. Set it in the shell for the session;
never save it in a file in the repository.

## If something goes wrong

| When | Do |
|---|---|
| Step 5 fails | Nothing was applied. Keep the message and stop |
| Step 6 is wrong, nobody has used the new features | Restore step 2's file into a **new** project and point the app at it. Keep the old project until the new one is checked |
| A fault found later | Turn on the emergency stop at `/admin/originals`, keep the data, and fix forward with a new migration. Restoring would lose everything since the backup |

There are no "down" migrations, by decision: undoing by hand would delete
decision and audit records. No app is deployed, so there is no app to roll back.

## Evidence, 2026-12-26, on local PostgreSQL 16

| Rehearsal | Result |
|---|---|
| Apply to a database at migration 11, with `--after` | Applied; 47 tables, all with row-level security |
| Break the last migration on purpose | Whole run rolled back; schema fingerprint identical |
| Run on an empty database, without `--after`, or a second time | Refused each time; nothing applied |
| Ten seeded drafts through the upgrade | Every row in all 27 existing tables unchanged; old decision chains still valid |
| Backup, restore, then apply a held-back migration | 9 of 9 checks |

**Not proven:** the same on the real hosted project, and a restore of its real backup.
