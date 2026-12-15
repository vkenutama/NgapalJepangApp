import { stripFurigana } from "@/lib/furigana";

export type AnswerVerdict = "correct" | "almost" | "wrong";

export type AnswerMatchMethod =
  | "exact"
  | "lexical"
  | "semantic"
  | "lexical_fallback";

export type AnswerMatchSource = "meaning" | "nuance" | "notes" | "context";

export interface MeaningGradeContext {
  notes?: string;
  contextSentence?: string;
}

export interface SupplementaryCandidate {
  text: string;
  source: Exclude<AnswerMatchSource, "meaning">;
  tier: "strong" | "weak";
}

export interface AnswerGradeResult {
  verdict: AnswerVerdict;
  score: number; // 0..1
  suggestedRating: 1 | 2 | 3 | 4;
  suggestedLabel: string;
  matchedTarget: string;
  matchMethod?: AnswerMatchMethod;
  matchedSource?: AnswerMatchSource;
  reason?: string;
}

export const CORRECT_SCORE_THRESHOLD = 0.82;
export const ALMOST_SCORE_THRESHOLD = 0.45;
export const STRONG_SUPPLEMENTARY_CAP = 0.86;
export const WEAK_SUPPLEMENTARY_CAP = 0.72;

const INDONESIAN_STOPWORDS = new Set([
  "yang",
  "untuk",
  "dengan",
  "secara",
  "hal",
  "suatu",
  "sebuah",
  "seorang",
  "seseorang",
  "sesuatu",
  "dalam",
  "pada",
  "ke",
  "di",
  "dari",
  "dan",
  "atau",
  "itu",
  "ini",
  "adalah",
  "merupakan",
  "seperti",
  "bisa",
  "dapat",
  "akan",
  "sedang",
  "telah",
  "sudah",
  "menjadi",
  "jadi",
  "melakukan",
  "membuat",
  "merasa",
  "rasa",
  "tentang",
  "terhadap",
  "karena",
  "oleh",
  "bagi",
  "agar",
  "supaya",
  "sangat",
  "lebih",
  "paling",
]);

const WARNING_SENTENCE_RE =
  /(?:hati-hati|bedakan|bandingkan|lawan\s+dari|kebalikan|jangan\s+tertukar|bukan\s+berarti|berbeda\s+dengan)/i;

const JAPANESE_CHAR_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF々ヶ]/;

export function buildMeaningGradeContext(
  fields: Record<string, string | undefined>,
  contextVal?: string
): MeaningGradeContext {
  const noteParts = Array.from(
    new Set(
      [fields.notes, fields.nuance, fields.extra]
        .map((v) => v?.trim() ?? "")
        .filter(Boolean)
    )
  );
  const contextParts = Array.from(
    new Set(
      [contextVal, fields.contextSentence, fields.examples]
        .map((v) => v?.trim() ?? "")
        .filter(Boolean)
    )
  );

  return {
    ...(noteParts.length > 0 ? { notes: noteParts.join("\n") } : {}),
    ...(contextParts.length > 0
      ? { contextSentence: contextParts.join("\n") }
      : {}),
  };
}

