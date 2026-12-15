import type { StudyFieldRoles } from "@/lib/deck-field-layout";
import { levenshtein } from "@/lib/answer-grader";
import { stripFurigana } from "@/lib/furigana";
import type { NoteFields } from "@/lib/types";
import {
  challengeToSkillKey,
  computeDerivedMastery,
  getApplicableCoreSkills,
  parseCardSkillStats,
  pickAdaptiveCoreSkill,
  type CardSkillStats,
  type ChallengeType,
  type CoreSkillKey,
  type SkillKey,
} from "@/lib/skill-mastery";

export {
  challengeToSkillKey,
  computeDerivedMastery,
  CORE_SKILL_KEYS,
  createEmptyCardSkillStats,
  createEmptySkillProgress,
  getApplicableCoreSkills,
  parseCardSkillStats,
  serializeCardSkillStats,
  SKILL_LABELS,
  type CardSkillStats,
  type ChallengeType,
  type CoreSkillKey,
  type SkillKey,
  type SkillProgress,
} from "@/lib/skill-mastery";

export interface SystemJudgmentInput {
  accuracyScore: number; // 0..1
  responseTimeMs: number;
  peekedFurigana: boolean;
  sprintMode: boolean;
  masteryStage: number;
  masteryScore: number;
  challengeType: ChallengeType;
  isSessionRetry?: boolean;
  skillStats?: CardSkillStats;
  applicableSkills?: CoreSkillKey[];
  nowIso?: string;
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
  skillKey: SkillKey;
  skillScoreBefore: number;
  skillScoreAfter: number;
  nextSkillStats: CardSkillStats;
  nonDestructiveSpeech?: boolean;
}

const ROMAJI_TABLE: [string, string][] = [
  ["ltsu", "っ"], ["xtu", "っ"], ["xtsu", "っ"],
  ["shya", "しゃ"], ["shyu", "しゅ"], ["shyo", "しょ"],
  ["chya", "ちゃ"], ["chyu", "ちゅ"], ["chyo", "ちょ"],
  ["sha", "しゃ"], ["shu", "しゅ"], ["sho", "しょ"],
  ["cha", "ちゃ"], ["chu", "ちゅ"], ["cho", "ちょ"],
  ["ja", "じゃ"], ["ju", "じゅ"], ["jo", "じょ"],
  ["jya", "じゃ"], ["jyu", "じゅ"], ["jyo", "じょ"],
  ["kya", "きゃ"], ["kyu", "きゅ"], ["kyo", "きょ"],
  ["gya", "ぎゃ"], ["gyu", "ぎゅ"], ["gyo", "ぎょ"],
  ["nya", "にゃ"], ["nyu", "にゅ"], ["nyo", "にょ"],
  ["hya", "ひゃ"], ["hyu", "ひゅ"], ["hyo", "ひょ"],
  ["bya", "びゃ"], ["byu", "びゅ"], ["byo", "びょ"],
  ["pya", "ぴゃ"], ["pyu", "ぴゅ"], ["pyo", "ぴょ"],
  ["mya", "みゃ"], ["myu", "みゅ"], ["myo", "みょ"],
  ["rya", "りゃ"], ["ryu", "りゅ"], ["ryo", "りょ"],
  ["fa", "ふぁ"], ["fi", "ふぃ"], ["fe", "ふぇ"], ["fo", "ふぉ"],
  ["va", "ゔぁ"], ["vi", "ゔぃ"], ["vu", "ゔ"], ["ve", "ゔぇ"], ["vo", "ゔぉ"],
  ["wi", "うぃ"], ["we", "うぇ"],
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
  ["xa", "ぁ"], ["xi", "ぃ"], ["xu", "ぅ"], ["xe", "ぇ"], ["xo", "ぉ"],
  ["la", "ぁ"], ["li", "ぃ"], ["lu", "ぅ"], ["le", "ぇ"], ["lo", "ぉ"],
  ["a", "あ"], ["i", "い"], ["u", "う"], ["e", "え"], ["o", "お"],
];

