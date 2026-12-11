"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Layers,
  RotateCcw,
  Search,
  ShieldCheck,
  Volume2,
} from "lucide-react";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { ModernSelect } from "@/components/ModernSelect";
import { ReviewCalendarPopover } from "@/components/ReviewCalendarPopover";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { useTts } from "@/components/TtsProvider";
import { matchesSearchQuery } from "@/lib/search";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { ReviewCardDetailModal, type ReviewCardDetail } from "@/components/ReviewCardDetailModal";

interface TodayLogItem extends ReviewCardDetail {
  id: string;
  cardId: string;
  noteId: string;
  deckId: string;
  deckName: string;
  front: string;
  back: string;
  reading: string;
  mode: string;
  rating: number;
  fsrsApplied: boolean;
  challengeType: string;
  systemJudged: boolean;
  responseTimeMs: number;
  peekedFurigana: boolean;
  reviewedAt: string;
  masteryStage: number;
  masteryScore: number;
}

interface TodaySummary {
  total: number;
  fsrsCount: number;
  againCount: number;
  hardCount: number;
  goodCount: number;
  easyCount: number;
  accuracyPct: number;
  avgResponseMs: number;
  decks: { id: string; name: string; count: number }[];
}

const RATING_META: Record<number, { label: string; style: string }> = {
  1: {
    label: "Ulangi",
    style:
      "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900",
  },
  2: {
    label: "Sulit",
    style:
      "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900",
  },
  3: {
    label: "Baik",
    style:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900",
  },
  4: {
    label: "Mudah",
    style:
      "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-900",
  },
};

