"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  Layers,
  RotateCcw,
  ShieldCheck,
  Sparkles,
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
  smartReview: {
    retention: { horizon: string; attempts: number; accuracy: number | null }[];
    bySkill: { challengeType: string; attempts: number; accuracy: number; avgResponseMs: number; peekRate: number; leechCount: number; weakCardIds: string[] }[];
  };
  heatmap: HeatmapDay[];
  recentDays: RecentDay[];
}

const HEAT_COLORS = [
  "bg-stone-200/80 dark:bg-stone-800/80",
  "bg-emerald-200 dark:bg-emerald-950/90 border border-emerald-300/60 dark:border-emerald-800/70",
  "bg-emerald-400 dark:bg-emerald-700",
  "bg-emerald-500 dark:bg-emerald-500",
  "bg-emerald-600 dark:bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.45)]",
] as const;

function getHeatLevel(count: number, average: number): number {
  if (count <= 0) return 0;
  if (count <= average * 0.5) return 1;
  if (count <= average) return 2;
  if (count <= average * 1.5) return 3;
  return 4;
}

function getHeatColor(count: number, average: number): string {
  return HEAT_COLORS[getHeatLevel(count, average)];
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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [completedRequestKey, setCompletedRequestKey] = useState("");
  const [hoveredDay, setHoveredDay] = useState<HeatmapDay | null>(null);
  const [selectedDay, setSelectedDay] = useState<HeatmapDay | null>(null);
  const [selectedYear, setSelectedYear] = useState<number>(() =>
    new Date().getFullYear()
  );
  const calendarScrollRef = useRef<HTMLDivElement>(null);
  const requestKey = `${selectedYear}:${retryCount}`;
  const loading = completedRequestKey !== requestKey;

  useEffect(() => {
    const controller = new AbortController();
    const currentRequestKey = `${selectedYear}:${retryCount}`;
    fetch(`/api/stats?year=${selectedYear}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "Gagal memuat statistik.");
        setStats(data);
        setLoadError(null);
        setHoveredDay(null);
        setSelectedDay(null);
        setCompletedRequestKey(currentRequestKey);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setStats(null);
        setLoadError(
          error instanceof Error ? error.message : "Gagal memuat statistik."
        );
        setCompletedRequestKey(currentRequestKey);
      });
    return () => controller.abort();
  }, [selectedYear, retryCount]);

  useEffect(() => {
    if (!stats?.heatmap?.length) return;
    const raf = requestAnimationFrame(() => {
      const el = calendarScrollRef.current;
      if (el) {
        el.scrollLeft = el.scrollWidth;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [stats]);

  // Group 365 days into Sunday-to-Saturday week columns (GitHub style)
  const weeks = useMemo(() => {
    const heatmap = stats?.heatmap ?? [];
    if (heatmap.length === 0) return [];
    const cols: (HeatmapDay | null)[][] = [];
    let currentWeek: (HeatmapDay | null)[] = [];

    const first = heatmap[0];
    const [fy, fm, fd] = first.date.split("-").map(Number);
    const firstDow = new Date(fy, fm - 1, fd).getDay(); // 0=Sun..6=Sat
    for (let i = 0; i < firstDow; i++) {
      currentWeek.push(null);
    }

    for (const day of heatmap) {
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
      <div className="max-w-5xl mx-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
        <p className="text-sm text-[var(--muted)]">
          {loadError ?? "Statistik belum tersedia."}
        </p>
        <button
          type="button"
          onClick={() => setRetryCount((count) => count + 1)}
          className="mt-3 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
        >
          Coba lagi
        </button>
      </div>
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
    <div
      className="space-y-6"
      onClick={(event) => {
        if (
          !(event.target instanceof Element) ||
          !event.target.closest("[data-preserve-day-selection]")
        ) {
          setSelectedDay(null);
        }
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-700 hover:text-stone-950 dark:text-stone-200 dark:hover:text-white transition-colors mb-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Kembali ke Dashboard
          </Link>
          <h1 className="text-2xl sm:text-3xl font-bold font-editorial tracking-tight">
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
                <AnimatedNumber value={stats.currentStreak} />{" "}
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
            <AnimatedNumber value={stats.longestStreak} />{" "}
            <span className="text-xs font-normal text-stone-400">hari</span>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-4">
          <div className="flex items-center gap-1.5 text-xs text-stone-500">
            <Layers className="w-4 h-4 text-indigo-500" />
            Total Review ({stats.selectedYear})
          </div>
          <div className="text-2xl font-bold mt-1 tabular-nums">
            <AnimatedNumber value={stats.totalReviews} />
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-4">
          <div className="flex items-center gap-1.5 text-xs text-stone-500">
            <TrendingUp className="w-4 h-4 text-emerald-500" />
            Rata-rata / Hari Aktif
          </div>
          <div className="text-2xl font-bold mt-1 tabular-nums">
            <AnimatedNumber value={stats.avgPerActiveDay} />{" "}
            <span className="text-xs font-normal text-stone-400">kartu</span>
          </div>
        </div>
      </div>

      {/* GitHub-Style Activity Heatmap Calendar */}
      <section
        data-preserve-day-selection
        onClick={(event) => {
          if (event.target === event.currentTarget) setSelectedDay(null);
        }}
        className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-5 space-y-4 shadow-xs"
      >
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-2.5">
          <div className="flex items-center gap-2 md:justify-self-start">
            <Calendar className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-sm font-bold">Kalender</h2>
          </div>

          <div className="flex items-center gap-2 md:justify-self-center">
            {/* Year Switcher */}
            <div className="inline-flex items-center gap-1 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-zinc-900 p-1 text-xs">
              <button
                type="button"
                disabled={selectedYear <= stats.minYear}
                onClick={() => {
                  setSelectedDay(null);
                  setSelectedYear((y) => Math.max(stats.minYear, y - 1));
                }}
                aria-label="Tahun sebelumnya"
                title="Tahun sebelumnya"
                className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white dark:hover:bg-[#18181B] text-stone-600 dark:text-stone-300 disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="min-w-12 text-center font-semibold tabular-nums text-stone-800 dark:text-stone-100">
                {stats.selectedYear}
              </span>
              <button
                type="button"
                disabled={selectedYear >= stats.maxYear}
                onClick={() => {
                  setSelectedDay(null);
                  setSelectedYear((y) => Math.min(stats.maxYear, y + 1));
                }}
                aria-label="Tahun berikutnya"
                title="Tahun berikutnya"
                className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white dark:hover:bg-[#18181B] text-stone-600 dark:text-stone-300 disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Horizontal Scroll Shift Buttons */}
            <div className="inline-flex items-center gap-1 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-zinc-900 p-1 text-xs">
              <button
                type="button"
                onClick={() =>
                  calendarScrollRef.current?.scrollBy({ left: -240, behavior: "smooth" })
                }
                aria-label="Geser kalender ke kiri"
                title="Geser kalender ke kiri"
                className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white dark:hover:bg-[#18181B] text-stone-600 dark:text-stone-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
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
                className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white dark:hover:bg-[#18181B] text-stone-600 dark:text-stone-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div role="status" aria-live="polite" aria-atomic="true" className="text-xs text-stone-500 dark:text-stone-400 min-h-[1.25rem] md:justify-self-end md:text-right">
            {hoveredDay ? (
              <span>
                <span className="font-semibold text-stone-800 dark:text-stone-200">
                  {formatDateId(hoveredDay.date)}
                </span>{" "}
                —{" "}
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                <AnimatedNumber value={hoveredDay.count} /> kartu
                </span>
                {hoveredDay.count > 0 &&
                  ` (${hoveredDay.fsrsCount} FSRS, ${hoveredDay.freeCount} Knowt • ${hoveredDay.accuracy}% tepat)`}
              </span>
            ) : (
              <span>Pilih tanggal untuk melihat ringkasannya</span>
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
                            setSelectedDay((current) =>
                              current?.date === day.date ? null : day
                            );
                          }}
                          title={
                            day.count > 0
                              ? `${formatDateId(day.date)}: ${day.count} review — Klik untuk buka log`
                              : `${formatDateId(day.date)}: 0 review`
                          }
                          aria-label={
                            day.count > 0
                              ? `${formatDateId(day.date)}, ${day.count} kartu direview. Buka log hari ini.`
                              : `${formatDateId(day.date)}, belum ada review.`
                          }
                          aria-pressed={selectedDay?.date === day.date}
                          className={`w-full aspect-square rounded-[3px] transition-transform hover:z-10 hover:scale-125 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#18181B] ${
                            day.count > 0 ? "cursor-pointer" : ""
                          } ${selectedDay?.date === day.date ? "ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-white dark:ring-offset-[#18181B]" : ""} ${getHeatColor(day.count, stats.avgPerActiveDay)}`}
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
        <div className="flex flex-col items-start gap-2 pt-1 text-[11px] text-stone-500 dark:text-stone-400 sm:flex-row sm:items-center sm:justify-between">
          <span>Hari ini: {stats.todayReviews} kartu direview</span>
          <div
            aria-label={`Intensitas warna dibanding rata-rata ${stats.avgPerActiveDay} review per hari aktif`}
            title={`Warna dibandingkan dengan rata-rata ${stats.avgPerActiveDay} review per hari aktif`}
            className="flex items-center gap-1.5 self-end sm:self-auto"
          >
            <span>Sedikit</span>
            {HEAT_COLORS.map((color, level) => (
              <span
                key={level}
                className={`w-3 h-3 rounded-[3px] ${color}`}
              />
            ))}
            <span>Banyak</span>
          </div>
        </div>
      </section>

      {/* Bottom 2-Column: Daily or Overall Summary + Daily Log */}
      <div className="grid md:grid-cols-2 gap-4">
        {/* Mastery & Rating Distribution */}
        <section className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold flex items-center gap-1.5">
              {selectedDay ? (
                <>
                  <Calendar className="w-4 h-4 text-[var(--accent)]" />
                  Aktivitas Harian
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
                  Penguasaan &amp; Retensi ({stats.selectedYear})
                </>
              )}
            </h2>
            {selectedDay ? (
              <button
                type="button"
                data-preserve-day-selection
                onClick={() => setSelectedDay(null)}
                className="text-xs font-semibold text-[var(--accent)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
              >
                Semua tanggal
              </button>
            ) : (
              <span className="text-xs font-semibold text-emerald-600/85 dark:text-emerald-400/85 tabular-nums">
                {retentionRate}% tepat
              </span>
            )}
          </div>

          {selectedDay ? (
            <div aria-live="polite" className="space-y-4">
              <div className="text-xs font-medium text-[var(--muted)]">
                {formatDateId(selectedDay.date)}
              </div>
              {selectedDay.count === 0 ? (
                <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 p-5 text-center">
                  <p className="text-sm font-semibold text-[var(--foreground)]">Belum ada review pada tanggal ini</p>
                  <p className="mt-1 text-xs text-[var(--muted)]">Pilih tanggal lain untuk melihat aktivitas belajar.</p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] p-3">
                      <div className="text-[var(--muted)]">Total review</div>
                      <div className="mt-0.5 text-lg font-bold tabular-nums text-[var(--foreground)]"><AnimatedNumber value={selectedDay.count} /> kartu</div>
                    </div>
                    <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] p-3">
                      <div className="text-[var(--muted)]">Akurasi</div>
                      <div className="mt-0.5 text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400"><AnimatedNumber value={selectedDay.accuracy} suffix="%" /></div>
                    </div>
                    <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] p-3">
                      <div className="text-[var(--muted)]">Terjadwal</div>
                      <div className="mt-0.5 text-lg font-bold tabular-nums text-[var(--foreground)]"><AnimatedNumber value={selectedDay.fsrsCount} /></div>
                    </div>
                    <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] p-3">
                      <div className="text-[var(--muted)]">Bebas</div>
                      <div className="mt-0.5 text-lg font-bold tabular-nums text-[var(--foreground)]"><AnimatedNumber value={selectedDay.freeCount} /></div>
                    </div>
                  </div>
                  <Link
                    href={`/reviews/today?date=${selectedDay.date}`}
                    data-preserve-day-selection
                    className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--accent)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    Lihat log lengkap <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                </>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] p-3">
              <div className="text-[var(--muted)]">Kartu tuntas</div>
              <div className="text-lg font-bold text-[var(--foreground)] mt-0.5 tabular-nums">
                <span className="text-amber-600/90 dark:text-amber-400/90">
                  <AnimatedNumber value={stats.masterySummary.masteredCards} />
                </span>
                <span className="text-xs font-normal text-[var(--muted)]">
                  {" "}
                  / <AnimatedNumber value={stats.masterySummary.totalCards} />
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] p-3">
              <div className="text-[var(--muted)]">Status Kartu</div>
              <div className="mt-1.5 grid grid-cols-3 divide-x divide-[var(--border)] font-semibold tabular-nums text-[var(--foreground)]">
                <div
                  title={`${stats.masterySummary.newCards} Kartu Baru`}
                  aria-label={`${stats.masterySummary.newCards} Kartu Baru`}
                  className="flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-center"
                >
                  <span className="text-[10px] font-medium leading-tight text-[var(--muted)]">Baru</span>
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-500/80 dark:text-sky-400/80" />
                    <AnimatedNumber value={stats.masterySummary.newCards} />
                  </span>
                </div>
                <div
                  title={`${stats.masterySummary.learningCards} Belajar`}
                  aria-label={`${stats.masterySummary.learningCards} Belajar`}
                  className="flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-center"
                >
                  <span className="text-[10px] font-medium leading-tight text-[var(--muted)]">Belajar</span>
                  <span className="inline-flex items-center gap-1">
                    <RotateCcw className="h-3.5 w-3.5 shrink-0 text-rose-500/80 dark:text-rose-400/80" />
                    <AnimatedNumber value={stats.masterySummary.learningCards} />
                  </span>
                </div>
                <div
                  title={`${stats.masterySummary.reviewCards} Review`}
                  aria-label={`${stats.masterySummary.reviewCards} Review`}
                  className="flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-center"
                >
                  <span className="text-[10px] font-medium leading-tight text-[var(--muted)]">Review</span>
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500/80 dark:text-emerald-400/80" />
                    <AnimatedNumber value={stats.masterySummary.reviewCards} />
                  </span>
                </div>
              </div>
            </div>
              </div>

              {/* Rating Breakdown */}
              <div className="space-y-2 pt-1">
                <div className="text-[11px] font-medium text-[var(--muted)]">
                  Penilaian <span className="tabular-nums">· <AnimatedNumber value={totalRatings} /></span>
                </div>
                <div className="grid grid-cols-2 gap-x-5 gap-y-3 text-xs">
                  {([
                    { label: "Ulangi", value: stats.ratingCounts.again },
                    { label: "Sulit", value: stats.ratingCounts.hard },
                    { label: "Baik", value: stats.ratingCounts.good },
                    { label: "Mudah", value: stats.ratingCounts.easy },
                  ] as const).map((rating) => (
                    <div
                      key={rating.label}
                      aria-label={`${rating.label}: ${rating.value}`}
                      className="min-w-0 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[var(--muted)]">
                        <span>{rating.label}</span>
                        <span className="font-semibold tabular-nums text-[var(--foreground)]">
                          <AnimatedNumber value={rating.value} />
                        </span>
                      </div>
                      <div
                        className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]"
                        role="img"
                        aria-label={`${totalRatings > 0 ? Math.round((rating.value / totalRatings) * 100) : 0}%`}
                      >
                        <div
                          className="h-full rounded-full bg-[var(--accent)] transition-[width]"
                          style={{
                            width: `${totalRatings > 0 ? (rating.value / totalRatings) * 100 : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </section>

        {/* Daily Review Log */}
        <section className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-5 space-y-3">
          <h2 className="text-sm font-bold">Log Review Harian</h2>
          {stats.recentDays.length === 0 ? (
            <p className="text-xs text-stone-500 py-6 text-center">
              Belum ada log review. Mulai belajar untuk membangun streak.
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
                      {d.fsrsCount} terjadwal • {d.freeCount} bebas
                      {d.avgSec > 0 ? ` · ${d.avgSec} dtk rata-rata` : ""}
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

      <section className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-5 space-y-4">
        <div>
          <h2 className="text-sm font-bold">Retensi review terjadwal ({stats.selectedYear})</h2>
          <p className="mt-1 text-xs text-[var(--muted)]">Akurasi setelah interval terjadwal 1–6, 7–29, dan 30+ hari. Evaluasi otomatis Smart Review, Pilihan Ganda, dan Ketik ditampilkan terpisah; Flashcard tetap berupa penilaian diri.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {stats.smartReview.retention.map((item) => (
            <div key={item.horizon} className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-[var(--border)] p-3">
              <div className="text-xs text-[var(--muted)]">{item.horizon}</div>
              <div className="mt-1 text-xl font-bold tabular-nums">{item.accuracy === null ? "—" : `${item.accuracy}%`}</div>
              <div className="text-[11px] text-[var(--muted)]">{item.attempts} review</div>
            </div>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-xs">
            <thead className="text-[var(--muted)]"><tr><th className="py-2 font-medium">Evaluasi otomatis</th><th className="py-2 font-medium">Akurasi</th><th className="py-2 font-medium">Percobaan</th><th className="py-2 font-medium">Respons</th><th className="py-2 font-medium">Intip bacaan</th><th className="py-2 font-medium">Kartu sulit</th></tr></thead>
            <tbody>
              {stats.smartReview.bySkill.map((item) => (
                <tr key={item.challengeType} className="border-t border-[var(--border)]">
                  <td className="py-2.5 font-medium">{{ quiz_meaning: "Pengenalan arti", quiz_setsuzoku: "Koneksi bunpou", type_reading: "Bacaan kanji", type_meaning: "Ingat arti", cloze_context: "Konteks kalimat", produce_japanese: "Produksi Jepang", speak_japanese: "Latihan bicara" }[item.challengeType] ?? item.challengeType}</td>
                  <td className="py-2.5 tabular-nums">{item.accuracy}%</td><td className="py-2.5 tabular-nums">{item.attempts}</td><td className="py-2.5 tabular-nums">{item.avgResponseMs ? `${(item.avgResponseMs / 1000).toFixed(1)} dtk` : "—"}</td><td className="py-2.5 tabular-nums">{item.peekRate}%</td>
                  <td className="py-2.5 tabular-nums">{item.leechCount > 0 ? `${item.leechCount} leech` : item.weakCardIds.length > 0 ? `${item.weakCardIds.length} lemah` : "—"}{item.weakCardIds.length > 0 && <Link className="ml-2 text-[var(--accent)] underline-offset-2 hover:underline" href={`/study/all?mode=free&cardIds=${encodeURIComponent(item.weakCardIds.join(","))}`}>Latih</Link>}</td>
                </tr>
              ))}
              {stats.smartReview.bySkill.length === 0 && <tr><td colSpan={6} className="py-4 text-center text-[var(--muted)]">Belum ada data Smart Review untuk tahun ini.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
