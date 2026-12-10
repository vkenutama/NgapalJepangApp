"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  GraduationCap,
  Layers,
  Search,
  Sparkles,
  Volume2,
} from "lucide-react";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { ModernSelect } from "@/components/ModernSelect";
import { useTts } from "@/components/TtsProvider";
import { formatDueStatus } from "@/lib/card-sort";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";

interface DueCardItem {
  id: string;
  noteId: string;
  deckId: string;
  deckName: string;
  deckPath?: string;
  state: number;
  due: string;
  reps: number;
  lapses: number;
  suspended: boolean;
  masteryStage: number;
  masteryScore: number;
  front: string;
  back: string;
  reading: string;
  tags: string;
}

interface DueCounts {
  dueTotal: number;
  learningTotal: number;
  reviewDueTotal: number;
  newTotal: number;
}

interface DueSubdeckSummary {
  id: string;
  name: string;
  path: string;
  dueCount: number;
  newCount: number;
}

interface DueDeckSummary {
  id: string;
  name: string;
  dueCount: number;
  newCount: number;
  subdecks: DueSubdeckSummary[];
}

function DueCardsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get("tab") || "due") as
    | "due"
    | "new"
    | "all";

  const [tab, setTab] = useState<"due" | "new" | "all">(
    initialTab === "new" || initialTab === "all" ? initialTab : "due"
  );
  const [deckId, setDeckId] = useState(searchParams.get("deckId") || "");
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query.trim());
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [counts, setCounts] = useState<DueCounts>({
    dueTotal: 0,
    learningTotal: 0,
    reviewDueTotal: 0,
    newTotal: 0,
  });
  const [scopedCounts, setScopedCounts] = useState<{
    dueTotal: number;
    newTotal: number;
  }>({ dueTotal: 0, newTotal: 0 });
  const [decks, setDecks] = useState<DueDeckSummary[]>([]);
  const [items, setItems] = useState<DueCardItem[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const pageSize = 50;

  const { toggleSpeak, isSpeakingText } = useTts();

  const fetchDueList = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        tab,
        page: String(page),
        pageSize: String(pageSize),
        ...(deckId ? { deckId } : {}),
        ...(debouncedQuery ? { q: debouncedQuery } : {}),
      });
      const res = await fetch(`/api/study/due?${qs.toString()}`);
      const data = await res.json();
      if (res.ok) {
        const nextCounts = data.counts ?? {
          dueTotal: 0,
          learningTotal: 0,
          reviewDueTotal: 0,
          newTotal: 0,
        };
        setCounts(nextCounts);
        setScopedCounts(
          data.scopedCounts ?? {
            dueTotal: nextCounts.dueTotal,
            newTotal: nextCounts.newTotal,
          }
        );
        setDecks(data.decks ?? []);
        setItems(data.items ?? []);
        setTotalItems(Number(data.totalItems ?? 0));
      }
    } finally {
      setLoading(false);
    }
  }, [tab, page, deckId, debouncedQuery]);

  useEffect(() => {
    void fetchDueList();
  }, [fetchDueList]);

  function handleTabChange(nextTab: "due" | "new" | "all") {
    setTab(nextTab);
    setPage(1);
    const qs = new URLSearchParams({ tab: nextTab });
    if (deckId) qs.set("deckId", deckId);
    router.replace(`/due?${qs.toString()}`);
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="w-9 h-9 rounded-full bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            title="Kembali ke Dashboard"
            aria-label="Kembali ke Dashboard"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="font-editorial text-xl sm:text-2xl font-bold tracking-tight flex items-center gap-2">
              <Clock className="w-5 h-5 text-sky-500" />
              Kartu Due &amp; Kartu Baru
            </h1>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Antrean kartu jatuh tempo &amp; kartu baru hari ini (sesuai batas review harian tiap deck).
            </p>
          </div>
        </div>

        <Link
          href={`/study/${deckId || "all"}?mode=fsrs`}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors shadow-xs"
        >
          <GraduationCap className="w-4 h-4" />
          Mulai Belajar{deckId ? "" : " (Semua Deck)"}
        </Link>
      </div>

      {/* Per-Deck Breakdown Pills (Grouped by Parent Deck) */}
      {decks.length > 0 && (() => {
        const activeParent = decks.find(
          (g) =>
            g.id === deckId || g.subdecks.some((s) => s.id === deckId)
        );
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setDeckId("");
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${
                  !deckId
                    ? "bg-stone-900 text-white dark:bg-white dark:text-stone-950 border-transparent font-semibold"
                    : "bg-white dark:bg-[#18181B] border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                }`}
              >
                Semua Deck ({counts.dueTotal + counts.newTotal})
              </button>
              {decks.map((d) => {
                const isGroupActive =
                  deckId === d.id ||
                  d.subdecks.some((s) => s.id === deckId);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setDeckId(deckId === d.id ? "" : d.id);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors tabular-nums ${
                      isGroupActive
                        ? "bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] font-semibold"
                        : "bg-white dark:bg-[#18181B] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <span>{d.name}</span>
                    {d.subdecks.length > 0 && (
                      <span className="text-[10px] opacity-65">
                        ({d.subdecks.length} sub)
                      </span>
                    )}
                    <span className="text-[10px] opacity-75">
                      {d.dueCount}/{d.newCount}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeParent && activeParent.subdecks.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pl-1">
                <button
                  type="button"
                  onClick={() => {
                    setDeckId(activeParent.id);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors tabular-nums ${
                    deckId === activeParent.id
                      ? "bg-stone-900 text-white dark:bg-white dark:text-stone-950 border-transparent font-semibold"
                      : "bg-white dark:bg-[#18181B] border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                  }`}
                >
                  Semua {activeParent.name} ({activeParent.dueCount}/
                  {activeParent.newCount})
                </button>
                {activeParent.subdecks.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      setDeckId(deckId === sub.id ? activeParent.id : sub.id);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-medium transition-colors tabular-nums ${
                      deckId === sub.id
                        ? "bg-indigo-600 text-white border-indigo-600 font-semibold dark:bg-indigo-500 dark:border-indigo-500"
                        : "bg-white dark:bg-[#18181B] border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <span className="opacity-60">↳</span>
                    <span>{sub.name}</span>
                    <span className="text-[10px] opacity-75">
                      {sub.dueCount}/{sub.newCount}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Tabs + Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/70">
          {(
            [
              {
                id: "due",
                label: `Due (${scopedCounts.dueTotal})`,
                icon: Clock,
              },
              {
                id: "new",
                label: `Baru (${scopedCounts.newTotal})`,
                icon: Sparkles,
              },
              {
                id: "all",
                label: `Semua (${scopedCounts.dueTotal + scopedCounts.newTotal})`,
                icon: Layers,
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabChange(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  tab === item.id
                    ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs font-semibold"
                    : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="w-52">
            <ModernSelect
              compact
              emptyLabel="Semua Deck"
              placeholder="Semua Deck"
              options={decks.flatMap((d) => [
                {
                  value: d.id,
                  label: `${d.name} (${d.dueCount}/${d.newCount})`,
                },
                ...d.subdecks.map((s) => ({
                  value: s.id,
                  label: `↳ ${s.path} (${s.dueCount}/${s.newCount})`,
                })),
              ])}
              value={deckId}
              onChange={(val) => {
                setDeckId(val);
                setPage(1);
              }}
            />
          </div>
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Cari kata atau arti..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
        </div>
      </div>

      {/* Cards List */}
      {loading ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-20 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-dashed border-stone-300 dark:border-stone-800 p-10 text-center space-y-2">
          <Clock className="w-8 h-8 mx-auto text-stone-400" />
          <div className="text-sm font-medium text-stone-700 dark:text-stone-200">
            {tab === "due"
              ? "Tidak ada kartu yang sedang due."
              : tab === "new"
                ? "Tidak ada kartu baru tersisa."
                : "Tidak ada kartu due maupun baru yang cocok."}
          </div>
          {tab === "due" && counts.newTotal > 0 && (
            <button
              type="button"
              onClick={() => handleTabChange("new")}
              className="text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              Lihat {counts.newTotal} Kartu Baru →
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5 pb-12">
          {items.map((item) => {
            const dueInfo = formatDueStatus({
              state: item.state,
              due: item.due,
              suspended: item.suspended,
            });
            return (
              <div
                key={item.id}
                className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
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
                      onClick={() => toggleSpeak(item.front)}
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-zinc-700 transition-colors"
                  >
                    <Layers className="w-3 h-3" />
                    {item.deckPath || item.deckName}
                  </Link>

                  <span
                    title={dueInfo.label}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums ${dueInfo.badgeClass}`}
                  >
                    {dueInfo.shortLabel}
                  </span>

                  {item.masteryScore > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold tabular-nums">
                      {item.masteryScore}%
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-stone-500 dark:text-stone-400 tabular-nums">
              <span>
                Halaman {page} / {totalPages} · {totalItems.toLocaleString("id-ID")} kartu
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function DueCardsPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-5xl mx-auto p-6 text-sm text-stone-500">
          Memuat daftar kartu due &amp; baru...
        </div>
      }
    >
      <DueCardsInner />
    </Suspense>
  );
}
