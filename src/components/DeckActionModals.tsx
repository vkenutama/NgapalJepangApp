"use client";

import React, { useEffect, useMemo, useState } from "react";
import { FolderInput, Pencil, X } from "lucide-react";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";

export function getClientDescendantIds(
  rootId: string,
  decks: Pick<DeckSelectItem, "id" | "parentId">[]
): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const d of decks) {
    if (d.parentId) {
      const list = childrenByParent.get(d.parentId) ?? [];
      list.push(d.id);
      childrenByParent.set(d.parentId, list);
    }
  }
  const visited = new Set<string>();
  const queue = [rootId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const kid of childrenByParent.get(curr) ?? []) {
      if (!visited.has(kid)) queue.push(kid);
    }
  }
  return visited;
}

interface DeckRenameModalProps {
  deck: { id: string; name: string } | null;
  onClose: () => void;
  onSuccess: (updated: { id: string; name: string }) => void | Promise<void>;
}

export function DeckRenameModal({
  deck,
  onClose,
  onSuccess,
}: DeckRenameModalProps) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (deck) {
      setName(deck.name);
      setError(null);
    }
  }, [deck]);

  useEffect(() => {
    if (!deck) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deck, saving, onClose]);

  if (!deck) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!deck) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Nama deck tidak boleh kosong.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/decks/${deck.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal mengubah nama deck.");
        return;
      }
      await onSuccess({ id: deck.id, name: data.deck?.name ?? trimmed });
      onClose();
    } catch {
      setError("Tidak dapat terhubung ke server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      onClick={() => !saving && onClose()}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <Pencil className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                Ubah Nama Deck
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 truncate max-w-[240px]">
                {deck.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !saving && onClose()}
            aria-label="Tutup"
            className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1.5">
              Nama Baru
            </label>
            <input
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Masukkan nama deck..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200 dark:border-stone-700 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              onClick={() => !saving && onClose()}
              className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
            >
              {saving ? "Menyimpan..." : "Simpan Nama"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface DeckMoveModalProps {
  deck: { id: string; name: string; parentId?: string | null } | null;
  decks: DeckSelectItem[];
  onClose: () => void;
  onSuccess: (updated: {
    id: string;
    parentId: string | null;
  }) => void | Promise<void>;
}

export function DeckMoveModal({
  deck,
  decks,
  onClose,
  onSuccess,
}: DeckMoveModalProps) {
  const [targetParentId, setTargetParentId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (deck) {
      setTargetParentId(deck.parentId ?? "");
      setError(null);
    }
  }, [deck]);

  useEffect(() => {
    if (!deck) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deck, saving, onClose]);

  const validTargetDecks = useMemo(() => {
    if (!deck) return decks;
    const excluded = getClientDescendantIds(deck.id, decks);
    return decks.filter((d) => !excluded.has(d.id));
  }, [deck, decks]);

  if (!deck) return null;

  const unchanged = (deck.parentId ?? "") === targetParentId;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!deck) return;
    const nextParentId = targetParentId || null;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/decks/${deck.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parentId: nextParentId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal memindahkan deck.");
        return;
      }
      await onSuccess({ id: deck.id, parentId: nextParentId });
      onClose();
    } catch {
      setError("Tidak dapat terhubung ke server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      onClick={() => !saving && onClose()}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <FolderInput className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                Pindah Deck
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 truncate max-w-[240px]">
                Pindahkan <strong>{deck.name}</strong> ke lokasi baru
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !saving && onClose()}
            aria-label="Tutup"
            className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1.5">
              Lokasi / Deck Induk Tujuan
            </label>
            <DeckSelect
              decks={validTargetDecks}
              value={targetParentId}
              onChange={setTargetParentId}
              allowRootOption
              rootLabel="Deck Utama (Tanpa Induk)"
              placeholder="Pilih deck tujuan..."
            />
            <p className="mt-1.5 text-[11px] text-stone-500 dark:text-stone-400">
              Seluruh kartu dan subdeck di dalam{" "}
              <span className="font-medium">{deck.name}</span> akan ikut
              dipindahkan.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              onClick={() => !saving && onClose()}
              className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || unchanged}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
            >
              {saving ? "Memindahkan..." : "Pindahkan Deck"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface NoteMoveModalProps {
  note: { id: string; label: string; deckId: string } | null;
  decks: DeckSelectItem[];
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
}

export function NoteMoveModal({
  note,
  decks,
  onClose,
  onSuccess,
}: NoteMoveModalProps) {
  const [targetDeckId, setTargetDeckId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (note) {
      setTargetDeckId(note.deckId);
      setError(null);
    }
  }, [note]);

  useEffect(() => {
    if (!note) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [note, saving, onClose]);

  if (!note) return null;

  const unchanged = !targetDeckId || targetDeckId === note.deckId;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!note || unchanged) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deckId: targetDeckId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Gagal memindahkan kartu.");
        return;
      }
      await onSuccess();
      onClose();
    } catch {
      setError("Tidak dapat terhubung ke server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      onClick={() => !saving && onClose()}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <FolderInput className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                Pindahkan Kartu
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 truncate max-w-[240px]">
                {note.label}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => !saving && onClose()}
            aria-label="Tutup"
            className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1.5">
              Deck / Subdeck Tujuan
            </label>
            <DeckSelect
              decks={decks}
              value={targetDeckId}
              onChange={setTargetDeckId}
              placeholder="Pilih deck tujuan..."
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              onClick={() => !saving && onClose()}
              className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || unchanged}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
            >
              {saving ? "Memindahkan..." : "Pindahkan Kartu"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
