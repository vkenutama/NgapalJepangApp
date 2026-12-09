"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Flame,
  FolderPlus,
  GraduationCap,
  Languages,
  Layers,
  MoreVertical,
  Package,
  Pin,
  Play,
  Plus,
  ScrollText,
  Search,
  Sparkles,
  Target,
  Upload,
  Zap,
} from "lucide-react";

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
  pinned?: boolean;
  subdeckCount: number;
  noteCount: number;
  cardCount: number;
  newCount: number;
  dueCount: number;
  reviewDueCount: number;
  learningCount: number;
  studiedCount: number;
  masteredCount: number;
  updatedAt: string;
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Baru saja";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export default function DashboardPage() {
  const router = useRouter();
  const [decks, setDecks] = useState<DeckSummary[]>([]);
  const [todayReviews, setTodayReviews] = useState(0);
  const [dayStreak, setDayStreak] = useState(0);
  const [retention, setRetention] = useState(0.92);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [pickerDeck, setPickerDeck] = useState<DeckSummary | null>(null);
  const [modeWheelDeck, setModeWheelDeck] = useState<DeckSummary | null>(null);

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
      setDecks(data.decks ?? []);
      setTodayReviews(data.todayReviews ?? 0);
      setDayStreak(data.dayStreak ?? 0);
      if (data.settings?.requestRetention) {
        setRetention(data.settings.requestRetention);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const onAdded = () => loadData();
    window.addEventListener("ngapal:note-added", onAdded);
    return () => window.removeEventListener("ngapal:note-added", onAdded);
  }, [loadData]);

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
        setCreateError(data.error || "Gagal menyimpan deck. Coba restart npm run dev.");
        return;
      }
      setNewName("");
      setNewParentId("");
      setShowCreate(false);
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

  const filteredDecks = useMemo(() => {
    if (!searchQuery.trim()) return rootDecks;
    const q = searchQuery.toLowerCase();
    return decks.filter((d) => d.name.toLowerCase().includes(q));
  }, [decks, rootDecks, searchQuery]);

  const pinnedDecks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return decks.filter(
      (d) =>
        Boolean(d.pinned) &&
        (!q ||
          d.name.toLowerCase().includes(q) ||
          (d.description ?? "").toLowerCase().includes(q))
    );
  }, [decks, searchQuery]);

  const reviewDecks = useMemo(
    () =>
      filteredDecks.filter((d) => !d.pinned && d.dueCount + d.newCount > 0),
    [filteredDecks]
  );

  const regularDecks = useMemo(
    () =>
      filteredDecks.filter((d) => !d.pinned && d.dueCount + d.newCount === 0),
    [filteredDecks]
  );

  async function togglePinDeck(deck: DeckSummary) {
    const nextPinned = !deck.pinned;
    setDecks((prev) =>
      prev.map((d) => (d.id === deck.id ? { ...d, pinned: nextPinned } : d))
    );
    try {
      const res = await fetch(`/api/decks/${deck.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned: nextPinned }),
      });
      if (!res.ok) throw new Error("Failed");
    } catch {
      setDecks((prev) =>
        prev.map((d) => (d.id === deck.id ? { ...d, pinned: !nextPinned } : d))
      );
    }
  }

  const childrenByParent = useMemo(() => {
    const map = new Map<string, DeckSummary[]>();
    for (const d of decks) {
      if (d.parentId) {
        const arr = map.get(d.parentId) ?? [];
        arr.push(d);
        map.set(d.parentId, arr);
      }
    }
    return map;
  }, [decks]);

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function renderAnkiBadges(deck: DeckSummary) {
    const hasAny =
      deck.newCount > 0 || deck.learningCount > 0 || deck.reviewDueCount > 0;
    if (!hasAny) return null;

    return (
      <div
        className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-[var(--surface-muted)] text-[11px] font-semibold tabular-nums shrink-0 font-mono"
        title="Biru: Baru • Merah: Masih Salah / Belajar • Hijau: Sisa Review"
      >
        <span className="text-[var(--aizome)]">{deck.newCount}</span>
        <span className="text-rose-500 dark:text-rose-400">{deck.learningCount}</span>
        <span className="text-[var(--matcha)]">{deck.reviewDueCount}</span>
      </div>
    );
  }

  function renderSubdeckRows(parentId: string, depth = 1): React.ReactNode {
    const kids = childrenByParent.get(parentId) ?? [];
    if (kids.length === 0) return null;

    return (
      <div className="mt-1 space-y-1 border-t border-[var(--border)] pt-2.5">
        {kids.map((sub) => {
          const subReady = sub.dueCount + sub.newCount;
          const subExpanded = Boolean(expandedIds[sub.id]);
          const hasGrandkids = (childrenByParent.get(sub.id)?.length ?? 0) > 0;

          return (
            <div key={sub.id} className="space-y-1">
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  router.push(`/decks/${sub.id}`);
                }}
                style={{ paddingLeft: `${depth * 10}px` }}
                className="flex items-center justify-between gap-2 pr-1.5 py-1.5 rounded-xl hover:bg-[var(--surface-muted)]/60 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  {hasGrandkids ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleExpand(sub.id);
                      }}
                      className="p-0.5 rounded hover:bg-[var(--surface-muted)] text-[var(--muted)]"
                    >
                      <ChevronRight
                        className={`w-3.5 h-3.5 transition-transform ${
                          subExpanded ? "rotate-90" : ""
                        }`}
                      />
                    </button>
                  ) : (
                    <span className="w-4 text-center text-[var(--muted)] text-xs">
                      ↳
                    </span>
                  )}
                  <span className="text-xs font-medium truncate">
                    {sub.name}
                  </span>
                  <span className="text-[10px] font-mono text-[var(--muted)] tabular-nums shrink-0">
                    {sub.cardCount}
                  </span>
                  {subReady > 0 && (
                    <span
                      title={`${subReady} kartu siap direview`}
                      aria-label={`${subReady} kartu siap direview`}
                      className="min-w-6 h-6 px-1.5 rounded-full bg-[#FF393E] text-white text-[10px] font-bold tabular-nums inline-flex items-center justify-center shrink-0 leading-none"
                    >
                      {subReady}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {renderAnkiBadges(sub)}
                  <button
                    type="button"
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
                  <a
                    href={`/api/export?format=apkg&deckId=${sub.id}&includeSubdecks=true`}
                    onClick={(e) => e.stopPropagation()}
                    className="w-7 h-7 rounded-full border border-[var(--border)] hover:bg-[var(--surface-muted)] text-[var(--muted)] hover:text-[var(--foreground)] flex items-center justify-center transition-colors"
                    title="Export Subdeck (.apkg)"
                    aria-label="Export Subdeck (.apkg)"
                  >
                    <Upload className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setModeWheelDeck(sub);
                    }}
                    className="w-7 h-7 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] flex items-center justify-center transition-colors"
                    title="Belajar Subdeck"
                    aria-label="Belajar Subdeck"
                  >
                    <GraduationCap className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {subExpanded && renderSubdeckRows(sub.id, depth + 1)}
            </div>
          );
        })}
      </div>
    );
  }

  function renderDeckCard(deck: DeckSummary) {
    const readyCount = deck.dueCount + deck.newCount;
    const hasReview = readyCount > 0;
    const menuOpen = openMenuId === deck.id;
    const isExpanded = Boolean(expandedIds[deck.id]);
    const hasSubdecks = (childrenByParent.get(deck.id)?.length ?? 0) > 0;

    const catMeta =
      deck.category === "bunpou"
        ? { label: "Bunpou", color: "text-indigo-500 dark:text-indigo-400", Icon: ScrollText }
        : deck.category === "kotoba"
          ? { label: "Kotoba", color: "text-sky-500 dark:text-sky-400", Icon: Languages }
          : { label: "Campuran", color: "text-emerald-500 dark:text-emerald-400", Icon: Sparkles };
    const CatIcon = catMeta.Icon;

    return (
      <div
        key={deck.id}
        onClick={() => router.push(`/decks/${deck.id}`)}
        className="relative cursor-pointer rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 flex flex-col justify-between gap-4 hover:border-[var(--muted)]/55 transition-colors"
      >
        {/* Notification-style Ready-to-Review Badge (Top-Right) */}
        {hasReview && (
          <span
            title={`${readyCount} kartu siap direview`}
            aria-label={`${readyCount} kartu siap direview`}
            className="absolute -top-2.5 -right-2.5 z-10 min-w-7 h-7 px-1.5 rounded-full bg-[#FF393E] text-white text-[11px] font-bold tabular-nums flex items-center justify-center shadow-md ring-2 ring-[var(--background)] leading-none"
          >
            {readyCount}
          </span>
        )}
        {/* Top Row: Quiet Category Marker + Pin + Anki 3-Number Badge */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-stone-600 dark:text-stone-300">
              <CatIcon className={`w-3.5 h-3.5 ${catMeta.color}`} />
              {catMeta.label}
            </span>
            <button
              type="button"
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

          {renderAnkiBadges(deck)}
        </div>

        {/* Middle: Editorial Title + Meta + Status */}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Link
              href={`/decks/${deck.id}`}
              onClick={(e) => e.stopPropagation()}
              className="font-editorial font-bold text-lg leading-snug hover:text-[var(--accent)] transition-colors truncate"
            >
              {deck.name}
            </Link>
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

          {!hasReview && (
            <p className="text-xs font-medium pt-0.5 text-[var(--matcha)]">
              Selesai untuk hari ini
            </p>
          )}
        </div>

        {/* Bottom Row: Subdeck Toggle (left) + Circular Action Buttons (right) */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <div>
            {hasSubdecks && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(deck.id);
                }}
                className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors ${
                  isExpanded
                    ? "border-[var(--accent)]/50 bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                }`}
                title={isExpanded ? "Tutup subdeck" : "Buka subdeck"}
                aria-label={isExpanded ? "Tutup subdeck" : "Buka subdeck"}
              >
                <ChevronRight
                  className={`w-4 h-4 transition-transform ${
                    isExpanded ? "rotate-90" : ""
                  }`}
                />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setModeWheelDeck(deck);
            }}
            className="w-9 h-9 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] flex items-center justify-center shadow-xs transition-colors"
            title="Pilih mode belajar"
            aria-label="Belajar"
          >
            <GraduationCap className="w-4 h-4" />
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
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 bottom-11 z-30 w-44 rounded-xl bg-[var(--surface)] border border-[var(--border)] shadow-lg py-1.5 text-xs"
              >
                <Link
                  href={`/study/${deck.id}?mode=fsrs`}
                  className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
                >
                  <Play className="w-3.5 h-3.5 text-[var(--aizome)]" />
                  FSRS Review
                </Link>
                <Link
                  href={`/learn/${deck.id}`}
                  className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
                >
                  <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Belajar Kotoba
                </Link>
                <Link
                  href={`/study/${deck.id}?mode=extra_ahead`}
                  className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
                >
                  <Zap className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Extra / Ahead
                </Link>
                <Link
                  href={`/study/${deck.id}?mode=free`}
                  className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--matcha)]" />
                  Knowt Mode
                </Link>
                <div className="my-1 border-t border-[var(--border)]" />
                <Link
                  href={`/decks/${deck.id}`}
                  className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[var(--muted)]" />
                  Kelola Catatan
                </Link>
                <Link
                  href={`/quick-add?deckId=${deck.id}`}
                  className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--muted)]" />
                  Tambah Kartu
                </Link>
                <div className="my-1 border-t border-[var(--border)]" />
                <a
                  href={`/api/export?format=apkg&deckId=${deck.id}&includeSubdecks=true`}
                  onClick={() => setOpenMenuId(null)}
                  className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
                >
                  <Package className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Export .apkg
                </a>
                <a
                  href={`/api/export?format=txt&deckId=${deck.id}&includeSubdecks=true`}
                  onClick={() => setOpenMenuId(null)}
                  className="flex items-center gap-2 px-3 py-2 hover:bg-[var(--surface-muted)]"
                >
                  <FileText className="w-3.5 h-3.5 text-[var(--muted)]" />
                  Export .txt
                </a>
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

  return (
    <div className="space-y-6">
      {/* Compact Stats Strip: Day Streak, Review Hari Ini, Due/Baru, Jumlah Deck & Target FSRS */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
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
                Day Streak
              </span>
              <span className="text-[10px] text-[var(--accent)] opacity-0 group-hover:opacity-100 transition-opacity">
                Kalender →
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-bold tabular-nums font-editorial">
              {dayStreak} <span className="text-xs font-sans font-normal text-[var(--muted)]">hari</span>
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
            {todayReviews}
          </div>
        </Link>

        <Link
          href={totalDue > 0 ? "/due?tab=due" : "/due?tab=new"}
          className="group min-h-[96px] rounded-2xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--muted)]/50 px-5 py-4 flex flex-col justify-between transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-sky-500" />
              Due / Baru
            </span>
            <span className="text-[10px] text-[var(--accent)] opacity-0 group-hover:opacity-100 transition-opacity">
              Daftar →
            </span>
          </div>
          <div className="text-xl sm:text-2xl font-bold tabular-nums font-editorial">
            <span className="text-[var(--aizome)]">{totalDue}</span>
            <span className="text-[var(--muted)] mx-1">/</span>
            <span className="text-[var(--matcha)]">{totalNew}</span>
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
            {decks.length} <span className="text-xs font-sans font-normal text-[var(--muted)]">deck</span>
            <span className="text-[var(--border)] mx-1.5">·</span>
            <span className="text-sm font-sans font-semibold text-[var(--accent)]">
              {Math.round(retention * 100)}%
            </span>
          </div>
        </Link>
      </div>

      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="font-editorial text-xl sm:text-2xl font-bold tracking-tight">
          Pustaka Deck
        </h1>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari deck..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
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
            <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/30 px-3 py-2 text-xs text-[var(--accent)]">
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

      {loading ? (
        <div className="grid sm:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-36 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse"
            />
          ))}
        </div>
      ) : filteredDecks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 dark:border-stone-800 p-10 text-center text-sm text-stone-500">
          Belum ada deck yang ditemukan.
        </div>
      ) : (
        <div className="space-y-7">
          {/* Group 0: Pinned Decks / Group Decks */}
          {pinnedDecks.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Pin className="w-4 h-4 text-amber-500 fill-amber-500" />
                <h2 className="font-editorial text-base font-bold text-[var(--foreground)]">
                  Disematkan
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[11px] font-semibold tabular-nums text-[var(--muted)]">
                  {pinnedDecks.length}
                </span>
              </div>
              <div className="grid sm:grid-cols-2 gap-4 items-start">
                {pinnedDecks.map(renderDeckCard)}
              </div>
            </section>
          )}

          {/* Group 1: Decks with pending reviews */}
          {reviewDecks.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#FF393E]" />
                  <h2 className="font-editorial text-base font-bold text-[var(--foreground)]">
                    Perlu Direview
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[11px] font-semibold tabular-nums text-[var(--muted)]">
                    {reviewDecks.length}
                  </span>
                </div>
                <Link
                  href="/study/all?mode=fsrs"
                  className="text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  Review semua →
                </Link>
              </div>
              <div className="grid sm:grid-cols-2 gap-4 items-start">
                {reviewDecks.map(renderDeckCard)}
              </div>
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
    </div>
  );
}