export function toHiragana(input: string): string {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/[\u30A1-\u30F6]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0x60)
    )
    .replace(/\s+/g, "");

  if (/^[\u3040-\u309Fー]+$/.test(s)) return s;

  let out = "";
  let i = 0;
  while (i < s.length) {
    if (s[i] === "n" && s[i + 1] === "n") {
      out += "ん";
      i += 2;
      continue;
    }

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

    if (s[i] === "-") {
      out += "ー";
      i++;
      continue;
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
  const strippedTargetReading = targetReading
    .replace(/\([^)]*\)/g, " ")
    .replace(/（[^）]*）/g, " ")
    .trim();
  const effectiveTargetReading = strippedTargetReading || targetReading;

  // Accept natural separators/spacing in typed answers (e.g. "aida, ma")
  // while comparing the actual kana sequence.
  const compactReading = (value: string) =>
    toHiragana(value).replace(/[\s\p{P}\p{S}]/gu, "");
  const normIn = compactReading(userInput);
  const targets = effectiveTargetReading
    .split(/[/／、,・\n]+/)
    .map((t) => compactReading(t))
    .filter(Boolean);
  const combinedTarget = compactReading(effectiveTargetReading);

  if (!normIn || targets.length === 0) {
    return {
      score: 0,
      normalizedInput: normIn,
      normalizedTarget: targets[0] ?? "",
    };
  }

  let bestScore = 0;
  let bestTarget = targets[0];

  for (const normTarget of targets) {
    if (normIn === normTarget) {
      return { score: 1, normalizedInput: normIn, normalizedTarget: normTarget };
    }
    const maxLen = Math.max(normIn.length, normTarget.length);
    const dist = levenshtein(normIn, normTarget);
    const sim = maxLen > 0 ? Math.max(0, 1 - dist / maxLen) : 0;
    const calibrated =
      sim >= 0.72 || (dist === 1 && normTarget.length >= 4)
        ? Math.max(0.65, sim * 0.8)
        : sim * 0.55;

    if (calibrated > bestScore) {
      bestScore = calibrated;
      bestTarget = normTarget;
    }
  }

  // Some cards use separators to show a combined reading or reading parts.
  // Accept the full sequence too, without removing individual alternatives.
  if (normIn === combinedTarget) {
    return { score: 1, normalizedInput: normIn, normalizedTarget: combinedTarget };
  }

  return {
    score: bestScore,
    normalizedInput: normIn,
    normalizedTarget: bestTarget,
  };
}

export interface ClozePrompt {
  maskedSentence: string;
  targetWord: string;
}

const JAPANESE_CHAR_RE = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF]/;

function buildClozeCandidates(rawTarget: string): string[] {
  const candidates: string[] = [rawTarget];
  if (rawTarget.endsWith("する") && rawTarget.length >= 3) {
    candidates.push(rawTarget.slice(0, -2));
  }
  const lastChar = rawTarget[rawTarget.length - 1];
  const VERB_ENDINGS = "うくぐすつぬぶむる";
  if (rawTarget.length >= 2 && (VERB_ENDINGS.includes(lastChar) || lastChar === "い")) {
    const stem = rawTarget.slice(0, -1);
    if (stem.length >= 2 || /[\u4E00-\u9FFF]/.test(stem)) {
      candidates.push(stem);
    }
  }
  return Array.from(new Set(candidates));
}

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

  const candidates = buildClozeCandidates(rawTarget);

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
  const cleanIn = stripFurigana(userInput)
    .replace(/[\s\p{P}\p{S}]+/gu, "")
    .trim();
  const cleanWord = stripFurigana(targetWord)
    .replace(/^[〜～~\s]+|[〜～~\s]+$/g, "")
    .replace(/[\s\p{P}\p{S}]+/gu, "")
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
  skillStats?: CardSkillStats;
  nowMs?: number;
}

