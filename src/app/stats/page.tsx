"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Calendar,
  Flame,
  Layers,
  ShieldCheck,
  TrendingUp,
  Trophy,
} from "lucide-react";

interface HeatmapDay {
  date: string;
  count: number;
  fsrsCount: number;
  freeCount: number;
  accuracy: number;
}

interface RecentDay {
  date: string;
  count: number;
  fsrsCount: number;
  freeCount: number;
  accuracy: number;
  avgSec: number;
}

interface StatsResponse {
  currentStreak: number;
  longestStreak: number;
  todayReviews: number;
  totalReviews: number;
  activeDays: number;
  avgPerActiveDay: number;
  ratingCounts: { again: number; hard: number; good: number; easy: number };
  masterySummary: {
    totalCards: number;
    newCards: number;
    learningCards: number;
    reviewCards: number;
    masteredCards: number;
  };
  heatmap: HeatmapDay[];
  recentDays: RecentDay[];
}

function getHeatColor(count: number): string {
  if (count <= 0)
    return "bg-stone-200/80 dark:bg-stone-800/80";
  if (count <= 5)
    return "bg-emerald-200 dark:bg-emerald-950/90 border border-emerald-300/60 dark:border-emerald-800/70";
  if (count <= 15)
    return "bg-emerald-400 dark:bg-emerald-700";
  if (count <= 30)
    return "bg-emerald-500 dark:bg-emerald-500";
  return "bg-emerald-600 dark:bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.45)]";
}

