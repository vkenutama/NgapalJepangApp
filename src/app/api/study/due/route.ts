import { parseNoteConfig } from "@/lib/card-config";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import {
  parseDeckCardTemplate,
  resolveStudyFieldRoles,
} from "@/lib/deck-field-layout";
import { getDeckTemplateMap } from "@/lib/deck-template-db";
import { getDescendantDeckIds } from "@/lib/deck-tree";
import { getSearchVariants } from "@/lib/search";
import { parseFieldsJson } from "@/lib/types";

export async function GET(req: NextRequest) {
  try {
    await ensureDefaults();
    const { searchParams } = new URL(req.url);
    const tab = (searchParams.get("tab") || "due") as "due" | "new" | "all";
    const deckId = (searchParams.get("deckId") || "").trim();
    const q = (searchParams.get("q") || "").trim().toLowerCase();
    const page = Math.max(1, Number(searchParams.get("page") || "1"));
    const pageSize = Math.min(
      100,
      Math.max(10, Number(searchParams.get("pageSize") || "50"))
    );

    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const learnAheadCutoff = new Date(now.getTime() + 30 * 60 * 1000);

    const [allDecks, settings, todayReviews, allowedDeckIdsList] =
      await Promise.all([
        prisma.deck.findMany({
          select: { id: true, name: true, parentId: true },
        }),
        prisma.appSettings.findUnique({
          where: { id: "default" },
          select: { dailyReviewLimit: true },
        }),
        prisma.$queryRaw<{ deckId: string; count: bigint }[]>`
          SELECT c."deckId", COUNT(*) AS "count"
          FROM "ReviewLog" AS r
          JOIN "Card" AS c ON c."id" = r."cardId"
          WHERE r."fsrsApplied" = 1 AND r."reviewedAt" >= ${startOfToday.toISOString()}
          GROUP BY c."deckId"
        `,
        deckId ? getDescendantDeckIds(deckId) : Promise.resolve(null),
      ]);

    const dailyLimitByDeck = new Map<string, number | null>();
    try {
      const limitRows = await prisma.$queryRaw<
        { id: string; dailyReviewLimit: number | null }[]
      >`SELECT "id", "dailyReviewLimit" FROM "Deck"`;
      for (const r of limitRows) {
        dailyLimitByDeck.set(r.id, r.dailyReviewLimit ?? null);
      }
    } catch {
      // Fallback safely to global limit if raw query fails
    }

    const deckById = new Map(allDecks.map((d) => [d.id, d]));
    const allowedDeckSet = allowedDeckIdsList
      ? new Set(allowedDeckIdsList)
      : null;

    function getDeckPath(id: string): string {
      const names: string[] = [];
      const seen = new Set<string>();
      let curr: string | null = id;
      while (curr && !seen.has(curr)) {
        seen.add(curr);
        const d = deckById.get(curr);
        if (!d) break;
        names.unshift(d.name);
        curr = d.parentId;
      }
      return names.join(" › ");
    }

    function getRootDeck(id: string): { id: string; name: string } {
      const seen = new Set<string>();
      let curr = deckById.get(id);
      while (curr?.parentId && !seen.has(curr.parentId)) {
        seen.add(curr.id);
        const parent = deckById.get(curr.parentId);
        if (!parent) break;
        curr = parent;
      }
      return curr
        ? { id: curr.id, name: curr.name }
        : { id, name: deckById.get(id)?.name ?? "Deck" };
    }

    const rootByDeck = new Map(allDecks.map((deck) => [deck.id, getRootDeck(deck.id)]));
    const reviewedByRoot = new Map<string, number>();
    for (const { deckId, count } of todayReviews) {
      const rootId = rootByDeck.get(deckId)?.id ?? deckId;
      reviewedByRoot.set(rootId, (reviewedByRoot.get(rootId) ?? 0) + Number(count));
    }

    const globalDailyLimit = settings?.dailyReviewLimit ?? 200;
    const deckLimits = Array.from(rootByDeck, ([id, root]) => ({
      id,
      rootId: root.id,
      remaining: Math.max(
        0,
        (dailyLimitByDeck.get(root.id) ?? globalDailyLimit) -
          (reviewedByRoot.get(root.id) ?? 0)
      ),
    }));

    // Apply the root's limit before tab/deck/search filters. Learning cards
    // do not consume that limit, and reviews get their slots before new cards.
    const cappedCards = await prisma.$queryRaw<{
      id: string;
      deckId: string;
      state: number;
      queueTime: number;
    }[]>`
      WITH deck_limits AS (
        SELECT json_extract(value, '$.id') AS id,
               json_extract(value, '$.rootId') AS rootId,
               json_extract(value, '$.remaining') AS remaining
        FROM json_each(${JSON.stringify(deckLimits)})
      ), candidates AS (
        SELECT c."id", c."deckId", c."state", c."due", c."createdAt",
               d.rootId, d.remaining,
               CASE c."state" WHEN 0 THEN 2 WHEN 2 THEN 1 ELSE 0 END AS priority,
               CASE WHEN c."state" = 0
                 THEN CASE WHEN typeof(c."createdAt") IN ('integer', 'real')
                   THEN c."createdAt"
                   ELSE round((julianday(c."createdAt") - 2440587.5) * 86400000)
                 END
                 ELSE CASE WHEN typeof(c."due") IN ('integer', 'real')
                   THEN c."due"
                   ELSE round((julianday(c."due") - 2440587.5) * 86400000)
                 END
               END AS queueTime
        FROM "Card" AS c
        JOIN deck_limits AS d ON d.id = c."deckId"
        WHERE c."suspended" = 0 AND c."state" IN (0, 1, 2, 3)
      ), eligible AS (
        SELECT *, ROW_NUMBER() OVER (ORDER BY "due", "createdAt", "id") AS sourceOrder
        FROM candidates
        WHERE priority = 2
           OR (priority = 0 AND queueTime <= ${learnAheadCutoff.getTime()})
           OR (priority = 1 AND queueTime <= ${now.getTime()})
      ), ranked AS (
        SELECT *,
               MIN(sourceOrder) OVER (PARTITION BY rootId) AS rootOrder,
               ROW_NUMBER() OVER (
                 PARTITION BY rootId, (priority = 0)
                 ORDER BY priority, queueTime, sourceOrder
               ) AS queuePosition
        FROM eligible
      )
      SELECT "id", "deckId", "state", queueTime
      FROM ranked
      WHERE priority = 0 OR queuePosition <= remaining
      ORDER BY rootOrder, priority, queueTime, sourceOrder
    `;

    let learningTotal = 0;
    let reviewDueTotal = 0;
    let newTotal = 0;
    let scopedDueTotal = 0;
    let scopedNewTotal = 0;

    const rootGroupMap = new Map<
      string,
      {
        id: string;
        name: string;
        dueCount: number;
        newCount: number;
        subdecks: Map<
          string,
          {
            id: string;
            name: string;
            path: string;
            dueCount: number;
            newCount: number;
          }
        >;
      }
    >();

    for (const c of cappedCards) {
      const isNew = c.state === 0;
      const isLearning = c.state === 1 || c.state === 3;
      if (isNew) newTotal++;
      else if (isLearning) learningTotal++;
      else reviewDueTotal++;

      if (!allowedDeckSet || allowedDeckSet.has(c.deckId)) {
        if (isNew) scopedNewTotal++;
        else scopedDueTotal++;
      }

      const root = rootByDeck.get(c.deckId) ?? getRootDeck(c.deckId);
      const deckName = deckById.get(c.deckId)?.name ?? "Deck";
      const deckPath = getDeckPath(c.deckId) || deckName;
      const group = rootGroupMap.get(root.id) ?? {
        id: root.id,
        name: root.name,
        dueCount: 0,
        newCount: 0,
        subdecks: new Map(),
      };
      if (isNew) group.newCount++;
      else group.dueCount++;

      if (c.deckId !== root.id) {
        const sub = group.subdecks.get(c.deckId) ?? {
          id: c.deckId,
          name: deckName,
          path: deckPath,
          dueCount: 0,
          newCount: 0,
        };
        if (isNew) sub.newCount++;
        else sub.dueCount++;
        group.subdecks.set(c.deckId, sub);
      }
      rootGroupMap.set(root.id, group);
    }

    const filteredMeta = cappedCards.filter((c) => {
      if (tab === "due" && c.state === 0) return false;
      if (tab === "new" && c.state !== 0) return false;
      if (allowedDeckSet && !allowedDeckSet.has(c.deckId)) return false;
      return true;
    });

    if (tab === "new" || tab === "due") {
      filteredMeta.sort((a, b) => Number(a.queueTime) - Number(b.queueTime));
    }

    const cardInclude = {
      deck: {
        select: { id: true, name: true },
      },
      note: {
        select: {
          id: true,
          cardConfigJson: true,
          fieldsJson: true,
          tags: true,
          noteType: {
            select: {
              id: true,
              frontField: true,
              backField: true,
              kind: true,
              fieldsJson: true,
              studyRolesJson: true,
            },
          },
        },
      },
    } as const;

    let visibleIds = filteredMeta.map((card) => card.id);
    if (q) {
      const searchVariants = getSearchVariants(q);
      const matchedIds = new Set<string>();
      // Keep the existing search matcher and stay within SQLite's bind limit.
      const batchSize = 500;
      for (let offset = 0; offset < visibleIds.length; offset += batchSize) {
        const matches = await prisma.card.findMany({
          where: {
            id: { in: visibleIds.slice(offset, offset + batchSize) },
            note: {
              OR: searchVariants.map((variant) => ({
                searchText: { contains: variant },
              })),
            },
          },
          select: { id: true },
        });
        for (const match of matches) matchedIds.add(match.id);
      }
      visibleIds = visibleIds.filter((id) => matchedIds.has(id));
    }

    const totalItems = visibleIds.length;
    const startIdx = (page - 1) * pageSize;
    const pageIds = visibleIds.slice(startIdx, startIdx + pageSize);
    const fetched = pageIds.length > 0
      ? await prisma.card.findMany({
          where: { id: { in: pageIds } },
          include: cardInclude,
        })
      : [];
    const fetchedById = new Map(fetched.map((card) => [card.id, card]));
    const selectedCards = pageIds
      .map((id) => fetchedById.get(id))
      .filter((card) => card !== undefined);

    const templateMap = await getDeckTemplateMap(
      Array.from(new Set(selectedCards.map((c) => c.deck.id)))
    );

    const items = selectedCards.map((c) => {
      const deckPath = getDeckPath(c.deck.id) || c.deck.name;
      const fields = parseFieldsJson(c.note.fieldsJson);
      const template = parseDeckCardTemplate(
        templateMap.get(c.deck.id) ?? null
      );
      const roles = resolveStudyFieldRoles(
        c.note.noteType,
        fields,
        template, parseNoteConfig(c.note.cardConfigJson)
      );

      return {
        id: c.id,
        noteId: c.note.id,
        deckId: c.deck.id,
        deckName: c.deck.name,
        deckPath,
        state: c.state,
        due: c.due,
        reps: c.reps,
        lapses: c.lapses,
        suspended: c.suspended,
        masteryStage: c.masteryStage,
        masteryScore: c.masteryScore,
        createdAt: c.createdAt,
        front: fields[roles.frontField] ?? "",
        back: fields[roles.meaningField] ?? "",
        reading: roles.readingField ? (fields[roles.readingField] ?? "") : "",
        tags: c.note.tags,
      };
    });

    return NextResponse.json({
      counts: {
        dueTotal: learningTotal + reviewDueTotal,
        learningTotal,
        reviewDueTotal,
        newTotal,
      },
      scopedCounts: {
        dueTotal: scopedDueTotal,
        newTotal: scopedNewTotal,
      },
      decks: Array.from(rootGroupMap.values())
        .map((g) => ({
          id: g.id,
          name: g.name,
          dueCount: g.dueCount,
          newCount: g.newCount,
          subdecks: Array.from(g.subdecks.values()).sort((a, b) =>
            a.name.localeCompare(b.name, "id", { numeric: true })
          ),
        }))
        .sort((a, b) => b.dueCount + b.newCount - (a.dueCount + a.newCount)),
      items,
      totalItems,
      page,
      pageSize,
    });
  } catch (err) {
    console.error("GET /api/study/due error:", err);
    return NextResponse.json(
      { error: "Gagal memuat daftar kartu due & baru" },
      { status: 500 }
    );
  }
}
