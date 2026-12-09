import { stripFurigana } from "@/lib/furigana";

export type AnswerVerdict = "correct" | "almost" | "wrong";

export type AnswerMatchMethod =
  | "exact"
  | "lexical"
  | "semantic"
  | "lexical_fallback";

export interface AnswerGradeResult {
  verdict: AnswerVerdict;
  score: number; // 0..1
  suggestedRating: 1 | 2 | 3 | 4;
  suggestedLabel: string;
  matchedTarget: string;
  matchMethod?: AnswerMatchMethod;
  reason?: string;
}

const INDONESIAN_STOPWORDS = new Set([
  "yang",
  "untuk",
  "dengan",
  "secara",
  "hal",
  "suatu",
  "sebuah",
  "dalam",
  "pada",
  "ke",
  "di",
  "dari",
  "dan",
  "atau",
  "itu",
  "ini",
]);

export function normalizeText(input: string): string {
  return stripFurigana(input)
    .toLowerCase()
    .replace(/[①②③④⑤⑥⑦⑧⑨⑩]/g, " ")
    .replace(/[.,!?;:'"()[\]{}「」『』・~～/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function stemIndonesianWord(word: string): string {
  let w = word.trim().toLowerCase();
  if (w.length <= 4) return w;

  // Strip possessive/particle suffixes
  w = w.replace(/(lah|kah|pun|nya|ku|mu)$/, "");
  if (w.length <= 4) return w;

  // Strip common prefixes
  if (w.startsWith("meng") && w.length > 6) {
    w = w.slice(4);
  } else if (w.startsWith("meny") && w.length > 6) {
    w = "s" + w.slice(4);
  } else if (w.startsWith("mem") && w.length > 5) {
    w = w.slice(3);
  } else if (w.startsWith("men") && w.length > 5) {
    w = w.slice(3);
  } else if (w.startsWith("me") && w.length > 4) {
    w = w.slice(2);
  } else if (w.startsWith("peng") && w.length > 6) {
    w = w.slice(4);
  } else if (w.startsWith("peny") && w.length > 6) {
    w = "s" + w.slice(4);
  } else if (w.startsWith("pem") && w.length > 5) {
    w = w.slice(3);
  } else if (w.startsWith("pen") && w.length > 5) {
    w = w.slice(3);
  } else if (w.startsWith("ber") && w.length > 5) {
    w = w.slice(3);
  } else if (w.startsWith("ter") && w.length > 5) {
    w = w.slice(3);
  } else if (w.startsWith("di") && w.length > 4) {
    w = w.slice(2);
  } else if (w.startsWith("ke") && w.length > 4) {
    w = w.slice(2);
  } else if (w.startsWith("se") && w.length > 4) {
    w = w.slice(2);
  }

  // Strip common derivation suffixes
  if (w.length > 5 && w.endsWith("kan")) {
    w = w.slice(0, -3);
  } else if (w.length > 5 && w.endsWith("an")) {
    w = w.slice(0, -2);
  } else if (w.length > 4 && w.endsWith("i")) {
    w = w.slice(0, -1);
  }

  return w;
}

export function extractCandidateMeanings(rawMeaning: string): string[] {
  // Remove "(Nuansa: ...)" explanatory blocks so users only need to type the core meaning
  const withoutNuance = rawMeaning
    .replace(/\(nuansa:[^)]*\)/gi, " ")
    .replace(/nuansa:[^\n]*/gi, " ");

  const parts = withoutNuance
    .split(/[\n/;,]|\batau\b/gi)
    .map((p) => normalizeText(p))
    .filter((p) => p.length > 0);

  const full = normalizeText(withoutNuance);
  if (full && !parts.includes(full)) {
    parts.unshift(full);
  }
  return Array.from(new Set(parts));
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function tokenOverlapScore(input: string, target: string): number {
  const rawA = input.split(" ").filter(Boolean);
  const rawB = target.split(" ").filter(Boolean);
  const aFiltered = rawA.filter((t) => !INDONESIAN_STOPWORDS.has(t));
  const bFiltered = rawB.filter((t) => !INDONESIAN_STOPWORDS.has(t));
  const aTokens = (aFiltered.length > 0 ? aFiltered : rawA).map(stemIndonesianWord);
  const bTokens = (bFiltered.length > 0 ? bFiltered : rawB).map(stemIndonesianWord);
  if (aTokens.length === 0 || bTokens.length === 0) return 0;

  const bSet = new Set(bTokens);
  let matches = 0;
  for (const t of aTokens) {
    if (bSet.has(t)) matches++;
  }
  const precision = matches / aTokens.length;
  const recall = matches / bTokens.length;
  if (precision + recall === 0) return 0;
  return (2 * precision * recall) / (precision + recall);
}

export function gradeTypedAnswer(
  userInput: string,
  targetMeaning: string
): AnswerGradeResult {
  const normInput = normalizeText(userInput);
  const candidates = extractCandidateMeanings(targetMeaning);

  if (!normInput || candidates.length === 0) {
    return {
      verdict: "wrong",
      score: 0,
      suggestedRating: 1,
      suggestedLabel: "Again",
      matchedTarget: candidates[0] ?? "",
      matchMethod: "lexical",
    };
  }

  let bestScore = 0;
  let matchedTarget = candidates[0];
  let isExact = false;

  for (const cand of candidates) {
    if (normInput === cand) {
      bestScore = 1;
      matchedTarget = cand;
      isExact = true;
      break;
    }

    const maxLen = Math.max(normInput.length, cand.length);
    const levScore =
      maxLen > 0 ? 1 - levenshtein(normInput, cand) / maxLen : 0;
    const tokScore = tokenOverlapScore(normInput, cand);

    // Substring containment bonus when user types a clear keyword
    const containsBonus =
      normInput.length >= 4 && cand.includes(normInput)
        ? Math.min(0.88, normInput.length / cand.length + 0.35)
        : 0;

    const score = Math.max(levScore, tokScore, containsBonus);
    if (score > bestScore) {
      bestScore = score;
      matchedTarget = cand;
    }
  }

  if (bestScore >= 0.82) {
    return {
      verdict: "correct",
      score: bestScore,
      suggestedRating: 3,
      suggestedLabel: "Good",
      matchedTarget,
      matchMethod: isExact ? "exact" : "lexical",
    };
  }

  if (bestScore >= 0.52) {
    return {
      verdict: "almost",
      score: bestScore,
      suggestedRating: 2,
      suggestedLabel: "Hard",
      matchedTarget,
      matchMethod: "lexical",
    };
  }

  return {
    verdict: "wrong",
    score: bestScore,
    suggestedRating: 1,
    suggestedLabel: "Again",
    matchedTarget,
    matchMethod: "lexical",
  };
}
