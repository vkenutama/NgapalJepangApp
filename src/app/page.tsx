"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  CornerDownRight,
  FileText,
  Flame,
  FolderInput,
  FolderPlus,
  GraduationCap,
  Layers,
  History,
  MoreVertical,
  Package,
  Pencil,
  Pin,
  Play,
  Plus,
  Search,
  Settings,
  X,
  Sparkles,
  Target,
  Trash2,
  Type,
  Zap,
} from "lucide-react";

import { useConfirm } from "@/components/ConfirmDialogProvider";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { getTypeAppearance } from "@/components/TypeIcon";
import { matchesSearchQuery } from "@/lib/search";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { DeckMoveModal, DeckRenameModal } from "@/components/DeckActionModals";
import { DeckSelect } from "@/components/DeckSelect";
import {
  StudyPickerModal,
  type StudyPickerDeck,
} from "@/components/StudyPickerModal";
import { StudyModeWheelModal } from "@/components/StudyModeWheelModal";

interface DeckSummary {
  id: string;
  name: string;
  description: string | null;
  category: string;
  parentId: string | null;
  sortOrder?: number;
  pinned?: boolean;
  subdeckCount: number;
  noteCount: number;
  cardCount: number;
  newCount: number;
  dueCount: number;
  pendingDueCount: number;
  reviewDueCount: number;
  learningCount: number;
  studiedCount: number;
  masteredCount: number;
  createdAt: string;
  updatedAt: string;
}

const PINNED_ORDER_KEY = "ngapal:collection-pinned-order";
const DECK_SORT_KEY = "ngapal:collection-sort";
const PIN_DRAG_THRESHOLD = 6;
const PIN_TOUCH_HOLD_MS = 350;
const COLLECTION_SKELETON = "bg-[var(--border)] motion-safe:animate-pulse";
const PIN_DRAG_EXCLUDED_TARGETS = "button, a:not([data-deck-title]), input, select, textarea";
const deckNameCollator = new Intl.Collator("id", { numeric: true, sensitivity: "base" });

const deckSortOptions = [
  { value: "created", label: "Tanggal dibuat", Icon: Calendar, compare: (a: DeckSummary, b: DeckSummary) => a.createdAt.localeCompare(b.createdAt) },
  { value: "updated", label: "Terakhir diperbarui", Icon: History, compare: (a: DeckSummary, b: DeckSummary) => a.updatedAt.localeCompare(b.updatedAt) },
  { value: "name", label: "Nama", Icon: Type, compare: (a: DeckSummary, b: DeckSummary) => deckNameCollator.compare(a.name, b.name) },
  { value: "cards", label: "Jumlah kartu", Icon: Layers, compare: (a: DeckSummary, b: DeckSummary) => a.cardCount - b.cardCount },
] as const;

type DeckSortField = (typeof deckSortOptions)[number]["value"];
type DeckSort = { field: DeckSortField; direction: "asc" | "desc" };

const previousDeckSort: Partial<Record<string, string>> = {
  oldest: "created:asc",
  newest: "created:desc",
  updated: "updated:desc",
  "name-asc": "name:asc",
  "name-desc": "name:desc",
  cards: "cards:desc",
};

function readDeckSort(saved: string): DeckSort | undefined {
  const [field, direction] = (Object.hasOwn(previousDeckSort, saved) ? previousDeckSort[saved] ?? saved : saved).split(":");
  const option = deckSortOptions.find((item) => item.value === field);
  if (option && (direction === "asc" || direction === "desc")) {
    return { field: option.value, direction };
  }
}

interface PinDrag {
  card: HTMLDivElement;
  pointerId: number;
  startX: number;
  startY: number;
  active: boolean;
  holdTimer: number;
}

type DeckAction = "pin" | "delete";

function matchesDeckSearch(deck: DeckSummary, query: string) {
  return matchesSearchQuery(query, deck.name, deck.description);
}

