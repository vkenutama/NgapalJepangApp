import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSearchVariants } from "@/lib/search";

interface ImmersionInput {
  kind?: string;
  title?: string;
  jlptLevel?: string;
  sourceUrl?: string;
  content?: string;
  translation?: string;
  notes?: string;
  quizJson?: string;
  scheduledDate?: string;
  tags?: string;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const kind = searchParams.get("kind") ?? "all"; // "all" | "dokkai" | "douga"
    const status = searchParams.get("status") ?? "all"; // "all" | "pending" | "completed"
    const date = searchParams.get("date")?.trim() ?? ""; // YYYY-MM-DD or ""
    const q = searchParams.get("q")?.trim().toLowerCase() ?? "";
    const qVariants = getSearchVariants(q);

    const [items, allCalendarMeta] = await Promise.all([
      prisma.immersionItem.findMany({
        where: {
          ...(kind === "dokkai" || kind === "douga" ? { kind } : {}),
          ...(status === "pending"
            ? { completed: false }
            : status === "completed"
              ? { completed: true }
              : {}),
          ...(date ? { scheduledDate: date } : {}),
          ...(qVariants.length > 0
            ? {
                OR: qVariants.flatMap((variant) => [
                  { title: { contains: variant } },
                  { content: { contains: variant } },
                  { translation: { contains: variant } },
                  { notes: { contains: variant } },
                  { tags: { contains: variant } },
                ]),
              }
            : {}),
        },
        orderBy: [{ completed: "asc" }, { scheduledDate: "asc" }, { createdAt: "desc" }],
        take: 500,
      }),
      prisma.immersionItem.findMany({
        select: {
          id: true,
          title: true,
          kind: true,
          scheduledDate: true,
          completed: true,
        },
        orderBy: [{ completed: "asc" }, { createdAt: "asc" }],
      }),
    ]);

    const pendingDokkai = allCalendarMeta.filter(
      (i) => i.kind === "dokkai" && !i.completed
    ).length;
    const pendingDouga = allCalendarMeta.filter(
      (i) => i.kind === "douga" && !i.completed
    ).length;
    const completedTotal = allCalendarMeta.filter((i) => i.completed).length;

    return NextResponse.json({
      items,
      calendarMeta: allCalendarMeta,
      counts: {
        total: allCalendarMeta.length,
        pendingTotal: pendingDokkai + pendingDouga,
        pendingDokkai,
        pendingDouga,
        completedTotal,
      },
    });
  } catch (err) {
    console.error("GET /api/immersion error:", err);
    return NextResponse.json(
      { error: "Gagal memuat daftar Immersion" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ImmersionInput;
    const title = String(body.title ?? "").trim();
    if (!title) {
      return NextResponse.json(
        { error: "Judul materi wajib diisi" },
        { status: 400 }
      );
    }

    const kind = body.kind === "douga" ? "douga" : "dokkai";
    const item = await prisma.immersionItem.create({
      data: {
        kind,
        title,
        jlptLevel: String(body.jlptLevel ?? "").trim(),
        sourceUrl: String(body.sourceUrl ?? "").trim(),
        content: String(body.content ?? "").trim(),
        translation: String(body.translation ?? "").trim(),
        notes: String(body.notes ?? "").trim(),
        quizJson: String(body.quizJson ?? "").trim(),
        scheduledDate: String(body.scheduledDate ?? "").trim(),
        tags: String(body.tags ?? "").trim(),
      },
    });

    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    console.error("POST /api/immersion error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan materi Immersion" },
      { status: 500 }
    );
  }
}
