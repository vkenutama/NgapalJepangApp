import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { getDescendantDeckIds } from "@/lib/deck-tree";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ deckId: string }> }
) {
  try {
    await ensureDefaults();
    const { deckId } = await context.params;

    const deckIds =
      deckId && deckId !== "all" ? await getDescendantDeckIds(deckId) : null;

    const cards = await prisma.card.findMany({
      where: {
        suspended: false,
        ...(deckIds ? { deckId: { in: deckIds } } : {}),
      },
      orderBy: [{ masteryScore: "asc" }, { lapses: "desc" }, { createdAt: "asc" }],
      include: {
        note: {
          include: { noteType: true },
        },
        deck: { select: { id: true, name: true } },
      },
    });

    const totalCards = cards.length;
    const newCount = cards.filter((c) => c.state === 0).length;
    const weakCount = cards.filter(
      (c) => c.state !== 0 && (c.masteryScore < 40 || c.lapses >= 2)
    ).length;
    const masteredCount = cards.filter(
      (c) => c.state !== 0 && c.masteryScore >= 75
    ).length;
    const developingCount = Math.max(
      0,
      totalCards - newCount - weakCount - masteredCount
    );
    const avgMastery =
      totalCards > 0
        ? Math.round(
            cards.reduce((acc, c) => acc + (c.masteryScore ?? 0), 0) / totalCards
          )
        : 0;
    const totalLapses = cards.reduce((acc, c) => acc + (c.lapses ?? 0), 0);
    const totalReps = cards.reduce((acc, c) => acc + (c.reps ?? 0), 0);

    let deckName = "Semua Deck";
    let deckDescription: string | null =
      "Jelajahi seluruh kotoba satu per satu secara terfokus.";

    if (deckId && deckId !== "all") {
      const target = await prisma.deck.findUnique({
        where: { id: deckId },
        select: { name: true, description: true },
      });
      if (target) {
        deckName = target.name;
        deckDescription = target.description;
      }
    }

    return NextResponse.json({
      deck: {
        id: deckId,
        name: deckName,
        description: deckDescription,
      },
      stats: {
        totalCards,
        newCount,
        weakCount,
        developingCount,
        masteredCount,
        avgMastery,
        totalLapses,
        totalReps,
      },
      cards,
    });
  } catch (err) {
    console.error("GET /api/learn/[deckId] error:", err);
    return NextResponse.json(
      { error: "Gagal memuat data belajar kotoba" },
      { status: 500 }
    );
  }
}
