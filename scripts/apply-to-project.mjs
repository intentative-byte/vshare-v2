// Applies the VSHARES schema and seed data to a Supabase (or any PostgreSQL)
// development project.
//
// It applies ONLY the real migrations and the seed files, in order. It never
// applies the test harness or the post-migrate grants — those stand in for
// what a real platform already provides and must not touch a real project
// (CLAUDE.md).
//
// Usage (against the project's DIRECT Postgres connection string, the one the
// Supabase dashboard shows under Settings → Database → Connection string):
//   DATABASE_URL=postgres://postgres:...@db.<ref>.supabase.co:5432/postgres \
//     node scripts/apply-to-project.mjs --confirm
//
//   Add --seed to also load the taxonomy and the ten draft cards.
//   Add --subjects to load the taxonomy alone, for a staging project.
//   Add --print to write the SQL to standard output instead, as one transaction,
//   for a project whose database port cannot be reached. It needs no DATABASE_URL.
//   Add --dry-run to list what would be applied and exit.
//   Add --after=<version> for a project that already has the migrations up to
//   and including that one, for example --after=20261120120000.
//
// Everything is applied in one transaction: a failure leaves the project as it
// was. Migrations are not idempotent (they CREATE tables), and this tool keeps
// no record of what a project has, so --after is refused unless the database
// looks like it: the version's own objects are there and the next one's are not.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const databaseUrl = process.env.DATABASE_URL;
const confirm = process.argv.includes("--confirm");
const seed = process.argv.includes("--seed");
const subjects = process.argv.includes("--subjects");
const dryRun = process.argv.includes("--dry-run");

if (!databaseUrl && !process.argv.includes("--print")) {
  console.error("DATABASE_URL is not set. Use the project's direct connection string.");
  process.exit(2);
}

// Safety: never run against the local test scratch database.
if (databaseUrl && /vshares_db_tests|vshares_drill|vshares_perf|vshares_analytics/.test(databaseUrl)) {
  console.error("Refusing: DATABASE_URL points at a local test database, not a project.");
  process.exit(2);
}

const after = process.argv.find((arg) => arg.startsWith("--after="))?.slice(8);
const every = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql"));
if (after !== undefined && !every.some((f) => f.startsWith(`${after}_`))) {
  console.error("--after must be the 14-digit version of a migration in supabase/migrations.");
  process.exit(2);
}

const migrations = every
  .filter((f) => after === undefined || f.slice(0, 14) > after)
  .sort()
  .map((f) => join("supabase/migrations", f));

const seeds = readdirSync("supabase/seed")
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => join("supabase/seed", f));

const plan = [...migrations, ...(seed ? seeds : subjects ? seeds.filter((f) => f.includes("010_taxonomy")) : [])];

if (process.argv.includes("--print")) {
  // Without a connection there is nothing to compare --after with, so only a new project.
  if (after !== undefined) {
    console.error("--print is for a new, empty project only. It cannot check where an existing one is.");
    process.exit(2);
  }
  const empty = "do $$ begin if to_regclass('public.content_items') is not null then raise exception 'Refusing: this project is not empty.'; end if; end $$;";
  process.stdout.write(["begin;", empty, ...plan.map((file) => readFileSync(file, "utf8")), "commit;", ""].join("\n"));
  process.exit(0);
}

console.log("Will apply, in order:\n");
for (const file of plan) console.log(`  ${file}`);
console.log(
  `\nThe test harness and post-migrate grants are deliberately NOT applied.\n` +
    `Target: ${databaseUrl.replace(/:[^:@/]+@/, ":****@")}\n`,
);

if (dryRun) {
  console.log("Dry run — nothing applied.");
  process.exit(0);
}

if (!confirm) {
  console.error("Add --confirm to apply. (Add --seed to include the catalogue.)");
  process.exit(2);
}

const psql = (...args) =>
  execFileSync("psql", ["-X", "-v", "ON_ERROR_STOP=1", "-q", databaseUrl, ...args], { encoding: "utf8" });

try {
  // Which of the first and next migrations' tables exist says where we are.
  const table = (file) => /create table (?:if not exists )?(public\.\w+)/i.exec(readFileSync(file, "utf8"))?.[1];
  const exists = (name) => psql("-tA", "-c", `select to_regclass('${name}') is not null`).trim() === "t";
  const applied = every.sort().filter((f) => after !== undefined && f.slice(0, 14) <= after).map((f) => join("supabase/migrations", f));
  const missing = applied.map(table).filter((name) => name && !exists(name));
  const present = migrations.map(table).filter((name) => name && exists(name));
  if (missing.length > 0 || present.length > 0) {
    console.error("Refusing: this database is not where --after says it is. Nothing was applied.");
    if (missing.length > 0) console.error(`  missing: ${missing.join(", ")}`);
    if (present.length > 0) console.error(`  already there: ${present.join(", ")}`);
    process.exit(1);
  }
  psql("--single-transaction", ...plan.flatMap((file) => ["-f", file]));
} catch (error) {
  console.error("FAILED. The transaction was rolled back; nothing was applied.");
  console.error(error.stderr?.toString() ?? error.message);
  process.exit(1);
}

console.log("\nDone. Next: bootstrap a staff account (scripts/bootstrap-staff.mjs),");
console.log("and, from an environment with network access, run scripts/check-links.mjs");
console.log("before any card can be published.");
