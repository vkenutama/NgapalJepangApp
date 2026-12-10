"use client";

import Link from "next/link";
import { BookOpen, GraduationCap, Sparkles, X, Zap } from "lucide-react";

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
  const rowClass = [
    "group flex min-h-16 w-full items-center gap-3 rounded-2xl border",
    "border-[var(--border)] bg-[var(--surface)] px-3.5 py-3 text-left transition-colors",
    "hover:border-[var(--accent)]/45 hover:bg-[var(--surface-muted)]",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
  ].join(" ");

  const modes = [
    {
      id: "fsrs",
      label: "Review terjadwal",
      description: "Kartu yang sudah jatuh tempo",
      icon: GraduationCap,
      color: "bg-indigo-100 text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-300",
    },
    {
      id: "learn",
      label: "Belajar terpandu",
      description: "Kenali kartu baru secara bertahap",
      icon: BookOpen,
      color: "bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300",
    },
    {
      id: "ahead",
      label: "Latihan lebih awal",
      description: "Tinjau kartu yang segera jatuh tempo",
      icon: Zap,
      color: "bg-rose-100 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300",
    },
    {
      id: "free",
      label: "Latihan bebas",
      description: "Tanpa mengubah jadwal review",
      icon: Sparkles,
      color: "bg-teal-100 text-teal-700 dark:bg-teal-400/15 dark:text-teal-300",
    },
  ];

  function modeContent(mode: (typeof modes)[number]) {
    const Icon = mode.icon;
    const description =
      mode.id === "fsrs" && hasSubdecks
        ? "Pilih deck yang ingin direview"
        : mode.description;

    return (
      <>
        <span
          className={
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl " +
            mode.color
          }
        >
          <Icon className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-[var(--foreground)]">
            {mode.label}
          </span>
          <span className="mt-0.5 block text-xs text-[var(--muted)]">
            {description}
          </span>
        </span>
        {mode.id === "fsrs" && (
          <span className="text-xs font-semibold tabular-nums text-[var(--accent)]">
            {readyCount} kartu
          </span>
        )}
      </>
    );
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="study-mode-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md space-y-4 overflow-y-auto rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="study-mode-title"
              className="font-editorial text-lg font-bold text-[var(--foreground)]"
            >
              Pilih Mode Sesi
            </h2>
            <p className="mt-1 truncate text-sm text-[var(--muted)]">
              {deckName} · {cardCount} kartu
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pilihan mode"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          {modes.map((mode) => {
            const content = modeContent(mode);
            const pickSubdecks = onPickSubdecks;
            if (mode.id === "fsrs" && hasSubdecks && pickSubdecks) {
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    pickSubdecks();
                  }}
                  className={rowClass}
                >
                  {content}
                </button>
              );
            }

            const href =
              mode.id === "fsrs"
                ? "/study/" + deckId + "?mode=fsrs"
                : mode.id === "learn"
                  ? "/learn/" + deckId
                  : mode.id === "ahead"
                    ? "/study/" + deckId + "?mode=extra_ahead"
                    : "/study/" + deckId + "?mode=free";

            return (
              <Link
                key={mode.id}
                href={href}
                onClick={onClose}
                className={rowClass}
              >
                {content}
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