export function normalizeText(input: string): string {
  return stripFurigana(input)
    .replace(/[\u2460-\u2473]/g, " ")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function stemIndonesianWord(word: string): string {
  let w = word.trim().toLowerCase();
  if (w.length <= 4) return w;

  // Strip possessive/particle suffixes
  w = w.replace(/(lah|kah|pun|nya|ku|mu)$/, "");
  if (w.length <= 4) return w;

  // Strip common prefixes (longest first)
  if (w.startsWith("memper") && w.length > 8) {
    w = w.slice(6);
  } else if (w.startsWith("diper") && w.length > 7) {
    w = w.slice(5);
  } else if (w.startsWith("meng") && w.length > 6) {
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
  } else if (w.startsWith("pe") && w.length > 5) {
    w = w.slice(2);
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

function splitPrimaryAndAnnotations(rawMeaning: string): {
  primaryRaw: string;
  nuanceBlocks: string[];
  infoBlocks: string[];
} {
  const nuanceBlocks: string[] = [];
  const infoBlocks: string[] = [];

  let primaryRaw = rawMeaning
    .replace(/\(\s*nuansa\s*:\s*([^)]*)\)/gi, (_, body: string) => {
      if (body.trim()) nuanceBlocks.push(body.trim());
      return " ";
    })
    .replace(/（\s*nuansa\s*[:：]\s*([^）]*)）/gi, (_, body: string) => {
      if (body.trim()) nuanceBlocks.push(body.trim());
      return " ";
    })
    .replace(/\[\s*catatan\/info\s*\]\s*:?\s*([\s\S]*)/gi, (_, body: string) => {
      if (body.trim()) infoBlocks.push(body.trim());
      return " ";
    })
    .replace(/^\s*nuansa\s*:\s*([^\n]*)/gim, (_, body: string) => {
      if (body.trim()) nuanceBlocks.push(body.trim());
      return " ";
    });

  primaryRaw = primaryRaw.trim();
  return { primaryRaw, nuanceBlocks, infoBlocks };
}

function splitOutsideParentheses(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(" || ch === "（") {
      depth++;
      current += ch;
      continue;
    }
    if (ch === ")" || ch === "）") {
      depth = Math.max(0, depth - 1);
      current += ch;
      continue;
    }

    if (depth === 0) {
      if (
        ch === "\n" ||
        ch === "/" ||
        ch === ";" ||
        ch === "," ||
        ch === "|"
      ) {
        if (current.trim()) parts.push(current.trim());
        current = "";
        continue;
      }

      // Check standalone "atau" outside parentheses
      const rest = text.slice(i);
      const atauMatch = rest.match(/^atau(?=\s|$)/i);
      const prevChar = i > 0 ? text[i - 1] : " ";
      if (atauMatch && /\s/.test(prevChar)) {
        if (current.trim()) parts.push(current.trim());
        current = "";
        i += atauMatch[0].length - 1;
        continue;
      }
    }

    current += ch;
  }

  if (current.trim()) parts.push(current.trim());
  return parts;
}

export function extractCandidateMeanings(rawMeaning: string): string[] {
  const { primaryRaw } = splitPrimaryAndAnnotations(rawMeaning);
  const rawParts = splitOutsideParentheses(primaryRaw);

  const candidates: string[] = [];
  for (const rawPart of rawParts) {
    const withoutParens = rawPart
      .replace(/\([^)]*\)/g, " ")
      .replace(/（[^）]*）/g, " ");
    const normNoParens = normalizeText(withoutParens);
    const normFull = normalizeText(rawPart);

    if (normNoParens) candidates.push(normNoParens);
    if (normFull && normFull !== normNoParens) candidates.push(normFull);
  }

  const fullStripped = normalizeText(
    primaryRaw.replace(/\([^)]*\)/g, " ").replace(/（[^）]*）/g, " ")
  );
  const full = normalizeText(primaryRaw);
  if (full && !candidates.includes(full)) {
    candidates.unshift(full);
  }
  if (fullStripped && !candidates.includes(fullStripped)) {
    candidates.unshift(fullStripped);
  }

  return Array.from(new Set(candidates)).filter(Boolean);
}

function getContentTokens(normalized: string): string[] {
  const raw = normalized.split(" ").filter(Boolean);
  const filtered = raw.filter((t) => !INDONESIAN_STOPWORDS.has(t));
  return filtered.map(stemIndonesianWord);
}

