import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { HighImpactNotice } from "@/components/catalogue/high-impact-notice";
import { CardListItem } from "@/components/catalogue/card-list-item";
import { isDatabaseConfigured } from "@/platform/env";
import { findCategoryWithTopics, listPublishedCardsInTopics } from "@/modules/content/server";

type Params = { category: string };

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const { category } = await params;
  return { title: category.replace(/-/g, " ") };
}

export default async function CategoryPage({ params }: { params: Promise<Params> }) {
  const { category: slug } = await params;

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
  const cards = await listPublishedCardsInTopics(topics.map((topic) => topic.id));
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

      {filled.length === 0 ? (
        <div className="mt-8">
          <EmptyState
            title="Nothing published here yet"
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
