/**
 * Takes one item per category in turn, newest first within each, so a subject
 * that publishes often cannot push the others out of a short list.
 */
export function interleaveByCategory<T extends { categorySlug: string }>(items: T[], limit: number): T[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(item.categorySlug);
    if (group) group.push(item);
    else groups.set(item.categorySlug, [item]);
  }
  const lists = [...groups.values()];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  const out: T[] = [];
  for (let turn = 0; turn < longest; turn += 1) {
    for (const list of lists) {
      const item = list[turn];
      if (item) out.push(item);
    }
  }
  return out.slice(0, limit);
}
