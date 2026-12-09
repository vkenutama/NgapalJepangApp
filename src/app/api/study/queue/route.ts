import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { previewFsrsGrades } from "@/lib/fsrs";
import { getDescendantDeckIds } from "@/lib/deck-tree";

export async function GET(req: NextRequest) {
  try {
    await ensureDefaults();
    const { searchParams } = new URL(req.url);
    const deckId = searchParams.get("deckId");
    const deckIdsParam = searchParams.get("deckIds");
    const mode = searchParams.get("mode") || "fsrs"; // "fsrs" | "learn" | "extra_ahead" | "free"
    const includeNew = searchParams.get("includeNew") !== "false";
    const aheadDays = Number(searchParams.get("aheadDays") || "3");
    const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit") || "50")));

    const settings = (await prisma.appSettings.findUnique({
      where: { id: "default" },
    }))!;

    const now = new Date();
    const explicitDeckIds = deckIdsParam
      ? deckIdsParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : null;

    const deckIds =
      explicitDeckIds && explicitDeckIds.length > 0
        ? explicitDeckIds
        : deckId && deckId !== "all"
          ? await getDescendantDeckIds(deckId)
          : null;
    const whereBase = {
      suspended: false,
      ...(deckIds ? { deckId: { in: deckIds } } : {}),
    };

    let cards;

    if (mode === "free") {
      // Knowt-style Free Practice: pull all active cards from deck (shuffled on client or here)
      cards = await prisma.card.findMany({
        where: whereBase,
        include: {
          note: {
            include: { noteType: true },
          },
          deck: { select: { id: true, name: true } },
        },
        take: limit,
      });
    } else if (mode === "learn") {
      // Dedicated first-time Learn queue: only New cards (state: 0)
      const learnLimit = Math.min(limit, Math.max(1, settings.dailyNewLimit));
      cards = await prisma.card.findMany({
        where: {
          ...whereBase,
          state: 0,
        },
        orderBy: { createdAt: "asc" },
        include: {
          note: {
            include: { noteType: true },
          },
          deck: { select: { id: true, name: true } },
        },
        take: learnLimit,
      });
    } else if (mode === "extra_ahead") {
      // Extra Review / Review Ahead: include due cards + upcoming cards within aheadDays + new cards
      const futureCutoff = new Date(
        now.getTime() + aheadDays * 24 * 60 * 60 * 1000
      );
      cards = await prisma.card.findMany({
        where: {
          ...whereBase,
          OR: [{ state: 0 }, { due: { lte: futureCutoff } }],
        },
        orderBy: [{ state: "desc" }, { due: "asc" }],
        include: {
          note: {
            include: { noteType: true },
          },
          deck: { select: { id: true, name: true } },
        },
        take: limit,
      });
    } else {
      // Standard FSRS due queue: learning/relearning (within 30m learn-ahead) + review due now + new cards,
      // capped by per-deck dailyReviewLimit (if set) or global settings.dailyReviewLimit minus today's completed FSRS reviews.
      const startOfToday = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
      );
      const [targetDeck, reviewedTodayCount] = await Promise.all([
        deckId && deckId !== "all"
          ? prisma.deck.findUnique({
              where: { id: deckId },
              select: { dailyReviewLimit: true },
            })
          : Promise.resolve(null),
        prisma.reviewLog.count({
          where: {
            fsrsApplied: true,
            reviewedAt: { gte: startOfToday },
            ...(deckIds ? { card: { deckId: { in: deckIds } } } : {}),
          },
        }),
      ]);

      let targetDeckLimit: number | null | undefined = (
        targetDeck as { dailyReviewLimit?: number | null } | null
      )?.dailyReviewLimit;
      if (deckId && deckId !== "all" && targetDeckLimit === undefined) {
        const rows = await prisma.$queryRaw<
          { dailyReviewLimit: number | null }[]
        >`SELECT "dailyReviewLimit" FROM "Deck" WHERE "id" = ${deckId}`;
        targetDeckLimit = rows[0]?.dailyReviewLimit ?? null;
      }

      const effectiveDailyReviewLimit =
        targetDeckLimit ?? settings.dailyReviewLimit;
      const remainingToday = Math.max(
        0,
        effectiveDailyReviewLimit - reviewedTodayCount
      );

      const learnAheadCutoff = new Date(now.getTime() + 30 * 60 * 1000);
      const dueTake = Math.min(limit, remainingToday);
      const dueCards =
        dueTake > 0
          ? await prisma.card.findMany({
              where: {
                ...whereBase,
                OR: [
                  { state: { in: [1, 3] }, due: { lte: learnAheadCutoff } },
                  { state: 2, due: { lte: now } },
                ],
              },
              orderBy: { due: "asc" },
              include: {
                note: {
                  include: { noteType: true },
                },
                deck: { select: { id: true, name: true } },
              },
              take: dueTake,
            })
          : [];

      const remainingAfterDue = Math.max(0, remainingToday - dueCards.length);
      const newCap =
        targetDeckLimit != null ? remainingAfterDue : Math.min(settings.dailyNewLimit, remainingAfterDue);
      const newTake = Math.min(
        newCap,
        Math.max(0, limit - dueCards.length)
      );

      const newCards =
        includeNew && newTake > 0
          ? await prisma.card.findMany({
              where: {
                ...whereBase,
                state: 0,
              },
              orderBy: { createdAt: "asc" },
              include: {
                note: {
                  include: { noteType: true },
                },
                deck: { select: { id: true, name: true } },
              },
              take: newTake,
            })
          : [];

      cards = [...dueCards, ...newCards].slice(0, limit);
    }

    const enriched = cards.map((card) => ({
      ...card,
      gradePreviews: previewFsrsGrades(card, settings, now),
    }));

    // Build deck info summary
    let deckInfo: {
      name: string;
      description: string | null;
      category: string;
      totalCards: number;
      newCount: number;
      learningCount: number;
      reviewDueCount: number;
    };

    const allSubtreeCards = await prisma.card.findMany({
      where: whereBase,
      select: { state: true, due: true },
    });

    const newCount = allSubtreeCards.filter((c) => c.state === 0).length;
    const learningCount = allSubtreeCards.filter(
      (c) => c.state === 1 || c.state === 3
    ).length;
    const reviewDueCount = allSubtreeCards.filter(
      (c) => c.state === 2 && c.due <= now
    ).length;

    if (deckId && deckId !== "all") {
      const targetDeck = await prisma.deck.findUnique({
        where: { id: deckId },
        select: { name: true, description: true, category: true },
      });
      deckInfo = {
        name: targetDeck?.name ?? "Deck",
        description: targetDeck?.description ?? null,
        category: targetDeck?.category ?? "mixed",
        totalCards: allSubtreeCards.length,
        newCount,
        learningCount,
        reviewDueCount,
      };
    } else {
      deckInfo = {
        name: "Semua Deck",
        description: "Gabungan kartu dari seluruh koleksi deck Anda.",
        category: "mixed",
        totalCards: allSubtreeCards.length,
        newCount,
        learningCount,
        reviewDueCount,
      };
    }

    return NextResponse.json({
      cards: enriched,
      deckInfo,
      settings,
      mode,
    });
  } catch (err) {
    console.error("GET /api/study/queue error:", err);
    return NextResponse.json(
      { error: "Failed to load study queue" },
      { status: 500 }
    );
  }
}
