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
import { calculateCurrentStreak, toLocalDateKey } from "@/lib/review-stats";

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

    const [rows, allLogDates, scopedLogDates, scopedDeckInfo] = await Promise.all([
      prisma.reviewLog.findMany({
        where: {
          reviewedAt: {
            gte: dayStart,
            lt: dayEndExclusive,
          },
          ...(scopedDeckIds
            ? { card: { deckId: { in: scopedDeckIds } } }
            : {}),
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
      prisma.reviewLog.findMany({
        orderBy: { reviewedAt: "asc" },
        select: { reviewedAt: true },
      }),
      scopedDeckIds
        ? prisma.reviewLog.findMany({
            where: { card: { deckId: { in: scopedDeckIds } } },
            orderBy: { reviewedAt: "asc" },
            select: { reviewedAt: true },
          })
        : Promise.resolve(null),
      deckIdParam && deckIdParam !== "all"
        ? prisma.deck.findUnique({
            where: { id: deckIdParam },
            select: { id: true, name: true },
          })
        : Promise.resolve(null),
    ]);

    // Sync Day Streak with /api/stats exact calculation
    const currentStreak = calculateCurrentStreak(
      allLogDates.map((l) => l.reviewedAt),
      now
    );

    const navSource = scopedLogDates ?? allLogDates;
    const availableDateSet = new Set<string>();
    for (const l of navSource) {
      availableDateSet.add(toLocalDateKey(new Date(l.reviewedAt)));
    }
    const availableDates = Array.from(availableDateSet).sort();
    const prevActiveDate =
      [...availableDates].reverse().find((dt) => dt < selectedDate) ?? null;
    const nextActiveDate =
      availableDates.find((dt) => dt > selectedDate) ?? null;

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
      const roles = resolveStudyFieldRoles(
        row.card.note.noteType,
        fields,
        template, parseNoteConfig(row.card.note.cardConfigJson)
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
          parseNoteConfig(row.card.note.cardConfigJson)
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
      prevActiveDate,
      nextActiveDate,
      availableDates: availableDates.slice(-90),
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