function DeckQueueBadges({ deck }: { deck: DeckSummary }) {
  if (deck.pendingDueCount === 0 && deck.newCount === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1.5 tabular-nums">
      {deck.dueCount > 0 && (
        <span
          title={`${deck.reviewDueCount} jatuh tempo, ${deck.learningCount} perlu latihan ulang`}
          aria-label={`${deck.dueCount} kartu perlu direview hari ini`}
          className="inline-flex items-center gap-1 rounded-full bg-rose-700 px-2.5 py-1 text-xs font-bold text-white dark:bg-rose-400 dark:text-rose-950"
        >
          <Clock className="size-3" aria-hidden="true" />
          {deck.dueCount}
        </span>
      )}
      {deck.newCount > 0 && (
        <span
          title={`${deck.newCount} kartu baru`}
          aria-label={`${deck.newCount} kartu baru siap dipelajari`}
          className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-200"
        >
          <Sparkles className="size-3" aria-hidden="true" />
          {deck.newCount}
        </span>
      )}
    </div>
  );
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Baru saja";
  if (mins < 60) return `${mins} menit lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = Math.floor(hours / 24);
  return `${days} hari lalu`;
}

export default function DashboardPage() {
  const router = useRouter();
  const confirmDialog = useConfirm();
  const [decks, setDecks] = useState<DeckSummary[]>([]);
  const [totalCards, setTotalCards] = useState<number | null>(null);
  const [todayReviews, setTodayReviews] = useState(0);
  const [dayStreak, setDayStreak] = useState(0);
  const [retention, setRetention] = useState(0.92);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebouncedValue(searchQuery);
  const [deckSort, setDeckSort] = useState<DeckSort>({ field: "created", direction: "asc" });
  const [sortOpen, setSortOpen] = useState(false);
  const sortTrigger = useRef<HTMLButtonElement>(null);
  const sortControl = useRef<HTMLDivElement>(null);
  const [pinnedOrder, setPinnedOrder] = useState<string[]>([]);
  const [draggedSubdeckId, setDraggedSubdeckId] = useState<string | null>(null);
  const [draggedPinId, setDraggedPinId] = useState<string | null>(null);
  const [dropPinId, setDropPinId] = useState<string | null>(null);
  const [pinStatus, setPinStatus] = useState("");
  const [pinOrderSaveFailed, setPinOrderSaveFailed] = useState(false);
  const pinDrag = useRef<PinDrag | null>(null);
  const cancelTouchPinDrag = useRef<(() => void) | null>(null);
  const suppressPinClick = useRef(false);
  const pendingDeckActions = useRef(new Set<string>());
  const [deckActions, setDeckActions] = useState<Partial<Record<string, { action: DeckAction; failed: boolean }>>>({});
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [pickerDeck, setPickerDeck] = useState<DeckSummary | null>(null);
  const [modeWheelDeck, setModeWheelDeck] = useState<DeckSummary | null>(null);
  const [settingsDeck, setSettingsDeck] = useState<DeckSummary | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [dailyLimitInput, setDailyLimitInput] = useState("");
  const [maximumIntervalInput, setMaximumIntervalInput] = useState("");
  const [renameTarget, setRenameTarget] = useState<DeckSummary | null>(null);
  const [moveTarget, setMoveTarget] = useState<DeckSummary | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newCat, setNewCat] = useState<"mixed" | "bunpou" | "kotoba">("mixed");
  const [newParentId, setNewParentId] = useState<string>("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/decks");
      const data = await res.json();
      if (!res.ok || !Array.isArray(data?.decks)) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "Gagal memuat data deck."
        );
      }
      setDecks(data.decks);
      setTotalCards(data.totalCards ?? null);
      setTodayReviews(data.todayReviews ?? 0);
      setDayStreak(data.dayStreak ?? 0);
      if (data.settings?.requestRetention) {
        setRetention(data.settings.requestRetention);
      }
    } catch {
      setLoadError("Tidak bisa memuat deck. Periksa koneksi lalu coba lagi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => {
      try {
        const savedSort = localStorage.getItem(DECK_SORT_KEY);
        const sort = savedSort ? readDeckSort(savedSort) : undefined;
        if (sort) setDeckSort(sort);
        const savedOrder: unknown = JSON.parse(localStorage.getItem(PINNED_ORDER_KEY) ?? "[]");
        if (Array.isArray(savedOrder) && savedOrder.every((id) => typeof id === "string")) {
          setPinnedOrder(savedOrder);
        }
      } catch {}
      return loadData();
    });
    const onAdded = () => {
      setLoadError(null);
      setLoading(true);
      void loadData();
    };
    window.addEventListener("ngapal:note-added", onAdded);
    return () => window.removeEventListener("ngapal:note-added", onAdded);
  }, [loadData]);

  useEffect(() => () => cancelTouchPinDrag.current?.(), []);

  useEffect(() => {
    if (!sortOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!sortControl.current?.contains(event.target as Node)) setSortOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [sortOpen]);

  // Close dropdown menu when clicking outside
  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [openMenuId]);

  async function handleCreateDeck(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/decks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName,
          category: newCat,
          parentId: newParentId || null,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setCreateError(data.error || "Deck belum tersimpan. Coba lagi.");
        return;
      }
      setNewName("");
      setNewParentId("");
      setShowCreate(false);
      setLoadError(null);
      await loadData();
    } catch {
      setCreateError("Tidak dapat terhubung ke server.");
    } finally {
      setCreating(false);
    }
  }

  const rootDecks = useMemo(
    () => decks.filter((d) => !d.parentId),
    [decks]
  );

  const sortedDecks = useMemo(() => {
    const sort = deckSortOptions.find((option) => option.value === deckSort.field);
    const direction = deckSort.direction === "asc" ? 1 : -1;
    return sort ? [...decks].sort((a, b) => direction * sort.compare(a, b)) : decks;
  }, [decks, deckSort]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, DeckSummary[]>();
    for (const deck of sortedDecks) {
      if (!deck.parentId) continue;
      const siblings = map.get(deck.parentId) ?? [];
      siblings.push(deck);
      map.set(deck.parentId, siblings);
    }
    for (const [parentId, siblings] of map) {
      map.set(parentId, [...siblings].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name)));
    }
    return map;
  }, [sortedDecks]);

  function reorderSubdeck(parentId: string, sourceId: string, targetId: string) {
    if (sourceId === targetId) return;
    const siblings = childrenByParent.get(parentId) ?? [];
    const ids = siblings.map((item) => item.id);
    const from = ids.indexOf(sourceId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    setDecks((current) => current.map((deck) => {
      const position = ids.indexOf(deck.id);
      return deck.parentId === parentId && position >= 0 ? { ...deck, sortOrder: position } : deck;
    }));
    void fetch(`/api/decks/${parentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subdeckOrder: ids }),
    }).then((res) => {
      if (!res.ok) throw new Error("Gagal menyimpan urutan subdeck.");
    }).catch(() => {
      setLoadError("Urutan subdeck belum tersimpan. Muat ulang data lalu coba lagi.");
      void loadData();
    });
  }

  const normalizedSearch = debouncedSearchQuery.trim().toLowerCase();
  const filteredDecks = useMemo(
    () => sortedDecks.filter((deck) => normalizedSearch
      ? matchesDeckSearch(deck, normalizedSearch)
      : !deck.parentId),
    [sortedDecks, normalizedSearch]
  );

  const allPinnedDecks = useMemo(() => {
    const positions = new Map(pinnedOrder.map((id, index) => [id, index]));
    return decks.filter((d) => d.pinned).sort(
      (a, b) => (positions.get(a.id) ?? pinnedOrder.length) - (positions.get(b.id) ?? pinnedOrder.length)
    );
  }, [decks, pinnedOrder]);

  const pinnedDecks = useMemo(
    () => allPinnedDecks.filter((deck) => matchesDeckSearch(deck, normalizedSearch)),
    [allPinnedDecks, normalizedSearch]
  );

  function changeDeckSort(next: DeckSort) {
    setDeckSort(next);
    try {
      localStorage.setItem(DECK_SORT_KEY, `${next.field}:${next.direction}`);
    } catch {}
  }

  function movePinnedDeck(id: string, targetId: string) {
    const from = pinnedDecks.findIndex((deck) => deck.id === id);
    const to = pinnedDecks.findIndex((deck) => deck.id === targetId);
    if (from < 0 || to < 0 || from === to) return;

    const visibleOrder = pinnedDecks.map((deck) => deck.id);
    const visibleIds = new Set(visibleOrder);
    visibleOrder.splice(from, 1);
    visibleOrder.splice(to, 0, id);
    let visibleIndex = 0;
    const order = allPinnedDecks.map((deck) =>
      visibleIds.has(deck.id) ? visibleOrder[visibleIndex++] : deck.id
    );
    setPinnedOrder(order);
    setPinStatus(`${pinnedDecks[from].name} dipindah ke posisi ${order.indexOf(id) + 1}.`);
    savePinnedOrder(order);
  }

  function savePinnedOrder(order: string[]) {
    try {
      localStorage.setItem(PINNED_ORDER_KEY, JSON.stringify(order));
      setPinOrderSaveFailed(false);
    } catch {
      setPinOrderSaveFailed(true);
    }
  }

  function getPinDropTarget(point: { clientX: number; clientY: number }, sourceId: string) {
    for (const element of document.elementsFromPoint(point.clientX, point.clientY)) {
      const id = element.closest<HTMLElement>("[data-pinned-deck-id]")?.dataset.pinnedDeckId;
      if (id && id !== sourceId) return id;
    }
    return null;
  }

  function movePinPreview(
    card: HTMLDivElement,
    id: string,
    point: { clientX: number; clientY: number },
    x: number,
    y: number
  ) {
    setDropPinId(getPinDropTarget(point, id));
    card.style.translate = `${x}px ${y}px`;
  }

  function resetPinPreview(card: HTMLDivElement) {
    card.style.removeProperty("translate");
    setDraggedPinId(null);
    setDropPinId(null);
  }

  function clearPinDrag(pointerId: number) {
    const drag = pinDrag.current;
    if (drag?.pointerId !== pointerId) return;
    pinDrag.current = null;
    window.clearTimeout(drag.holdTimer);
    if (drag.card.hasPointerCapture(pointerId)) drag.card.releasePointerCapture(pointerId);
    resetPinPreview(drag.card);
  }

  function startPinDrag(event: React.PointerEvent<HTMLDivElement>, id: string) {
    if (event.pointerType === "touch" || !event.isPrimary || event.button !== 0) return;
    if (pinDrag.current?.card.isConnected || cancelTouchPinDrag.current) return;
    suppressPinClick.current = false;
    if ((event.target as Element).closest(PIN_DRAG_EXCLUDED_TARGETS)) return;
    const drag: PinDrag = {
      card: event.currentTarget,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      holdTimer: 0,
    };
    drag.holdTimer = window.setTimeout(() => {
      if (pinDrag.current !== drag || !drag.card.isConnected) return;
      drag.card.setPointerCapture(drag.pointerId);
      drag.active = true;
      suppressPinClick.current = true;
      setDraggedPinId(id);
    }, PIN_TOUCH_HOLD_MS);
    pinDrag.current = drag;
  }

  function updatePinDrag(event: React.PointerEvent<HTMLDivElement>, id: string) {
    const drag = pinDrag.current;
    if (drag?.pointerId !== event.pointerId) return;
    const x = event.clientX - drag.startX;
    const y = event.clientY - drag.startY;
    if (!drag.active) {
      if (Math.hypot(x, y) >= PIN_DRAG_THRESHOLD) clearPinDrag(event.pointerId);
      return;
    }

    movePinPreview(drag.card, id, event, x, y);
  }

  function startTouchPinDrag(event: React.TouchEvent<HTMLDivElement>, id: string) {
    if (event.touches.length !== 1 || pinDrag.current?.card.isConnected || cancelTouchPinDrag.current) return;
    suppressPinClick.current = false;
    if ((event.target as Element).closest(PIN_DRAG_EXCLUDED_TARGETS)) return;

    const card = event.currentTarget;
    const start = event.touches[0];
    const listeners = new AbortController();
    let active = false;
    const timer = window.setTimeout(() => {
      if (!card.isConnected) {
        cleanup();
        return;
      }
      active = true;
      suppressPinClick.current = true;
      setDraggedPinId(id);
    }, PIN_TOUCH_HOLD_MS);

    function cleanup() {
      window.clearTimeout(timer);
      listeners.abort();
      cancelTouchPinDrag.current = null;
      if (active) resetPinPreview(card);
    }

    function onMove(e: TouchEvent) {
      const point = Array.from(e.touches).find((touch) => touch.identifier === start.identifier);
      if (!point || e.touches.length !== 1 || !card.isConnected) {
        cleanup();
        return;
      }
      const x = point.clientX - start.clientX;
      const y = point.clientY - start.clientY;
      if (!active) {
        if (Math.hypot(x, y) >= PIN_DRAG_THRESHOLD) cleanup();
        return;
      }
      // The browser owns scroll and zoom until a single-finger hold activates drag.
      if (!e.cancelable) {
        cleanup();
        return;
      }
      e.preventDefault();
      movePinPreview(card, id, point, x, y);
    }

    function onEnd(e: TouchEvent) {
      const point = Array.from(e.changedTouches).find((touch) => touch.identifier === start.identifier);
      if (!point) return;
      if (active && card.isConnected) {
        if (e.cancelable) e.preventDefault();
        const target = getPinDropTarget(point, id);
        if (target) movePinnedDeck(id, target);
      }
      cleanup();
    }

    const options = { capture: true, signal: listeners.signal };
    cancelTouchPinDrag.current = cleanup;
    window.addEventListener("touchmove", onMove, { ...options, passive: false });
    window.addEventListener("touchend", onEnd, { ...options, passive: false });
    window.addEventListener("touchcancel", cleanup, options);
    window.addEventListener("touchstart", (e) => {
      if (e.touches.length > 1) cleanup();
    }, options);
  }

  const reviewDecks = useMemo(
    () =>
      filteredDecks.filter((d) => !d.pinned && d.pendingDueCount > 0),
    [filteredDecks]
  );

  const newDecks = useMemo(
    () => filteredDecks.filter((d) => !d.pinned && d.pendingDueCount === 0 && d.newCount > 0),
    [filteredDecks]
  );

  const regularDecks = useMemo(
    () =>
      filteredDecks.filter((d) => !d.pinned && d.pendingDueCount === 0 && d.newCount === 0),
    [filteredDecks]
  );
  const hasVisibleDecks = pinnedDecks.length > 0 || reviewDecks.length > 0 || newDecks.length > 0 || regularDecks.length > 0;

  async function handleDeleteDeck(deck: DeckSummary) {
    if (pendingDeckActions.current.has(deck.id)) return;
    const ok = await confirmDialog({
      title: `Hapus deck "${deck.name}"?`,
      message: `Deck ini memiliki ${deck.cardCount} kartu dan ${deck.subdeckCount} subdeck langsung. Semua data di dalamnya akan ikut terhapus permanen.`,
      confirmLabel: "Hapus Deck",
      variant: "danger",
    });
    if (!ok) return;
    await runDeckAction(deck.id, "delete", { method: "DELETE" }, async () => {
      const removed = new Set([deck.id]);
      const parents = [deck.id];
      while (parents.length > 0) {
        const parentId = parents.pop()!;
        for (const child of childrenByParent.get(parentId) ?? []) {
          if (removed.has(child.id)) continue;
          removed.add(child.id);
          parents.push(child.id);
        }
      }
      setDecks((prev) => prev.filter((item) => !removed.has(item.id)));
      setLoadError(null);
      await loadData();
    });
  }

  async function runDeckAction(
    id: string,
    action: DeckAction,
    request: RequestInit,
    onSuccess: () => void | Promise<void>
  ) {
    if (pendingDeckActions.current.has(id)) return;
    pendingDeckActions.current.add(id);
    setDeckActions((prev) => ({ ...prev, [id]: { action, failed: false } }));
    try {
      const response = await fetch(`/api/decks/${id}`, request);
      if (!response.ok) throw new Error("Deck update failed");
      await onSuccess();
      setDeckActions((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    } catch {
      setDeckActions((prev) => ({ ...prev, [id]: { action, failed: true } }));
    } finally {
      pendingDeckActions.current.delete(id);
    }
  }

  function renderDeckActionError(deck: DeckSummary) {
    const status = deckActions[deck.id];
    if (!status?.failed) return null;
    const message = status.action === "delete"
      ? "Deck belum berhasil dihapus."
      : deck.pinned ? "Sematan belum berhasil dilepas." : "Deck belum berhasil disematkan.";
    return (
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-rose-700 dark:text-rose-300">
        <span role="alert">{message}</span>
        <button
          type="button"
          className="min-h-8 font-semibold underline underline-offset-4"
          onClick={(event) => {
            event.stopPropagation();
            void (status.action === "delete" ? handleDeleteDeck(deck) : togglePinDeck(deck));
          }}
        >
          Coba lagi
        </button>
      </div>
    );
  }

  function renderDeckMenuItems(deck: DeckSummary) {
    const pinnedIndex = pinnedDecks.findIndex((item) => item.id === deck.id);
    return (
      <>
        {pinnedIndex >= 0 && pinnedDecks.length > 1 && (
          <>
            {([-1, 1] as const).map((direction) => {
              const neighbor = pinnedDecks[pinnedIndex + direction];
              const Icon = direction === -1 ? ArrowUp : ArrowDown;
              return (
                <button
                  key={direction}
                  type="button"
                  disabled={!neighbor}
                  onClick={() => {
                    if (neighbor) movePinnedDeck(deck.id, neighbor.id);
                    setOpenMenuId(null);
                    const title = document.getElementById(`deck-title-${deck.id}`);
                    requestAnimationFrame(() => title?.focus({ preventScroll: true }));
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-[var(--surface-muted)] disabled:opacity-40"
                >
                  <Icon className="w-3.5 h-3.5 text-[var(--muted)]" />
                  {direction === -1 ? "Pindah ke atas" : "Pindah ke bawah"}
                </button>
              );
            })}
            <div className="my-1 border-t border-[var(--border)]" />
          </>
        )}
        <Link
          href={`/study/${deck.id}?mode=fsrs`}
          className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
        >
          <Play className="w-3.5 h-3.5 text-[var(--aizome)]" />
          Review Terjadwal
        </Link>
        <Link
          href={`/learn/${deck.id}`}
          className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
        >
          <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          Belajar Terpandu
        </Link>
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)] [&::-webkit-details-marker]:hidden">
            <Sparkles className="w-3.5 h-3.5 text-[var(--muted)]" />
            Mode belajar lain
            <ChevronRight className="ml-auto size-3.5 transition-transform group-open:rotate-90" />
          </summary>
          <div className="mx-2 mb-1 ml-4 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/70 py-1">
          <Link href={`/study/${deck.id}?mode=extra_ahead`} onClick={() => setOpenMenuId(null)} className="flex min-h-9 items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]">
            <Zap className="w-3.5 h-3.5 text-[var(--accent)]" />Review Lebih Awal
          </Link>
          <Link href={`/study/${deck.id}?mode=free`} onClick={() => setOpenMenuId(null)} className="flex min-h-9 items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]">
            <Sparkles className="w-3.5 h-3.5 text-[var(--matcha)]" />Latihan Bebas
          </Link>
          </div>
        </details>
        <div className="my-1 border-t border-[var(--border)]" />
        <button type="button" onClick={async () => {
          setOpenMenuId(null);
          setSettingsDeck(deck);
          setSettingsLoading(true);
          setSettingsError("");
          try {
            const res = await fetch(`/api/decks/${deck.id}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Gagal memuat pengaturan.");
            setDailyLimitInput(data.deck?.stats?.dailyReviewLimit == null ? "" : String(data.deck.stats.dailyReviewLimit));
            setMaximumIntervalInput(data.deck?.maximumInterval == null ? "" : String(data.deck.maximumInterval));
          } catch (error) {
            setSettingsError(error instanceof Error ? error.message : "Gagal memuat pengaturan.");
          } finally {
            setSettingsLoading(false);
          }
        }} className="flex min-h-9 w-full items-center gap-2 px-3 py-2 text-left hover:bg-[var(--surface-muted)]">
          <Settings className="w-3.5 h-3.5 shrink-0 text-[var(--muted)]" />Pengaturan Deck
        </button>
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)] [&::-webkit-details-marker]:hidden">
            <BookOpen className="w-3.5 h-3.5 text-[var(--muted)]" />
            Kelola kartu & deck
            <ChevronRight className="ml-auto size-3.5 transition-transform group-open:rotate-90" />
          </summary>
          <div className="mx-2 mb-1 ml-4 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/70 py-1">
          <Link
          href={`/quick-add?deckId=${deck.id}`}
          className="flex min-h-9 items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
        >
          <Plus className="w-3.5 h-3.5 text-[var(--muted)]" />
          Tambah Kartu
        </Link>
        <button
          type="button"
          onClick={() => {
            setOpenMenuId(null);
            setNewParentId(deck.id);
            setShowCreate(true);
          }}
          className="w-full flex min-h-9 items-center gap-2 px-3 py-2 text-left hover:bg-[var(--surface-muted)]"
        >
          <FolderPlus className="w-3.5 h-3.5 text-[var(--muted)]" />
          Buat Subdeck
        </button>
        <button
          type="button"
          onClick={() => {
            setOpenMenuId(null);
            setRenameTarget(deck);
          }}
          className="w-full flex min-h-9 items-center gap-2 px-3 py-2 text-left hover:bg-[var(--surface-muted)]"
        >
          <Pencil className="w-3.5 h-3.5 text-[var(--muted)]" />
          Ubah Nama
        </button>
        <button
          type="button"
          onClick={() => {
            setOpenMenuId(null);
            setMoveTarget(deck);
          }}
          className="w-full flex min-h-9 items-center gap-2 px-3 py-2 text-left hover:bg-[var(--surface-muted)]"
        >
          <FolderInput className="w-3.5 h-3.5 text-[var(--muted)]" />
          Pindah Deck
        </button>
          </div>
        </details>
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)] [&::-webkit-details-marker]:hidden">
            <Package className="w-3.5 h-3.5 text-[var(--muted)]" />
            Ekspor
            <ChevronRight className="ml-auto size-3.5 transition-transform group-open:rotate-90" />
          </summary>
        <div className="mx-2 mb-1 ml-4 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/70 py-1">
        <a
          href={`/api/export?format=apkg&deckId=${deck.id}&includeSubdecks=true`}
          onClick={() => setOpenMenuId(null)}
          className="flex min-h-9 items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
        >
          Export .apkg
        </a>
        <a
          href={`/api/export?format=txt&deckId=${deck.id}&includeSubdecks=true`}
          onClick={() => setOpenMenuId(null)}
          className="flex min-h-9 items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
        >
          <FileText className="w-3.5 h-3.5 text-[var(--muted)]" />
          Export .txt
        </a>
        </div>
        </details>
        <div className="my-1 border-t border-[var(--border)]" />
        <button
          type="button"
          disabled={deckActions[deck.id]?.failed === false}
          onClick={() => {
            setOpenMenuId(null);
            void handleDeleteDeck(deck);
          }}
          className="w-full flex items-center gap-2 px-3 py-2 text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Hapus Deck
        </button>
      </>
    );
  }

  async function togglePinDeck(deck: DeckSummary) {
    const nextPinned = !deck.pinned;
    await runDeckAction(
      deck.id,
      "pin",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned: nextPinned }),
      },
      () => setDecks((prev) =>
        prev.map((d) => (d.id === deck.id ? { ...d, pinned: nextPinned } : d))
      )
    );
  }

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function renderSubdeckRows(parentId: string, depth = 1): React.ReactNode {
    const kids = childrenByParent.get(parentId) ?? [];
    if (kids.length === 0) return null;

    return (
      <div className="@container mt-1 space-y-1 border-t border-[var(--border)] pt-2.5">
        {kids.map((sub) => {
          const subExpanded = Boolean(expandedIds[sub.id]);
          const hasGrandkids = (childrenByParent.get(sub.id)?.length ?? 0) > 0;

          return (
            <div key={sub.id} className="space-y-1">
              <div
                draggable
                onDragStart={(e) => {
                  e.stopPropagation();
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", sub.id);
                  setDraggedSubdeckId(sub.id);
                }}
                onDragEnd={() => setDraggedSubdeckId(null)}
                onDragOver={(e) => {
                  if (draggedSubdeckId && draggedSubdeckId !== sub.id) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const sourceId = e.dataTransfer.getData("text/plain") || draggedSubdeckId;
                  if (sourceId) reorderSubdeck(parentId, sourceId, sub.id);
                  setDraggedSubdeckId(null);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  router.push(`/decks/${sub.id}`);
                }}
                style={{ paddingLeft: `${Math.min(depth - 1, 3) * 8}px` }}
                className={`grid min-h-10 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg py-1.5 pr-1 hover:bg-[var(--surface-muted)]/60 transition-colors cursor-grab active:cursor-grabbing ${draggedSubdeckId === sub.id ? "opacity-45" : ""}`}
              >
                <div className="grid min-w-0 grid-cols-[1rem_minmax(0,1fr)] items-center gap-x-2 @min-[21rem]:grid-cols-[1rem_minmax(0,1fr)_auto]">
                  {hasGrandkids ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpand(sub.id);
                      }}
                      aria-expanded={subExpanded}
                      aria-label={subExpanded ? "Tutup subdeck" : "Buka subdeck"}
                      className="grid size-4 place-items-center rounded text-[var(--muted)] hover:bg-[var(--surface-muted)]"
                    >
                      <ChevronRight
                        className={`w-3.5 h-3.5 transition-transform ${
                          subExpanded ? "rotate-90" : ""
                        }`}
                      />
                    </button>
                  ) : (
                    <CornerDownRight className="size-3 justify-self-center text-[var(--muted)]" aria-hidden="true" />
                  )}
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="truncate text-xs font-medium" title={sub.name}>{sub.name}</span>
                    <span className="shrink-0 text-[10px] tabular-nums text-[var(--muted)]" title="Jumlah kartu">
                      {sub.cardCount}
                    </span>
                  </div>
                  {(sub.pendingDueCount > 0 || sub.newCount > 0) && (
                    <div className="col-start-2 mt-1 justify-self-start @min-[21rem]:col-start-3 @min-[21rem]:mt-0 @min-[21rem]:justify-self-end">
                      <DeckQueueBadges deck={sub} />
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={deckActions[sub.id]?.failed === false}
                    onClick={(e) => {
                      e.stopPropagation();
                      void togglePinDeck(sub);
                    }}
                    className={`w-7 h-7 rounded-full border flex items-center justify-center transition-colors ${
                      sub.pinned
                        ? "border-stone-300 text-stone-900 hover:bg-stone-100 dark:border-white/25 dark:text-white dark:hover:bg-white/10"
                        : "border-[var(--border)] hover:bg-[var(--surface-muted)] text-[var(--muted)] hover:text-[var(--foreground)]"
                    }`}
                    title={sub.pinned ? "Lepas pin subdeck" : "Pin subdeck"}
                    aria-label={sub.pinned ? "Lepas pin subdeck" : "Pin subdeck"}
                  >
                    <Pin
                      className={`w-3.5 h-3.5 ${
                        sub.pinned
                          ? "fill-current dark:drop-shadow-[0_0_6px_rgba(255,255,255,0.7)]"
                          : ""
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setModeWheelDeck(sub);
                    }}
                    className="flex size-7 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
                    title={sub.dueCount > 0 ? "Pilih mode review subdeck" : "Pilih mode belajar subdeck"}
                    aria-label={sub.dueCount > 0 ? `Pilih mode review ${sub.name}` : `Pilih mode belajar ${sub.name}`}
                  >
                    <GraduationCap className="size-3.5" aria-hidden="true" />
                  </button>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(openMenuId === sub.id ? null : sub.id);
                      }}
                      className="w-7 h-7 rounded-full border border-[var(--border)] hover:bg-[var(--surface-muted)] text-[var(--muted)] hover:text-[var(--foreground)] flex items-center justify-center transition-colors"
                      title="Opsi subdeck"
                      aria-label="Opsi subdeck"
                    aria-expanded={openMenuId === sub.id}
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>
                    {openMenuId === sub.id && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="deck-action-menu absolute left-0 top-full z-30 mt-2 w-44 rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1.5 text-xs shadow-lg"
                      >
                        {renderDeckMenuItems(sub)}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {renderDeckActionError(sub)}
              {subExpanded && renderSubdeckRows(sub.id, depth + 1)}
            </div>
          );
        })}
      </div>
    );
  }

  function renderDeckCard(deck: DeckSummary) {
    const menuOpen = openMenuId === deck.id;
    const isExpanded = Boolean(expandedIds[deck.id]);
    const hasSubdecks = (childrenByParent.get(deck.id)?.length ?? 0) > 0;
    const canReorder = Boolean(deck.pinned) && pinnedDecks.length > 1;
    const isDragging = draggedPinId === deck.id;

    const catMeta = getTypeAppearance(deck.category);
    const CatIcon = catMeta.Icon;

    return (
      <div
        key={deck.id}
        data-pinned-deck-id={canReorder ? deck.id : undefined}
        tabIndex={canReorder ? 0 : undefined}
        role={canReorder ? "group" : undefined}
        aria-labelledby={canReorder ? `deck-title-${deck.id}` : undefined}
        aria-describedby={canReorder ? "pinned-order-help" : undefined}
        onClickCapture={canReorder ? (e) => {
          if (!suppressPinClick.current || e.detail === 0) return;
          suppressPinClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        } : undefined}
        onClick={() => router.push(`/decks/${deck.id}`)}
        onTouchStart={canReorder ? (e) => startTouchPinDrag(e, deck.id) : undefined}
        onContextMenu={canReorder ? (e) => {
          if (cancelTouchPinDrag.current) e.preventDefault();
        } : undefined}
        onPointerDown={canReorder ? (e) => startPinDrag(e, deck.id) : undefined}
        onPointerMove={canReorder ? (e) => updatePinDrag(e, deck.id) : undefined}
        onPointerUp={canReorder ? (e) => {
          const drag = pinDrag.current;
          if (drag?.pointerId !== e.pointerId) return;
          if (drag.active) {
            const target = getPinDropTarget(e, deck.id);
            if (target) movePinnedDeck(deck.id, target);
          }
          clearPinDrag(e.pointerId);
        } : undefined}
        onPointerLeave={canReorder ? (e) => {
          if (!pinDrag.current?.active) clearPinDrag(e.pointerId);
        } : undefined}
        onPointerCancel={canReorder ? (e) => clearPinDrag(e.pointerId) : undefined}
        onLostPointerCapture={canReorder ? (e) => {
          if (e.target === e.currentTarget) clearPinDrag(e.pointerId);
        } : undefined}
        onKeyDown={canReorder ? (e) => {
          if (e.key === "Escape") {
            if (pinDrag.current) clearPinDrag(pinDrag.current.pointerId);
            cancelTouchPinDrag.current?.();
            setOpenMenuId(null);
            return;
          }
          if (e.target !== e.currentTarget || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
          e.preventDefault();
          const index = pinnedDecks.findIndex((item) => item.id === deck.id);
          const neighbor = pinnedDecks[index + (e.key === "ArrowUp" ? -1 : 1)];
          if (neighbor) {
            movePinnedDeck(deck.id, neighbor.id);
            const card = e.currentTarget;
            requestAnimationFrame(() => card.focus({ preventScroll: true }));
          }
        } : undefined}
        className={`relative rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 flex flex-col gap-4 hover:border-[var(--muted)]/55 transition-[scale,box-shadow,border-color] duration-150 motion-reduce:transition-none ${
          canReorder
            ? "select-none [-webkit-touch-callout:none] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            : "cursor-pointer"
        } ${
          isDragging
            ? "z-40 scale-[0.94] cursor-grabbing shadow-xl motion-reduce:scale-100"
            : dropPinId === deck.id ? "ring-2 ring-[var(--accent)]" : ""
        }`}
      >
        {/* Category and pin */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex size-6 items-center justify-center" title={catMeta.label}>
              <CatIcon className={`size-4 ${catMeta.color}`} aria-hidden="true" />
              <span className="sr-only">Kategori {catMeta.label}</span>
            </span>
            <button
              type="button"
              disabled={deckActions[deck.id]?.failed === false}
              onClick={(e) => {
                e.stopPropagation();
                void togglePinDeck(deck);
              }}
              title={deck.pinned ? "Lepas pin deck" : "Pin deck ke atas"}
              aria-label={deck.pinned ? "Lepas pin deck" : "Pin deck ke atas"}
              className={`w-6 h-6 rounded-full inline-flex items-center justify-center transition-colors ${
                deck.pinned
                  ? "text-stone-900 hover:bg-stone-100 dark:text-white dark:hover:bg-white/10"
                  : "text-[var(--muted)]/70 hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              <Pin
                className={`w-3 h-3 ${
                  deck.pinned
                    ? "fill-current dark:drop-shadow-[0_0_6px_rgba(255,255,255,0.75)]"
                    : ""
                }`}
              />
            </button>
          </div>
          <DeckQueueBadges deck={deck} />
        </div>

        {/* Deck title and metadata */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              <Link
              href={`/decks/${deck.id}`}
              id={canReorder ? `deck-title-${deck.id}` : undefined}
              data-deck-title={canReorder ? "" : undefined}
              draggable={canReorder ? false : undefined}
              onClick={(e) => e.stopPropagation()}
              className="min-w-0 truncate font-editorial text-lg font-bold leading-snug transition-colors hover:text-[var(--accent)]"
              >
                {deck.name}
              </Link>
              {hasSubdecks && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(deck.id);
                  }}
                  className={`grid size-8 shrink-0 place-items-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${isExpanded ? "text-[var(--accent)]" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}
                  title={isExpanded ? "Tutup subdeck" : "Buka subdeck"}
                  aria-label={`${isExpanded ? "Tutup" : "Buka"} subdeck ${deck.name}`}
                  aria-expanded={isExpanded}
                >
                  <ChevronRight className={`size-5 transition-transform ${isExpanded ? "rotate-90" : ""}`} aria-hidden="true" />
                </button>
              )}
            </div>
            <span
              className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--muted)] tabular-nums shrink-0"
              title={`${deck.cardCount} kartu`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{deck.cardCount}</span>
            </span>
          </div>

          <p className="text-xs text-[var(--muted)]">
            Diperbarui {formatRelativeTime(deck.updatedAt)}
            {deck.subdeckCount > 0 && ` · ${deck.subdeckCount} subdeck`}
          </p>

          <div className={`flex items-center gap-1.5 pt-1 text-xs font-medium leading-5 ${deck.dueCount > 0 ? "text-rose-700 dark:text-rose-300" : deck.newCount > 0 ? "text-sky-700 dark:text-sky-300" : "text-emerald-700 dark:text-emerald-300"}`}>
            {deck.dueCount > 0
              ? <><Clock className="size-3.5 shrink-0" aria-hidden="true" />Perlu review</>
              : deck.pendingDueCount > 0
                ? <><CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />Selesai</>
              : deck.newCount > 0
                ? <><Sparkles className="size-3.5 shrink-0" aria-hidden="true" />Siap dipelajari</>
                : <><CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />Selesai</>}
          </div>
        </div>

        {renderDeckActionError(deck)}

        {/* Study and deck actions */}
        <div className="flex items-center justify-end gap-2">
          <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setModeWheelDeck(deck);
            }}
            className="grid size-9 place-items-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            title={deck.dueCount > 0 ? "Pilih mode review" : "Pilih mode belajar"}
            aria-label={deck.dueCount > 0 ? `Pilih mode review ${deck.name}` : `Pilih mode belajar ${deck.name}`}
          >
            <GraduationCap className="w-4 h-4" aria-hidden="true" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenuId(menuOpen ? null : deck.id);
              }}
              className="w-9 h-9 rounded-full border border-[var(--border)] hover:bg-[var(--surface-muted)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--foreground)] transition-colors"
              title="Opsi lainnya"
              aria-label={`Opsi ${deck.name}`}
              aria-expanded={menuOpen}
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="deck-action-menu absolute left-0 top-full z-30 mt-2 w-44 rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1.5 text-xs shadow-lg"
              >
                {renderDeckMenuItems(deck)}
              </div>
            )}
          </div>
          </div>
        </div>

        {/* Inline Expanded Subdecks */}
        {isExpanded && renderSubdeckRows(deck.id)}
      </div>
    );
  }

  const totalDue = useMemo(
    () => rootDecks.reduce((acc, d) => acc + d.dueCount, 0),
    [rootDecks]
  );
  const totalNew = useMemo(
    () => rootDecks.reduce((acc, d) => acc + d.newCount, 0),
    [rootDecks]
  );
  const hasDueDecks = decks.some((deck) => deck.dueCount > 0);
  const hasStudyQueue = hasDueDecks || decks.some((deck) => deck.newCount > 0);
  const ascending = deckSort.direction === "asc";
  const SortDirectionIcon = ascending ? ArrowUp : ArrowDown;
  const selectedSort = deckSortOptions.find((option) => option.value === deckSort.field) ?? deckSortOptions[0];
  const SelectedSortIcon = selectedSort.Icon;
  const directionLabels = {
    created: ["Terlama dulu", "Terbaru dulu"],
    updated: ["Terlama dulu", "Terbaru dulu"],
    name: ["A ke Z", "Z ke A"],
    cards: ["Jumlah terkecil dulu", "Jumlah terbesar dulu"],
  };
  const sortDirectionLabel = `Urutan: ${directionLabels[deckSort.field][ascending ? 0 : 1]}. Balik arah urutan.`;
  const statsUnavailable = loadError && totalCards === null;
  const statsPlaceholder = (
    <span
      aria-hidden="true"
      className={`inline-block h-5 w-12 rounded-md align-baseline sm:h-6 ${COLLECTION_SKELETON}`}
    />
  );

  return (
    <div className="space-y-6">
      <p role="status" className="sr-only">{loading ? "Memuat koleksi deck…" : ""}</p>
      {/* Compact stats: streak, review hari ini, due/baru, deck & target FSRS */}
      <div aria-busy={loading} className="grid grid-cols-2 gap-3.5 pt-2 sm:grid-cols-4">
        <Link
          href="/stats"
          className={
            dayStreak > 0
              ? "streak-fire-ring block group"
              : "min-h-[96px] rounded-2xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)]/60 px-5 py-4 flex flex-col justify-between transition-colors group"
          }
          title="Lihat kalender streak & log review"
        >
          <div
            className={
              dayStreak > 0
                ? "streak-fire-inner min-h-[93px] px-5 py-4 flex flex-col justify-between"
                : "contents"
            }
          >
            <div className="flex items-center justify-between text-xs text-[var(--muted)]">
              <span className="flex items-center gap-1.5">
                <Flame
                  className={`w-3.5 h-3.5 ${
                    dayStreak > 0
                      ? "text-orange-500 drop-shadow-[0_0_6px_rgba(249,115,22,0.75)]"
                      : "text-amber-500"
                  }`}
                />
                Streak
              </span>
              <span className="text-[10px] text-[var(--accent)] opacity-0 group-hover:opacity-100 transition-opacity">
                Kalender →
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-bold tabular-nums font-editorial">
              {loading ? statsPlaceholder : statsUnavailable ? "—" : (
                <><AnimatedNumber value={dayStreak} /> <span className="text-xs font-sans font-normal text-[var(--muted)]">hari</span></>
              )}
            </div>
          </div>
        </Link>

        <Link
          href="/reviews/today"
          className="group min-h-[96px] rounded-2xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--muted)]/50 px-5 py-4 flex flex-col justify-between transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              Review Hari Ini
            </span>
            <span className="text-[10px] text-[var(--accent)] opacity-0 group-hover:opacity-100 transition-opacity">
              Log →
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-bold tabular-nums font-editorial">
            {loading ? statsPlaceholder : statsUnavailable ? "—" : <AnimatedNumber value={todayReviews} />}
          </div>
        </Link>

        <Link
          href={totalDue > 0 ? "/due?tab=due" : "/due?tab=new"}
          className="group min-h-[96px] rounded-2xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--muted)]/50 px-5 py-4 flex flex-col justify-between transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-sky-500" />
              Jatuh tempo / Baru
            </span>
            <span className="text-[10px] text-[var(--accent)] opacity-0 group-hover:opacity-100 transition-opacity">
              Daftar →
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-bold tabular-nums font-editorial">
            {loading ? statsPlaceholder : statsUnavailable ? "—" : (
              <>
                <span className="text-[var(--aizome)]"><AnimatedNumber value={totalDue} /></span>
                <span className="text-[var(--muted)] mx-1">/</span>
                <span className="text-[var(--matcha)]"><AnimatedNumber value={totalNew} /></span>
              </>
            )}
          </div>
        </Link>

        <Link
          href="/settings"
          className="min-h-[96px] rounded-2xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--muted)]/50 px-5 py-4 flex flex-col justify-between transition-colors"
        >
          <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
            <Target className="w-3.5 h-3.5 text-rose-500" />
            Deck · FSRS
          </div>
          <div className="text-xl sm:text-2xl font-bold tabular-nums font-editorial">
            {loading ? statsPlaceholder : statsUnavailable ? "—" : (
              <>
                <AnimatedNumber value={decks.length} /> <span className="text-xs font-sans font-normal text-[var(--muted)]">deck</span>
                <span className="text-[var(--border)] mx-1.5">·</span>
                <span className="text-sm font-sans font-semibold text-[var(--accent)]">
                  <AnimatedNumber value={retention * 100} suffix="%" />
                </span>
              </>
            )}
          </div>
        </Link>
      </div>

      {/* Header Bar */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="font-editorial text-xl sm:text-2xl font-bold tracking-tight">
              Pustaka Deck
            </h1>
            {loading ? (
              <span aria-hidden="true" className={`h-6 w-24 rounded-full ${COLLECTION_SKELETON}`} />
            ) : totalCards !== null && (
              <span
                title="Total seluruh kartu, termasuk subdeck dan kartu yang ditangguhkan"
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs text-[var(--muted)]"
              >
                <Layers className="size-3.5 shrink-0" aria-hidden="true" />
                <span><span className="font-semibold tabular-nums text-[var(--foreground)]"><AnimatedNumber value={totalCards} locale="id-ID" /></span> kartu total</span>
              </span>
            )}
          </div>
          {hasStudyQueue && (
            <Link
              href="/study/all?mode=fsrs"
              className="inline-flex min-h-9 items-center gap-1.5 px-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--accent)] hover:bg-[var(--surface-muted)]"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              {hasDueDecks ? "Review semua" : "Belajar semua"}
            </Link>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-32 flex-1 sm:w-40">
            <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="collection-deck-search"
              type="search"
              aria-label="Cari deck berdasarkan nama atau deskripsi"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari deck..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="order-last inline-flex items-stretch rounded-xl border border-[var(--border)] bg-[var(--surface)] sm:order-none">
            <div
              ref={sortControl}
              className="relative"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setSortOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && sortOpen) {
                  event.stopPropagation();
                  setSortOpen(false);
                  sortTrigger.current?.focus();
                }
              }}
            >
              <button
                ref={sortTrigger}
                type="button"
                aria-expanded={sortOpen}
                aria-controls={sortOpen ? "collection-sort-options" : undefined}
                aria-label={`Urutkan selain deck sematan: ${selectedSort.label}`}
                onClick={() => setSortOpen((open) => !open)}
                className="flex min-h-9 items-center gap-2 rounded-l-xl px-3 text-sm hover:bg-[var(--surface-muted)]"
              >
                <SelectedSortIcon className="size-4 text-[var(--muted)]" aria-hidden="true" />
                Sort
              </button>
              {sortOpen && (
                <div id="collection-sort-options" role="group" aria-label="Kriteria pengurutan" className="absolute left-0 top-full z-40 mt-2 w-max min-w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-xl">
                  {deckSortOptions.map(({ value, label, Icon }) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={value === deckSort.field}
                      onClick={() => {
                        changeDeckSort({ ...deckSort, field: value });
                        sortTrigger.current?.focus();
                        setSortOpen(false);
                      }}
                      className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm hover:bg-[var(--surface-muted)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)]"
                    >
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                      <span className="flex-1">{label}</span>
                      {value === deckSort.field && <Check className="size-4 shrink-0" aria-hidden="true" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              aria-label={sortDirectionLabel}
              title={sortDirectionLabel}
              onClick={() => changeDeckSort({ ...deckSort, direction: deckSort.direction === "asc" ? "desc" : "asc" })}
              className="grid min-w-10 place-items-center rounded-r-xl border-l border-[var(--border)] hover:bg-[var(--surface-muted)]"
            >
              <SortDirectionIcon className="size-4" aria-hidden="true" />
            </button>
          </div>

          <button
            onClick={() => setShowCreate((v) => !v)}
            title="Buat Deck Baru"
            aria-label="Buat Deck Baru"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors shrink-0"
          >
            <FolderPlus className="w-4 h-4" />
            <span className="hidden sm:inline">Deck Baru</span>
          </button>
        </div>
      </div>

      {/* Create Deck Form */}
      {showCreate && (
        <form
          onSubmit={handleCreateDeck}
          className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3"
        >
          <div className="grid sm:grid-cols-3 gap-3 items-center">
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nama deck baru..."
              className="w-full rounded-xl border border-[var(--border)] bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)]">
              {(
                [
                  { id: "mixed", label: "Campuran" },
                  { id: "bunpou", label: "Bunpou" },
                  { id: "kotoba", label: "Kotoba" },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setNewCat(cat.id)}
                  className={`py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    newCat === cat.id
                      ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs"
                      : "text-[var(--muted)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <DeckSelect
              decks={decks}
              value={newParentId}
              onChange={setNewParentId}
              allowRootOption
              rootLabel="Deck Utama (Tanpa Induk)"
            />
          </div>
          {createError && (
            <div role="alert" className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/30 px-3 py-2 text-xs text-[var(--accent)]">
              {createError}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3 py-1.5 text-xs text-[var(--muted)] hover:text-[var(--foreground)]"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={creating}
              className="px-4 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50"
            >
              {creating ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
        </form>
      )}

      {!loading && loadError && hasVisibleDecks && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300/70 bg-rose-50/80 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/35 dark:text-rose-200"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setLoadError(null);
              void loadData();
            }}
            className="rounded-lg px-3 py-1.5 font-semibold underline underline-offset-4"
          >
            Coba lagi
          </button>
        </div>
      )}
      {loading ? (
        <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2">
          {[1, 2, 3, 4].map((index) => (
            <div
              key={index}
              className="flex min-h-48 flex-col justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
            >
              <div className="flex items-center justify-between">
                <div className={`size-5 rounded-md ${COLLECTION_SKELETON}`} />
                <div className={`h-4 w-12 rounded-md ${COLLECTION_SKELETON}`} />
              </div>
              <div className="space-y-2">
                <div className={`h-5 w-2/5 rounded-md ${COLLECTION_SKELETON}`} />
                <div className={`h-3 w-1/3 rounded-md ${COLLECTION_SKELETON}`} />
                <div className={`h-3 w-20 rounded-md ${COLLECTION_SKELETON}`} />
              </div>
              <div className="flex justify-end gap-2">
                <div className={`size-9 rounded-full ${COLLECTION_SKELETON}`} />
                <div className={`size-9 rounded-full ${COLLECTION_SKELETON}`} />
              </div>
            </div>
          ))}
        </div>
      ) : loadError && !hasVisibleDecks ? (
        <div
          role="alert"
          className="rounded-2xl border border-rose-300/70 bg-rose-50/80 p-8 text-center dark:border-rose-900 dark:bg-rose-950/35"
        >
          <p className="text-sm text-rose-800 dark:text-rose-200">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setLoadError(null);
              void loadData();
            }}
            className="mt-4 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
          >
            Coba lagi
          </button>
        </div>
      ) : !hasVisibleDecks ? (
        <div className="rounded-2xl border border-dashed border-stone-300 dark:border-stone-800 p-10 text-center text-sm text-stone-500">
          <p>{normalizedSearch ? "Tidak ada deck yang cocok dengan pencarian." : "Belum ada deck di koleksi."}</p>
          {normalizedSearch ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                document.getElementById("collection-deck-search")?.focus();
              }}
              className="mt-2 min-h-9 font-semibold text-[var(--accent)] underline underline-offset-4"
            >
              Hapus pencarian
            </button>
          ) : !showCreate && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="mt-2 min-h-9 font-semibold text-[var(--accent)] underline underline-offset-4"
            >
              Buat deck
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-7">
          {/* Group 0: Pinned Decks / Group Decks */}
          {pinnedDecks.length > 0 && (
            <section className="space-y-3">
              <p role="status" className="sr-only">{pinStatus}</p>
              <div className="flex items-center gap-2">
                <Pin className="w-4 h-4 text-amber-500 fill-amber-500" />
                <h2 className="font-editorial text-base font-bold text-[var(--foreground)]">
                  Disematkan
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[11px] font-semibold tabular-nums text-[var(--muted)]">
                  {pinnedDecks.length}
                </span>
              </div>
              {pinnedDecks.length > 1 && (
                <p id="pinned-order-help" className="sr-only">
                  Gunakan panah atas atau bawah untuk mengubah urutan. Di layar sentuh, tahan kartu sebelum menyeret.
                </p>
              )}
              {pinOrderSaveFailed && (
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-rose-700 dark:text-rose-300">
                  <span role="alert">Urutan berubah di halaman ini dan belum berhasil disimpan.</span>
                  <button
                    type="button"
                    onClick={() => savePinnedOrder(pinnedOrder)}
                    className="min-h-8 font-semibold underline underline-offset-4"
                  >
                    Coba lagi
                  </button>
                </div>
              )}
              <div className="grid sm:grid-cols-2 gap-4 items-start">
                {pinnedDecks.map(renderDeckCard)}
              </div>
            </section>
          )}

          {/* Group 1: Decks with pending reviews */}
          {reviewDecks.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#FF393E]" />
                <h2 className="font-editorial text-base font-bold text-[var(--foreground)]">
                  Jatuh Tempo
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[11px] font-semibold tabular-nums text-[var(--muted)]">
                  {reviewDecks.length}
                </span>
              </div>
              <div className="grid sm:grid-cols-2 gap-4 items-start">
                {reviewDecks.map(renderDeckCard)}
              </div>
            </section>
          )}

          {newDecks.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-sky-600 dark:text-sky-400" />
                <h2 className="font-editorial text-base font-bold text-[var(--foreground)]">Siap Dipelajari</h2>
                <span className="rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--muted)]">{newDecks.length}</span>
              </div>
              <div className="grid items-start gap-4 sm:grid-cols-2">{newDecks.map(renderDeckCard)}</div>
            </section>
          )}

          {/* Group 2: Decks with no pending reviews */}
          {regularDecks.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[var(--muted)]" />
                <h2 className="font-editorial text-base font-bold text-[var(--foreground)]">
                  Deck Lainnya
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[11px] font-semibold tabular-nums text-[var(--muted)]">
                  {regularDecks.length}
                </span>
              </div>
              <div className="grid sm:grid-cols-2 gap-4 items-start">
                {regularDecks.map(renderDeckCard)}
              </div>
            </section>
          )}
        </div>
      )}

      {settingsDeck && (
        <div onClick={() => !settingsSaving && setSettingsDeck(null)} className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <form onClick={(e) => e.stopPropagation()} onSubmit={async (e) => {
            e.preventDefault();
            const limit = dailyLimitInput.trim() ? Number(dailyLimitInput) : null;
            const interval = maximumIntervalInput.trim() ? Number(maximumIntervalInput) : null;
            if ((limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 5000)) || (interval !== null && (!Number.isInteger(interval) || interval < 7 || interval > 3650))) {
              setSettingsError("Batas review harus 1–5000 dan interval maksimum 7–3650 hari.");
              return;
            }
            setSettingsSaving(true);
            setSettingsError("");
            try {
              const res = await fetch(`/api/decks/${settingsDeck.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dailyReviewLimit: limit, maximumInterval: interval }) });
              const data = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(data.error || "Gagal menyimpan pengaturan.");
              setSettingsDeck(null);
              await loadData();
            } catch (error) {
              setSettingsError(error instanceof Error ? error.message : "Gagal menyimpan pengaturan.");
            } finally {
              setSettingsSaving(false);
            }
          }} className="w-full max-w-lg space-y-4 rounded-t-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl sm:rounded-2xl">
            <div className="flex items-start justify-between border-b border-[var(--border)] pb-3">
              <div><h2 className="text-base font-bold">Pengaturan Deck</h2><p className="mt-1 text-xs text-[var(--muted)]">{settingsDeck.name}</p></div>
              <button type="button" onClick={() => setSettingsDeck(null)} aria-label="Tutup pengaturan" className="grid size-8 place-items-center rounded-lg border border-[var(--border)]"><X className="size-4" /></button>
            </div>
            {settingsLoading ? <p className="py-5 text-sm text-[var(--muted)]">Memuat pengaturan…</p> : <>
              <label className="block space-y-1.5 text-xs"><span className="font-semibold">Batas review harian</span><input type="number" min="1" max="5000" value={dailyLimitInput} onChange={(e) => setDailyLimitInput(e.target.value)} placeholder="Ikuti pengaturan global" className="w-full rounded-xl border border-[var(--border)] bg-transparent px-3 py-2.5 text-sm" /><span className="text-[var(--muted)]">Kosongkan untuk mengikuti batas global.</span></label>
              <label className="block space-y-1.5 text-xs"><span className="font-semibold">Interval maksimum (hari)</span><input type="number" min="7" max="3650" value={maximumIntervalInput} onChange={(e) => setMaximumIntervalInput(e.target.value)} placeholder="Ikuti pengaturan global" className="w-full rounded-xl border border-[var(--border)] bg-transparent px-3 py-2.5 text-sm" /><span className="text-[var(--muted)]">Kosongkan untuk mengikuti batas global.</span></label>
            </>}
            {settingsError && <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-600">{settingsError}</p>}
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setSettingsDeck(null)} className="rounded-lg px-3 py-2 text-xs text-[var(--muted)]">Batal</button><button type="submit" disabled={settingsLoading || settingsSaving} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] disabled:opacity-50">{settingsSaving ? "Menyimpan…" : "Simpan"}</button></div>
          </form>
        </div>
      )}

      {modeWheelDeck && (
        <StudyModeWheelModal
          deckId={modeWheelDeck.id}
          deckName={modeWheelDeck.name}
          cardCount={modeWheelDeck.cardCount}
          readyCount={modeWheelDeck.dueCount + modeWheelDeck.newCount}
          hasSubdecks={(childrenByParent.get(modeWheelDeck.id)?.length ?? 0) > 0}
          onPickSubdecks={() => setPickerDeck(modeWheelDeck)}
          onClose={() => setModeWheelDeck(null)}
        />
      )}

      {pickerDeck && (
        <StudyPickerModal
          open={Boolean(pickerDeck)}
          onClose={() => setPickerDeck(null)}
          parentDeckId={pickerDeck.id}
          parentDeckName={pickerDeck.name}
          subdecks={(childrenByParent.get(pickerDeck.id) ?? []).map(
            (s): StudyPickerDeck => ({
              id: s.id,
              name: s.name,
              cardCount: s.cardCount,
              newCount: s.newCount,
              learningCount: s.learningCount,
              reviewDueCount: s.reviewDueCount,
            })
          )}
        />
      )}
      <DeckRenameModal
        deck={renameTarget}
        onClose={() => setRenameTarget(null)}
        onSuccess={() => {
          setLoadError(null);
          void loadData();
        }}
      />

      <DeckMoveModal
        deck={moveTarget}
        decks={decks}
        onClose={() => setMoveTarget(null)}
        onSuccess={() => {
          setLoadError(null);
          void loadData();
        }}
      />
    </div>
  );
}
