"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { matchesSearchQuery } from "@/lib/search";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  Languages,
  Layers,
  Plus,
  ScrollText,
  Search,
  Sparkles,
} from "lucide-react";

export interface DeckSelectItem {
  id: string;
  name: string;
  parentId?: string | null;
  category?: string;
  cardCount?: number;
}

interface DeckSelectProps {
  decks: DeckSelectItem[];
  value: string;
  onChange: (deckId: string) => void;
  allowRootOption?: boolean;
  rootLabel?: string;
  placeholder?: string;
  direction?: "down" | "up";
  allowCreate?: boolean;
  onDeckCreated?: (deck: DeckSelectItem) => void;
}

const CAT_DOT: Record<string, string> = {
  bunpou: "bg-rose-500",
  kotoba: "bg-teal-500",
  mixed: "bg-indigo-500",
};

const CAT_LABEL: Record<string, string> = {
  bunpou: "Bunpou",
  kotoba: "Kotoba",
  mixed: "Campuran",
};

export function DeckSelect({
  decks,
  value,
  onChange,
  allowRootOption = false,
  rootLabel = "Deck Utama (Tanpa Induk)",
  placeholder = "Pilih deck...",
  direction = "down",
  allowCreate = false,
  onDeckCreated,
}: DeckSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim());
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [creatingMode, setCreatingMode] = useState(false);
  const [newName, setNewName] = useState("");
  const [newParentId, setNewParentId] = useState("");
  const [newCategory, setNewCategory] = useState<"mixed" | "bunpou" | "kotoba">("mixed");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const canCreate = allowCreate || Boolean(onDeckCreated);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const allOrderedItems = useMemo(() => {
    const byParent = new Map<string | null, DeckSelectItem[]>();
    for (const d of decks) {
      const key = d.parentId ?? null;
      const arr = byParent.get(key) ?? [];
      arr.push(d);
      byParent.set(key, arr);
    }

    const result: (DeckSelectItem & { depth: number })[] = [];
    const visited = new Set<string>();

    function walk(parentId: string | null, depth: number) {
      for (const d of byParent.get(parentId) ?? []) {
        if (visited.has(d.id)) continue;
        visited.add(d.id);
        result.push({ ...d, depth });
        walk(d.id, depth + 1);
      }
    }

    walk(null, 0);
    for (const d of decks) {
      if (!visited.has(d.id)) result.push({ ...d, depth: 0 });
    }

    return result;
  }, [decks]);

  const hasChildrenSet = useMemo(() => {
    const set = new Set<string>();
    for (const d of decks) {
      if (d.parentId) set.add(d.parentId);
    }
    return set;
  }, [decks]);

  const orderedItems = useMemo(() => {
    if (debouncedSearch) {
      return allOrderedItems.filter((d) => matchesSearchQuery(debouncedSearch, d.name));
    }

    // Hide subdecks by default unless their parent chain is expanded
    const parentMap = new Map<string, string | null>();
    for (const d of decks) parentMap.set(d.id, d.parentId ?? null);

    return allOrderedItems.filter((d) => {
      let currParent = d.parentId ?? null;
      while (currParent) {
        if (!expandedIds.has(currParent)) return false;
        currParent = parentMap.get(currParent) ?? null;
      }
      return true;
    });
  }, [allOrderedItems, decks, expandedIds, debouncedSearch]);

  function toggleExpand(deckId: string, e: React.MouseEvent) {
    e.stopPropagation();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(deckId)) next.delete(deckId);
      else next.add(deckId);
      return next;
    });
  }

  function openCreateMode() {
    setNewName(search.trim());
    setNewParentId("");
    setNewCategory("mixed");
    setCreateError(null);
    setCreatingMode(true);
  }

  async function handleCreateDeck() {
    const trimmed = newName.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/decks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmed,
          category: newCategory,
          parentId: newParentId || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCreateError(data.error || "Gagal membuat deck baru.");
        return;
      }
      const created: DeckSelectItem = {
        id: data.deck.id,
        name: data.deck.name,
        parentId: data.deck.parentId ?? null,
        category: data.deck.category ?? newCategory,
        cardCount: 0,
      };
      onDeckCreated?.(created);
      onChange(created.id);
      window.dispatchEvent(new CustomEvent("ngapal:note-added"));
      setNewName("");
      setNewParentId("");
      setCreatingMode(false);
      setOpen(false);
    } catch {
      setCreateError("Tidak dapat terhubung ke server.");
    } finally {
      setCreating(false);
    }
  }

  const selectedDeck = decks.find((d) => d.id === value);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          setOpen((v) => !v);
          setSearch("");
          setCreatingMode(false);
          setCreateError(null);
        }}
        className="w-full flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--muted)]/60 px-3 py-2 text-sm text-left transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
      >
        <span className="flex items-center gap-2 min-w-0">
          {selectedDeck ? (
            <>
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  CAT_DOT[selectedDeck.category ?? "mixed"] ?? CAT_DOT.mixed
                }`}
              />
              <span className="truncate font-medium">
                {selectedDeck.name}
              </span>
            </>
          ) : (
            <>
              <Folder className="w-4 h-4 text-stone-400 shrink-0" />
              <span className="truncate text-stone-500 dark:text-stone-400">
                {allowRootOption ? rootLabel : placeholder}
              </span>
            </>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-stone-400 shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          id={panelId}
          role="group"
          aria-label="Daftar deck"
          className={`absolute left-0 right-0 z-50 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xl ${
            creatingMode ? "overflow-visible" : "overflow-hidden"
          } ${
            direction === "up" ? "bottom-full mb-1.5" : "top-full mt-1.5"
          }`}
        >
          {creatingMode ? (
            <div className="p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-stone-100 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => {
                    setCreatingMode(false);
                    setCreateError(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Kembali
                </button>
                <span className="text-xs font-semibold text-stone-700 dark:text-stone-200">
                  Deck / Subdeck Baru
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-stone-500 mb-1">
                  Nama Deck / Subdeck
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      handleCreateDeck();
                    }
                  }}
                  placeholder="Contoh: N3 Bab 1"
                  autoFocus
                  className="w-full rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900/70 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-stone-500 mb-1">
                  Induk Deck (opsional, untuk Subdeck)
                </label>
                <DeckSelect
                  decks={decks}
                  value={newParentId}
                  onChange={setNewParentId}
                  allowRootOption
                  rootLabel="Deck Utama (Tanpa Induk)"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-stone-500 mb-1">
                  Kategori
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-stone-100 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800">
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
                      onClick={() => setNewCategory(cat.id)}
                      className={`py-1 rounded-md text-[11px] font-medium transition-colors ${
                        newCategory === cat.id
                          ? "bg-white dark:bg-[#232329] text-stone-900 dark:text-stone-100 shadow-xs"
                          : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {createError && (
                <div className="rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-200">
                  {createError}
                </div>
              )}

              <div className="flex justify-end gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setCreatingMode(false);
                    setCreateError(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-xs text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={creating || !newName.trim()}
                  onClick={handleCreateDeck}
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  {creating ? "Menyimpan..." : "Buat & Pilih"}
                </button>
              </div>
            </div>
          ) : (
            <>
              {decks.length > 4 && (
                <div className="p-2 border-b border-stone-100 dark:border-stone-800">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Cari deck..."
                      autoFocus
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-stone-50 dark:bg-stone-900/70 text-xs focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                    />
                  </div>
                </div>
              )}

              <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
                {allowRootOption && !search.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange("");
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors ${
                      value === ""
                        ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                        : "text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800/70"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Folder className="w-3.5 h-3.5 text-stone-400" />
                      {rootLabel}
                    </span>
                    {value === "" && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
                  </button>
                )}

                {orderedItems.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-stone-400">
                    Deck tidak ditemukan
                  </div>
                ) : (
                  orderedItems.map((d) => {
                    const isSelected = value === d.id;
                    const cat = d.category ?? "mixed";
                    const hasChildren = hasChildrenSet.has(d.id);
                    const isExpanded = expandedIds.has(d.id);
                    return (
                      <div
                        key={d.id}
                        style={{ paddingLeft: `${10 + d.depth * 14}px` }}
                        className="flex items-center gap-1.5"
                      >
                        {hasChildren && !search.trim() ? (
                          <button
                            type="button"
                            onClick={(e) => toggleExpand(d.id, e)}
                            title={isExpanded ? "Sembunyikan subdeck" : "Tampilkan subdeck"}
                            aria-label={isExpanded ? `Sembunyikan subdeck ${d.name}` : `Tampilkan subdeck ${d.name}`}
                            aria-expanded={isExpanded}
                            className="p-0.5 rounded-md text-stone-400 hover:text-stone-800 dark:hover:text-stone-100 hover:bg-stone-200/70 dark:hover:bg-stone-700/70 transition-colors shrink-0"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                        ) : d.depth > 0 ? (
                          <span aria-hidden="true" className="text-stone-400 text-[11px] pl-1">↳</span>
                        ) : (
                          <Layers className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                        )}
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            onChange(d.id);
                            setOpen(false);
                          }}
                          className={`min-w-0 flex-1 flex items-center justify-between gap-1.5 pr-2.5 py-2 rounded-xl text-xs text-left transition-colors ${
                            isSelected
                              ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                              : "text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800/70"
                          }`}
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              CAT_DOT[cat] ?? CAT_DOT.mixed
                            }`}
                          />
                          <span className="truncate">{d.name}</span>
                        </span>

                        <span className="flex items-center gap-1.5 shrink-0">
                          <span
                            title={CAT_LABEL[cat] ?? "Deck"}
                            aria-label={CAT_LABEL[cat] ?? "Deck"}
                            className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-stone-100 dark:bg-stone-800"
                          >
                            {cat === "bunpou" ? (
                              <ScrollText className="w-3 h-3 text-indigo-500 dark:text-indigo-400" />
                            ) : cat === "kotoba" ? (
                              <Languages className="w-3 h-3 text-sky-500 dark:text-sky-400" />
                            ) : (
                              <Sparkles className="w-3 h-3 text-emerald-500 dark:text-emerald-400" />
                            )}
                          </span>
                          {typeof d.cardCount === "number" && (
                            <span className="text-[10px] text-stone-400 tabular-nums">
                              {d.cardCount}
                            </span>
                          )}
                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                          )}
                        </span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              {canCreate && (
                <div className="p-1.5 border-t border-stone-100 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-900/40">
                  <button
                    type="button"
                    onClick={openCreateMode}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {search.trim()
                        ? `Buat "${search.trim()}" sebagai Deck / Subdeck Baru`
                        : "Buat Deck / Subdeck Baru"}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
