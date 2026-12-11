import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { loadDayStreak } from "@/lib/review-streak-db";

type DeckCardStats = {
  deckId: string;
  cardCount: bigint;
  newCount: bigint;
  learningCount: bigint;
  reviewDueCount: bigint;
  studiedCount: bigint;
  masteredCount: bigint;
};

export async function GET(req: NextRequest) {
  try {
    await ensureDefaults();
    const { searchParams } = new URL(req.url);
    if (searchParams.get("minimal") === "1") {
      const decks = await prisma.deck.findMany({
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          description: true,
          category: true,
          parentId: true,
          pinned: true,
          dailyReviewLimit: true,
          maximumInterval: true,
          createdAt: true,
        },
      });
      const sortOrderRows = await prisma.$queryRaw<{ id: string; sortOrder: number }[]>`SELECT "id", "sortOrder" FROM "Deck"`;
      const sortOrderById = new Map(sortOrderRows.map((row) => [row.id, row.sortOrder]));
      return NextResponse.json({ decks: decks.map((deck) => ({ ...deck, sortOrder: sortOrderById.get(deck.id) ?? 0 })) });
    }

    const now = new Date();
    const learnAheadCutoff = new Date(now.getTime() + 30 * 60 * 1000);
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);

    const [decks, settings, todayLogs, dayStreak, totalCards, cardStats] = await Promise.all([
      prisma.deck.findMany({
        orderBy: { createdAt: "asc" },
        include: {
          _count: {
            select: { notes: true },
          },
        },
      }),
      prisma.appSettings.findUnique({
        where: { id: "default" },
      }),
      prisma.reviewLog.findMany({
        where: {
          reviewedAt: { gte: todayStart },
        },
        select: {
          fsrsApplied: true,
          card: { select: { deckId: true } },
        },
      }),
      loadDayStreak(todayStart),
      prisma.card.count(),
      // Older Prisma clients stored due as epoch milliseconds. The libSQL
      // adapter writes ISO timestamps, so compare both storage formats.
      prisma.$queryRaw<DeckCardStats[]>`
        SELECT
          "deckId",
          COUNT(*) AS "cardCount",
          COUNT(CASE WHEN "state" = 0 THEN 1 END) AS "newCount",
          COUNT(CASE WHEN "state" IN (1, 3) AND (
            CASE WHEN typeof("due") IN ('integer', 'real')
              THEN "due" <= ${learnAheadCutoff.getTime()}
              ELSE julianday("due") <= julianday(${learnAheadCutoff.toISOString()})
            END
          ) THEN 1 END) AS "learningCount",
          COUNT(CASE WHEN "state" = 2 AND (
            CASE WHEN typeof("due") IN ('integer', 'real')
              THEN "due" <= ${now.getTime()}
              ELSE julianday("due") <= julianday(${now.toISOString()})
            END
          ) THEN 1 END) AS "reviewDueCount",
          COUNT(CASE WHEN "reps" > 0 THEN 1 END) AS "studiedCount",
          COUNT(CASE WHEN "state" = 2 AND "scheduledDays" >= 7 THEN 1 END) AS "masteredCount"
        FROM "Card"
        WHERE "suspended" = 0
        GROUP BY "deckId"
      `,
    ]);

    const cardStatsByDeck = new Map(cardStats.map((stats) => [stats.deckId, stats]));
    const todayReviews = todayLogs.length;
    const sortOrderRows = await prisma.$queryRaw<{ id: string; sortOrder: number }[]>`SELECT "id", "sortOrder" FROM "Deck"`;
    const sortOrderById = new Map(sortOrderRows.map((row) => [row.id, row.sortOrder]));
    const reviewedTodayByDeck = new Map<string, number>();
    for (const log of todayLogs) {
      if (!log.fsrsApplied) continue;
      const dId = log.card.deckId;
      reviewedTodayByDeck.set(dId, (reviewedTodayByDeck.get(dId) ?? 0) + 1);
    }
    // Build parent -> children map for recursive aggregation
    const childrenByParent = new Map<string, string[]>();
    const deckById = new Map(decks.map((d) => [d.id, d]));
    for (const d of decks) {
      if (d.parentId) {
        const arr = childrenByParent.get(d.parentId) ?? [];
        arr.push(d.id);
        childrenByParent.set(d.parentId, arr);
      }
    }

    function getDescendantIds(rootId: string): string[] {
      const visited = new Set<string>();
      const queue = [rootId];
      while (queue.length > 0) {
        const curr = queue.shift()!;
        if (visited.has(curr)) continue;
        visited.add(curr);
        for (const kid of childrenByParent.get(curr) ?? []) {
          if (!visited.has(kid)) queue.push(kid);
        }
      }
      return Array.from(visited);
    }

    const pinnedMap = new Map<string, boolean>();
    const dailyLimitMap = new Map<string, number | null>();
    if (decks.length > 0 && (decks[0] as { pinned?: boolean }).pinned === undefined) {
      const rows = await prisma.$queryRaw<{ id: string; pinned: number | boolean }[]>`SELECT "id", "pinned" FROM "Deck"`;
      for (const r of rows) pinnedMap.set(r.id, Boolean(r.pinned));
    }
    if (
      decks.length > 0 &&
      (decks[0] as { dailyReviewLimit?: number | null }).dailyReviewLimit === undefined
    ) {
      const rows = await prisma.$queryRaw<{ id: string; dailyReviewLimit: number | null }[]>`SELECT "id", "dailyReviewLimit" FROM "Deck"`;
      for (const r of rows) dailyLimitMap.set(r.id, r.dailyReviewLimit ?? null);
    }

    const result = decks.map((deck) => {
      const subtreeIds = getDescendantIds(deck.id);
      const directChildren = childrenByParent.get(deck.id) ?? [];

      let noteCount = 0;
      let cardCount = 0;
      let rawNewCount = 0;
      let rawReviewDueCount = 0;
      let rawLearningCount = 0;
      let studiedCount = 0;
      let masteredCount = 0;
      let reviewedTodayInSubtree = 0;
      let latestUpdatedAt = deck.updatedAt;

      for (const id of subtreeIds) {
        const d = deckById.get(id);
        if (!d) continue;
        if (d.updatedAt > latestUpdatedAt) latestUpdatedAt = d.updatedAt;
        noteCount += d._count.notes;
        reviewedTodayInSubtree += reviewedTodayByDeck.get(id) ?? 0;

        const counts = cardStatsByDeck.get(id);
        if (!counts) continue;
        cardCount += Number(counts.cardCount);
        rawNewCount += Number(counts.newCount);
        rawLearningCount += Number(counts.learningCount);
        rawReviewDueCount += Number(counts.reviewDueCount);
        studiedCount += Number(counts.studiedCount);
        masteredCount += Number(counts.masteredCount);
      }

      const deckDailyLimit =
        (deck as { dailyReviewLimit?: number | null }).dailyReviewLimit !== undefined
          ? (deck as { dailyReviewLimit?: number | null }).dailyReviewLimit ?? null
          : dailyLimitMap.get(deck.id) ?? null;

      const effectiveDailyLimit =
        deckDailyLimit ?? settings?.dailyReviewLimit ?? 200;

      const remainingToday = Math.max(
        0,
        effectiveDailyLimit - reviewedTodayInSubtree
      );
      const learningCount = rawLearningCount;
      const reviewDueCount = Math.min(rawReviewDueCount, remainingToday);
      const dueCount = learningCount + reviewDueCount;
      const pendingDueCount = rawLearningCount + rawReviewDueCount;
      const remainingAfterReview = Math.max(0, remainingToday - reviewDueCount);
      const newCount = Math.min(rawNewCount, remainingAfterReview);

      return {
        id: deck.id,
        name: deck.name,
        description: deck.description,
        category: deck.category,
        parentId: deck.parentId,
        sortOrder: sortOrderById.get(deck.id) ?? 0,
        pinned:
          (deck as { pinned?: boolean }).pinned ??
          pinnedMap.get(deck.id) ??
          false,
        subdeckCount: directChildren.length,
        noteCount,
        cardCount,
        newCount,
        dueCount,
        pendingDueCount,
        reviewDueCount,
        learningCount,
        studiedCount,
        masteredCount,
        createdAt: deck.createdAt,
        updatedAt: latestUpdatedAt,
      };
    });

    return NextResponse.json({
      decks: result,
      totalCards,
      todayReviews,
      dayStreak,
      settings,
    });
  } catch (err) {
    console.error("GET /api/decks error:", err);
    return NextResponse.json(
      { error: "Failed to load decks" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureDefaults();
    const body = await req.json();
    const name = String(body.name ?? "").trim();
    const parentId = body.parentId ? String(body.parentId).trim() : null;

    if (!name) {
      return NextResponse.json(
        { error: "Nama deck wajib diisi" },
        { status: 400 }
      );
    }

    if (parentId) {
      const parent = await prisma.deck.findUnique({ where: { id: parentId } });
      if (!parent) {
        return NextResponse.json(
          { error: "Parent deck tidak ditemukan" },
          { status: 404 }
        );
      }
    }

    const deck = await prisma.deck.create({
      data: {
        name,
        description: body.description ? String(body.description).trim() : null,
        category: ["bunpou", "kotoba", "mixed"].includes(body.category)
          ? body.category
          : "mixed",
        parentId,
      },
    });

    return NextResponse.json({ deck }, { status: 201 });
  } catch (err) {
    console.error("POST /api/decks error:", err);
    return NextResponse.json(
      { error: "Failed to create deck" },
      { status: 500 }
    );
  }
}
