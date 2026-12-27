// Imports a package of draft cards, explanations and quizzes for review.
//
//   node scripts/import-card-drafts.mjs content/drafts/<file>.json --verify-sources
//   DATABASE_URL=... node scripts/import-card-drafts.mjs content/drafts/<file>.json --confirm
//
// LOCAL ONLY: it refuses any database that is not on this machine. Everything
// arrives as a draft and existing cards are not touched. The author on record is
// an account nobody can sign in to, with no role left afterwards, so every real
// reviewer is independent. --verify-sources reads each cited page once and checks
// that every quoted passage is on it, word for word.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const file = process.argv[2];
if (!file || !["--confirm", "--verify-sources"].some((flag) => process.argv.includes(flag))) {
  console.error("Give a package file, and --verify-sources or --confirm.");
  process.exit(2);
}
const data = JSON.parse(readFileSync(file, "utf8"));
const { subject, steps } = data;

if (process.argv.includes("--verify-sources")) {
  const plain = (s) => s.replace(/<[^>]*>/g, " ").replace(/&#8217;|&rsquo;|\u2019/g, "'").replace(/\s+/g, " ");
  const pages = new Map(await Promise.all(data.sources.map(async ({ url, checkUrl }) => {
    const response = await fetch(checkUrl ?? url);
    return [url, response.ok ? plain(await response.text()) : ""];
  })));
  const quotes = steps.flatMap((s) => [...s.claims.flatMap((c) => c.sources), ...(s.quiz?.questions ?? []).map((q) => q.source)]);
  const missing = quotes.filter((q) => !pages.get(q.url)?.includes(plain(q.passage)));
  for (const q of missing) console.error(`NOT FOUND  ${q.url}\n  ${q.passage}`);
  console.log(`${quotes.length - missing.length} of ${quotes.length} quotations found word for word on ${pages.size} pages.`);
  process.exit(missing.length ? 1 : 0);
}

const databaseUrl = process.env.DATABASE_URL ?? "";
const host = URL.canParse(databaseUrl) ? new URL(databaseUrl).hostname : "";
if (!["127.0.0.1", "localhost"].includes(host) || /[?&]host(addr)?=/.test(databaseUrl)) {
  console.error("Refusing: this imports into a database on this machine only.");
  process.exit(2);
}

const AUTHOR = "f1c70000-0000-4000-8000-000000000002";
const text = (value) => (value === null ? "null" : `'${String(value).replaceAll("'", "''")}'`);
const sql = `begin;
create temp table imported (slug text, category_id uuid, topic_id uuid, content_id uuid) on commit drop;
insert into auth.users (id, instance_id, aud, role, email, is_anonymous, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('${AUTHOR}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'draft-importer@vshares.invalid', false, now(), now(), '', '', '', '')
  on conflict (id) do nothing;
insert into public.user_roles (user_id, role) values ('${AUTHOR}', 'moderator');
select set_config('request.jwt.claims', '{"sub":"${AUTHOR}","role":"authenticated"}', true);
${steps.map(({ card: c, quiz, explanations }) => `do $import$
declare
  v_category uuid; v_topic uuid; v_content uuid; v_version uuid;
begin
  select k.id, t.id into v_category, v_topic from public.topics t join public.categories k on k.id = t.category_id
  where t.slug = ${text(c.topic)} and k.slug = ${text(subject)};
  if v_topic is null then raise exception 'Refusing: there is no topic ${c.topic} in ${subject}.'; end if;
  v_content := public.create_card(${text(c.slug)}, v_topic, ${text(c.sourceUrl)}, ${text(c.sourceName)}, ${text(c.title)}, ${text(c.summary)},
    array[${c.takeaways.map(text).join(", ")}], ${text(c.nextStep)}, 'article', ${text(c.level)}, ${c.minutes}, 50, true, ${text(c.sourceAuthor)});
  select current_version_id into v_version from public.content_items where id = v_content;
  ${explanations.map((e) => `perform public.add_level_explanation(v_version, ${text(e.level)}, ${text(e.body)}, true);`).join("\n  ")}
  ${quiz ? `perform public.save_quiz_draft(v_content, ${text(JSON.stringify(quiz))}::jsonb);` : ""}
  insert into imported values (${text(c.slug)}, v_category, v_topic, v_content);
end $import$;`).join("\n")}
delete from public.user_roles where user_id = '${AUTHOR}';
select slug, 'category ' || category_id, 'topic ' || topic_id, 'card ' || content_id from imported;
commit;
`;
try {
  const out = execFileSync("psql", ["-X", "-q", "-tA", "-F", "  ", "-v", "ON_ERROR_STOP=1", databaseUrl], { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
  console.log(out.split("\n").filter((line) => line.includes("category ")).join("\n"));
  console.log(`${steps.length} cards imported as drafts, with ${steps.filter((s) => s.quiz).length} quizzes. Nothing is approved or published.`);
} catch (error) {
  console.error(`Nothing was imported. ${String(error.stderr).split("\n").find((line) => line.includes("ERROR")) ?? ""}`);
  process.exit(1);
}
