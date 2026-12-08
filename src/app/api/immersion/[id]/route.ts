import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const item = await prisma.immersionItem.findUnique({ where: { id } });
    if (!item) {
      return NextResponse.json(
        { error: "Materi tidak ditemukan" },
        { status: 404 }
      );
    }
    return NextResponse.json({ item });
  } catch (err) {
    console.error("GET /api/immersion/[id] error:", err);
    return NextResponse.json(
      { error: "Gagal memuat materi" },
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

    const existing = await prisma.immersionItem.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json(
        { error: "Materi tidak ditemukan" },
        { status: 404 }
      );
    }

    const completedProvided = typeof body.completed === "boolean";
    const nextCompleted = completedProvided ? Boolean(body.completed) : existing.completed;

    const updated = await prisma.immersionItem.update({
      where: { id },
      data: {
        ...(body.kind === "dokkai" || body.kind === "douga"
          ? { kind: body.kind }
          : {}),
        ...(body.title !== undefined
          ? { title: String(body.title).trim() }
          : {}),
        ...(body.jlptLevel !== undefined
          ? { jlptLevel: String(body.jlptLevel).trim() }
          : {}),
        ...(body.sourceUrl !== undefined
          ? { sourceUrl: String(body.sourceUrl).trim() }
          : {}),
        ...(body.content !== undefined
          ? { content: String(body.content).trim() }
          : {}),
        ...(body.translation !== undefined
          ? { translation: String(body.translation).trim() }
          : {}),
        ...(body.notes !== undefined
          ? { notes: String(body.notes).trim() }
          : {}),
        ...(body.quizJson !== undefined
          ? { quizJson: String(body.quizJson).trim() }
          : {}),
        ...(body.scheduledDate !== undefined
          ? { scheduledDate: String(body.scheduledDate).trim() }
          : {}),
        ...(body.tags !== undefined
          ? { tags: String(body.tags).trim() }
          : {}),
        ...(completedProvided
          ? {
              completed: nextCompleted,
              completedAt: nextCompleted ? new Date() : null,
            }
          : {}),
      },
    });

    return NextResponse.json({ item: updated });
  } catch (err) {
    console.error("PATCH /api/immersion/[id] error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui materi" },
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
    await prisma.immersionItem.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/immersion/[id] error:", err);
    return NextResponse.json(
      { error: "Gagal menghapus materi" },
      { status: 500 }
    );
  }
}
