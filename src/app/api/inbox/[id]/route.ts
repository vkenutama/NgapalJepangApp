import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();

    const existing = await prisma.inboxItem.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Item tidak ditemukan" },
        { status: 404 }
      );
    }

    const updated = await prisma.inboxItem.update({
      where: { id },
      data: {
        ...(body.kind === "kotoba" || body.kind === "bunpou"
          ? { kind: body.kind }
          : {}),
        ...(body.term !== undefined
          ? { term: String(body.term).trim() }
          : {}),
        ...(body.reading !== undefined
          ? { reading: String(body.reading).trim() }
          : {}),
        ...(body.subLabel !== undefined
          ? { subLabel: String(body.subLabel).trim() }
          : {}),
        ...(body.meaning !== undefined
          ? { meaning: String(body.meaning).trim() }
          : {}),
        ...(body.example !== undefined
          ? { example: String(body.example).trim() }
          : {}),
        ...(body.notes !== undefined
          ? { notes: String(body.notes).trim() }
          : {}),
        ...(body.sourceUrl !== undefined
          ? { sourceUrl: String(body.sourceUrl).trim() }
          : {}),
        ...(body.tags !== undefined
          ? { tags: String(body.tags).trim() }
          : {}),
        ...(body.status === "pending" || body.status === "promoted"
          ? { status: body.status }
          : {}),
      },
    });

    return NextResponse.json({ item: updated });
  } catch (err) {
    console.error("PATCH /api/inbox/[id] error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui item" },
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
    await prisma.inboxItem.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/inbox/[id] error:", err);
    return NextResponse.json(
      { error: "Gagal menghapus item" },
      { status: 500 }
    );
  }
}
