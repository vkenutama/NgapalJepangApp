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
  Clock,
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
  isCardDueNow,
  isCardWeak,
  sortNoteItems,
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
    label: "New",
    style:
      "bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300",
  },
  1: {
    label: "Learning",
    style:
      "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
  },
  2: {
    label: "Review",
    style:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  },
  3: {
    label: "Relearning",
    style:
      "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
  },
};

function BrowsePageInner() {
  const confirmDialog = useConfirm();
  const searchParams = useSearchParams();
  const initialKind = searchParams.get("kind") || "all";

  const [notes, setNotes] = useState<BrowseNote[]>([]);
  const [decks, setDecks] = useState<DeckTreeItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [kindFilter, setKindFilter] = useState<string>(initialKind);
  const [deckFilter, setDeckFilter] = useState<string>("");
  const [stateFilter, setStateFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<TermSortKey>("newest");
  const [jlptFilter, setJlptFilter] = useState<string>("all");
  const [query, setQuery] = useState("");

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

  const loadCollection = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (deckFilter && deckFilter !== "all") qs.set("deckId", deckFilter);
      if (kindFilter !== "all") qs.set("kind", kindFilter);
      if (query.trim()) qs.set("q", query.trim());

      const [notesRes, decksRes] = await Promise.all([
        fetch(`/api/notes?${qs.toString()}`),
        fetch("/api/decks"),
      ]);
      const notesData = await notesRes.json();
      const decksData = await decksRes.json();
      setNotes(notesData.notes ?? []);
      const deckList: DeckTreeItem[] = decksData.decks ?? [];
      setDecks(deckList);
      if (!bulkTargetDeckId && deckList[0]) {
        setBulkTargetDeckId(deckList[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [bulkTargetDeckId, deckFilter, kindFilter, query]);

  useEffect(() => {
    const t = setTimeout(loadCollection, 160);
    return () => clearTimeout(t);
  }, [loadCollection]);

  useEffect(() => {
    const onAdded = () => loadCollection();
    window.addEventListener("ngapal:note-added", onAdded);
    return () => window.removeEventListener("ngapal:note-added", onAdded);
  }, [loadCollection]);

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

  const browseCounts = useMemo(() => {
    const now = new Date();
    let dueC = 0;
    let weakC = 0;
    for (const n of notes) {
      const card = n.cards[0];
      if (isCardDueNow(card, now)) dueC++;
      if (isCardWeak(card)) weakC++;
    }
    return { dueC, weakC };
  }, [notes]);

  const filteredNotes = useMemo(() => {
    const now = new Date();
    const filtered = notes.filter((n) => {
      const card = n.cards[0];
      const st = card?.state ?? 0;
      const suspended = Boolean(card?.suspended);

      if (stateFilter === "due" && !isCardDueNow(card, now)) return false;
      if (stateFilter === "weak" && !isCardWeak(card)) return false;
      if (stateFilter === "suspended" && !suspended) return false;
      if (stateFilter === "0" && (st !== 0 || suspended)) return false;
      if (stateFilter === "1" && ((st !== 1 && st !== 3) || suspended))
        return false;
      if (stateFilter === "2" && (st !== 2 || suspended)) return false;

      if (jlptFilter !== "all") {
        const fields = parseFieldsJson(n.fieldsJson);
        if (fields.jlptLevel !== jlptFilter) return false;
      }
      return true;
    });

    return sortNoteItems(
      filtered,
      sortBy,
      (n) => parseFieldsJson(n.fieldsJson)[n.noteType.frontField] ?? ""
    );
  }, [jlptFilter, notes, sortBy, stateFilter]);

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
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
            Browse Collection
          </h1>
          <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
            Jelajahi seluruh kartu & deck, kelompokkan Vocab (Kotoba) atau Bunpou seperti Anki Browse.
          </p>
        </div>
        <span className="text-xs font-semibold px-3 py-1 rounded-full bg-stone-200/80 dark:bg-stone-800 text-stone-600 dark:text-stone-300 self-start sm:self-auto tabular-nums">
          {filteredNotes.length} kartu
        </span>
      </div>

      {/* Compact Horizontal Filter Panel (Above Search) */}
      <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-3.5 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Type Grouping */}
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-100 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800">
            {[
              { id: "all", label: "Semua" },
              { id: "kotoba", label: "Vocab" },
              { id: "bunpou", label: "Bunpou" },
              { id: "custom", label: "Custom" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setKindFilter(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  kindFilter === t.id
                    ? "bg-amber-400 text-stone-950 shadow-xs"
                    : "text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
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
                    label: `Due (${browseCounts.dueC})`,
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
                    label: "Suspended",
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
      <div className="space-y-3">
          {/* Search & Selection Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari kata, pola bunpou, arti, contoh, atau tag..."
                className="w-full pl-9 pr-4 py-2 rounded-full bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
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
                      <CheckSquare className="w-3.5 h-3.5 text-amber-500" />
                      {filteredNotes.every((n) => selectedIds.includes(n.id))
                        ? "Batal Semua"
                        : `Pilih Semua (${filteredNotes.length})`}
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
          ) : filteredNotes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-300 dark:border-stone-800 p-10 text-center text-sm text-stone-500">
              Tidak ada kartu yang cocok dengan filter.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredNotes.map((note, idx) => {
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
                        ? "border-amber-400 ring-1 ring-amber-400/50"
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
                            className="text-stone-400 hover:text-amber-500"
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-amber-500" />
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
                          className="w-7 h-7 rounded-full border border-stone-200 dark:border-stone-700 hover:border-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center text-stone-400 hover:text-rose-600"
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
                                ? "Suspended"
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
                        className="space-y-3 pt-2 border-t border-stone-100 dark:border-stone-800"
                      >
                        <div className="grid sm:grid-cols-2 gap-3">
                          {defs.map((d) => (
                            <div
                              key={d.key}
                              className={
                                d.type === "textarea" ? "sm:col-span-2" : ""
                              }
                            >
                              <label className="block text-[11px] font-medium text-stone-500 mb-1">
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
                                  className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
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
                                  className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
                                />
                              )}
                            </div>
                          ))}
                        </div>
                        <div className="grid sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-stone-500 mb-1">
                              Tag
                            </label>
                            <input
                              type="text"
                              value={editTags}
                              onChange={(e) => setEditTags(e.target.value)}
                              className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-stone-500 mb-1">
                              Deck / Subdeck
                            </label>
                            <DeckSelect
                              decks={decks}
                              value={editDeckId}
                              onChange={setEditDeckId}
                            />
                          </div>
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="px-3 py-1.5 text-xs text-stone-500"
                          >
                            Batal
                          </button>
                          <button
                            type="submit"
                            disabled={savingEdit}
                            className="px-4 py-1.5 rounded-xl bg-amber-400 text-stone-950 text-xs font-semibold"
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
                            <div className="text-xs text-indigo-500 mt-0.5">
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
      </div>

      {/* Floating Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl rounded-2xl bg-white dark:bg-[#202026] border border-stone-200 dark:border-stone-700 shadow-2xl p-3.5 space-y-3">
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
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-semibold disabled:opacity-50 shrink-0"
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
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 text-xs font-medium ml-auto"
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
