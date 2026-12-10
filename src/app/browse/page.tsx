"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownAZ,
  ArrowUpDown,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  FolderInput,
  History,
  Layers,
  PauseCircle,
  Pencil,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  TrendingDown,
  Volume2,
  X,
} from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { ModernSelect } from "@/components/ModernSelect";
import { useTts } from "@/components/TtsProvider";
import {
  formatDueStatus,
  TERM_SORT_OPTIONS,
  type TermSortKey,
} from "@/lib/card-sort";
import {
  formatPartOfSpeech,
  parseFieldDefsJson,
  parseFieldsJson,
} from "@/lib/types";

interface BrowseNote {
  id: string;
  fieldsJson: string;
  tags: string;
  createdAt?: string;
  deck: { id: string; name: string };
  noteType: {
    id: string;
    name: string;
    kind: string;
    fieldsJson: string;
    frontField: string;
    backField: string;
  };
  cards: {
    id: string;
    state: number;
    reps: number;
    lapses?: number;
    due: string;
    suspended: boolean;
    masteryScore?: number;
    masteryStage?: number;
    scheduledDays?: number;
  }[];
}

interface DeckTreeItem extends DeckSelectItem {
  subdeckCount?: number;
}

const STATE_BADGE: Record<number, { label: string; style: string }> = {
  0: {
    label: "Baru",
    style:
      "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
  },
  1: {
    label: "Belajar",
    style:
      "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
  },
  2: {
    label: "Review",
    style:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  },
  3: {
    label: "Belajar ulang",
    style:
      "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
  },
};

