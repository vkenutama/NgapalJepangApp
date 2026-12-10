"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownAZ,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  Copy,
  FileText,
  FilePlus2,
  FolderInput,
  FolderPlus,
  GraduationCap,
  Grid2x2,
  History,
  Layers,
  LayoutList,
  MoreHorizontal,
  MoreVertical,
  Package,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Trash2,
  TrendingDown,
  Upload,
  Volume2,
  X,
  Zap,
} from "lucide-react";
import { CardProgressModal } from "@/components/CardProgressModal";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import {
  DeckMoveModal,
  DeckRenameModal,
  NoteMoveModal,
  getClientDescendantIds,
} from "@/components/DeckActionModals";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { ModernSelect } from "@/components/ModernSelect";
import { StudyPickerModal } from "@/components/StudyPickerModal";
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
  getOptimalDefaultPlacement,
  mergeNoteFieldDefs,
  parseDeckCardTemplate,
  resolveCardFieldGroups,
  type DeckCardTemplate,
  type FieldLayoutMap,
  type FieldPlacement,
  type StudyFieldRoles,
} from "@/lib/deck-field-layout";
import { matchesSearchQuery } from "@/lib/search";
import { stripFurigana } from "@/lib/furigana";
import {
  formatPartOfSpeech,
  parseFieldDefsJson,
  parseFieldsJson,
  type FieldDef,
} from "@/lib/types";

interface NoteItem {
  id: string;
  fieldsJson: string;
  tags: string;
  starred?: boolean;
  createdAt?: string;
  deck: {
    id: string;
    name: string;
  };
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
    suspended?: boolean;
    masteryScore?: number;
    masteryStage?: number;
    scheduledDays?: number;
  }[];
}

interface SubdeckItem {
  id: string;
  name: string;
  category: string;
  cardCount: number;
  noteCount: number;
  subdeckCount: number;
  newCount: number;
  learningCount: number;
  reviewDueCount: number;
  dueCount: number;
}

