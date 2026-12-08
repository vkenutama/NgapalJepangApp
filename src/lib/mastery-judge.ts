import type { NoteFields } from "@/lib/types";

export type ChallengeType =
  | "quiz_meaning"
  | "type_reading"
  | "quiz_setsuzoku"
  | "type_meaning";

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

export function selectNextChallenge(
  masteryStage: number,
  noteTypeKind: string,
  fields: NoteFields
): ChallengeType {
  if (masteryStage <= 0) {
    return "quiz_meaning";
  }

  if (masteryStage === 1) {
    const hasKanji = /[\u4E00-\u9FFF]/.test(fields.word ?? "");
    if (noteTypeKind === "kotoba" && fields.reading && hasKanji) {
      return "type_reading";
    }
    if (noteTypeKind === "bunpou" && fields.setsuzoku) {
      return "quiz_setsuzoku";
    }
    return "type_meaning";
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

  if (accuracyScore < 0.52) {
    rating = 1;
    ratingLabel = "Again";
    verdict = "wrong";
    masteryDelta = -25;
    nextStage = Math.max(0, masteryStage - 1);
    reason = "Jawaban belum tepat → diulang lagi (Again).";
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
      "Jawaban benar, tetapi Anda mengintip furigana/hint → dibatasi ke Hard.";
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
    if (challengeType === "type_meaning") recallHitDelta = 1;
    reason = `Tepat & cepat (${(responseTimeMs / 1000).toFixed(1)} dtk) tanpa intip → Easy!`;
  } else {
    rating = 3;
    ratingLabel = "Good";
    verdict = "passed";
    masteryDelta = 20;
    nextStage = Math.min(3, masteryStage + 1);
    if (challengeType === "type_reading") readingHitDelta = 1;
    if (challengeType === "type_meaning") recallHitDelta = 1;
    reason = "Jawaban akurat tanpa intip furigana → Good!";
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
  };
}
