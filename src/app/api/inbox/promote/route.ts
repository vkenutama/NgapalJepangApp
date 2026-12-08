import { NextRequest, NextResponse } from "next/server";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { prisma } from "@/lib/prisma";
import { buildSearchText, type NoteFields } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const { kotobaType, bunpouType } = await ensureDefaults();
    const body = await req.json();
    const itemIds = Array.isArray(body.itemIds)
      ? body.itemIds.map((id: unknown) => String(id)).filter(Boolean)
      : [];
    const deckId = String(body.deckId ?? "").trim();
    const createReverse = Boolean(body.createReverse);

    if (itemIds.length === 0 || !deckId) {
      return NextResponse.json(
        { error: "itemIds dan deckId wajib diisi" },
        { status: 400 }
      );
    }

    const deck = await prisma.deck.findUnique({ where: { id: deckId } });
    if (!deck) {
      return NextResponse.json(
        { error: "Deck tujuan tidak ditemukan" },
        { status: 404 }
      );
    }

    const items = await prisma.inboxItem.findMany({
      where: { id: { in: itemIds } },
    });

    if (items.length === 0) {
      return NextResponse.json(
        { error: "Item Inbox tidak ditemukan" },
        { status: 404 }
      );
    }

    const createdNotes = await prisma.$transaction(async (tx) => {
      const results: { inboxId: string; noteId: string }[] = [];

      for (const item of items) {
        const isBunpou = item.kind === "bunpou";
        const noteTypeId = isBunpou ? bunpouType.id : kotobaType.id;
        const combinedNotes = [
          item.notes,
          item.sourceUrl ? `Sumber: ${item.sourceUrl}` : "",
        ]
          .filter(Boolean)
          .join("\n");

        const fields: NoteFields = isBunpou
          ? {
              pattern: item.term,
              meaning: item.meaning,
              setsuzoku: item.reading,
              jlptLevel: item.subLabel,
              examples: item.example,
              nuance: combinedNotes,
            }
          : {
              word: item.term,
              reading: item.reading,
              meaning: item.meaning,
              partOfSpeech: item.subLabel,
              contextSentence: item.example,
              notes: combinedNotes,
            };

        const note = await tx.note.create({
          data: {
            deckId,
            noteTypeId,
            fieldsJson: JSON.stringify(fields),
            tags: item.tags,
            searchText: buildSearchText(fields, item.tags),
            cards: {
              create: createReverse
                ? [
                    { deckId, direction: "forward" },
                    { deckId, direction: "reverse" },
                  ]
                : [{ deckId, direction: "forward" }],
            },
          },
          select: { id: true },
        });

        await tx.inboxItem.update({
          where: { id: item.id },
          data: {
            status: "promoted",
            promotedNoteId: note.id,
          },
        });

        results.push({ inboxId: item.id, noteId: note.id });
      }

      return results;
    });

    return NextResponse.json({
      promotedCount: createdNotes.length,
      results: createdNotes,
    });
  } catch (err) {
    console.error("POST /api/inbox/promote error:", err);
    return NextResponse.json(
      { error: "Gagal memindahkan item ke deck" },
      { status: 500 }
    );
  }
}
