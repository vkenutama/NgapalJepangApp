import { prisma } from "@/lib/prisma";

export async function getDescendantDeckIds(rootDeckId: string): Promise<string[]> {
  const allDecks = await prisma.deck.findMany({
    select: { id: true, parentId: true },
  });

  const childrenByParent = new Map<string, string[]>();
  for (const d of allDecks) {
    if (d.parentId) {
      const list = childrenByParent.get(d.parentId) ?? [];
      list.push(d.id);
      childrenByParent.set(d.parentId, list);
    }
  }

  const visited = new Set<string>();
  const queue = [rootDeckId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    const kids = childrenByParent.get(current) ?? [];
    for (const k of kids) {
      if (!visited.has(k)) queue.push(k);
    }
  }

  return Array.from(visited);
}
