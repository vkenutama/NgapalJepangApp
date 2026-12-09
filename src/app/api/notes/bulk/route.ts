import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const noteIds: string[] = Array.isArray(body.noteIds) ? body.noteIds : [];
    const action = String(body.action ?? "");
    const targetDeckId = body.targetDeckId ? String(body.targetDeckId) : "";

    if (noteIds.length === 0) {
      return NextResponse.json(
        { error: "Pilih minimal 1 kartu terlebih dahulu" },
        { status: 400 }
      );
    }

    if (action === "move") {
      if (!targetDeckId) {
        return NextResponse.json(
          { error: "Deck tujuan wajib dipilih" },
          { status: 400 }
        );
      }

      const targetDeck = await prisma.deck.findUnique({
        where: { id: targetDeckId },
      });
      if (!targetDeck) {
        return NextResponse.json(
          { error: "Deck tujuan tidak ditemukan" },
          { status: 404 }
        );
      }

      await prisma.$transaction([
        prisma.note.updateMany({
          where: { id: { in: noteIds } },
          data: { deckId: targetDeckId },
        }),
        prisma.card.updateMany({
          where: { noteId: { in: noteIds } },
          data: { deckId: targetDeckId },
        }),
      ]);

      return NextResponse.json({ ok: true, count: noteIds.length });
    }

    if (action === "suspend") {
      await prisma.card.updateMany({
        where: { noteId: { in: noteIds } },
        data: { suspended: true },
      });
      return NextResponse.json({ ok: true, count: noteIds.length });
    }

    if (action === "unsuspend") {
      await prisma.card.updateMany({
        where: { noteId: { in: noteIds } },
        data: { suspended: false },
      });
      return NextResponse.json({ ok: true, count: noteIds.length });
    }

    if (action === "reset") {
      await prisma.card.updateMany({
        where: { noteId: { in: noteIds } },
        data: {
          state: 0,
          reps: 0,
          lapses: 0,
          stability: 0,
          difficulty: 0,
          elapsedDays: 0,
          scheduledDays: 0,
          due: new Date(),
          lastReview: null,
          masteryScore: 0,
          masteryStage: 0,
          readingHits: 0,
          recallHits: 0,
          avgResponseMs: 0,
        },
      });
      return NextResponse.json({ ok: true, count: noteIds.length });
    }

    if (action === "star" || action === "unstar") {
      const starredVal = action === "star";
      try {
        await prisma.note.updateMany({
          where: { id: { in: noteIds } },
          data: { starred: starredVal },
        });
      } catch {
        for (const nid of noteIds) {
          await prisma.$executeRaw`UPDATE "Note" SET "starred" = ${starredVal ? 1 : 0} WHERE "id" = ${nid}`;
        }
      }
      return NextResponse.json({ ok: true, count: noteIds.length });
    }

    if (action === "delete") {
      await prisma.note.deleteMany({
        where: { id: { in: noteIds } },
      });
      return NextResponse.json({ ok: true, count: noteIds.length });
    }

    return NextResponse.json(
      { error: "Aksi bulk tidak dikenali" },
      { status: 400 }
    );
  } catch (err) {
    console.error("POST /api/notes/bulk error:", err);
    return NextResponse.json(
      { error: "Gagal memproses aksi kartu" },
      { status: 500 }
    );
  }
}
