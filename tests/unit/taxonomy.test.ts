import { describe, expect, it } from "vitest";
import {
  allTopics,
  categories,
  featuredTopicSlugs,
  findCategory,
  findTopic,
} from "@/modules/content/taxonomy";

const added = [
  "Mathematics",
  "English and Languages",
  "Science",
  "Engineering",
  "Sport",
  "Cooking",
  "History",
  "Culture and Society",
  "Arts",
  "Trades and Making",
  "Life Skills",
];

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

describe("launch taxonomy (the seed source for the database)", () => {
  it("keeps the eight launch categories first and adds the eleven approved after them", () => {
    expect(categories.map((category) => category.name)).toEqual([
      "Technology and AI",
      "Career Development",
      "Entrepreneurship",
      "Personal Finance",
      "Productivity",
      "Communication",
      "Health and Wellbeing",
      "Learning How to Learn",
      ...added,
    ]);
  });

  it("uses unique, URL-safe slugs throughout", () => {
    const categorySlugs = categories.map((category) => category.slug);
    const topicSlugs = allTopics().map((topic) => topic.slug);

    expect(new Set(categorySlugs).size).toBe(categorySlugs.length);
    expect(new Set(topicSlugs).size).toBe(topicSlugs.length);

    for (const slug of [...categorySlugs, ...topicSlugs]) {
      expect(slug, slug).toMatch(slugPattern);
    }
  });

  it("describes every category and gives it topics", () => {
    for (const category of categories) {
      expect(category.description.length, category.slug).toBeGreaterThan(20);
      expect(category.topics.length, category.slug).toBeGreaterThanOrEqual(3);
    }
  });

  it("marks the subjects where a mistake can hurt somebody as high impact, so they need a named reviewer", () => {
    const highImpact = categories.filter((category) => category.isHighImpact).map((c) => c.slug);

    expect(highImpact).toEqual(["personal-finance", "health-and-wellbeing", "sport", "cooking", "trades-and-making"]);
  });

  it("resolves categories and topics by slug", () => {
    expect(findCategory("productivity")?.name).toBe("Productivity");
    expect(findCategory("does-not-exist")).toBeUndefined();
    expect(findTopic("budgeting")?.categoryName).toBe("Personal Finance");
    expect(findTopic("does-not-exist")).toBeUndefined();
  });

  it("features eight real topics on the home page", () => {
    expect(featuredTopicSlugs).toHaveLength(8);

    for (const slug of featuredTopicSlugs) {
      expect(findTopic(slug), slug).toBeDefined();
    }
  });
});
