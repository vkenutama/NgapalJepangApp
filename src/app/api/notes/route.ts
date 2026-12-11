import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { getDescendantDeckIds } from "@/lib/deck-tree";
import { getSearchVariants } from "@/lib/search";
import { sortNoteItems, type TermSortKey } from "@/lib/card-sort";
import { buildSearchText, parseFieldsJson, type NoteFields } from "@/lib/types";

function buildStateCardFilter(
  stateFilter: string,
  now: Date
): Prisma.CardWhereInput | null {
  switch (stateFilter) {
    case "due":
      return { suspended: false, state: { not: 0 }, due: { lte: now } };
    case "weak":
      return {
        state: { not: 0 },
        OR: [{ masteryScore: { lt: 40 } }, { lapses: { gte: 1 } }],
      };
    case "suspended":
      return { suspended: true };
    case "0":
      return { suspended: false, state: 0 };
    case "1":
      return { suspended: false, state: { in: [1, 3] } };
    case "2":
      return { suspended: false, state: 2 };
    default:
      return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    await ensureDefaults();
    const { searchParams } = new URL(req.url);
    const deckId = searchParams.get("deckId");
    const kind = searchParams.get("kind"); // "bunpou" | "kotoba" | "custom"
    const stateFilter = searchParams.get("state") || "all";
    const jlptFilter = searchParams.get("jlpt") || "all";
    const sortBy = (searchParams.get("sort") || "newest") as TermSortKey;
    const q = searchParams.get("q")?.trim().toLowerCase() ?? "";
    const qVariants = getSearchVariants(q);

    const hasPageParam = searchParams.has("page") || searchParams.has("pageSize");
    const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
    const pageSize = Math.min(
      100,
      Math.max(10, Number(searchParams.get("pageSize") || "25") || 25)
    );

    const deckIds =
      deckId && deckId !== "all" ? await getDescendantDeckIds(deckId) : null;

    const now = new Date();
    const baseWhere: Prisma.NoteWhereInput = {
      ...(deckIds ? { deckId: { in: deckIds } } : {}),
      ...(kind ? { noteType: { kind } } : {}),
      ...(jlptFilter !== "all"
        ? { fieldsJson: { contains: `"jlptLevel":"${jlptFilter}"` } }
        : {}),
      ...(qVariants.length > 0
        ? {
            OR: qVariants.map((variant) => ({
              searchText: { contains: variant },
            })),
          }
        : {}),
    };

    const stateCardWhere = buildStateCardFilter(stateFilter, now);
    const fullWhere: Prisma.NoteWhereInput = stateCardWhere
      ? { ...baseWhere, cards: { some: stateCardWhere } }
      : baseWhere;

    const noteInclude = {
      deck: { select: { id: true, name: true } },
      noteType: true,
      cards: true,
    } satisfies Prisma.NoteInclude;

    if (!hasPageParam) {
      const notes = await prisma.note.findMany({
        where: fullWhere,
        orderBy: { createdAt: "desc" },
        take: 100,
        include: noteInclude,
      });
      return NextResponse.json({ notes });
    }

    const includeCounts = searchParams.get("includeCounts") !== "0";

    const [total, dueCount, weakCount] = await Promise.all([
      prisma.note.count({ where: fullWhere }),
      includeCounts
        ? prisma.note.count({
            where: {
              ...baseWhere,
              cards: {
                some: { suspended: false, state: { not: 0 }, due: { lte: now } },
              },
            },
          })
        : Promise.resolve(null),
      includeCounts
        ? prisma.note.count({
            where: {
              ...baseWhere,
              cards: {
                some: {
                  state: { not: 0 },
                  OR: [{ masteryScore: { lt: 40 } }, { lapses: { gte: 1 } }],
                },
              },
            },
          })
        : Promise.resolve(null),
    ]);

    let notes: Prisma.NoteGetPayload<{ include: typeof noteInclude }>[] = [];
    if (sortBy === "newest" || sortBy === "oldest") {
      notes = await prisma.note.findMany({
        where: fullWhere,
        orderBy: { createdAt: sortBy === "oldest" ? "asc" : "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: noteInclude,
      });
    } else {
      const lightRows = await prisma.note.findMany({
        where: fullWhere,
        select: {
          id: true,
          createdAt: true,
          ...(sortBy === "alpha_asc"
            ? {
                fieldsJson: true,
                noteType: { select: { frontField: true } },
              }
            : {}),
          cards: {
            select: {
              state: true,
              due: true,
              lapses: true,
              masteryScore: true,
              suspended: true,
            },
            take: 1,
          },
        },
      });

      const sortable = lightRows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt.toISOString(),
        frontLabel:
          "fieldsJson" in r && r.noteType
            ? (parseFieldsJson(String(r.fieldsJson))[r.noteType.frontField] ?? "")
            : "",
        cards: r.cards.map((c) => ({
          state: c.state,
          due: c.due.toISOString(),
          lapses: c.lapses,
          masteryScore: c.masteryScore,
          suspended: c.suspended,
        })),
      }));

      const sorted = sortNoteItems(sortable, sortBy, (item) => item.frontLabel);
      const pageIds = sorted
        .slice((page - 1) * pageSize, page * pageSize)
        .map((item) => item.id);

      if (pageIds.length === 0) {
        notes = [];
      } else {
        const fetched = await prisma.note.findMany({
          where: { id: { in: pageIds } },
          include: noteInclude,
        });
        const byId = new Map(fetched.map((n) => [n.id, n]));
        notes = pageIds
          .map((id) => byId.get(id))
          .filter((n): n is NonNullable<typeof n> => Boolean(n));
      }
    }

    return NextResponse.json({
      notes,
      total,
      page,
      pageSize,
      ...(dueCount !== null && weakCount !== null
        ? {
            counts: {
              due: dueCount,
              weak: weakCount,
            },
          }
        : {}),
    });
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
