// Checks that every catalogue source link is reachable, and records the
// result in the database.
//
// A card cannot be published until this has recorded a successful check:
// the database refuses to approve one whose link_checked_at is null, and
// only a privileged client may set it. That is deliberate — it means the
// publication rule cannot be satisfied by anyone asserting that a link
// works.
//
// Usage:
//   DATABASE_URL=postgres://user@host:port/db node scripts/check-links.mjs
//   DATABASE_URL=... node scripts/check-links.mjs --dry-run
//   DATABASE_URL=... node scripts/check-links.mjs --slug=<one card>
//
// One of our own cards cites several sources. Every one of them has to answer
// before that card counts as checked.
//
// Exit codes: 0 every link reachable, 1 one or more unreachable, 2 could
// not run at all.
import { execFileSync } from "node:child_process";

const databaseUrl = process.env.DATABASE_URL;
const dryRun = process.argv.includes("--dry-run");
const slug = process.argv.find((arg) => arg.startsWith("--slug="))?.slice(7);

if (slug !== undefined && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
  console.error("--slug must be a card's slug.");
  process.exit(2);
}

if (!databaseUrl) {
  console.error("DATABASE_URL is not set.");
  process.exit(2);
}

function psql(sql) {
  return execFileSync("psql", ["-X", "-v", "ON_ERROR_STOP=1", "-tAq", databaseUrl, "-c", sql], {
    encoding: "utf8",
  }).trim();
}

let rows;

try {
  // A project that has not had the originals migration yet has only the one link.
  const originals = psql("select to_regclass('public.first_party_media') is not null") === "t";
  rows = psql(
    `select c.id || E'\\t' || coalesce(
       ${originals ? `(select string_agg(s ->> 'url', E'\\t') from public.first_party_media m,
          jsonb_array_elements(m.disclosure -> 'sources') s
        where m.content_version_id = c.current_version_id)` : "null"},
       c.source_url)
     from public.content_items c
     where c.status in ('draft', 'pending', 'published') ${slug ? `and c.slug = '${slug}'` : ""}
     order by c.created_at`,
  );
} catch (error) {
  console.error("Could not read the catalogue.");
  console.error(error.stderr ?? error.message);
  process.exit(2);
}

const cards = rows
  .split("\n")
  .filter(Boolean)
  .map((line) => {
    const [id, ...urls] = line.split("\t");
    return { id, urls };
  });

if (cards.length === 0) {
  console.log("No cards to check.");
  process.exit(0);
}

console.log(`Checking the source links of ${cards.length} card${cards.length === 1 ? "" : "s"}\n`);

let unreachable = 0;

async function answers(url) {
  let ok = false;
  let detail = "";

  try {
    // A HEAD request first; some sites refuse it, so fall back to a GET
    // that is abandoned as soon as the status line arrives.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    const request = (method) =>
      fetch(url, {
        method,
        redirect: "follow",
        signal: controller.signal,
        headers: { "user-agent": "VSHARES link checker" },
      });

    let response = await request("HEAD");

    if (response.status === 405 || response.status === 403) {
      response = await request("GET");
      await response.body?.cancel();
    }

    clearTimeout(timeout);
    ok = response.ok;
    detail = String(response.status);
  } catch (error) {
    detail = error instanceof Error ? error.message.slice(0, 60) : "failed";
  }

  console.log(`  ${ok ? "OK  " : "FAIL"}  ${detail.padEnd(8)}  ${url}`);
  return ok;
}

for (const card of cards) {
  const results = [];

  for (const url of card.urls) {
    results.push(await answers(url));
  }

  const ok = results.every(Boolean);

  if (!ok) {
    unreachable += 1;
  }

  if (!dryRun) {
    psql(`select public.record_link_check('${card.id}'::uuid, ${ok ? "true" : "false"})`);
  }
}

console.log(
  `\n${cards.length - unreachable}/${cards.length} reachable` +
    (dryRun ? " (dry run: nothing recorded)" : ""),
);

process.exit(unreachable > 0 ? 1 : 0);
