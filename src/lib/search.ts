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

function addKanaVariants(variants: Set<string>, candidate: string): boolean {
  const hira = toHiragana(candidate);
  if (!hira || /[a-z]/i.test(hira) || !/[\u3040-\u30ff]/.test(hira)) {
    return false;
  }

  variants.add(hira);
  variants.add(hiraganaToKatakana(hira));
  return true;
}

/**
 * Returns original and kana variants. If the last romaji syllable is incomplete,
 * also include the longest complete kana prefix (e.g. "yakusok" -> "やくそ").
 */
export function getSearchVariants(rawQuery: string): string[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const variants = new Set<string>([q]);
  if (/[a-z]/i.test(q)) {
    if (!addKanaVariants(variants, q) && /[a-z]$/.test(q)) {
      for (let trimLength = 1; trimLength <= 3 && trimLength < q.length; trimLength++) {
        const candidate = q.slice(0, -trimLength);
        if (addKanaVariants(variants, candidate)) {
          const prefixKana = toHiragana(candidate);
          if ([...prefixKana].length < 2) {
            variants.delete(prefixKana);
            variants.delete(hiraganaToKatakana(prefixKana));
          }
          break;
        }
      }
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

  const normalizedHaystack = normalizeForKanaSearch(joined);
  return getSearchVariants(q).some((variant) =>
    normalizedHaystack.includes(normalizeForKanaSearch(variant))
  );
}
