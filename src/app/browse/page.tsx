"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownAZ,
  ArrowUpDown,
  BarChart3,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Database,
  FolderInput,
  History,
  Layers,
  MoreHorizontal,
  PauseCircle,
  Pencil,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Trash2,
  TrendingDown,
  Volume2,
  X,
} from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { NoteFieldEditor } from "@/components/NoteFieldEditor";
import { NoteConversionDialog } from "@/components/NoteConversionDialog";
import { CardProgressModal } from "@/components/CardProgressModal";
import { stripFurigana } from "@/lib/furigana";
import styles from "./BrowseWorkbench.module.css";
import { ModernSelect } from "@/components/ModernSelect";
import { useTts } from "@/components/TtsProvider";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  formatDueStatus,
  TERM_SORT_OPTIONS,
  type TermSortKey,
} from "@/lib/card-sort";
import { parseFieldsJson } from "@/lib/types";

interface BrowseNote {
  id: string;
  fieldsJson: string;
  tags: string;
  starred?: boolean;
  createdAt?: string;
  updatedAt?: string;
  cardConfigJson?: string | null;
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
  const debouncedQuery = useDebouncedValue(query.trim());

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
  const [activeNote, setActiveNote] = useState<BrowseNote | null>(null);
  const [editorStatus, setEditorStatus] = useState({ dirty: false, busy: false });
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [conversionNote, setConversionNote] = useState<BrowseNote | null>(null);
  const [progressNoteId, setProgressNoteId] = useState<string | null>(null);
  const [openActionsId, setOpenActionsId] = useState<string | null>(null);
  const [actionsPlacement, setActionsPlacement] = useState({ above: false, maxHeight: 320 });
  const actionsRef = useRef<HTMLDivElement>(null);
  const [refreshingEditor, setRefreshingEditor] = useState(false);
  const requestId = useRef(0);
  const editorRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!editorStatus.dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [editorStatus.dirty]);

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkTargetDeckId, setBulkTargetDeckId] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => {
    if (!openActionsId) return;
    function dismiss(event: PointerEvent) {
      if (!actionsRef.current?.contains(event.target as Node)) setOpenActionsId(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        actionsRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
        setOpenActionsId(null);
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [openActionsId]);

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
      if (deckList[0]) setBulkTargetDeckId((prev) => prev || deckList[0].id);
    } catch (error) {
      setDeckLoadError(
        error instanceof Error ? error.message : "Gagal memuat daftar deck."
      );
    }
  }, [setBulkTargetDeckId]);

  useEffect(() => {
    loadDecks();
  }, [loadDecks]);

  const loadCollection = useCallback(async () => {
    const currentRequest = ++requestId.current;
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
      if (currentRequest !== requestId.current) return;
      setNotes(notesData.notes ?? []);
      const nextTotal = typeof notesData.total === "number"
        ? notesData.total : (notesData.notes?.length ?? 0);
      setTotalNotes(nextTotal);
      const lastPage = Math.max(0, Math.ceil(nextTotal / browsePerPage) - 1);
      if (browsePage > lastPage) setBrowsePage(lastPage);
      if (notesData.counts) {
        setBrowseCounts({
          dueC: notesData.counts.due ?? 0,
          weakC: notesData.counts.weak ?? 0,
        });
      }
    } catch (error) {
      if (currentRequest !== requestId.current) return;
      setNotes([]);
      setTotalNotes(0);
      setBrowseCounts({ dueC: 0, weakC: 0 });
      setLoadError(
        error instanceof Error ? error.message : "Gagal memuat koleksi."
      );
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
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
    setBrowsePage,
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
  const pagedNotes = activeNote
    ? notes.some((note) => note.id === activeNote.id)
      ? notes.map((note) => note.id === activeNote.id ? activeNote : note)
      : [activeNote, ...notes]
    : notes;

  useEffect(() => {
    setPageInput(String(safeBrowsePage + 1));
  }, [safeBrowsePage]);

  const { toggleSpeak, isSpeakingText } = useTts();

  function speakJapanese(text: string) {
    toggleSpeak(text);
  }

  async function canLeaveEditor() {
    if (editorStatus.busy || refreshingEditor) return false;
    if (!editorStatus.dirty) return true;
    return confirmDialog({
      title: "Perubahan belum disimpan",
      message: "Buang perubahan pada kartu yang sedang diedit?",
      confirmLabel: "Buang perubahan",
      variant: "warning",
    });
  }

  async function openNote(note: BrowseNote) {
    if (activeNote?.id === note.id || !(await canLeaveEditor())) return;
    setEditorStatus({ dirty: false, busy: false });
    setActionError("");
    setNotice("");
    setActiveNote(note);
    requestAnimationFrame(() => {
      if (window.matchMedia("(max-width: 639px)").matches) {
        editorRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
      }
    });
  }

  async function closeEditor() {
    if (!(await canLeaveEditor())) return;
    setActiveNote(null);
    setEditorStatus({ dirty: false, busy: false });
  }

  async function handleEditorSaved() {
    if (!activeNote) return;
    setRefreshingEditor(true);
    setEditorStatus({ dirty: false, busy: false });
    setNotice("Perubahan kartu tersimpan.");
    try {
      const res = await fetch(`/api/notes/${activeNote.id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memuat ulang kartu.");
      setActiveNote(data.note);
    } catch (error) {
      setActiveNote(null);
      setActionError(error instanceof Error ? error.message : "Gagal memuat ulang kartu.");
    } finally {
      setRefreshingEditor(false);
      void loadCollection();
    }
  }

  function toggleSelect(noteId: string) {
    setSelectedIds((prev) =>
      prev.includes(noteId)
        ? prev.filter((id) => id !== noteId)
        : [...prev, noteId]
    );
  }

  async function runBulkAction(
    action: "move" | "suspend" | "unsuspend" | "reset" | "delete" | "star" | "unstar",
    noteIds = selectedIds,
  ) {
    if (noteIds.length === 0 || bulkBusy) return;
    if (activeNote && noteIds.includes(activeNote.id) && !(await canLeaveEditor())) return;
    if (
      action === "delete" &&
      !(await confirmDialog({
        title: "Hapus Kartu Terpilih",
        message: `Hapus ${noteIds.length} kartu terpilih?`,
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
        message: `Reset progres FSRS untuk ${noteIds.length} kartu terpilih?`,
        confirmLabel: "Reset",
        variant: "warning",
      }))
    ) {
      return;
    }
    setBulkBusy(true);
    setActionError("");
    setNotice("");
    try {
      const res = await fetch("/api/notes/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteIds,
          action,
          targetDeckId: action === "move" ? bulkTargetDeckId : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memproses kartu terpilih.");
      if (activeNote && noteIds.includes(activeNote.id)) {
        setActiveNote(null);
        setEditorStatus({ dirty: false, busy: false });
      }
      setNotice(`${noteIds.length} kartu berhasil diproses.`);
      setSelectedIds((prev) => prev.filter((id) => !noteIds.includes(id)));
      if (noteIds === selectedIds) setSelectionMode(false);
      await loadCollection();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Gagal memproses kartu terpilih.");
    } finally {
      setBulkBusy(false);
    }
  }

  async function copyTerm(front: string) {
    setActionError("");
    try {
      await navigator.clipboard.writeText(stripFurigana(front));
      setNotice("Kata / pola disalin.");
    } catch {
      setActionError("Gagal menyalin. Coba lagi atau salin istilah secara manual.");
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Database className="w-5 h-5 text-[var(--accent)]" />
          <h1 className="text-xl sm:text-2xl font-bold font-editorial tracking-tight text-[var(--foreground)]">
            Cari & Kelola
          </h1>
        </div>
        <span className="text-xs font-semibold px-3 py-1 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--muted)] self-start sm:self-auto tabular-nums">
          {totalNotes.toLocaleString("id-ID")} kartu
        </span>
      </div>

      <p className="text-sm text-[var(--muted)]">Cari di seluruh koleksi. Pantau progres, edit isi, dan kelola kartu langsung dari hasil pencarian.</p>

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
      <div className={"space-y-3 " + (selectedIds.length ? "pb-[28rem] sm:pb-80" : "pb-36")}>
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
                      disabled={bulkBusy}
                      onClick={() => {
                        const allIds = filteredNotes.map((n) => n.id);
                        const allSel = allIds.every((id) =>
                          selectedIds.includes(id)
                        );
                        setSelectedIds((prev) => allSel ? prev.filter((id) => !allIds.includes(id)) : [...new Set([...prev, ...allIds])]);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] text-xs font-medium"
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)]" />
                      {filteredNotes.every((n) => selectedIds.includes(n.id))
                        ? "Batal Pilih Halaman"
                        : `Pilih Halaman (${filteredNotes.length})`}
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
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
          {loading && !activeNote ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse"
                />
              ))}
            </div>
          ) : loadError && !activeNote ? (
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
          ) : filteredNotes.length === 0 && !activeNote ? (
            <div className="rounded-2xl border border-dashed border-stone-300 dark:border-stone-800 p-10 text-center text-sm text-stone-500">
              Tidak ada kartu yang cocok dengan filter.
            </div>
          ) : (
            <div className={styles.results} role="region" aria-label="Hasil pencarian" aria-busy={loading}>
              {loading && <p role="status" className={styles.meta}>Memuat hasil pencarian…</p>}
              {loadError && <p role="alert" className={styles.error}>{loadError} <button type="button" className="underline" onClick={() => void loadCollection()}>Coba lagi</button></p>}
              {pagedNotes.map((note) => {
                const fields = parseFieldsJson(note.fieldsJson);
                const front = fields[note.noteType.frontField] || "Tanpa istilah";
                const back = fields[note.noteType.backField] || "—";
                const card = note.cards[0];
                const badge = STATE_BADGE[card?.state ?? 0] ?? STATE_BADGE[0];
                const due = formatDueStatus(card);
                const isActive = activeNote?.id === note.id;
                return (
                  <article key={note.id} ref={isActive ? editorRef : undefined}
                    className={styles.card + (isActive ? " " + styles.activeCard : selectedIds.includes(note.id) ? " " + styles.selectedCard : "")}
                    aria-label={"Kartu " + front}>
                    <div className={styles.cardHeader}>
                      <div className={styles.cardIdentity}>
                        {selectionMode && <input type="checkbox" className={styles.checkbox} aria-label={"Pilih " + front}
                          checked={selectedIds.includes(note.id)} disabled={bulkBusy} onChange={() => toggleSelect(note.id)} />}
                        <div className={styles.metadata}>
                          <span className={styles.typeLabel}>{note.noteType.name}</span>
                          {fields.jlptLevel && <span className={styles.levelLabel}>{fields.jlptLevel}</span>}
                          <Link className={styles.deckLink} title={note.deck.name} href={"/decks/" + note.deck.id}>
                            <Layers size={12} aria-hidden="true" /><span>{note.deck.name}</span>
                          </Link>
                        </div>
                      </div>
                      <div className={styles.status}>
                        <span className={styles.badge + " " + (card?.suspended ? "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300" : badge.style)}>
                          {card?.suspended ? "Ditangguhkan" : badge.label}
                        </span>
                        {due.shortLabel && <span>{due.shortLabel}</span>}
                      </div>
                    </div>
                    <div className={styles.cardContent}>
                      <div className={styles.word}>
                        <h2 className={styles.term}><FuriganaText text={front} /></h2>
                        {fields.reading && <p className={styles.reading}>{fields.reading}</p>}
                      </div>
                      <div className={styles.cardBody}>
                        <MeaningText text={back} compact />
                        {fields.setsuzoku && <p className={styles.connection}><span className="font-semibold">Setsuzoku: </span>{fields.setsuzoku}</p>}
                      </div>
                    </div>
                    <div className={styles.cardFooter}>
                      <div className={styles.actions}>
                        <button type="button" className={styles.toolButton} aria-label={"Lihat kemajuan progres " + front}
                          onClick={() => setProgressNoteId(note.id)}>
                          <BarChart3 size={15} /> <span>Progres</span>
                        </button>
                        <button type="button" className={styles.toolButton} aria-pressed={Boolean(note.starred)}
                          title={note.starred ? "Hapus Bintang" : "Bintangi Kartu"}
                          aria-label={(note.starred ? "Hapus bintang " : "Bintangi ") + front}
                          disabled={editorStatus.busy || bulkBusy || refreshingEditor}
                          onClick={() => void runBulkAction(note.starred ? "unstar" : "star", [note.id])}>
                          <Star size={15} className={note.starred ? "text-amber-500 fill-amber-400" : ""} />
                        </button>
                        <button type="button" className={styles.toolButton} aria-label={"Dengarkan " + front} onClick={() => speakJapanese(front)}>
                          {isSpeakingText(front) ? <Square size={15} /> : <Volume2 size={15} />}
                        </button>
                        <div className={styles.actionAnchor} ref={openActionsId === note.id ? actionsRef : undefined}>
                          <button type="button" className={styles.toolButton} disabled={editorStatus.busy || bulkBusy || refreshingEditor}
                            aria-label={"Kelola " + front} aria-expanded={openActionsId === note.id} aria-controls={"actions-" + note.id}
                            onClick={(event) => {
                              const rect = event.currentTarget.getBoundingClientRect();
                              const bottomSpace = window.innerHeight - rect.bottom - (window.innerWidth < 768 ? 230 : 110);
                              const above = bottomSpace < 280 && rect.top > bottomSpace;
                              setActionsPlacement({ above, maxHeight: Math.max(100, (above ? rect.top : bottomSpace) - 16) });
                              setOpenActionsId((prev) => prev === note.id ? null : note.id);
                            }}>
                            <MoreHorizontal size={15} /> <span>Kelola</span>
                          </button>
                          {openActionsId === note.id && <div id={"actions-" + note.id} className={styles.actionPanel}
                            style={{ top: actionsPlacement.above ? "auto" : undefined, bottom: actionsPlacement.above ? "calc(100% + 6px)" : undefined, maxHeight: actionsPlacement.maxHeight }}
                            onClick={() => { actionsRef.current?.querySelector<HTMLButtonElement>("button")?.focus(); setOpenActionsId(null); }}>
                            <button type="button" onClick={() => void copyTerm(front)}><Copy size={15} />Salin Kata / Pola</button>
                            <button type="button" onClick={() => { setSelectionMode(true); setSelectedIds([note.id]); setBulkTargetDeckId(""); }}><FolderInput size={15} />Pindah ke Deck</button>
                            <button type="button" onClick={() => void runBulkAction(note.cards.every((c) => c.suspended) ? "unsuspend" : "suspend", [note.id])}>
                              <PauseCircle size={15} />{note.cards.length > 0 && note.cards.every((c) => c.suspended) ? "Aktifkan Kembali" : "Jeda (Suspend)"}
                            </button>
                            <button type="button" onClick={() => void runBulkAction("reset", [note.id])}><RotateCcw size={15} />Reset Progres FSRS</button>
                            <button type="button" onClick={() => { setSelectionMode(true); setSelectedIds((prev) => [...new Set([...prev, note.id])]); }}><CheckSquare size={15} />Pilih untuk Aksi Massal</button>
                            <button type="button" className={styles.dangerAction} onClick={() => void runBulkAction("delete", [note.id])}><Trash2 size={15} />Hapus Kartu</button>
                          </div>}
                        </div>
                        <button type="button" className={styles.toolButton} aria-expanded={isActive}
                          aria-controls={"editor-" + note.id} aria-label={(isActive ? "Tutup editor " : "Edit ") + front}
                          disabled={editorStatus.busy || bulkBusy || refreshingEditor}
                          onClick={() => isActive ? void closeEditor() : void openNote(note)}>
                          {isActive ? <X size={16} /> : <Pencil size={15} />}
                          <span>{isActive ? "Tutup" : "Edit"}</span>
                        </button>
                      </div>
                    </div>
                    {isActive ? (
                      <div id={"editor-" + note.id} className={styles.inlineEditor} role="region" aria-label={"Editor " + front} aria-busy={refreshingEditor}>
                        {!notes.some((item) => item.id === note.id) && !loading && <p className={styles.meta}>Kartu yang sedang diedit tetap ditampilkan meskipun berada di luar hasil halaman ini.</p>}
                        <fieldset disabled={bulkBusy || refreshingEditor || editorStatus.busy} className="min-w-0">
                          <NoteFieldEditor key={note.id + ":" + note.updatedAt} note={note}
                            onStatusChange={setEditorStatus} onCancel={() => void closeEditor()}
                            onSaved={() => void handleEditorSaved()} onConvert={() => setConversionNote(note)} />
                        </fieldset>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}

          {actionError && <p role="alert" className={styles.error}>{actionError}</p>}
          {notice && <p role="status" className={styles.notice}>{notice}</p>}

      </div>

      {conversionNote && <NoteConversionDialog noteIds={[conversionNote.id]} deckId={conversionNote.deck.id}
        onClose={() => setConversionNote(null)}
        onSaved={() => { setConversionNote(null); void handleEditorSaved(); }} />}

      <CardProgressModal noteId={progressNoteId} onClose={() => setProgressNoteId(null)} />

      <div className={styles.pageDock}>
      {/* Floating Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="w-full rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-700 shadow-lg p-3.5 space-y-3">
          {actionError && <p role="alert" className={styles.error}>{actionError}</p>}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">
              {bulkBusy ? "Memproses…" : selectedIds.length + " kartu dipilih (termasuk halaman lain)"}
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedIds([]);
                setSelectionMode(false);
              }}
              aria-label="Batal pilih kartu"
              disabled={bulkBusy}
              className="p-1 rounded-lg text-stone-400 hover:text-stone-600 dark:hover:text-stone-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <fieldset disabled={bulkBusy} className="flex-1 min-w-0">
              <DeckSelect
                decks={decks}
                value={bulkTargetDeckId}
                onChange={setBulkTargetDeckId}
                direction="up"
              />
            </fieldset>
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
          {/* Fixed pagination remains available while scrolling. */}
          {filteredNotes.length > 0 && (
            <div className={styles.pagination} role="navigation" aria-label="Navigasi halaman koleksi">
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
