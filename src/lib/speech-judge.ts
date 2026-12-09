import { levenshtein } from "@/lib/answer-grader";
import { stripFurigana } from "@/lib/furigana";
import { toHiragana } from "@/lib/mastery-judge";

export interface SpeechGradeResult {
  score: number; // 0..1
  verdict: "correct" | "almost" | "wrong";
  normalizedSpoken: string;
  normalizedTarget: string;
  feedback: string;
}

function cleanJapaneseForSpeech(input: string): string {
  return stripFurigana(input)
    .replace(/[。、．，・！？!?「」『』（）()[\]{}〜～~\s\u3000]+/g, "")
    .trim();
}

/**
 * Split Japanese dokkai/transcript content into practiceable sentences
 * while preserving original furigana annotations for display.
 */
export function splitJapaneseSentences(text: string): string[] {
  if (!text.trim()) return [];
  const rawLines = text
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const sentences: string[] = [];
  for (const line of rawLines) {
    const parts = line
      .split(/(?<=[。！？!?])/)
      .map((p) => p.trim())
      .filter((p) => cleanJapaneseForSpeech(p).length > 0);
    sentences.push(...parts);
  }
  return sentences;
}

/**
 * Grade Japanese speech-to-text transcript against target Kanji/Kana
 * and optional reading, returning a normalized 0..1 accuracy score.
 */
export function gradeJapaneseSpeech(
  spokenText: string,
  targetText: string,
  targetReading?: string
): SpeechGradeResult {
  const cleanSpoken = cleanJapaneseForSpeech(spokenText);
  const cleanTarget = cleanJapaneseForSpeech(targetText);
  const cleanReading = targetReading ? cleanJapaneseForSpeech(targetReading) : "";

  if (!cleanSpoken || (!cleanTarget && !cleanReading)) {
    return {
      score: 0,
      verdict: "wrong",
      normalizedSpoken: cleanSpoken,
      normalizedTarget: cleanTarget || cleanReading,
      feedback: "Suara belum terdengar jelas. Coba ucapkan lagi.",
    };
  }

  const spokenKana = toHiragana(cleanSpoken);
  const targetKana = cleanTarget ? toHiragana(cleanTarget) : "";
  const readingKana = cleanReading ? toHiragana(cleanReading) : "";

  if (
    (cleanTarget && cleanSpoken === cleanTarget) ||
    (readingKana && spokenKana === readingKana) ||
    (targetKana && spokenKana === targetKana)
  ) {
    return {
      score: 1,
      verdict: "correct",
      normalizedSpoken: cleanSpoken,
      normalizedTarget: cleanTarget || cleanReading,
      feedback: "Pelafalan sangat jelas dan tepat!",
    };
  }

  const candidates = [
    { a: cleanSpoken, b: cleanTarget },
    { a: spokenKana, b: readingKana },
    { a: spokenKana, b: targetKana },
  ].filter((pair) => pair.a.length > 0 && pair.b.length > 0);

  let bestScore = 0;
  for (const { a, b } of candidates) {
    const maxLen = Math.max(a.length, b.length);
    const sim = maxLen > 0 ? Math.max(0, 1 - levenshtein(a, b) / maxLen) : 0;
    if (sim > bestScore) {
      bestScore = sim;
    }
  }

  if (bestScore >= 0.82) {
    return {
      score: bestScore,
      verdict: "correct",
      normalizedSpoken: cleanSpoken,
      normalizedTarget: cleanTarget || cleanReading,
      feedback: `Pelafalan tepat (${Math.round(bestScore * 100)}%).`,
    };
  }

  if (bestScore >= 0.52) {
    return {
      score: bestScore,
      verdict: "almost",
      normalizedSpoken: cleanSpoken,
      normalizedTarget: cleanTarget || cleanReading,
      feedback: `Hampir tepat (${Math.round(bestScore * 100)}%), perhatikan pelafalan tiap mora.`,
    };
  }

  return {
    score: bestScore,
    verdict: "wrong",
    normalizedSpoken: cleanSpoken,
    normalizedTarget: cleanTarget || cleanReading,
    feedback: `Belum sesuai (${Math.round(bestScore * 100)}%). Coba dengarkan lagi lalu ulangi.`,
  };
}
