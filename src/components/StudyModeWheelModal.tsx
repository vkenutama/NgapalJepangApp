"use client";

import React from "react";
import Link from "next/link";
import {
  BookOpen,
  GraduationCap,
  Play,
  Sparkles,
  X,
  Zap,
} from "lucide-react";

interface StudyModeWheelModalProps {
  deckId: string;
  deckName: string;
  cardCount: number;
  readyCount: number;
  hasSubdecks?: boolean;
  onPickSubdecks?: () => void;
  onClose: () => void;
}

export function StudyModeWheelModal({
  deckId,
  deckName,
  cardCount,
  readyCount,
  hasSubdecks = false,
  onPickSubdecks,
  onClose,
}: StudyModeWheelModalProps) {
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-6 space-y-5"
      >
        <div className="flex items-center justify-between">
          <div className="min-w-0">
            <h2 className="text-base font-bold font-editorial text-stone-900 dark:text-stone-100 truncate">
              Pilih Mode Sesi
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
              {deckName} • {cardCount} total kartu
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pilihan mode"
            className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-stone-100 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-stone-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean Geometric Circular Wheel */}
        <div className="relative mx-auto w-72 h-72 sm:w-80 sm:h-80">
          <div className="grid grid-cols-2 grid-rows-2 gap-px w-full h-full rounded-full overflow-hidden bg-stone-200 dark:bg-stone-800 border-2 border-stone-200 dark:border-stone-800 shadow-inner">
            {/* Top-Left: Review FSRS */}
            {hasSubdecks && onPickSubdecks ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPickSubdecks();
                }}
                className="group bg-white dark:bg-[#18181B] hover:bg-indigo-50/90 dark:hover:bg-indigo-950/60 flex flex-col items-center justify-center gap-1 pt-6 pr-3 pb-4 pl-7 transition-colors"
              >
                <div className="w-9 h-9 rounded-full bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <GraduationCap className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-stone-900 dark:text-stone-100">
                  Review FSRS
                </span>
                <span className="text-[10px] text-stone-500 dark:text-stone-400">
                  Pilih Subdeck
                </span>
              </button>
            ) : (
              <Link
                href={`/study/${deckId}?mode=fsrs`}
                onClick={onClose}
                className="group bg-white dark:bg-[#18181B] hover:bg-indigo-50/90 dark:hover:bg-indigo-950/60 flex flex-col items-center justify-center gap-1 pt-6 pr-3 pb-4 pl-7 transition-colors"
              >
                <div className="w-9 h-9 rounded-full bg-indigo-100 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <GraduationCap className="w-4 h-4" />
                </div>
                <span className="text-xs font-bold text-stone-900 dark:text-stone-100">
                  Review FSRS
                </span>
                <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                  {readyCount} siap review
                </span>
              </Link>
            )}

            {/* Top-Right: Belajar Kotoba */}
            <Link
              href={`/learn/${deckId}`}
              onClick={onClose}
              className="group bg-white dark:bg-[#18181B] hover:bg-emerald-50/90 dark:hover:bg-emerald-950/60 flex flex-col items-center justify-center gap-1 pt-6 pl-3 pb-4 pr-7 transition-colors"
            >
              <div className="w-9 h-9 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                <BookOpen className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold text-stone-900 dark:text-stone-100">
                Belajar
              </span>
              <span className="text-[10px] text-stone-500 dark:text-stone-400">
                Fokus Kotoba
              </span>
            </Link>

            {/* Bottom-Left: Extra / Ahead */}
            <Link
              href={`/study/${deckId}?mode=extra_ahead`}
              onClick={onClose}
              className="group bg-white dark:bg-[#18181B] hover:bg-rose-50/90 dark:hover:bg-rose-950/60 flex flex-col items-center justify-center gap-1 pb-7 pr-3 pt-3 pl-7 transition-colors"
            >
              <div className="w-9 h-9 rounded-full bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                <Zap className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold text-stone-900 dark:text-stone-100">
                Extra Ahead
              </span>
              <span className="text-[10px] text-stone-500 dark:text-stone-400">
                Review Lebih Awal
              </span>
            </Link>

            {/* Bottom-Right: Knowt Mode */}
            <Link
              href={`/study/${deckId}?mode=free`}
              onClick={onClose}
              className="group bg-white dark:bg-[#18181B] hover:bg-teal-50/90 dark:hover:bg-teal-950/60 flex flex-col items-center justify-center gap-1 pb-7 pl-3 pt-3 pr-7 transition-colors"
            >
              <div className="w-9 h-9 rounded-full bg-teal-100 dark:bg-teal-500/20 text-teal-600 dark:text-teal-300 flex items-center justify-center group-hover:scale-110 transition-transform">
                <Sparkles className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold text-stone-900 dark:text-stone-100">
                Knowt Mode
              </span>
              <span className="text-[10px] text-stone-500 dark:text-stone-400">
                Latihan Bebas
              </span>
            </Link>
          </div>

          {/* Center Wheel Hub */}
          <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white dark:bg-[#18181B] border-2 border-stone-200 dark:border-stone-700 shadow-md flex items-center justify-center">
            <Play className="w-4 h-4 text-[var(--accent)] ml-0.5" />
          </div>
        </div>
      </div>
    </div>
  );
}
