export type JapaneseScriptType = "kanji" | "katakana" | "hiragana" | "mixed";

export interface ParsedOcrVocabItem {
  id: string;
  expression: string;
  reading: string;
  meaning: string;
  scriptType: JapaneseScriptType;
  selected: boolean;
}

const KANJI_RE = /[\u4E00-\u9FAF\u3400-\u4DBF々]/;
const KATAKANA_RE = /[\u30A1-\u30FA\u30FC]/;
const HIRAGANA_RE = /[\u3041-\u3096]/;
const JP_CHAR_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々ー]/;

/**
 * Classifies a Japanese expression by its primary script type so users
 * can filter extracted screenshot items into Kanji, Katakana, or Hiragana.
 */
export function classifyJapaneseScript(text: string): JapaneseScriptType {
  const hasKanji = KANJI_RE.test(text);
  const hasKatakana = KATAKANA_RE.test(text);
  const hasHiragana = HIRAGANA_RE.test(text);

  if (hasKanji && hasKatakana) return "mixed";
  if (hasKanji) return "kanji";
  if (hasKatakana && !hasHiragana) return "katakana";
  if (hasHiragana && !hasKatakana) return "hiragana";
  return "mixed";
}

/**
 * Collapses spurious OCR whitespace between adjacent Japanese characters
 * while keeping normal spaces between Japanese and Latin/Indonesian text.
 */
export function normalizeJapaneseOcrText(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .replace(
      /([\u3040-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々ー])\s+([\u3040-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々ー])/g,
      "$1$2"
    )
    .replace(
      /([\u3040-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々ー])\s+([\u3040-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々ー])/g,
      "$1$2"
    );
}

function makeItem(
  expression: string,
  reading = "",
  meaning = "",
  idx = 0
): ParsedOcrVocabItem | null {
  const cleanExpr = expression.trim();
  if (!cleanExpr || !JP_CHAR_RE.test(cleanExpr)) return null;
  return {
    id: `ocr-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    expression: cleanExpr,
    reading: reading.trim(),
    meaning: meaning.trim(),
    scriptType: classifyJapaneseScript(cleanExpr),
    selected: true,
  };
}

export type OcrSplitMode = "line" | "token";

/**
 * Parses raw Japanese OCR text into editable vocabulary candidates.
 * - `line` (default): keeps each line as one kotoba (e.g. `並べ替え` stays whole).
 * - `token`: splits multiple Japanese words on the same line into separate items.
 */
export function parseOcrTextToVocab(
  rawText: string,
  splitMode: OcrSplitMode = "line"
): ParsedOcrVocabItem[] {
  const normalized = normalizeJapaneseOcrText(rawText);
  const lines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const results: ParsedOcrVocabItem[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: ParsedOcrVocabItem | null) => {
    if (!item) return;
    if (seen.has(item.expression)) return;
    seen.add(item.expression);
    results.push(item);
  };

  lines.forEach((line, lineIdx) => {
    // Pattern 1: Expression (reading) separator meaning
    const parenMatch = line.match(
      /^([\u3040-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々ー]+)\s*[（(【\[]([\u3040-\u30FFー]+)[）)】\]]\s*(?:[:：\-\t=]\s*(.+))?$/
    );
    if (parenMatch) {
      pushUnique(
        makeItem(parenMatch[1], parenMatch[2], parenMatch[3] ?? "", lineIdx)
      );
      return;
    }

    // Pattern 2: Tab/separator separated columns: expression \t reading? \t meaning
    const parts = line.split(/\t+|\s+[-–—:=：]\s+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2 && JP_CHAR_RE.test(parts[0])) {
      if (parts.length >= 3 && JP_CHAR_RE.test(parts[1])) {
        pushUnique(
          makeItem(parts[0], parts[1], parts.slice(2).join(" - "), lineIdx)
        );
      } else if (parts.length === 2) {
        const secondIsReading =
          /^[\u3040-\u30FFー]+$/.test(parts[1]) && KANJI_RE.test(parts[0]);
        pushUnique(
          makeItem(
            parts[0],
            secondIsReading ? parts[1] : "",
            secondIsReading ? "" : parts[1],
            lineIdx
          )
        );
      }
      return;
    }

    // Pattern 3: Free-form Japanese line
    if (splitMode === "line") {
      // Keep contiguous Japanese compounds like 並べ替え / 申し込み together as 1 line item
      const fullJpMatch = line.match(
        /[\u3040-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々ー]+/g
      );
      if (fullJpMatch && fullJpMatch.length > 0) {
        const joinedJp = fullJpMatch.join("");
        const latinTail = line
          .replace(
            /[\u3040-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々ー、。・「」『』（）()\s]+/g,
            " "
          )
          .trim();
        pushUnique(makeItem(joinedJp, "", latinTail, lineIdx));
      }
      return;
    }

    // Token mode: extract separate Kanji/Kana chunks within the same line
    const jpChunks = line.match(
      /[\u4E00-\u9FAF\u3400-\u4DBF々]+[\u3040-\u309F]*|[\u30A1-\u30FA\u30FC]{2,}|[\u3041-\u3096]{2,}/g
    );
    if (jpChunks && jpChunks.length > 0) {
      // Grab trailing non-Japanese meaning if the line has one single Japanese chunk + meaning
      const latinTail = line
        .replace(
          /[\u3040-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々ー、。・「」『』（）()\s]+/g,
          " "
        )
        .trim();

      if (jpChunks.length === 1) {
        pushUnique(makeItem(jpChunks[0], "", latinTail, lineIdx));
      } else {
        jpChunks.forEach((chunk, subIdx) => {
          pushUnique(makeItem(chunk, "", "", lineIdx * 100 + subIdx));
        });
      }
    }
  });

  return results;
}
