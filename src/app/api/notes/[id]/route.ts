import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildSearchText, type NoteFields } from "@/lib/types";
import { parseNoteConfig, validateFieldConfig } from "@/lib/card-config";
import {
  parseDeckCardTemplate,
  validateEffectiveFieldConfig,
} from "@/lib/deck-field-layout";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const note = await prisma.note.findUnique({
      where: { id },
      include: {
        deck: { select: { id: true, name: true } },
        noteType: true,
        cards: {
          include: {
            reviewLogs: {
              orderBy: { reviewedAt: "desc" },
              take: 20,
            },
          },
        },
      },
    });

    if (!note) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    return NextResponse.json({ note });
  } catch (err) {
    console.error("GET /api/notes/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to load note progress" },
      { status: 500 },
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    if (body.noteTypeId !== undefined)
      return NextResponse.json(
        { error: "Gunakan pratinjau Ubah tipe untuk menjaga isi kartu." },
        { status: 400 },
      );

    const existing = await prisma.note.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    if (
      body.expectedUpdatedAt &&
      new Date(body.expectedUpdatedAt).getTime() !==
        existing.updatedAt.getTime()
    )
      return NextResponse.json(
        { error: "Kartu telah berubah. Muat ulang sebelum menyimpan." },
        { status: 409 },
      );
    if (
      body.fields !== undefined &&
      (!body.fields ||
        typeof body.fields !== "object" ||
        Array.isArray(body.fields) ||
        Object.entries(body.fields).some(
          ([key, value]) =>
            ["__proto__", "constructor", "prototype"].includes(key) ||
            typeof value !== "string",
        ))
    )
      return NextResponse.json(
        { error: "Isi field tidak valid." },
        { status: 400 },
      );
    let configData: { cardConfigJson?: string | null } = {};
    if (body.cardConfig !== undefined) {
      if (body.cardConfig === null) {
        const archive = parseNoteConfig(existing.cardConfigJson).archive;
        configData = {
          cardConfigJson: archive?.length
            ? JSON.stringify({ version: 2, archive })
            : null,
        };
      } else {
        const error = validateFieldConfig(body.cardConfig);
        if (error) return NextResponse.json({ error }, { status: 400 });
        configData = {
          cardConfigJson: JSON.stringify({
            ...body.cardConfig,
            version: 2,
            archive: parseNoteConfig(existing.cardConfigJson).archive ?? [],
          }),
        };
      }
    }

    const fields: NoteFields =
      typeof body.fields === "object" && body.fields !== null
        ? body.fields
        : JSON.parse(existing.fieldsJson);
    if (body.cardConfig !== undefined) {
      const [type, deck] = await Promise.all([
        prisma.noteType.findUniqueOrThrow({
          where: { id: existing.noteTypeId },
        }),
        prisma.deck.findUniqueOrThrow({ where: { id: existing.deckId } }),
      ]);
      const error = validateEffectiveFieldConfig(
        type,
        fields,
        parseDeckCardTemplate(deck.cardTemplateJson),
        parseNoteConfig(configData.cardConfigJson),
      );
      if (error) return NextResponse.json({ error }, { status: 400 });
    }
    const tags =
      body.tags !== undefined ? String(body.tags).trim() : existing.tags;

    const nextStarred =
      body.starred !== undefined ? Boolean(body.starred) : undefined;

    try {
      const note = await prisma.note.update({
        where: {
          id,
          ...(body.expectedUpdatedAt ? { updatedAt: existing.updatedAt } : {}),
        },
        data: {
          ...configData,
          fieldsJson: JSON.stringify(fields),
          tags,
          searchText: buildSearchText(fields, tags),
          ...(body.deckId ? { deckId: String(body.deckId) } : {}),
          ...(nextStarred !== undefined ? { starred: nextStarred } : {}),
        },
        include: {
          noteType: true,
          cards: true,
        },
      });

      if (body.deckId) {
        await prisma.card.updateMany({
          where: { noteId: id },
          data: { deckId: String(body.deckId) },
        });
      }

      return NextResponse.json({ note });
    } catch (prismaErr) {
      if (nextStarred !== undefined) {
        const note = await prisma.note.update({
          where: { id },
          data: {
            ...configData,
            fieldsJson: JSON.stringify(fields),
            tags,
            searchText: buildSearchText(fields, tags),
            ...(body.deckId ? { deckId: String(body.deckId) } : {}),
          },
          include: { noteType: true, cards: true },
        });
        await prisma.$executeRaw`UPDATE "Note" SET "starred" = ${nextStarred ? 1 : 0} WHERE "id" = ${id}`;
        return NextResponse.json({ note: { ...note, starred: nextStarred } });
      }
      throw prismaErr;
    }
  } catch (err) {
    console.error("PATCH /api/notes/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to update note" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    await prisma.note.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/notes/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to delete note" },
      { status: 500 },
    );
  }
}
