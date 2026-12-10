"use client";

import { useEffect, useRef, useState } from "react";
import { BookOpen, CalendarClock, Clock3, Eye, EyeOff, Sparkles, Volume2, X } from "lucide-react";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { formatPartOfSpeech, type FieldDef, type NoteFields } from "@/lib/types";
import type { StudyFieldRoles } from "@/lib/deck-field-layout";
import { formatDueStatus } from "@/lib/card-sort";
import { useTts } from "@/components/TtsProvider";
import { useFurigana, type FuriganaMode } from "@/components/FuriganaProvider";
import { stripFurigana } from "@/lib/furigana";
import { ContextSentenceText } from "@/components/ContextSentenceText";
import { parseCardSkillStats, SKILL_LABELS, type CoreSkillKey } from "@/lib/skill-mastery";

export interface ReviewCardDetail {
    front: string;
    back: string;
    reading: string;
    deckName: string;
    fields: NoteFields;
    fieldDefs: FieldDef[];
    fieldRoles: StudyFieldRoles;
    learningStats: {
      state: number;
      due: string;
      reps: number;
      lapses: number;
      stability: number;
      difficulty: number;
      scheduledDays: number;
      lastReview: string | null;
      suspended: boolean;
      avgResponseMs: number;
      readingHits: number;
      recallHits: number;
      masteryScore: number;
      masteryStage: number;
      skillStatsJson?: string | null;
    };
}

interface ReviewCardDetailModalProps {
  card: ReviewCardDetail;
  onClose: () => void;
}