function splitSentencesSafe(text: string): string[] {
  return text
    .split(/\r?\n|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function isPrimarilyJapaneseLine(rawLine: string): boolean {
  const stripped = stripFurigana(rawLine).trim();
  if (!stripped || !JAPANESE_CHAR_RE.test(stripped)) return false;
  const latinMatches = stripped.match(/[a-zA-Z]/g) ?? [];
  return latinMatches.length < 4;
}

export function extractSupplementaryCandidates(
  rawMeaning: string,
  context?: MeaningGradeContext
): SupplementaryCandidate[] {
  const { nuanceBlocks, infoBlocks } = splitPrimaryAndAnnotations(rawMeaning);
  const collected: SupplementaryCandidate[] = [];

  const pushCandidate = (
    rawText: string,
    source: Exclude<AnswerMatchSource, "meaning">,
    tier: "strong" | "weak"
  ) => {
    const norm = normalizeText(rawText);
    if (!norm || norm.length < 4) return;
    if (getContentTokens(norm).length === 0) return;
    collected.push({ text: norm, source, tier });
  };

  const processNoteLikeText = (
    block: string,
    source: "nuance" | "notes"
  ) => {
    for (const sentence of splitSentencesSafe(block)) {
      if (WARNING_SENTENCE_RE.test(sentence)) continue;
      const cleanSentence = stripFurigana(sentence).trim();
      if (!cleanSentence) continue;

      // Strong 1: Indonesian glosses right after Japanese text, e.g. 指示を仰ぐ (meminta arahan)
      const glossRe =
        /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF々ヶー]+\s*[（(]([^()（）\n]{3,90})[)）]/g;
      let match: RegExpExecArray | null;
      while ((match = glossRe.exec(cleanSentence)) !== null) {
        const inner = match[1].trim();
        if ((inner.match(/[a-zA-Z]/g) ?? []).length >= 3) {
          for (const part of splitOutsideParentheses(inner)) {
            pushCandidate(part, source, "strong");
          }
          pushCandidate(inner, source, "strong");
        }
      }

      // Strong 2: Definitional clauses ("merujuk pada ...", "bisa berarti ...", "artinya ...")
      const defRe =
        /(?:merujuk\s+pada|bisa\s+berarti|artinya|berarti|istilah\s+[^.\n;:]{0,40}?\s+untuk)\s+([^.\n;]+)/gi;
      while ((match = defRe.exec(cleanSentence)) !== null) {
        const defBody = match[1].trim();
        for (const part of splitOutsideParentheses(defBody)) {
          pushCandidate(part, source, "strong");
        }
        pushCandidate(defBody, source, "strong");
      }

      // Weak: whole clean Indonesian sentence/clause
      if (!isPrimarilyJapaneseLine(cleanSentence)) {
        pushCandidate(cleanSentence, source, "weak");
      }
    }
  };

  for (const nb of nuanceBlocks) {
    processNoteLikeText(nb, "nuance");
  }
  for (const ib of infoBlocks) {
    processNoteLikeText(ib, "notes");
  }
  if (context?.notes?.trim()) {
    processNoteLikeText(context.notes, "notes");
  }

  if (context?.contextSentence?.trim()) {
    const lines = context.contextSentence
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    for (const line of lines) {
      if (isPrimarilyJapaneseLine(line)) continue;

      const cleanLine = stripFurigana(line)
        .replace(/^\s*(?:artinya\s*[:：]|→|[①②③④⑤⑥⑦⑧⑨⑩]|\d+[.)]|[-•])\s*/i, "")
        .trim();
      if (!cleanLine || (cleanLine.match(/[a-zA-Z]/g) ?? []).length < 3) {
        continue;
      }

      // Strong: markdown bold translations (**memohon**, **menengadah**)
      const boldRe = /\*\*([^*]+)\*\*/g;
      let boldMatch: RegExpExecArray | null;
      while ((boldMatch = boldRe.exec(cleanLine)) !== null) {
        const boldText = boldMatch[1].trim();
        if ((boldText.match(/[a-zA-Z]/g) ?? []).length >= 3) {
          pushCandidate(boldText, "context", "strong");
        }
      }

      // Strong: parenthetical Indonesian clarifications in translation lines (e.g. "(hari H)")
      const parenRe = /[（(]([^()（）\n]{3,60})[)）]/g;
      let parenMatch: RegExpExecArray | null;
      while ((parenMatch = parenRe.exec(cleanLine)) !== null) {
        const inner = parenMatch[1].trim();
        if (
          (inner.match(/[a-zA-Z]/g) ?? []).length >= 3 &&
          !/^nuansa\s*:/i.test(inner)
        ) {
          pushCandidate(inner, "context", "strong");
        }
      }

      // Weak: full translation line (cleaned of markdown stars)
      pushCandidate(cleanLine.replace(/\*\*/g, ""), "context", "weak");
    }
  }

  // Deduplicate by normalized text, preferring "strong" over "weak"
  const deduped = new Map<string, SupplementaryCandidate>();
  for (const cand of collected) {
    const existing = deduped.get(cand.text);
    if (!existing || (existing.tier === "weak" && cand.tier === "strong")) {
      deduped.set(cand.text, cand);
    }
  }
  return Array.from(deduped.values());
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

function fuzzyTokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen < 4) return 0;
  const dist = levenshtein(a, b);
  if (dist <= 1 && maxLen >= 4) return 0.88;
  if (dist <= 2 && maxLen >= 7) return 0.78;
  return 0;
}

function tokenizeForComparison(text: string): {
  tokens: string[];
  hadContentTokens: boolean;
} {
  const raw = text.split(" ").filter(Boolean);
  const filtered = raw.filter((t) => !INDONESIAN_STOPWORDS.has(t));
  const useTokens = (filtered.length > 0 ? filtered : raw).map(
    stemIndonesianWord
  );
  return {
    tokens: useTokens,
    hadContentTokens: filtered.length > 0,
  };
}

