export interface FuriganaSegment {
  text: string;
  reading?: string;
}

const KANJI_CHAR_RE = /[\u4E00-\u9FFF\u3400-\u4DBF々ヶ]/;
const HIRAGANA_CHAR_RE = /[\u3040-\u309F]/;
const KATAKANA_CHAR_RE = /[\u30A1-\u30FA\u30FC]/;

/**
 * Given a contiguous Japanese run immediately preceding `[reading]`,
 * splits out only the target word/kanji stem that owns the reading so
 * preceding particles/prefixes/unrelated kanji (e.g. `大変ご` in `大変ご立腹[りっぷく]`)
 * stay as plain text.
 */
function splitBaseForReading(
  baseRun: string,
  reading: string
): { prefix: string; target: string } {
  if (!baseRun) return { prefix: "", target: "" };

  const lastChar = baseRun[baseRun.length - 1];

  // Katakana word (e.g. `のゲーム[げーむ]`)
  if (KATAKANA_CHAR_RE.test(lastChar)) {
    let start = baseRun.length - 1;
    while (start > 0 && KATAKANA_CHAR_RE.test(baseRun[start - 1])) {
      start--;
    }
    return {
      prefix: baseRun.slice(0, start),
      target: baseRun.slice(start),
    };
  }

  let endKanjiSearch = baseRun.length;

  // Trailing okurigana hiragana (e.g. `甘い[あまい]`, `食べて[たべて]`)
  if (HIRAGANA_CHAR_RE.test(lastChar)) {
    let rIdx = reading.length - 1;
    let bIdx = baseRun.length - 1;
    while (
      bIdx >= 0 &&
      rIdx >= 0 &&
      HIRAGANA_CHAR_RE.test(baseRun[bIdx]) &&
      baseRun[bIdx] === reading[rIdx]
    ) {
      bIdx--;
      rIdx--;
    }
    endKanjiSearch = bIdx + 1;
  }

  // Must attach to at least one kanji immediately before any matched okurigana
  if (
    endKanjiSearch <= 0 ||
    !KANJI_CHAR_RE.test(baseRun[endKanjiSearch - 1])
  ) {
    // Fallback: take trailing kanji if any, else the whole run
    let k = baseRun.length - 1;
    while (k >= 0 && !KANJI_CHAR_RE.test(baseRun[k])) k--;
    if (k < 0) return { prefix: "", target: baseRun };
    let start = k;
    while (start > 0 && KANJI_CHAR_RE.test(baseRun[start - 1])) start--;
    return {
      prefix: baseRun.slice(0, start),
      target: baseRun.slice(start),
    };
  }

  let start = endKanjiSearch;
  while (start > 0) {
    const prev = baseRun[start - 1];
    if (KANJI_CHAR_RE.test(prev)) {
      start--;
      continue;
    }
    // Allow internal hiragana (e.g. `食べ物[たべもの]`, `切り替え[きりかえ]`)
    // ONLY if that hiragana appears inside `reading` AND is preceded by kanji.
    if (HIRAGANA_CHAR_RE.test(prev) && reading.includes(prev)) {
      let k = start - 1;
      while (k > 0 && HIRAGANA_CHAR_RE.test(baseRun[k - 1]) && reading.includes(baseRun[k - 1])) {
        k--;
      }
      if (k > 0 && KANJI_CHAR_RE.test(baseRun[k - 1])) {
        start = k;
        continue;
      }
    }
    break;
  }

  return {
    prefix: baseRun.slice(0, start),
    target: baseRun.slice(start),
  };
}

/**
 * Parses text containing:
 * - Explicit pipe bracket furigana (`[漢字|かんじ]`) — zero-ambiguity
 * - Anki bracket furigana (`漢字[かんじ]`)
 * - HTML ruby tags (`<ruby>漢字<rt>かんじ</rt></ruby>`)
 */
export function parseFurigana(input: string): FuriganaSegment[] {
  if (!input) return [];
  const regex =
    /<ruby>\s*([^<]+?)\s*(?:<rp>[^<]*<\/rp>)?\s*<rt>\s*([^<]+?)\s*<\/rt>\s*(?:<rp>[^<]*<\/rp>)?\s*<\/ruby>|\[([^\]|\n]+)\|([^\]\n]+)\]|([\u4E00-\u9FFF\u3400-\u4DBF々ヶ\u3040-\u309F\u30A0-\u30FFー]+)\[([^\]|]+)\]/gi;
  const segments: FuriganaSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: input.slice(lastIndex, match.index) });
    }
    if (match[1] !== undefined && match[2] !== undefined) {
      segments.push({ text: match[1].trim(), reading: match[2].trim() });
    } else if (match[3] !== undefined && match[4] !== undefined) {
      segments.push({ text: match[3].trim(), reading: match[4].trim() });
    } else if (match[5] !== undefined && match[6] !== undefined) {
      const { prefix, target } = splitBaseForReading(match[5], match[6]);
      if (prefix) {
        segments.push({ text: prefix });
      }
      if (target) {
        segments.push({ text: target, reading: match[6] });
      }
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({ text: input.slice(lastIndex) });
  }

  return segments;
}

export function stripFurigana(input: string): string {
  return input
    .replace(
      /<ruby>\s*([^<]+?)\s*(?:<rp>[^<]*<\/rp>)?\s*<rt>[^<]*<\/rt>\s*(?:<rp>[^<]*<\/rp>)?\s*<\/ruby>/gi,
      "$1"
    )
    .replace(/\[([^\]|\n]+)\|([^\]\n]+)\]/g, "$1")
    .replace(/\[([^\]]+)\]/g, "");
}
