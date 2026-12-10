import type { StudyFieldRoles } from "@/lib/deck-field-layout";
import { stripFurigana } from "@/lib/furigana";
import type { NoteFields } from "@/lib/types";

export type ChallengeType =
  | "quiz_meaning"
  | "type_reading"
  | "quiz_setsuzoku"
  | "type_meaning"
  | "cloze_context"
  | "produce_japanese"
  | "speak_japanese";

export interface SystemJudgmentInput {
  accuracyScore: number; // 0..1
  responseTimeMs: number;
  peekedFurigana: boolean;
  sprintMode: boolean;
  masteryStage: number;
  masteryScore: number;
  challengeType: ChallengeType;
}

export interface SystemJudgmentResult {
  rating: 1 | 2 | 3 | 4;
  ratingLabel: "Again" | "Hard" | "Good" | "Easy";
  verdict: "wrong" | "almost" | "peeked" | "slow_sprint" | "passed" | "mastered_fast";
  reason: string;
  nextStage: number;
  nextScore: number;
  masteryDelta: number;
  readingHitDelta: number;
  recallHitDelta: number;
  shouldRequeue: boolean;
}

const ROMAJI_TABLE: [string, string][] = [
  ["shya", "しゃ"], ["shyu", "しゅ"], ["shyo", "しょ"],
  ["sha", "しゃ"], ["shu", "しゅ"], ["sho", "しょ"],
  ["cha", "ちゃ"], ["chu", "ちゅ"], ["cho", "ちょ"],
  ["ja", "じゃ"], ["ju", "じゅ"], ["jo", "じょ"],
  ["kya", "きゃ"], ["kyu", "きゅ"], ["kyo", "きょ"],
  ["gya", "ぎゃ"], ["gyu", "ぎゅ"], ["gyo", "ぎょ"],
  ["nya", "にゃ"], ["nyu", "にゅ"], ["nyo", "にょ"],
  ["hya", "ひゃ"], ["hyu", "ひゅ"], ["hyo", "ひょ"],
  ["bya", "びゃ"], ["byu", "びゅ"], ["byo", "びょ"],
  ["pya", "ぴゃ"], ["pyu", "ぴゅ"], ["pyo", "ぴょ"],
  ["mya", "みゃ"], ["myu", "みゅ"], ["myo", "みょ"],
  ["rya", "りゃ"], ["ryu", "りゅ"], ["ryo", "りょ"],
  ["shi", "し"], ["chi", "ち"], ["tsu", "つ"], ["fu", "ふ"],
  ["ka", "か"], ["ki", "き"], ["ku", "く"], ["ke", "け"], ["ko", "こ"],
  ["ga", "が"], ["gi", "ぎ"], ["gu", "ぐ"], ["ge", "げ"], ["go", "ご"],
  ["sa", "さ"], ["si", "し"], ["su", "す"], ["se", "せ"], ["so", "そ"],
  ["za", "ざ"], ["ji", "じ"], ["zi", "じ"], ["zu", "ず"], ["ze", "ぜ"], ["zo", "ぞ"],
  ["ta", "た"], ["ti", "ち"], ["tu", "つ"], ["te", "て"], ["to", "と"],
  ["da", "だ"], ["di", "ぢ"], ["du", "づ"], ["de", "で"], ["do", "ど"],
  ["na", "な"], ["ni", "に"], ["nu", "ぬ"], ["ne", "ね"], ["no", "の"],
  ["ha", "は"], ["hi", "ひ"], ["hu", "ふ"], ["he", "へ"], ["ho", "ほ"],
  ["ba", "ば"], ["bi", "び"], ["bu", "ぶ"], ["be", "べ"], ["bo", "ぼ"],
  ["pa", "ぱ"], ["pi", "ぴ"], ["pu", "ぷ"], ["pe", "ぺ"], ["po", "ぽ"],
  ["ma", "ま"], ["mi", "み"], ["mu", "む"], ["me", "め"], ["mo", "も"],
  ["ya", "や"], ["yu", "ゆ"], ["yo", "よ"],
  ["ra", "ら"], ["ri", "り"], ["ru", "る"], ["re", "れ"], ["ro", "ろ"],
  ["wa", "わ"], ["wo", "を"],
  ["a", "あ"], ["i", "い"], ["u", "う"], ["e", "え"], ["o", "お"],
];

