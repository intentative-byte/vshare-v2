import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { HighImpactNotice } from "@/components/catalogue/high-impact-notice";
import { CardListItem } from "@/components/catalogue/card-list-item";
import { cn } from "@/components/ui/cn";
import { isValueLevel, suits, valueLevels } from "@/modules/content";
import { isDatabaseConfigured } from "@/platform/env";
import { findCategoryWithTopics, listPublishedCardsInTopics } from "@/modules/content/server";

type Params = { category: string };

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { category } = await params;
  return { title: category.replace(/-/g, " ") };
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<Params>;
  searchParams: Promise<{ for?: string | string[] }>;
}) {
  const [{ category: slug }, query] = await Promise.all([params, searchParams]);
  const chosen = isValueLevel(query.for) ? query.for : null;

  if (!isDatabaseConfigured()) {
    return (
      <>
        <PageHeader eyebrow="Explore" title="Category" />
        <ErrorState
          title="The catalogue is unavailable"
          body="This instance has no catalogue service configured."
        />
      </>
    );
  }

  const found = await findCategoryWithTopics(slug);

  if (!found) {
    notFound();
  }

  const { category, topics } = found;
  const all = await listPublishedCardsInTopics(topics.map((topic) => topic.id));
  const cards = chosen ? all.filter((card) => suits(card.valueLevel, chosen)) : all;
  const filled = topics
    .map((topic) => ({ topic, cards: cards.filter((card) => card.topic.slug === topic.slug) }))
    .filter((group) => group.cards.length > 0);

  return (
    <>
      <PageHeader eyebrow="Explore" title={category.name} description={category.description} />

      {category.isHighImpact ? <HighImpactNotice className="mb-4" /> : null}

      <h2 className="text-lg text-white">Topics</h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {topics.map((topic) => (
          <li
            key={topic.id}
            className="rounded-full border border-border-strong px-4 py-2 text-sm font-semibold text-text"
          >
            {topic.name}
          </li>
        ))}
      </ul>

      <nav aria-label="Who it is for" className="mt-8">
        <h2 className="text-lg text-white">Who is it for?</h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {[{ id: null, name: "Everything", ages: null }, ...valueLevels].map((level) => (
            <li key={level.name}>
              <Link
                href={level.id ? `/explore/${category.slug}?for=${level.id}` : `/explore/${category.slug}`}
                aria-current={level.id === chosen ? "true" : undefined}
                className={cn(
                  "flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold",
                  level.id === chosen ? "border-gold bg-raised text-white" : "border-border-strong text-silver hover:text-white",
                )}
              >
                {level.name}
                {level.ages ? ` ${level.ages}` : ""}
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-silver-dim">
          {chosen && chosen !== "master"
            ? "Showing only cards a person has reviewed for this age or younger. We do not store what you pick."
            : "Choose a level to see cards reviewed for that age. We do not store what you pick."}
        </p>
      </nav>

      {filled.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            title={chosen ? "Nothing here for this level yet" : "Nothing published here yet"}
            body="Resources appear here once they have been written up, checked and reviewed."
            action={{ href: "/explore", label: "Other categories" }}
          />
        </div>
      ) : (
        filled.map((group) => (
          <section key={group.topic.id} aria-labelledby={`topic-${group.topic.slug}`}>
            <h2 id={`topic-${group.topic.slug}`} className="mt-8 text-lg text-white">
              {group.topic.name}
            </h2>
            <ul className="mt-3 grid gap-3">
              {group.cards.map((card) => (
                <li key={card.id}>
                  <CardListItem card={card} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      <div className="mt-6">
        <ButtonLink href="/explore" variant="secondary">
          All categories
        </ButtonLink>
      </div>

      <p className="mt-6 text-sm text-silver-dim">
        <Link href="/" className="underline">
          Back to home
        </Link>
      </p>
    </>
  );
}
