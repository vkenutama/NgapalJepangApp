import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function GET() {
  try {
    await ensureDefaults();

    const now = new Date();
    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);

    const start365 = new Date(todayStart);
    start365.setDate(start365.getDate() - 364);

    const [logs, allCards] = await Promise.all([
      prisma.reviewLog.findMany({
        where: { reviewedAt: { gte: start365 } },
        orderBy: { reviewedAt: "desc" },
        select: {
          reviewedAt: true,
          rating: true,
          fsrsApplied: true,
          responseTimeMs: true,
          systemJudged: true,
        },
      }),
      prisma.card.findMany({
        where: { suspended: false },
        select: {
          state: true,
          masteryScore: true,
          masteryStage: true,
          scheduledDays: true,
        },
      }),
    ]);

    // Aggregate per day
    const dailyMap = new Map<
      string,
      {
        date: string;
        count: number;
        fsrsCount: number;
        freeCount: number;
        goodOrEasy: number;
        totalMs: number;
        msCount: number;
      }
    >();

    const ratingCounts = { again: 0, hard: 0, good: 0, easy: 0 };

    for (const log of logs) {
      const key = toLocalDateKey(new Date(log.reviewedAt));
      const existing = dailyMap.get(key) ?? {
        date: key,
        count: 0,
        fsrsCount: 0,
        freeCount: 0,
        goodOrEasy: 0,
        totalMs: 0,
        msCount: 0,
      };
      existing.count++;
      if (log.fsrsApplied) existing.fsrsCount++;
      else existing.freeCount++;
      if (log.rating >= 3) existing.goodOrEasy++;
      if (log.responseTimeMs > 0) {
        existing.totalMs += log.responseTimeMs;
        existing.msCount++;
      }
      dailyMap.set(key, existing);

      if (log.rating === 1) ratingCounts.again++;
      else if (log.rating === 2) ratingCounts.hard++;
      else if (log.rating === 3) ratingCounts.good++;
      else if (log.rating === 4) ratingCounts.easy++;
    }

    // Calculate current streak & longest streak
    const activeDateKeys = new Set(dailyMap.keys());
    let currentStreak = 0;
    const cursor = new Date(todayStart);
    if (!activeDateKeys.has(toLocalDateKey(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (activeDateKeys.has(toLocalDateKey(cursor))) {
      currentStreak++;
      cursor.setDate(cursor.getDate() - 1);
    }

    let longestStreak = 0;
    let runningStreak = 0;
    const walk = new Date(start365);
    while (walk <= todayStart) {
      if (activeDateKeys.has(toLocalDateKey(walk))) {
        runningStreak++;
        if (runningStreak > longestStreak) longestStreak = runningStreak;
      } else {
        runningStreak = 0;
      }
      walk.setDate(walk.getDate() + 1);
    }

    const todayKey = toLocalDateKey(todayStart);
    const todayReviews = dailyMap.get(todayKey)?.count ?? 0;
    const activeDays = dailyMap.size;
    const totalReviews = logs.length;
    const avgPerActiveDay =
      activeDays > 0 ? Math.round(totalReviews / activeDays) : 0;

    // Build ordered 365-day array for GitHub-style heatmap
    const heatmap: {
      date: string;
      count: number;
      fsrsCount: number;
      freeCount: number;
      accuracy: number;
    }[] = [];

    const iter = new Date(start365);
    while (iter <= todayStart) {
      const k = toLocalDateKey(iter);
      const entry = dailyMap.get(k);
      heatmap.push({
        date: k,
        count: entry?.count ?? 0,
        fsrsCount: entry?.fsrsCount ?? 0,
        freeCount: entry?.freeCount ?? 0,
        accuracy:
          entry && entry.count > 0
            ? Math.round((entry.goodOrEasy / entry.count) * 100)
            : 0,
      });
      iter.setDate(iter.getDate() + 1);
    }

    // Recent active days log (newest first, up to 14)
    const recentDays = Array.from(dailyMap.values())
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .slice(0, 14)
      .map((d) => ({
        date: d.date,
        count: d.count,
        fsrsCount: d.fsrsCount,
        freeCount: d.freeCount,
        accuracy: d.count > 0 ? Math.round((d.goodOrEasy / d.count) * 100) : 0,
        avgSec:
          d.msCount > 0 ? Number((d.totalMs / d.msCount / 1000).toFixed(1)) : 0,
      }));

    const masterySummary = {
      totalCards: allCards.length,
      newCards: allCards.filter((c) => c.state === 0).length,
      learningCards: allCards.filter((c) => c.state === 1 || c.state === 3)
        .length,
      reviewCards: allCards.filter((c) => c.state === 2).length,
      masteredCards: allCards.filter(
        (c) => c.masteryStage === 3 && c.masteryScore >= 85 && c.scheduledDays >= 7
      ).length,
    };

    return NextResponse.json({
      currentStreak,
      longestStreak,
      todayReviews,
      totalReviews,
      activeDays,
      avgPerActiveDay,
      ratingCounts,
      masterySummary,
      heatmap,
      recentDays,
    });
  } catch (err) {
    console.error("GET /api/stats error:", err);
    return NextResponse.json(
      { error: "Gagal memuat statistik" },
      { status: 500 }
    );
  }
}