function tokenOverlapScore(input: string, target: string): number {
  const aInfo = tokenizeForComparison(input);
  const bInfo = tokenizeForComparison(target);
  const aTokens = aInfo.tokens;
  const bTokens = bInfo.tokens;
  if (aTokens.length === 0 || bTokens.length === 0) return 0;

  // Greedy 1-to-1 best fuzzy match
  const usedB = new Set<number>();
  let totalWeight = 0;

  for (const aTok of aTokens) {
    let bestWeight = 0;
    let bestIdx = -1;
    for (let j = 0; j < bTokens.length; j++) {
      if (usedB.has(j)) continue;
      const w = fuzzyTokenSimilarity(aTok, bTokens[j]);
      if (w > bestWeight) {
        bestWeight = w;
        bestIdx = j;
        if (w === 1) break;
      }
    }
    if (bestIdx !== -1 && bestWeight > 0) {
      usedB.add(bestIdx);
      totalWeight += bestWeight;
    }
  }

  const precision = totalWeight / aTokens.length;
  const recall = totalWeight / bTokens.length;
  if (precision + recall === 0) return 0;
  return (2 * precision * recall) / (precision + recall);
}

function bidirectionalContainsBonus(
  normInput: string,
  cand: string
): number {
  if (normInput.length >= 4 && cand.includes(normInput)) {
    return Math.min(0.88, normInput.length / cand.length + 0.35);
  }
  if (cand.length >= 4 && normInput.includes(cand)) {
    const candTokens = getContentTokens(cand);
    const inputTokens = new Set(getContentTokens(normInput));
    if (
      candTokens.length > 0 &&
      candTokens.every((t) => inputTokens.has(t))
    ) {
      return Math.min(0.9, cand.length / normInput.length + 0.42);
    }
  }
  return 0;
}

function scoreSingleAgainstCandidates(
  normInput: string,
  candidates: string[]
): { score: number; matchedTarget: string; isExact: boolean } {
  let bestScore = 0;
  let matchedTarget = candidates[0] ?? "";
  let isExact = false;

  for (const cand of candidates) {
    if (!cand) continue;
    if (normInput === cand) {
      return { score: 1, matchedTarget: cand, isExact: true };
    }

    const maxLen = Math.max(normInput.length, cand.length);
    const levScore =
      maxLen > 0 ? 1 - levenshtein(normInput, cand) / maxLen : 0;
    const tokScore = tokenOverlapScore(normInput, cand);
    const containsBonus = bidirectionalContainsBonus(normInput, cand);

    const score = Math.max(levScore, tokScore, containsBonus);
    if (score > bestScore) {
      bestScore = score;
      matchedTarget = cand;
    }
  }

  return { score: bestScore, matchedTarget, isExact };
}

function scoreWeakSupplementary(
  normInput: string,
  candText: string
): number {
  const inputTokens = getContentTokens(normInput);
  const candTokens = getContentTokens(candText);
  // Require at least 2 meaningful non-stopword tokens so single random words never match
  if (inputTokens.length < 2 || candTokens.length === 0) return 0;

  let matchedCount = 0;
  const usedCand = new Set<number>();
  for (const iTok of inputTokens) {
    let bestW = 0;
    let bestJ = -1;
    for (let j = 0; j < candTokens.length; j++) {
      if (usedCand.has(j)) continue;
      const w = fuzzyTokenSimilarity(iTok, candTokens[j]);
      if (w > bestW) {
        bestW = w;
        bestJ = j;
        if (w === 1) break;
      }
    }
    if (bestJ !== -1 && bestW >= 0.78) {
      usedCand.add(bestJ);
      matchedCount += bestW;
    }
  }

  if (matchedCount < 1.75) return 0;

  const inputPrecision = matchedCount / inputTokens.length;
  const isPhraseMatch = candText.includes(normInput);

  if (isPhraseMatch && inputPrecision >= 0.85) {
    return WEAK_SUPPLEMENTARY_CAP;
  }
  if (inputPrecision >= 0.65) {
    return Math.min(WEAK_SUPPLEMENTARY_CAP, 0.54 + inputPrecision * 0.16);
  }
  return 0;
}