interface DeckDetail {
  id: string;
  name: string;
  description: string | null;
  category: string;
  parentId?: string | null;
  dailyReviewLimit?: number | null;
  cardTemplateJson?: string | null;
  breadcrumbs?: { id: string; name: string }[];
  subdecks?: SubdeckItem[];
  stats?: {
    cardCount: number;
    newCount: number;
    learningCount: number;
    learningDueCount?: number;
    reviewDueCount: number;
    dueCount: number;
    studiedCount: number;
    masteredCount?: number;
    avgMastery?: number;
    dailyReviewLimit?: number | null;
    effectiveDailyReviewLimit?: number;
    reviewedTodayCount?: number;
  };
  notes: NoteItem[];
  totalFilteredNotes?: number;
  noteCounts?: {
    total: number;
    newC: number;
    learnC: number;
    revC: number;
    dueC: number;
    weakC: number;
    leechC: number;
    starredC: number;
  };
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

export default function DeckDetailPage() {
  const confirmDialog = useConfirm();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [deck, setDeck] = useState<DeckDetail | null>(null);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<
    "all" | "starred" | "due" | "weak" | "leech" | "0" | "1" | "2"
  >("all");
  const [sortBy, setSortBy] = useState<TermSortKey>("newest");
  const [termPage, setTermPage] = useState(0);
  const [pageInput, setPageInput] = useState("1");
  const [termsPerPage, setTermsPerPage] = useState<25 | 50 | 100>(50);
  const [compactView, setCompactView] = useState(false);
  const [loading, setLoading] = useState(true);
  const hasDeckRef = useRef(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 420);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    setTermPage(0);
  }, [debouncedQuery, stateFilter, sortBy, termsPerPage]);

  useEffect(() => {
    setPageInput(String(termPage + 1));
  }, [termPage]);

  useEffect(() => {
    try {
      const savedSize = Number(localStorage.getItem("ngapal:deck-page-size"));
      if (savedSize === 25 || savedSize === 50 || savedSize === 100) {
        setTermsPerPage(savedSize);
      }
      const savedCompact = localStorage.getItem("ngapal:deck-compact-view");
      if (savedCompact === "true") {
        setCompactView(true);
      }
    } catch {}
  }, []);

  function handlePageSizeChange(nextSize: 25 | 50 | 100) {
    setTermsPerPage(nextSize);
    try {
      localStorage.setItem("ngapal:deck-page-size", String(nextSize));
    } catch {}
  }

  function toggleCompactView() {
    setCompactView((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("ngapal:deck-compact-view", String(next));
      } catch {}
      return next;
    });
  }

  useEffect(() => {
    try {
      const saved = localStorage.getItem("ngapal:deck-sort");
      if (saved && TERM_SORT_OPTIONS.some((o) => o.value === saved)) {
        setSortBy(saved as TermSortKey);
      }
    } catch {}
  }, []);

  function handleSortChange(next: TermSortKey) {
    setSortBy(next);
    try {
      localStorage.setItem("ngapal:deck-sort", next);
    } catch {}
  }

  const [showSubCreate, setShowSubCreate] = useState(false);
  const [subName, setSubName] = useState("");
  const [subQuery, setSubQuery] = useState("");
  const [creatingSub, setCreatingSub] = useState(false);

  // Inline edit state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editFields, setEditFields] = useState<Record<string, string>>({});
  const [editTags, setEditTags] = useState("");
  const [moveNoteTarget, setMoveNoteTarget] = useState<{
    id: string;
    label: string;
    deckId: string;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [newEditFieldName, setNewEditFieldName] = useState("");

  // Customizable Front/Back Field Layout (Deck-level + Individual Card-level)
  const [deckFieldLayout, setDeckFieldLayout] = useState<FieldLayoutMap>({});
  const [deckStudyRoles, setDeckStudyRoles] = useState<
    Partial<StudyFieldRoles>
  >({});
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateSavedMsg, setTemplateSavedMsg] = useState<string | null>(null);
  const [templateErrorMsg, setTemplateErrorMsg] = useState<string | null>(null);
  const [cardFieldLayouts, setCardFieldLayouts] = useState<
    Record<string, FieldLayoutMap>
  >({});
  const [showFieldSettings, setShowFieldSettings] = useState(false);
  const [cardSettingsNoteId, setCardSettingsNoteId] = useState<string | null>(
    null
  );

  useEffect(() => {
    try {
      const savedDeck = localStorage.getItem(
        `ngapal:deck-field-layout:${params.id}`
      );
      if (savedDeck) setDeckFieldLayout(JSON.parse(savedDeck));
      const savedCards = localStorage.getItem(
        `ngapal:card-field-layouts:${params.id}`
      );
      setCardFieldLayouts(savedCards ? JSON.parse(savedCards) : {});
    } catch {
      setDeckFieldLayout({});
      setCardFieldLayouts({});
    }
  }, [params.id]);

  async function saveDeckTemplate(
    nextLayout: FieldLayoutMap,
    nextRoles: Partial<StudyFieldRoles>
  ) {
    if (
      nextRoles.frontField &&
      nextRoles.meaningField &&
      nextRoles.frontField === nextRoles.meaningField
    ) {
      setTemplateErrorMsg("Field prompt dan jawaban harus berbeda.");
      setTemplateSavedMsg(null);
      return;
    }
    setSavingTemplate(true);
    setTemplateSavedMsg(null);
    setTemplateErrorMsg(null);
    const payload: DeckCardTemplate = {
      ...(Object.keys(nextLayout).length > 0 ? { fieldLayout: nextLayout } : {}),
      ...(Object.keys(nextRoles).length > 0 ? { roles: nextRoles } : {}),
    };
    const serialized =
      Object.keys(payload).length > 0 ? JSON.stringify(payload) : null;
    try {
      const res = await fetch(`/api/decks/${params.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cardTemplateJson: serialized }),
      });
      if (res.ok) {
        setTemplateSavedMsg("Template deck tersimpan untuk tampilan & Smart Review.");
      } else {
        const data = await res.json().catch(() => ({}));
        setTemplateErrorMsg(data.error || "Template deck tidak valid.");
      }
    } catch {
      setTemplateErrorMsg("Gagal menyimpan template deck.");
    } finally {
      setSavingTemplate(false);
    }
  }

  function updateStudyRole(
    roleKey: keyof StudyFieldRoles,
    value: string | undefined
  ) {
    setTemplateSavedMsg(null);
    setTemplateErrorMsg(null);
    setDeckStudyRoles((prev) => {
      const next = { ...prev };
      if (value === undefined) {
        delete next[roleKey];
      } else {
        next[roleKey] = value;
      }
      return next;
    });
  }

  function updateDeckFieldPlacement(key: string, placement: FieldPlacement) {
    setDeckFieldLayout((prev) => {
      const next = { ...prev, [key]: placement };
      try {
        localStorage.setItem(
          `ngapal:deck-field-layout:${params.id}`,
          JSON.stringify(next)
        );
      } catch {}
      return next;
    });
  }

  function applyDeckFieldPreset(nextLayout: FieldLayoutMap) {
    setDeckFieldLayout(nextLayout);
    try {
      if (Object.keys(nextLayout).length === 0) {
        localStorage.removeItem(`ngapal:deck-field-layout:${params.id}`);
      } else {
        localStorage.setItem(
          `ngapal:deck-field-layout:${params.id}`,
          JSON.stringify(nextLayout)
        );
      }
    } catch {}
  }

  function updateCardFieldPlacement(
    noteId: string,
    key: string,
    placement: FieldPlacement
  ) {
    setCardFieldLayouts((prev) => {
      const next = {
        ...prev,
        [noteId]: { ...(prev[noteId] ?? {}), [key]: placement },
      };
      try {
        localStorage.setItem(
          `ngapal:card-field-layouts:${params.id}`,
          JSON.stringify(next)
        );
      } catch {}
      return next;
    });
  }

  function clearCardFieldLayout(noteId: string) {
    setCardFieldLayouts((prev) => {
      const next = { ...prev };
      delete next[noteId];
      try {
        localStorage.setItem(
          `ngapal:card-field-layouts:${params.id}`,
          JSON.stringify(next)
        );
      } catch {}
      return next;
    });
  }

  // Bulk management state
  const [allDecks, setAllDecks] = useState<DeckSelectItem[]>([]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkTargetDeckId, setBulkTargetDeckId] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [showStudyPicker, setShowStudyPicker] = useState(false);
  const [showModePicker, setShowModePicker] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [showLimitModal, setShowLimitModal] = useState(false);
  const [deckNameInput, setDeckNameInput] = useState("");
  const [deckDescInput, setDeckDescInput] = useState("");
  const [deckCategoryInput, setDeckCategoryInput] = useState("mixed");
  const [deckParentInput, setDeckParentInput] = useState("");
  const [limitInput, setLimitInput] = useState("");
  const [savingLimit, setSavingLimit] = useState(false);
  const [limitError, setLimitError] = useState("");
  const [renameTarget, setRenameTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [moveTarget, setMoveTarget] = useState<{
    id: string;
    name: string;
    parentId?: string | null;
  } | null>(null);
  const [openSubMenuId, setOpenSubMenuId] = useState<string | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [progressNoteId, setProgressNoteId] = useState<string | null>(null);

  useEffect(() => {
    if (params.id) {
      try {
        localStorage.setItem("ngapal:lastDeckId", params.id);
      } catch {
        // ignore storage errors
      }
    }
  }, [params.id]);

  useEffect(() => {
    if (!openSubMenuId) return;
    const close = () => setOpenSubMenuId(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenSubMenuId(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openSubMenuId]);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 280);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const [openCardMenuId, setOpenCardMenuId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    note: NoteItem;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!openCardMenuId) return;
    const close = () => setOpenCardMenuId(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenCardMenuId(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openCardMenuId]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [contextMenu]);

  const loadAllDecks = useCallback(async () => {
    try {
      const listRes = await fetch("/api/decks?minimal=1");
      if (!listRes.ok) return;
      const listData = await listRes.json();
      const decksList: DeckSelectItem[] = listData.decks ?? [];
      setAllDecks(decksList);
      if (!bulkTargetDeckId) {
        const other = decksList.find((d) => d.id !== params.id);
        if (other) setBulkTargetDeckId(other.id);
      }
    } catch {}
  }, [bulkTargetDeckId, params.id]);

  useEffect(() => {
    loadAllDecks();
  }, [loadAllDecks]);

  const loadDeck = useCallback(async () => {
    try {
      const qs = new URLSearchParams({
        page: String(termPage + 1),
        pageSize: String(termsPerPage),
        state: stateFilter,
        sort: sortBy,
      });
      if (debouncedQuery) qs.set("q", debouncedQuery);
      if (termPage > 0 && hasDeckRef.current) qs.set("includeMeta", "0");

      const deckRes = await fetch(`/api/decks/${params.id}?${qs.toString()}`);
      if (!deckRes.ok) {
        hasDeckRef.current = false;
        setDeck(null);
        return;
      }
      const deckData = await deckRes.json();
      if (deckData.notesOnly) {
        setDeck((prev) =>
          prev
            ? {
                ...prev,
                notes: deckData.notes ?? [],
                totalFilteredNotes: deckData.totalFilteredNotes,
              }
            : prev
        );
        return;
      }
      hasDeckRef.current = true;
      setDeck(deckData.deck);
      if (deckData.deck?.cardTemplateJson) {
        const parsedTpl = parseDeckCardTemplate(deckData.deck.cardTemplateJson);
        if (parsedTpl.fieldLayout) {
          setDeckFieldLayout(parsedTpl.fieldLayout);
        }
        if (parsedTpl.roles) {
          setDeckStudyRoles(parsedTpl.roles);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [debouncedQuery, params.id, sortBy, stateFilter, termPage, termsPerPage]);

  useEffect(() => {
    loadDeck();
  }, [loadDeck]);

  useEffect(() => {
    const onAdded = () => {
      loadAllDecks();
      loadDeck();
    };
    window.addEventListener("ngapal:note-added", onAdded);
    return () => window.removeEventListener("ngapal:note-added", onAdded);
  }, [loadAllDecks, loadDeck]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const close = () => setExportMenuOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [exportMenuOpen]);

  const { toggleSpeak, isSpeakingText } = useTts();

  function speakJapanese(text: string) {
    toggleSpeak(text);
  }

  function startEdit(note: NoteItem) {
    setEditingNoteId(note.id);
    setEditFields(parseFieldsJson(note.fieldsJson));
    setEditTags(note.tags);
    setNewEditFieldName("");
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
        }),
      });
      if (res.ok) {
        setEditingNoteId(null);
        await loadDeck();
      }
    } finally {
      setSavingEdit(false);
    }
  }

  function toggleSelect(noteId: string) {
    setSelectedIds((prev) =>
      prev.includes(noteId)
        ? prev.filter((id) => id !== noteId)
        : [...prev, noteId]
    );
  }

  async function toggleStarNote(note: NoteItem) {
    const nextStarred = !note.starred;
    setDeck((prev) =>
      prev
        ? {
            ...prev,
            notes: prev.notes.map((n) =>
              n.id === note.id ? { ...n, starred: nextStarred } : n
            ),
          }
        : prev
    );
    try {
      const res = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ starred: nextStarred }),
      });
      if (!res.ok) throw new Error("Failed");
    } catch {
      setDeck((prev) =>
        prev
          ? {
              ...prev,
              notes: prev.notes.map((n) =>
                n.id === note.id ? { ...n, starred: !nextStarred } : n
              ),
            }
          : prev
      );
    }
  }

  async function runBulkAction(
    action: "move" | "suspend" | "unsuspend" | "star" | "unstar" | "reset" | "delete"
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
        await loadDeck();
      }
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleDeleteNote(noteId: string) {
    if (
      !(await confirmDialog({
        title: "Hapus Catatan",
        message: "Hapus catatan dan kartunya?",
        confirmLabel: "Hapus",
        variant: "danger",
      }))
    ) {
      return;
    }
    await fetch(`/api/notes/${noteId}`, { method: "DELETE" });
    await loadDeck();
  }

  async function handleDeleteDeck() {
    if (
      !(await confirmDialog({
        title: "Hapus Deck",
        message: "Hapus seluruh deck ini beserta semua kartu dan subdeck-nya?",
        confirmLabel: "Hapus Deck",
        variant: "danger",
      }))
    ) {
      return;
    }
    const res = await fetch(`/api/decks/${params.id}`, { method: "DELETE" });
    if (res.ok) router.push("/");
  }

  async function handleDeleteSubdeck(sub: SubdeckItem) {
    if (
      !(await confirmDialog({
        title: `Hapus subdeck "${sub.name}"?`,
        message: `Subdeck ini memiliki ${sub.cardCount} kartu dan ${sub.subdeckCount} subdeck. Semua data di dalamnya akan ikut terhapus.`,
        confirmLabel: "Hapus Subdeck",
        variant: "danger",
      }))
    ) {
      return;
    }
    const res = await fetch(`/api/decks/${sub.id}`, { method: "DELETE" });
    if (res.ok) {
      await loadDeck();
    }
  }

  async function handleCreateSubdeck(e: React.FormEvent) {
    e.preventDefault();
    if (!subName.trim() || !deck) return;
    setCreatingSub(true);
    try {
      const res = await fetch("/api/decks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: subName.trim(),
          category: deck.category,
          parentId: deck.id,
        }),
      });
      if (res.ok) {
        setSubName("");
        setShowSubCreate(false);
        await loadDeck();
      }
    } finally {
      setCreatingSub(false);
    }
  }

  const stateCounts = useMemo(() => {
    if (deck?.noteCounts) {
      return deck.noteCounts;
    }
    const notes = deck?.notes ?? [];
    const now = new Date();
    let newC = 0;
    let learnC = 0;
    let revC = 0;
    let dueC = 0;
    let weakC = 0;
    let leechC = 0;
    let starredC = 0;
    for (const n of notes) {
      if (n.starred) starredC++;
      const card = n.cards[0];
      const st = card?.state ?? 0;
      if (st === 0) newC++;
      else if (st === 1 || st === 3) learnC++;
      else if (st === 2) revC++;
      if (isCardDueNow(card, now)) dueC++;
      if (isCardWeak(card)) weakC++;
      if (card && (card.lapses ?? 0) >= 4) leechC++;
    }
    return { total: notes.length, newC, learnC, revC, dueC, weakC, leechC, starredC };
  }, [deck?.noteCounts, deck?.notes]);

  const validParentDecks = useMemo(() => {
    if (!deck) return allDecks;
    const excluded = getClientDescendantIds(deck.id, allDecks);
    return allDecks.filter((d) => !excluded.has(d.id));
  }, [allDecks, deck]);

  const filteredNotes = deck?.notes ?? [];
  const totalFilteredCount = deck?.totalFilteredNotes ?? filteredNotes.length;

  const { deckAvailableFieldDefs, primaryFrontKey, primaryBackKey } = useMemo(() => {
    const notes = deck?.notes ?? [];
    const seen = new Map<string, FieldDef>();
    let frontKey = "word";
    let backKey = "meaning";
    if (notes[0]) {
      frontKey = notes[0].noteType.frontField;
      backKey = notes[0].noteType.backField;
    }
    for (const n of notes) {
      const ntDefs = parseFieldDefsJson(n.noteType.fieldsJson);
      const fields = parseFieldsJson(n.fieldsJson);
      const merged = mergeNoteFieldDefs(ntDefs, fields);
      for (const d of merged) {
        if (!seen.has(d.key)) {
          seen.set(d.key, d);
        }
      }
    }
    return {
      deckAvailableFieldDefs: Array.from(seen.values()),
      primaryFrontKey: frontKey,
      primaryBackKey: backKey,
    };
  }, [deck?.notes]);

  if (loading) {
    return <div className="p-6 text-sm text-stone-500">Memuat deck...</div>;
  }

  if (!deck) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-sm text-stone-500">Deck tidak ditemukan.</p>
        <Link href="/" className="text-sm text-indigo-600 hover:underline">
          ← Kembali ke Dashboard
        </Link>
      </div>
    );
  }

  const learningDueToday =
    deck.stats?.learningDueCount ?? deck.stats?.learningCount ?? 0;
  const effectiveDailyLimit =
    deck.stats?.effectiveDailyReviewLimit ?? 200;
  const reviewedTodayCount = deck.stats?.reviewedTodayCount ?? 0;
  const remainingDailyBudget = Math.max(
    0,
    effectiveDailyLimit - reviewedTodayCount
  );
  const cappedReviewAndNew = Math.min(
    (deck.stats?.reviewDueCount ?? 0) + (deck.stats?.newCount ?? 0),
    remainingDailyBudget
  );
  const readyToday = learningDueToday + cappedReviewAndNew;
  const onlyRelearningLeft =
    readyToday > 0 && remainingDailyBudget === 0 && learningDueToday > 0;

  function openLimitModal() {
    setDeckNameInput(deck?.name ?? "");
    setDeckDescInput(deck?.description ?? "");
    setDeckCategoryInput(deck?.category ?? "mixed");
    setDeckParentInput(deck?.parentId ?? "");
    setLimitInput(
      deck?.stats?.dailyReviewLimit != null
        ? String(deck.stats.dailyReviewLimit)
        : ""
    );
    setLimitError("");
    setShowLimitModal(true);
  }

  async function saveDeckSettings(nextLimit: number | null) {
    if (!deck) return;
    const trimmedName = deckNameInput.trim();
    if (!trimmedName) {
      setLimitError("Nama deck tidak boleh kosong.");
      return;
    }
    setSavingLimit(true);
    setLimitError("");
    try {
      const res = await fetch(`/api/decks/${deck.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          description: deckDescInput.trim(),
          category: deckCategoryInput,
          parentId: deckParentInput || null,
          dailyReviewLimit: nextLimit,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLimitError(data.error || "Gagal menyimpan pengaturan deck.");
        return;
      }
      setShowLimitModal(false);
      await loadDeck();
    } catch {
      setLimitError("Terjadi kesalahan jaringan saat menyimpan.");
    } finally {
      setSavingLimit(false);
    }
  }

  return (
    <div className="space-y-7 pb-24 md:pb-20">
      {/* Header & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2.5">
          <div className="flex items-center flex-wrap gap-1.5 text-xs">
            <Link
              href="/"
              className="inline-flex items-center gap-1 font-medium text-stone-700 hover:text-stone-950 dark:text-stone-200 dark:hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Semua Deck
            </Link>
            {(deck.breadcrumbs ?? []).map((bc) => (
              <React.Fragment key={bc.id}>
                <ChevronRight className="w-3 h-3 text-stone-400 dark:text-stone-400" />
                <Link
                  href={`/decks/${bc.id}`}
                  className="font-medium text-stone-700 hover:text-stone-950 dark:text-stone-200 dark:hover:text-white transition-colors"
                >
                  {bc.name}
                </Link>
              </React.Fragment>
            ))}
          </div>
          <div className="flex items-center flex-wrap gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold font-editorial tracking-tight">
              {deck.name}
            </h1>
          </div>
          {deck.description && (
            <p className="text-sm text-stone-500 dark:text-stone-400">
              {deck.description}
            </p>
          )}
          {deck.stats && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs tabular-nums">
              <span
                title={`${deck.stats.cardCount} Total Kartu`}
                aria-label={`${deck.stats.cardCount} Total Kartu`}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/20 bg-[var(--accent-soft)] px-2.5 py-1 font-medium text-[var(--accent)]"
              >
                <Layers className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
                <span>{deck.stats.cardCount} kartu</span>
              </span>
              <span
                title={`${deck.stats.newCount} Kartu Baru`}
                aria-label={`${deck.stats.newCount} Kartu Baru`}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 font-medium text-[var(--muted)]"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-[var(--muted)]" aria-hidden="true" />
                <span>{deck.stats.newCount} baru</span>
              </span>
              <span
                title={`${deck.stats.learningCount} Sedang Belajar`}
                aria-label={`${deck.stats.learningCount} Sedang Belajar`}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 font-medium text-[var(--muted)]"
              >
                <BookOpen className="w-3.5 h-3.5 text-[var(--muted)]" aria-hidden="true" />
                <span>{deck.stats.learningCount} belajar</span>
              </span>
              <span
                title={`${deck.stats.reviewDueCount} Kartu Review Jatuh Tempo`}
                aria-label={`${deck.stats.reviewDueCount} Kartu Review Jatuh Tempo`}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 font-medium text-[var(--muted)]"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[var(--muted)]" aria-hidden="true" />
                <span>{deck.stats.reviewDueCount} review</span>
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setExportMenuOpen(false);
              setShowModePicker(true);
            }}
            title="Mulai Belajar / Review"
            aria-label="Mulai Belajar / Review"
            className="relative h-9 px-3.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] inline-flex items-center gap-1.5 text-xs font-semibold transition-colors shadow-xs"
          >
            <GraduationCap className="w-4 h-4" />
            <span>Mulai</span>
            {readyToday > 0 && (
              <span className="absolute -top-2 -right-2 min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#FF393E] text-white text-[10px] font-bold tabular-nums flex items-center justify-center shadow-md leading-none">
                {readyToday}
              </span>
            )}
          </button>

          {showModePicker && (
            <div
              onClick={() => setShowModePicker(false)}
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-3xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-6 space-y-5"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-stone-900 dark:text-stone-100">
                      Pilih Mode Sesi
                    </h2>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {deck.name} • {deck.stats?.cardCount ?? 0} total kartu
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowModePicker(false)}
                    aria-label="Tutup pilihan mode"
                    className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-stone-100 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-stone-800 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2">
                  {(deck.subdecks?.length ?? 0) > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowModePicker(false);
                        setShowStudyPicker(true);
                      }}
                      className="study-mode-option group flex min-h-16 w-full items-center gap-3 rounded-2xl border border-stone-200 bg-white px-3.5 py-3 text-left transition-all duration-200 ease-out hover:border-indigo-300 hover:bg-indigo-50/60 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 motion-reduce:transition-none dark:border-stone-700 dark:bg-[#18181B] dark:hover:border-indigo-500/50 dark:hover:bg-indigo-950/30"
                    >
                      <span className="study-mode-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200">
                        <GraduationCap className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-stone-900 dark:text-stone-100">Review FSRS</span>
                        <span className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">Pilih subdeck yang ingin direview</span>
                      </span>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">{readyToday} kartu</span>
                    </button>
                  ) : (
                    <Link
                      href={`/study/${deck.id}?mode=fsrs`}
                      onClick={() => setShowModePicker(false)}
                      className="study-mode-option group flex min-h-16 items-center gap-3 rounded-2xl border border-stone-200 bg-white px-3.5 py-3 transition-all duration-200 ease-out hover:border-indigo-300 hover:bg-indigo-50/60 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 motion-reduce:transition-none dark:border-stone-700 dark:bg-[#18181B] dark:hover:border-indigo-500/50 dark:hover:bg-indigo-950/30"
                    >
                      <span className="study-mode-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200"><GraduationCap className="h-5 w-5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-stone-900 dark:text-stone-100">Review FSRS</span>
                        <span className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">{onlyRelearningLeft ? `${learningDueToday} kartu perlu diulang` : "Kartu yang sudah jatuh tempo"}</span>
                      </span>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">{readyToday} kartu</span>
                    </Link>
                  )}

                  <Link
                    href={`/learn/${deck.id}`}
                    onClick={() => setShowModePicker(false)}
                    className="study-mode-option group flex min-h-16 items-center gap-3 rounded-2xl border border-stone-200 bg-white px-3.5 py-3 transition-all duration-200 ease-out hover:border-emerald-300 hover:bg-emerald-50/60 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 motion-reduce:transition-none dark:border-stone-700 dark:bg-[#18181B] dark:hover:border-emerald-500/50 dark:hover:bg-emerald-950/30"
                  >
                    <span className="study-mode-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200"><BookOpen className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-stone-900 dark:text-stone-100">Belajar terpandu</span>
                      <span className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">Kenali kartu baru secara bertahap</span>
                    </span>
                  </Link>

                  <Link
                    href={`/study/${deck.id}?mode=extra_ahead`}
                    onClick={() => setShowModePicker(false)}
                    className="study-mode-option group flex min-h-16 items-center gap-3 rounded-2xl border border-stone-200 bg-white px-3.5 py-3 transition-all duration-200 ease-out hover:border-rose-300 hover:bg-rose-50/60 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 motion-reduce:transition-none dark:border-stone-700 dark:bg-[#18181B] dark:hover:border-rose-500/50 dark:hover:bg-rose-950/30"
                  >
                    <span className="study-mode-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200"><Zap className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-stone-900 dark:text-stone-100">Review lebih awal</span>
                      <span className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">Tinjau kartu sebelum jatuh tempo</span>
                    </span>
                  </Link>

                  <Link
                    href={`/study/${deck.id}?mode=free`}
                    onClick={() => setShowModePicker(false)}
                    className="study-mode-option group flex min-h-16 items-center gap-3 rounded-2xl border border-stone-200 bg-white px-3.5 py-3 transition-all duration-200 ease-out hover:border-teal-300 hover:bg-teal-50/60 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 motion-reduce:transition-none dark:border-stone-700 dark:bg-[#18181B] dark:hover:border-teal-500/50 dark:hover:bg-teal-950/30"
                  >
                    <span className="study-mode-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-800 dark:bg-teal-500/20 dark:text-teal-300"><Sparkles className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-stone-900 dark:text-stone-100">Latihan bebas</span>
                      <span className="mt-0.5 block text-xs text-stone-500 dark:text-stone-400">Latihan tanpa mengubah jadwal review</span>
                    </span>
                  </Link>
                </div>

                {/* Today's Review Summary Strip */}
                {deck.stats && (
                  <div className="rounded-2xl bg-stone-50 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800 px-4 py-3 flex items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-stone-900 dark:text-stone-100">
                        {readyToday > 0 ? (
                          <>
                            <Clock className="w-3.5 h-3.5 text-[#FF393E]" />
                            <span>
                              {onlyRelearningLeft
                                ? "Perlu diulang sekarang"
                                : "Siap review"}
                            </span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                            <span>Selesai hari ini</span>
                          </>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                        <span title={`${reviewedTodayCount} dari ${effectiveDailyLimit} review harian` }>
                          Hari ini {reviewedTodayCount}/{effectiveDailyLimit} review
                        </span>
                        {readyToday > 0 && (
                          <span>
                            {deck.stats.dueCount} jatuh tempo · {deck.stats.newCount} baru
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      title={`${readyToday} kartu siap direview`}
                      className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold tabular-nums shadow-xs ${
                        readyToday > 0
                          ? "bg-[#FF393E] text-white"
                          : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      }`}
                    >
                      <svg
                        viewBox="0 0 24 22"
                        className="w-4 h-4 shrink-0"
                        fill="none"
                        aria-hidden="true"
                      >
                        <rect
                          x="3"
                          y="4"
                          width="11"
                          height="15"
                          rx="2.2"
                          transform="rotate(-14 8.5 11.5)"
                          fill="currentColor"
                          fillOpacity="0.35"
                        />
                        <rect
                          x="6.5"
                          y="3.5"
                          width="11"
                          height="15"
                          rx="2.2"
                          transform="rotate(-4 12 11)"
                          fill="currentColor"
                          fillOpacity="0.65"
                        />
                        <rect
                          x="10"
                          y="3.5"
                          width="11"
                          height="15"
                          rx="2.2"
                          transform="rotate(7 15.5 11)"
                          fill="currentColor"
                        />
                        <circle
                          cx="15.5"
                          cy="10.5"
                          r="2"
                          className={readyToday > 0 ? "fill-[#FF393E]" : "fill-emerald-700 dark:fill-emerald-950"}
                        />
                      </svg>
                      <span>{readyToday}</span>
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
          <Link
            href={`/quick-add?deckId=${deck.id}`}
            title="Tambah Kartu"
            aria-label="Tambah Kartu"
            className="h-9 px-3 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] text-stone-700 dark:text-stone-200 inline-flex items-center gap-1.5 text-xs font-medium shadow-xs hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Tambah</span>
          </Link>
          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExportMenuOpen((v) => !v);
              }}
              title="Opsi Deck"
              aria-label="Opsi Deck"
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shadow-xs transition-colors ${
                exportMenuOpen
                  ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-500/40 dark:bg-[#1e1f33] dark:text-indigo-300"
                  : "border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
              }`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {exportMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-11 z-30 w-52 rounded-xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-700 shadow-xl py-1.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    setRenameTarget({ id: deck.id, name: deck.name });
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
                >
                  <Pencil className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                  Ubah Nama Deck
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    setMoveTarget({
                      id: deck.id,
                      name: deck.name,
                      parentId: deck.parentId ?? null,
                    });
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
                >
                  <FolderInput className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                  Pindah Deck
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    openLimitModal();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
                >
                  <Settings className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
                  Pengaturan Deck
                </button>
                <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
                <a
                  href={`/api/export?format=apkg&deckId=${deck.id}&includeSubdecks=true`}
                  onClick={() => setExportMenuOpen(false)}
                  className="flex items-center gap-2.5 px-3 py-2 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
                >
                  <Package className="w-3.5 h-3.5 text-amber-500" />
                  Ekspor .apkg (Anki)
                </a>
                <a
                  href={`/api/export?format=txt&deckId=${deck.id}&includeSubdecks=true`}
                  onClick={() => setExportMenuOpen(false)}
                  className="flex items-center gap-2.5 px-3 py-2 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
                >
                  <FileText className="w-3.5 h-3.5 text-stone-400" />
                  Ekspor .txt (Anki)
                </a>
                <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void handleDeleteDeck();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus Deck
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Statistik Deck (before Subdecks) */}
      {deck.stats && (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
              <h2 className="font-editorial text-base font-bold">
                Statistik Deck
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/reviews/today?deckId=${deck.id}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-zinc-700 text-stone-700 dark:text-stone-200 text-xs font-semibold transition-colors"
              >
                <History className="w-3.5 h-3.5" />
                Log Review Deck →
              </Link>
              <Link
                href={`/decks/${deck.id}/heatmap`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500 text-indigo-600 dark:text-indigo-300 hover:text-white text-xs font-semibold transition-colors"
              >
                <Grid2x2 className="w-3.5 h-3.5" />
                Kotoba Heatmap →
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <div className="min-h-[92px] rounded-xl bg-[var(--surface-muted)]/60 border border-[var(--border)] px-4 py-3.5 flex flex-col justify-between">
              <div className="text-[11px] text-[var(--muted)]">Dikuasai</div>
              <div className="text-lg font-bold font-editorial tabular-nums text-emerald-600 dark:text-emerald-400">
                {deck.stats.masteredCount ?? 0}
                <span className="text-xs font-sans font-normal text-[var(--muted)] ml-1">
                  / {deck.stats.cardCount}
                </span>
              </div>
            </div>

            <div className="min-h-[92px] rounded-xl bg-[var(--surface-muted)]/60 border border-[var(--border)] px-4 py-3.5 flex flex-col justify-between">
              <div className="text-[11px] text-[var(--muted)]">
                Sudah Dipelajari
              </div>
              <div className="text-lg font-bold font-editorial tabular-nums text-sky-600 dark:text-sky-400">
                {deck.stats.studiedCount}
                <span className="text-xs font-sans font-normal text-[var(--muted)] ml-1">
                  (
                  {deck.stats.cardCount > 0
                    ? Math.round(
                        (deck.stats.studiedCount / deck.stats.cardCount) * 100
                      )
                    : 0}
                  %)
                </span>
              </div>
            </div>

            <div className="min-h-[92px] rounded-xl bg-[var(--surface-muted)]/60 border border-[var(--border)] px-4 py-3.5 flex flex-col justify-between">
              <div className="text-[11px] text-[var(--muted)]">
                Rata-rata Penguasaan
              </div>
              <div className="text-lg font-bold font-editorial tabular-nums text-indigo-600 dark:text-indigo-400">
                {deck.stats.avgMastery ?? 0}%
              </div>
            </div>

            <div className="min-h-[92px] rounded-xl bg-[var(--surface-muted)]/60 border border-[var(--border)] px-4 py-3.5 flex flex-col justify-between">
              <div className="text-[11px] text-[var(--muted)]">
                Baru / Salah / Review
              </div>
              <div className="text-base font-bold font-mono tabular-nums">
                <span className="text-sky-600 dark:text-sky-400">
                  {deck.stats.newCount}
                </span>
                <span className="text-[var(--muted)] mx-1">/</span>
                <span className="text-rose-600 dark:text-rose-400">
                  {deck.stats.learningCount}
                </span>
                <span className="text-[var(--muted)] mx-1">/</span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  {deck.stats.reviewDueCount}
                </span>
              </div>
            </div>
          </div>

          {deck.stats.cardCount > 0 && (
            <div className="space-y-1.5">
              <div className="h-2 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden flex">
                {(() => {
                  const total = deck.stats!.cardCount;
                  const mastered = deck.stats!.masteredCount ?? 0;
                  const learning = deck.stats!.learningCount;
                  const newC = deck.stats!.newCount;
                  const growing = Math.max(
                    0,
                    total - mastered - learning - newC
                  );
                  return (
                    <>
                      {mastered > 0 && (
                        <div
                          className="h-full bg-emerald-400"
                          style={{ width: `${(mastered / total) * 100}%` }}
                          title={`Dikuasai: ${mastered}`}
                        />
                      )}
                      {growing > 0 && (
                        <div
                          className="h-full bg-sky-400"
                          style={{ width: `${(growing / total) * 100}%` }}
                          title={`Berkembang: ${growing}`}
                        />
                      )}
                      {learning > 0 && (
                        <div
                          className="h-full bg-rose-400"
                          style={{ width: `${(learning / total) * 100}%` }}
                          title={`Belajar / Salah: ${learning}`}
                        />
                      )}
                    </>
                  );
                })()}
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  Dikuasai
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-sky-400" />
                  Berkembang
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-400" />
                  Belajar / Salah
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-zinc-400 dark:bg-zinc-600" />
                  Baru
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Subdecks Section */}
      {((deck.subdecks?.length ?? 0) > 0 || showSubCreate) && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--foreground)]">
              Subdeck ({deck.subdecks?.length ?? 0})
            </h2>

            <div className="flex items-center gap-2">
              {(deck.subdecks?.length ?? 0) > 0 && (
                <div className="relative w-44 sm:w-56">
                  <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={subQuery}
                    onChange={(e) => setSubQuery(e.target.value)}
                    placeholder="Cari subdeck..."
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xs placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowSubCreate((v) => !v)}
                title="Buat Subdeck"
                aria-label="Buat Subdeck"
                className="w-8 h-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] flex items-center justify-center hover:bg-[var(--surface-muted)] transition-colors"
              >
                <FolderPlus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {showSubCreate && (
            <form
              onSubmit={handleCreateSubdeck}
              className="flex flex-col sm:flex-row gap-2 rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-3"
            >
              <input
                type="text"
                required
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                placeholder="Nama subdeck (mis. Bab 1 / Minggu 1)..."
                className="flex-1 rounded-xl border border-[var(--border)] bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setShowSubCreate(false)}
                  className="px-3 py-2 text-xs text-[var(--muted)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creatingSub}
                  className="px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50"
                >
                  {creatingSub ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            </form>
          )}

          {(deck.subdecks?.length ?? 0) > 0 && (() => {
            const q = subQuery.trim().toLowerCase();
            const filteredSubs = q
              ? deck.subdecks!.filter((s) =>
                  s.name.toLowerCase().includes(q)
                )
              : deck.subdecks!;

            if (filteredSubs.length === 0) {
              return (
                <div className="rounded-xl border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--muted)]">
                  Subdeck &ldquo;{subQuery}&rdquo; tidak ditemukan.
                </div>
              );
            }

            return (
              <div className="max-h-[272px] overflow-y-auto">
                <div className="grid sm:grid-cols-2 gap-3 pt-3 pr-3 pb-1">
                  {filteredSubs.map((sub) => {
                    const ready = sub.dueCount + sub.newCount;
                    return (
                      <div
                        key={sub.id}
                        onClick={() => router.push(`/decks/${sub.id}`)}
                        className="relative cursor-pointer rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 flex items-center justify-between gap-3 hover:border-[var(--muted)]/55 transition-colors"
                      >
                        {ready > 0 && (
                          <span
                            title={`${ready} kartu siap direview`}
                            aria-label={`${ready} kartu siap direview`}
                            className="absolute -top-2 -right-2 z-10 min-w-6 h-6 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-bold tabular-nums flex items-center justify-center shadow-md ring-2 ring-[var(--background)] leading-none"
                          >
                            {ready}
                          </span>
                        )}
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-lg bg-[var(--surface-muted)] flex items-center justify-center text-[var(--muted)] shrink-0">
                            <Layers className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-sm truncate">
                                {sub.name}
                              </span>
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--surface-muted)] text-[var(--muted)] tabular-nums shrink-0">
                                {sub.cardCount}
                              </span>
                            </div>
                            {(sub.newCount > 0 || sub.learningCount > 0 || sub.reviewDueCount > 0) && (
                              <div
                                className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-[var(--muted)] tabular-nums"
                                aria-label="Ringkasan status kartu"
                              >
                                {sub.newCount > 0 && <span>Baru {sub.newCount}</span>}
                                {sub.learningCount > 0 && <span>Belajar {sub.learningCount}</span>}
                                {sub.reviewDueCount > 0 && <span>Review {sub.reviewDueCount}</span>}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="relative">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenSubMenuId(
                                  openSubMenuId === sub.id ? null : sub.id
                                );
                              }}
                              title="Opsi Subdeck"
                              aria-label="Opsi Subdeck"
                              className="w-7 h-7 rounded-lg text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)] flex items-center justify-center shrink-0 transition-colors"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                            {openSubMenuId === sub.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 bottom-10 z-30 w-44 rounded-xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-700 shadow-lg py-1.5 text-xs"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenSubMenuId(null);
                                    setRenameTarget({
                                      id: sub.id,
                                      name: sub.name,
                                    });
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-stone-100 dark:hover:bg-zinc-800"
                                >
                                  <Pencil className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                                  Ubah Nama
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenSubMenuId(null);
                                    setMoveTarget({
                                      id: sub.id,
                                      name: sub.name,
                                      parentId: deck.id,
                                    });
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-stone-100 dark:hover:bg-zinc-800"
                                >
                                  <FolderInput className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                                  Pindah Deck
                                </button>
                                <div className="my-1 border-t border-stone-100 dark:border-stone-800" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenSubMenuId(null);
                                    void handleDeleteSubdeck(sub);
                                  }}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Hapus Subdeck
                                </button>
                              </div>
                            )}
                          </div>
                          <Link
                            href={`/study/${sub.id}?mode=${ready > 0 ? "fsrs" : "free"}`}
                            onClick={(e) => e.stopPropagation()}
                            className="w-8 h-8 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] flex items-center justify-center shrink-0 transition-colors"
                            title="Belajar Subdeck"
                            aria-label="Belajar Subdeck"
                          >
                            <GraduationCap className="w-4 h-4" />
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Terms Section (Knowt-inspired Layout) */}
      <div className="space-y-4">
        {/* Top Row: "X Terms" + Pill Search + Buat Subdeck */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-bold tracking-tight">
              {stateCounts.total} istilah
            </h2>
            {(deck.subdecks?.length ?? 0) === 0 && !showSubCreate && (
              <button
                type="button"
                onClick={() => setShowSubCreate(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-stone-200 dark:border-stone-800 text-[11px] font-medium text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
              >
                <FolderPlus className="w-3 h-3" />
                + Subdeck
              </button>
            )}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari istilah atau arti..."
              className="w-full pl-9 pr-4 py-2 rounded-full bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
        </div>

        {/* Modern Filter & Sort Dropdowns + Select All */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-44">
              <ModernSelect
                compact
                hideEmptyOption
                icon={<SlidersHorizontal className="w-3.5 h-3.5 text-stone-400 shrink-0" />}
                options={[
                  {
                    value: "all",
                    label: `Semua (${stateCounts.total})`,
                    icon: <Layers className="w-3.5 h-3.5 text-stone-400" />,
                  },
                  {
                    value: "starred",
                    label: `Berbintang (${stateCounts.starredC})`,
                    icon: <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />,
                  },
                  {
                    value: "due",
                    label: `Jatuh tempo (${stateCounts.dueC})`,
                    icon: <Clock className="w-3.5 h-3.5 text-rose-500" />,
                  },
                  {
                    value: "weak",
                    label: `Lemah (${stateCounts.weakC})`,
                    icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />,
                  },
                  {
                    value: "leech",
                    label: `Leech · Sering Lupa (${stateCounts.leechC})`,
                    icon: <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />,
                  },
                  {
                    value: "0",
                    label: `Baru (${stateCounts.newC})`,
                    icon: <Sparkles className="w-3.5 h-3.5 text-sky-500" />,
                  },
                  {
                    value: "1",
                    label: `Belajar (${stateCounts.learnC})`,
                    icon: <RotateCcw className="w-3.5 h-3.5 text-rose-500" />,
                  },
                  {
                    value: "2",
                    label: `Review (${stateCounts.revC})`,
                    icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />,
                  },
                ]}
                value={stateFilter}
                onChange={(v) =>
                  setStateFilter(
                    v as "all" | "starred" | "due" | "weak" | "leech" | "0" | "1" | "2"
                  )
                }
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

          {filteredNotes.length > 0 && (
            <div className="flex items-center gap-1.5">
              {deckAvailableFieldDefs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowFieldSettings((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${
                    showFieldSettings || Object.keys(deckFieldLayout).length > 0
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                  }`}
                  title="Atur posisi field Depan & Belakang untuk deck ini"
                >
                  <Columns3 className="w-3.5 h-3.5" />
                  Atur Field
                </button>
              )}
              {selectionMode ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const allFilteredIds = filteredNotes.map((n) => n.id);
                      const allSelected = allFilteredIds.every((id) =>
                        selectedIds.includes(id)
                      );
                      setSelectedIds(allSelected ? [] : allFilteredIds);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                  >
                    <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)]" />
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
                    className="px-3 py-1.5 rounded-full bg-stone-900 text-white dark:bg-white dark:text-stone-950 text-xs font-semibold"
                  >
                    Selesai
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setSelectionMode(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  Pilih
                </button>
              )}
            </div>
          )}
        </div>

        {/* Deck-level Customizable Front/Back Field Layout Panel */}
        {showFieldSettings && deckAvailableFieldDefs.length > 0 && (
          <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-4 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-stone-900 dark:text-stone-100">
                  Pengaturan Field Depan &amp; Belakang (Deck Ini)
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400">
                  Pilih posisi tiap field di tampilan kartu. Kartu individual juga bisa diatur terpisah lewat ikon kolom di setiap kartu.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyDeckFieldPreset({})}
                  className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  Optimal (Default)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyDeckFieldPreset({
                      contextSentence: "hide",
                      examples: "hide",
                      notes: "hide",
                      nuance: "hide",
                    })
                  }
                  className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  Ringkas
                </button>
                {deckAvailableFieldDefs.some((d) => d.key === "reading") && (
                  <button
                    type="button"
                    onClick={() =>
                      applyDeckFieldPreset({
                        ...deckFieldLayout,
                        reading: "front",
                      })
                    }
                    className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    Bacaan di Depan
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {deckAvailableFieldDefs.map((def) => {
                const effective =
                  deckFieldLayout[def.key] ??
                  getOptimalDefaultPlacement(
                    def.key,
                    primaryFrontKey,
                    primaryBackKey
                  );
                return (
                  <div
                    key={def.key}
                    className="flex items-center justify-between gap-2 rounded-xl bg-stone-50 dark:bg-zinc-900/70 border border-stone-200/80 dark:border-stone-800 px-3 py-2"
                  >
                    <span className="text-xs font-medium text-stone-800 dark:text-stone-200 truncate">
                      {def.label}
                    </span>
                    <div className="inline-flex items-center rounded-lg bg-stone-200/70 dark:bg-stone-800 p-0.5 shrink-0">
                      {(
                        [
                          { id: "front", label: "Depan" },
                          { id: "back", label: "Belakang" },
                          { id: "hide", label: "Sembunyi" },
                        ] as { id: FieldPlacement; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateDeckFieldPlacement(def.key, opt.id)
                          }
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
                            effective === opt.id
                              ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                              : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Anki-style Semantic Roles for Review & Uji Sistem */}
            <div className="pt-3 border-t border-stone-200/80 dark:border-stone-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-stone-900 dark:text-stone-100">
                    Peran Field untuk Review &amp; Smart Review (Template Anki)
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    Tentukan field mana yang berperan sebagai Depan, Arti, Cara Baca, Kalimat Konteks, dan Setsuzoku untuk deck ini.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingTemplate}
                  onClick={() =>
                    void saveDeckTemplate(deckFieldLayout, deckStudyRoles)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50 transition-colors shrink-0"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {savingTemplate ? "Menyimpan..." : "Simpan Template ke Deck"}
                </button>
              </div>

              {templateSavedMsg && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                  {templateSavedMsg}
                </div>
              )}
              {templateErrorMsg && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3 py-1.5 text-[11px] text-rose-700 dark:text-rose-300">
                  {templateErrorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                    Prompt Utama (Depan)
                  </label>
                  <ModernSelect
                    compact
                    hideEmptyOption
                    options={[
                      { value: "__auto__", label: "Ikuti Tipe Catatan" },
                      ...deckAvailableFieldDefs.map((d) => ({
                        value: d.key,
                        label: d.label,
                      })),
                    ]}
                    value={deckStudyRoles.frontField || "__auto__"}
                    onChange={(v) =>
                      updateStudyRole(
                        "frontField",
                        v === "__auto__" ? undefined : v
                      )
                    }
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                    Arti / Pilihan Ganda (Belakang)
                  </label>
                  <ModernSelect
                    compact
                    hideEmptyOption
                    options={[
                      { value: "__auto__", label: "Ikuti Tipe Catatan" },
                      ...deckAvailableFieldDefs.map((d) => ({
                        value: d.key,
                        label: d.label,
                      })),
                    ]}
                    value={deckStudyRoles.meaningField || "__auto__"}
                    onChange={(v) =>
                      updateStudyRole(
                        "meaningField",
                        v === "__auto__" ? undefined : v
                      )
                    }
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                    Cara Baca (Uji Baca Kanji)
                  </label>
                  <ModernSelect
                    compact
                    hideEmptyOption
                    options={[
                      { value: "__auto__", label: "Otomatis (Default)" },
                      ...deckAvailableFieldDefs.map((d) => ({
                        value: d.key,
                        label: d.label,
                      })),
                      { value: "__none__", label: "Tidak ada" },
                    ]}
                    value={
                      deckStudyRoles.readingField === undefined
                        ? "__auto__"
                        : deckStudyRoles.readingField === ""
                          ? "__none__"
                          : deckStudyRoles.readingField
                    }
                    onChange={(v) =>
                      updateStudyRole(
                        "readingField",
                        v === "__auto__" ? undefined : v === "__none__" ? "" : v
                      )
                    }
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                    Kalimat Konteks (Cloze)
                  </label>
                  <ModernSelect
                    compact
                    hideEmptyOption
                    options={[
                      { value: "__auto__", label: "Otomatis (Default)" },
                      ...deckAvailableFieldDefs.map((d) => ({
                        value: d.key,
                        label: d.label,
                      })),
                      { value: "__none__", label: "Tidak ada" },
                    ]}
                    value={
                      deckStudyRoles.contextField === undefined
                        ? "__auto__"
                        : deckStudyRoles.contextField === ""
                          ? "__none__"
                          : deckStudyRoles.contextField
                    }
                    onChange={(v) =>
                      updateStudyRole(
                        "contextField",
                        v === "__auto__" ? undefined : v === "__none__" ? "" : v
                      )
                    }
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                    Setsuzoku (Tata Bahasa)
                  </label>
                  <ModernSelect
                    compact
                    hideEmptyOption
                    options={[
                      { value: "__auto__", label: "Otomatis (Default)" },
                      ...deckAvailableFieldDefs.map((d) => ({
                        value: d.key,
                        label: d.label,
                      })),
                      { value: "__none__", label: "Tidak ada" },
                    ]}
                    value={
                      deckStudyRoles.setsuzokuField === undefined
                        ? "__auto__"
                        : deckStudyRoles.setsuzokuField === ""
                          ? "__none__"
                          : deckStudyRoles.setsuzokuField
                    }
                    onChange={(v) =>
                      updateStudyRole(
                        "setsuzokuField",
                        v === "__auto__" ? undefined : v === "__none__" ? "" : v
                      )
                    }
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Term Cards (Paginated 50/page for fast rendering on large decks) */}
        {filteredNotes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-stone-300 dark:border-stone-800 p-10 text-center text-sm text-stone-500">
            Belum ada kartu yang cocok.
          </div>
        ) : (() => {
          const totalTermPages = Math.max(
            1,
            Math.ceil(totalFilteredCount / termsPerPage)
          );
          const safeTermPage = Math.min(termPage, totalTermPages - 1);
          const termPageStart = safeTermPage * termsPerPage;
          const paginatedNotes = filteredNotes;
          const selectedIdSet = new Set(selectedIds);
          const defsCache = new Map<
            string,
            ReturnType<typeof parseFieldDefsJson>
          >();

          return (
            <>
              <div className={`space-y-3 ${selectedIds.length > 0 ? "pb-80 sm:pb-56" : "pb-24"}`}>
                {paginatedNotes.map((note, idx) => {
                  const fields = parseFieldsJson(note.fieldsJson);
                  let defs = defsCache.get(note.noteType.id);
                  if (!defs) {
                    defs = parseFieldDefsJson(note.noteType.fieldsJson);
                    defsCache.set(note.noteType.id, defs);
                  }
                  const front = fields[note.noteType.frontField] ?? "";
                  const cardState = note.cards[0]?.state ?? 0;
                  const isSuspended = Boolean(note.cards[0]?.suspended);
                  const masteryScore = note.cards[0]?.masteryScore ?? 0;
                  const masteryStage = note.cards[0]?.masteryStage ?? 0;
                  const isMastered =
                    masteryStage === 3 &&
                    masteryScore >= 85 &&
                    (note.cards[0]?.scheduledDays ?? 0) >= 7;
                  const isSelected = selectedIdSet.has(note.id);
                  const badge = STATE_BADGE[cardState] ?? STATE_BADGE[0];
                  const isEditing = editingNoteId === note.id;
                  const cardOverride = cardFieldLayouts[note.id];
                  const hasCardOverride = Boolean(
                    cardOverride && Object.keys(cardOverride).length > 0
                  );
                  const isCardFieldSettingsOpen = cardSettingsNoteId === note.id;

                  const { frontDefs, backDefs, allDefs } =
                    resolveCardFieldGroups(
                      defs,
                      fields,
                      note.noteType.frontField,
                      note.noteType.backField,
                      deckFieldLayout,
                      cardOverride
                    );

                  const editMergedDefs = isEditing
                    ? mergeNoteFieldDefs(defs, editFields)
                    : allDefs;

                  const DETAIL_LONG_KEYS = new Set([
                    "contextSentence",
                    "examples",
                    "notes",
                    "nuance",
                    "extra",
                  ]);

                  function renderFieldItem(
                    def: FieldDef,
                    side: "front" | "back"
                  ) {
                    const val = fields[def.key];
                    if (!val) return null;
                    if (def.key === "partOfSpeech") {
                      return (
                        <span
                          key={def.key}
                          className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300"
                        >
                          {formatPartOfSpeech(val)}
                        </span>
                      );
                    }
                    if (def.key === "jlptLevel") {
                      return (
                        <span
                          key={def.key}
                          className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                        >
                          {val}
                        </span>
                      );
                    }
                    if (def.key === note.noteType.frontField && side === "front") {
                      return (
                        <div
                          key={def.key}
                          className="text-lg font-bold leading-snug text-stone-900 dark:text-stone-100"
                        >
                          <FuriganaText text={val} />
                        </div>
                      );
                    }
                    if (def.key === "reading") {
                      return (
                        <div
                          key={def.key}
                          className="text-sm text-stone-600 dark:text-stone-300 font-medium"
                        >
                          {val}
                        </div>
                      );
                    }
                    if (
                      def.key === "meaning" ||
                      def.key === note.noteType.backField
                    ) {
                      return (
                        <div key={def.key}>
                          <MeaningText text={val} compact />
                        </div>
                      );
                    }
                    if (def.key === "setsuzoku") {
                      return (
                        <div
                          key={def.key}
                          className="text-xs sm:text-sm text-rose-700 dark:text-rose-300 font-medium"
                        >
                          <span className="font-semibold">Setsuzoku: </span>
                          {val}
                        </div>
                      );
                    }
                    return (
                      <div
                        key={def.key}
                        className="text-base text-stone-900 dark:text-stone-100 leading-relaxed pt-1"
                      >
                        <div className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 mb-0.5">
                          {def.label} :
                        </div>
                        <FuriganaText text={val} />
                      </div>
                    );
                  }

              return (
                <div
                  key={note.id}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const x = Math.min(e.clientX, window.innerWidth - 240);
                    const y = Math.min(e.clientY, window.innerHeight - 280);
                    setContextMenu({
                      note,
                      x: Math.max(8, x),
                      y: Math.max(8, y),
                    });
                  }}
                  className={`rounded-2xl bg-white dark:bg-[#18181B] border p-5 shadow-xs space-y-4 transition-colors ${
                    contextMenu?.note.id === note.id
                      ? "border-indigo-400 ring-2 ring-indigo-400/30"
                      : isSelected
                        ? "border-amber-400 ring-1 ring-amber-400/50"
                        : "border-stone-200/90 dark:border-stone-800"
                  }`}
                >
                  {/* Top Bar inside Card: Checkbox (only in selectionMode) + Index + Audio/Field/Edit/Delete + Status Pill */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      {selectionMode && (
                        <button
                          type="button"
                          onClick={() => toggleSelect(note.id)}
                          className="text-stone-400 hover:text-amber-500 dark:hover:text-amber-400 transition-colors"
                          title="Pilih kartu"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-amber-500" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      )}
                      <span className="w-7 h-7 rounded-full bg-stone-100 dark:bg-stone-800 text-xs font-semibold text-stone-600 dark:text-stone-300 flex items-center justify-center tabular-nums">
                        {termPageStart + idx + 1}
                      </span>
                      {note.deck && note.deck.id !== deck.id && (
                        <Link
                          href={`/decks/${note.deck.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-[11px] font-medium text-stone-600 dark:text-stone-300 transition-colors"
                          title={`Kartu berada di subdeck ${note.deck.name}`}
                        >
                          <Layers className="w-3 h-3 text-stone-400" />
                          {note.deck.name}
                        </Link>
                      )}
                      {(note.cards[0]?.lapses ?? 0) >= 4 && (
                        <span
                          title={`Leech: kartu ini sudah lupa ${note.cards[0]?.lapses}× — coba tambah catatan atau contoh kalimat baru`}
                          className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-900"
                        >
                          Leech · {note.cards[0]?.lapses}× lupa
                        </span>
                      )}
                      {isSuspended && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-stone-200 dark:bg-stone-800 text-stone-500">
                          Suspended
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void toggleStarNote(note)}
                        className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
                          note.starred
                            ? "border-amber-300 bg-amber-50 text-amber-500 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300"
                            : "border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-400 hover:text-amber-500 dark:hover:text-amber-400"
                        }`}
                        title={note.starred ? "Hapus bintang" : "Bintangi kartu"}
                        aria-label={note.starred ? "Hapus bintang" : "Bintangi kartu"}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            note.starred ? "fill-current" : ""
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => speakJapanese(front)}
                        className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
                          isSpeakingText(front)
                            ? "border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-500"
                            : "border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-500 dark:text-stone-300"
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
                      <div className="relative">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenCardMenuId((prev) =>
                              prev === note.id ? null : note.id
                            );
                          }}
                          className={`w-8 h-8 rounded-full border flex items-center justify-center transition-colors ${
                            openCardMenuId === note.id ||
                            isEditing ||
                            isCardFieldSettingsOpen ||
                            hasCardOverride
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-500 dark:text-stone-300"
                          }`}
                          title="Opsi kartu (Atur Field, Edit, Hapus)"
                          aria-label="Opsi kartu"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {openCardMenuId === note.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-full mt-1.5 z-40 w-44 rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-xl p-1.5 text-xs space-y-0.5"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenCardMenuId(null);
                                setCardSettingsNoteId((prev) =>
                                  prev === note.id ? null : note.id
                                );
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <Columns3 className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                              <span>Atur Field</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenCardMenuId(null);
                                if (isEditing) setEditingNoteId(null);
                                else startEdit(note);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                              <span>{isEditing ? "Tutup Edit" : "Edit Kartu"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenCardMenuId(null);
                                const parsed = parseFieldsJson(note.fieldsJson);
                                const label =
                                  parsed[note.noteType.frontField] || "Kartu";
                                setMoveNoteTarget({
                                  id: note.id,
                                  label,
                                  deckId: note.deck?.id ?? params.id,
                                });
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                            >
                              <FolderInput className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                              <span>Pindah ke Deck</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenCardMenuId(null);
                                handleDeleteNote(note.id);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Hapus Kartu</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {(() => {
                        const dueInfo = formatDueStatus(note.cards[0]);
                        const pillStyle = dueInfo.isDueNow
                          ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                          : badge.style;
                        const scheduleLabel = dueInfo.isDueNow
                          ? "Jatuh tempo"
                          : dueInfo.shortLabel === "Ditunda"
                            ? "Ditunda"
                            : dueInfo.shortLabel === "Besok"
                              ? "Besok"
                              : dueInfo.shortLabel
                                ? `Dalam ${dueInfo.shortLabel}`
                                : null;
                        return (
                          <span
                            title={`${badge.label}${scheduleLabel ? ` · ${scheduleLabel}` : ""}`}
                            aria-label={`${badge.label}${scheduleLabel ? `, ${scheduleLabel}` : ""}`}
                            className={`ml-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold tabular-nums ${pillStyle}`}
                          >
                            <span className="w-2 h-2 rounded-full bg-current opacity-60" />
                            <span>
                              {scheduleLabel
                                ? `${badge.label} · ${scheduleLabel}`
                                : badge.label}
                            </span>
                          </span>
                        );
                      })()}
                      {masteryScore > 0 && (
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums ${
                            isMastered
                              ? "bg-amber-400/20 text-amber-700 dark:text-amber-300"
                              : "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                          }`}
                          title={`Stage ${masteryStage}/3`}
                        >
                          {isMastered ? "Lulus Sistem" : `${masteryScore}%`}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Per-Card Front/Back Field Override Strip */}
                  {isCardFieldSettingsOpen && (
                    <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/70 border border-stone-200/80 dark:border-stone-800 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-200">
                          Pengaturan Field Kartu Ini (Override)
                        </span>
                        <div className="flex items-center gap-2">
                          {hasCardOverride && (
                            <button
                              type="button"
                              onClick={() => clearCardFieldLayout(note.id)}
                              className="text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline"
                            >
                              Ikuti Pengaturan Deck
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setCardSettingsNoteId(null)}
                            className="text-[11px] text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
                          >
                            Tutup
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {allDefs.map((def) => {
                          const effective =
                            cardOverride?.[def.key] ??
                            deckFieldLayout[def.key] ??
                            getOptimalDefaultPlacement(
                              def.key,
                              note.noteType.frontField,
                              note.noteType.backField
                            );
                          return (
                            <div
                              key={def.key}
                              className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 px-2.5 py-1.5"
                            >
                              <span className="text-[11px] font-medium text-stone-700 dark:text-stone-200 truncate">
                                {def.label}
                              </span>
                              <div className="inline-flex items-center rounded-md bg-stone-200/70 dark:bg-stone-800 p-0.5 shrink-0">
                                {(
                                  [
                                    { id: "front", label: "Depan" },
                                    { id: "back", label: "Belakang" },
                                    { id: "hide", label: "Sembunyi" },
                                  ] as { id: FieldPlacement; label: string }[]
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() =>
                                      updateCardFieldPlacement(
                                        note.id,
                                        def.key,
                                        opt.id
                                      )
                                    }
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                                      effective === opt.id
                                        ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                                        : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Body: Either Inline Edit Form or Knowt 2-Column Split */}
                  {isEditing ? (
                    <form
                      onSubmit={(e) => handleSaveEdit(e, note.id)}
                      className="space-y-3.5 pt-3 border-t border-[var(--border)]"
                    >
                      <div className="grid sm:grid-cols-2 gap-3">
                        {editMergedDefs.map((d) => (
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
                                  setEditFields((prev) => ({
                                    ...prev,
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
                                  setEditFields((prev) => ({
                                    ...prev,
                                    [d.key]: e.target.value,
                                  }))
                                }
                                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/55 px-3.5 py-2 text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-colors"
                              />
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Quick add custom field directly to this card */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={newEditFieldName}
                          onChange={(e) => setNewEditFieldName(e.target.value)}
                          placeholder="Tambah field tambahan pada kartu ini (mis. mnemonic)..."
                          className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/40 px-3 py-1.5 text-xs text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                        />
                        <button
                          type="button"
                          disabled={!newEditFieldName.trim()}
                          onClick={() => {
                            const key = newEditFieldName
                              .trim()
                              .toLowerCase()
                              .replace(/[^a-z0-9_]+/g, "_")
                              .replace(/^_+|_+$/g, "");
                            if (!key) return;
                            setEditFields((prev) => ({
                              ...prev,
                              [key]: prev[key] ?? " ",
                            }));
                            setNewEditFieldName("");
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border)] text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-muted)] disabled:opacity-40 transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Tambah Field
                        </button>
                      </div>

                      <div className="pt-1">
                        <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1.5">
                          Tag (pisahkan dengan koma)
                        </label>
                        <input
                          type="text"
                          value={editTags}
                          onChange={(e) => setEditTags(e.target.value)}
                          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/55 px-3.5 py-2 text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] transition-colors"
                        />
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
                          {savingEdit ? "Menyimpan..." : "Simpan Perubahan"}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="grid sm:grid-cols-12 gap-4 items-start pt-1">
                      {/* Left Column: Customizable Front Fields */}
                      <div className="sm:col-span-4 sm:border-r sm:border-stone-200/80 sm:dark:border-stone-800 sm:pr-4 space-y-2">
                        {frontDefs
                          .filter(
                            (d) =>
                              d.key !== "partOfSpeech" && d.key !== "jlptLevel"
                          )
                          .map((d) => renderFieldItem(d, "front"))}
                        {frontDefs.some(
                          (d) =>
                            d.key === "partOfSpeech" || d.key === "jlptLevel"
                        ) && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {frontDefs
                              .filter(
                                (d) =>
                                  d.key === "partOfSpeech" ||
                                  d.key === "jlptLevel"
                              )
                              .map((d) => renderFieldItem(d, "front"))}
                          </div>
                        )}
                      </div>

                      {/* Right Column: Customizable Back Fields */}
                      <div className="sm:col-span-8 space-y-2.5 text-sm">
                        {backDefs
                          .filter((d) => {
                            if (!compactView) return true;
                            const explicitOverride =
                              cardOverride?.[d.key] ?? deckFieldLayout[d.key];
                            if (explicitOverride === "back") return true;
                            return !DETAIL_LONG_KEYS.has(d.key);
                          })
                          .map((d) => renderFieldItem(d, "back"))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
              </div>

              {/* Pagination & Card Display Controls */}
              {selectedIds.length === 0 && (
                <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl rounded-2xl bg-white/95 dark:bg-[#18181B]/95 backdrop-blur-md border border-stone-200 dark:border-stone-700 shadow-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 sm:gap-3 text-xs tabular-nums">
                  <div className="flex items-center gap-2">
                    {totalTermPages > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={safeTermPage === 0}
                          onClick={() => {
                            setTermPage((p) => Math.max(0, p - 1));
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
                              setPageInput(String(safeTermPage + 1));
                              return;
                            }
                            const nextIdx =
                              Math.max(1, Math.min(totalTermPages, parsed)) - 1;
                            setPageInput(String(nextIdx + 1));
                            if (nextIdx !== safeTermPage) {
                              setTermPage(nextIdx);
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
                                setPageInput(String(safeTermPage + 1));
                                return;
                              }
                              const nextIdx =
                                Math.max(1, Math.min(totalTermPages, parsed)) -
                                1;
                              setPageInput(String(nextIdx + 1));
                              if (nextIdx !== safeTermPage) {
                                setTermPage(nextIdx);
                                window.scrollTo({
                                  top: 0,
                                  behavior: "smooth",
                                });
                              }
                            }}
                            className="w-12 px-2 py-1 rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-stone-700 text-center font-semibold text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <span className="font-semibold text-stone-600 dark:text-stone-300">
                            / {totalTermPages}
                          </span>
                        </form>

                        <button
                          type="button"
                          disabled={safeTermPage >= totalTermPages - 1}
                          onClick={() => {
                            setTermPage((p) =>
                              Math.min(totalTermPages - 1, p + 1)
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
                      {(termPageStart + 1).toLocaleString("id-ID")}–
                      {Math.min(
                        termPageStart + termsPerPage,
                        totalFilteredCount
                      ).toLocaleString("id-ID")}
                      {" / "}
                      {totalFilteredCount.toLocaleString("id-ID")}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 ml-auto">
                    {/* Cards per page control */}
                    <div
                      className="inline-flex items-center rounded-xl bg-stone-100 dark:bg-zinc-800 p-0.5"
                      title="Jumlah kartu per halaman"
                    >
                      {([25, 50, 100] as const).map((size) => (
                        <button
                          key={size}
                          type="button"
                          onClick={() => handlePageSizeChange(size)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                            termsPerPage === size
                              ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-2xs"
                              : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
                          }`}
                        >
                          {size}
                        </button>
                      ))}
                    </div>

                    {/* Compact / Full card display toggle */}
                    <button
                      type="button"
                      onClick={toggleCompactView}
                      title={
                        compactView
                          ? "Tampilkan detail lengkap kartu"
                          : "Tampilkan mode ringkas kartu"
                      }
                      aria-label="Ubah tampilan kartu"
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-medium transition-colors ${
                        compactView
                          ? "bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:border-indigo-500/30 dark:text-indigo-300 dark:hover:bg-indigo-500/25"
                          : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                      }`}
                    >
                      <LayoutList className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">
                        {compactView ? "Ringkas" : "Lengkap"}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </>
          );
        })()}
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
              title="Batal pilih"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="flex-1 min-w-0">
              <DeckSelect
                decks={allDecks}
                value={bulkTargetDeckId}
                onChange={setBulkTargetDeckId}
                placeholder="Pilih deck / subdeck tujuan..."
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
              onClick={() => runBulkAction("star")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 dark:text-amber-300 text-xs font-medium"
            >
              <Star className="w-3.5 h-3.5 fill-current" />
              Bintangi
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => runBulkAction("unstar")}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-xs font-medium"
            >
              Lepas Bintang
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

      {(deck.subdecks?.length ?? 0) > 0 && (
        <StudyPickerModal
          open={showStudyPicker}
          onClose={() => setShowStudyPicker(false)}
          parentDeckId={deck.id}
          parentDeckName={deck.name}
          subdecks={deck.subdecks!}
        />
      )}

      {/* Right-Click Context Menu for Flashcard */}
      {contextMenu && (() => {
        const cmFields = parseFieldsJson(contextMenu.note.fieldsJson);
        const cmFront = cmFields[contextMenu.note.noteType.frontField] ?? "";
        const cmSuspended = Boolean(contextMenu.note.cards[0]?.suspended);
        return (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ top: contextMenu.y, left: contextMenu.x }}
            className="fixed z-50 w-56 rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-1.5 text-xs"
          >
            <div className="px-2.5 py-1.5 border-b border-stone-100 dark:border-stone-800 mb-1">
              <div className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                {stripFurigana(cmFront) || "Kartu"}
              </div>
              <div className="text-[10px] text-stone-400">
                Menu Cepat Kartu
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setProgressNoteId(contextMenu.note.id);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors"
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span>Lihat Kemajuan Progress</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const targetNote = contextMenu.note;
                setContextMenu(null);
                void toggleStarNote(targetNote);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <Star
                className={`w-3.5 h-3.5 shrink-0 ${
                  contextMenu.note.starred
                    ? "text-amber-500 fill-amber-400"
                    : "text-stone-400"
                }`}
              />
              <span>
                {contextMenu.note.starred ? "Hapus Bintang" : "Bintangi Kartu"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                speakJapanese(cmFront);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5 shrink-0 text-stone-400" />
              <span>Dengarkan Pelafalan</span>
            </button>

            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(stripFurigana(cmFront));
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <Copy className="w-3.5 h-3.5 shrink-0 text-stone-400" />
              <span>Salin Kata / Pola</span>
            </button>

            <button
              type="button"
              onClick={() => {
                startEdit(contextMenu.note);
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5 shrink-0 text-stone-400" />
              <span>Edit Kartu</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const target = contextMenu.note;
                setContextMenu(null);
                const parsed = parseFieldsJson(target.fieldsJson);
                const label = parsed[target.noteType.frontField] || "Kartu";
                setMoveNoteTarget({
                  id: target.id,
                  label,
                  deckId: target.deck?.id ?? params.id,
                });
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <FolderInput className="w-3.5 h-3.5 shrink-0 text-stone-400" />
              <span>Pindah ke Deck</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                const targetId = contextMenu.note.id;
                setContextMenu(null);
                await fetch("/api/notes/bulk", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    noteIds: [targetId],
                    action: cmSuspended ? "unsuspend" : "suspend",
                  }),
                });
                await loadDeck();
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            >
              {cmSuspended ? (
                <PlayCircle className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
              ) : (
                <PauseCircle className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              )}
              <span>{cmSuspended ? "Aktifkan Kembali" : "Jeda (Suspend)"}</span>
            </button>

            <div className="my-1 border-t border-stone-100 dark:border-stone-800" />

            <button
              type="button"
              onClick={() => {
                const targetId = contextMenu.note.id;
                setContextMenu(null);
                handleDeleteNote(targetId);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Hapus Kartu</span>
            </button>
          </div>
        );
      })()}

      <CardProgressModal
        noteId={progressNoteId}
        onClose={() => setProgressNoteId(null)}
      />

      {/* Scroll to Top Button (next to global FloatingAddButton, Deck View only) */}
      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          title="Kembali ke atas"
          aria-label="Kembali ke atas"
          className="fixed right-20 bottom-24 md:bottom-6 z-30 w-12 h-12 rounded-full bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 shadow-lg flex items-center justify-center hover:bg-stone-100 dark:hover:bg-zinc-800 hover:scale-105 active:scale-95 transition-all"
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      )}

      {/* Deck Settings Modal */}
      {showLimitModal && (
        <div
          onClick={() => setShowLimitModal(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-100 dark:border-stone-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Settings className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                    Pengaturan Deck
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    Atur informasi dan batas review harian untuk{" "}
                    <strong>{deck.name}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLimitModal(false)}
                aria-label="Tutup pengaturan deck"
                className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {limitError && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                {limitError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = limitInput.trim();
                if (!trimmed) {
                  void saveDeckSettings(null);
                  return;
                }
                const num = Math.max(
                  1,
                  Math.min(5000, Math.round(Number(trimmed)))
                );
                void saveDeckSettings(Number.isNaN(num) ? null : num);
              }}
              className="space-y-4"
            >
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    Nama Deck
                  </label>
                  <input
                    type="text"
                    required
                    value={deckNameInput}
                    onChange={(e) => setDeckNameInput(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-stone-700 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    Deskripsi
                  </label>
                  <input
                    type="text"
                    value={deckDescInput}
                    onChange={(e) => setDeckDescInput(e.target.value)}
                    placeholder="Opsional..."
                    className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-stone-700 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    Kategori
                  </label>
                  <ModernSelect
                    hideEmptyOption
                    value={deckCategoryInput}
                    onChange={setDeckCategoryInput}
                    options={[
                      { value: "mixed", label: "Campuran (Mixed)" },
                      { value: "kotoba", label: "Kotoba (Kosakata)" },
                      { value: "bunpou", label: "Bunpou (Tata Bahasa)" },
                    ]}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    Lokasi / Deck Induk
                  </label>
                  <DeckSelect
                    decks={validParentDecks}
                    value={deckParentInput}
                    onChange={setDeckParentInput}
                    allowRootOption
                    rootLabel="Deck Utama (Tanpa Induk)"
                    placeholder="Pilih lokasi deck..."
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-stone-100 dark:border-stone-800 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-stone-900 dark:text-stone-100">
                    Batas Maksimal Review / Hari
                  </span>
                  <span className="text-stone-500 dark:text-stone-400 tabular-nums">
                    Hari ini: {reviewedTodayCount} / {effectiveDailyLimit}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  {[10, 20, 30, 50, 100].map((preset) => {
                    const active = limitInput === String(preset);
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setLimitInput(String(preset))}
                        className={`py-2 rounded-xl border text-xs font-semibold tabular-nums transition-colors ${
                          active
                            ? "bg-indigo-600 border-indigo-600 text-white"
                            : "border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    Custom Batas Review (kosongkan = ikuti batas global)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={5000}
                      value={limitInput}
                      onChange={(e) => setLimitInput(e.target.value)}
                      placeholder={`Global (${effectiveDailyLimit})`}
                      className="flex-1 px-3.5 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-stone-700 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    {limitInput && (
                      <button
                        type="button"
                        onClick={() => setLimitInput("")}
                        className="px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 shrink-0"
                      >
                        Reset ke Global
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setShowLimitModal(false)}
                  className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingLimit}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
                >
                  {savingLimit ? "Menyimpan..." : "Simpan Pengaturan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <DeckRenameModal
        deck={renameTarget}
        onClose={() => setRenameTarget(null)}
        onSuccess={() => loadDeck()}
      />

      <DeckMoveModal
        deck={moveTarget}
        decks={allDecks}
        onClose={() => setMoveTarget(null)}
        onSuccess={() => loadDeck()}
      />

      <NoteMoveModal
        note={moveNoteTarget}
        decks={allDecks}
        onClose={() => setMoveNoteTarget(null)}
        onSuccess={() => loadDeck()}
      />
    </div>
  );
}
