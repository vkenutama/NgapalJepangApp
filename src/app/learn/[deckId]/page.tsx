"use client";
import { LanguagePractice } from "@/components/LanguagePractice";
import { parseNoteConfig, resolveNoteConfig } from "@/lib/card-config";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  GraduationCap,
  History,
  Link2,
  Pencil,
  RotateCcw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Volume2,
  X,
} from "lucide-react";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { ModernSelect } from "@/components/ModernSelect";
import { StructuredFieldEditor } from "@/components/StructuredFieldEditor";
import { matchesSearchQuery } from "@/lib/search";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useTts } from "@/components/TtsProvider";
import { useFurigana, type FuriganaMode } from "@/components/FuriganaProvider";
import {
  mergeNoteFieldDefs,
  parseDeckCardTemplate,
  resolveStudyFieldRoles,
} from "@/lib/deck-field-layout";
import {
  formatPartOfSpeech,
  parseFieldDefsJson,
  parseFieldsJson,
} from "@/lib/types";

interface LearnCard {
  id: string;
  direction: string;
  state: number;
  reps: number;
  lapses: number;
  stability: number;
  difficulty: number;
  masteryScore: number;
  masteryStage: number;
  readingHits: number;
  recallHits: number;
  avgResponseMs: number;
  due: string;
  lastReview: string | null;
  createdAt: string;
  note: {
    id: string;
    fieldsJson: string;
    cardConfigJson?: string | null;
    tags: string;
    noteType: {
      id: string;
      name: string;
      kind: string;
      fieldsJson: string;
      frontField: string;
      backField: string;
      studyRolesJson?: string | null;
    };
  };
  deck: { id: string; name: string; cardTemplateJson?: string | null };
}

interface LearnDeckStats {
  totalCards: number;
  newCount: number;
  weakCount: number;
  developingCount: number;
  masteredCount: number;
  avgMastery: number;
  totalLapses: number;
  totalReps: number;
}

type SortKey =
  | "mastery_asc"
  | "lapses_desc"
  | "mastery_desc"
  | "new_first"
  | "newest"
  | "oldest";

type FilterKey = "all" | "weak" | "new" | "mastered";

function getStateLabel(state: number): { label: string; cls: string } {
  switch (state) {
    case 0:
      return {
        label: "Baru",
        cls: "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
      };
    case 1:
      return {
        label: "Belajar",
        cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
      };
    case 2:
      return {
        label: "Review",
        cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
      };
    case 3:
      return {
        label: "Miss / Ulangi",
        cls: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
      };
    default:
      return {
        label: "Aktif",
        cls: "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
      };
  }
}

function getMasteryColor(score: number): {
  bar: string;
  text: string;
  label: string;
} {
  if (score >= 75) {
    return {
      bar: "bg-emerald-500",
      text: "text-emerald-600 dark:text-emerald-400",
      label: "Kuat",
    };
  }
  if (score >= 40) {
    return {
      bar: "bg-amber-400",
      text: "text-amber-600 dark:text-amber-400",
      label: "Berkembang",
    };
  }
  return {
    bar: "bg-rose-500",
    text: "text-rose-600 dark:text-rose-400",
    label: "Perlu Fokus",
  };
}

