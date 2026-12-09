"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckSquare, GraduationCap, Square, X } from "lucide-react";

export interface StudyPickerDeck {
  id: string;
  name: string;
  cardCount: number;
  newCount: number;
  learningCount: number;
  reviewDueCount: number;
}

interface StudyPickerModalProps {
  open: boolean;
  onClose: () => void;
  parentDeckId: string;
  parentDeckName: string;
  subdecks: StudyPickerDeck[];
}

export function StudyPickerModal({
  open,
  onClose,
  parentDeckId,
  parentDeckName,
  subdecks,
}: StudyPickerModalProps) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    subdecks.map((s) => s.id)
  );
  const [mode, setMode] = useState<"fsrs" | "extra_ahead" | "free">("fsrs");

  useEffect(() => {
    if (!open) return;
    setSelectedIds(subdecks.map((s) => s.id));
    setMode("fsrs");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, parentDeckId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const totalSelectedCards = useMemo(() => {
    return subdecks
      .filter((s) => selectedIds.includes(s.id))
      .reduce((acc, s) => acc + s.cardCount, 0);
  }, [subdecks, selectedIds]);

  if (!open) return null;

  function toggleId(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function handleStart() {
    if (selectedIds.length === 0) return;
    // Also include parentDeckId so any direct cards in parent aren't missed if all selected
    const ids =
      selectedIds.length === subdecks.length
        ? [parentDeckId, ...selectedIds]
        : selectedIds;
    const qs = new URLSearchParams({
      mode,
      deckIds: ids.join(","),
    });
    onClose();
    router.push(`/study/${parentDeckId}?${qs.toString()}`);
  }

  const allSelected =
    subdecks.length > 0 && selectedIds.length === subdecks.length;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-5 space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-100 dark:border-stone-800">
          <div className="min-w-0">
            <h2 className="text-base font-bold tracking-tight truncate">
              Belajar: {parentDeckName}
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Pilih subdeck untuk review harian atau mingguan
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-8 h-8 rounded-lg border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Select All / Clear */}
        <div className="flex items-center justify-between text-xs">
          <span className="text-stone-500 dark:text-stone-400">
            {selectedIds.length} dari {subdecks.length} subdeck •{" "}
            <span className="font-semibold text-stone-700 dark:text-stone-200 tabular-nums">
              {totalSelectedCards} kartu
            </span>
          </span>
          <button
            type="button"
            onClick={() =>
              setSelectedIds(allSelected ? [] : subdecks.map((s) => s.id))
            }
            className="font-semibold text-amber-600 dark:text-amber-400 hover:underline"
          >
            {allSelected ? "Hapus semua" : "Pilih semua"}
          </button>
        </div>

        {/* Subdeck Checklist */}
        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
          {subdecks.map((sub) => {
            const checked = selectedIds.includes(sub.id);
            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => toggleId(sub.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left text-xs transition-colors ${
                  checked
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                    : "border-stone-200 dark:border-stone-800 hover:bg-stone-50 dark:hover:bg-stone-800/60"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {checked ? (
                    <CheckSquare className="w-4 h-4 text-[var(--accent)] shrink-0" />
                  ) : (
                    <Square className="w-4 h-4 text-stone-400 shrink-0" />
                  )}
                  <span className="font-medium truncate">{sub.name}</span>
                </span>

                <span className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800/90 text-[11px] font-semibold tabular-nums">
                    <span className="text-sky-600 dark:text-sky-400">
                      {sub.newCount}
                    </span>
                    <span className="text-rose-600 dark:text-rose-400">
                      {sub.learningCount}
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {sub.reviewDueCount}
                    </span>
                  </span>
                  <span className="text-[11px] text-stone-400 tabular-nums">
                    {sub.cardCount}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Mode Selection */}
        <div className="space-y-2 pt-3 border-t border-stone-100 dark:border-stone-800">
          <div className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
            Mode Belajar
          </div>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-stone-100 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800">
            {(
              [
                { id: "fsrs", label: "FSRS Due" },
                { id: "extra_ahead", label: "Extra / Ahead" },
                { id: "free", label: "Semua (Knowt)" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                  mode === m.id
                    ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs"
                    : "text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          disabled={selectedIds.length === 0}
          onClick={handleStart}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40 transition-colors"
        >
          <GraduationCap className="w-4 h-4" />
          Mulai Belajar ({totalSelectedCards} kartu)
        </button>
      </div>
    </div>
  );
}
