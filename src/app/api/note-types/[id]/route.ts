import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  BUILTIN_BASIC_FIELDS,
  BUILTIN_BUNPOU_FIELDS,
  BUILTIN_KOTOBA_FIELDS,
  type FieldDef,
} from "@/lib/types";
import {
  buildDefaultStudyFieldRoles,
  parseStudyFieldRoles,
  validateStudyFieldRoles,
  type StudyFieldRoles,
} from "@/lib/deck-field-layout";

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
              studyRoles: buildDefaultStudyFieldRoles(BUILTIN_BUNPOU_FIELDS, "pattern", "meaning"),
            }
          : existing.name === "Kotoba"
            ? {
                fields: BUILTIN_KOTOBA_FIELDS,
                frontField: "word",
                backField: "meaning",
                studyRoles: buildDefaultStudyFieldRoles(BUILTIN_KOTOBA_FIELDS, "word", "meaning"),
              }
            : {
                fields: BUILTIN_BASIC_FIELDS,
                frontField: "front",
                backField: "back",
              studyRoles: buildDefaultStudyFieldRoles(BUILTIN_BASIC_FIELDS, "front", "back"),
              };

      const updated = await prisma.noteType.update({
        where: { id },
        data: {
          fieldsJson: JSON.stringify(defaults.fields),
          frontField: defaults.frontField,
          backField: defaults.backField,
          studyRolesJson: JSON.stringify(defaults.studyRoles),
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
    let backField = String(body.backField || fields[1].key);
    const existingRoles = parseStudyFieldRoles(existing.studyRolesJson);
    const defaultRoles = buildDefaultStudyFieldRoles(fields, frontField, backField);
    const hasExplicitRoleMap = Boolean(body.studyRoles && typeof body.studyRoles === "object");
    const roles: Partial<StudyFieldRoles> = body.studyRoles && typeof body.studyRoles === "object"
      ? {
          ...defaultRoles,
          ...existingRoles,
          ...body.studyRoles,
          frontField,
          meaningField: String(body.studyRoles.meaningField ?? defaultRoles.meaningField),
        }
      : {
          ...defaultRoles,
          ...existingRoles,
          frontField,
          meaningField: defaultRoles.meaningField,
        };
    if (
      (!hasExplicitRoleMap || body.studyRoles.meaningField === undefined) &&
      roles.meaningField
    ) {
      backField = roles.meaningField;
    }
    const roleError = validateStudyFieldRoles(roles, fields);
    if (
      roleError ||
      !fields.some((field) => field.key === frontField) ||
      !fields.some((field) => field.key === backField) ||
      roles.frontField !== frontField ||
      roles.meaningField !== backField
    ) {
      return NextResponse.json(
        { error: roleError || "Pemetaan prompt/jawaban harus sama dengan field depan/belakang dan ada di daftar field." },
        { status: 400 }
      );
    }

    const updated = await prisma.noteType.update({
      where: { id },
      data: {
        ...(body.name && !existing.isBuiltin
          ? { name: String(body.name).trim() }
          : {}),
        fieldsJson: JSON.stringify(fields),
        frontField,
        backField,
        studyRolesJson: JSON.stringify(roles),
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
