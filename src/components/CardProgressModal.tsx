"use client";

import React, { useEffect, useRef, useState } from "react";
import { BarChart3, CalendarClock, ChevronDown, CheckCircle2, X } from "lucide-react";
import styles from "./CardProgressModal.module.css";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { formatDueStatus } from "@/lib/card-sort";
import { parseFieldsJson } from "@/lib/types";
import { parseCardSkillStats, SKILL_LABELS, type CoreSkillKey } from "@/lib/skill-mastery";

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
  skillStatsJson?: string | null;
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
    label: "Belajar ulang",
    cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  },
};

const MASTERY_STAGE_LABELS: Record<number, string> = {
  0: "Baru",
  1: "Pengenalan",
  2: "Pemahaman & bacaan",
  3: "Dikuasai",
};

const SKILL_ORDER: CoreSkillKey[] = [
  "recognition",
  "reading",
  "recall",
  "production",
];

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
  if (mode.startsWith("fsrs")) return "Review terjadwal";
  if (mode === "extra_ahead") return "Review lebih awal";
  if (mode.startsWith("free")) return "Latihan Bebas";
  return "Latihan";
}

export function CardProgressModal({ noteId, onClose }: CardProgressModalProps) {
  return noteId ? <ProgressContent key={noteId} noteId={noteId} onClose={onClose} /> : null;
}