function BrowsePageInner() {
  const confirmDialog = useConfirm();
  const searchParams = useSearchParams();
  const initialKind = searchParams.get("kind") || "all";

  const [notes, setNotes] = useState<BrowseNote[]>([]);
  const [totalNotes, setTotalNotes] = useState(0);
  const [browseCounts, setBrowseCounts] = useState({ dueC: 0, weakC: 0 });
  const [decks, setDecks] = useState<DeckTreeItem[]>([]);
  const [deckLoadError, setDeckLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [kindFilter, setKindFilter] = useState<string>(initialKind);
  const [deckFilter, setDeckFilter] = useState<string>("");
  const [stateFilter, setStateFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<TermSortKey>("newest");
  const [jlptFilter, setJlptFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("ngapal:browse-sort");
      if (saved && TERM_SORT_OPTIONS.some((o) => o.value === saved)) {
        setSortBy(saved as TermSortKey);
      }
    } catch {}
  }, []);

  function handleSortChange(next: TermSortKey) {
    setSortBy(next);
    try {
      localStorage.setItem("ngapal:browse-sort", next);
    } catch {}
  }

  // Edit & Selection
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editFields, setEditFields] = useState<Record<string, string>>({});
  const [editTags, setEditTags] = useState("");
  const [editDeckId, setEditDeckId] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkTargetDeckId, setBulkTargetDeckId] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);

  // Pagination (matching Deck View)
  const [browsePage, setBrowsePage] = useState(0);
  const [browsePerPage, setBrowsePerPage] = useState<25 | 50 | 100>(25);
  const [pageInput, setPageInput] = useState("1");

  useEffect(() => {
    try {
      const savedSize = Number(localStorage.getItem("ngapal:browse-page-size"));
      if (savedSize === 25 || savedSize === 50 || savedSize === 100) {
        setBrowsePerPage(savedSize);
      }
    } catch {}
  }, []);

  function handlePageSizeChange(nextSize: 25 | 50 | 100) {
    setBrowsePerPage(nextSize);
    setBrowsePage(0);
    try {
      localStorage.setItem("ngapal:browse-page-size", String(nextSize));
    } catch {}
  }

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 420);
    return () => clearTimeout(t);
  }, [query]);

  const loadDecks = useCallback(async () => {
    try {
      const decksRes = await fetch("/api/decks?minimal=1");
      const decksData = await decksRes.json();
      if (!decksRes.ok) {
        throw new Error(decksData.error || "Gagal memuat daftar deck.");
      }
      const deckList: DeckTreeItem[] = decksData.decks ?? [];
      setDecks(deckList);
      setDeckLoadError(null);
      if (!bulkTargetDeckId && deckList[0]) {
        setBulkTargetDeckId(deckList[0].id);
      }
    } catch (error) {
      setDeckLoadError(
        error instanceof Error ? error.message : "Gagal memuat daftar deck."
      );
    }
  }, [bulkTargetDeckId]);

  useEffect(() => {
    loadDecks();
  }, [loadDecks]);

  const loadCollection = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const qs = new URLSearchParams();
      if (deckFilter && deckFilter !== "all") qs.set("deckId", deckFilter);
      if (kindFilter !== "all") qs.set("kind", kindFilter);
      if (stateFilter !== "all") qs.set("state", stateFilter);
      if (jlptFilter !== "all") qs.set("jlpt", jlptFilter);
      if (sortBy !== "newest") qs.set("sort", sortBy);
      if (debouncedQuery) qs.set("q", debouncedQuery);
      qs.set("page", String(browsePage + 1));
      qs.set("pageSize", String(browsePerPage));
      if (browsePage > 0) qs.set("includeCounts", "0");

      const notesRes = await fetch(`/api/notes?${qs.toString()}`);
      const notesData = await notesRes.json();
      if (!notesRes.ok) {
        throw new Error(notesData.error || "Gagal memuat koleksi.");
      }
      setNotes(notesData.notes ?? []);
      setTotalNotes(
        typeof notesData.total === "number"
          ? notesData.total
          : (notesData.notes?.length ?? 0)
      );
      if (notesData.counts) {
        setBrowseCounts({
          dueC: notesData.counts.due ?? 0,
          weakC: notesData.counts.weak ?? 0,
        });
      }
    } catch (error) {
      setNotes([]);
      setTotalNotes(0);
      setBrowseCounts({ dueC: 0, weakC: 0 });
      setLoadError(
        error instanceof Error ? error.message : "Gagal memuat koleksi."
      );
    } finally {
      setLoading(false);
    }
  }, [
    browsePage,
    browsePerPage,
    debouncedQuery,
    deckFilter,
    jlptFilter,
    kindFilter,
    sortBy,
    stateFilter,
  ]);

  useEffect(() => {
    loadCollection();
  }, [loadCollection]);

  useEffect(() => {
    const onAdded = () => {
      loadDecks();
      loadCollection();
    };
    window.addEventListener("ngapal:note-added", onAdded);
    return () => window.removeEventListener("ngapal:note-added", onAdded);
  }, [loadCollection, loadDecks]);

  const orderedDecks = useMemo(() => {
    const byParent = new Map<string | null, DeckTreeItem[]>();
    for (const d of decks) {
      const k = d.parentId ?? null;
      const arr = byParent.get(k) ?? [];
      arr.push(d);
      byParent.set(k, arr);
    }
    const res: (DeckTreeItem & { depth: number })[] = [];
    const seen = new Set<string>();
    function walk(pid: string | null, depth: number) {
      for (const d of byParent.get(pid) ?? []) {
        if (seen.has(d.id)) continue;
        seen.add(d.id);
        res.push({ ...d, depth });
        walk(d.id, depth + 1);
      }
    }
    walk(null, 0);
    return res;
  }, [decks]);

  const filteredNotes = notes;

  useEffect(() => {
    setBrowsePage(0);
  }, [kindFilter, deckFilter, stateFilter, jlptFilter, sortBy, debouncedQuery]);

  const totalBrowsePages = Math.max(
    1,
    Math.ceil(totalNotes / browsePerPage)
  );
  const safeBrowsePage = Math.min(browsePage, totalBrowsePages - 1);
  const browsePageStart = safeBrowsePage * browsePerPage;
  const pagedNotes = notes;

  useEffect(() => {
    setPageInput(String(safeBrowsePage + 1));
  }, [safeBrowsePage]);

  const { toggleSpeak, isSpeakingText } = useTts();

  function speakJapanese(text: string) {
    toggleSpeak(text);
  }

  function startEdit(note: BrowseNote) {
    setEditingNoteId(note.id);
    setEditFields(parseFieldsJson(note.fieldsJson));
    setEditTags(note.tags);
    setEditDeckId(note.deck.id);
  }

  async function handleSaveEdit(e: React.FormEvent, noteId: string) {
    e.preventDefault();
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/notes/${noteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fields: editFields,
          tags: editTags,
          ...(editDeckId ? { deckId: editDeckId } : {}),
        }),
      });
      if (res.ok) {
        setEditingNoteId(null);
        await loadCollection();
      }
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteNote(noteId: string) {
    if (
      !(await confirmDialog({
        title: "Hapus Kartu",
        message: "Hapus kartu ini?",
        confirmLabel: "Hapus",
        variant: "danger",
      }))
    ) {
      return;
    }
    await fetch(`/api/notes/${noteId}`, { method: "DELETE" });
    await loadCollection();
  }

  function toggleSelect(noteId: string) {
    setSelectedIds((prev) =>
      prev.includes(noteId)
        ? prev.filter((id) => id !== noteId)
        : [...prev, noteId]
    );
  }

  async function runBulkAction(
    action: "move" | "suspend" | "unsuspend" | "reset" | "delete"
  ) {
    if (selectedIds.length === 0) return;
    if (
      action === "delete" &&
      !(await confirmDialog({
        title: "Hapus Kartu Terpilih",
        message: `Hapus ${selectedIds.length} kartu terpilih?`,
        confirmLabel: "Hapus",
        variant: "danger",
      }))
    ) {
      return;
    }
    if (
      action === "reset" &&
      !(await confirmDialog({
        title: "Reset Progres FSRS",
        message: `Reset progres FSRS untuk ${selectedIds.length} kartu terpilih?`,
        confirmLabel: "Reset",
        variant: "warning",
      }))
    ) {
      return;
    }
    setBulkBusy(true);
    try {
      const res = await fetch("/api/notes/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteIds: selectedIds,
          action,
          targetDeckId: action === "move" ? bulkTargetDeckId : undefined,
        }),
      });
      if (res.ok) {
        setSelectedIds([]);
        setSelectionMode(false);
        await loadCollection();
      }
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Database className="w-5 h-5 text-[var(--accent)]" />
          <h1 className="text-xl sm:text-2xl font-bold font-editorial tracking-tight text-[var(--foreground)]">
            Jelajahi Koleksi
          </h1>
        </div>
        <span className="text-xs font-semibold px-3 py-1 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--muted)] self-start sm:self-auto tabular-nums">
          {totalNotes.toLocaleString("id-ID")} kartu
        </span>
      </div>

      {/* Compact Horizontal Filter Panel (Above Search) */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-3.5 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Type Grouping */}
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]">
            {[
              { id: "all", label: "Semua" },
              { id: "kotoba", label: "Kotoba" },
              { id: "bunpou", label: "Bunpou" },
              { id: "custom", label: "Kustom" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={kindFilter === t.id}
                onClick={() => setKindFilter(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  kindFilter === t.id
                    ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs"
                    : "text-[var(--muted)] hover:text-[var(--foreground)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Deck & Subdeck Picker */}
          <div className="w-full sm:w-64">
            <DeckSelect
              decks={decks}
              value={deckFilter}
              onChange={setDeckFilter}
              allowRootOption
              rootLabel="Semua Deck"
            />
            {deckLoadError && (
              <div className="mt-1 flex items-center gap-2 text-[11px] text-rose-700 dark:text-rose-300">
                <span>{deckLoadError}</span>
                <button
                  type="button"
                  onClick={() => void loadDecks()}
                  className="font-semibold underline underline-offset-2"
                >
                  Coba lagi
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100 dark:border-stone-800/80">
          {/* Status Filter & Modern Sorting */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-44">
              <ModernSelect
                compact
                hideEmptyOption
                icon={<SlidersHorizontal className="w-3.5 h-3.5 text-stone-400 shrink-0" />}
                options={[
                  {
                    value: "all",
                    label: "Semua Status",
                    icon: <Layers className="w-3.5 h-3.5 text-stone-400" />,
                  },
                  {
                    value: "due",
                    label: `Jatuh tempo (${browseCounts.dueC})`,
                    icon: <Clock className="w-3.5 h-3.5 text-rose-500" />,
                  },
                  {
                    value: "weak",
                    label: `Lemah (${browseCounts.weakC})`,
                    icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />,
                  },
                  {
                    value: "0",
                    label: "Baru",
                    icon: <Sparkles className="w-3.5 h-3.5 text-sky-500" />,
                  },
                  {
                    value: "1",
                    label: "Belajar",
                    icon: <RotateCcw className="w-3.5 h-3.5 text-rose-500" />,
                  },
                  {
                    value: "2",
                    label: "Review",
                    icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />,
                  },
                  {
                    value: "suspended",
                    label: "Ditangguhkan",
                    icon: <PauseCircle className="w-3.5 h-3.5 text-stone-400" />,
                  },
                ]}
                value={stateFilter}
                onChange={setStateFilter}
              />
            </div>

            <div className="w-48">
              <ModernSelect
                compact
                hideEmptyOption
                icon={<ArrowUpDown className="w-3.5 h-3.5 text-stone-400 shrink-0" />}
                options={TERM_SORT_OPTIONS.map((opt) => ({
                  ...opt,
                  icon:
                    opt.value === "due_asc" ? (
                      <Clock className="w-3.5 h-3.5 text-rose-500" />
                    ) : opt.value === "mastery_asc" ? (
                      <TrendingDown className="w-3.5 h-3.5 text-amber-500" />
                    ) : opt.value === "lapses_desc" ? (
                      <RotateCcw className="w-3.5 h-3.5 text-rose-500" />
                    ) : opt.value === "oldest" ? (
                      <History className="w-3.5 h-3.5 text-stone-400" />
                    ) : opt.value === "alpha_asc" ? (
                      <ArrowDownAZ className="w-3.5 h-3.5 text-indigo-500" />
                    ) : (
                      <Clock className="w-3.5 h-3.5 text-stone-400" />
                    ),
                }))}
                value={sortBy}
                onChange={(v) => handleSortChange(v as TermSortKey)}
              />
            </div>
          </div>

          {/* JLPT Filter */}
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[11px] text-stone-400 mr-1">JLPT:</span>
            {["all", "N5", "N4", "N3", "N2", "N1"].map((lvl) => (
              <button
                key={lvl}
                type="button"
                aria-pressed={jlptFilter === lvl}
                onClick={() => setJlptFilter(lvl)}
                className={`px-2 py-1 rounded-full text-[11px] font-medium transition-colors ${
                  jlptFilter === lvl
                    ? "bg-rose-600 text-white font-semibold"
                    : "bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700"
                }`}
              >
                {lvl === "all" ? "Semua" : lvl}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Full-Width Search & Collection List */}
      <div className="space-y-3 pb-8">
          {/* Search & Selection Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Cari istilah di koleksi"
                placeholder="Cari kata, pola bunpou, arti, contoh, atau tag..."
                className="w-full pl-9 pr-4 py-2 rounded-full bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            {filteredNotes.length > 0 && (
              <div className="flex items-center gap-1.5">
                {selectionMode ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const allIds = filteredNotes.map((n) => n.id);
                        const allSel = allIds.every((id) =>
                          selectedIds.includes(id)
                        );
                        setSelectedIds(allSel ? [] : allIds);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] text-xs font-medium"
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)]" />
                      {filteredNotes.every((n) => selectedIds.includes(n.id))
                        ? "Batal Semua"
                        : `Pilih Halaman (${filteredNotes.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectionMode(false);
                        setSelectedIds([]);
                      }}
                      className="px-3 py-2 rounded-full bg-stone-900 text-white dark:bg-white dark:text-stone-950 text-xs font-semibold"
                    >
                      Selesai
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSelectionMode(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] text-xs font-medium hover:bg-stone-100 dark:hover:bg-stone-800"
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    Pilih
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Notes List */}
          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse"
                />
              ))}
            </div>
          ) : loadError ? (
            <div
              role="alert"
              className="flex flex-col items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"
            >
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void loadCollection()}
                className="inline-flex items-center gap-1.5 font-semibold underline underline-offset-2"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Coba lagi
              </button>
            </div>
          ) : filteredNotes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-300 dark:border-stone-800 p-10 text-center text-sm text-stone-500">
              Tidak ada kartu yang cocok dengan filter.
            </div>
          ) : (
            <div className="space-y-2.5">
              {pagedNotes.map((note, idx) => {
                const fields = parseFieldsJson(note.fieldsJson);
                const defs = parseFieldDefsJson(note.noteType.fieldsJson);
                const front = fields[note.noteType.frontField] ?? "";
                const back = fields[note.noteType.backField] ?? "";
                const card = note.cards[0];
                const badge = STATE_BADGE[card?.state ?? 0] ?? STATE_BADGE[0];
                const isEditing = editingNoteId === note.id;
                const isSelected = selectedIds.includes(note.id);
                const isBunpou = note.noteType.kind === "bunpou";

                return (
                  <div
                    key={note.id}
                    className={`rounded-2xl bg-white dark:bg-[#18181B] border p-4 space-y-3 shadow-xs transition-colors ${
                      isSelected
                        ? "border-[var(--accent)] ring-1 ring-[var(--accent)]/40"
                        : "border-stone-200/90 dark:border-stone-800"
                    }`}
                  >
                    {/* Card Top Meta */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        {selectionMode && (
                          <button
                            type="button"
                            onClick={() => toggleSelect(note.id)}
                            className="text-stone-400 hover:text-[var(--accent)]"
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        )}
                        <span className="w-6 h-6 rounded-full bg-stone-100 dark:bg-stone-800 text-[11px] font-semibold text-stone-500 flex items-center justify-center tabular-nums">
                          {idx + 1}
                        </span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            isBunpou
                              ? "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                              : "bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
                          }`}
                        >
                          {isBunpou ? "Bunpou" : note.noteType.name}
                        </span>
                        <Link
                          href={`/decks/${note.deck.id}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-[11px] font-medium text-stone-600 dark:text-stone-300"
                        >
                          <Layers className="w-3 h-3 text-stone-400" />
                          {note.deck.name}
                        </Link>
                        {fields.partOfSpeech && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                            {formatPartOfSpeech(fields.partOfSpeech)}
                          </span>
                        )}
                        {fields.jlptLevel && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                            {fields.jlptLevel}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => speakJapanese(front)}
                          className={`w-7 h-7 rounded-full border flex items-center justify-center transition-colors ${
                            isSpeakingText(front)
                              ? "border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-500"
                              : "border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-500"
                          }`}
                          title={
                            isSpeakingText(front)
                              ? "Hentikan suara"
                              : "Dengarkan pelafalan (JP)"
                          }
                        >
                          {isSpeakingText(front) ? (
                            <Square className="w-3 h-3 fill-current" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setEditingNoteId(null) : startEdit(note)
                          }
                          className="w-7 h-7 rounded-full border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 flex items-center justify-center text-stone-500"
                          title="Edit"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(note.id)}
                          className="w-7 h-7 rounded-full border border-stone-200 dark:border-stone-700 hover:border-rose-300 dark:hover:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center text-stone-400 hover:text-rose-600 dark:hover:text-rose-400"
                          title="Hapus"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        {(() => {
                          const dueInfo = formatDueStatus(card);
                          const pillStyle = card?.suspended
                            ? "bg-stone-200 dark:bg-stone-800 text-stone-500"
                            : dueInfo.isDueNow
                              ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                              : badge.style;
                          return (
                            <span
                              title={dueInfo.label}
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${pillStyle}`}
                            >
                              {card?.suspended
                                ? "Ditangguhkan"
                                : dueInfo.shortLabel
                                  ? `${badge.label} · ${dueInfo.shortLabel}`
                                  : badge.label}
                            </span>
                          );
                        })()}
                        {(card?.masteryScore ?? 0) > 0 && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                              (card?.masteryStage ?? 0) === 3 &&
                              (card?.masteryScore ?? 0) >= 85 &&
                              (card?.scheduledDays ?? 0) >= 7
                                ? "bg-amber-400/20 text-amber-700 dark:text-amber-300"
                                : "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                            }`}
                          >
                            {(card?.masteryStage ?? 0) === 3 &&
                            (card?.masteryScore ?? 0) >= 85 &&
                            (card?.scheduledDays ?? 0) >= 7
                              ? "Lulus"
                              : `${card?.masteryScore}%`}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Body */}
                    {isEditing ? (
                      <form
                        onSubmit={(e) => handleSaveEdit(e, note.id)}
                        className="space-y-3.5 pt-3 border-t border-[var(--border)]"
                      >
                        <div className="grid sm:grid-cols-2 gap-3">
                          {defs.map((d) => (
                            <div
                              key={d.key}
                              className={
                                d.type === "textarea" ? "sm:col-span-2" : ""
                              }
                            >
                              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1.5">
                                {d.label}
                              </label>
                              {d.type === "textarea" ? (
                                <textarea
                                  rows={2}
                                  value={editFields[d.key] ?? ""}
                                  onChange={(e) =>
                                    setEditFields((p) => ({
                                      ...p,
                                      [d.key]: e.target.value,
                                    }))
                                  }
                                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/55 px-3.5 py-2 text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-colors"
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
                                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/55 px-3.5 py-2 text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-colors"
                                />
                              )}
                            </div>
                          ))}
                        </div>
                        <div className="grid sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1.5">
                              Tag
                            </label>
                            <input
                              type="text"
                              value={editTags}
                              onChange={(e) => setEditTags(e.target.value)}
                              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/55 px-3.5 py-2 text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-colors"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1.5">
                              Deck / Subdeck
                            </label>
                            <DeckSelect
                              decks={decks}
                              value={editDeckId}
                              onChange={setEditDeckId}
                            />
                          </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="px-3.5 py-2 rounded-xl border border-[var(--border)] text-xs font-medium text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)] transition-colors"
                          >
                            Batal
                          </button>
                          <button
                            type="submit"
                            disabled={savingEdit}
                            className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50 transition-colors shadow-xs"
                          >
                            {savingEdit ? "Menyimpan..." : "Simpan"}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="grid sm:grid-cols-12 gap-3 items-start pt-1">
                        <div className="sm:col-span-4 sm:border-r sm:border-stone-200/80 sm:dark:border-stone-800 sm:pr-3">
                          <div className="text-base font-bold">
                            <FuriganaText text={front} />
                          </div>
                          {fields.reading && (
                            <div className="text-xs text-[var(--accent)] font-medium mt-0.5">
                              {fields.reading}
                            </div>
                          )}
                        </div>
                        <div className="sm:col-span-8 space-y-1.5">
                          <MeaningText text={back} compact />
                          {fields.setsuzoku && (
                            <div className="text-xs text-rose-600 dark:text-rose-400">
                              <span className="font-semibold">Setsuzoku: </span>
                              {fields.setsuzoku}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination stays in document flow so it never covers results. */}
          {filteredNotes.length > 0 && selectedIds.length === 0 && (
            <div className="mx-auto mt-4 mb-6 flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-xs tabular-nums shadow-xs">
              <div className="flex items-center gap-2">
                {totalBrowsePages > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={safeBrowsePage === 0}
                      onClick={() => {
                        setBrowsePage((p) => Math.max(0, p - 1));
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      title="Halaman sebelumnya"
                      aria-label="Halaman sebelumnya"
                      className="w-8 h-8 inline-flex items-center justify-center rounded-xl border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const parsed = parseInt(pageInput.trim(), 10);
                        if (Number.isNaN(parsed)) {
                          setPageInput(String(safeBrowsePage + 1));
                          return;
                        }
                        const nextIdx =
                          Math.max(1, Math.min(totalBrowsePages, parsed)) - 1;
                        setPageInput(String(nextIdx + 1));
                        if (nextIdx !== safeBrowsePage) {
                          setBrowsePage(nextIdx);
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-1"
                    >
                      <span className="hidden sm:inline text-stone-500 dark:text-stone-400">
                        Hal
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="Halaman saat ini"
                        value={pageInput}
                        onChange={(e) =>
                          setPageInput(e.target.value.replace(/[^\d]/g, ""))
                        }
                        onBlur={() => {
                          const parsed = parseInt(pageInput.trim(), 10);
                          if (Number.isNaN(parsed)) {
                            setPageInput(String(safeBrowsePage + 1));
                            return;
                          }
                          const nextIdx =
                            Math.max(1, Math.min(totalBrowsePages, parsed)) - 1;
                          setPageInput(String(nextIdx + 1));
                          if (nextIdx !== safeBrowsePage) {
                            setBrowsePage(nextIdx);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }
                        }}
                        className="w-12 px-2 py-1 rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-stone-700 text-center font-semibold text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                      />
                      <span className="font-semibold text-stone-600 dark:text-stone-300">
                        / {totalBrowsePages}
                      </span>
                    </form>

                    <button
                      type="button"
                      disabled={safeBrowsePage >= totalBrowsePages - 1}
                      onClick={() => {
                        setBrowsePage((p) =>
                          Math.min(totalBrowsePages - 1, p + 1)
                        );
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      title="Halaman berikutnya"
                      aria-label="Halaman berikutnya"
                      className="w-8 h-8 inline-flex items-center justify-center rounded-xl border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}

                <span className="hidden md:inline text-stone-400 pl-1">
                  {(browsePageStart + 1).toLocaleString("id-ID")}–
                  {Math.min(
                    browsePageStart + browsePerPage,
                    totalNotes
                  ).toLocaleString("id-ID")}
                  {" / "}
                  {totalNotes.toLocaleString("id-ID")}
                </span>
              </div>

              <div
                className="inline-flex items-center rounded-xl bg-stone-100 dark:bg-zinc-800 p-0.5 ml-auto"
                title="Jumlah kartu per halaman"
              >
                {([25, 50, 100] as const).map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => handlePageSizeChange(size)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                      browsePerPage === size
                        ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-2xs"
                        : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
                    }`}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>
          )}
      </div>

      {/* Floating Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-700 shadow-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">
              {selectedIds.length} kartu dipilih
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedIds([]);
                setSelectionMode(false);
              }}
              className="p-1 rounded-lg text-stone-400 hover:text-stone-600 dark:hover:text-stone-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="flex-1 min-w-0">
              <DeckSelect
                decks={decks}
                value={bulkTargetDeckId}
                onChange={setBulkTargetDeckId}
                direction="up"
              />
            </div>
            <button
              type="button"
              disabled={bulkBusy || !bulkTargetDeckId}
              onClick={() => runBulkAction("move")}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50 transition-colors shrink-0"
            >
              <FolderInput className="w-3.5 h-3.5" />
              Pindahkan
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulkAction("reset")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-xs font-medium"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset FSRS
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulkAction("suspend")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-xs font-medium"
            >
              <PauseCircle className="w-3.5 h-3.5" />
              Suspend
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulkAction("unsuspend")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-xs font-medium"
            >
              Aktifkan
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulkAction("delete")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-300 text-xs font-medium ml-auto"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function BrowsePage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-stone-500">Memuat koleksi...</div>
      }
    >
      <BrowsePageInner />
    </Suspense>
  );
}