export interface ChallengeSelection {
  challenge: ChallengeType;
  targetSkill: SkillKey;
  reason: string;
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

export function selectNextChallengeDetailed(
  masteryStage: number,
  noteTypeKind: string,
  fields: NoteFields,
  frontText?: string,
  roles?: Partial<StudyFieldRoles>,
  options?: SelectChallengeOptions
): ChallengeSelection {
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
    ? (roles?.frontField ? (fields[roles.frontField] ?? "") : wordVal)
    : wordVal;

  const hasKanjiReading =
    Boolean(readingVal.trim()) &&
    /[\u4E00-\u9FFF]/.test(targetJapanese) &&
    Boolean(targetJapanese.trim());
  const hasSetsuzoku =
    (noteTypeKind === "bunpou" || Boolean(roles?.setsuzokuField)) &&
    Boolean(setsuzokuVal.trim());
  const hasCloze = Boolean(
    buildClozePrompt(fields, options?.reverse ? targetJapanese : frontText, roles)
  );

  if (
    options?.enableSpeech &&
    masteryStage >= 1 &&
    (options.reps ?? 0) % 4 === 1 &&
    (targetJapanese.trim() || readingVal.trim())
  ) {
    return {
      challenge: "speak_japanese",
      targetSkill: "speech",
      reason: "Latihan pelafalan berkala",
    };
  }

  const stats = options?.skillStats;
  const noSkillHistory =
    !stats ||
    (stats.recognition.attempts === 0 &&
      stats.reading.attempts === 0 &&
      stats.recall.attempts === 0 &&
      stats.production.attempts === 0);
  if (masteryStage <= 0 && noSkillHistory) {
    return {
      challenge: "quiz_meaning",
      targetSkill: "recognition",
      reason: "Pengenalan awal arti",
    };
  }

  if (stats) {
    const applicable = getApplicableCoreSkills({
      fields,
      frontText,
      roles,
      reverse: options?.reverse,
    });
    if (stats.recognition.score < 40 && stats.recognition.attempts === 0) {
      return {
        challenge: "quiz_meaning",
        targetSkill: "recognition",
        reason: "Bangun pengenalan arti",
      };
    }

    const { skill: chosenSkill, reason } = pickAdaptiveCoreSkill(
      stats,
      applicable,
      options?.nowMs
    );

    if (chosenSkill === "reading" && hasKanjiReading) {
      return { challenge: "type_reading", targetSkill: "reading", reason };
    }
    if (chosenSkill === "recall") {
      return {
        challenge: options?.reverse ? "produce_japanese" : "type_meaning",
        targetSkill: options?.reverse ? "production" : "recall",
        reason,
      };
    }
    if (chosenSkill === "production") {
      if (hasCloze && (stats.production.attempts % 2 === 0 || stats.production.score >= 50)) {
        return { challenge: "cloze_context", targetSkill: "production", reason };
      }
      if (targetJapanese.trim() || readingVal.trim()) {
        return { challenge: "produce_japanese", targetSkill: "production", reason };
      }
      return { challenge: "type_meaning", targetSkill: "recall", reason };
    }
    if (hasSetsuzoku && stats.recognition.attempts > 0) {
      return { challenge: "quiz_setsuzoku", targetSkill: "recognition", reason };
    }
    return { challenge: "quiz_meaning", targetSkill: "recognition", reason };
  }

  if (masteryStage === 1) {
    if (hasKanjiReading) return { challenge: "type_reading", targetSkill: "reading", reason: "Latih bacaan kanji" };
    if (options?.reverse) return { challenge: "produce_japanese", targetSkill: "production", reason: "Latih produksi Jepang" };
    if (hasSetsuzoku) return { challenge: "quiz_setsuzoku", targetSkill: "recognition", reason: "Latih koneksi bunpou" };
    return { challenge: "type_meaning", targetSkill: "recall", reason: "Latih ingat arti" };
  }
  if (masteryStage === 2) {
    return options?.reverse
      ? { challenge: "produce_japanese", targetSkill: "production", reason: "Latih produksi Jepang" }
      : { challenge: "type_meaning", targetSkill: "recall", reason: "Latih ingat arti" };
  }
  if (hasCloze) return { challenge: "cloze_context", targetSkill: "production", reason: "Uji konteks kalimat" };
  if (readingVal.trim() || wordVal.trim()) return { challenge: "produce_japanese", targetSkill: "production", reason: "Uji produksi Jepang" };
  return { challenge: "type_meaning", targetSkill: "recall", reason: "Uji ingat arti" };
}

export function selectNextChallenge(
  masteryStage: number,
  noteTypeKind: string,
  fields: NoteFields,
  frontText?: string,
  roles?: Partial<StudyFieldRoles>,
  options?: SelectChallengeOptions
): ChallengeType {
  return selectNextChallengeDetailed(
    masteryStage,
    noteTypeKind,
    fields,
    frontText,
    roles,
    options
  ).challenge;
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
    isSessionRetry = false,
    applicableSkills,
    nowIso = new Date().toISOString(),
  } = input;

  const skillKey = challengeToSkillKey(challengeType);
  const currentStats: CardSkillStats = input.skillStats
    ? {
        version: 1,
        recognition: { ...input.skillStats.recognition },
        reading: { ...input.skillStats.reading },
        recall: { ...input.skillStats.recall },
        production: { ...input.skillStats.production },
        speech: { ...input.skillStats.speech },
      }
    : parseCardSkillStats(null, { masteryStage, masteryScore });

  const prevSkill = currentStats[skillKey];
  const skillScoreBefore = prevSkill.score;