function ProgressContent({ noteId, onClose }: { noteId: string; onClose: () => void }) {
  const modalRef = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState<NoteProgressResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!noteId) return;
    let active = true;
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

    return () => { active = false; };
  }, [noteId]);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    modalRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
      if (event.key !== "Tab") return;
      const controls = modalRef.current?.querySelectorAll<HTMLElement>("button, summary");
      if (!controls?.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const card = note?.cards?.[0];
  const fields = note ? parseFieldsJson(note.fieldsJson) : {};
  const front = note ? fields[note.noteType.frontField] ?? "" : "";
  const back = note ? fields[note.noteType.backField] ?? "" : "";
  const stateMeta = STATE_LABELS[card?.state ?? 0] ?? STATE_LABELS[0];
  const dueInfo = card ? formatDueStatus(card) : null;
  const accuracy = card && card.reps > 0
    ? Math.max(0, Math.round(((card.reps - card.lapses) / card.reps) * 100)) : null;
  const skillStats = card
    ? parseCardSkillStats(card.skillStatsJson, {
        masteryStage: card.masteryStage,
        masteryScore: card.masteryScore,
        readingHits: card.readingHits,
        recallHits: card.recallHits,
      })
    : null;

  return (
    <div onClick={onClose} className={styles.overlay}>
      <div ref={modalRef} role="dialog" aria-modal="true" aria-labelledby="card-progress-title"
        onClick={(e) => e.stopPropagation()} className={styles.modal}>
        <header className={styles.header}>
          <div className={styles.heading}><BarChart3 size={18} aria-hidden="true" /><h3 id="card-progress-title">Progres kartu</h3></div>
          <button type="button" onClick={onClose} aria-label="Tutup modal progress" className={styles.close}><X size={18} /></button>
        </header>
        {loading ? <p role="status" className={styles.message}>Memuat progres…</p>
          : error ? <p role="alert" className={styles.error}>{error}</p>
          : note && card ? (
          <div key={noteId} className={styles.content}>
            <section className={styles.identity}>
              <p className={styles.context}>{note.deck.name} · {note.noteType.name}</p>
              <div className={styles.termRow}>
                <div className={styles.term}>
                  <h4><FuriganaText text={front} mode="show" /></h4>
                  {fields.reading && <span className={styles.reading}>{fields.reading}</span>}
                </div>
                <span className={`${styles.badge} ${card.suspended ? styles.suspended : stateMeta.cls}`}>{card.suspended ? "Dijeda" : stateMeta.label}</span>
              </div>
              {back && <div className={styles.meaning}><MeaningText text={back} compact weight="normal" furiganaMode="show" /></div>}
            </section>
            <section aria-label="Penguasaan kartu" className={styles.mastery}>
              <div className={styles.masteryLabel}><span>{MASTERY_STAGE_LABELS[card.masteryStage] ?? `Tahap ${card.masteryStage}`}</span><strong>{card.masteryScore}%</strong></div>
              <div className={styles.track} role="progressbar" aria-label="Penguasaan" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, card.masteryScore))}>
                <div style={{ width: `${Math.min(100, Math.max(0, card.masteryScore))}%` }} />
              </div>
            </section>
            <div className={styles.schedule}>
              <CalendarClock size={18} aria-hidden="true" />
              <div><span>Review berikutnya</span><strong>{card.suspended ? "Dijeda" : card.state === 0 ? "Belum dijadwalkan" : dueInfo?.isDueNow ? "Siap sekarang" : `${dueInfo?.shortLabel ?? "—"} lagi`}</strong></div>
              {!card.suspended && card.state !== 0 && <time dateTime={card.due}>{formatDateTimeId(card.due)}</time>}
            </div>
            <dl className={styles.stats}>
              <div><dt>Review</dt><dd>{card.reps}<span> kali</span></dd></div>
              <div><dt>Salah</dt><dd>{card.lapses}<span> kali</span></dd></div>
              <div><dt>Akurasi</dt><dd>{accuracy !== null ? `${accuracy}%` : "—"}</dd></div>
            </dl>
            <section className={styles.skillBreakdown} aria-labelledby="skill-breakdown-title">
              <div className={styles.skillHeading}>
                <h4 id="skill-breakdown-title">Penguasaan per kemampuan</h4>
                <p>Skor penguasaan dan jumlah jawaban benar.</p>
              </div>
              <ul className={styles.skillList}>
                {skillStats && SKILL_ORDER.map((skill) => {
                  const progress = skillStats[skill];
                  return (
                    <li className={styles.skillItem} key={skill}>
                      <div className={styles.skillMeta}>
                        <span className={styles.skillName}>{SKILL_LABELS[skill]}</span>
                        <strong className={styles.skillScore}>
                          {progress.attempts > 0 ? `${progress.score}%` : "Belum diuji"}
                        </strong>
                      </div>
                      <div className={styles.skillDetail}>
                        {progress.attempts > 0
                          ? `${progress.correct} dari ${progress.attempts} jawaban benar`
                          : "Belum ada percobaan"}
                      </div>
                      {progress.attempts > 0 && (
                        <div
                          className={styles.skillTrack}
                          role="progressbar"
                          aria-label={`${SKILL_LABELS[skill]} — skor penguasaan`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={progress.score}
                        >
                          <div style={{ width: `${progress.score}%` }} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
            <details className={styles.disclosure}>
              <summary>Detail belajar <ChevronDown size={16} aria-hidden="true" /></summary>
              <dl className={styles.detailsGrid}>
                {[
                  ["Stabilitas memori", `${card.stability.toFixed(1)} hari`],
                  ["Interval review", `${card.scheduledDays} hari`],
                  ["Kesulitan FSRS", card.difficulty > 0 ? `${card.difficulty.toFixed(1)} / 10` : "—"],
                  ["Rata-rata respons", card.avgResponseMs > 0 ? `${(card.avgResponseMs / 1000).toFixed(1)} dtk` : "—"],
                  ["Review terakhir", formatDateTimeId(card.lastReview)],
                ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              </dl>
            </details>
            <details className={styles.disclosure}>
              <summary><span>Riwayat review <span className={styles.count}>{card.reviewLogs.length}</span></span><ChevronDown size={16} aria-hidden="true" /></summary>
              {card.reviewLogs.length === 0 ? <p className={styles.empty}>Belum ada review.</p> : (
                <ul className={styles.history}>
                  {card.reviewLogs.map((log) => {
                    const rating = RATING_META[log.rating] ?? { label: `Rating ${log.rating}`, cls: styles.suspended };
                    return <li key={log.id}>
                      <div className={styles.historyMain}>
                        <span className={`${styles.badge} ${rating.cls}`}>{rating.label}</span><span>{formatModeLabel(log.mode)}</span>
                        {log.fsrsApplied && <CheckCircle2 size={14} className={styles.applied} aria-label="Jadwal FSRS diperbarui" />}
                      </div>
                      <div className={styles.historyMeta}><time dateTime={log.reviewedAt}>{formatDateTimeId(log.reviewedAt)}</time>{log.responseTimeMs > 0 && <span>{(log.responseTimeMs / 1000).toFixed(1)} dtk</span>}</div>
                    </li>;
                  })}
                </ul>
              )}
            </details>
          </div>
        ) : <p className={styles.message}>Belum ada data progres kartu.</p>}
      </div>
    </div>
  );
}
