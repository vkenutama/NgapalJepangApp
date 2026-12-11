import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { getDescendantDeckIds } from "@/lib/deck-tree";
import { getDeckTemplateMap } from "@/lib/deck-template-db";
import { getSearchVariants } from "@/lib/search";
import { sortNoteItems, type TermSortKey } from "@/lib/card-sort";
import { parseFieldDefsJson, parseFieldsJson } from "@/lib/types";
import {
  parseDeckCardTemplate,
  validateDeckCardTemplate,
} from "@/lib/deck-field-layout";

function buildDeckStateCardFilter(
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
    case "leech":
      return { lapses: { gte: 4 } };
    case "0":
      return { state: 0 };
    case "1":
      return { state: { in: [1, 3] } };
    case "2":
      return { state: 2 };
    default:
      return null;
  }
}

function buildDeckNoteFilter(subtreeIds: string[], stateFilter: string, qVariants: string[], now: Date): Prisma.NoteWhereInput {
  const stateCardWhere = buildDeckStateCardFilter(stateFilter, now);
  return {
    deckId: { in: subtreeIds },
    ...(stateFilter === "starred" ? { starred: true } : {}),
    ...(stateCardWhere ? { cards: { some: stateCardWhere } } : {}),
    ...(qVariants.length ? { OR: qVariants.map(variant => ({ searchText: { contains: variant } })) } : {}),
  };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const { searchParams } = new URL(req.url);
    const hasPageParam =
      searchParams.has("page") || searchParams.has("pageSize");
    const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
    const pageSize = Math.min(
      100,
      Math.max(10, Number(searchParams.get("pageSize") || "50") || 50)
    );
    const stateFilter = searchParams.get("state") || "all";
    const sortBy = (searchParams.get("sort") || "newest") as TermSortKey;
    const q = searchParams.get("q")?.trim().toLowerCase() ?? "";
    const qVariants = getSearchVariants(q);
    const includeMeta = searchParams.get("includeMeta") !== "0";
    const now = new Date();

    if (searchParams.get("selection") === "all") {
      const exists = await prisma.deck.findUnique({ where: { id }, select: { id: true } });
      if (!exists) return NextResponse.json({ error: "Deck tidak ditemukan." }, { status: 404 });
      const subtreeIds = await getDescendantDeckIds(id);
      const notes = await prisma.note.findMany({
        where: buildDeckNoteFilter(subtreeIds, stateFilter, qVariants, now),
        select: { id: true },
        orderBy: { id: "asc" },
      });
      return NextResponse.json({ noteIds: notes.map(note => note.id), total: notes.length });
    }

    const noteSelect = {
      id: true,
      fieldsJson: true,
      cardConfigJson: true,
      updatedAt: true,
      tags: true,
      starred: true,
      createdAt: true,
      deck: { select: { id: true, name: true, cardTemplateJson: true } },
      noteType: {
        select: {
          id: true,
          name: true,
          kind: true,
          fieldsJson: true,
          frontField: true,
          backField: true,
          studyRolesJson: true,
        },
      },
      cards: {
        select: {
          id: true,
          state: true,
          reps: true,
          lapses: true,
          due: true,
          suspended: true,
          masteryScore: true,
          masteryStage: true,
          scheduledDays: true,
        },
      },
    } satisfies Prisma.NoteSelect;

    if (hasPageParam && !includeMeta) {
      const subtreeIds = await getDescendantDeckIds(id);
      const fullWhere = buildDeckNoteFilter(subtreeIds, stateFilter, qVariants, now);

      const totalFilteredNotes = await prisma.note.count({ where: fullWhere });
      let pagedNotes: Prisma.NoteGetPayload<{ select: typeof noteSelect }>[] =
        [];

      if (sortBy === "newest" || sortBy === "oldest") {
        pagedNotes = await prisma.note.findMany({
          where: fullWhere,
          orderBy: { createdAt: sortBy === "oldest" ? "asc" : "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: noteSelect,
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
              ? (parseFieldsJson(String(r.fieldsJson))[
                  r.noteType.frontField
                ] ?? "")
              : "",
          cards: r.cards.map((c) => ({
            state: c.state,
            due: c.due.toISOString(),
            lapses: c.lapses,
            masteryScore: c.masteryScore,
            suspended: c.suspended,
          })),
        }));
        const sorted = sortNoteItems(
          sortable,
          sortBy,
          (item) => item.frontLabel
        );
        const pageIds = sorted
          .slice((page - 1) * pageSize, page * pageSize)
          .map((item) => item.id);
        if (pageIds.length > 0) {
          const fetched = await prisma.note.findMany({
            where: { id: { in: pageIds } },
            select: noteSelect,
          });
          const byId = new Map(fetched.map((n) => [n.id, n]));
          pagedNotes = pageIds
            .map((pid) => byId.get(pid))
            .filter((n): n is NonNullable<typeof n> => Boolean(n));
        }
      }

      return NextResponse.json({
        notesOnly: true,
        notes: pagedNotes,
        totalFilteredNotes,
        page,
        pageSize,
      });
    }

    const deck = await prisma.deck.findUnique({
      where: { id },
      include: {
        children: {
          orderBy: { createdAt: "asc" },
          include: {
            cards: {
              where: { suspended: false },
              select: { id: true, state: true, due: true },
            },
            _count: {
              select: { notes: true, children: true },
            },
          },
        },
      },
    });

    if (!deck) {
      return NextResponse.json({ error: "Deck not found" }, { status: 404 });
    }

    const subtreeIds = await getDescendantDeckIds(id);

    let notes: Prisma.NoteGetPayload<{ select: typeof noteSelect }>[] = [];
    let totalFilteredNotes = 0;

    if (!hasPageParam) {
      notes = await prisma.note.findMany({
        where: { deckId: { in: subtreeIds } },
        orderBy: { createdAt: "desc" },
        select: noteSelect,
      });
      totalFilteredNotes = notes.length;
    } else {
      const fullWhere = buildDeckNoteFilter(subtreeIds, stateFilter, qVariants, now);

      totalFilteredNotes = await prisma.note.count({ where: fullWhere });
      if (sortBy === "newest" || sortBy === "oldest") {
        notes = await prisma.note.findMany({
          where: fullWhere,
          orderBy: { createdAt: sortBy === "oldest" ? "asc" : "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: noteSelect,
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
              ? (parseFieldsJson(String(r.fieldsJson))[
                  r.noteType.frontField
                ] ?? "")
              : "",
          cards: r.cards.map((c) => ({
            state: c.state,
            due: c.due.toISOString(),
            lapses: c.lapses,
            masteryScore: c.masteryScore,
            suspended: c.suspended,
          })),
        }));
        const sorted = sortNoteItems(
          sortable,
          sortBy,
          (item) => item.frontLabel
        );
        const pageIds = sorted
          .slice((page - 1) * pageSize, page * pageSize)
          .map((item) => item.id);
        if (pageIds.length > 0) {
          const fetched = await prisma.note.findMany({
            where: { id: { in: pageIds } },
            select: noteSelect,
          });
          const byId = new Map(fetched.map((n) => [n.id, n]));
          notes = pageIds
            .map((pid) => byId.get(pid))
            .filter((n): n is NonNullable<typeof n> => Boolean(n));
        }
      }
    }

    // Build ancestor breadcrumbs
    const breadcrumbs: { id: string; name: string }[] = [];
    let currentParentId = deck.parentId;
    while (currentParentId) {
      const parent = await prisma.deck.findUnique({
        where: { id: currentParentId },
        select: { id: true, name: true, parentId: true },
      });
      if (!parent) break;
      breadcrumbs.unshift({ id: parent.id, name: parent.name });
      currentParentId = parent.parentId;
    }

    // Aggregate FSRS stats for this deck + all subdecks
    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    );
    const learnAheadCutoff = new Date(now.getTime() + 30 * 60 * 1000);
    const [subtreeCards, starredCount, totalNoteCount, settings, todayLogs] =
      await Promise.all([
        hasPageParam
          ? prisma.card.findMany({
              where: { deckId: { in: subtreeIds }, suspended: false },
              select: {
                state: true,
                due: true,
                reps: true,
                lapses: true,
                scheduledDays: true,
                masteryScore: true,
              },
            })
          : Promise.resolve(
              notes.flatMap((n) => n.cards.filter((c) => !c.suspended))
            ),
        hasPageParam
          ? prisma.note.count({
              where: { deckId: { in: subtreeIds }, starred: true },
            })
          : Promise.resolve(notes.filter((n) => n.starred).length),
        hasPageParam
          ? prisma.note.count({
              where: { deckId: { in: subtreeIds } },
            })
          : Promise.resolve(notes.length),
        prisma.appSettings.findUnique({
          where: { id: "default" },
          select: { dailyReviewLimit: true, maximumInterval: true },
        }),
        prisma.reviewLog.findMany({
          where: {
            fsrsApplied: true,
            reviewedAt: { gte: startOfToday },
            card: { deckId: { in: subtreeIds } },
          },
          select: { card: { select: { deckId: true } } },
        }),
      ]);

    const noteCounts = {
      total: totalNoteCount,
      newC: subtreeCards.filter((c) => c.state === 0).length,
      learnC: subtreeCards.filter((c) => c.state === 1 || c.state === 3).length,
      revC: subtreeCards.filter((c) => c.state === 2).length,
      dueC: subtreeCards.filter((c) => c.state !== 0 && c.due <= now).length,
      weakC: subtreeCards.filter(
        (c) => c.state !== 0 && (c.masteryScore < 40 || c.lapses >= 1)
      ).length,
      leechC: subtreeCards.filter((c) => c.lapses >= 4).length,
      starredC: starredCount,
    };

    const reviewedTodayCount = todayLogs.length;
    const reviewedTodayByDeck = new Map<string, number>();
    for (const log of todayLogs) {
      const dId = log.card.deckId;
      reviewedTodayByDeck.set(dId, (reviewedTodayByDeck.get(dId) ?? 0) + 1);
    }

    const globalDailyLimit = settings?.dailyReviewLimit ?? 200;

    const subdecks = deck.children.map((child) => {
      const rawNewCount = child.cards.filter((c) => c.state === 0).length;
      const rawLearningCount = child.cards.filter(
        (c) => (c.state === 1 || c.state === 3) && c.due <= learnAheadCutoff
      ).length;
      const rawReviewDueCount = child.cards.filter(
        (c) => c.state === 2 && c.due <= now
      ).length;

      const childLimit =
        (child as { dailyReviewLimit?: number | null }).dailyReviewLimit ??
        globalDailyLimit;
      const childReviewedToday = reviewedTodayByDeck.get(child.id) ?? 0;
      const remainingChildToday = Math.max(0, childLimit - childReviewedToday);

      const learningCount = rawLearningCount;
      const reviewDueCount = Math.min(rawReviewDueCount, remainingChildToday);
      const dueCount = learningCount + reviewDueCount;
      const remainingAfterReview = Math.max(
        0,
        remainingChildToday - reviewDueCount
      );
      const newCount = Math.min(rawNewCount, remainingAfterReview);

      return {
        id: child.id,
        name: child.name,
        category: child.category,
        cardCount: child.cards.length,
        noteCount: child._count.notes,
        subdeckCount: child._count.children,
        newCount,
        learningCount,
        reviewDueCount,
        dueCount,
        updatedAt: child.updatedAt,
      };
    });

    const cardCount = subtreeCards.length;
    const totalMastery = subtreeCards.reduce(
      (acc, c) => acc + (c.masteryScore ?? 0),
      0
    );

    let deckDailyReviewLimit: number | null | undefined = (
      deck as { dailyReviewLimit?: number | null }
    ).dailyReviewLimit;
    if (deckDailyReviewLimit === undefined) {
      const rows = await prisma.$queryRaw<
        { dailyReviewLimit: number | null }[]
      >`SELECT "dailyReviewLimit" FROM "Deck" WHERE "id" = ${id}`;
      deckDailyReviewLimit = rows[0]?.dailyReviewLimit ?? null;
    }

    const effectiveDailyReviewLimit =
      deckDailyReviewLimit ?? settings?.dailyReviewLimit ?? 200;
    const globalMaximumInterval = settings?.maximumInterval ?? 365;
    const effectiveMaximumInterval =
      deck.maximumInterval ?? globalMaximumInterval;

    const learningDueCount = subtreeCards.filter(
      (c) => (c.state === 1 || c.state === 3) && c.due <= learnAheadCutoff
    ).length;
    const reviewDueCount = subtreeCards.filter(
      (c) => c.state === 2 && c.due <= now
    ).length;

    const stats = {
      cardCount,
      newCount: subtreeCards.filter((c) => c.state === 0).length,
      learningCount: subtreeCards.filter((c) => c.state === 1 || c.state === 3)
        .length,
      learningDueCount,
      reviewDueCount,
      dueCount: learningDueCount + reviewDueCount,
      studiedCount: subtreeCards.filter((c) => c.reps > 0).length,
      masteredCount: subtreeCards.filter(
        (c) => (c.state === 2 && c.scheduledDays >= 7) || c.masteryScore >= 80
      ).length,
      avgMastery: cardCount > 0 ? Math.round(totalMastery / cardCount) : 0,
      dailyReviewLimit: deckDailyReviewLimit,
      effectiveDailyReviewLimit,
      globalMaximumInterval,
      effectiveMaximumInterval,
      reviewedTodayCount,
    };

    let deckCardTemplateJson: string | null | undefined = (
      deck as { cardTemplateJson?: string | null }
    ).cardTemplateJson;
    if (deckCardTemplateJson === undefined) {
      const tplMap = await getDeckTemplateMap([id]);
      deckCardTemplateJson = tplMap.get(id) ?? null;
    }

    return NextResponse.json({
      deck: {
        ...deck,
        cardTemplateJson: deckCardTemplateJson,
        notes,
        totalFilteredNotes,
        noteCounts,
        breadcrumbs,
        subdecks,
        stats,
      },
    });
  } catch (err) {
    console.error("GET /api/decks/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to load deck" },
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
    if (Array.isArray(body.subdeckOrder)) {
      const order = body.subdeckOrder;
      if (!order.every((item: unknown) => typeof item === "string") || new Set(order).size !== order.length) {
        return NextResponse.json({ error: "Urutan subdeck tidak valid." }, { status: 400 });
      }
      const siblings = await prisma.deck.findMany({ where: { parentId: id }, select: { id: true } });
      const siblingIds = new Set(siblings.map((item) => item.id));
      if (order.length !== siblingIds.size || order.some((childId: string) => !siblingIds.has(childId))) {
        return NextResponse.json({ error: "Urutan harus berisi semua subdeck dari parent ini." }, { status: 400 });
      }
      await prisma.$transaction(order.map((childId: string, index: number) =>
        prisma.$executeRaw`UPDATE "Deck" SET "sortOrder" = ${index} WHERE "id" = ${childId} AND "parentId" = ${id}`
      ));
      return NextResponse.json({ ok: true });
    }
    const parsedLimit =
      body.dailyReviewLimit === null || body.dailyReviewLimit === ""
        ? null
        : body.dailyReviewLimit !== undefined
          ? Math.max(1, Math.min(5000, Math.round(Number(body.dailyReviewLimit))))
          : undefined;
    const normalizedLimit =
      parsedLimit !== undefined && parsedLimit !== null && Number.isNaN(parsedLimit)
        ? null
        : parsedLimit;
    const parsedMaximumInterval =
      body.maximumInterval === null || body.maximumInterval === ""
        ? null
        : body.maximumInterval !== undefined
          ? Number(body.maximumInterval)
          : undefined;
    if (
      parsedMaximumInterval !== undefined &&
      parsedMaximumInterval !== null &&
      (!Number.isInteger(parsedMaximumInterval) ||
        parsedMaximumInterval < 7 ||
        parsedMaximumInterval > 3650)
    ) {
      return NextResponse.json(
        { error: "Batas maksimum interval harus 7–3650 hari." },
        { status: 400 }
      );
    }
    const normalizedMaximumInterval = parsedMaximumInterval;

    let normalizedName: string | undefined;
    if (body.name !== undefined) {
      normalizedName = String(body.name).trim();
      if (!normalizedName) {
        return NextResponse.json(
          { error: "Nama deck tidak boleh kosong" },
          { status: 400 }
        );
      }
    }

    let nextParentId: string | null | undefined;
    if (body.parentId !== undefined) {
      nextParentId = body.parentId ? String(body.parentId).trim() : null;
      if (nextParentId !== null) {
        if (nextParentId === id) {
          return NextResponse.json(
            { error: "Deck tidak bisa dipindahkan ke dirinya sendiri" },
            { status: 400 }
          );
        }
        const targetParent = await prisma.deck.findUnique({
          where: { id: nextParentId },
          select: { id: true },
        });
        if (!targetParent) {
          return NextResponse.json(
            { error: "Parent deck tidak ditemukan" },
            { status: 404 }
          );
        }
        const descendants = await getDescendantDeckIds(id);
        if (descendants.includes(nextParentId)) {
          return NextResponse.json(
            { error: "Deck tidak bisa dipindahkan ke dalam subdeck-nya sendiri" },
            { status: 400 }
          );
        }
      }
    }

    const baseData = {
      ...(normalizedName !== undefined ? { name: normalizedName } : {}),
      ...(body.description !== undefined
        ? { description: body.description ? String(body.description).trim() : null }
        : {}),
      ...(body.category !== undefined ? { category: String(body.category) } : {}),
      ...(nextParentId !== undefined ? { parentId: nextParentId } : {}),
    };
    const nextPinned =
      body.pinned !== undefined ? Boolean(body.pinned) : undefined;
    let nextCardTemplate: string | null | undefined;
    if (body.cardTemplateJson !== undefined) {
      if (body.cardTemplateJson === null || body.cardTemplateJson === "") {
        nextCardTemplate = null;
      } else {
        const raw =
          typeof body.cardTemplateJson === "string"
            ? body.cardTemplateJson
            : JSON.stringify(body.cardTemplateJson);
        const templateError = validateDeckCardTemplate(raw);
        if (templateError) {
          return NextResponse.json(
            { error: templateError },
            { status: 400 }
          );
        }
        const template = parseDeckCardTemplate(raw);
        if (template.roles) {
          const subtreeIds = await getDescendantDeckIds(id);
          const usedNoteTypes = await prisma.noteType.findMany({
            where: { notes: { some: { deckId: { in: subtreeIds } } } },
            select: { fieldsJson: true },
          });
          const availableKeys = new Set(
            usedNoteTypes.flatMap((noteType) =>
              parseFieldDefsJson(noteType.fieldsJson).map((field) => field.key)
            )
          );
          if (availableKeys.size > 0) {
            for (const [role, key] of Object.entries(template.roles)) {
              if (key && !availableKeys.has(key)) {
                return NextResponse.json(
                  { error: `Field ${key} untuk ${role} tidak ditemukan pada tipe catatan di deck ini.` },
                  { status: 400 }
                );
              }
            }
          }
        }
        nextCardTemplate = raw;
      }
    }

    try {
      const deck = await prisma.deck.update({
        where: { id },
        data: {
          ...baseData,
          ...(normalizedLimit !== undefined
            ? { dailyReviewLimit: normalizedLimit }
            : {}),
          ...(normalizedMaximumInterval !== undefined
            ? { maximumInterval: normalizedMaximumInterval }
            : {}),
          ...(nextPinned !== undefined ? { pinned: nextPinned } : {}),
          ...(nextCardTemplate !== undefined
            ? { cardTemplateJson: nextCardTemplate }
            : {}),
        },
      });
      return NextResponse.json({ deck });
    } catch (prismaErr) {
      // Fallback when globalThis.prisma is stale before dev server restart
      if (
        normalizedLimit !== undefined ||
        normalizedMaximumInterval !== undefined ||
        nextPinned !== undefined ||
        nextCardTemplate !== undefined
      ) {
        const deck =
          Object.keys(baseData).length > 0
            ? await prisma.deck.update({ where: { id }, data: baseData })
            : await prisma.deck.findUnique({ where: { id } });
        if (normalizedLimit !== undefined) {
          await prisma.$executeRaw`UPDATE "Deck" SET "dailyReviewLimit" = ${normalizedLimit} WHERE "id" = ${id}`;
        }
        if (normalizedMaximumInterval !== undefined) {
          await prisma.$executeRaw`UPDATE "Deck" SET "maximumInterval" = ${normalizedMaximumInterval} WHERE "id" = ${id}`;
        }
        if (nextPinned !== undefined) {
          await prisma.$executeRaw`UPDATE "Deck" SET "pinned" = ${nextPinned ? 1 : 0} WHERE "id" = ${id}`;
        }
        if (nextCardTemplate !== undefined) {
          await prisma.$executeRaw`UPDATE "Deck" SET "cardTemplateJson" = ${nextCardTemplate} WHERE "id" = ${id}`;
        }
        return NextResponse.json({
          deck: {
            ...deck,
            ...(normalizedLimit !== undefined
              ? { dailyReviewLimit: normalizedLimit }
              : {}),
            ...(normalizedMaximumInterval !== undefined
              ? { maximumInterval: normalizedMaximumInterval }
              : {}),
            ...(nextPinned !== undefined ? { pinned: nextPinned } : {}),
            ...(nextCardTemplate !== undefined
              ? { cardTemplateJson: nextCardTemplate }
              : {}),
          },
        });
      }
      throw prismaErr;
    }
  } catch (err) {
    console.error("PATCH /api/decks/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to update deck" },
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
    await prisma.deck.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/decks/[id] error:", err);
    return NextResponse.json(
      { error: "Failed to delete deck" },
      { status: 500 }
    );
  }
}
