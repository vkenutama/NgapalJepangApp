import { NextRequest, NextResponse } from "next/server";
import { Rating, type Grade } from "ts-fsrs";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { computeFsrsNext } from "@/lib/fsrs";
import {
  computeSystemJudgment,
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
      prisma.card.findUnique({ where: { id: cardId } }),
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

    if (systemJudged && telemetry) {
      judgment = computeSystemJudgment({
        accuracyScore: Number(telemetry.accuracyScore ?? 0),
        responseTimeMs,
        peekedFurigana,
        sprintMode: Boolean(telemetry.sprintMode),
        masteryStage: card.masteryStage,
        masteryScore: card.masteryScore,
        challengeType: (telemetry.challengeType ??
          "type_meaning") as ChallengeType,
      });
      ratingNum = judgment.rating;
    }

    if (!cardId || !VALID_GRADES.has(ratingNum)) {
      return NextResponse.json(
        { error: "cardId dan rating (1-4) wajib valid" },
        { status: 400 }
      );
    }

    const now = new Date();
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
      fsrsApplied: applyFsrs,
      stateBefore: card.state,
      stabilityBefore: card.stability,
      difficultyBefore: card.difficulty,
      responseTimeMs,
      peekedFurigana,
      challengeType,
      systemJudged,
      reviewedAt: now,
    };

    let log;
    if (applyFsrs || judgment) {
      const fsrsPatch = applyFsrs
        ? computeFsrsNext(card, ratingNum as Grade, settings, now)
        : {};

      const masteryPatch = judgment
        ? {
            masteryScore: judgment.nextScore,
            masteryStage: judgment.nextStage,
            readingHits: card.readingHits + judgment.readingHitDelta,
            recallHits: card.recallHits + judgment.recallHitDelta,
            avgResponseMs: nextAvgResponseMs,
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
      updatedCard = nextCard;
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
