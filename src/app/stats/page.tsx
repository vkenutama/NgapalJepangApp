"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Layers,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trophy,
  Zap,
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
  selectedYear: number;
  minYear: number;
  maxYear: number;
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
  const router = useRouter();
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoveredDay, setHoveredDay] = useState<HeatmapDay | null>(null);
  const [selectedYear, setSelectedYear] = useState<number>(() =>
    new Date().getFullYear()
  );
  const calendarScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/stats?year=${selectedYear}`)
      .then((r) => r.json())
      .then((data) => {
        setStats(data);
        setHoveredDay(null);
      })
      .finally(() => setLoading(false));
  }, [selectedYear]);

  useEffect(() => {
    if (!stats?.heatmap?.length) return;
    const raf = requestAnimationFrame(() => {
      const el = calendarScrollRef.current;
      if (el) {
        el.scrollLeft = el.scrollWidth;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [stats?.heatmap]);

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
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-700 hover:text-stone-950 dark:text-stone-200 dark:hover:text-white transition-colors mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Kembali ke Deck
          </Link>
          <h1 className="text-xl sm:text-2xl font-bold font-editorial tracking-tight">
            Streak &amp; Aktivitas Belajar
          </h1>
        </div>
      </div>

      {/* Top Streak Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div
          className={
            stats.currentStreak > 0
              ? "streak-fire-ring"
              : "rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-4"
          }
        >
          <div className={stats.currentStreak > 0 ? "streak-fire-inner p-4" : "contents"}>
            <div className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
              <Flame
                className={`w-4 h-4 ${
                  stats.currentStreak > 0
                    ? "text-orange-500 drop-shadow-[0_0_6px_rgba(249,115,22,0.75)]"
                    : "text-amber-500"
                }`}
              />
              Streak Saat Ini
            </div>
            <div className="flex items-center justify-between gap-2 mt-1">
              <div className="text-2xl font-bold tabular-nums">
                {stats.currentStreak}{" "}
                <span className="text-xs font-normal text-stone-400">hari</span>
              </div>
              <Link
                href="/reviews/today"
                className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:underline"
              >
                Lihat Log →
              </Link>
            </div>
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
            Total Review ({stats.selectedYear})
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
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-2.5">
          <div className="flex items-center gap-2 md:justify-self-start">
            <Calendar className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-sm font-bold">Kalender</h2>
          </div>

          <div className="flex items-center gap-2 md:justify-self-center">
            {/* Year Switcher */}
            <div className="inline-flex items-center gap-1 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-zinc-900 p-0.5 text-xs">
              <button
                type="button"
                disabled={selectedYear <= stats.minYear}
                onClick={() => setSelectedYear((y) => Math.max(stats.minYear, y - 1))}
                aria-label="Tahun sebelumnya"
                title="Tahun sebelumnya"
                className="p-1 rounded-lg hover:bg-white dark:hover:bg-[#18181B] text-stone-600 dark:text-stone-300 disabled:opacity-35 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2.5 font-semibold tabular-nums text-stone-800 dark:text-stone-100">
                {stats.selectedYear}
              </span>
              <button
                type="button"
                disabled={selectedYear >= stats.maxYear}
                onClick={() => setSelectedYear((y) => Math.min(stats.maxYear, y + 1))}
                aria-label="Tahun berikutnya"
                title="Tahun berikutnya"
                className="p-1 rounded-lg hover:bg-white dark:hover:bg-[#18181B] text-stone-600 dark:text-stone-300 disabled:opacity-35 transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Horizontal Scroll Shift Buttons */}
            <div className="inline-flex items-center gap-1 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-zinc-900 p-0.5 text-xs">
              <button
                type="button"
                onClick={() =>
                  calendarScrollRef.current?.scrollBy({ left: -240, behavior: "smooth" })
                }
                aria-label="Geser kalender ke kiri"
                title="Geser kalender ke kiri"
                className="p-1 rounded-lg hover:bg-white dark:hover:bg-[#18181B] text-stone-600 dark:text-stone-300 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  calendarScrollRef.current?.scrollBy({ left: 240, behavior: "smooth" })
                }
                aria-label="Geser kalender ke kanan"
                title="Geser kalender ke kanan"
                className="p-1 rounded-lg hover:bg-white dark:hover:bg-[#18181B] text-stone-600 dark:text-stone-300 transition-colors"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="text-xs text-stone-500 dark:text-stone-400 min-h-[1.25rem] md:justify-self-end md:text-right">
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

        <div ref={calendarScrollRef} className="overflow-x-auto pb-2">
          <div className="flex flex-col gap-1.5 w-full min-w-max sm:min-w-0">
            {/* Month Labels */}
            <div
              className="grid gap-[3px] pl-[26px] text-[10px] text-stone-400"
              style={{
                gridTemplateColumns: `repeat(${weeks.length}, minmax(12px, 1fr))`,
              }}
            >
              {weeks.map((_, colIdx) => {
                const match = monthLabels.find((m) => m.colIdx === colIdx);
                return (
                  <div key={colIdx} className="overflow-visible whitespace-nowrap">
                    {match ? match.label : ""}
                  </div>
                );
              })}
            </div>

            {/* Day Labels + Grid */}
            <div className="flex gap-1.5 w-full">
              <div className="flex flex-col justify-between text-[10px] text-stone-400 py-0.5 w-5 shrink-0">
                <span>Min</span>
                <span>Sel</span>
                <span>Kam</span>
                <span>Sab</span>
              </div>

              <div
                className="grid gap-[3px] flex-1"
                style={{
                  gridTemplateColumns: `repeat(${weeks.length}, minmax(12px, 1fr))`,
                }}
              >
                {weeks.map((week, colIdx) => (
                  <div key={colIdx} className="flex flex-col gap-[3px]">
                    {week.map((day, rowIdx) =>
                      day ? (
                        <button
                          key={day.date}
                          type="button"
                          onMouseEnter={() => setHoveredDay(day)}
                          onFocus={() => setHoveredDay(day)}
                          onClick={() => {
                            setHoveredDay(day);
                            if (day.count > 0) {
                              router.push(`/reviews/today?date=${day.date}`);
                            }
                          }}
                          title={
                            day.count > 0
                              ? `${formatDateId(day.date)}: ${day.count} review — Klik untuk buka log`
                              : `${formatDateId(day.date)}: 0 review`
                          }
                          className={`w-full aspect-square rounded-[3px] transition-transform hover:scale-125 focus:outline-none ${
                            day.count > 0 ? "cursor-pointer" : ""
                          } ${getHeatColor(day.count)}`}
                        />
                      ) : (
                        <div key={rowIdx} className="w-full aspect-square" />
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
              <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
              Ringkasan Penguasaan &amp; Retensi
            </h2>
            <span className="text-xs font-semibold text-emerald-600/85 dark:text-emerald-400/85 tabular-nums">
              {retentionRate}% tepat
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] p-3">
              <div className="text-[var(--muted)]">Lulus Sistem (Mastered)</div>
              <div className="text-lg font-bold text-[var(--foreground)] mt-0.5 tabular-nums">
                <span className="text-amber-600/90 dark:text-amber-400/90">
                  {stats.masterySummary.masteredCards}
                </span>
                <span className="text-xs font-normal text-[var(--muted)]">
                  {" "}
                  / {stats.masterySummary.totalCards}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] p-3">
              <div className="text-[var(--muted)]">Status Kartu</div>
              <div className="flex items-center gap-3 mt-1.5 font-semibold tabular-nums text-[var(--foreground)]">
                <span
                  title={`${stats.masterySummary.newCards} Kartu Baru`}
                  aria-label={`${stats.masterySummary.newCards} Kartu Baru`}
                  className="inline-flex items-center gap-1"
                >
                  <Sparkles className="w-3.5 h-3.5 text-sky-500/80 dark:text-sky-400/80" />
                  {stats.masterySummary.newCards}
                </span>
                <span
                  title={`${stats.masterySummary.learningCards} Belajar`}
                  aria-label={`${stats.masterySummary.learningCards} Belajar`}
                  className="inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-rose-500/80 dark:text-rose-400/80" />
                  {stats.masterySummary.learningCards}
                </span>
                <span
                  title={`${stats.masterySummary.reviewCards} Review`}
                  aria-label={`${stats.masterySummary.reviewCards} Review`}
                  className="inline-flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500/80 dark:text-emerald-400/80" />
                  {stats.masterySummary.reviewCards}
                </span>
              </div>
            </div>
          </div>

          {/* Rating Breakdown */}
          <div className="space-y-2 pt-1">
            <div className="text-[11px] font-medium text-[var(--muted)]">
              Distribusi Penilaian ({totalRatings} total)
            </div>
            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <div
                title={`Again: ${stats.ratingCounts.again}`}
                aria-label={`Again: ${stats.ratingCounts.again}`}
                className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] py-2.5 flex flex-col items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5 text-rose-500/80 dark:text-rose-400/80" />
                <div className="font-bold text-[var(--foreground)] tabular-nums">
                  {stats.ratingCounts.again}
                </div>
              </div>
              <div
                title={`Hard: ${stats.ratingCounts.hard}`}
                aria-label={`Hard: ${stats.ratingCounts.hard}`}
                className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] py-2.5 flex flex-col items-center gap-1"
              >
                <Clock className="w-3.5 h-3.5 text-amber-500/80 dark:text-amber-400/80" />
                <div className="font-bold text-[var(--foreground)] tabular-nums">
                  {stats.ratingCounts.hard}
                </div>
              </div>
              <div
                title={`Good: ${stats.ratingCounts.good}`}
                aria-label={`Good: ${stats.ratingCounts.good}`}
                className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] py-2.5 flex flex-col items-center gap-1"
              >
                <Check className="w-3.5 h-3.5 text-emerald-500/80 dark:text-emerald-400/80" />
                <div className="font-bold text-[var(--foreground)] tabular-nums">
                  {stats.ratingCounts.good}
                </div>
              </div>
              <div
                title={`Easy: ${stats.ratingCounts.easy}`}
                aria-label={`Easy: ${stats.ratingCounts.easy}`}
                className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] py-2.5 flex flex-col items-center gap-1"
              >
                <Zap className="w-3.5 h-3.5 text-[var(--accent)]" />
                <div className="font-bold text-[var(--foreground)] tabular-nums">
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
                <Link
                  key={d.date}
                  href={`/reviews/today?date=${d.date}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-stone-50 hover:bg-stone-100 dark:bg-stone-900/60 dark:hover:bg-zinc-800/80 text-xs transition-colors"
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
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
