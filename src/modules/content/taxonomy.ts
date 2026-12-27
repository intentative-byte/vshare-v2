/**
 * The approved taxonomy.
 *
 * The eight launch categories, then the eleven added for learners of every
 * age, each with its topics. Technology and financial literacy were already
 * here as "Technology and AI" and "Personal Finance". A slug is permanent:
 * categories are only ever added, so every existing card keeps its place. This is the same data the
 * `categories` and `topics` tables are seeded with
 * (supabase/seed/taxonomy.sql); the system is database-driven and
 * expandable from Milestone 3, when administrators edit it and the UI reads
 * it from the database instead of from this file.
 *
 * Categories marked high impact need a named human reviewer before anything
 * is published in them, and carry an "educational, not advice" notice
 * (docs/VSHARES_MASTER_SPEC.md section B3).
 */

export type Topic = {
  slug: string;
  name: string;
};

export type Category = {
  slug: string;
  name: string;
  /** One sentence, shown on Explore. */
  description: string;
  isHighImpact: boolean;
  topics: Topic[];
};

export const categories: Category[] = [
  {
    slug: "technology-and-ai",
    name: "Technology and AI",
    description: "How the tools shaping your work actually function, and how to use them well.",
    isHighImpact: false,
    topics: [
      { slug: "ai-foundations", name: "AI foundations" },
      { slug: "working-with-ai-tools", name: "Working with AI tools" },
      { slug: "software-and-building", name: "Software and building" },
      { slug: "data-and-privacy", name: "Data and privacy" },
      { slug: "security-basics", name: "Security basics" },
    ],
  },
  {
    slug: "career-development",
    name: "Career Development",
    description: "Finding, choosing and growing in work that suits you.",
    isHighImpact: false,
    topics: [
      { slug: "job-search", name: "Job search" },
      { slug: "interviews", name: "Interviews" },
      { slug: "negotiation", name: "Negotiation" },
      { slug: "management-and-leadership", name: "Management and leadership" },
      { slug: "career-changes", name: "Career changes" },
    ],
  },
  {
    slug: "entrepreneurship",
    name: "Entrepreneurship",
    description: "Starting something small and finding out whether it works.",
    isHighImpact: false,
    topics: [
      { slug: "finding-an-idea", name: "Finding an idea" },
      { slug: "talking-to-customers", name: "Talking to customers" },
      { slug: "pricing-and-revenue", name: "Pricing and revenue" },
      { slug: "marketing-basics", name: "Marketing basics" },
      { slug: "running-a-small-business", name: "Running a small business" },
    ],
  },
  {
    slug: "personal-finance",
    name: "Personal Finance",
    description: "Understanding money well enough to make your own decisions.",
    isHighImpact: true,
    topics: [
      { slug: "budgeting", name: "Budgeting" },
      { slug: "debt-and-credit", name: "Debt and credit" },
      { slug: "saving-and-investing-basics", name: "Saving and investing basics" },
      { slug: "tax-and-pensions-uk", name: "Tax and pensions (UK)" },
      { slug: "avoiding-scams", name: "Avoiding scams" },
    ],
  },
  {
    slug: "productivity",
    name: "Productivity",
    description: "Getting the things that matter done, without theatre.",
    isHighImpact: false,
    topics: [
      { slug: "attention-and-focus", name: "Attention and focus" },
      { slug: "planning-and-prioritising", name: "Planning and prioritising" },
      { slug: "habits", name: "Habits" },
      { slug: "note-taking", name: "Note taking" },
      { slug: "meetings-and-email", name: "Meetings and email" },
    ],
  },
  {
    slug: "communication",
    name: "Communication",
    description: "Being understood, in writing and in the room.",
    isHighImpact: false,
    topics: [
      { slug: "clear-writing", name: "Clear writing" },
      { slug: "speaking-and-presenting", name: "Speaking and presenting" },
      { slug: "difficult-conversations", name: "Difficult conversations" },
      { slug: "listening", name: "Listening" },
      { slug: "persuasion-and-influence", name: "Persuasion and influence" },
    ],
  },
  {
    slug: "health-and-wellbeing",
    name: "Health and Wellbeing",
    description: "Practical, evidence-led basics for sleep, movement and mind.",
    isHighImpact: true,
    topics: [
      { slug: "sleep", name: "Sleep" },
      { slug: "movement-and-strength", name: "Movement and strength" },
      { slug: "nutrition-basics", name: "Nutrition basics" },
      { slug: "stress-and-mood", name: "Stress and mood" },
      { slug: "screens-and-attention", name: "Screens and attention" },
    ],
  },
  {
    slug: "learning-how-to-learn",
    name: "Learning How to Learn",
    description: "Methods that make everything else on VSHARES stick.",
    isHighImpact: false,
    topics: [
      { slug: "memory-and-recall", name: "Memory and recall" },
      { slug: "spaced-repetition", name: "Spaced repetition" },
      { slug: "deliberate-practice", name: "Deliberate practice" },
      { slug: "reading-and-comprehension", name: "Reading and comprehension" },
      { slug: "study-planning", name: "Study planning" },
    ],
  },
  {
    slug: "mathematics",
    name: "Mathematics",
    description: "Numbers, shapes and reasoning, from counting to proof, with the why as well as the how.",
    isHighImpact: false,
    topics: [
      { slug: "number-sense", name: "Number sense" },
      { slug: "measurement-and-estimation", name: "Measurement and estimation" },
      { slug: "algebra-and-patterns", name: "Algebra and patterns" },
      { slug: "geometry-and-space", name: "Geometry and space" },
      { slug: "probability-and-statistics", name: "Probability and statistics" },
      { slug: "logic-and-proof", name: "Logic and proof" },
    ],
  },
  {
    slug: "english-and-languages",
    name: "English and Languages",
    description: "Reading, writing and speaking well, in English and in other languages.",
    isHighImpact: false,
    topics: [
      { slug: "reading-skills", name: "Reading skills" },
      { slug: "grammar-and-punctuation", name: "Grammar and punctuation" },
      { slug: "vocabulary", name: "Vocabulary" },
      { slug: "creative-writing", name: "Creative writing" },
      { slug: "learning-a-language", name: "Learning a language" },
    ],
  },
  {
    slug: "science",
    name: "Science",
    description: "How the natural world works, and how anyone could check.",
    isHighImpact: false,
    topics: [
      { slug: "physics", name: "Physics" },
      { slug: "chemistry", name: "Chemistry" },
      { slug: "biology", name: "Biology" },
      { slug: "earth-and-environment", name: "Earth and environment" },
      { slug: "astronomy-and-space", name: "Astronomy and space" },
      { slug: "how-science-works", name: "How science works" },
    ],
  },
  {
    slug: "engineering",
    name: "Engineering",
    description: "How things are designed, built, tested and made to last.",
    isHighImpact: false,
    topics: [
      { slug: "design-and-testing", name: "Design and testing" },
      { slug: "structures-and-materials", name: "Structures and materials" },
      { slug: "machines-and-mechanisms", name: "Machines and mechanisms" },
      { slug: "electronics-and-circuits", name: "Electronics and circuits" },
      { slug: "energy-systems", name: "Energy systems" },
    ],
  },
  {
    slug: "sport",
    name: "Sport",
    description: "The skills, rules, tactics and history of sport, for playing and for watching.",
    isHighImpact: true,
    topics: [
      { slug: "training-and-technique", name: "Training and technique" },
      { slug: "rules-and-tactics", name: "Rules and tactics" },
      { slug: "teamwork-in-sport", name: "Teamwork in sport" },
      { slug: "history-of-sport", name: "History of sport" },
    ],
  },
  {
    slug: "cooking",
    name: "Cooking",
    description: "Feeding yourself and other people well, safely and without waste.",
    isHighImpact: true,
    topics: [
      { slug: "kitchen-basics", name: "Kitchen basics" },
      { slug: "food-safety", name: "Food safety" },
      { slug: "everyday-meals", name: "Everyday meals" },
      { slug: "baking", name: "Baking" },
      { slug: "food-science", name: "The science of cooking" },
    ],
  },
  {
    slug: "history",
    name: "History",
    description: "What happened, how we know, and what people still disagree about.",
    isHighImpact: false,
    topics: [
      { slug: "ancient-worlds", name: "Ancient worlds" },
      { slug: "people-and-ideas", name: "People and ideas" },
      { slug: "social-history", name: "Everyday life in the past" },
      { slug: "modern-history", name: "Modern history" },
      { slug: "working-with-evidence", name: "Working with evidence" },
    ],
  },
  {
    slug: "culture-and-society",
    name: "Culture and Society",
    description: "How people live, believe, celebrate and organise themselves around the world.",
    isHighImpact: false,
    topics: [
      { slug: "world-cultures", name: "World cultures" },
      { slug: "philosophy-and-ethics", name: "Philosophy and ethics" },
      { slug: "religions-and-beliefs", name: "Religions and beliefs" },
      { slug: "citizenship", name: "Citizenship" },
      { slug: "geography-and-places", name: "Geography and places" },
    ],
  },
  {
    slug: "arts",
    name: "Arts",
    description: "Making and understanding pictures, music, stories, film and performance.",
    isHighImpact: false,
    topics: [
      { slug: "drawing-and-painting", name: "Drawing and painting" },
      { slug: "music", name: "Music" },
      { slug: "photography-and-film", name: "Photography and film" },
      { slug: "design-and-craft", name: "Design and craft" },
      { slug: "literature-and-theatre", name: "Literature and theatre" },
    ],
  },
  {
    slug: "trades-and-making",
    name: "Trades and Making",
    description: "Practical skills with tools, materials and buildings, and knowing when to call a professional.",
    isHighImpact: true,
    topics: [
      { slug: "tools-and-safety", name: "Tools and safety" },
      { slug: "woodwork", name: "Woodwork" },
      { slug: "home-repair", name: "Home repair" },
      { slug: "growing-and-gardening", name: "Growing and gardening" },
      { slug: "sewing-and-mending", name: "Sewing and mending" },
    ],
  },
  {
    slug: "life-skills",
    name: "Life Skills",
    description: "The everyday things nobody quite teaches you.",
    isHighImpact: false,
    topics: [
      { slug: "everyday-admin", name: "Everyday admin" },
      { slug: "problem-solving", name: "Problem solving" },
      { slug: "resilience", name: "Resilience" },
      { slug: "relationships-and-boundaries", name: "Relationships and boundaries" },
      { slug: "travel-and-getting-around", name: "Travel and getting around" },
    ],
  },
];

export function findCategory(slug: string): Category | undefined {
  return categories.find((category) => category.slug === slug);
}

export function allTopics(): Array<Topic & { categorySlug: string; categoryName: string }> {
  return categories.flatMap((category) =>
    category.topics.map((topic) => ({
      ...topic,
      categorySlug: category.slug,
      categoryName: category.name,
    })),
  );
}

export function findTopic(slug: string) {
  return allTopics().find((topic) => topic.slug === slug);
}

/** Topics offered on the home page as first entry points. */
export const featuredTopicSlugs = [
  "ai-foundations",
  "budgeting",
  "attention-and-focus",
  "clear-writing",
  "sleep",
  "job-search",
  "finding-an-idea",
  "memory-and-recall",
] as const;
