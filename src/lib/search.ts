import { toHiragana } from "@/lib/mastery-judge";

export function hiraganaToKatakana(input: string): string {
  return input.replace(/[\u3041-\u3096]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) + 0x60)
  );
}

export function normalizeForKanaSearch(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u30A1-\u30F6]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0x60)
    )
    .replace(/[\[\]()（）\s]+/g, "");
}

/**
 * Returns unique search query variants:
 * - Original lowercased query (matches Indonesian/English meanings, kanji, tags)
 * - Hiragana & Katakana conversions when query uses Romaji (e.g. "tekisei" -> "てきせい", "テキセイ")
 */
export function getSearchVariants(rawQuery: string): string[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const variants = new Set<string>([q]);
  if (/[a-z]/i.test(q)) {
    const hira = toHiragana(q);
    if (hira && hira !== q) {
      variants.add(hira);
      variants.add(hiraganaToKatakana(hira));
    }
  }
  return Array.from(variants);
}

/**
 * Client-side search matcher supporting regular alphabet (Romaji) for Japanese
 * readings (e.g. "tekisei" matches "てきせい", "テキセイ", or "適性[てきせい]")
 * as well as direct Kanji, Kana, meaning, and tag matches.
 */
export function matchesSearchQuery(
  rawQuery: string,
  ...haystacks: (string | null | undefined)[]
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const joined = haystacks.filter(Boolean).join(" ");
  if (joined.toLowerCase().includes(q)) return true;

  if (/[a-z]/i.test(q)) {
    const kanaQuery = toHiragana(q).replace(/\s+/g, "");
    if (kanaQuery) {
      const normalizedHaystack = normalizeForKanaSearch(joined);
      if (normalizedHaystack.includes(kanaQuery)) return true;
    }
  }

  return false;
}
