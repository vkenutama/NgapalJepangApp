import type { StudyFieldRoles } from "@/lib/deck-field-layout";
import type { NoteFields } from "@/lib/types";

export type ChallengeType =
  | "quiz_meaning"
  | "type_reading"
  | "quiz_setsuzoku"
  | "type_meaning"
  | "cloze_context"
  | "produce_japanese"
  | "speak_japanese";

export type SkillKey =
  | "recognition"
  | "reading"
  | "recall"
  | "production"
  | "speech";

export type CoreSkillKey = "recognition" | "reading" | "recall" | "production";

export interface SkillProgress {
  attempts: number;
  correct: number;
  streak: number;
  score: number; // 0..100
  lastTestedAt: string | null;
}

export interface CardSkillStats {
  version: 1;
  recognition: SkillProgress;
  reading: SkillProgress;
  recall: SkillProgress;
  production: SkillProgress;
  speech: SkillProgress;
}

export const CORE_SKILL_KEYS: readonly CoreSkillKey[] = [
  "recognition",
  "reading",
  "recall",
  "production",
] as const;

export const SKILL_LABELS: Record<SkillKey, string> = {
  recognition: "Pengenalan Arti",
  reading: "Bacaan Kanji",
  recall: "Ingat Arti",
  production: "Produksi & Konteks",
  speech: "Latihan Bicara",
};

export function createEmptySkillProgress(): SkillProgress {
  return { attempts: 0, correct: 0, streak: 0, score: 0, lastTestedAt: null };
}

export function createEmptyCardSkillStats(): CardSkillStats {
  return {
    version: 1,
    recognition: createEmptySkillProgress(),
    reading: createEmptySkillProgress(),
    recall: createEmptySkillProgress(),
    production: createEmptySkillProgress(),
    speech: createEmptySkillProgress(),
  };
}

function sanitizeSkillProgress(raw: unknown): SkillProgress {
  if (!raw || typeof raw !== "object") return createEmptySkillProgress();
  const obj = raw as Record<string, unknown>;
  const attempts = Math.max(0, Math.round(Number(obj.attempts) || 0));
  const correct = Math.min(attempts, Math.max(0, Math.round(Number(obj.correct) || 0)));
  const streak = Math.max(0, Math.round(Number(obj.streak) || 0));
  const score = Math.max(0, Math.min(100, Math.round(Number(obj.score) || 0)));
  const lastTestedAt =
    typeof obj.lastTestedAt === "string" && obj.lastTestedAt.trim()
      ? obj.lastTestedAt
      : null;
  return { attempts, correct, streak, score, lastTestedAt };
}

export function parseCardSkillStats(
  json: string | null | undefined,
  legacy?: {
    masteryStage?: number;
    masteryScore?: number;
    readingHits?: number;
    recallHits?: number;
  }
): CardSkillStats {
  if (json && json.trim()) {
    try {
      const parsed = JSON.parse(json) as Record<string, unknown>;
      return {
        version: 1,
        recognition: sanitizeSkillProgress(parsed.recognition),
        reading: sanitizeSkillProgress(parsed.reading),
        recall: sanitizeSkillProgress(parsed.recall),
        production: sanitizeSkillProgress(parsed.production),
        speech: sanitizeSkillProgress(parsed.speech),
      };
    } catch {
      // Fall through to legacy bootstrap
    }
  }

  const stats = createEmptyCardSkillStats();
  const stage = Math.max(0, Math.min(3, legacy?.masteryStage ?? 0));
  const score = Math.max(0, Math.min(100, legacy?.masteryScore ?? 0));
  const readingHits = Math.max(0, legacy?.readingHits ?? 0);
  const recallHits = Math.max(0, legacy?.recallHits ?? 0);

  if (stage >= 1 || score > 0) {
    stats.recognition = {
      attempts: Math.max(1, stage),
      correct: Math.max(1, stage),
      streak: 1,
      score: Math.min(100, Math.max(score, stage >= 1 ? 60 : 0)),
      lastTestedAt: null,
    };
  }
  if (readingHits > 0) {
    stats.reading = {
      attempts: readingHits,
      correct: readingHits,
      streak: Math.min(3, readingHits),
      score: Math.min(100, readingHits * 35),
      lastTestedAt: null,
    };
  }
  if (recallHits > 0) {
    stats.recall = {
      attempts: recallHits,
      correct: recallHits,
      streak: Math.min(3, recallHits),
      score: Math.min(100, recallHits * 35),
      lastTestedAt: null,
    };
  }
  if (stage >= 3 && score >= 75) {
    stats.production = {
      attempts: 1,
      correct: 1,
      streak: 1,
      score: Math.min(80, score),
      lastTestedAt: null,
    };
  }
  return stats;
}

