"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRightCircle,
  Bookmark,
  Camera,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ClipboardPaste,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Square,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { BookmarkTextExport } from "@/components/BookmarkTextExport";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";
import { FuriganaText } from "@/components/FuriganaText";
import { ModernSelect } from "@/components/ModernSelect";
import { ScreenshotScanPanel } from "@/components/ScreenshotScanPanel";
import { useTts } from "@/components/TtsProvider";
import { TypeIcon } from "@/components/TypeIcon";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";

interface InboxItemRecord {
  id: string;
  kind: "kotoba" | "bunpou";
  term: string;
  reading: string;
  subLabel: string;
  meaning: string;
  example: string;
  notes: string;
  sourceUrl: string;
  tags: string;
  status: "pending" | "promoted";
  promotedNoteId: string | null;
  createdAt: string;
}

interface InboxCounts {
  pendingTotal: number;
  pendingKotoba: number;
  pendingBunpou: number;
  promotedTotal: number;
}

const KOTOBA_POS = ["N", "V1", "V5", "V3", "いA", "なA", "Adv", "Exp"];
const BUNPOU_JLPT = ["N5", "N4", "N3", "N2", "N1", "Lainnya"];

type ClipboardContent = { image: File } | { text: string };

async function readClipboard(): Promise<ClipboardContent> {
  const clipboard = navigator.clipboard;
  if (clipboard?.read) {
    const entries = await clipboard.read();
    let textEntry: ClipboardItem | undefined;
    for (const entry of entries) {
      const imageType = entry.types.find((type) => type.startsWith("image/"));
      if (imageType) {
        const image = await entry.getType(imageType);
        return { image: new File([image], "clipboard-image", { type: imageType }) };
      }
      if (!textEntry && entry.types.includes("text/plain")) textEntry = entry;
    }
    return { text: textEntry ? await (await textEntry.getType("text/plain")).text() : "" };
  }
  if (clipboard?.readText) return { text: await clipboard.readText() };
  throw new Error("Akses clipboard langsung tidak tersedia");
}

