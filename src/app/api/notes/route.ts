import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { getDescendantDeckIds } from "@/lib/deck-tree";
import { getSearchVariants } from "@/lib/search";
import { buildSearchText, type NoteFields } from "@/lib/types";

export async function GET(req: NextRequest) {
  try {
    await ensureDefaults();
    const { searchParams } = new URL(req.url);
    const deckId = searchParams.get("deckId");
    const kind = searchParams.get("kind"); // "bunpou" | "kotoba" | "custom"
    const q = searchParams.get("q")?.trim().toLowerCase() ?? "";
    const qVariants = getSearchVariants(q);

    const deckIds =
      deckId && deckId !== "all" ? await getDescendantDeckIds(deckId) : null;

    const notes = await prisma.note.findMany({
      where: {
        ...(deckIds ? { deckId: { in: deckIds } } : {}),
        ...(kind ? { noteType: { kind } } : {}),
        ...(qVariants.length > 0
          ? {
              OR: qVariants.map((variant) => ({
                searchText: { contains: variant },
              })),
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        deck: { select: { id: true, name: true } },
        noteType: true,
        cards: true,
      },
      take: 500,
    });

    return NextResponse.json({ notes });
  } catch (err) {
    console.error("GET /api/notes error:", err);
    return NextResponse.json(
      { error: "Failed to load notes" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureDefaults();
    const body = await req.json();
    const deckId = String(body.deckId ?? "");
    const noteTypeId = String(body.noteTypeId ?? "");
    const fields: NoteFields =
      typeof body.fields === "object" && body.fields !== null ? body.fields : {};
    const tags = String(body.tags ?? "").trim();
    const createReverse = Boolean(body.createReverse);

    if (!deckId || !noteTypeId) {
      return NextResponse.json(
        { error: "deckId dan noteTypeId wajib diisi" },
        { status: 400 }
      );
    }

    const note = await prisma.note.create({
      data: {
        deckId,
        noteTypeId,
        fieldsJson: JSON.stringify(fields),
        tags,
        searchText: buildSearchText(fields, tags),
        cards: {
          create: createReverse
            ? [
                { deckId, direction: "forward" },
                { deckId, direction: "reverse" },
              ]
            : [{ deckId, direction: "forward" }],
        },
      },
      include: {
        noteType: true,
        cards: true,
      },
    });

    return NextResponse.json({ note }, { status: 201 });
  } catch (err) {
    console.error("POST /api/notes error:", err);
    return NextResponse.json(
      { error: "Failed to create note" },
      { status: 500 }
    );
  }
}
