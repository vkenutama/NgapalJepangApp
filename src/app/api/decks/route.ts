import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";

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
          createdAt: true,
        },
      });
      return NextResponse.json({ decks });
    }

    const now = new Date();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [decks, settings, todayLogs, recentLogs] = await Promise.all([
      prisma.deck.findMany({
        orderBy: { createdAt: "asc" },
        include: {
          cards: {
            where: { suspended: false },
            select: {
              id: true,
              state: true,
              due: true,
              reps: true,
              scheduledDays: true,
            },
          },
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
          fsrsApplied: true,
        },
        select: {
          card: { select: { deckId: true } },
        },
      }),
      prisma.reviewLog.findMany({
        orderBy: { reviewedAt: "desc" },
        select: { reviewedAt: true },
        take: 500,
      }),
    ]);

    const todayReviews = todayLogs.length;
    const reviewedTodayByDeck = new Map<string, number>();
    for (const log of todayLogs) {
      const dId = log.card.deckId;
      reviewedTodayByDeck.set(dId, (reviewedTodayByDeck.get(dId) ?? 0) + 1);
    }
    const activeDays = new Set(
      recentLogs.map((l) => {
        const d = new Date(l.reviewedAt);
        d.setHours(0, 0, 0, 0);
        return d.getTime();
      })
    );
    let dayStreak = 0;
    const cursor = new Date(todayStart);
    if (!activeDays.has(cursor.getTime())) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (activeDays.has(cursor.getTime())) {
      dayStreak++;
      cursor.setDate(cursor.getDate() - 1);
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

    const learnAheadCutoff = new Date(now.getTime() + 30 * 60 * 1000);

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
        cardCount += d.cards.length;
        reviewedTodayInSubtree += reviewedTodayByDeck.get(id) ?? 0;
        for (const c of d.cards) {
          if (c.state === 0) rawNewCount++;
          else if ((c.state === 1 || c.state === 3) && c.due <= learnAheadCutoff) {
            rawLearningCount++;
          } else if (c.state === 2 && c.due <= now) {
            rawReviewDueCount++;
          }
          if (c.reps > 0) studiedCount++;
          if (c.state === 2 && c.scheduledDays >= 7) masteredCount++;
        }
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
      const remainingAfterReview = Math.max(0, remainingToday - reviewDueCount);
      const newCount = Math.min(rawNewCount, remainingAfterReview);

      return {
        id: deck.id,
        name: deck.name,
        description: deck.description,
        category: deck.category,
        parentId: deck.parentId,
        pinned:
          (deck as { pinned?: boolean }).pinned ??
          pinnedMap.get(deck.id) ??
          false,
        subdeckCount: directChildren.length,
        noteCount,
        cardCount,
        newCount,
        dueCount,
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
