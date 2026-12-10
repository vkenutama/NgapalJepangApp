import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { calculateCurrentStreak, toLocalDateKey } from "@/lib/review-stats";

export async function GET(req: NextRequest) {
  try {
    await ensureDefaults();

    const now = new Date();
    const currentYear = now.getFullYear();
    const { searchParams } = new URL(req.url);
    const requestedYear = Number(searchParams.get("year"));
    const selectedYear =
      Number.isInteger(requestedYear) &&
      requestedYear >= 2000 &&
      requestedYear <= currentYear
        ? requestedYear
        : currentYear;

    const todayStart = new Date(now);
    todayStart.setHours(0, 0, 0, 0);

    const yearStart = new Date(selectedYear, 0, 1, 0, 0, 0, 0);
    const yearEndInclusive =
      selectedYear === currentYear
        ? todayStart
        : new Date(selectedYear, 11, 31, 0, 0, 0, 0);
    const yearEndExclusive = new Date(yearEndInclusive);
    yearEndExclusive.setDate(yearEndExclusive.getDate() + 1);

    const [logs, allStreakLogs, allCards] = await Promise.all([
      prisma.reviewLog.findMany({
        where: {
          reviewedAt: {
            gte: yearStart,
            lt: yearEndExclusive,
          },
        },
        orderBy: { reviewedAt: "desc" },
        select: {
          cardId: true,
          reviewedAt: true,
          rating: true,
          fsrsApplied: true,
          responseTimeMs: true,
          systemJudged: true,
          challengeType: true,
          accuracyScore: true,
          peekedFurigana: true,
          stateBefore: true,
          scheduledDaysBefore: true,
          isSessionRetry: true,
        },
      }),
      prisma.reviewLog.findMany({
        orderBy: { reviewedAt: "asc" },
        select: { reviewedAt: true },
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
    const retentionBuckets = [
      { key: "1-6 hari", min: 1, max: 7, attempts: 0, correct: 0 },
      { key: "7-29 hari", min: 7, max: 30, attempts: 0, correct: 0 },
      { key: "30+ hari", min: 30, max: Infinity, attempts: 0, correct: 0 },
    ];
    const skillMap = new Map<string, { attempts: number; correct: number; totalMs: number; timed: number; peeked: number; cardMisses: Map<string, number> }>();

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

      if (log.fsrsApplied && log.stateBefore === 2 && (log.scheduledDaysBefore ?? 0) >= 1) {
        const bucket = retentionBuckets.find(
          (item) => (log.scheduledDaysBefore ?? 0) >= item.min && (log.scheduledDaysBefore ?? 0) < item.max
        );
        if (bucket) {
          bucket.attempts++;
          if (log.rating >= 3) bucket.correct++;
        }
      }

      if (
        log.systemJudged &&
        !log.isSessionRetry &&
        log.challengeType &&
        log.accuracyScore !== null
      ) {
        const existing = skillMap.get(log.challengeType) ?? {
          attempts: 0, correct: 0, totalMs: 0, timed: 0, peeked: 0, cardMisses: new Map<string, number>(),
        };
        existing.attempts++;
        if (log.accuracyScore >= 0.82 && !log.peekedFurigana) existing.correct++;
        if (log.rating === 1) existing.cardMisses.set(log.cardId, (existing.cardMisses.get(log.cardId) ?? 0) + 1);
        if (log.responseTimeMs > 0) {
          existing.totalMs += log.responseTimeMs;
          existing.timed++;
        }
        if (log.peekedFurigana) existing.peeked++;
        skillMap.set(log.challengeType, existing);
      }
    }

    // Calculate all-time current streak & longest streak
    const allDateKeys = new Set<string>();
    let minYear = currentYear;
    for (const l of allStreakLogs) {
      const d = new Date(l.reviewedAt);
      if (d.getFullYear() < minYear) minYear = d.getFullYear();
      allDateKeys.add(toLocalDateKey(d));
    }

    const currentStreak = calculateCurrentStreak(
      allStreakLogs.map((l) => l.reviewedAt),
      todayStart
    );

    let longestStreak = 0;
    if (allStreakLogs.length > 0) {
      const firstDate = new Date(allStreakLogs[0].reviewedAt);
      firstDate.setHours(0, 0, 0, 0);
      let runningStreak = 0;
      const walk = new Date(firstDate);
      while (walk <= todayStart) {
        if (allDateKeys.has(toLocalDateKey(walk))) {
          runningStreak++;
          if (runningStreak > longestStreak) longestStreak = runningStreak;
        } else {
          runningStreak = 0;
        }
        walk.setDate(walk.getDate() + 1);
      }
    }

    const todayKey = toLocalDateKey(todayStart);
    const todayReviews = allStreakLogs.filter(
      (l) => toLocalDateKey(new Date(l.reviewedAt)) === todayKey
    ).length;
    const activeDays = dailyMap.size;
    const totalReviews = logs.length;
    const avgPerActiveDay =
      activeDays > 0 ? Math.round(totalReviews / activeDays) : 0;

    // Build ordered per-year array for GitHub-style heatmap
    const heatmap: {
      date: string;
      count: number;
      fsrsCount: number;
      freeCount: number;
      accuracy: number;
    }[] = [];

    const iter = new Date(yearStart);
    while (iter <= yearEndInclusive) {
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

    const smartReview = {
      retention: retentionBuckets.map((bucket) => ({
        horizon: bucket.key,
        attempts: bucket.attempts,
        accuracy: bucket.attempts > 0 ? Math.round((bucket.correct / bucket.attempts) * 100) : null,
      })),
      bySkill: Array.from(skillMap.entries()).map(([challengeType, value]) => ({
        challengeType,
        attempts: value.attempts,
        accuracy: Math.round((value.correct / value.attempts) * 100),
        avgResponseMs: value.timed > 0 ? Math.round(value.totalMs / value.timed) : 0,
        peekRate: Math.round((value.peeked / value.attempts) * 100),
        leechCount: Array.from(value.cardMisses.values()).filter((misses) => misses >= 3).length,
        weakCardIds: Array.from(value.cardMisses.entries()).filter(([, misses]) => misses >= 2).map(([cardId]) => cardId),
      })).sort((a, b) => a.accuracy - b.accuracy),
    };

    return NextResponse.json({
      selectedYear,
      minYear,
      maxYear: currentYear,
      currentStreak,
      longestStreak,
      todayReviews,
      totalReviews,
      activeDays,
      avgPerActiveDay,
      ratingCounts,
      masterySummary,
      smartReview,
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