export function toHiragana(input: string): string {
  // Convert katakana to hiragana first
  let s = input
    .trim()
    .toLowerCase()
    .replace(/[\u30A1-\u30F6]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0x60)
    )
    .replace(/\s+/g, "");

  // If pure kana already, return directly
  if (/^[\u3040-\u309Fー]+$/.test(s)) return s;

  // Convert romaji (including double consonants -> っ and n -> ん)
  let out = "";
  let i = 0;
  while (i < s.length) {
    if (
      i + 1 < s.length &&
      s[i] === s[i + 1] &&
      /[bcdfghjklmpqrstvwxyz]/.test(s[i]) &&
      s[i] !== "n"
    ) {
      out += "っ";
      i++;
      continue;
    }

    let matched = false;
    for (const [rom, kana] of ROMAJI_TABLE) {
      if (s.startsWith(rom, i)) {
        out += kana;
        i += rom.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    if (s[i] === "n") {
      if (i + 1 === s.length || s[i + 1] === "'" || !/[aiueoy]/.test(s[i + 1])) {
        out += "ん";
        i += s[i + 1] === "'" ? 2 : 1;
        continue;
      }
    }

    out += s[i];
    i++;
  }
  return out;
}

export function gradeReadingAnswer(
  userInput: string,
  targetReading: string
): { score: number; normalizedInput: string; normalizedTarget: string } {
  const normIn = toHiragana(userInput);
  const normTarget = toHiragana(targetReading);
  if (!normIn || !normTarget) {
    return { score: 0, normalizedInput: normIn, normalizedTarget: normTarget };
  }
  if (normIn === normTarget) {
    return { score: 1, normalizedInput: normIn, normalizedTarget: normTarget };
  }
  // Partial match check for slight kana typos
  let same = 0;
  const maxLen = Math.max(normIn.length, normTarget.length);
  for (let i = 0; i < Math.min(normIn.length, normTarget.length); i++) {
    if (normIn[i] === normTarget[i]) same++;
  }
  const ratio = maxLen > 0 ? same / maxLen : 0;
  return {
    score: ratio >= 0.7 ? 0.65 : ratio * 0.5,
    normalizedInput: normIn,
    normalizedTarget: normTarget,
  };
}

export interface ClozePrompt {
  maskedSentence: string;
  targetWord: string;
}

const JAPANESE_CHAR_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;

export function buildClozePrompt(
  fields: NoteFields,
  frontText?: string,
  roles?: Partial<StudyFieldRoles>
): ClozePrompt | null {
  const source = (
    roles?.contextField !== undefined
      ? roles.contextField
        ? (fields[roles.contextField] ?? "")
        : ""
      : fields.contextSentence || fields.examples || ""
  ).trim();
  const rawTarget = stripFurigana(
    frontText ||
      (roles?.frontField ? fields[roles.frontField] : "") ||
      fields.word ||
      fields.pattern ||
      ""
  )
    .replace(/^[〜～~\s]+|[〜～~\s]+$/g, "")
    .trim();

  if (!source || !rawTarget) return null;

  const candidates = [rawTarget];
  if (rawTarget.endsWith("する") && rawTarget.length >= 3) {
    candidates.push(rawTarget.slice(0, -2));
  }

  const lines = source
    .split(/\r?\n/)
    .map((l) =>
      stripFurigana(l)
        .replace(/\*\*/g, "")
        .replace(/^\s*(?:例[:：]?|[①②③④⑤]|\d+[.)])\s*/, "")
        .trim()
    )
    .filter((l) => l.length > 0 && JAPANESE_CHAR_RE.test(l));

  for (const line of lines) {
    for (const cand of candidates) {
      if (!cand || !line.includes(cand)) continue;
      const maskedSentence = line.split(cand).join("＿＿＿");
      if (maskedSentence !== line && maskedSentence.replace(/＿＿＿/g, "").trim().length >= 3) {
        return { maskedSentence, targetWord: cand };
      }
    }
  }

  return null;
}

export function gradeJapaneseProduction(
  userInput: string,
  targetWord: string,
  targetReading?: string
): { score: number; normalizedInput: string; normalizedTarget: string } {
  const cleanIn = stripFurigana(userInput).replace(/\s+/g, "").trim();
  const cleanWord = stripFurigana(targetWord)
    .replace(/^[〜～~\s]+|[〜～~\s]+$/g, "")
    .replace(/\s+/g, "")
    .trim();

  if (!cleanIn) {
    return { score: 0, normalizedInput: "", normalizedTarget: cleanWord };
  }

  if (cleanWord && cleanIn === cleanWord) {
    return { score: 1, normalizedInput: cleanIn, normalizedTarget: cleanWord };
  }

  const readingRes = targetReading?.trim()
    ? gradeReadingAnswer(userInput, targetReading)
    : { score: 0, normalizedInput: toHiragana(userInput), normalizedTarget: "" };

  const wordAsKanaRes = cleanWord
    ? gradeReadingAnswer(userInput, cleanWord)
    : { score: 0, normalizedInput: toHiragana(userInput), normalizedTarget: "" };

  return readingRes.score >= wordAsKanaRes.score ? readingRes : wordAsKanaRes;
}

export interface SelectChallengeOptions {
  enableSpeech?: boolean;
  reps?: number;
  reverse?: boolean;
}

export function resolveChallengeForChoiceCount(
  challenge: ChallengeType,
  choiceCount: number,
  reverse: boolean
): ChallengeType {
  if (
    (challenge === "quiz_meaning" || challenge === "quiz_setsuzoku") &&
    choiceCount < 3
  ) {
    return reverse ? "produce_japanese" : "type_meaning";
  }
  return challenge;
}

