export interface FlatDeckItem {
  id: string;
  name: string;
  parentId?: string | null;
  category?: string;
}

export interface DeckSelectOption {
  id: string;
  label: string;
  category?: string;
}

export function buildHierarchicalDeckOptions(
  decks: FlatDeckItem[]
): DeckSelectOption[] {
  const byParent = new Map<string | null, FlatDeckItem[]>();
  for (const d of decks) {
    const key = d.parentId ?? null;
    const arr = byParent.get(key) ?? [];
    arr.push(d);
    byParent.set(key, arr);
  }

  const options: DeckSelectOption[] = [];
  const visited = new Set<string>();

  function walk(parentId: string | null, depth: number) {
    for (const d of byParent.get(parentId) ?? []) {
      if (visited.has(d.id)) continue;
      visited.add(d.id);
      const prefix = depth > 0 ? `${"　".repeat(depth - 1)}↳ ` : "";
      options.push({
        id: d.id,
        label: `${prefix}${d.name}`,
        category: d.category,
      });
      walk(d.id, depth + 1);
    }
  }

  walk(null, 0);

  // Fallback for any orphaned decks
  for (const d of decks) {
    if (!visited.has(d.id)) {
      options.push({ id: d.id, label: d.name, category: d.category });
    }
  }

  return options;
}
