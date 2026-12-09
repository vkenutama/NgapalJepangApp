import { prisma } from "@/lib/prisma";

/**
 * Safely reads `cardTemplateJson` from SQLite via `$queryRaw` so API routes
 * never crash even if `globalThis.prisma` in a running `next dev` process
 * predates a schema push.
 */
export async function getDeckTemplateMap(
  deckIds?: string[]
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  try {
    const rows = await prisma.$queryRaw<
      { id: string; cardTemplateJson: string | null }[]
    >`SELECT "id", "cardTemplateJson" FROM "Deck"`;
    const filterSet =
      deckIds && deckIds.length > 0 ? new Set(deckIds) : null;
    for (const r of rows) {
      if (filterSet && !filterSet.has(r.id)) continue;
      map.set(r.id, r.cardTemplateJson ?? null);
    }
  } catch {
    // Column may not exist yet or query failed; fall back gracefully
  }
  return map;
}
