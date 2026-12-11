import { parseNoteConfig, resolveNoteConfig } from "@/lib/card-config";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { getDescendantDeckIds } from "@/lib/deck-tree";
import {
  parseDeckCardTemplate,
  resolveStudyFieldRoles,
} from "@/lib/deck-field-layout";
import { getDeckTemplateMap } from "@/lib/deck-template-db";
import { parseFieldsJson } from "@/lib/types";
import { toLocalDateKey } from "@/lib/review-stats";
import { loadDayStreak } from "@/lib/review-streak-db";

export async function GET(req: NextRequest) {
  try {
    await ensureDefaults();
    const { searchParams } = new URL(req.url);
    const dateParam = searchParams.get("date")?.trim() ?? "";
    const deckIdParam = searchParams.get("deckId")?.trim() ?? "";

    const now = new Date();
    const todayKey = toLocalDateKey(now);
    const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
      ? dateParam
      : todayKey;
    const isToday = selectedDate === todayKey;

    const [y, m, d] = selectedDate.split("-").map(Number);
    const dayStart = new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
    const dayEndExclusive = new Date(dayStart);
    dayEndExclusive.setDate(dayEndExclusive.getDate() + 1);

    const scopedDeckIds =
      deckIdParam && deckIdParam !== "all"
        ? await getDescendantDeckIds(deckIdParam)
        : null;

    const deckScope = scopedDeckIds
      ? { card: { deckId: { in: scopedDeckIds } } }
      : {};
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);
    const includeAvailableDates = searchParams.get("includeAvailableDates") !== "0";

    const [rows, currentStreak, previousReview, nextReview, availableDateRows, scopedDeckInfo] = await Promise.all([
      prisma.reviewLog.findMany({
        where: {
          reviewedAt: {
            gte: dayStart,
            lt: dayEndExclusive,
          },
          ...deckScope,
        },
        orderBy: { reviewedAt: "desc" },
        include: {
          card: {
            select: {
              id: true,
              state: true,
              due: true,
              masteryStage: true,
              masteryScore: true,
              reps: true,
              lapses: true,
              stability: true,
              difficulty: true,
              scheduledDays: true,
              lastReview: true,
              suspended: true,
              avgResponseMs: true,
              readingHits: true,
              recallHits: true,
              skillStatsJson: true,
              deck: {
                select: { id: true, name: true },
              },
              note: {
                select: {
                  id: true,
                  cardConfigJson: true,
                  fieldsJson: true,
                  noteType: {
                    select: {
                      id: true,
                      frontField: true,
                      backField: true,
                      kind: true,
                      fieldsJson: true,
                      studyRolesJson: true,
                    },
                  },
                },
              },
            },
          },
        },
      }),
      loadDayStreak(todayStart),
      prisma.reviewLog.findFirst({
        where: { ...deckScope, reviewedAt: { lt: dayStart } },
        orderBy: { reviewedAt: "desc" },
        select: { reviewedAt: true },
      }),
      prisma.reviewLog.findFirst({
        where: { ...deckScope, reviewedAt: { gte: dayEndExclusive } },
        orderBy: { reviewedAt: "asc" },
        select: { reviewedAt: true },
      }),
      includeAvailableDates
        ? prisma.reviewLog.findMany({
            where: deckScope,
            select: { reviewedAt: true },
          })
        : Promise.resolve([]),
      deckIdParam && deckIdParam !== "all"
        ? prisma.deck.findUnique({
            where: { id: deckIdParam },
            select: { id: true, name: true },
          })
        : Promise.resolve(null),
    ]);

    const templateMap = await getDeckTemplateMap(
      Array.from(new Set(rows.map((r) => r.card.deck.id)))
    );

    const deckMap = new Map<
      string,
      { id: string; name: string; count: number }
    >();
    const missedCardIdSet = new Set<string>();
    let fsrsCount = 0;
    let againCount = 0;
    let hardCount = 0;
    let goodCount = 0;
    let easyCount = 0;
    let totalResponseMs = 0;
    let timedCount = 0;

    const logs = rows.map((row) => {
      const fields = parseFieldsJson(row.card.note.fieldsJson);
      const template = parseDeckCardTemplate(
        templateMap.get(row.card.deck.id) ?? null
      );
      const noteConfig = parseNoteConfig(row.card.note.cardConfigJson);
      const roles = resolveStudyFieldRoles(
        row.card.note.noteType,
        fields,
        template, noteConfig
      );
      const front = fields[roles.frontField] ?? "";
      const back = fields[roles.meaningField] ?? "";
      const reading = roles.readingField
        ? (fields[roles.readingField] ?? "")
        : "";

      if (row.fsrsApplied) fsrsCount++;
      if (row.rating === 1) {
        againCount++;
        missedCardIdSet.add(row.cardId);
      } else if (row.rating === 2) {
        hardCount++;
        missedCardIdSet.add(row.cardId);
      } else if (row.rating === 3) goodCount++;
      else if (row.rating === 4) easyCount++;

      if (row.responseTimeMs > 0) {
        totalResponseMs += row.responseTimeMs;
        timedCount++;
      }

      const dk = row.card.deck;
      const existingDeck = deckMap.get(dk.id);
      if (existingDeck) {
        existingDeck.count++;
      } else {
        deckMap.set(dk.id, { id: dk.id, name: dk.name, count: 1 });
      }

      return {
        id: row.id,
        cardId: row.cardId,
        noteId: row.card.note.id,
        deckId: dk.id,
        deckName: dk.name,
        front,
        back,
        reading,
        fields,
        fieldRoles: roles,
        learningStats: {
          state: row.card.state,
          due: row.card.due,
          reps: row.card.reps,
          lapses: row.card.lapses,
          stability: row.card.stability,
          difficulty: row.card.difficulty,
          scheduledDays: row.card.scheduledDays,
          lastReview: row.card.lastReview,
          suspended: row.card.suspended,
          avgResponseMs: row.card.avgResponseMs,
          readingHits: row.card.readingHits,
          recallHits: row.card.recallHits,
          skillStatsJson: row.card.skillStatsJson ?? null,
          masteryScore: row.card.masteryScore,
          masteryStage: row.card.masteryStage,
        },
        fieldDefs: resolveNoteConfig(
          row.card.note.noteType,
          fields,
          template,
          noteConfig
        ).fields,
        mode: row.mode,
        rating: row.rating,
        fsrsApplied: row.fsrsApplied,
        challengeType: row.challengeType,
        systemJudged: row.systemJudged,
        responseTimeMs: row.responseTimeMs,
        peekedFurigana: row.peekedFurigana,
        reviewedAt: row.reviewedAt,
        masteryStage: row.card.masteryStage,
        masteryScore: row.card.masteryScore,
      };
    });

    const total = logs.length;
    const accuracyPct =
      total > 0 ? Math.round(((goodCount + easyCount) / total) * 100) : 0;
    const avgResponseMs =
      timedCount > 0 ? Math.round(totalResponseMs / timedCount) : 0;

    return NextResponse.json({
      selectedDate,
      todayKey,
      isToday,
      scopedDeck: scopedDeckInfo,
      currentStreak,
      prevActiveDate: previousReview ? toLocalDateKey(previousReview.reviewedAt) : null,
      nextActiveDate: nextReview ? toLocalDateKey(nextReview.reviewedAt) : null,
      availableDates: Array.from(
        new Set(availableDateRows.map((row) => toLocalDateKey(row.reviewedAt)))
      ).sort().slice(-90),
      missedCardIds: Array.from(missedCardIdSet),
      logs,
      summary: {
        total,
        fsrsCount,
        againCount,
        hardCount,
        goodCount,
        easyCount,
        accuracyPct,
        avgResponseMs,
        decks: Array.from(deckMap.values()).sort((a, b) => b.count - a.count),
      },
    });
  } catch (err) {
    console.error("GET /api/study/today error:", err);
    return NextResponse.json(
      { error: "Gagal memuat log review harian" },
      { status: 500 }
    );
  }
}
