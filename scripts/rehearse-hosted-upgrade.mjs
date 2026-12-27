// Rehearses the hosted upgrade and its undo, on Supabase's own images.
//
//   1. A project at migration 11 with the ten draft cards, a member and a
//      recorded audit entry: what the hosted project looks like today.
//   2. Back it up with Supabase's own tool, the way its documentation says.
//   3. Apply the newer migrations with scripts/apply-to-project.mjs and check
//      that nothing which was there has changed.
//   4. Restore the backup into a brand-new project, with supabase/recovery, and check that it is the
//      original again, and that the upgrade still applies to it.
//
//   SUPABASE_CLI=<path to the supabase command> node scripts/rehearse-hosted-upgrade.mjs
//
// Add --show-hole to prove why supabase/recovery/before-restore.sql is needed.
// It replaces the local stack (scripts/local-stack.mjs) and touches nothing else.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = process.env.SUPABASE_CLI;
if (!cli) {
  console.error("Set SUPABASE_CLI to the supabase command.");
  process.exit(2);
}
const AFTER = "20261120120000";
const dir = mkdtempSync(join(tmpdir(), "vshares-upgrade-"));
const run = (command, args, env = {}) =>
  execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, env: { ...process.env, ...env } });
const stack = (...args) => run("node", ["scripts/local-stack.mjs", ...args]);
const address = () => {
  const { password } = JSON.parse(readFileSync(".local-stack/state.json", "utf8"));
  return `postgresql://postgres:${password}@127.0.0.1:55432/postgres`;
};
const sql = (...args) => run("psql", ["-X", "-q", "-tA", "-v", "ON_ERROR_STOP=1", address(), ...args]).trim();
let failures = 0;
const check = (name, pass, detail = "") => {
  if (!pass) failures += 1;
  console.log(`  ${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`);
};
const upgrade = () => run("node", ["scripts/apply-to-project.mjs", `--after=${AFTER}`, "--confirm"], { DATABASE_URL: address() });