  const isMultipleChoice =
    challengeType === "quiz_meaning" || challengeType === "quiz_setsuzoku";
  const isSpeech = challengeType === "speak_japanese";
  const isRecallChallenge =
    challengeType === "type_meaning" ||
    challengeType === "cloze_context" ||
    challengeType === "produce_japanese" ||
    challengeType === "speak_japanese";

  let rating: 1 | 2 | 3 | 4;
  let ratingLabel: "Again" | "Hard" | "Good" | "Easy";
  let verdict: SystemJudgmentResult["verdict"];
  let reason: string;
  let skillDelta = 0;
  let readingHitDelta = 0;
  let recallHitDelta = 0;

  if (accuracyScore < 0.45) {
    rating = 1;
    ratingLabel = "Again";
    verdict = "wrong";
    skillDelta = -25;
    reason = isSpeech
      ? "Transkrip suara belum cocok → coba lagi atau lewati tanpa penalti FSRS."
      : "Jawaban belum tepat → akan diulang otomatis dalam sesi ini (Again).";
  } else if (accuracyScore < 0.82) {
    rating = 2;
    ratingLabel = "Hard";
    verdict = "almost";
    skillDelta = 6;
    reason = "Hampir benar, namun masih kurang tepat → Hard.";
  } else if (peekedFurigana) {
    rating = 2;
    ratingLabel = "Hard";
    verdict = "peeked";
    skillDelta = 5;
    reason =
      "Jawaban benar, tetapi menggunakan hint bacaan → dibatasi ke Hard.";
  } else if (sprintMode && responseTimeMs > 10000) {
    rating = 2;
    ratingLabel = "Hard";
    verdict = "slow_sprint";
    skillDelta = 8;
    reason = `Benar dalam ${(responseTimeMs / 1000).toFixed(1)} dtk (melebihi batas Sprint 10 dtk) → Hard.`;
  } else if (
    !isMultipleChoice &&
    accuracyScore >= 0.92 &&
    responseTimeMs > 0 &&
    responseTimeMs <= 4000
  ) {
    rating = 4;
    ratingLabel = "Easy";
    verdict = "mastered_fast";
    skillDelta = 30;
    if (challengeType === "type_reading") readingHitDelta = 1;
    if (isRecallChallenge) recallHitDelta = 1;
    reason = `Tepat & cepat (${(responseTimeMs / 1000).toFixed(1)} dtk) → Easy!`;
  } else {
    rating = 3;
    ratingLabel = "Good";
    verdict = "passed";
    skillDelta = isMultipleChoice ? 25 : 28;
    if (challengeType === "type_reading") readingHitDelta = 1;
    if (isRecallChallenge) recallHitDelta = 1;
    reason = isMultipleChoice
      ? "Pengenalan tepat → Good! (Easy hanya untuk recall/produksi aktif)"
      : "Jawaban akurat → Good!";
  }

  if (isSessionRetry) {
    if (rating >= 3) {
      reason =
        "Berhasil diulang dalam sesi ini (penguasaan akan naik pada review terjadwal berikutnya).";
    }
    return {
      rating,
      ratingLabel,
      verdict,
      reason,
      nextStage: masteryStage,
      nextScore: masteryScore,
      masteryDelta: 0,
      readingHitDelta: 0,
      recallHitDelta: 0,
      shouldRequeue: rating === 1,
      skillKey,
      skillScoreBefore,
      skillScoreAfter: skillScoreBefore,
      nextSkillStats: currentStats,
      nonDestructiveSpeech: isSpeech,
    };
  }

  const passed = rating >= 3;
  const nextSkillScore = Math.max(0, Math.min(100, prevSkill.score + skillDelta));
  currentStats[skillKey] = {
    attempts: prevSkill.attempts + 1,
    correct: prevSkill.correct + (passed ? 1 : 0),
    streak: passed ? prevSkill.streak + 1 : 0,
    score: nextSkillScore,
    lastTestedAt: nowIso,
  };

  let nextScore = masteryScore;
  let nextStage = masteryStage;
  if (!isSpeech) {
    const derived = computeDerivedMastery(currentStats, applicableSkills);
    nextScore = derived.masteryScore;
    nextStage = derived.masteryStage;
  }

  return {
    rating,
    ratingLabel,
    verdict,
    reason,
    nextStage,
    nextScore,
    masteryDelta: nextScore - masteryScore,
    readingHitDelta,
    recallHitDelta,
    shouldRequeue: rating === 1 && !isSpeech,
    skillKey,
    skillScoreBefore,
    skillScoreAfter: nextSkillScore,
    nextSkillStats: currentStats,
    nonDestructiveSpeech: isSpeech,
  };
}
