import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { getSearchVariants, normalizeForKanaSearch } from "@/lib/search";
import type { NoteFields } from "@/lib/types";

function stripFurigana(text: string): string {
  return text.replace(/\[[^\]]*\]/g, "").trim();
}

function safeParseFields(fieldsJson: string): NoteFields {
  try {
    const parsed = JSON.parse(fieldsJson);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

export async function GET(req: NextRequest) {
  try {
    await ensureDefaults();
    const { searchParams } = new URL(req.url);
    const rawQuery = (searchParams.get("q") ?? "").trim();

    if (!rawQuery) {
      return NextResponse.json({ query: "", notes: [], inbox: [] });
    }

    const qVariants = getSearchVariants(rawQuery);
    const normalizedQuery = normalizeForKanaSearch(stripFurigana(rawQuery));

    const [notes, inboxItems] = await Promise.all([
      prisma.note.findMany({
        where:
          qVariants.length > 0
            ? {
                OR: qVariants.map((variant) => ({
                  searchText: { contains: variant },
                })),
              }
            : undefined,
        orderBy: { updatedAt: "desc" },
        take: 20,
        include: {
          deck: { select: { id: true, name: true } },
          noteType: {
            select: { kind: true, frontField: true, backField: true },
          },
          cards: {
            select: {
              masteryStage: true,
              state: true,
              reps: true,
              lapses: true,
            },
          },
        },
      }),
      prisma.inboxItem.findMany({
        where:
          qVariants.length > 0
            ? {
                OR: qVariants.flatMap((variant) => [
                  { term: { contains: variant } },
                  { reading: { contains: variant } },
                ]),
              }
            : undefined,
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
    ]);

    const formattedNotes = notes
      .map((note) => {
        const fields = safeParseFields(note.fieldsJson);
        const term =
          fields.word ||
          fields.pattern ||
          fields.front ||
          fields[note.noteType.frontField] ||
          "";
        const reading = fields.reading || fields.setsuzoku || "";
        const meaning =
          fields.meaning || fields.back || fields[note.noteType.backField] || "";
        const cleanTerm = normalizeForKanaSearch(stripFurigana(term));
        const cleanReading = normalizeForKanaSearch(stripFurigana(reading));
        const exact =
          cleanTerm === normalizedQuery ||
          (cleanReading.length > 0 && cleanReading === normalizedQuery);

        const maxMasteryStage = note.cards.reduce(
          (max, c) => Math.max(max, c.masteryStage),
          0
        );
        const totalReps = note.cards.reduce((sum, c) => sum + c.reps, 0);

        return {
          id: note.id,
          deckId: note.deck.id,
          deckName: note.deck.name,
          kind: note.noteType.kind,
          term: stripFurigana(term),
          reading: stripFurigana(reading),
          meaning,
          masteryStage: maxMasteryStage,
          totalReps,
          exact,
        };
      })
      .sort((a, b) => Number(b.exact) - Number(a.exact))
      .slice(0, 5);

    const formattedInbox = inboxItems
      .map((item) => {
        const cleanTerm = normalizeForKanaSearch(stripFurigana(item.term));
        const cleanReading = normalizeForKanaSearch(stripFurigana(item.reading));
        const exact =
          cleanTerm === normalizedQuery ||
          (cleanReading.length > 0 && cleanReading === normalizedQuery);

        return {
          id: item.id,
          kind: item.kind,
          term: item.term,
          reading: item.reading,
          meaning: item.meaning,
          status: item.status,
          exact,
        };
      })
      .sort((a, b) => Number(b.exact) - Number(a.exact))
      .slice(0, 5);

    return NextResponse.json({
      query: rawQuery,
      notes: formattedNotes,
      inbox: formattedInbox,
    });
  } catch (err) {
    console.error("GET /api/extension/lookup error:", err);
    return NextResponse.json(
      { error: "Gagal mencari data di Ngapal Jepang" },
      { status: 500 }
    );
  }
}