export function serializeCardSkillStats(stats: CardSkillStats): string {
  return JSON.stringify(stats);
}


export function challengeToSkillKey(challengeType: ChallengeType): SkillKey {
  switch (challengeType) {
    case "quiz_meaning":
    case "quiz_setsuzoku":
      return "recognition";
    case "type_reading":
      return "reading";
    case "type_meaning":
      return "recall";
    case "cloze_context":
    case "produce_japanese":
      return "production";
    case "speak_japanese":
      return "speech";
  }
}

export function getApplicableCoreSkills(params: {
  fields: NoteFields;
  frontText?: string;
  roles?: Partial<StudyFieldRoles>;
  reverse?: boolean;
}): CoreSkillKey[] {
  const { fields, frontText, roles, reverse } = params;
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
  const targetJapanese = reverse
    ? (roles?.frontField ? (fields[roles.frontField] ?? "") : wordVal)
    : wordVal;

  const hasKanji = /[\u4E00-\u9FFF]/.test(targetJapanese);
  const skills: CoreSkillKey[] = ["recognition"];
  if (readingVal.trim() && hasKanji && targetJapanese.trim()) {
    skills.push("reading");
  }
  if (!reverse) {
    skills.push("recall");
  }
  if (targetJapanese.trim() || readingVal.trim()) {
    skills.push("production");
  }
  return skills;
}

export function pickAdaptiveCoreSkill(
  stats: CardSkillStats,
  applicable: CoreSkillKey[],
  nowMs: number = Date.now()
): { skill: CoreSkillKey; reason: string } {
  const DAY_MS = 24 * 60 * 60 * 1000;
  let chosenSkill: CoreSkillKey = applicable[0] ?? "recognition";
  let highestPriority = -Infinity;

  for (const skill of applicable) {
    const sp = stats[skill];
    const weakness = 100 - sp.score;
    const untestedBonus = sp.attempts === 0 ? 18 : 0;
    const daysSince = sp.lastTestedAt
      ? Math.min(30, Math.max(0, (nowMs - new Date(sp.lastTestedAt).getTime()) / DAY_MS))
      : 10;
    const stalenessBonus = daysSince * 1.2;
    const recognitionDampener = skill === "recognition" && sp.score >= 60 ? -25 : 0;
    const priority = weakness + untestedBonus + stalenessBonus + recognitionDampener;
    if (priority > highestPriority) {
      highestPriority = priority;
      chosenSkill = skill;
    }
  }

  const chosenScore = stats[chosenSkill].score;
  const reason =
    chosenScore >= 75
      ? `Verifikasi: ${SKILL_LABELS[chosenSkill]}`
      : `Fokus lemah: ${SKILL_LABELS[chosenSkill]} (${chosenScore}%)`;
  return { skill: chosenSkill, reason };
}

export function computeDerivedMastery(
  stats: CardSkillStats,
  applicableSkills: CoreSkillKey[] = ["recognition", "recall", "production"]
): { masteryScore: number; masteryStage: number } {
  const keys =
    applicableSkills.length > 0
      ? applicableSkills
      : (["recognition", "recall", "production"] as CoreSkillKey[]);

  const scores = keys.map((k) => stats[k].score);
  const avg = Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length);
  const minScore = Math.min(...scores);
  const allTested = keys.every((k) => stats[k].attempts > 0);
  const anyTested = keys.some((k) => stats[k].attempts > 0);

  let stage = 0;
  if (!anyTested) {
    stage = 0;
  } else if (allTested && minScore >= 65 && avg >= 80) {
    stage = 3;
  } else if (avg >= 45 || keys.filter((k) => stats[k].score >= 50).length >= 2) {
    stage = 2;
  } else if (stats.recognition.score >= 30 || avg >= 20) {
    stage = 1;
  }

  return {
    masteryScore: Math.max(0, Math.min(100, avg)),
    masteryStage: stage,
  };
}
