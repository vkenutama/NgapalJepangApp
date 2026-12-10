import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function GET(req: NextRequest) {
  try {
    await ensureDefaults();

    const now = new Date();
    const todayMonth = `${now.getFullYear()}-${String(
      now.getMonth() + 1
    ).padStart(2, "0")}`;
    const requestedMonth = req.nextUrl.searchParams.get("month")?.trim() ?? "";
    const match = /^(\d{4})-(\d{2})$/.exec(requestedMonth);
    const year = match ? Number(match[1]) : now.getFullYear();
    const month = match ? Number(match[2]) : now.getMonth() + 1;

    if (month < 1 || month > 12 || year < 2000 || year > now.getFullYear()) {
      return NextResponse.json({ error: "Bulan tidak valid." }, { status: 400 });
    }

    const monthKey = `${year}-${String(month).padStart(2, "0")}`;
    if (monthKey > todayMonth) {
      return NextResponse.json({ month: monthKey, counts: {} });
    }

    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 1);
    const rows = await prisma.reviewLog.findMany({
      where: { reviewedAt: { gte: start, lt: end } },
      select: { reviewedAt: true },
    });

    const counts: Record<string, number> = {};
    for (const row of rows) {
      const key = toLocalDateKey(new Date(row.reviewedAt));
      counts[key] = (counts[key] ?? 0) + 1;
    }

    return NextResponse.json({ month: monthKey, counts });
  } catch (error) {
    console.error("GET /api/study/calendar error:", error);
    return NextResponse.json(
      { error: "Gagal memuat kalender review." },
      { status: 500 }
    );
  }
}
