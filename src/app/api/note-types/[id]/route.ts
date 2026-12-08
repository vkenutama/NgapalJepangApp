import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  BUILTIN_BASIC_FIELDS,
  BUILTIN_BUNPOU_FIELDS,
  BUILTIN_KOTOBA_FIELDS,
  type FieldDef,
} from "@/lib/types";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();

    const existing = await prisma.noteType.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Tipe catatan tidak ditemukan" },
        { status: 404 }
      );
    }

    if (body.resetToDefault && existing.isBuiltin) {
      const defaults =
        existing.name === "Bunpou"
          ? {
              fields: BUILTIN_BUNPOU_FIELDS,
              frontField: "pattern",
              backField: "meaning",
            }
          : existing.name === "Kotoba"
            ? {
                fields: BUILTIN_KOTOBA_FIELDS,
                frontField: "word",
                backField: "meaning",
              }
            : {
                fields: BUILTIN_BASIC_FIELDS,
                frontField: "front",
                backField: "back",
              };

      const updated = await prisma.noteType.update({
        where: { id },
        data: {
          fieldsJson: JSON.stringify(defaults.fields),
          frontField: defaults.frontField,
          backField: defaults.backField,
        },
      });
      return NextResponse.json({ noteType: updated });
    }

    const fields: FieldDef[] = Array.isArray(body.fields) ? body.fields : [];
    if (fields.length < 2) {
      return NextResponse.json(
        { error: "Minimal harus ada 2 field" },
        { status: 400 }
      );
    }

    const frontField = String(body.frontField || fields[0].key);
    const backField = String(body.backField || fields[1].key);

    const updated = await prisma.noteType.update({
      where: { id },
      data: {
        ...(body.name && !existing.isBuiltin
          ? { name: String(body.name).trim() }
          : {}),
        fieldsJson: JSON.stringify(fields),
        frontField,
        backField,
      },
    });

    return NextResponse.json({ noteType: updated });
  } catch (err) {
    console.error("PATCH /api/note-types/[id] error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui fields" },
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
    const existing = await prisma.noteType.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    if (existing.isBuiltin) {
      return NextResponse.json(
        { error: "Tipe bawaan tidak dapat dihapus" },
        { status: 400 }
      );
    }

    const usedCount = await prisma.note.count({ where: { noteTypeId: id } });
    if (usedCount > 0) {
      return NextResponse.json(
        { error: `Masih dipakai oleh ${usedCount} catatan` },
        { status: 400 }
      );
    }

    await prisma.noteType.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/note-types/[id] error:", err);
    return NextResponse.json(
      { error: "Gagal menghapus tipe catatan" },
      { status: 500 }
    );
  }
}
