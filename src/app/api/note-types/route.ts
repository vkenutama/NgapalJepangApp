import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import type { FieldDef } from "@/lib/types";

export async function GET() {
  try {
    await ensureDefaults();
    const noteTypes = await prisma.noteType.findMany({
      orderBy: [{ isBuiltin: "desc" }, { createdAt: "asc" }],
    });
    return NextResponse.json({ noteTypes });
  } catch (err) {
    console.error("GET /api/note-types error:", err);
    return NextResponse.json(
      { error: "Failed to load note types" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    await ensureDefaults();
    const body = await req.json();
    const name = String(body.name ?? "").trim();
    const fields: FieldDef[] = Array.isArray(body.fields) ? body.fields : [];

    if (!name || fields.length < 2) {
      return NextResponse.json(
        { error: "Nama tipe catatan dan minimal 2 field wajib diisi" },
        { status: 400 }
      );
    }

    const frontField = String(body.frontField || fields[0].key);
    const backField = String(body.backField || fields[1].key);

    const noteType = await prisma.noteType.create({
      data: {
        name,
        kind: body.kind || "custom",
        fieldsJson: JSON.stringify(fields),
        frontField,
        backField,
        isBuiltin: false,
      },
    });

    return NextResponse.json({ noteType }, { status: 201 });
  } catch (err) {
    console.error("POST /api/note-types error:", err);
    return NextResponse.json(
      { error: "Failed to create note type (pastikan nama unik)" },
      { status: 500 }
    );
  }
}
