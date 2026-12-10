import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const cardId = String(body.cardId ?? "");
    const logId = body.logId ? String(body.logId) : "";
    const applyFsrs = Boolean(body.applyFsrs);
    const restoreState = body.restoreState;

    if (!cardId) {
      return NextResponse.json(
        { error: "cardId wajib diisi" },
        { status: 400 }
      );
    }

    await prisma.$transaction(async (tx) => {
      const hasRestoreObj =
        Boolean(restoreState) && typeof restoreState === "object";
      const hasMasteryFields =
        hasRestoreObj &&
        (restoreState.masteryScore !== undefined ||
          restoreState.masteryStage !== undefined ||
          restoreState.readingHits !== undefined ||
          restoreState.recallHits !== undefined ||
          restoreState.avgResponseMs !== undefined ||
          restoreState.skillStatsJson !== undefined);

      if (hasRestoreObj && (applyFsrs || hasMasteryFields)) {
        await tx.card.update({
          where: { id: cardId },
          data: {
            ...(applyFsrs
              ? {
                  due: restoreState.due
                    ? new Date(restoreState.due)
                    : new Date(),
                  stability: Number(restoreState.stability ?? 0),
                  difficulty: Number(restoreState.difficulty ?? 0),
                  elapsedDays: Number(restoreState.elapsedDays ?? 0),
                  scheduledDays: Number(restoreState.scheduledDays ?? 0),
                  reps: Number(restoreState.reps ?? 0),
                  lapses: Number(restoreState.lapses ?? 0),
                  state: Number(restoreState.state ?? 0),
                  lastReview: restoreState.lastReview
                    ? new Date(restoreState.lastReview)
                    : null,
                }
              : {}),
            ...(restoreState.masteryScore !== undefined
              ? { masteryScore: Number(restoreState.masteryScore) }
              : {}),
            ...(restoreState.masteryStage !== undefined
              ? { masteryStage: Number(restoreState.masteryStage) }
              : {}),
            ...(restoreState.readingHits !== undefined
              ? { readingHits: Number(restoreState.readingHits) }
              : {}),
            ...(restoreState.recallHits !== undefined
              ? { recallHits: Number(restoreState.recallHits) }
              : {}),
            ...(restoreState.avgResponseMs !== undefined
              ? { avgResponseMs: Number(restoreState.avgResponseMs) }
              : {}),
            ...(restoreState.skillStatsJson !== undefined
              ? {
                  skillStatsJson:
                    restoreState.skillStatsJson === null
                      ? null
                      : String(restoreState.skillStatsJson),
                }
              : {}),
          },
        });
      }

      if (logId) {
        await tx.reviewLog.deleteMany({
          where: { id: logId },
        });
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("POST /api/study/undo error:", err);
    return NextResponse.json(
      { error: "Gagal melakukan undo" },
      { status: 500 }
    );
  }
}