function buildResultFromScore(params: {
  score: number;
  matchedTarget: string;
  isExact?: boolean;
  matchedSource: AnswerMatchSource;
  reason?: string;
}): AnswerGradeResult {
  const {
    score,
    matchedTarget,
    isExact = false,
    matchedSource,
    reason,
  } = params;

  if (score >= CORRECT_SCORE_THRESHOLD) {
    return {
      verdict: "correct",
      score,
      suggestedRating: 3,
      suggestedLabel: "Good",
      matchedTarget,
      matchMethod: isExact ? "exact" : "lexical",
      matchedSource,
      ...(reason ? { reason } : {}),
    };
  }

  if (score >= ALMOST_SCORE_THRESHOLD) {
    return {
      verdict: "almost",
      score,
      suggestedRating: 2,
      suggestedLabel: "Hard",
      matchedTarget,
      matchMethod: "lexical",
      matchedSource,
      ...(reason ? { reason } : {}),
    };
  }

  return {
    verdict: "wrong",
    score,
    suggestedRating: 1,
    suggestedLabel: "Again",
    matchedTarget,
    matchMethod: "lexical",
    matchedSource,
  };
}

export function gradeTypedAnswer(
  userInput: string,
  targetMeaning: string,
  context?: MeaningGradeContext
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
      matchedSource: "meaning",
    };
  }

  // Primary evaluation (whole input + safe multi-fragment handling)
  let primary = scoreSingleAgainstCandidates(normInput, candidates);

  if (!primary.isExact) {
    const fragments = splitOutsideParentheses(userInput)
      .map((f) => normalizeText(f))
      .filter(Boolean);

    if (fragments.length >= 2) {
      const fragScores = fragments.map((f) =>
        scoreSingleAgainstCandidates(f, candidates)
      );
      const allStrong = fragScores.every((r) => r.score >= 0.75);
      if (allStrong) {
        const bestFrag = fragScores.reduce((a, b) =>
          b.score > a.score ? b : a
        );
        if (bestFrag.score > primary.score) {
          primary = bestFrag;
        }
      } else {
        const avg =
          fragScores.reduce((sum, r) => sum + r.score, 0) / fragScores.length;
        const combined = avg * 0.9;
        if (combined > primary.score) {
          const bestFrag = fragScores.reduce((a, b) =>
            b.score > a.score ? b : a
          );
          primary = {
            score: combined,
            matchedTarget: bestFrag.matchedTarget,
            isExact: false,
          };
        }
      }
    }
  }

  if (primary.score >= CORRECT_SCORE_THRESHOLD) {
    return buildResultFromScore({
      score: primary.score,
      matchedTarget: primary.matchedTarget,
      isExact: primary.isExact,
      matchedSource: "meaning",
    });
  }

  // Supplementary evaluation (nuance / notes / contextSentence) when primary < 0.82
  const inputContentTokens = getContentTokens(normInput);
  if (normInput.length >= 4 && inputContentTokens.length > 0) {
    const supplementary = extractSupplementaryCandidates(targetMeaning, context);
    let bestSupp: {
      score: number;
      target: string;
      source: Exclude<AnswerMatchSource, "meaning">;
      tier: "strong" | "weak";
    } | null = null;

    for (const cand of supplementary) {
      let score = 0;
      if (cand.tier === "strong") {
        const res = scoreSingleAgainstCandidates(normInput, [cand.text]);
        score =
          res.score >= CORRECT_SCORE_THRESHOLD
            ? Math.min(STRONG_SUPPLEMENTARY_CAP, res.score)
            : Math.min(0.78, res.score);
      } else {
        score = scoreWeakSupplementary(normInput, cand.text);
      }

      if (score > 0 && (!bestSupp || score > bestSupp.score)) {
        bestSupp = {
          score,
          target: cand.text,
          source: cand.source,
          tier: cand.tier,
        };
      }
    }

    if (bestSupp && bestSupp.score > primary.score) {
      const sourceReason =
        bestSupp.source === "context"
          ? bestSupp.tier === "strong"
            ? "Cocok dengan terjemahan contoh kalimat"
            : "Frasa terkait ditemukan di contoh kalimat"
          : bestSupp.source === "nuance"
            ? "Sesuai dengan catatan nuansa kartu"
            : bestSupp.tier === "strong"
              ? "Cocok dengan catatan/kolokasi kartu"
              : "Terkait dengan isi catatan kartu";

      return buildResultFromScore({
        score: bestSupp.score,
        matchedTarget: bestSupp.target,
        matchedSource: bestSupp.source,
        reason: sourceReason,
      });
    }
  }

  return buildResultFromScore({
    score: primary.score,
    matchedTarget: primary.matchedTarget,
    isExact: primary.isExact,
    matchedSource: "meaning",
  });
}
