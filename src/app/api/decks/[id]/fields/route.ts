import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getDescendantDeckIds } from "@/lib/deck-tree";
import {
  mergeNoteFieldDefs,
  parseDeckCardTemplate,
  validateDeckCardTemplate,
  validateEffectiveFieldConfig,
} from "@/lib/deck-field-layout";
import { parseFieldDefsJson, parseFieldsJson } from "@/lib/types";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const deck = await prisma.deck.findUnique({
      where: { id },
      select: { id: true, cardTemplateJson: true, updatedAt: true },
    });
    if (!deck)
      return NextResponse.json(
        { error: "Deck tidak ditemukan." },
        { status: 404 },
      );
    if (req.nextUrl.searchParams.get("templateOnly") === "1") return NextResponse.json({ deck });
    // Match the deck detail page: its field defaults cover this deck and its
    // descendants, independently of visible-page, search, and filter state.
    const subtreeIds = await getDescendantDeckIds(id);
    const [types, notes] = await Promise.all([
      prisma.noteType.findMany({ orderBy: { name: "asc" } }),
      prisma.note.findMany({
        where: { deckId: { in: subtreeIds } },
        select: {
          id: true,
          noteTypeId: true,
          fieldsJson: true,
          cardConfigJson: true,
        },
      }),
    ]);
    const profiles = types.map((type) => {
      let defs = parseFieldDefsJson(type.fieldsJson);
      const matching = notes.filter((n) => n.noteTypeId === type.id);
      for (const note of matching)
        defs = mergeNoteFieldDefs(defs, parseFieldsJson(note.fieldsJson));
      return {
        ...type,
        fieldsJson: JSON.stringify(defs),
        noteCount: matching.length,
        sample: matching[0] ?? null,
      };
    });
    return NextResponse.json({ deck, types: profiles });
  } catch (error) {
    console.error("GET deck fields", error);
    return NextResponse.json(
      { error: "Pengaturan field gagal dimuat. Coba lagi." },
      { status: 500 },
    );
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const body = await req.json();
    const error = validateDeckCardTemplate(body.template);
    if (error) return NextResponse.json({ error }, { status: 400 });
    const template = parseDeckCardTemplate(JSON.stringify(body.template));
    const types = await prisma.noteType.findMany({
      where: { id: { in: Object.keys(template.profiles ?? {}) } },
    });
    if (types.length !== Object.keys(template.profiles ?? {}).length)
      return NextResponse.json(
        { error: "Tipe kartu tidak ditemukan." },
        { status: 400 },
      );
    const subtreeIds = await getDescendantDeckIds(id);
    const notes = await prisma.note.findMany({
      where: { deckId: { in: subtreeIds } },
      select: { noteTypeId: true, fieldsJson: true },
    });
    for (const type of types) {
      let defs = parseFieldDefsJson(type.fieldsJson);
      for (const note of notes.filter((note) => note.noteTypeId === type.id))
        defs = mergeNoteFieldDefs(defs, parseFieldsJson(note.fieldsJson));
      const error = validateEffectiveFieldConfig(
        { ...type, fieldsJson: JSON.stringify(defs) },
        {},
        template,
      );
      if (error)
        return NextResponse.json(
          { error: `${type.name}: ${error}` },
          { status: 400 },
        );
    }
    const result = await prisma.deck.updateMany({
      where: { id, cardTemplateJson: body.expectedTemplate ?? null },
      data: { cardTemplateJson: JSON.stringify(template) },
    });
    if (!result.count)
      return NextResponse.json(
        {
          error: "Pengaturan deck telah berubah. Muat ulang sebelum menyimpan.",
        },
        { status: 409 },
      );
    return NextResponse.json({ template });
  } catch (error) {
    console.error("PUT deck fields", error);
    return NextResponse.json(
      { error: "Pengaturan belum tersimpan. Coba lagi." },
      { status: 500 },
    );
  }
}
