import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildSearchText, type NoteFields } from "@/lib/types";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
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

    const existing = await prisma.note.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    const fields: NoteFields =
      typeof body.fields === "object" && body.fields !== null
        ? body.fields
        : JSON.parse(existing.fieldsJson);
    const tags =
      body.tags !== undefined ? String(body.tags).trim() : existing.tags;

    const nextStarred =
      body.starred !== undefined ? Boolean(body.starred) : undefined;

    try {
      const note = await prisma.note.update({
        where: { id },
        data: {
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
    await prisma.note.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/notes/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to delete note" },
      { status: 500 }
    );
  }
}
