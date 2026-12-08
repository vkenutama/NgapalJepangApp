import { stripFurigana } from "@/lib/furigana";

export type AnswerVerdict = "correct" | "almost" | "wrong";

export interface AnswerGradeResult {
  verdict: AnswerVerdict;
  score: number; // 0..1
  suggestedRating: 1 | 2 | 3 | 4;
  suggestedLabel: string;
  matchedTarget: string;
}

function normalizeText(input: string): string {
  return stripFurigana(input)
    .toLowerCase()
    .replace(/[①②③④⑤⑥⑦⑧⑨⑩]/g, " ")
    .replace(/[.,!?;:'"()[\]{}「」『』・~～/\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractCandidateMeanings(rawMeaning: string): string[] {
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

function levenshtein(a: string, b: string): number {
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
  const aTokens = input.split(" ").filter(Boolean);
  const bTokens = target.split(" ").filter(Boolean);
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
    };
  }

  let bestScore = 0;
  let matchedTarget = candidates[0];

  for (const cand of candidates) {
    if (normInput === cand) {
      bestScore = 1;
      matchedTarget = cand;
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
    };
  }

  if (bestScore >= 0.52) {
    return {
      verdict: "almost",
      score: bestScore,
      suggestedRating: 2,
      suggestedLabel: "Hard",
      matchedTarget,
    };
  }

  return {
    verdict: "wrong",
    score: bestScore,
    suggestedRating: 1,
    suggestedLabel: "Again",
    matchedTarget,
  };
}
