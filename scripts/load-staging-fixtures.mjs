// Loads the staging fixtures: one engineering path, two cards with a quiz each.
//
//   DATABASE_URL=... node scripts/load-staging-fixtures.mjs --confirm
//   node scripts/load-staging-fixtures.mjs --print      the SQL, to run another way
//
// It also creates the private 50 MB file store, as setup-media-bucket.mjs would.
// It refuses a database that holds any card at all, so it cannot reach a real
// catalogue. Everything arrives as a draft: a person still has to review and
// publish it. The author on record is an account that nobody can sign in to and
// that has no role left once this is done, so any real reviewer is independent.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const { steps } = JSON.parse(readFileSync(new URL("../fixtures/staging/engineering-path.json", import.meta.url), "utf8"));
const AUTHOR = "f1c70000-0000-4000-8000-000000000001";
const text = (value) => `'${String(value).replaceAll("'", "''")}'`;

const sql = `begin;
do $check$ begin
  if exists (select 1 from public.content_items) then
    raise exception 'Refusing: this database already has cards. Fixtures belong in an empty staging project.';
  end if;
end $check$;
-- The sign-in service cannot list its users if these token columns are null.
insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('${AUTHOR}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fixture-loader@vshares.invalid', false, now(), now(), '', '', '', '');
insert into public.user_roles (user_id, role) values ('${AUTHOR}', 'moderator');
select set_config('request.jwt.claims', '{"sub":"${AUTHOR}","role":"authenticated"}', true);
${steps.map(({ card: c, quiz }) => `select public.save_quiz_draft(public.create_card(${text(c.slug)}, (select id from public.topics where slug = ${text(c.topic)}),
  ${text(c.sourceUrl)}, ${text(c.sourceName)}, ${text(c.title)}, ${text(c.summary)}, array[${c.takeaways.map(text).join(", ")}], ${text(c.nextStep)},
  'article', ${text(c.level)}, ${c.minutes}, 50, true, null), ${text(JSON.stringify(quiz))}::jsonb);`).join("\n")}
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('vshares-originals', 'vshares-originals', false, 52428800, array['video/mp4', 'image/png', 'image/jpeg', 'image/webp', 'text/vtt'])
  on conflict (id) do nothing;
delete from public.user_roles where user_id = '${AUTHOR}';
commit;
`;

if (process.argv.includes("--print")) {
  process.stdout.write(sql);
} else if (process.env.DATABASE_URL && process.argv.includes("--confirm")) {
  try {
    execFileSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", process.env.DATABASE_URL], { input: sql, stdio: ["pipe", "ignore", "pipe"] });
    console.log(`${steps.length} cards and ${steps.length} quizzes are waiting for review.`);
  } catch (error) {
    console.error(`Nothing was loaded. ${String(error.stderr).split("\n").find((line) => line.includes("ERROR")) ?? ""}`);
    process.exit(1);
  }
} else {
  console.error("Set DATABASE_URL and pass --confirm, or pass --print.");
  process.exit(2);
}