function formatDate(value: string) {
  return new Date(value).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function ReviewCardDetailModal({ card, onClose }: ReviewCardDetailModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { toggleSpeak, isSpeakingText } = useTts();
  const { furiganaMode: globalFuriganaMode } = useFurigana();
  const [furiganaOverride, setFuriganaOverride] = useState<FuriganaMode | null>(null);
  const furiganaMode = furiganaOverride ?? globalFuriganaMode;
  const furiganaLabels: Record<FuriganaMode, string> = { show: "Tampil", hover: "Hover", hide: "Sembunyi" };
  const frontText = card.reading && !/[\[<]/.test(card.front) && /[\u3400-\u9fff]/.test(card.front)
    ? `${card.front}[${stripFurigana(card.reading)}]`
    : card.front;

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  const primaryKeys = new Set([card.fieldRoles.frontField, card.fieldRoles.meaningField, card.fieldRoles.readingField, "partOfSpeech", "jlptLevel"]);
  const filledFields = card.fieldDefs.filter((field) => !primaryKeys.has(field.key) && card.fields[field.key]?.trim());
  const stats = card.learningStats;
  const skillStats = parseCardSkillStats(stats.skillStatsJson, {
    masteryStage: stats.masteryStage,
    masteryScore: stats.masteryScore,
    readingHits: stats.readingHits,
    recallHits: stats.recallHits,
  });
  const stage = ["Baru", "Pengenalan", "Pemahaman & bacaan", "Dikuasai"][stats.masteryStage] ?? `Tahap ${stats.masteryStage}`;
  const due = formatDueStatus(stats);
  const metrics = [
    ["Review terjadwal", `${stats.reps}×`],
    ["Lupa saat review", `${stats.lapses}×`],
    ["Stabilitas memori", `${stats.stability.toFixed(1)} hari`],
    ["Kesulitan", stats.difficulty > 0 ? `${stats.difficulty.toFixed(1)} / 10` : "Belum diukur"],
  ];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="review-card-detail-title"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto rounded-2xl bg-white p-0 text-stone-900 shadow-2xl backdrop:bg-black/65 dark:bg-[#18181B] dark:text-stone-100"
    >
      <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-[#18181B]">
        <div className="min-w-0">
          <h2 id="review-card-detail-title" className="flex items-center gap-2 text-sm font-semibold"><BookOpen className="h-4 w-4 text-[var(--accent)]" />Detail Flashcard</h2>
          <p className="mt-1 break-words text-xs text-stone-500 dark:text-stone-400">{card.deckName}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const modes: FuriganaMode[] = ["hover", "show", "hide"];
              setFuriganaOverride(modes[(modes.indexOf(furiganaMode) + 1) % modes.length]);
            }}
            aria-label={`Ubah mode furigana: ${furiganaLabels[furiganaMode]}`}
            title={`Furigana: ${furiganaLabels[furiganaMode]}`}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-200 px-2.5 text-xs font-medium text-stone-600 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            {furiganaMode === "hide" ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            <span>Furigana: {furiganaLabels[furiganaMode]}</span>
          </button>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          aria-label="Tutup detail flashcard"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-stone-600 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] dark:text-stone-300 dark:hover:bg-stone-800"
        >
          <X className="h-5 w-5" />
        </button>
        </div>
      </div>
      <div className="grid md:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0 p-5 sm:p-7">
          <div className="mb-6 space-y-4 border-b border-stone-200 pb-6 dark:border-stone-800">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-3">
                <div className="break-words text-3xl font-bold leading-relaxed tracking-tight sm:text-4xl"><FuriganaText text={frontText} mode={furiganaMode} /></div>
                {card.reading && <div className="space-y-1"><p className="text-[11px] font-semibold text-stone-500 dark:text-stone-400">Cara baca</p><p lang="ja" className="text-base font-medium text-[var(--accent)]">{card.reading}</p></div>}
              </div>
              <button type="button" onClick={() => toggleSpeak(card.front)} aria-label="Dengarkan pelafalan" className={`mt-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)] transition-colors hover:bg-stone-200 focus-visible:outline-2 focus-visible:outline-[var(--accent)] dark:hover:bg-stone-800 ${isSpeakingText(card.front) ? "ring-2 ring-[var(--accent)]" : ""}`}><Volume2 className="h-4 w-4" /></button>
            </div>
            {(card.fields.partOfSpeech || card.fields.jlptLevel) && <div className="flex flex-wrap gap-2 text-xs font-medium text-stone-600 dark:text-stone-300">
              {card.fields.partOfSpeech && <span className="rounded-md bg-stone-100 px-2 py-1 dark:bg-stone-800">{formatPartOfSpeech(card.fields.partOfSpeech)}</span>}
              {card.fields.jlptLevel && <span className="rounded-md bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)]">{card.fields.jlptLevel}</span>}
            </div>}
            {card.back && <div className="space-y-1.5"><p className="text-xs font-semibold text-stone-500 dark:text-stone-400">Arti bahasa Indonesia</p><MeaningText text={card.back} furiganaMode="hide" /></div>}
          </div>
          <dl className="space-y-6">
            {filledFields.map((field) => {
              const isExample = [card.fieldRoles.contextField, "examples", "contextSentence"].includes(field.key);
              return <div key={field.key} className="space-y-2">
                <dt className="flex items-center gap-2 text-xs font-semibold text-stone-500 dark:text-stone-400">{isExample && <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />}{field.label}</dt>
                <dd className={`break-words whitespace-pre-wrap text-sm leading-loose ${isExample ? "rounded-xl bg-stone-50 p-4 dark:bg-stone-900" : ""}`}>{isExample ? <ContextSentenceText text={card.fields[field.key]} furiganaMode={furiganaMode} /> : <FuriganaText text={card.fields[field.key]} mode={furiganaMode} />}</dd>
              </div>;
            })}
          </dl>
        </div>
        <aside aria-label="Statistik pembelajaran" className="min-w-0 space-y-6 border-t border-stone-200 bg-stone-50 p-5 sm:p-6 md:border-t-0 md:border-l dark:border-stone-800 dark:bg-[#141416]">
          <section className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4 text-[var(--accent)]" />Penguasaan</h3>
            <div className="flex items-baseline justify-between gap-3"><span className="text-sm text-stone-600 dark:text-stone-300">{stage}</span><strong className="text-2xl tabular-nums text-[var(--accent)]">{Math.round(stats.masteryScore)}<span className="text-sm">%</span></strong></div>
            <div role="progressbar" aria-label="Tingkat penguasaan" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, stats.masteryScore))} className="h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"><div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.min(100, Math.max(0, stats.masteryScore))}%` }} /></div>
          </section>
          <section className="space-y-3" aria-label="Penguasaan per kemampuan">
            <h3 className="text-xs font-semibold">Kemampuan per skill</h3>
            {(["recognition", "reading", "recall", "production"] as CoreSkillKey[]).map((skill) => {
              const progress = skillStats[skill];
              return <div key={skill}>
                <div className="mb-1 flex justify-between gap-2 text-[11px]"><span>{SKILL_LABELS[skill]}</span><span className="tabular-nums">{progress.score}% · {progress.correct}/{progress.attempts}</span></div>
                <div className="h-1.5 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800" role="progressbar" aria-label={`${SKILL_LABELS[skill]} ${progress.score}%`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.score}><div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${progress.score}%` }} /></div>
              </div>;
            })}
          </section>
          <dl className="space-y-3 border-y border-stone-200 py-5 dark:border-stone-800">
            {metrics.map(([label, value]) => <div key={label} className="flex items-baseline justify-between gap-3 text-xs"><dt className="text-stone-500 dark:text-stone-400">{label}</dt><dd className="text-right font-semibold tabular-nums">{value}</dd></div>)}
          </dl>
          <section className="space-y-2">
            <h3 className="flex items-center gap-2 text-xs font-semibold text-stone-500 dark:text-stone-400"><CalendarClock className="h-4 w-4" />Review berikutnya</h3>
            <p className="text-sm font-semibold text-[var(--accent)]">{due.label}</p>
            {stats.state !== 0 && !stats.suspended && <p className="text-xs leading-relaxed text-stone-500 dark:text-stone-400">{formatDate(stats.due)}<br />Interval {stats.scheduledDays} hari</p>}
          </section>
          <section className="space-y-2">
            <h3 className="flex items-center gap-2 text-xs font-semibold text-stone-500 dark:text-stone-400"><Clock3 className="h-4 w-4" />Rata-rata respons</h3>
            <p className="text-sm font-semibold tabular-nums">{stats.avgResponseMs > 0 ? `${(stats.avgResponseMs / 1000).toFixed(1)} detik` : "Belum diukur"}</p>
            {stats.lastReview && <p className="text-xs leading-relaxed text-stone-500 dark:text-stone-400">Terakhir direview<br />{formatDate(stats.lastReview)}</p>}
          </section>
          <p className="text-[11px] leading-relaxed text-stone-500 dark:text-stone-400">Statistik terbaru kartu ini, termasuk review di luar tanggal log yang dipilih.</p>
        </aside>
      </div>
    </dialog>
  );
}