export function selectNextChallenge(
  masteryStage: number,
  noteTypeKind: string,
  fields: NoteFields,
  frontText?: string,
  roles?: Partial<StudyFieldRoles>,
  options?: SelectChallengeOptions
): ChallengeType {
  if (masteryStage <= 0) {
    return "quiz_meaning";
  }

  const wordVal =
    frontText ||
    (roles?.frontField ? fields[roles.frontField] : "") ||
    fields.word ||
    fields.pattern ||
    "";
  const readingVal =
    roles?.readingField !== undefined
      ? roles.readingField
        ? (fields[roles.readingField] ?? "")
        : ""
      : (fields.reading ?? "");
  const setsuzokuVal =
    roles?.setsuzokuField !== undefined
      ? roles.setsuzokuField
        ? (fields[roles.setsuzokuField] ?? "")
        : ""
      : (fields.setsuzoku ?? "");
  const targetJapanese = options?.reverse
    ? (roles?.frontField ? fields[roles.frontField] ?? "" : wordVal)
    : wordVal;

  if (
    options?.enableSpeech &&
    masteryStage >= 1 &&
    (options.reps ?? 0) % 4 === 1 &&
    (targetJapanese.trim() || readingVal.trim())
  ) {
    return "speak_japanese";
  }

  if (masteryStage === 1) {
    const hasKanji = /[\u4E00-\u9FFF]/.test(targetJapanese);
    if (readingVal.trim() && hasKanji && targetJapanese.trim()) {
      return "type_reading";
    }
    if (options?.reverse) return "produce_japanese";
    if (
      (noteTypeKind === "bunpou" || Boolean(roles?.setsuzokuField)) &&
      setsuzokuVal.trim()
    ) {
      return "quiz_setsuzoku";
    }
    return "type_meaning";
  }

  if (masteryStage === 2) {
    return options?.reverse ? "produce_japanese" : "type_meaning";
  }

  if (buildClozePrompt(fields, options?.reverse ? targetJapanese : frontText, roles)) {
    return "cloze_context";
  }

  if (readingVal.trim() || wordVal.trim()) {
    return "produce_japanese";
  }

  return "type_meaning";
}

export function computeSystemJudgment(
  input: SystemJudgmentInput
): SystemJudgmentResult {
  const {
    accuracyScore,
    responseTimeMs,
    peekedFurigana,
    sprintMode,
    masteryStage,
    masteryScore,
    challengeType,
  } = input;

  let rating: 1 | 2 | 3 | 4;
  let ratingLabel: "Again" | "Hard" | "Good" | "Easy";
  let verdict: SystemJudgmentResult["verdict"];
  let reason: string;
  let masteryDelta: number;
  let nextStage = masteryStage;
  let readingHitDelta = 0;
  let recallHitDelta = 0;

  const isRecallChallenge =
    challengeType === "type_meaning" ||
    challengeType === "cloze_context" ||
    challengeType === "produce_japanese" ||
    challengeType === "speak_japanese";

  if (accuracyScore < 0.52) {
    rating = 1;
    ratingLabel = "Again";
    verdict = "wrong";
    masteryDelta = -25;
    nextStage = Math.max(0, masteryStage - 1);
    reason = "Jawaban belum tepat → akan diulang otomatis dalam sesi ini (Again).";
  } else if (accuracyScore < 0.82) {
    rating = 2;
    ratingLabel = "Hard";
    verdict = "almost";
    masteryDelta = 5;
    reason = "Hampir benar, namun masih kurang tepat → Hard.";
  } else if (peekedFurigana) {
    rating = 2;
    ratingLabel = "Hard";
    verdict = "peeked";
    masteryDelta = 5;
    reason =
      "Jawaban benar, tetapi menggunakan hint bacaan → dibatasi ke Hard.";
  } else if (sprintMode && responseTimeMs > 10000) {
    rating = 2;
    ratingLabel = "Hard";
    verdict = "slow_sprint";
    masteryDelta = 8;
    reason = `Benar dalam ${(responseTimeMs / 1000).toFixed(1)} dtk (melebihi batas Sprint 10 dtk) → Hard.`;
  } else if (
    accuracyScore >= 0.92 &&
    responseTimeMs > 0 &&
    responseTimeMs <= 4000
  ) {
    rating = 4;
    ratingLabel = "Easy";
    verdict = "mastered_fast";
    masteryDelta = 25;
    nextStage = Math.min(3, masteryStage + 1);
    if (challengeType === "type_reading") readingHitDelta = 1;
    if (isRecallChallenge) recallHitDelta = 1;
    reason = `Tepat & cepat (${(responseTimeMs / 1000).toFixed(1)} dtk) → Easy!`;
  } else {
    rating = 3;
    ratingLabel = "Good";
    verdict = "passed";
    masteryDelta = 20;
    nextStage = Math.min(3, masteryStage + 1);
    if (challengeType === "type_reading") readingHitDelta = 1;
    if (isRecallChallenge) recallHitDelta = 1;
    reason = "Jawaban akurat → Good!";
  }

  const nextScore = Math.max(0, Math.min(100, masteryScore + masteryDelta));

  return {
    rating,
    ratingLabel,
    verdict,
    reason,
    nextStage,
    nextScore,
    masteryDelta,
    readingHitDelta,
    recallHitDelta,
    shouldRequeue: rating === 1,
  };
}
