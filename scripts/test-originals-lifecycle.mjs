// Two things a single-transaction test cannot show, on real PostgreSQL:
//
//   1. Upgrade: a database at the previous release, holding drafts, a published
//      card and recorded decisions, takes the new migrations with every
//      existing row unchanged and every old decision chain still valid.
//   2. Concurrency: many workers, uploads and publisher runs at once produce
//      one submission, one card and one release.
//
// Usage: DATABASE_URL=postgres://user@host:port/postgres node scripts/test-originals-lifecycle.mjs
import { execFile, execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const adminUrl = process.env.DATABASE_URL;
if (!adminUrl) {
  console.error("DATABASE_URL is not set.");
  process.exit(2);
}
const name = "vshares_originals_lifecycle";
const target = new URL(adminUrl);
target.pathname = `/${name}`;
const args = ["-X", "-q", "-tA", "-v", "ON_ERROR_STOP=1"];
const admin = (sql) => execFileSync("psql", [...args, adminUrl, "-c", sql], { encoding: "utf8" });
const run = (input) => execFileSync("psql", [...args, target.toString()], { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
const later = async (sql) => (await promisify(execFile)("psql", [...args, target.toString(), "-c", sql])).stdout.trim();
let failed = 0;
const check = (ok, what) => {
  console.log(`  ${ok ? "ok" : "FAILED"}: ${what}`);
  if (!ok) failed += 1;
};

const newMigrations = 6;
const migrations = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
const apply = (files) => files.forEach((f) => run(readFileSync(f, "utf8")));

try {
  admin(`drop database if exists ${name} with (force)`);
  admin(`create database ${name}`);
  apply(["supabase/tests/harness.sql"]);
  // The old ledger only ever worked where pgcrypto was in "public", so that is
  // the only kind of database that can hold an old chain.
  run("alter extension pgcrypto set schema public;");
  apply(migrations.slice(0, -newMigrations).map((f) => join("supabase/migrations", f)));
  apply(["supabase/tests/post-migrate.sql", ...readdirSync("supabase/seed").sort().map((f) => join("supabase/seed", f))]);

  // The seed files are today's. Subjects the upgrade adds were not there before it.
  run(`create temporary table later as select id from public.categories where slug in (
         'mathematics', 'english-and-languages', 'science', 'engineering', 'sport', 'cooking', 'history',
         'culture-and-society', 'arts', 'trades-and-making', 'life-skills');
       delete from public.topics where category_id in (select id from later);
       delete from public.categories where id in (select id from later);`);

  run(`
    do $$ declare a uuid; b uuid; c record; n int := 0; begin
      a := test.create_user('up-a@example.com'); b := test.create_user('up-b@example.com');
      insert into public.user_roles (user_id, role) values (a, 'admin'), (a, 'moderator'), (b, 'moderator');
      for c in select id, current_version_id v from public.content_items order by slug loop
        n := n + 1;
        perform test.become(b);
        perform public.record_editorial_decision(c.id, c.v, 'approve', 'Prüfung älterer Entscheidung, revue précédente.');
        if n = 1 then
          perform test.become_service();
          perform public.record_link_check(c.id, true);
          perform test.become(b);
          perform public.moderate_content(c.id, 'approve');
        end if;
      end loop;
    end $$;`);

  const tables = run(`select string_agg(tablename, ' ' order by tablename) from pg_tables where schemaname = 'public'`).split(" ");
  const fingerprint = () =>
    run(tables.map((t) => `select '${t} ' || count(*) || ' ' || coalesce(md5(string_agg(x::text, '|' order by x::text)), '-') from public.${t} x${old(t)};`).join("\n"));
  // The new subjects are the one intended addition, so the old rows are compared by id.
  run(["categories", "topics"].map((t) => `create table app.old_${t} as select id from public.${t};`).join("\n"));
  const old = (t) => (["categories", "topics"].includes(t) ? ` where x.id in (select id from app.old_${t})` : "");
  const before = fingerprint();
  check(/content_items 10 /.test(before), "the previous release holds the ten seeded cards");
  apply(migrations.slice(-newMigrations).map((f) => join("supabase/migrations", f)));
  apply(["supabase/tests/post-migrate.sql"]);
  check(fingerprint() === before, `every row in all ${tables.length} existing tables is unchanged by the upgrade`);
  check(run("select count(*) from public.categories where id not in (select id from app.old_categories)") === "11", "the eleven new subjects are added and nothing else is");
  check(run("select (select count(*) from public.quizzes) + (select count(*) from public.quiz_attempts) + (select count(*) from public.content_value_levels) + (select count(*) from public.model_calls)") === "0", "no quiz, attempt, age label or model call is invented for existing data");
  run("alter extension pgcrypto set schema extensions;");
  check(run("select bool_and(app.editorial_ledger_intact(id)) from public.content_items") === "t", "decision chains written before the upgrade still validate");
  check(run("select count(*) from public.release_controls where not intake_enabled and not publisher_enabled") === "1", "everything new is switched off");

  // ------------------------------------------------------ concurrency ----
  const token = run(`
    update public.release_controls set intake_enabled = true, publisher_enabled = true;
    insert into public.producers (slug, display_name) values ('claude', 'Claude');
    select app.new_credential((select id from public.producers), 'test token', '1 day', null);`);
  const manifest = JSON.parse(readFileSync("docs/intake/from-the-tiniest-sprout.json", "utf8"));
  const item = JSON.stringify([{ manifest, manifestSha256: "a".repeat(64) }]).replaceAll("'", "''");
  const open = (key) => later(`select public.intake_open_batch('${token}', '${key}', '${"b".repeat(64)}', '${item}') #>> '{items,0,submissionId}'`);
  const ids = await Promise.all(Array.from({ length: 12 }, (_, i) => open(`parallel-${i % 6}`)));
  check(new Set(ids).size === 1 && run("select count(*) from public.intake_submissions") === "1", "twelve simultaneous uploads of one item are one submission");

  run(`select public.intake_file_stored('${token}', '${ids[0]}', 'media'); select public.intake_complete('${token}', '${ids[0]}');`);
  const claims = await Promise.all(Array.from({ length: 10 }, () => later("select public.intake_claim(60)")));
  const won = claims.filter(Boolean);
  check(won.length === 1, "ten simultaneous workers claim one job once");
  const job = JSON.parse(won[0]);
  const finish = () => later(`select public.intake_finish('${job.submissionId}', '${job.leaseId}', 'accept', '{}', false, '{"width":2160,"height":2700}')`);
  const finished = await Promise.all(Array.from({ length: 8 }, finish));
  check(finished.filter((s) => s === "in_review").length === 1 && finished.filter((s) => s === "lease_lost").length === 7, "a job finished eight times over is accepted once");
  check(run("select count(*) from public.content_items c join public.content_versions v on v.content_id = c.id where c.origin = 'creator'") === "1", "there is one card with one revision");

  run(`
    do $$ declare c public.content_items; begin
      select * into c from public.content_items where origin = 'creator';
      perform public.record_link_check(c.id, true);
      perform test.become((select id from auth.users where email = 'up-b@example.com'));
      perform public.record_editorial_decision(c.id, c.current_version_id, 'approve', 'Looked at the art and the source.');
      perform test.become((select id from auth.users where email = 'up-a@example.com'));
      perform public.approve_release(c.id, c.current_version_id, '${manifest.files.media.sha256}');
    end $$;`);
  await Promise.all(Array.from({ length: 10 }, () => later("select public.run_publisher()")));
  check(run("select count(*) from public.moderation_actions a join public.content_items c on c.id = a.content_id where c.origin = 'creator' and a.action = 'approve'") === "1", "ten simultaneous publisher runs release it once");
} catch (error) {
  console.error(error.stderr || error.message);
  failed += 1;
} finally {
  admin(`drop database if exists ${name} with (force)`);
}
console.log(failed ? `\n${failed} failed` : "\nUpgrade and concurrency checks passed");
process.exit(failed ? 1 : 0);