try {
  console.log("1. A project as it is today");
  stack("up", "--upgrade-from=11");
  // The seed file is today's; these subjects arrive with the upgrade.
  sql("-c", `create temporary table later as select id from public.categories where slug in ('mathematics', 'english-and-languages',
      'science', 'engineering', 'sport', 'cooking', 'history', 'culture-and-society', 'arts', 'trades-and-making', 'life-skills');
    delete from public.topics where category_id in (select id from later); delete from public.categories where id in (select id from later);`);
  sql("-f", "supabase/seed/020_cards_batch_1.sql");
  sql("-c", `insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at) values ('0aaaaa00-0000-4000-8000-000000000001',
      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'member@example.com', false, now(), now());
    insert into public.audit_log (action, target_type, target_id) values ('rehearsal.marker', 'job', 'before-backup');`);
  const drafts = () => sql("-c", "select slug, status, current_version_id, md5(row_to_json(c)::text) from public.content_items c order by slug");
  const tables = sql("-c", "select string_agg(tablename, ' ' order by tablename) from pg_tables where schemaname = 'public'").split(" ");
  const rows = () => sql("-c", tables.map((t) => `select '${t} ' || count(*) || ' ' || coalesce(md5(string_agg(x::text, '|' order by x::text)), '-') from public.${t} x${
    ["categories", "topics"].includes(t) ? " where created_at < (select created_at from public.audit_log where action = 'rehearsal.marker')" : ""}`).join(" union all ") + " order by 1");
  const shape = () => sql("-c", `select regexp_replace(d, E'\\\\s+', ' ', 'g') from (
      select 'column ' || table_schema || table_name || column_name || data_type || is_nullable d from information_schema.columns where table_schema in ('public', 'app')
      union all select 'policy ' || tablename || policyname || coalesce(qual, '') || coalesce(with_check, '') from pg_policies where schemaname = 'public'
      union all select 'function ' || p.oid::regprocedure || md5(p.prosrc) || p.prosecdef || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '')
        from pg_proc p where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace)
      union all select 'table ' || oid::regclass || relrowsecurity || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(relacl) a), '')
        from pg_class where relkind = 'r' and relnamespace in ('public'::regnamespace, 'app'::regnamespace)
      union all select 'trigger ' || pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
        and tgrelid in (select oid from pg_class where relnamespace in ('public'::regnamespace, 'app'::regnamespace, 'auth'::regnamespace))) s order by 1`);
  const original = { drafts: drafts(), rows: rows(), shape: shape() };
  check("ten drafts and nothing published", original.drafts.split("\n").length === 10 && !original.drafts.includes("published"));

  console.log("2. Back it up");
  const files = { roles: ["--role-only"], schema: [], data: ["--use-copy", "--data-only", "-x", "storage.buckets_vectors", "-x", "storage.vector_indexes"] };
  for (const [name, flags] of Object.entries(files)) {
    run(cli, ["db", "dump", `--remote=${address()}`, "-f", join(dir, `${name}.sql`), "--network-id", "host", ...flags]);
  }
  check("three files were written", Object.keys(files).every((n) => statSync(join(dir, `${n}.sql`)).size > 100));
  check("they hold the ten drafts", (readFileSync(join(dir, "data.sql"), "utf8").match(/\tdraft\t/g) ?? []).length === 10);

  console.log("3. Upgrade");
  upgrade();
  check("the ten drafts are untouched", drafts() === original.drafts);
  check("every row that was there is untouched", rows() === original.rows);
  check("nineteen subjects", sql("-c", "select count(*) from public.categories") === "19");
  check("every table has row-level security", sql("-c", "select count(*) from pg_tables where schemaname = 'public' and not rowsecurity") === "0",
    `${sql("-c", "select count(*) from pg_tables where schemaname = 'public'")} tables`);
  check("uploads, publishing and AI spending are all off", sql("-c", "select intake_enabled, publisher_enabled from public.release_controls") === "f|f"
    && sql("-c", "select count(*) from public.model_calls") === "0");

  console.log("4. Undo: restore the backup into a new project");
  stack("up", "--upgrade-from=0");
  const restore = (...first) => run("psql", ["-X", "-q", "--single-transaction", "-v", "ON_ERROR_STOP=1", ...first, "-f", join(dir, "roles.sql"),
    "-f", join(dir, "schema.sql"), "-c", "set session_replication_role = replica", "-f", join(dir, "data.sql"), address()]);
  const strangerCanRun = () => sql("-c", "select has_function_privilege('anon', 'public.record_link_check(uuid, boolean)', 'execute')") === "t";
  if (process.argv.includes("--show-hole")) {
    restore();
    check("without before-restore.sql, a stranger could run a server-only function", strangerCanRun());
    stack("up", "--upgrade-from=0");
  }
  restore("-f", "supabase/recovery/before-restore.sql");
  check("a stranger cannot run server-only functions", !strangerCanRun());
  check("the backup alone is not enough: our triggers on the sign-in table are missing", 
    sql("-c", "select count(*) from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal") === "0");
  sql("-f", "supabase/recovery/after-restore.sql");
  check("the ten drafts are back, identical", drafts() === original.drafts);
  check("every row is back, identical", rows() === original.rows);
  const now = shape().split("\n");
  const then = original.shape.split("\n");
  const differences = [...then.filter((l) => !now.includes(l)).map((l) => `was ${l}`), ...now.filter((l) => !then.includes(l)).map((l) => `now ${l}`)];
  check("tables, rules, functions, permissions and triggers are identical", differences.length === 0, `${differences.length} differ`);
  for (const line of differences.slice(0, 20)) console.log(`        ${line.slice(0, 260)}`);
  check("the member's account is back", sql("-c", "select count(*) from auth.users") === "1");
  sql("-c", `insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at) values ('0aaaaa00-0000-4000-8000-000000000002',
      '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'new@example.com', false, now(), now())`);
  check("somebody new can still join", sql("-c", "select count(*) from public.profiles") === "2");
  upgrade();
  check("the upgrade applies to the restored copy", sql("-c", "select count(*) from public.categories") === "19");
} catch (error) {
  failures += 1;
  // The command line holds the database address, so only its output is shown.
  console.error(String(error.stderr || error.stdout || "failed").split("\n").slice(0, 12).join("\n"));
} finally {
  stack("down");
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