function formatChallengeLabel(mode: string, challengeType: string): string {
  if (challengeType === "quiz_meaning") return "Pilihan arti";
  if (challengeType === "type_reading") return "Baca kanji";
  if (challengeType === "quiz_setsuzoku") return "Sambung kalimat";
  if (challengeType === "type_meaning") return "Ketik arti";
  if (challengeType === "cloze_context") return "Isi rumpang";
  if (challengeType === "produce_japanese") return "Tulis bahasa Jepang";
  if (challengeType === "speak_japanese") return "Ucapkan bahasa Jepang";
  if (mode.startsWith("free")) return "Latihan bebas";
  if (mode === "extra_ahead") return "Review lebih awal";
  return "Kartu hafalan";
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function TodayReviewsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);
  const dateParam = searchParams.get("date") ?? "";
  const deckIdParam = searchParams.get("deckId") ?? "";
  const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
    ? dateParam
    : todayKey;

  const [logs, setLogs] = useState<TodayLogItem[]>([]);
  const [selectedCard, setSelectedCard] = useState<TodayLogItem | null>(null);
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const isToday = selectedDate === todayKey;
  const [scopedDeck, setScopedDeck] = useState<{ id: string; name: string } | null>(null);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [prevActiveDate, setPrevActiveDate] = useState<string | null>(null);
  const [nextActiveDate, setNextActiveDate] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [completedRequestKey, setCompletedRequestKey] = useState("");
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query.trim());
  const [deckFilter, setDeckFilter] = useState("");
  const [ratingFilter, setRatingFilter] = useState<number | "all">("all");
  const { toggleSpeak, isSpeakingText } = useTts();
  const requestKey = `${selectedDate}:${deckIdParam}:${retryCount}`;
  const loading = completedRequestKey !== requestKey;

  function navigateToDate(nextDate: string) {
    const qs = new URLSearchParams();
    if (nextDate && nextDate !== todayKey) qs.set("date", nextDate);
    if (deckIdParam) qs.set("deckId", deckIdParam);
    const qStr = qs.toString();
    router.push(qStr ? `/reviews/today?${qStr}` : "/reviews/today");
  }

  useEffect(() => {
    const controller = new AbortController();
    const currentRequestKey = `${selectedDate}:${deckIdParam}:${retryCount}`;
    const qs = new URLSearchParams({ date: selectedDate, includeAvailableDates: "0" });
    if (deckIdParam) qs.set("deckId", deckIdParam);
    fetch(`/api/study/today?${qs.toString()}`, { signal: controller.signal })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "Gagal memuat log review.");
        return data;
      })
      .then((data) => {
        setLogs(data.logs ?? []);
        setSummary(data.summary ?? null);
        setLoadError(null);
        setScopedDeck(data.scopedDeck ?? null);
        setCurrentStreak(Number(data.currentStreak ?? 0));
        setPrevActiveDate(data.prevActiveDate ?? null);
        setNextActiveDate(data.nextActiveDate ?? null);
        setCompletedRequestKey(currentRequestKey);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setLogs([]);
        setSummary(null);
        setLoadError(
          error instanceof Error ? error.message : "Gagal memuat log review."
        );
        setCompletedRequestKey(currentRequestKey);
      })
      .finally(() => undefined);
    return () => controller.abort();
  }, [deckIdParam, selectedDate, retryCount]);

  const deckScopedLogs = useMemo(
    () => deckFilter ? logs.filter((item) => item.deckId === deckFilter) : logs,
    [logs, deckFilter]
  );
  const filteredLogs = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    return deckScopedLogs.filter((item) => {
      if (ratingFilter !== "all" && item.rating !== ratingFilter) return false;
      if (!q) return true;
      return matchesSearchQuery(q, item.front, item.back, item.reading, item.deckName);
    });
  }, [deckScopedLogs, ratingFilter, debouncedQuery]);
  const displaySummary = useMemo(() => {
    if (!summary || !deckFilter) return summary;

    const againCount = deckScopedLogs.filter((item) => item.rating === 1).length;
    const hardCount = deckScopedLogs.filter((item) => item.rating === 2).length;
    const goodCount = deckScopedLogs.filter((item) => item.rating === 3).length;
    const easyCount = deckScopedLogs.filter((item) => item.rating === 4).length;
    const timedLogs = deckScopedLogs.filter((item) => item.responseTimeMs > 0);
    const total = deckScopedLogs.length;

    return {
      ...summary,
      total,
      fsrsCount: deckScopedLogs.filter((item) => item.fsrsApplied).length,
      againCount,
      hardCount,
      goodCount,
      easyCount,
      accuracyPct:
        total > 0 ? Math.round(((goodCount + easyCount) / total) * 100) : 0,
      avgResponseMs:
        timedLogs.length > 0
          ? Math.round(
              timedLogs.reduce((totalMs, item) => totalMs + item.responseTimeMs, 0) /
                timedLogs.length
            )
          : 0,
    };
  }, [summary, deckFilter, deckScopedLogs]);
  const displayMissedCardIds = useMemo(
    () =>
      Array.from(
        new Set(
          deckScopedLogs
            .filter((item) => item.rating === 1 || item.rating === 2)
            .map((item) => item.cardId)
        )
      ),
    [deckScopedLogs]
  );

  const selectedDateLabel = useMemo(() => {
    const [y, m, d] = selectedDate.split("-").map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    return dt.toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }, [selectedDate]);

  const drillTargetDeckId = deckFilter || deckIdParam || "all";
  const fallbackBackHref = deckIdParam ? `/decks/${deckIdParam}` : "/";

  function handleBack() {
    if (window.history.length > 1) {
      router.back();
      return;
    }
    router.push(fallbackBackHref);
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="w-9 h-9 rounded-full bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            title="Kembali ke halaman sebelumnya"
            aria-label="Kembali ke halaman sebelumnya"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="font-editorial text-xl sm:text-2xl font-bold tracking-tight flex flex-wrap items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              <span>
                {isToday ? "Log Review Hari Ini" : "Log Review Harian"}
              </span>
              {!loading && scopedDeck && (
                <span className="text-xs font-sans font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                  {scopedDeck.name}
                </span>
              )}
            </h1>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {selectedDateLabel}
            </p>
          </div>
        </div>

        {/* Date Navigation & Synced Day Streak */}
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/stats"
            title="Lihat Kalender Streak & Statistik"
            aria-label={`Streak saat ini ${currentStreak} hari`}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-amber-200 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-amber-800 transition-colors hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/70"
          >
            <Flame className="w-3.5 h-3.5 text-orange-500" />
            <span><AnimatedNumber value={currentStreak} /></span>
          </Link>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800">
            <button
              type="button"
              disabled={loading || !prevActiveDate}
              onClick={() => prevActiveDate && navigateToDate(prevActiveDate)}
              title={
                prevActiveDate
                  ? `Tanggal aktif sebelumnya (${prevActiveDate})`
                  : "Tidak ada log sebelumnya"
              }
              aria-label="Tanggal aktif sebelumnya"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-30 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <ReviewCalendarPopover
              selectedDate={selectedDate}
              todayKey={todayKey}
              onSelectDate={navigateToDate}
            />
            <button
              type="button"
              disabled={loading || !nextActiveDate}
              onClick={() => nextActiveDate && navigateToDate(nextActiveDate)}
              title={
                nextActiveDate
                  ? `Tanggal aktif berikutnya (${nextActiveDate})`
                  : "Sudah di tanggal aktif terbaru"
              }
              aria-label="Tanggal aktif berikutnya"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-30 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {!isToday && (
            <button
              type="button"
              onClick={() => navigateToDate(todayKey)}
              className="px-3 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors"
            >
              Hari Ini
            </button>
          )}

          {deckIdParam && (
            <Link
              href={isToday ? "/reviews/today" : `/reviews/today?date=${selectedDate}`}
              className="px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            >
              Semua Deck
            </Link>
          )}
        </div>
      </div>

      {/* Focused drill for missed cards */}
      {!loading && displayMissedCardIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 dark:border-indigo-800 dark:bg-indigo-950">
          <div className="text-xs text-indigo-950 dark:text-indigo-100">
            <span className="font-bold">
              {displayMissedCardIds.length} kartu perlu diperkuat
            </span>{" "}
            <span className="text-indigo-900 dark:text-indigo-200">
              (mendapat nilai Ulangi atau Sulit pada tanggal ini).
            </span>
          </div>
          <Link
            href={`/study/${drillTargetDeckId}?mode=free&cardIds=${encodeURIComponent(
              displayMissedCardIds.join(",")
            )}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-fg)] shadow-xs transition-colors hover:bg-[var(--accent-hover)]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Latih ulang ({displayMissedCardIds.length})
          </Link>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-4 space-y-1">
          <div className="text-xs text-stone-500 dark:text-stone-400">
            Total Review
          </div>
          <div className="text-2xl font-bold tabular-nums font-editorial">
            {loading ? "…" : <AnimatedNumber value={displaySummary?.total ?? 0} />}
          </div>
          <div className="text-[11px] text-stone-400 tabular-nums">
            {loading ? "Memuat ringkasan…" : <><AnimatedNumber value={displaySummary?.fsrsCount ?? 0} /> terjadwal</>}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-4 space-y-1">
          <div className="text-xs text-stone-500 dark:text-stone-400">
            Jawaban benar
          </div>
          <div className="text-2xl font-bold tabular-nums font-editorial text-emerald-600 dark:text-emerald-400">
            {loading ? "…" : <AnimatedNumber value={displaySummary?.accuracyPct ?? 0} suffix="%" />}
          </div>
          <div className="text-[11px] text-stone-400 tabular-nums">
            {loading ? "Memuat ringkasan…" : <><AnimatedNumber value={(displaySummary?.goodCount ?? 0) + (displaySummary?.easyCount ?? 0)} /> tepat</>}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-4 space-y-1">
          <div className="text-xs text-stone-500 dark:text-stone-400">
            Rata-rata Respons
          </div>
          <div className="text-2xl font-bold tabular-nums font-editorial">
            {loading ? "…" : displaySummary && displaySummary.avgResponseMs > 0
              ? <AnimatedNumber value={displaySummary.avgResponseMs / 1000} decimals={1} suffix=" dtk" />
              : "—"}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-4 space-y-1.5">
          <div className="text-xs text-stone-500 dark:text-stone-400">
            Distribusi Rating
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-[11px] tabular-nums">
            {([
              { label: "Ulangi", count: displaySummary?.againCount ?? 0 },
              { label: "Sulit", count: displaySummary?.hardCount ?? 0 },
              { label: "Baik", count: displaySummary?.goodCount ?? 0 },
              { label: "Mudah", count: displaySummary?.easyCount ?? 0 },
            ] as const).map((rating) => (
              <div key={rating.label} className="min-w-0 space-y-1">
                <div className="flex items-center justify-between gap-2 text-stone-500 dark:text-stone-400">
                  <span>{rating.label}</span>
                  <span className="font-semibold text-stone-800 dark:text-stone-200">
                    {loading ? "—" : <AnimatedNumber value={rating.count} />}
                  </span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-[width]"
                    style={{
                      width: `${!loading && displaySummary?.total ? (rating.count / displaySummary.total) * 100 : 0}%`,
                    }}
                    aria-hidden="true"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/70">
          {(
            [
              { id: "all", label: `Semua (${loading ? "—" : displaySummary?.total ?? 0})` },
              { id: 1, label: `Ulangi (${loading ? "—" : displaySummary?.againCount ?? 0})` },
              { id: 2, label: `Sulit (${loading ? "—" : displaySummary?.hardCount ?? 0})` },
              { id: 3, label: `Baik (${loading ? "—" : displaySummary?.goodCount ?? 0})` },
              { id: 4, label: `Mudah (${loading ? "—" : displaySummary?.easyCount ?? 0})` },
            ] as const
          ).map((tab) => (
            <button
              key={String(tab.id)}
              type="button"
              onClick={() => setRatingFilter(tab.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                ratingFilter === tab.id
                  ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                  : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="w-44">
            <ModernSelect
              compact
              emptyLabel="Semua Deck"
              placeholder="Semua Deck"
              options={(summary?.decks ?? []).map((d) => ({
                value: d.id,
                label: `${d.name} (${d.count})`,
              }))}
              value={deckFilter}
              onChange={setDeckFilter}
            />
          </div>
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari kata atau arti..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
        </div>
      </div>

      {/* Log List */}
      {loadError && !loading && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
          <p>{loadError}</p>
          <button
            type="button"
            onClick={() => setRetryCount((count) => count + 1)}
            className="mt-2 font-semibold underline underline-offset-2"
          >
            Coba lagi
          </button>
        </div>
      )}
      {loadError && !loading ? null : loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-20 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse"
            />
          ))}
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-dashed border-stone-300 dark:border-stone-800 p-10 text-center space-y-2">
          <Clock className="w-8 h-8 mx-auto text-stone-400" />
          <div className="text-sm font-medium text-stone-700 dark:text-stone-200">
            {logs.length === 0
              ? isToday
                ? "Belum ada review hari ini."
                : "Tidak ada catatan review pada tanggal ini."
              : "Tidak ada log yang cocok dengan filter."}
          </div>
          <Link
            href="/"
            className="inline-block text-xs font-semibold text-[var(--accent)] hover:underline"
          >
            Mulai belajar dari Dashboard →
          </Link>
        </div>
      ) : (
        <div className="space-y-2.5 pb-12">
          {filteredLogs.map((item) => {
            const ratingMeta = RATING_META[item.rating] ?? RATING_META[3];
            const timeStr = new Date(item.reviewedAt).toLocaleTimeString(
              "id-ID",
              {
                hour: "2-digit",
                minute: "2-digit",
              }
            );
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                aria-label={`Lihat detail flashcard ${item.front}`}
                aria-haspopup="dialog"
                onClick={() => setSelectedCard(item)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedCard(item);
                  }
                }}
                className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition-colors hover:border-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100">
                      <FuriganaText text={item.front} />
                    </span>
                    {item.reading && (
                      <span className="text-xs font-medium text-[var(--accent)]">
                        {item.reading}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleSpeak(item.front);
                      }}
                      title="Dengarkan pelafalan"
                      aria-label="Dengarkan pelafalan"
                      className={`w-6 h-6 rounded-full border flex items-center justify-center transition-colors ${
                        isSpeakingText(item.front)
                          ? "border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-500"
                          : "border-stone-200 dark:border-stone-700 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
                      }`}
                    >
                      <Volume2 className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="text-sm text-stone-700 dark:text-stone-300">
                    <MeaningText text={item.back} compact />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                  <Link
                    href={`/decks/${item.deckId}`}
                    onClick={(event) => event.stopPropagation()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-zinc-700 transition-colors"
                  >
                    <Layers className="w-3 h-3" />
                    {item.deckName}
                  </Link>

                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400 text-[11px]">
                    {item.systemJudged && (
                      <ShieldCheck className="w-3 h-3 text-amber-500" />
                    )}
                    {formatChallengeLabel(item.mode, item.challengeType)}
                  </span>

                  <span
                    className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${ratingMeta.style}`}
                  >
                    {ratingMeta.label}
                  </span>

                  <span className="text-[11px] text-stone-400 tabular-nums font-mono">
                    {timeStr}
                    {item.responseTimeMs > 0
                      ? ` · ${(item.responseTimeMs / 1000).toFixed(1)}s`
                      : ""}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {selectedCard && (
        <ReviewCardDetailModal card={selectedCard} onClose={() => setSelectedCard(null)} />
      )}
    </div>
  );
}

export default function TodayReviewsPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-5xl mx-auto py-12 text-center text-sm text-stone-500">
          Memuat log review...
        </div>
      }
    >
      <TodayReviewsInner />
    </Suspense>
  );
}
