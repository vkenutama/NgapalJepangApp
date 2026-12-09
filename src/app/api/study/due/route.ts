import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import {
  parseDeckCardTemplate,
  resolveStudyFieldRoles,
} from "@/lib/deck-field-layout";
import { getDeckTemplateMap } from "@/lib/deck-template-db";
import { getDescendantDeckIds } from "@/lib/deck-tree";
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

    const [rawCards, allDecks, settings, todayLogs, allowedDeckIdsList] =
      await Promise.all([
        prisma.card.findMany({
          where: {
            suspended: false,
            OR: [
              { state: 0 },
              { state: { in: [1, 3] }, due: { lte: learnAheadCutoff } },
              { state: 2, due: { lte: now } },
            ],
          },
          orderBy: [{ due: "asc" }, { createdAt: "asc" }],
          include: {
            deck: {
              select: { id: true, name: true },
            },
            note: {
              select: {
                id: true,
                fieldsJson: true,
                tags: true,
                noteType: {
                  select: {
                    frontField: true,
                    backField: true,
                    kind: true,
                    fieldsJson: true,
                  },
                },
              },
            },
          },
        }),
        prisma.deck.findMany({
          select: { id: true, name: true, parentId: true },
        }),
        prisma.appSettings.findUnique({
          where: { id: "default" },
          select: { dailyReviewLimit: true },
        }),
        prisma.reviewLog.findMany({
          where: {
            fsrsApplied: true,
            reviewedAt: { gte: startOfToday },
          },
          select: {
            card: { select: { deckId: true } },
          },
        }),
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

    const reviewedTodayByDeck = new Map<string, number>();
    for (const log of todayLogs) {
      const dId = log.card.deckId;
      reviewedTodayByDeck.set(dId, (reviewedTodayByDeck.get(dId) ?? 0) + 1);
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

    // Group raw cards and today's completed reviews by root deck
    const rawByRoot = new Map<string, typeof rawCards>();
    for (const c of rawCards) {
      const root = getRootDeck(c.deck.id);
      const list = rawByRoot.get(root.id) ?? [];
      list.push(c);
      rawByRoot.set(root.id, list);
    }

    const reviewedByRoot = new Map<string, number>();
    for (const [dId, count] of reviewedTodayByDeck.entries()) {
      const root = getRootDeck(dId);
      reviewedByRoot.set(root.id, (reviewedByRoot.get(root.id) ?? 0) + count);
    }

    const globalDailyLimit = settings?.dailyReviewLimit ?? 200;
    const cappedCards: typeof rawCards = [];

    for (const [rootId, rootCards] of rawByRoot.entries()) {
      const rootLimit = dailyLimitByDeck.get(rootId) ?? globalDailyLimit;
      const reviewedInSubtree = reviewedByRoot.get(rootId) ?? 0;
      const remainingToday = Math.max(0, rootLimit - reviewedInSubtree);

      const learning = rootCards
        .filter((c) => c.state === 1 || c.state === 3)
        .sort((a, b) => a.due.getTime() - b.due.getTime());
      const reviewDue = rootCards
        .filter((c) => c.state === 2)
        .sort((a, b) => a.due.getTime() - b.due.getTime());
      const newCards = rootCards
        .filter((c) => c.state === 0)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

      const cappedReviewAndNew = [...reviewDue, ...newCards].slice(
        0,
        remainingToday
      );
      const selected = [...learning, ...cappedReviewAndNew];
      if (selected.length > 0) cappedCards.push(...selected);
    }

    const templateMap = await getDeckTemplateMap(
      Array.from(new Set(cappedCards.map((c) => c.deck.id)))
    );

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

    const resolvedAll = cappedCards.map((c) => {
      const isNew = c.state === 0;
      const isLearning = c.state === 1 || c.state === 3;
      if (isNew) newTotal++;
      else if (isLearning) learningTotal++;
      else reviewDueTotal++;

      if (!allowedDeckSet || allowedDeckSet.has(c.deck.id)) {
        if (isNew) scopedNewTotal++;
        else scopedDueTotal++;
      }

      const root = getRootDeck(c.deck.id);
      const deckPath = getDeckPath(c.deck.id) || c.deck.name;
      const group = rootGroupMap.get(root.id) ?? {
        id: root.id,
        name: root.name,
        dueCount: 0,
        newCount: 0,
        subdecks: new Map(),
      };
      if (isNew) group.newCount++;
      else group.dueCount++;

      if (c.deck.id !== root.id) {
        const sub = group.subdecks.get(c.deck.id) ?? {
          id: c.deck.id,
          name: c.deck.name,
          path: deckPath,
          dueCount: 0,
          newCount: 0,
        };
        if (isNew) sub.newCount++;
        else sub.dueCount++;
        group.subdecks.set(c.deck.id, sub);
      }
      rootGroupMap.set(root.id, group);

      const fields = parseFieldsJson(c.note.fieldsJson);
      const template = parseDeckCardTemplate(
        templateMap.get(c.deck.id) ?? null
      );
      const roles = resolveStudyFieldRoles(
        c.note.noteType,
        fields,
        template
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

    const filtered = resolvedAll.filter((item) => {
      if (tab === "due" && item.state === 0) return false;
      if (tab === "new" && item.state !== 0) return false;
      if (allowedDeckSet && !allowedDeckSet.has(item.deckId)) return false;
      if (q) {
        const hay = `${item.front} ${item.reading} ${item.back} ${item.tags} ${item.deckPath}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (tab === "new") {
      filtered.sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
    } else if (tab === "due") {
      filtered.sort(
        (a, b) => new Date(a.due).getTime() - new Date(b.due).getTime()
      );
    }

    const totalItems = filtered.length;
    const startIdx = (page - 1) * pageSize;
    const items = filtered.slice(startIdx, startIdx + pageSize);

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
