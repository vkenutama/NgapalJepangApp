import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSearchVariants } from "@/lib/search";

interface InboxInput {
  kind?: string;
  term?: string;
  reading?: string;
  subLabel?: string;
  meaning?: string;
  example?: string;
  notes?: string;
  sourceUrl?: string;
  tags?: string;
}

function normalizeInboxInput(raw: InboxInput) {
  const kind = raw.kind === "bunpou" ? "bunpou" : "kotoba";
  const term = String(raw.term ?? "").trim();
  return {
    kind,
    term,
    reading: String(raw.reading ?? "").trim(),
    subLabel: String(raw.subLabel ?? "").trim(),
    meaning: String(raw.meaning ?? "").trim(),
    example: String(raw.example ?? "").trim(),
    notes: String(raw.notes ?? "").trim(),
    sourceUrl: String(raw.sourceUrl ?? "").trim(),
    tags: String(raw.tags ?? "").trim(),
  };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const countsOnly = searchParams.get("countsOnly") === "true";
    const kind = searchParams.get("kind") ?? "all"; // "all" | "kotoba" | "bunpou"
    const status = searchParams.get("status") ?? "pending"; // "pending" | "promoted" | "all"
    const q = req.nextUrl ? req.nextUrl.searchParams.get("q")?.trim().toLowerCase() ?? "" : "";
    const qVariants = getSearchVariants(q);

    const [items, groupedCounts] = await Promise.all([
      countsOnly
        ? Promise.resolve([])
        : prisma.inboxItem.findMany({
            where: {
              ...(kind === "kotoba" || kind === "bunpou" ? { kind } : {}),
              ...(status === "pending" || status === "promoted"
                ? { status }
                : {}),
              ...(qVariants.length > 0
                ? {
                    OR: qVariants.flatMap((variant) => [
                      { term: { contains: variant } },
                      { reading: { contains: variant } },
                      { meaning: { contains: variant } },
                      { example: { contains: variant } },
                      { notes: { contains: variant } },
                      { tags: { contains: variant } },
                    ]),
                  }
                : {}),
            },
            orderBy: { createdAt: "desc" },
            take: 500,
          }),
      prisma.inboxItem.groupBy({
        by: ["kind", "status"],
        _count: { _all: true },
      }),
    ]);

    let pendingKotoba = 0;
    let pendingBunpou = 0;
    let promotedTotal = 0;
    for (const row of groupedCounts) {
      if (row.status === "pending") {
        if (row.kind === "kotoba") pendingKotoba += row._count._all;
        else if (row.kind === "bunpou") pendingBunpou += row._count._all;
      } else if (row.status === "promoted") {
        promotedTotal += row._count._all;
      }
    }

    return NextResponse.json({
      items,
      counts: {
        pendingTotal: pendingKotoba + pendingBunpou,
        pendingKotoba,
        pendingBunpou,
        promotedTotal,
      },
    });
  } catch (err) {
    console.error("GET /api/inbox error:", err);
    return NextResponse.json(
      { error: "Gagal memuat daftar Inbox" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (Array.isArray(body.items)) {
      const normalized = (body.items as InboxInput[])
        .map(normalizeInboxInput)
        .filter((i) => i.term.length > 0);

      if (normalized.length === 0) {
        return NextResponse.json(
          { error: "Minimal 1 item dengan kata/pola wajib diisi" },
          { status: 400 }
        );
      }

      const created = await prisma.$transaction(
        normalized.map((data) => prisma.inboxItem.create({ data }))
      );

      return NextResponse.json(
        { items: created, createdCount: created.length },
        { status: 201 }
      );
    }

    const data = normalizeInboxInput(body as InboxInput);
    if (!data.term) {
      return NextResponse.json(
        { error: "Kata / Pola Tata Bahasa wajib diisi" },
        { status: 400 }
      );
    }

    const item = await prisma.inboxItem.create({ data });
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    console.error("POST /api/inbox error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan ke Inbox" },
      { status: 500 }
    );
  }
}