async function createBookmark(draft: Partial<InboxItemRecord>) {
  const res = await fetch("/api/inbox", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(draft),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Gagal menyimpan item");
  return data.item as InboxItemRecord;
}

export default function BookmarksPage() {
  const confirmDialog = useConfirm();
  const [items, setItems] = useState<InboxItemRecord[]>([]);
  const [counts, setCounts] = useState<InboxCounts>({
    pendingTotal: 0,
    pendingKotoba: 0,
    pendingBunpou: 0,
    promotedTotal: 0,
  });
  const [decks, setDecks] = useState<DeckSelectItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [kindFilter, setKindFilter] = useState<"all" | "kotoba" | "bunpou">(
    "all"
  );
  const [statusFilter, setStatusFilter] = useState<"pending" | "promoted">(
    "pending"
  );
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query);

  // Add & Scan form state
  const [showAdd, setShowAdd] = useState(false);
  const [showScan, setShowScan] = useState(false);
  const [clipboardImage, setClipboardImage] = useState<File | null>(null);
  const [clipboardBusy, setClipboardBusy] = useState(false);
  const [showPasteField, setShowPasteField] = useState(false);
  const [pasteDraft, setPasteDraft] = useState("");
  const pasteFieldRef = useRef<HTMLTextAreaElement>(null);
  const [addKind, setAddKind] = useState<"kotoba" | "bunpou">("kotoba");
  const [addTerm, setAddTerm] = useState("");
  const [addReading, setAddReading] = useState("");
  const [addSubLabel, setAddSubLabel] = useState("");
  const [addMeaning, setAddMeaning] = useState("");
  const [addExample, setAddExample] = useState("");
  const [addNotes, setAddNotes] = useState("");
  const [addSourceUrl, setAddSourceUrl] = useState("");
  const [addTags, setAddTags] = useState("");
  const [showAddDetails, setShowAddDetails] = useState(false);
  const [savingAdd, setSavingAdd] = useState(false);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<InboxItemRecord>>({});
  const [savingEdit, setSavingEdit] = useState(false);

  // Selection & Promote state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetDeckId, setTargetDeckId] = useState("");
  const [createReverse, setCreateReverse] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [deletingSelected, setDeletingSelected] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [newDelta, setNewDelta] = useState(0);
  const prevPendingRef = useRef<number | null>(null);
  const latestLoadRef = useRef(0);

  useEffect(() => {
    if (showPasteField && !clipboardBusy) pasteFieldRef.current?.focus();
  }, [showPasteField, clipboardBusy]);

  const loadData = useCallback(async () => {
    const loadId = ++latestLoadRef.current;
    try {
      const params = new URLSearchParams({
        kind: kindFilter,
        status: statusFilter,
        ...(debouncedQuery.trim() ? { q: debouncedQuery.trim() } : {}),
      });
      const [inboxRes, decksRes] = await Promise.all([
        fetch(`/api/inbox?${params.toString()}`),
        fetch("/api/decks?minimal=1"),
      ]);
      if (inboxRes.ok) {
        const data = await inboxRes.json();
        if (loadId !== latestLoadRef.current) return;
        setItems(data.items ?? []);
        if (data.counts) {
          setCounts(data.counts);
          prevPendingRef.current = Number(data.counts.pendingTotal ?? 0);
        }
      }
      if (decksRes.ok) {
        const dData = await decksRes.json();
        if (loadId !== latestLoadRef.current) return;
        const list: DeckSelectItem[] = dData.decks ?? [];
        setDecks(list);
        setTargetDeckId((prev) => prev || list[0]?.id || "");
      }
    } finally {
      if (loadId === latestLoadRef.current) setLoading(false);
    }
  }, [kindFilter, debouncedQuery, statusFilter]);

  useEffect(() => {
    loadData();
    const onAdded = () => loadData();
    window.addEventListener("ngapal:bookmark-added", onAdded);
    return () => window.removeEventListener("ngapal:bookmark-added", onAdded);
  }, [loadData]);

  // Poll for bookmarks added externally (e.g. from Chrome Extension floating bubble)
  useEffect(() => {
    let active = true;

    async function checkInboxChanges() {
      try {
        const res = await fetch("/api/inbox?countsOnly=true");
        if (!res.ok || !active) return;
        const data = await res.json();
        const nextTotal = Number(data?.counts?.pendingTotal ?? 0);
        if (prevPendingRef.current !== null && nextTotal !== prevPendingRef.current) {
          const diff = nextTotal - prevPendingRef.current;
          prevPendingRef.current = nextTotal;
          if (diff > 0) {
            setNewDelta((prev) => prev + diff);
            setBanner(
              `+${diff} bookmark baru masuk! Total pending sekarang ${nextTotal}.`
            );
          }
          await loadData();
        }
      } catch {
        // Ignore transient network errors during background polling
      }
    }

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel("ngapal:inbox-sync");
        channel.onmessage = () => void checkInboxChanges();
      }
    } catch {}

    const onFocusOrVis = () => {
      if (!document.hidden) {
        void checkInboxChanges();
        setTimeout(() => {
          if (active && !document.hidden) {
            setNewDelta(0);
          }
        }, 2500);
      }
    };
    window.addEventListener("focus", onFocusOrVis);
    document.addEventListener("visibilitychange", onFocusOrVis);

    return () => {
      active = false;
      try {
        channel?.close();
      } catch {}
      window.removeEventListener("focus", onFocusOrVis);
      document.removeEventListener("visibilitychange", onFocusOrVis);
    };
  }, [loadData]);

  // Show live count in browser tab title bar and flash when new items arrive
  useEffect(() => {
    const baseTitle = `(${counts.pendingTotal}) Bookmark - Ngapal Jepang`;
    if (newDelta <= 0) {
      document.title = baseTitle;
      return;
    }

    let showAlert = true;
    document.title = `🔔 (+${newDelta}) ${baseTitle}`;
    const flashTimer = setInterval(() => {
      showAlert = !showAlert;
      document.title = showAlert
        ? `🔔 (+${newDelta}) ${baseTitle}`
        : baseTitle;
    }, 1100);

    return () => {
      clearInterval(flashTimer);
    };
  }, [counts.pendingTotal, newDelta]);

  const { toggleSpeak, isSpeakingText } = useTts();

  function speakJapanese(text: string) {
    toggleSpeak(text);
  }

  function closeScanner() {
    setShowScan(false);
    setClipboardImage(null);
  }

  async function importClipboard(getContent: () => Promise<ClipboardContent>) {
    if (clipboardBusy) return;
    setClipboardBusy(true);
    setErrorMsg(null);
    setBanner(null);

    try {
      let content: ClipboardContent;
      try {
        content = await getContent();
      } catch {
        setShowPasteField(true);
        return;
      }

      if ("image" in content) {
        setClipboardImage(content.image);
        setShowAdd(false);
        setShowScan(true);
        setShowPasteField(false);
        setPasteDraft("");
        return;
      }

      const term = content.text.trim();
      if (!term) {
        setErrorMsg("Salin teks atau gambar terlebih dahulu.");
        setShowPasteField(true);
        return;
      }

      await createBookmark({ kind: "kotoba", term });
      setStatusFilter("pending");
      setKindFilter("all");
      setQuery("");
      setShowPasteField(false);
      setPasteDraft("");
      setBanner("Teks dari clipboard sudah ditambahkan ke Tersimpan.");
      window.dispatchEvent(new CustomEvent("ngapal:bookmark-added"));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menyimpan teks dari clipboard.");
    } finally {
      setClipboardBusy(false);
    }
  }

  function handleManualPaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    event.preventDefault();
    event.stopPropagation();
    const image = Array.from(event.clipboardData.items)
      .find((item) => item.kind === "file" && item.type.startsWith("image/"))
      ?.getAsFile();
    const text = event.clipboardData.getData("text/plain");
    if (!image) setPasteDraft(text);
    void importClipboard(async () => image ? { image } : { text });
  }

  async function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!addTerm.trim()) return;
    setSavingAdd(true);
    setErrorMsg(null);
    setBanner(null);
    try {
      const item = await createBookmark({
        kind: addKind,
        term: addTerm,
        reading: addReading,
        subLabel: addSubLabel,
        meaning: addMeaning,
        example: addExample,
        notes: addNotes,
        sourceUrl: addSourceUrl,
        tags: addTags,
      });

      setAddTerm("");
      setAddReading("");
      setAddSubLabel("");
      setAddMeaning("");
      setAddExample("");
      setAddNotes("");
      setAddSourceUrl("");
      setAddTags("");
      setShowAdd(false);
      setStatusFilter("pending");
      setBanner(`Disimpan ke Bookmark: "${item.term}"`);
      window.dispatchEvent(new CustomEvent("ngapal:bookmark-added"));
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setSavingAdd(false);
    }
  }

  async function handleSaveEdit(id: string) {
    setSavingEdit(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/inbox/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editDraft),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Gagal memperbarui");
      }
      setEditingId(null);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memperbarui");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(id: string) {
    if (
      !(await confirmDialog({
        title: "Hapus Bookmark",
        message: "Hapus item ini dari Bookmark?",
        confirmLabel: "Hapus",
        variant: "danger",
      }))
    ) {
      return;
    }
    await fetch(`/api/inbox/${id}`, { method: "DELETE" });
    setSelectedIds((prev) => prev.filter((x) => x !== id));
    window.dispatchEvent(new CustomEvent("ngapal:bookmark-added"));
    await loadData();
  }

  async function handleDeleteSelected() {
    const idsToDelete = selectedItems.map((item) => item.id);
    if (idsToDelete.length === 0 || deletingSelected) return;

    if (
      !(await confirmDialog({
        title: "Hapus Item Terpilih",
        message: `Hapus ${idsToDelete.length} item terpilih dari Bookmark? Tindakan ini tidak dapat dibatalkan.`,
        confirmLabel: `Hapus ${idsToDelete.length} Item`,
        variant: "danger",
      }))
    ) {
      return;
    }

    setDeletingSelected(true);
    setErrorMsg(null);
    setBanner(null);

    try {
      const results = await Promise.allSettled(
        idsToDelete.map(async (id) => {
          const response = await fetch(`/api/inbox/${id}`, { method: "DELETE" });
          if (!response.ok) {
            const data = await response.json().catch(() => ({}));
            throw new Error(data.error || `Gagal menghapus item ${id}`);
          }
          return id;
        })
      );
      const deletedIds = results.flatMap((result) =>
        result.status === "fulfilled" ? [result.value] : []
      );
      const failedCount = results.length - deletedIds.length;

      setSelectedIds((prev) => prev.filter((id) => !deletedIds.includes(id)));
      if (deletedIds.length > 0) {
        window.dispatchEvent(new CustomEvent("ngapal:bookmark-added"));
      }
      if (failedCount > 0) {
        setErrorMsg(
          `${deletedIds.length} item berhasil dihapus, tetapi ${failedCount} item gagal dihapus. Coba lagi untuk item yang tersisa.`
        );
      } else {
        setBanner(`Berhasil menghapus ${deletedIds.length} item dari Bookmark.`);
      }
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menghapus item terpilih.");
    } finally {
      setDeletingSelected(false);
    }
  }

  async function handlePromote(idsToPromote: string[]) {
    if (idsToPromote.length === 0 || !targetDeckId) return;
    setPromoting(true);
    setErrorMsg(null);
    setBanner(null);
    try {
      const res = await fetch("/api/inbox/promote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          itemIds: idsToPromote,
          deckId: targetDeckId,
          createReverse,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memindahkan ke deck");

      const targetDeckName =
        decks.find((d) => d.id === targetDeckId)?.name ?? "deck";
      setBanner(
        `Berhasil memindahkan ${data.promotedCount} item ke "${targetDeckName}"!`
      );
      setSelectedIds((prev) => prev.filter((id) => !idsToPromote.includes(id)));
      window.dispatchEvent(new CustomEvent("ngapal:note-added"));
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memindahkan");
    } finally {
      setPromoting(false);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  const visibleIds = items.map((i) => i.id);
  const selectedItems = items.filter((i) => selectedIds.includes(i.id));
  const selectedPendingIds = selectedItems.filter((i) => i.status === "pending").map((i) => i.id);
  const allVisibleSelected =
    visibleIds.length > 0 &&
    visibleIds.every((id) => selectedIds.includes(id));

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex items-center gap-2">
        <Bookmark className="size-5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <h1 className="text-xl sm:text-2xl font-bold font-editorial tracking-tight text-[var(--foreground)]">
          Kotoba &amp; Bunpou Tersimpan
        </h1>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-100 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800 text-xs">
            {(
              [
                { id: "all", label: `Semua (${counts.pendingTotal})` },
                { id: "kotoba", label: `Kotoba (${counts.pendingKotoba})` },
                { id: "bunpou", label: `Bunpou (${counts.pendingBunpou})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setKindFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  kindFilter === tab.id
                    ? "bg-white dark:bg-[#232329] text-stone-900 dark:text-stone-100 shadow-xs"
                    : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-100 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800 text-xs">
            <button
              type="button"
              onClick={() => setStatusFilter("pending")}
              className={`px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
                statusFilter === "pending"
                  ? "bg-white dark:bg-[#232329] text-stone-900 dark:text-stone-100 shadow-xs"
                  : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
              }`}
            >
              Menunggu
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("promoted")}
              className={`px-2.5 py-1.5 rounded-lg font-medium transition-colors ${
                statusFilter === "promoted"
                  ? "bg-white dark:bg-[#232329] text-stone-900 dark:text-stone-100 shadow-xs"
                  : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
              }`}
            >
              Di Deck ({counts.promotedTotal})
            </button>
          </div>
        </div>

        <div className="relative sm:w-64">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari di Bookmark..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      <BookmarkTextExport
        items={selectedItems}
        actions={
          <>
            <button
              type="button"
              disabled={clipboardBusy}
              onClick={() => void importClipboard(readClipboard)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--surface-muted)] disabled:opacity-50"
            >
              <ClipboardPaste className="size-4 text-[var(--accent)]" aria-hidden="true" />
              {clipboardBusy ? "Memproses…" : "Tempel"}
            </button>
            <button
              type="button"
              aria-expanded={showScan}
              aria-label={showScan ? "Tutup pemindai" : "Pindai gambar"}
              onClick={() => {
                setShowAdd(false);
                if (showScan) closeScanner();
                else setShowScan(true);
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
            >
              {showScan ? <X className="size-4" aria-hidden="true" /> : <Camera className="size-4 text-[var(--accent)]" aria-hidden="true" />}
              {showScan ? "Tutup" : "Pindai"}
            </button>
            <button
              type="button"
              aria-expanded={showAdd}
              aria-label={showAdd ? "Tutup formulir tambah" : "Tambah bookmark"}
              onClick={() => {
                closeScanner();
                setShowAdd((v) => !v);
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
            >
              {showAdd ? <X className="size-4" aria-hidden="true" /> : <Plus className="size-4" aria-hidden="true" />}
              {showAdd ? "Tutup" : "Tambah"}
            </button>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || visibleIds.length === 0}
            onClick={() =>
              setSelectedIds(allVisibleSelected ? [] : visibleIds)
            }
            aria-pressed={allVisibleSelected}
            className={`inline-flex min-h-9 items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors disabled:opacity-40 ${
              allVisibleSelected
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                : "border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
            }`}
          >
            {allVisibleSelected ? (
              <CheckSquare className="w-3.5 h-3.5" />
            ) : (
              <Square className="w-3.5 h-3.5 text-[var(--muted)]" />
            )}
            {selectedItems.length > 0
              ? `${selectedItems.length} dipilih`
              : "Pilih Semua"}
          </button>

          {selectedItems.length > 0 && (
            <>
              <button
                type="button"
                disabled={deletingSelected}
                onClick={() => void handleDeleteSelected()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-rose-500 disabled:opacity-50 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                {deletingSelected
                  ? "Menghapus…"
                  : `Hapus Terpilih (${selectedItems.length})`}
              </button>
              <button
                type="button"
                disabled={deletingSelected}
                onClick={() => setSelectedIds([])}
                className="px-3 py-2 text-xs font-medium text-[var(--muted)] hover:text-[var(--foreground)] rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--accent)] disabled:opacity-50"
              >
                Batal Pilih
              </button>
            </>
          )}
        </div>
      </BookmarkTextExport>

      {banner && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{banner}</span>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      {showPasteField && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void importClipboard(async () => ({ text: pasteDraft }));
          }}
          className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="bookmark-clipboard-paste" className="text-sm font-semibold">Tempel dari clipboard</label>
            <button type="button" onClick={() => setShowPasteField(false)} className="min-h-9 px-2 text-xs text-[var(--muted)]">
              Tutup
            </button>
          </div>
          <textarea
            id="bookmark-clipboard-paste"
            ref={pasteFieldRef}
            rows={2}
            value={pasteDraft}
            onChange={(event) => setPasteDraft(event.target.value)}
            onPaste={handleManualPaste}
            disabled={clipboardBusy}
            placeholder="Tekan Ctrl+V atau gunakan menu Tempel"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-sm"
          />
          {pasteDraft.trim() && (
            <button type="submit" disabled={clipboardBusy} className="min-h-9 rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-fg)] disabled:opacity-50">
              Simpan Teks
            </button>
          )}
        </form>
      )}

      {/* Screenshot OCR Scanner */}
      {showScan && (
        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-5 space-y-3 shadow-xs">
          <div className="flex items-center justify-between pb-2 border-b border-stone-100 dark:border-stone-800">
            <div>
              <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Scan Kotoba dari Screenshot ke Bookmark
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Paste (Ctrl+V) atau unggah gambar untuk mengekstrak Kanji, Katakana, dan Hiragana
              </p>
            </div>
            <button
              type="button"
              onClick={closeScanner}
              aria-label="Tutup scanner"
              className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <ScreenshotScanPanel
            saveTarget="bookmark"
            allowCrop
            clipboardImage={clipboardImage}
            onBookmarksSaved={(count) => {
              closeScanner();
              setStatusFilter("pending");
              setBanner(`Berhasil menambahkan ${count} kotoba dari screenshot ke Bookmark!`);
              void loadData();
            }}
          />
        </div>
      )}

      {/* Quick Add Form */}
      {showAdd && (
        <form
          onSubmit={handleAddSubmit}
          className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-5 space-y-4 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-100 dark:border-stone-800">
            <span className="text-sm font-semibold">
              Tambah ke Bookmark
            </span>
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-100 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800">
              {(["kotoba", "bunpou"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setAddKind(k);
                    setAddSubLabel("");
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    addKind === k
                      ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs"
                      : "text-[var(--muted)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {k === "kotoba" ? "Kotoba" : "Bunpou"}
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                {addKind === "kotoba" ? "Kata (Kanji / Kana) *" : "Pola Kalimat *"}
              </label>
              <input
                type="text"
                required
                value={addTerm}
                onChange={(e) => setAddTerm(e.target.value)}
                placeholder={
                  addKind === "kotoba" ? "contoh: 覚える" : "contoh: ～てばかりいる"
                }
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                {addKind === "kotoba" ? "Cara Baca (Opsional)" : "Koneksi (Opsional)"}
              </label>
              <input
                type="text"
                value={addReading}
                onChange={(e) => setAddReading(e.target.value)}
                placeholder={
                  addKind === "kotoba"
                    ? "contoh: おぼえる"
                    : "contoh: Vて + ばかりいる"
                }
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAddDetails((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200 transition-colors"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                showAddDetails ? "rotate-180" : ""
              }`}
            />
            {showAddDetails
              ? "Sembunyikan detail tambahan"
              : "Tambah detail opsional (arti, contoh, tag...)"}
          </button>

          {showAddDetails && (
            <div className="space-y-3 pt-1">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                    Arti
                  </label>
                  <input
                    type="text"
                    value={addMeaning}
                    onChange={(e) => setAddMeaning(e.target.value)}
                    placeholder="Arti dalam bahasa Indonesia / Inggris..."
                    className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                    {addKind === "kotoba" ? "Jenis Kata" : "Level JLPT"}
                  </label>
                  <ModernSelect
                    options={addKind === "kotoba" ? KOTOBA_POS : BUNPOU_JLPT}
                    value={addSubLabel}
                    onChange={setAddSubLabel}
                    placeholder="Pilih..."
                    emptyLabel="Tidak dipilih"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                    Contoh Kalimat (+ Furigana)
                  </label>
                  <textarea
                    rows={2}
                    value={addExample}
                    onChange={(e) => setAddExample(e.target.value)}
                    placeholder="毎日[まいにち]単語[たんご]を覚[おぼ]えます。"
                    className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                    Catatan / Nuansa
                  </label>
                  <textarea
                    rows={2}
                    value={addNotes}
                    onChange={(e) => setAddNotes(e.target.value)}
                    placeholder="Catatan penggunaan, perbedaan, mnemonic..."
                    className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                    Sumber URL (Opsional)
                  </label>
                  <input
                    type="url"
                    value={addSourceUrl}
                    onChange={(e) => setAddSourceUrl(e.target.value)}
                    placeholder="https://jisho.org/..."
                    className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1">
                    Tag (pisah koma, opsional)
                  </label>
                  <input
                    type="text"
                    value={addTags}
                    onChange={(e) => setAddTags(e.target.value)}
                    placeholder="mis. online, N3, anime"
                    className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-4 py-2 rounded-xl text-xs font-medium text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingAdd}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {savingAdd ? "Menyimpan..." : "Simpan"}
            </button>
          </div>
        </form>
      )}

      {/* Target Deck Bar for Promoting */}
      {statusFilter === "pending" && items.length > 0 && (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-3.5 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCreateReverse((v) => !v)}
              aria-pressed={createReverse}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                createReverse
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                  : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              {createReverse ? (
                <CheckSquare className="w-3.5 h-3.5" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
              Bolak-balik
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:flex-1 sm:justify-end">
            <div className="w-full sm:w-64">
              <DeckSelect
                decks={decks}
                value={targetDeckId}
                onChange={setTargetDeckId}
                placeholder="Pilih deck tujuan..."
                allowCreate
                onDeckCreated={(newDeck) => {
                  setDecks((prev) =>
                    prev.some((d) => d.id === newDeck.id)
                      ? prev
                      : [...prev, newDeck]
                  );
                  setTargetDeckId(newDeck.id);
                }}
              />
            </div>
            <button
              type="button"
              disabled={promoting || selectedPendingIds.length === 0 || !targetDeckId}
              onClick={() => handlePromote(selectedPendingIds)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40 transition-colors shrink-0 shadow-xs"
            >
              <ArrowRightCircle className="w-4 h-4" />
              {promoting
                ? "Memindahkan..."
                : `Ke Deck (${selectedPendingIds.length})`}
            </button>
          </div>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 dark:border-stone-800 p-10 text-center space-y-2">
          <Bookmark className="w-8 h-8 text-stone-300 dark:text-stone-700 mx-auto" />
          <p className="text-sm font-medium text-stone-600 dark:text-stone-300">
            {statusFilter === "pending"
              ? "Bookmark masih kosong."
              : "Belum ada item yang dipindahkan ke deck."}
          </p>
          <p className="text-xs text-stone-400">
            Klik &ldquo;Tambah&rdquo; atau minta AI via MCP untuk menyimpan
            Kotoba/Bunpou yang ditemukan online.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            const isEditing = editingId === item.id;
            const isBunpou = item.kind === "bunpou";

            return (
              <div
                key={item.id}
                className={`rounded-2xl bg-[var(--surface)] border p-3 sm:p-4 transition-colors ${
                  isSelected
                    ? "border-[var(--accent)]"
                    : "border-[var(--border)]"
                }`}
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <div className="grid sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={editDraft.term ?? ""}
                        onChange={(e) =>
                          setEditDraft((d) => ({ ...d, term: e.target.value }))
                        }
                        placeholder="Kata / Pola"
                        className="rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-1.5 text-sm"
                      />
                      <input
                        type="text"
                        value={editDraft.reading ?? ""}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            reading: e.target.value,
                          }))
                        }
                        placeholder="Cara Baca / Koneksi"
                        className="rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-1.5 text-sm"
                      />
                      <ModernSelect
                        options={isBunpou ? BUNPOU_JLPT : KOTOBA_POS}
                        value={editDraft.subLabel ?? ""}
                        onChange={(val) =>
                          setEditDraft((d) => ({ ...d, subLabel: val }))
                        }
                        placeholder="Pilih..."
                      />
                    </div>
                    <input
                      type="text"
                      value={editDraft.meaning ?? ""}
                      onChange={(e) =>
                        setEditDraft((d) => ({ ...d, meaning: e.target.value }))
                      }
                      placeholder="Arti"
                      className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-1.5 text-sm"
                    />
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <textarea
                        rows={2}
                        value={editDraft.example ?? ""}
                        onChange={(e) =>
                          setEditDraft((d) => ({
                            ...d,
                            example: e.target.value,
                          }))
                        }
                        placeholder="Contoh kalimat"
                        className="rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-1.5 text-xs"
                      />
                      <textarea
                        rows={2}
                        value={editDraft.notes ?? ""}
                        onChange={(e) =>
                          setEditDraft((d) => ({ ...d, notes: e.target.value }))
                        }
                        placeholder="Catatan"
                        className="rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 rounded-lg text-xs text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => handleSaveEdit(item.id)}
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
                      >
                        {savingEdit ? "Menyimpan..." : "Simpan"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2 sm:gap-3">
                    {(
                      <button
                        type="button"
                        onClick={() => toggleSelect(item.id)}
                        className="mt-0.5 p-1 rounded-md text-[var(--muted)] hover:text-[var(--accent)] shrink-0 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                        aria-label={`Pilih ${item.term}`}
                        aria-pressed={isSelected}
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    )}

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <TypeIcon kind={item.kind} plain />
                        <span className="text-base font-semibold text-[var(--foreground)] break-words [overflow-wrap:anywhere]">
                          {item.term}
                        </span>
                        {item.reading && (
                          <span className="text-xs text-[var(--muted)] break-words [overflow-wrap:anywhere]">
                            {item.reading}
                          </span>
                        )}
                        {item.subLabel && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                            {item.subLabel}
                          </span>
                        )}
                        {item.status === "promoted" && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                            Di Deck
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => speakJapanese(item.term)}
                          className={`p-1.5 rounded-md focus-visible:outline-2 focus-visible:outline-[var(--accent)] transition-colors ${
                            isSpeakingText(item.term)
                              ? "text-rose-500 bg-rose-50 dark:bg-rose-950/40"
                              : "text-stone-400 hover:text-[var(--accent)] hover:bg-stone-100 dark:hover:bg-stone-800"
                          }`}
                          title={
                            isSpeakingText(item.term)
                              ? "Hentikan suara"
                              : "Dengarkan pengucapan"
                          }
                        >
                          {isSpeakingText(item.term) ? (
                            <Square className="w-3 h-3 fill-current" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      {item.meaning && (
                        <p className="text-sm text-stone-700 dark:text-stone-200">
                          {item.meaning}
                        </p>
                      )}

                      {item.example && (
                        <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 px-3.5 py-2.5 text-base text-stone-900 dark:text-stone-100 leading-relaxed">
                          <FuriganaText text={item.example} />
                        </div>
                      )}

                      {item.notes && (
                        <p className="text-xs text-stone-500 dark:text-stone-400 whitespace-pre-line">
                          {item.notes}
                        </p>
                      )}

                      {(item.sourceUrl || item.tags) && <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {item.sourceUrl && (
                          <a
                            href={item.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" />
                            Sumber
                          </a>
                        )}
                        {item.tags &&
                          item.tags
                            .split(",")
                            .map((t) => t.trim())
                            .filter(Boolean)
                            .map((tag) => (
                              <span
                                key={tag}
                                className="text-[10px] px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400"
                              >
                                #{tag}
                              </span>
                            ))}
                      </div>}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {item.status === "pending" && (
                        <button
                          type="button"
                          disabled={promoting || !targetDeckId}
                          onClick={() => handlePromote([item.id])}
                          title="Pindahkan ke deck terpilih"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] text-[var(--accent)] text-xs font-semibold disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-[var(--accent)] transition-colors"
                        >
                          <ArrowRightCircle className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Ke Deck</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setEditDraft({
                            term: item.term,
                            reading: item.reading,
                            subLabel: item.subLabel,
                            meaning: item.meaning,
                            example: item.example,
                            notes: item.notes,
                          });
                        }}
                        title="Edit"
                        aria-label={`Edit ${item.term}`}
                        className="p-2 rounded-lg text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        title="Hapus"
                        aria-label={`Hapus ${item.term}`}
                        className="p-2 rounded-lg text-[var(--muted)] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
