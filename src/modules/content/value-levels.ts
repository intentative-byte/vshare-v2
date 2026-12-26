/**
 * Value Levels: the youngest age a card or quiz suits.
 *
 * Not how hard it is. Difficulty is a separate label (beginner, intermediate,
 * advanced), so an adult can choose something gentle and a keen twelve-year-old
 * something demanding, and neither is told it is not for them.
 *
 * Nobody is asked their age and the choice of level is never stored: it is a
 * filter in the address bar.
 */
export const valueLevels = [
  { id: "discover", name: "Discover", ages: "5–8", voice: "Very short sentences, everyday words, one idea." },
  { id: "explore", name: "Explore", ages: "9–12", voice: "Short sentences, new words explained, a real example." },
  { id: "grow", name: "Grow", ages: "13–15", voice: "Plain language, the reason behind each step." },
  { id: "apply", name: "Apply", ages: "16–17", voice: "Proper terms, worked through, with something to use it on." },
  { id: "master", name: "Master", ages: "18+", voice: "Full detail, including limits and disagreements." },
] as const;

export type ValueLevel = (typeof valueLevels)[number]["id"];

export function valueLevel(id: ValueLevel) {
  return valueLevels.find((level) => level.id === id)!;
}

export function isValueLevel(value: unknown): value is ValueLevel {
  return valueLevels.some((level) => level.id === value);
}

/** Whether something labelled `card` suits somebody browsing at `chosen`. */
export function suits(card: ValueLevel | null, chosen: ValueLevel): boolean {
  // Unassessed is not the same as suitable, so it is only shown to adults.
  if (card === null) return chosen === "master";
  const order = valueLevels.map((level) => level.id);
  return order.indexOf(card) <= order.indexOf(chosen);
}
