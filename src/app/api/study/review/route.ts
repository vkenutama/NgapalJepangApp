import { NextRequest, NextResponse } from "next/server";
import { Rating, type Grade } from "ts-fsrs";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { computeFsrsNext } from "@/lib/fsrs";
import { parseNoteConfig } from "@/lib/card-config";
import {
  parseDeckCardTemplate,
  resolveStudyFieldRoles,
} from "@/lib/deck-field-layout";
import { parseFieldsJson } from "@/lib/types";
import {
  computeSystemJudgment,
  getApplicableCoreSkills,
  parseCardSkillStats,
  serializeCardSkillStats,
  type ChallengeType,
  type SystemJudgmentResult,
} from "@/lib/mastery-judge";

const VALID_GRADES = new Set<number>([
  Rating.Again,
  Rating.Hard,
  Rating.Good,
  Rating.Easy,
]);
const VALID_CHALLENGES = new Set<ChallengeType>([
  "quiz_meaning",
  "type_reading",
  "quiz_setsuzoku",
  "type_meaning",
  "cloze_context",
  "produce_japanese",
  "speak_japanese",
]);

export async function POST(req: NextRequest) {
  try {
    await ensureDefaults();
    const body = await req.json();
    const cardId = String(body.cardId ?? "");
    const mode = String(body.mode ?? "fsrs");
    const isSessionRetry = Boolean(body.isSessionRetry);
    const applyFsrs = isSessionRetry ? false : body.applyFsrs !== false; // default true unless retrying in-session
    const systemJudged = body.systemJudged === true;
    const preserveRating = body.preserveRating === true;
    const telemetry = body.systemTelemetry as
      | {
          accuracyScore?: number;
          responseTimeMs?: number;
          peekedFurigana?: boolean;
          sprintMode?: boolean;
          challengeType?: ChallengeType;
        }
      | undefined;

    if (systemJudged) {
      const score = telemetry?.accuracyScore;
      const elapsed = telemetry?.responseTimeMs;
      if (
        !telemetry ||
        typeof score !== "number" ||
        !Number.isFinite(score) ||
        score < 0 ||
        score > 1 ||
        typeof elapsed !== "number" ||
        !Number.isFinite(elapsed) ||
        elapsed < 0 ||
        typeof telemetry.peekedFurigana !== "boolean" ||
        typeof telemetry.sprintMode !== "boolean" ||
        !VALID_CHALLENGES.has(telemetry.challengeType as ChallengeType)
      ) {
        return NextResponse.json(
          { error: "Data penilaian Smart Review tidak valid" },
          { status: 400 }
        );
      }
    }

    const [card, settings] = await Promise.all([
      prisma.card.findUnique({
        where: { id: cardId },
        include: {
          note: { include: { noteType: true } },
          deck: { select: { cardTemplateJson: true, maximumInterval: true } },
        },
      }),
      prisma.appSettings.findUnique({ where: { id: "default" } }),
    ]);
    if (!card) {
      return NextResponse.json({ error: "Card not found" }, { status: 404 });
    }
    if (!settings) {
      return NextResponse.json({ error: "Settings not found" }, { status: 500 });
    }

    let ratingNum = Number(body.rating);
    let judgment: SystemJudgmentResult | null = null;
    const responseTimeMs = Math.max(
      0,
      Math.round(Number(telemetry?.responseTimeMs ?? 0))
    );
    const peekedFurigana = Boolean(telemetry?.peekedFurigana);
    const challengeType = String(telemetry?.challengeType ?? "flip");
    const isSpeechChallenge = challengeType === "speak_japanese";
    const now = new Date();

    if (systemJudged && telemetry) {
      const fields = parseFieldsJson(card.note.fieldsJson);
      const template = parseDeckCardTemplate(card.deck.cardTemplateJson);
      const roles = resolveStudyFieldRoles(
        card.note.noteType,
        fields,
        template,
        parseNoteConfig(card.note.cardConfigJson)
      );
      const isReverse = card.direction === "reverse";
      const applicableSkills = getApplicableCoreSkills({
        fields,
        roles,
        reverse: isReverse,
      });
      const existingSkillStats = parseCardSkillStats(card.skillStatsJson, {
        masteryStage: card.masteryStage,
        masteryScore: card.masteryScore,
        readingHits: card.readingHits,
        recallHits: card.recallHits,
      });

      judgment = computeSystemJudgment({
        accuracyScore: Number(telemetry.accuracyScore ?? 0),
        responseTimeMs,
        peekedFurigana,
        sprintMode: Boolean(telemetry.sprintMode),
        masteryStage: card.masteryStage,
        masteryScore: card.masteryScore,
        challengeType: (telemetry.challengeType ??
          "type_meaning") as ChallengeType,
        isSessionRetry,
        skillStats: existingSkillStats,
        applicableSkills,
        nowIso: now.toISOString(),
      });
      if (!preserveRating) ratingNum = judgment.rating;
    }

    if (!cardId || !VALID_GRADES.has(ratingNum)) {
      return NextResponse.json(
        { error: "cardId dan rating (1-4) wajib valid" },
        { status: 400 }
      );
    }

    // Speech STT failures are non-destructive: do not penalize FSRS when browser mic/STT mishears
    const effectiveApplyFsrs =
      applyFsrs && !(systemJudged && isSpeechChallenge && ratingNum === 1);

    let updatedCard = card;

    const nextAvgResponseMs =
      responseTimeMs > 0
        ? card.avgResponseMs > 0
          ? Math.round((card.avgResponseMs * card.reps + responseTimeMs) / (card.reps + 1))
          : responseTimeMs
        : card.avgResponseMs;

    const reviewLogData = {
      cardId,
      mode,
      rating: ratingNum,
      fsrsApplied: effectiveApplyFsrs,
      stateBefore: card.state,
      scheduledDaysBefore: card.scheduledDays,
      stabilityBefore: card.stability,
      difficultyBefore: card.difficulty,
      responseTimeMs,
      peekedFurigana,
      challengeType,
      skillKey: judgment?.skillKey ?? null,
      accuracyScore:
        systemJudged && telemetry ? Number(telemetry.accuracyScore ?? 0) : null,
      isSessionRetry,
      systemJudged,
      reviewedAt: now,
    };

    let log;
    if (effectiveApplyFsrs || (judgment && !isSessionRetry)) {
      const fsrsPatch = effectiveApplyFsrs
        ? computeFsrsNext(
            card,
            ratingNum as Grade,
            card.deck.maximumInterval == null
              ? settings
              : { ...settings, maximumInterval: card.deck.maximumInterval },
            now
          )
        : {};

      const masteryPatch =
        judgment && !isSessionRetry
          ? {
              masteryScore: judgment.nextScore,
              masteryStage: judgment.nextStage,
              readingHits: card.readingHits + judgment.readingHitDelta,
              recallHits: card.recallHits + judgment.recallHitDelta,
              avgResponseMs: nextAvgResponseMs,
              skillStatsJson: serializeCardSkillStats(judgment.nextSkillStats),
            }
          : {};

      const [nextCard, createdLog] = await prisma.$transaction([
        prisma.card.update({
          where: { id: cardId },
          data: {
            ...fsrsPatch,
            ...masteryPatch,
          },
        }),
        prisma.reviewLog.create({
          data: reviewLogData,
        }),
      ]);
      updatedCard = { ...card, ...nextCard };
      log = createdLog;
    } else {
      log = await prisma.reviewLog.create({
        data: reviewLogData,
      });
    }

    return NextResponse.json({ card: updatedCard, log, judgment });
  } catch (err) {
    console.error("POST /api/study/review error:", err);
    return NextResponse.json(
      { error: "Failed to record review" },
      { status: 500 }
    );
  }
}
