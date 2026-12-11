import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { previewFsrsGrades } from "@/lib/fsrs";
import { getDescendantDeckIds } from "@/lib/deck-tree";
import {
  parseDeckCardTemplate,
  resolveStudyFieldRoles,
} from "@/lib/deck-field-layout";
import { getDeckTemplateMap } from "@/lib/deck-template-db";
import { parseNoteConfig } from "@/lib/card-config";
import { parseFieldsJson } from "@/lib/types";
import {
  getApplicableCoreSkills,
  parseCardSkillStats,
  pickAdaptiveCoreSkill,
  SKILL_LABELS,
  type CoreSkillKey,
} from "@/lib/skill-mastery";

export async function GET(req: NextRequest) {
  try {
    await ensureDefaults();
    const { searchParams } = new URL(req.url);
    const deckId = searchParams.get("deckId");
    const deckIdsParam = searchParams.get("deckIds");
    const cardIdsParam = searchParams.get("cardIds");
    const mode = searchParams.get("mode") || "fsrs";
    const includeNew = searchParams.get("includeNew") !== "false";
    const aheadDays = Number(searchParams.get("aheadDays") || "3");
    const rawLimit = searchParams.get("limit");
    const isAllLimit = rawLimit === "all" || (rawLimit === null && mode === "fsrs");
    const parsedLimit = Number(rawLimit || "50");
    const limit = isAllLimit
      ? 2000
      : Math.min(2000, Math.max(1, Number.isFinite(parsedLimit) ? parsedLimit : 50));

    const explicitDeckIds = deckIdsParam
      ? deckIdsParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : null;

    const explicitCardIds = cardIdsParam
      ? Array.from(
          new Set(
            cardIdsParam
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          )
        ).slice(0, 200)
      : null;

    const [settings, resolvedSubtreeIds] = await Promise.all([
      prisma.appSettings
        .findUnique({ where: { id: "default" } })
        .then((s) => s!),
      explicitDeckIds && explicitDeckIds.length > 0
        ? Promise.resolve(explicitDeckIds)
        : deckId && deckId !== "all"
          ? getDescendantDeckIds(deckId)
          : Promise.resolve(null),
    ]);

    const now = new Date();
    const deckIds = resolvedSubtreeIds;
    const whereBase = {
      suspended: false,
      ...(deckIds ? { deckId: { in: deckIds } } : {}),
    };

    const targetDeckPromise =
      deckId && deckId !== "all"
        ? prisma.deck.findUnique({
            where: { id: deckId },
            select: {
              name: true,
              description: true,
              category: true,
              dailyReviewLimit: true,
              maximumInterval: true,
              parent: {
                select: {
                  name: true,
                },
              },
            },
          })
        : Promise.resolve(null);

    const allSubtreeCardsPromise = prisma.card.findMany({
      where: whereBase,
      select: { state: true, due: true },
    });

    let cards;
    const weakSelection = new Map<string, { skillKey: CoreSkillKey; reason: string; challengeType: string }>();
    let fsrsMetaContext: {
      effectiveDailyReviewLimit: number;
      reviewedTodayCount: number;
      remainingToday: number;
      learnAheadCutoff: Date;
      learningServed: number;
      nonLearningServed: number;
    } | null = null;

    if (explicitCardIds && explicitCardIds.length > 0) {
      cards = await prisma.card.findMany({
        where: {
          suspended: false,
          id: { in: explicitCardIds },
        },
        include: {
          note: {
            include: { noteType: true },
          },
          deck: { select: { id: true, name: true, maximumInterval: true } },
        },
      });
    } else if (mode === "free") {
      // Knowt-style Free Practice: pull all active cards from deck (shuffled on client or here)
      cards = await prisma.card.findMany({
        where: whereBase,
        include: {
          note: {
            include: { noteType: true },
          },
          deck: { select: { id: true, name: true, maximumInterval: true } },
        },
        take: limit,
      });
    } else if (mode === "weak") {
      const pool = await prisma.card.findMany({
        where: whereBase,
        include: {
          note: { include: { noteType: true } },
          deck: { select: { id: true, name: true, maximumInterval: true } },
        },
        take: 10000,
      });
      const weakTemplates = await getDeckTemplateMap(Array.from(new Set(pool.map((card) => card.deckId))));
      const ranked = pool.map((card) => {
        const fields = parseFieldsJson(card.note.fieldsJson);
        const template = parseDeckCardTemplate(weakTemplates.get(card.deckId) ?? null);
        const roles = resolveStudyFieldRoles(
          card.note.noteType,
          fields,
          template,
          parseNoteConfig(card.note.cardConfigJson)
        );
        const applicable = getApplicableCoreSkills({
          fields,
          roles,
          reverse: card.direction === "reverse",
        });
        const stats = parseCardSkillStats(card.skillStatsJson, {
          masteryStage: card.masteryStage,
          masteryScore: card.masteryScore,
          readingHits: card.readingHits,
          recallHits: card.recallHits,
        });
        const struggling = applicable.filter(key => stats[key].attempts > 0 && stats[key].score < 75);
        const { skill } = pickAdaptiveCoreSkill(stats, struggling.length ? struggling : applicable, now.getTime());
        const skillProgress = stats[skill];
        const lastTestedMs = skillProgress.lastTestedAt
          ? new Date(skillProgress.lastTestedAt).getTime()
          : Number.NaN;
        const daysSince = Number.isFinite(lastTestedMs)
          ? Math.max(0, (now.getTime() - lastTestedMs) / 86_400_000)
          : 30;
        const priority = (struggling.length ? 1000 : 0) +
          (100 - skillProgress.score) * 4 + Math.min(30, daysSince);
        const challengeType = skill === "reading" ? "type_reading"
          : skill === "recall" ? "type_meaning"
            : skill === "production" ? "cloze_context" : "quiz_meaning";
        weakSelection.set(card.id, {
          skillKey: skill,
          reason: `Fokus: ${SKILL_LABELS[skill]} — ${skillProgress.attempts === 0 ? "belum diuji" : `skor ${skillProgress.score}%`}`,
          challengeType,
        });
        return { card, priority, untested: skillProgress.attempts === 0 };
      });
      ranked.sort((a, b) => b.priority - a.priority || a.card.due.getTime() - b.card.due.getTime());
      const selected = ranked.slice(0, limit);
      if (selected.length >= 5 && selected.every(item => !item.untested)) {
        const probe = ranked.find(item => item.untested);
        if (probe) selected[selected.length - 1] = probe;
      }
      cards = selected.map(({ card }) => card);
    } else if (mode === "learn") {
      // Dedicated first-time Learn queue: only New cards (state: 0)
      const learnLimit = Math.min(limit, Math.max(1, settings.dailyNewLimit));
      cards = await prisma.card.findMany({
        where: {
          ...whereBase,
          state: 0,
        },
        orderBy: { createdAt: "asc" },
        include: {
          note: {
            include: { noteType: true },
          },
          deck: { select: { id: true, name: true, maximumInterval: true } },
        },
        take: learnLimit,
      });
    } else if (mode === "extra_ahead") {
      // Extra Review / Review Ahead: include due cards + upcoming cards within aheadDays + new cards
      const futureCutoff = new Date(
        now.getTime() + aheadDays * 24 * 60 * 60 * 1000
      );
      cards = await prisma.card.findMany({
        where: {
          ...whereBase,
          OR: [{ state: 0 }, { due: { lte: futureCutoff } }],
        },
        orderBy: [{ state: "desc" }, { due: "asc" }],
        include: {
          note: {
            include: { noteType: true },
          },
          deck: { select: { id: true, name: true, maximumInterval: true } },
        },
        take: limit,
      });
    } else {
      // Standard FSRS due queue: learning/relearning (within 30m learn-ahead) + review due now + new cards,
      // capped by per-deck dailyReviewLimit (if set) or global settings.dailyReviewLimit minus today's completed FSRS reviews.
      const startOfToday = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
      );
      const [targetDeck, reviewedTodayCount] = await Promise.all([
        targetDeckPromise,
        prisma.reviewLog.count({
          where: {
            fsrsApplied: true,
            reviewedAt: { gte: startOfToday },
            ...(deckIds ? { card: { deckId: { in: deckIds } } } : {}),
          },
        }),
      ]);

      let targetDeckLimit: number | null | undefined = (
        targetDeck as { dailyReviewLimit?: number | null } | null
      )?.dailyReviewLimit;
      if (deckId && deckId !== "all" && targetDeckLimit === undefined) {
        const rows = await prisma.$queryRaw<
          { dailyReviewLimit: number | null }[]
        >`SELECT "dailyReviewLimit" FROM "Deck" WHERE "id" = ${deckId}`;
        targetDeckLimit = rows[0]?.dailyReviewLimit ?? null;
      }

      const effectiveDailyReviewLimit =
        targetDeckLimit ?? settings.dailyReviewLimit;
      const remainingToday = Math.max(
        0,
        effectiveDailyReviewLimit - reviewedTodayCount
      );

      const learnAheadCutoff = new Date(now.getTime() + 30 * 60 * 1000);
      const maxBatch = isAllLimit ? 2000 : limit;

      // Learning / Relearning cards (state 1 & 3) are never blocked by dailyReviewLimit
      const learningCards = await prisma.card.findMany({
        where: {
          ...whereBase,
          state: { in: [1, 3] },
          due: { lte: learnAheadCutoff },
        },
        orderBy: { due: "asc" },
        include: {
          note: {
            include: { noteType: true },
          },
          deck: { select: { id: true, name: true, maximumInterval: true } },
        },
        take: maxBatch,
      });

      const reviewTake = Math.min(
        remainingToday,
        Math.max(0, maxBatch - learningCards.length)
      );
      const reviewDueCards =
        reviewTake > 0
          ? await prisma.card.findMany({
              where: {
                ...whereBase,
                state: 2,
                due: { lte: now },
              },
              orderBy: { due: "asc" },
              include: {
                note: {
                  include: { noteType: true },
                },
                deck: { select: { id: true, name: true, maximumInterval: true } },
              },
              take: reviewTake,
            })
          : [];

      const remainingAfterReview = Math.max(
        0,
        remainingToday - reviewDueCards.length
      );
      const newTake = Math.min(
        remainingAfterReview,
        Math.max(0, maxBatch - learningCards.length - reviewDueCards.length)
      );

      const newCards =
        includeNew && newTake > 0
          ? await prisma.card.findMany({
              where: {
                ...whereBase,
                state: 0,
              },
              orderBy: { createdAt: "asc" },
              include: {
                note: {
                  include: { noteType: true },
                },
                deck: { select: { id: true, name: true, maximumInterval: true } },
              },
              take: newTake,
            })
          : [];

      cards = [...learningCards, ...reviewDueCards, ...newCards].slice(
        0,
        maxBatch
      );
      fsrsMetaContext = {
        effectiveDailyReviewLimit,
        reviewedTodayCount,
        remainingToday,
        learnAheadCutoff,
        learningServed: learningCards.length,
        nonLearningServed: reviewDueCards.length + newCards.length,
      };
    }

    const neededTemplateDeckIds = Array.from(
      new Set([
        ...cards.map((c) => c.deck.id),
        ...(deckId && deckId !== "all" ? [deckId] : []),
      ])
    );
    const [templateMap, allSubtreeCards, targetDeckInfo, distractorSampleCards] =
      await Promise.all([
        getDeckTemplateMap(neededTemplateDeckIds),
        allSubtreeCardsPromise,
        targetDeckPromise,
        cards.length > 0 && cards.length < 12
          ? prisma.card.findMany({
              where: whereBase,
              select: {
                id: true,
                direction: true,
                deckId: true,
                note: {
                  select: {
                    fieldsJson: true,
                    cardConfigJson: true,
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
              },
              take: 40,
            })
          : Promise.resolve([]),
      ]);

    const distractorPool = {
      meanings: new Set<string>(),
      fronts: new Set<string>(),
      setsuzoku: new Set<string>(),
    };
    for (const sc of distractorSampleCards) {
      const f = parseFieldsJson(sc.note.fieldsJson);
      const tmpl = parseDeckCardTemplate(templateMap.get(sc.deckId) ?? null);
      const roles = resolveStudyFieldRoles(
        sc.note.noteType,
        f,
        tmpl,
        parseNoteConfig(sc.note.cardConfigJson)
      );
      const frontStr = (f[roles.frontField] ?? "").trim();
      const meaningStr = (f[roles.meaningField] ?? "").trim();
      const setsuStr = roles.setsuzokuField ? (f[roles.setsuzokuField] ?? "").trim() : "";
      if (frontStr) distractorPool.fronts.add(frontStr);
      if (meaningStr) distractorPool.meanings.add(meaningStr);
      if (setsuStr) distractorPool.setsuzoku.add(setsuStr);
    }

    const enriched = cards.map((card) => ({
      ...card,
      ...(weakSelection.has(card.id) ? {
        queueSkillKey: weakSelection.get(card.id)?.skillKey,
        selectionReason: weakSelection.get(card.id)?.reason,
        queueChallengeType: weakSelection.get(card.id)?.challengeType,
      } : {}),
      deck: {
        ...card.deck,
        cardTemplateJson: templateMap.get(card.deck.id) ?? null,
      },
      gradePreviews: previewFsrsGrades(
        card,
        card.deck.maximumInterval == null
          ? settings
          : { ...settings, maximumInterval: card.deck.maximumInterval },
        now
      ),
    }));

    // Build deck info summary
    let deckInfo: {
      name: string;
      parentName?: string | null;
      description: string | null;
      category: string;
      cardTemplateJson?: string | null;
      totalCards: number;
      newCount: number;
      learningCount: number;
      reviewDueCount: number;
    };

    const newCount = allSubtreeCards.filter((c) => c.state === 0).length;
    const learningCount = allSubtreeCards.filter(
      (c) => c.state === 1 || c.state === 3
    ).length;
    const reviewDueCount = allSubtreeCards.filter(
      (c) => c.state === 2 && c.due <= now
    ).length;

    if (deckId && deckId !== "all") {
      deckInfo = {
        name: targetDeckInfo?.name ?? "Deck",
        parentName: targetDeckInfo?.parent?.name ?? null,
        description: targetDeckInfo?.description ?? null,
        category: targetDeckInfo?.category ?? "mixed",
        cardTemplateJson: templateMap.get(deckId) ?? null,
        totalCards: allSubtreeCards.length,
        newCount,
        learningCount,
        reviewDueCount,
      };
    } else {
      deckInfo = {
        name: "Semua Deck",
        description: "Gabungan kartu dari seluruh koleksi deck Anda.",
        category: "mixed",
        totalCards: allSubtreeCards.length,
        newCount,
        learningCount,
        reviewDueCount,
      };
    }

    const rawLearningDue = fsrsMetaContext
      ? allSubtreeCards.filter(
          (c) =>
            (c.state === 1 || c.state === 3) &&
            c.due <= fsrsMetaContext.learnAheadCutoff
        ).length
      : 0;
    const rawReviewAndNew = fsrsMetaContext
      ? allSubtreeCards.filter(
          (c) =>
            (c.state === 2 && c.due <= now) || (includeNew && c.state === 0)
        ).length
      : 0;
    const totalEligibleDueNow = rawLearningDue + rawReviewAndNew;

    const queueMeta = fsrsMetaContext
      ? {
          effectiveDailyReviewLimit: fsrsMetaContext.effectiveDailyReviewLimit,
          reviewedTodayCount: fsrsMetaContext.reviewedTodayCount,
          remainingToday: fsrsMetaContext.remainingToday,
          totalEligibleDueNow,
          hasMoreDueInDeck:
            rawLearningDue > fsrsMetaContext.learningServed ||
            (rawReviewAndNew > fsrsMetaContext.nonLearningServed &&
              fsrsMetaContext.remainingToday > fsrsMetaContext.nonLearningServed),
          dailyLimitReached:
            fsrsMetaContext.remainingToday <= 0 && rawReviewAndNew > 0,
        }
      : null;

    return NextResponse.json({
      cards: enriched,
      distractorPool: {
        meanings: Array.from(distractorPool.meanings),
        fronts: Array.from(distractorPool.fronts),
        setsuzoku: Array.from(distractorPool.setsuzoku),
      },
      deckInfo,
      queueMeta,
      settings,
      mode,
    });
  } catch (err) {
    console.error("GET /api/study/queue error:", err);
    return NextResponse.json(
      { error: "Failed to load study queue" },
      { status: 500 }
    );
  }
}