function LearnPageInner() {
  const params = useParams<{ deckId: string }>();
  const deckId = params.deckId;
  const { toggleSpeak, isSpeakingText } = useTts();

  const [deckName, setDeckName] = useState("Belajar Kotoba");
  const [deckTemplateJson, setDeckTemplateJson] = useState<string | null>(null);
  const [stats, setStats] = useState<LearnDeckStats | null>(null);
  const [allCards, setAllCards] = useState<LearnCard[]>([]);
  const [loading, setLoading] = useState(true);

  const [sortBy, setSortBy] = useState<SortKey>("mastery_asc");
  const [filterBy, setFilterBy] = useState<FilterKey>("all");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("ngapal:learn-sort");
      if (
        saved === "mastery_asc" ||
        saved === "lapses_desc" ||
        saved === "mastery_desc" ||
        saved === "new_first" ||
        saved === "newest" ||
        saved === "oldest"
      ) {
        setSortBy(saved);
      }
    } catch {}
  }, []);

  function handleSortChange(next: SortKey) {
    setSortBy(next);
    try {
      localStorage.setItem("ngapal:learn-sort", next);
    } catch {}
  }
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebouncedValue(searchQuery.trim());
  const [index, setIndex] = useState(0);
  const { furiganaMode: globalFuriganaMode } = useFurigana();
  const [furiganaOverride, setFuriganaOverride] = useState<FuriganaMode | null>(null);
  const furiganaMode = furiganaOverride ?? globalFuriganaMode;
  const [showStatsPanel, setShowStatsPanel] = useState(false);
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editFields, setEditFields] = useState<Record<string, string>>({});
  const [editTags, setEditTags] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/learn/${encodeURIComponent(deckId)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setDeckName(data.deck?.name ?? "Belajar Kotoba");
        setDeckTemplateJson(data.deck?.cardTemplateJson ?? null);
        setStats(data.stats ?? null);
        setAllCards(Array.isArray(data.cards) ? data.cards : []);
        setIndex(0);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [deckId]);

  const filteredAndSorted = useMemo(() => {
    const q = debouncedSearchQuery.toLowerCase();

    const filtered = allCards.filter((c) => {
      if (filterBy === "weak") {
        if (!(c.state !== 0 && (c.masteryScore < 40 || c.lapses >= 2))) {
          return false;
        }
      } else if (filterBy === "new") {
        if (c.state !== 0) return false;
      } else if (filterBy === "mastered") {
        if (!(c.state !== 0 && c.masteryScore >= 75)) return false;
      }

      if (q) {
        const fields = parseFieldsJson(c.note.fieldsJson);
        if (!matchesSearchQuery(q, ...Object.values(fields), c.note.tags)) {
          return false;
        }
      }
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case "mastery_asc":
          if (a.masteryScore !== b.masteryScore) {
            return a.masteryScore - b.masteryScore;
          }
          if (b.lapses !== a.lapses) return b.lapses - a.lapses;
          return a.reps - b.reps;
        case "lapses_desc":
          if (b.lapses !== a.lapses) return b.lapses - a.lapses;
          return a.masteryScore - b.masteryScore;
        case "mastery_desc":
          if (b.masteryScore !== a.masteryScore) {
            return b.masteryScore - a.masteryScore;
          }
          return a.lapses - b.lapses;
        case "new_first":
          if ((a.state === 0) !== (b.state === 0)) {
            return a.state === 0 ? -1 : 1;
          }
          return a.masteryScore - b.masteryScore;
        case "newest":
          return (
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
        case "oldest":
          return (
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
          );
        default:
          return 0;
      }
    });

    return sorted;
  }, [allCards, filterBy, debouncedSearchQuery, sortBy]);

  // Clamp index when list changes
  useEffect(() => {
    setIndex(0);
  }, [sortBy, filterBy, debouncedSearchQuery]);

  const safeIndex =
    filteredAndSorted.length > 0
      ? Math.min(index, filteredAndSorted.length - 1)
      : 0;
  const currentCard = filteredAndSorted[safeIndex] ?? null;

  const goPrev = useCallback(() => {
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  const goNext = useCallback(() => {
    setIndex((i) => Math.min(Math.max(0, filteredAndSorted.length - 1), i + 1));
  }, [filteredAndSorted.length]);

  const goRandom = useCallback(() => {
    if (filteredAndSorted.length <= 1) return;
    let next = Math.floor(Math.random() * filteredAndSorted.length);
    if (next === safeIndex) next = (next + 1) % filteredAndSorted.length;
    setIndex(next);
  }, [filteredAndSorted.length, safeIndex]);

  // Keyboard navigation (Left/Right arrows)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (editing) return;
      const target = e.target;
      if (
        (target instanceof HTMLInputElement &&
          !target.disabled &&
          !["checkbox", "radio", "button", "submit", "reset"].includes(
            target.type
          )) ||
        (target instanceof HTMLTextAreaElement && !target.disabled) ||
        (target instanceof HTMLSelectElement && !target.disabled) ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editing, goNext, goPrev]);

  function cycleFurigana() {
    const order: FuriganaMode[] = ["hover", "show", "hide"];
    setFuriganaOverride(order[(order.indexOf(furiganaMode) + 1) % order.length]);
  }

  function openEditModal() {
    if (!currentCard) return;
    setEditFields(parseFieldsJson(currentCard.note.fieldsJson));
    setEditTags(currentCard.note.tags);
    setEditing(true);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!currentCard) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/notes/${currentCard.note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: editFields,
          tags: editTags,
        }),
      });
      if (res.ok) {
        const updatedFieldsJson = JSON.stringify(editFields);
        const targetNoteId = currentCard.note.id;
        setAllCards((prev) =>
          prev.map((c) =>
            c.note.id === targetNoteId
              ? {
                  ...c,
                  note: {
                    ...c.note,
                    fieldsJson: updatedFieldsJson,
                    tags: editTags,
                  },
                }
              : c
          )
        );
        setEditing(false);
      }
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-4 space-y-3">
      {/* Compact Single-Row Top Navigation Bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href={deckId === "all" ? "/" : `/decks/${deckId}`}
            title="Kembali ke Deck"
            aria-label="Kembali ke Deck"
            className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-800 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <h1 className="text-sm sm:text-base font-bold truncate">
            {deckName}
          </h1>
          <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold shrink-0">
            <BookOpen className="w-3 h-3" />
            Belajar
          </span>
          {filteredAndSorted.length > 0 && (
            <span className="text-xs font-medium tabular-nums text-stone-500 dark:text-stone-400 shrink-0">
              {safeIndex + 1}/{filteredAndSorted.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={goRandom}
            title="Lompat ke kotoba acak"
            aria-label="Lompat ke kotoba acak"
            className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-800 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
          >
            <Shuffle className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowFilterPanel((v) => !v)}
            title="Urutkan & Filter Kotoba"
            aria-label="Urutkan & Filter Kotoba"
            className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-colors ${
              showFilterPanel || filterBy !== "all" || searchQuery
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowStatsPanel((v) => !v)}
            title="Tampilkan / Sembunyikan Statistik"
            aria-label="Tampilkan / Sembunyikan Statistik"
            className={`w-8 h-8 rounded-xl border flex items-center justify-center transition-colors ${
              showStatsPanel
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
            }`}
          >
            <BarChart3 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={cycleFurigana}
            title={`Furigana: ${furiganaMode}`}
            aria-label="Ubah mode furigana"
            className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-800 flex items-center justify-center text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
          >
            {furiganaMode === "hide" ? (
              <EyeOff className="w-4 h-4" />
            ) : (
              <Eye className="w-4 h-4" />
            )}
          </button>

          <Link
            href={`/study/${deckId}?mode=fsrs`}
            title="Masuk ke Mode Review FSRS"
            aria-label="Masuk ke Mode Review FSRS"
            className="w-8 h-8 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] flex items-center justify-center transition-colors"
          >
            <GraduationCap className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {/* Collapsible Sort, Filter & Search Bar (only shown when toggled) */}
      {showFilterPanel && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-52">
              <ModernSelect
                compact
                hideEmptyOption
                icon={<ArrowUpDown className="w-3.5 h-3.5 text-stone-400 shrink-0" />}
                options={[
                  {
                    value: "mastery_asc",
                    label: "Urut: Pemahaman Terburuk",
                    icon: <TrendingDown className="w-3.5 h-3.5 text-amber-500" />,
                  },
                  {
                    value: "lapses_desc",
                    label: "Urut: Paling Sering Miss",
                    icon: <RotateCcw className="w-3.5 h-3.5 text-rose-500" />,
                  },
                  {
                    value: "new_first",
                    label: "Urut: Kotoba Baru Dulu",
                    icon: <Sparkles className="w-3.5 h-3.5 text-sky-500" />,
                  },
                  {
                    value: "mastery_desc",
                    label: "Urut: Pemahaman Terbaik",
                    icon: <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />,
                  },
                  {
                    value: "newest",
                    label: "Urut: Terbaru Ditambahkan",
                    icon: <Clock className="w-3.5 h-3.5 text-stone-400" />,
                  },
                  {
                    value: "oldest",
                    label: "Urut: Terlama Ditambahkan",
                    icon: <History className="w-3.5 h-3.5 text-stone-400" />,
                  },
                ]}
                value={sortBy}
                onChange={(v) => handleSortChange(v as SortKey)}
              />
            </div>

            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-stone-100 dark:bg-stone-800/80 text-[11px]">
              {(
                [
                  { id: "all", label: "Semua" },
                  { id: "weak", label: "Lemah" },
                  { id: "new", label: "Baru" },
                  { id: "mastered", label: "Dikuasai" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterBy(f.id)}
                  className={`px-2 py-1 rounded-lg font-semibold transition-colors ${
                    filterBy === f.id
                      ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                      : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative flex-1 min-w-[160px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari kanji / arti..."
              className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 pl-8 pr-7 py-1.5 text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Hapus pencarian"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Focused Single-Kotoba View */}
      {loading ? (
        <div className="h-80 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse" />
      ) : !currentCard ? (
        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-10 text-center space-y-3">
          <BookOpen className="w-10 h-10 mx-auto text-stone-400" />
          <p className="text-sm font-semibold text-stone-700 dark:text-stone-200">
            Tidak ada kotoba yang cocok dengan filter ini.
          </p>
          <button
            type="button"
            onClick={() => {
              setFilterBy("all");
              setSearchQuery("");
            }}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors"
          >
            Tampilkan Semua Kotoba
          </button>
        </div>
      ) : (
        (() => {
          const fields = parseFieldsJson(currentCard.note.fieldsJson);
          const rawDefs = parseFieldDefsJson(
            currentCard.note.noteType.fieldsJson
          );
          let defs = mergeNoteFieldDefs(rawDefs, fields);
          const template = parseDeckCardTemplate(
            currentCard.deck.cardTemplateJson ?? deckTemplateJson
          );
          const config = resolveNoteConfig(currentCard.note.noteType, fields, template, parseNoteConfig(currentCard.note.cardConfigJson));
          defs = config.fields.filter(f => config.fieldLayout[f.key] !== "hide");
          const roles = resolveStudyFieldRoles(
            currentCard.note.noteType,
            fields,
            template, parseNoteConfig(currentCard.note.cardConfigJson)
          );
          const frontKey = roles.frontField;
          const backKey = roles.meaningField;
          const front = fields[frontKey] ?? "";
          const back = fields[backKey] ?? "";
          const readingVal = roles.readingField
            ? (fields[roles.readingField] ?? "")
            : "";
          const setsuzokuVal = roles.setsuzokuField
            ? (fields[roles.setsuzokuField] ?? "")
            : "";
          const posText = defs.some(d => d.key === "partOfSpeech") ? formatPartOfSpeech(fields.partOfSpeech) : "";
          const extraDefs = defs.filter(
            (d) =>
              d.key !== frontKey &&
              d.key !== backKey &&
              d.key !== roles.readingField &&
              d.key !== "partOfSpeech" &&
              d.key !== "jlptLevel" &&
              d.key !== roles.setsuzokuField &&
              fields[d.key]
          );

          const stateMeta = getStateLabel(currentCard.state);
          const masteryMeta = getMasteryColor(currentCard.masteryScore ?? 0);

          return (
            <div className="space-y-4">
              {/* Primary Focused Kotoba Card flanked by Left / Right navigation */}
              <div className="flex items-stretch sm:items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  disabled={safeIndex <= 0}
                  onClick={goPrev}
                  title="Sebelumnya (←)"
                  aria-label="Sebelumnya"
                  className="shrink-0 w-9 sm:w-11 self-center h-14 sm:h-20 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 hover:border-stone-300 dark:hover:border-stone-700 flex items-center justify-center disabled:opacity-30 transition-all shadow-xs"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                <div className="flex-1 min-w-0 rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-5 sm:p-8 shadow-xs space-y-5">
                {/* Meta row */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-semibold text-stone-500 dark:text-stone-400">
                      {currentCard.deck.name} • {currentCard.note.noteType.name}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-semibold ${stateMeta.cls}`}
                    >
                      {stateMeta.label}
                    </span>
                    {defs.some(d => d.key === "jlptLevel") && fields.jlptLevel && (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-semibold">
                        {fields.jlptLevel}
                      </span>
                    )}
                    {posText && (
                      <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-medium">
                        {posText}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={openEditModal}
                      title="Edit Kotoba"
                      aria-label="Edit Kotoba"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSpeak(front, "Kotoba")}
                      title="Putar pelafalan Jepang"
                      aria-label="Putar pelafalan Jepang"
                      className={`inline-flex items-center justify-center w-9 h-9 rounded-xl border transition-colors ${
                        isSpeakingText(front)
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                      }`}
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Big Expression & Reading */}
                <div className="text-center py-2 space-y-2">
                  <div className="text-4xl sm:text-5xl font-bold tracking-wide text-stone-900 dark:text-stone-50">
                    <FuriganaText text={front} mode={furiganaMode} />
                  </div>
                  {defs.some(d => d.key === roles.readingField) && readingVal && (
                    <p className="text-lg sm:text-xl font-medium text-amber-600 dark:text-amber-400">
                      {readingVal}
                    </p>
                  )}
                </div>

                {/* Meaning & Setsuzoku */}
                <div className="pt-4 border-t border-stone-100 dark:border-stone-800 space-y-3">
                  {back && backKey !== roles.readingField && (
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                        Arti
                      </div>
                      <div className="text-lg sm:text-xl font-semibold text-stone-900 dark:text-stone-50">
                        <MeaningText
                          text={back}
                          furiganaMode={furiganaMode}
                        />
                      </div>
                    </div>
                  )}

                  {defs.some(d => d.key === roles.setsuzokuField) && setsuzokuVal && (() => {
                    const patterns = setsuzokuVal
                      .split(/\n+/)
                      .map((l) => l.trim().replace(/^(?:[①②③④⑤⑥⑦⑧⑨⑩]|\d+[.)]|[-*•])\s*/, ""))
                      .filter(Boolean);
                    return (
                      <div className="rounded-xl border border-stone-200 dark:border-stone-800 border-l-4 border-l-indigo-500 bg-stone-50/80 dark:bg-stone-900/60 px-4 py-3 space-y-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Setsuzoku · Pola Koneksi</span>
                        </div>
                        <div className="space-y-2">
                          {patterns.map((pattern, pIdx) => (
                            <div
                              key={pIdx}
                              className="flex items-start gap-2.5"
                            >
                              <span className="shrink-0 mt-0.5 w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 text-[11px] font-bold flex items-center justify-center tabular-nums">
                                {pIdx + 1}
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5 text-sm sm:text-base font-medium text-stone-900 dark:text-stone-100">
                                {pattern.split(/\s*\+\s*/).map((part, idx, arr) => (
                                  <React.Fragment key={idx}>
                                    <span className="px-2.5 py-0.5 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-700/80 shadow-2xs">
                                      {part.trim()}
                                    </span>
                                    {idx < arr.length - 1 && (
                                      <span className="text-xs font-bold text-indigo-500 dark:text-indigo-400">
                                        +
                                      </span>
                                    )}
                                  </React.Fragment>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Example Sentences & Notes — High-Contrast Primary Text */}
                  {extraDefs.map((d) => {
                    const rawVal = fields[d.key] ?? "";
                    const isExampleField =
                      d.key.toLowerCase().includes("example") ||
                      d.key.toLowerCase().includes("context") ||
                      d.key.toLowerCase().includes("kalimat");

                    const exampleBlocks = isExampleField
                      ? rawVal
                          .replace(/\s*([①②③④⑤⑥⑦⑧⑨⑩])/g, "\n\n$1")
                          .split(/\n{2,}/)
                          .map((b) =>
                            b
                              .trim()
                              .replace(/^(?:[①②③④⑤⑥⑦⑧⑨⑩]|\d+[.)])\s*/, "")
                          )
                          .filter(Boolean)
                      : [];

                    return (
                      <div
                        key={d.key}
                        className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/70 dark:border-stone-800 px-4 py-3 space-y-2"
                      >
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                          {d.label}
                        </div>
                        {isExampleField && exampleBlocks.length > 0 ? (
                          <div className="space-y-3">
                            {exampleBlocks.map((block, bIdx) => (
                              <div
                                key={bIdx}
                                className="flex items-start gap-3 text-base sm:text-lg text-stone-900 dark:text-stone-100 leading-relaxed"
                              >
                                <span className="shrink-0 mt-1 w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 text-xs font-bold flex items-center justify-center tabular-nums">
                                  {bIdx + 1}
                                </span>
                                <div className="min-w-0 flex-1 whitespace-pre-wrap">
                                  <FuriganaText
                                    text={block}
                                    mode={furiganaMode}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-base sm:text-lg text-stone-900 dark:text-stone-100 whitespace-pre-wrap leading-relaxed">
                            <FuriganaText
                              text={rawVal}
                              mode={furiganaMode}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                </div>

                <button
                  type="button"
                  disabled={safeIndex >= filteredAndSorted.length - 1}
                  onClick={goNext}
                  title="Berikutnya (→)"
                  aria-label="Berikutnya"
                  className="shrink-0 w-9 sm:w-11 self-center h-14 sm:h-20 rounded-2xl bg-indigo-600 hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400 text-white flex items-center justify-center disabled:opacity-30 transition-all shadow-xs"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>

              <LanguagePractice key={deckId} mode="guided" deckId={deckId} />

              {/* Per-Kotoba & Deck Statistics (Below Flashcard, toggled via icon) */}
              {showStatsPanel && (
                <div className="space-y-3">
                  <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-stone-700 dark:text-stone-200">
                        Statistik Kotoba Ini
                      </span>
                      <span className={`font-bold tabular-nums ${masteryMeta.text}`}>
                        {currentCard.masteryScore}% • {masteryMeta.label}
                      </span>
                    </div>

                    <div className="h-2 w-full rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${masteryMeta.bar}`}
                        style={{
                          width: `${Math.min(100, Math.max(4, currentCard.masteryScore ?? 0))}%`,
                        }}
                      />
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
                      <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 px-3 py-2">
                        <div className="text-[11px] text-stone-500 dark:text-stone-400">
                          Total Review
                        </div>
                        <div className="font-bold tabular-nums text-stone-900 dark:text-stone-100">
                          {currentCard.reps}×
                        </div>
                      </div>
                      <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 px-3 py-2">
                        <div className="text-[11px] text-rose-600 dark:text-rose-400">
                          Total Miss
                        </div>
                        <div className="font-bold tabular-nums text-rose-600 dark:text-rose-400">
                          {currentCard.lapses}×
                        </div>
                      </div>
                      <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 px-3 py-2">
                        <div className="text-[11px] text-stone-500 dark:text-stone-400">
                          Baca / Recall
                        </div>
                        <div className="font-bold tabular-nums text-stone-900 dark:text-stone-100">
                          {currentCard.readingHits} / {currentCard.recallHits}
                        </div>
                      </div>
                      <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 px-3 py-2">
                        <div className="text-[11px] text-stone-500 dark:text-stone-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          Rata Respon
                        </div>
                        <div className="font-bold tabular-nums text-stone-900 dark:text-stone-100">
                          {currentCard.avgResponseMs > 0
                            ? `${(currentCard.avgResponseMs / 1000).toFixed(1)}d`
                            : "—"}
                        </div>
                      </div>
                    </div>
                  </div>

                  {stats && (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <div className="rounded-xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 px-3 py-2">
                        <div className="text-[11px] text-stone-500 dark:text-stone-400">
                          Rata Mastery
                        </div>
                        <div className="text-base font-bold tabular-nums text-stone-900 dark:text-stone-50">
                          {stats.avgMastery}%
                        </div>
                      </div>
                      <div className="rounded-xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 px-3 py-2">
                        <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                          Lemah / Miss
                        </div>
                        <div className="text-base font-bold tabular-nums text-rose-600 dark:text-rose-400">
                          {stats.weakCount}
                          <span className="text-[11px] font-normal text-stone-400 ml-1">
                            ({stats.totalLapses})
                          </span>
                        </div>
                      </div>
                      <div className="rounded-xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 px-3 py-2">
                        <div className="text-[11px] text-sky-600 dark:text-sky-400 font-medium">
                          Baru
                        </div>
                        <div className="text-base font-bold tabular-nums text-sky-600 dark:text-sky-400">
                          {stats.newCount}
                        </div>
                      </div>
                      <div className="rounded-xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 px-3 py-2">
                        <div className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                          Berkembang
                        </div>
                        <div className="text-base font-bold tabular-nums text-amber-600 dark:text-amber-400">
                          {stats.developingCount}
                        </div>
                      </div>
                      <div className="rounded-xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 px-3 py-2 col-span-2 sm:col-span-1">
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                          Dikuasai
                        </div>
                        <div className="text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {stats.masteredCount}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()
      )}

      {/* Inline Edit Modal */}
      {editing && currentCard && (
        <div
          onClick={() => setEditing(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveEdit}
            className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-stone-100 dark:border-stone-800">
              <h3 className="font-bold text-sm text-stone-900 dark:text-stone-100">
                Edit Catatan Kotoba
              </h3>
              <button
                type="button"
                onClick={() => setEditing(false)}
                aria-label="Tutup modal edit"
                className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {parseFieldDefsJson(currentCard.note.noteType.fieldsJson).map((d) => {
              const isMeaningField =
                d.key === currentCard.note.noteType.backField ||
                d.key === "meaning";
              const isExampleField =
                d.key.toLowerCase().includes("example") ||
                d.key.toLowerCase().includes("context") ||
                d.key.toLowerCase().includes("kalimat");

              return (
                <div key={d.key}>
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                    {d.label}
                  </label>
                  {isMeaningField || isExampleField ? (
                    <StructuredFieldEditor
                      key={`${currentCard.note.id}-${d.key}`}
                      kind={isMeaningField ? "meaning" : "example"}
                      value={editFields[d.key] ?? ""}
                      onChange={(nextVal) =>
                        setEditFields((p) => ({
                          ...p,
                          [d.key]: nextVal,
                        }))
                      }
                    />
                  ) : d.type === "textarea" ? (
                    <textarea
                      rows={3}
                      value={editFields[d.key] ?? ""}
                      onChange={(e) =>
                        setEditFields((p) => ({
                          ...p,
                          [d.key]: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  ) : (
                    <input
                      type="text"
                      value={editFields[d.key] ?? ""}
                      onChange={(e) =>
                        setEditFields((p) => ({
                          ...p,
                          [d.key]: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  )}
                </div>
              );
            })}

            <div>
              <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                Tag
              </label>
              <input
                type="text"
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                {savingEdit ? "Menyimpan..." : "Simpan"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function LearnPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-stone-500">
          Memuat halaman belajar kotoba...
        </div>
      }
    >
      <LearnPageInner />
    </Suspense>
  );
}
