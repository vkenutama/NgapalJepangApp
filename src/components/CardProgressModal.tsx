"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Clock,
  Flame,
  Gauge,
  History,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { formatDueStatus } from "@/lib/card-sort";
import { parseFieldsJson } from "@/lib/types";

interface ReviewLogItem {
  id: string;
  mode: string;
  rating: number;
  fsrsApplied: boolean;
  responseTimeMs: number;
  challengeType: string;
  reviewedAt: string;
}

interface CardProgressDetail {
  id: string;
  state: number;
  due: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  reps: number;
  lapses: number;
  lastReview: string | null;
  suspended: boolean;
  masteryScore: number;
  masteryStage: number;
  readingHits: number;
  recallHits: number;
  avgResponseMs: number;
  reviewLogs: ReviewLogItem[];
}

interface NoteProgressResponse {
  id: string;
  fieldsJson: string;
  tags: string;
  deck: { id: string; name: string };
  noteType: {
    name: string;
    frontField: string;
    backField: string;
  };
  cards: CardProgressDetail[];
}

interface CardProgressModalProps {
  noteId: string | null;
  onClose: () => void;
}

const STATE_LABELS: Record<number, { label: string; cls: string }> = {
  0: {
    label: "Baru",
    cls: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  },
  1: {
    label: "Belajar",
    cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  },
  2: {
    label: "Review",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
  3: {
    label: "Relearning",
    cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  },
};

const MASTERY_STAGE_LABELS: Record<number, string> = {
  0: "Tahap 0 · Baru",
  1: "Tahap 1 · Pengenalan",
  2: "Tahap 2 · Pemahaman & Bacaan",
  3: "Tahap 3 · Dikuasai",
};

const RATING_META: Record<number, { label: string; cls: string }> = {
  1: {
    label: "Lagi",
    cls: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
  },
  2: {
    label: "Sulit",
    cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  },
  3: {
    label: "Baik",
    cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  },
  4: {
    label: "Mudah",
    cls: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
  },
};

function formatDateTimeId(iso: string | null): string {
  if (!iso) return "Belum pernah";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatModeLabel(mode: string): string {
  if (mode === "fsrs") return "Review FSRS";
  if (mode === "extra_ahead") return "Review lebih awal";
  if (mode.startsWith("free")) return "Latihan Bebas";
  return mode;
}

export function CardProgressModal({ noteId, onClose }: CardProgressModalProps) {
  const [note, setNote] = useState<NoteProgressResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!noteId) return;
    let active = true;
    setLoading(true);
    setError("");
    fetch(`/api/notes/${noteId}`)
      .then((r) => {
        if (!r.ok) throw new Error("Gagal memuat detail progress kartu");
        return r.json();
      })
      .then((data) => {
        if (active) setNote(data.note ?? null);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Gagal memuat progress"
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [noteId]);

  useEffect(() => {
    if (!noteId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [noteId, onClose]);

  if (!noteId) return null;

  const card = note?.cards?.[0];
  const fields = note ? parseFieldsJson(note.fieldsJson) : {};
  const front = note ? fields[note.noteType.frontField] ?? "" : "";
  const back = note ? fields[note.noteType.backField] ?? "" : "";
  const stateMeta = STATE_LABELS[card?.state ?? 0] ?? STATE_LABELS[0];
  const dueInfo = card ? formatDueStatus(card) : null;
  const accuracy =
    card && card.reps > 0
      ? Math.max(0, Math.round(((card.reps - card.lapses) / card.reps) * 100))
      : null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-5 sm:p-6 space-y-5"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold">
                Kemajuan Progress Kartu
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {note ? `${note.deck.name} · ${note.noteType.name}` : "Memuat..."}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal progress"
            className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-stone-500 dark:text-stone-400">
            Memuat data progress FSRS...
          </div>
        ) : error ? (
          <div className="py-8 text-center text-sm text-rose-500">{error}</div>
        ) : note && card ? (
          <>
            {/* Card Summary */}
            <div className="rounded-2xl bg-stone-50 dark:bg-zinc-900/70 border border-stone-200/80 dark:border-stone-800 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-50">
                    <FuriganaText text={front} mode="show" />
                  </span>
                  {fields.reading && (
                    <span className="text-sm text-amber-600 dark:text-amber-400 font-medium">
                      ({fields.reading})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${stateMeta.cls}`}
                  >
                    {stateMeta.label}
                  </span>
                  {card.suspended && (
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-stone-200 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                      Suspended
                    </span>
                  )}
                </div>
              </div>

              {back && (
                <div className="text-sm text-stone-700 dark:text-stone-300">
                  <MeaningText text={back} compact furiganaMode="show" />
                </div>
              )}
            </div>

            {/* Mastery Bar */}
            <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-stone-700 dark:text-stone-200">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
                  <span>
                    {MASTERY_STAGE_LABELS[card.masteryStage] ??
                      `Tahap ${card.masteryStage}`}
                  </span>
                </div>
                <span className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {card.masteryScore}%
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-sky-500 to-emerald-400 transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, card.masteryScore))}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                <span>Reading Hits: {card.readingHits}x</span>
                <span>Recall Hits: {card.recallHits}x</span>
              </div>
            </div>

            {/* FSRS Metrics Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/60 border border-stone-200/70 dark:border-stone-800 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                  <CalendarClock className="w-3.5 h-3.5 text-rose-500" />
                  <span>Jadwal Berikutnya</span>
                </div>
                <div className="text-sm font-bold mt-1 tabular-nums">
                  {dueInfo?.shortLabel || (dueInfo?.isDueNow ? "Siap sekarang" : "—")}
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                  {formatDateTimeId(card.due)}
                </div>
              </div>

              <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/60 border border-stone-200/70 dark:border-stone-800 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                  <RotateCcw className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Total Review & Salah</span>
                </div>
                <div className="text-sm font-bold mt-1 tabular-nums">
                  {card.reps}x{" "}
                  <span className="text-xs font-normal text-stone-500">
                    ({card.lapses}x salah)
                  </span>
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 tabular-nums">
                  {accuracy !== null ? `Akurasi: ${accuracy}%` : "Belum ada review"}
                </div>
              </div>

              <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/60 border border-stone-200/70 dark:border-stone-800 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                  <Flame className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Stabilitas Memori</span>
                </div>
                <div className="text-sm font-bold mt-1 tabular-nums">
                  {card.stability > 0 ? `${card.stability.toFixed(1)} hari` : "0 hari"}
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 tabular-nums">
                  Interval: {card.scheduledDays} hari
                </div>
              </div>

              <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/60 border border-stone-200/70 dark:border-stone-800 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                  <Gauge className="w-3.5 h-3.5 text-amber-500" />
                  <span>Kesulitan (Difficulty)</span>
                </div>
                <div className="text-sm font-bold mt-1 tabular-nums">
                  {card.difficulty > 0 ? `${card.difficulty.toFixed(1)} / 10` : "—"}
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                  Skala FSRS (1–10)
                </div>
              </div>

              <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/60 border border-stone-200/70 dark:border-stone-800 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                  <Clock className="w-3.5 h-3.5 text-sky-500" />
                  <span>Rata-rata Respon</span>
                </div>
                <div className="text-sm font-bold mt-1 tabular-nums">
                  {card.avgResponseMs > 0
                    ? `${(card.avgResponseMs / 1000).toFixed(1)} dtk`
                    : "—"}
                </div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                  Waktu menjawab
                </div>
              </div>

              <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/60 border border-stone-200/70 dark:border-stone-800 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                  <Activity className="w-3.5 h-3.5 text-stone-400" />
                  <span>Terakhir Direview</span>
                </div>
                <div className="text-xs font-semibold mt-1 leading-snug">
                  {formatDateTimeId(card.lastReview)}
                </div>
              </div>
            </div>

            {/* Review History */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                  <History className="w-3.5 h-3.5" />
                  Riwayat Review Terakhir ({card.reviewLogs.length})
                </h4>
              </div>

              {card.reviewLogs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-stone-200 dark:border-stone-800 p-5 text-center text-xs text-stone-500 dark:text-stone-400">
                  Belum ada riwayat review untuk kartu ini.
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                  {card.reviewLogs.map((log) => {
                    const rMeta = RATING_META[log.rating] ?? {
                      label: `Rating ${log.rating}`,
                      cls: "bg-stone-100 text-stone-700 dark:bg-zinc-800 dark:text-stone-300",
                    };
                    return (
                      <div
                        key={log.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-stone-200/70 dark:border-stone-800 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-full font-semibold shrink-0 ${rMeta.cls}`}
                          >
                            {rMeta.label}
                          </span>
                          <span className="font-medium text-stone-700 dark:text-stone-200 truncate">
                            {formatModeLabel(log.mode)}
                          </span>
                          <span className="text-stone-400 hidden sm:inline">
                            · {log.challengeType}
                          </span>
                          {log.fsrsApplied && (
                            <CheckCircle2
                              className="w-3.5 h-3.5 text-emerald-500 shrink-0"
                              aria-label="FSRS Applied"
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0 text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                          {log.responseTimeMs > 0 && (
                            <span>{(log.responseTimeMs / 1000).toFixed(1)}s</span>
                          )}
                          <span>{formatDateTimeId(log.reviewedAt)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