function formatDateId(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString("id-ID", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function StatsPage() {
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoveredDay, setHoveredDay] = useState<HeatmapDay | null>(null);

  useEffect(() => {
    fetch("/api/stats")
      .then((r) => r.json())
      .then((data) => setStats(data))
      .finally(() => setLoading(false));
  }, []);

  // Group 365 days into Sunday-to-Saturday week columns (GitHub style)
  const weeks = useMemo(() => {
    if (!stats?.heatmap?.length) return [];
    const cols: (HeatmapDay | null)[][] = [];
    let currentWeek: (HeatmapDay | null)[] = [];

    const first = stats.heatmap[0];
    const [fy, fm, fd] = first.date.split("-").map(Number);
    const firstDow = new Date(fy, fm - 1, fd).getDay(); // 0=Sun..6=Sat
    for (let i = 0; i < firstDow; i++) {
      currentWeek.push(null);
    }

    for (const day of stats.heatmap) {
      currentWeek.push(day);
      if (currentWeek.length === 7) {
        cols.push(currentWeek);
        currentWeek = [];
      }
    }
    if (currentWeek.length > 0) {
      while (currentWeek.length < 7) currentWeek.push(null);
      cols.push(currentWeek);
    }
    return cols;
  }, [stats?.heatmap]);

  const monthLabels = useMemo(() => {
    const labels: { colIdx: number; label: string }[] = [];
    let lastMonth = -1;
    weeks.forEach((week, colIdx) => {
      const firstValid = week.find((d) => d !== null);
      if (!firstValid) return;
      const m = Number(firstValid.date.split("-")[1]);
      if (m !== lastMonth) {
        lastMonth = m;
        const dt = new Date(2026, m - 1, 1);
        labels.push({
          colIdx,
          label: dt.toLocaleDateString("id-ID", { month: "short" }),
        });
      }
    });
    return labels;
  }, [weeks]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse" />
        <div className="h-48 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse" />
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="p-6 text-sm text-stone-500">Gagal memuat statistik.</div>
    );
  }

  const totalRatings =
    stats.ratingCounts.again +
    stats.ratingCounts.hard +
    stats.ratingCounts.good +
    stats.ratingCounts.easy;
  const retentionRate =
    totalRatings > 0
      ? Math.round(
          ((stats.ratingCounts.good + stats.ratingCounts.easy) / totalRatings) *
            100
        )
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-900 dark:hover:text-stone-200 mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Kembali ke Deck
          </Link>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
            Streak &amp; Aktivitas Belajar
          </h1>
        </div>
      </div>

      {/* Top Streak Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-4">
          <div className="flex items-center gap-1.5 text-xs text-stone-500">
            <Flame className="w-4 h-4 text-amber-500" />
            Streak Saat Ini
          </div>
          <div className="text-2xl font-bold mt-1 tabular-nums">
            {stats.currentStreak}{" "}
            <span className="text-xs font-normal text-stone-400">hari</span>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-4">
          <div className="flex items-center gap-1.5 text-xs text-stone-500">
            <Trophy className="w-4 h-4 text-amber-400" />
            Streak Terpanjang
          </div>
          <div className="text-2xl font-bold mt-1 tabular-nums">
            {stats.longestStreak}{" "}
            <span className="text-xs font-normal text-stone-400">hari</span>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-4">
          <div className="flex items-center gap-1.5 text-xs text-stone-500">
            <Layers className="w-4 h-4 text-indigo-500" />
            Total Review (1 Thn)
          </div>
          <div className="text-2xl font-bold mt-1 tabular-nums">
            {stats.totalReviews}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-4">
          <div className="flex items-center gap-1.5 text-xs text-stone-500">
            <TrendingUp className="w-4 h-4 text-emerald-500" />
            Rata-rata / Hari Aktif
          </div>
          <div className="text-2xl font-bold mt-1 tabular-nums">
            {stats.avgPerActiveDay}{" "}
            <span className="text-xs font-normal text-stone-400">kartu</span>
          </div>
        </div>
      </div>

      {/* GitHub-Style Activity Heatmap Calendar */}
      <section className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-emerald-500" />
            <h2 className="text-sm font-bold">
              Kalender Review ({stats.activeDays} hari aktif)
            </h2>
          </div>

          <div className="text-xs text-stone-500 dark:text-stone-400 min-h-[1.25rem]">
            {hoveredDay ? (
              <span>
                <span className="font-semibold text-stone-800 dark:text-stone-200">
                  {formatDateId(hoveredDay.date)}
                </span>{" "}
                —{" "}
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {hoveredDay.count} kartu
                </span>
                {hoveredDay.count > 0 &&
                  ` (${hoveredDay.fsrsCount} FSRS, ${hoveredDay.freeCount} Knowt • ${hoveredDay.accuracy}% tepat)`}
              </span>
            ) : (
              <span>Arahkan kursor / ketuk kotak tanggal untuk detail</span>
            )}
          </div>
        </div>

        <div className="overflow-x-auto pb-2">
          <div className="inline-flex flex-col gap-1.5 min-w-max">
            {/* Month Labels */}
            <div className="flex gap-[3px] pl-7 text-[10px] text-stone-400">
              {weeks.map((_, colIdx) => {
                const match = monthLabels.find((m) => m.colIdx === colIdx);
                return (
                  <div key={colIdx} className="w-[13px] overflow-visible">
                    {match ? match.label : ""}
                  </div>
                );
              })}
            </div>

            {/* Day Labels + Grid */}
            <div className="flex gap-1.5">
              <div className="flex flex-col justify-between text-[10px] text-stone-400 py-0.5 w-5 shrink-0">
                <span>Min</span>
                <span>Sel</span>
                <span>Kam</span>
                <span>Sab</span>
              </div>

              <div className="flex gap-[3px]">
                {weeks.map((week, colIdx) => (
                  <div key={colIdx} className="flex flex-col gap-[3px]">
                    {week.map((day, rowIdx) =>
                      day ? (
                        <button
                          key={day.date}
                          type="button"
                          onMouseEnter={() => setHoveredDay(day)}
                          onFocus={() => setHoveredDay(day)}
                          onClick={() => setHoveredDay(day)}
                          title={`${formatDateId(day.date)}: ${day.count} review`}
                          className={`w-[13px] h-[13px] rounded-[3px] transition-transform hover:scale-125 focus:outline-none ${getHeatColor(
                            day.count
                          )}`}
                        />
                      ) : (
                        <div key={rowIdx} className="w-[13px] h-[13px]" />
                      )
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="flex items-center justify-between text-[11px] text-stone-400 pt-1">
          <span>Hari ini: {stats.todayReviews} kartu direview</span>
          <div className="flex items-center gap-1.5">
            <span>Sedikit</span>
            {[0, 3, 10, 22, 40].map((sample) => (
              <span
                key={sample}
                className={`w-3 h-3 rounded-[3px] ${getHeatColor(sample)}`}
              />
            ))}
            <span>Banyak</span>
          </div>
        </div>
      </section>

      {/* Bottom 2-Column: Mastery & Accuracy + Daily Log */}
      <div className="grid md:grid-cols-2 gap-4">
        {/* Mastery & Rating Distribution */}
        <section className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-amber-500" />
              Ringkasan Penguasaan &amp; Retensi
            </h2>
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {retentionRate}% tepat
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 p-3">
              <div className="text-stone-400">Lulus Sistem (Mastered)</div>
              <div className="text-lg font-bold text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
                {stats.masterySummary.masteredCards}
                <span className="text-xs font-normal text-stone-400">
                  {" "}
                  / {stats.masterySummary.totalCards}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 p-3">
              <div className="text-stone-400">Status Kartu</div>
              <div className="flex items-center gap-2 mt-1 font-semibold tabular-nums">
                <span className="text-sky-600 dark:text-sky-400">
                  {stats.masterySummary.newCards} New
                </span>
                <span className="text-rose-600 dark:text-rose-400">
                  {stats.masterySummary.learningCards} Learn
                </span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  {stats.masterySummary.reviewCards} Rev
                </span>
              </div>
            </div>
          </div>

          {/* Rating Breakdown */}
          <div className="space-y-2 pt-1">
            <div className="text-[11px] font-medium text-stone-400">
              Distribusi Penilaian ({totalRatings} total)
            </div>
            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 py-2">
                <div className="text-[10px] text-rose-600 dark:text-rose-400">
                  Again
                </div>
                <div className="font-bold tabular-nums">
                  {stats.ratingCounts.again}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 py-2">
                <div className="text-[10px] text-amber-700 dark:text-amber-400">
                  Hard
                </div>
                <div className="font-bold tabular-nums">
                  {stats.ratingCounts.hard}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 py-2">
                <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                  Good
                </div>
                <div className="font-bold tabular-nums">
                  {stats.ratingCounts.good}
                </div>
              </div>
              <div className="rounded-xl bg-indigo-50 dark:bg-indigo-950/40 py-2">
                <div className="text-[10px] text-indigo-700 dark:text-indigo-400">
                  Easy
                </div>
                <div className="font-bold tabular-nums">
                  {stats.ratingCounts.easy}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Daily Review Log */}
        <section className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-5 space-y-3">
          <h2 className="text-sm font-bold">Log Review Harian</h2>
          {stats.recentDays.length === 0 ? (
            <p className="text-xs text-stone-500 py-6 text-center">
              Belum ada log review. Mulai belajar untuk menyalakan kalender streak Anda!
            </p>
          ) : (
            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
              {stats.recentDays.map((d) => (
                <div
                  key={d.date}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-stone-50 dark:bg-stone-900/60 text-xs"
                >
                  <div>
                    <div className="font-semibold">{formatDateId(d.date)}</div>
                    <div className="text-[11px] text-stone-400">
                      {d.fsrsCount} FSRS • {d.freeCount} Knowt
                      {d.avgSec > 0 ? ` • ~${d.avgSec} dtk` : ""}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {d.count} kartu
                    </div>
                    <div className="text-[11px] text-stone-400 tabular-nums">
                      {d.accuracy}% tepat
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
