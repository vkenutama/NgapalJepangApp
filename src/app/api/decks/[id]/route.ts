import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDescendantDeckIds } from "@/lib/deck-tree";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const now = new Date();

    const deck = await prisma.deck.findUnique({
      where: { id },
      include: {
        children: {
          orderBy: { createdAt: "asc" },
          include: {
            cards: {
              where: { suspended: false },
              select: { id: true, state: true, due: true },
            },
            _count: {
              select: { notes: true, children: true },
            },
          },
        },
      },
    });

    if (!deck) {
      return NextResponse.json({ error: "Deck not found" }, { status: 404 });
    }

    const subtreeIds = await getDescendantDeckIds(id);
    const notes = await prisma.note.findMany({
      where: { deckId: { in: subtreeIds } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        fieldsJson: true,
        tags: true,
        starred: true,
        createdAt: true,
        deck: { select: { id: true, name: true } },
        noteType: {
          select: {
            id: true,
            name: true,
            kind: true,
            fieldsJson: true,
            frontField: true,
            backField: true,
          },
        },
        cards: {
          select: {
            id: true,
            state: true,
            reps: true,
            lapses: true,
            due: true,
            suspended: true,
            masteryScore: true,
            masteryStage: true,
            scheduledDays: true,
          },
        },
      },
    });

    // Build ancestor breadcrumbs
    const breadcrumbs: { id: string; name: string }[] = [];
    let currentParentId = deck.parentId;
    while (currentParentId) {
      const parent = await prisma.deck.findUnique({
        where: { id: currentParentId },
        select: { id: true, name: true, parentId: true },
      });
      if (!parent) break;
      breadcrumbs.unshift({ id: parent.id, name: parent.name });
      currentParentId = parent.parentId;
    }

    const subdecks = deck.children.map((child) => {
      const newCount = child.cards.filter((c) => c.state === 0).length;
      const learningCount = child.cards.filter(
        (c) => c.state === 1 || c.state === 3
      ).length;
      const reviewDueCount = child.cards.filter(
        (c) => c.state === 2 && c.due <= now
      ).length;
      const dueCount = child.cards.filter(
        (c) => c.state !== 0 && c.due <= now
      ).length;
      return {
        id: child.id,
        name: child.name,
        category: child.category,
        cardCount: child.cards.length,
        noteCount: child._count.notes,
        subdeckCount: child._count.children,
        newCount,
        learningCount,
        reviewDueCount,
        dueCount,
        updatedAt: child.updatedAt,
      };
    });

    // Aggregate FSRS stats for this deck + all subdecks
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    );
    const [subtreeCards, settings, reviewedTodayCount] = await Promise.all([
      prisma.card.findMany({
        where: { deckId: { in: subtreeIds }, suspended: false },
        select: {
          state: true,
          due: true,
          reps: true,
          scheduledDays: true,
          masteryScore: true,
        },
      }),
      prisma.appSettings.findUnique({
        where: { id: "default" },
        select: { dailyReviewLimit: true },
      }),
      prisma.reviewLog.count({
        where: {
          fsrsApplied: true,
          reviewedAt: { gte: startOfToday },
          card: { deckId: { in: subtreeIds } },
        },
      }),
    ]);

    const cardCount = subtreeCards.length;
    const totalMastery = subtreeCards.reduce(
      (acc, c) => acc + (c.masteryScore ?? 0),
      0
    );

    let deckDailyReviewLimit: number | null | undefined = (
      deck as { dailyReviewLimit?: number | null }
    ).dailyReviewLimit;
    if (deckDailyReviewLimit === undefined) {
      const rows = await prisma.$queryRaw<
        { dailyReviewLimit: number | null }[]
      >`SELECT "dailyReviewLimit" FROM "Deck" WHERE "id" = ${id}`;
      deckDailyReviewLimit = rows[0]?.dailyReviewLimit ?? null;
    }

    const effectiveDailyReviewLimit =
      deckDailyReviewLimit ?? settings?.dailyReviewLimit ?? 200;

    const stats = {
      cardCount,
      newCount: subtreeCards.filter((c) => c.state === 0).length,
      learningCount: subtreeCards.filter((c) => c.state === 1 || c.state === 3)
        .length,
      reviewDueCount: subtreeCards.filter((c) => c.state === 2 && c.due <= now)
        .length,
      dueCount: subtreeCards.filter((c) => c.state !== 0 && c.due <= now)
        .length,
      studiedCount: subtreeCards.filter((c) => c.reps > 0).length,
      masteredCount: subtreeCards.filter(
        (c) => (c.state === 2 && c.scheduledDays >= 7) || c.masteryScore >= 80
      ).length,
      avgMastery: cardCount > 0 ? Math.round(totalMastery / cardCount) : 0,
      dailyReviewLimit: deckDailyReviewLimit,
      effectiveDailyReviewLimit,
      reviewedTodayCount,
    };

    return NextResponse.json({
      deck: {
        ...deck,
        notes,
        breadcrumbs,
        subdecks,
        stats,
      },
    });
  } catch (err) {
    console.error("GET /api/decks/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to load deck" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsedLimit =
      body.dailyReviewLimit === null || body.dailyReviewLimit === ""
        ? null
        : body.dailyReviewLimit !== undefined
          ? Math.max(1, Math.min(5000, Math.round(Number(body.dailyReviewLimit))))
          : undefined;
    const normalizedLimit =
      parsedLimit !== undefined && parsedLimit !== null && Number.isNaN(parsedLimit)
        ? null
        : parsedLimit;

    const baseData = {
      ...(body.name !== undefined ? { name: String(body.name).trim() } : {}),
      ...(body.description !== undefined
        ? { description: body.description ? String(body.description).trim() : null }
        : {}),
      ...(body.category !== undefined ? { category: String(body.category) } : {}),
    };
    const nextPinned =
      body.pinned !== undefined ? Boolean(body.pinned) : undefined;

    try {
      const deck = await prisma.deck.update({
        where: { id },
        data: {
          ...baseData,
          ...(normalizedLimit !== undefined
            ? { dailyReviewLimit: normalizedLimit }
            : {}),
          ...(nextPinned !== undefined ? { pinned: nextPinned } : {}),
        },
      });
      return NextResponse.json({ deck });
    } catch (prismaErr) {
      // Fallback when globalThis.prisma is stale before dev server restart
      if (normalizedLimit !== undefined || nextPinned !== undefined) {
        const deck =
          Object.keys(baseData).length > 0
            ? await prisma.deck.update({ where: { id }, data: baseData })
            : await prisma.deck.findUnique({ where: { id } });
        if (normalizedLimit !== undefined) {
          await prisma.$executeRaw`UPDATE "Deck" SET "dailyReviewLimit" = ${normalizedLimit} WHERE "id" = ${id}`;
        }
        if (nextPinned !== undefined) {
          await prisma.$executeRaw`UPDATE "Deck" SET "pinned" = ${nextPinned ? 1 : 0} WHERE "id" = ${id}`;
        }
        return NextResponse.json({
          deck: {
            ...deck,
            ...(normalizedLimit !== undefined
              ? { dailyReviewLimit: normalizedLimit }
              : {}),
            ...(nextPinned !== undefined ? { pinned: nextPinned } : {}),
          },
        });
      }
      throw prismaErr;
    }
  } catch (err) {
    console.error("PATCH /api/decks/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to update deck" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await prisma.deck.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/decks/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to delete deck" },
      { status: 500 }
    );
  }
}
