"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  BookmarkPlus,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  HelpCircle,
  Mic,
  Plus,
  Search,
  Square,
  Trash2,
  Video,
  Volume2,
  X,
} from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import { FuriganaText } from "@/components/FuriganaText";
import { ModernSelect } from "@/components/ModernSelect";
import { QuickBookmarkModal } from "@/components/QuickBookmarkModal";
import { SpeechInputPad } from "@/components/SpeechInputPad";
import {
  QuickImmersionModal,
  type QuizQuestion,
} from "@/components/QuickImmersionModal";
import { useTts } from "@/components/TtsProvider";
import { stripFurigana } from "@/lib/furigana";
import {
  gradeJapaneseSpeech,
  splitJapaneseSentences,
  type SpeechGradeResult,
} from "@/lib/speech-judge";

interface ImmersionItemRecord {
  id: string;
  kind: "dokkai" | "douga";
  title: string;
  jlptLevel: string;
  sourceUrl: string;
  content: string;
  translation: string;
  notes: string;
  quizJson: string;
  scheduledDate: string;
  completed: boolean;
  completedAt: string | null;
  tags: string;
  createdAt: string;
}

interface CalendarMetaItem {
  id: string;
  title: string;
  kind: string;
  scheduledDate: string;
  completed: boolean;
}

interface ImmersionCounts {
  total: number;
  pendingTotal: number;
  pendingDokkai: number;
  pendingDouga: number;
  completedTotal: number;
}

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getYoutubeEmbedUrl(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const u = new URL(rawUrl);
    if (u.hostname.includes("youtu.be")) {
      const id = u.pathname.replace(/^\//, "").split("/")[0];
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    if (u.hostname.includes("youtube.com")) {
      if (u.pathname.startsWith("/embed/")) {
        return rawUrl;
      }
      if (u.pathname.startsWith("/shorts/")) {
        const id = u.pathname.replace("/shorts/", "").split("/")[0];
        return id ? `https://www.youtube.com/embed/${id}` : null;
      }
      const v = u.searchParams.get("v");
      return v ? `https://www.youtube.com/embed/${v}` : null;
    }
  } catch {
    return null;
  }
  return null;
}

function parseQuiz(quizJson: string): QuizQuestion[] {
  if (!quizJson) return [];
  try {
    const parsed = JSON.parse(quizJson);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // ignore malformed
  }
  return [];
}

const MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

export default function ImmersionPage() {
  const confirmDialog = useConfirm();
  const todayStr = useMemo(() => toYmd(new Date()), []);
  const [calView, setCalView] = useState<"week" | "month" | "agenda">("week");
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedDate, setSelectedDate] = useState<string>("");

  const [items, setItems] = useState<ImmersionItemRecord[]>([]);
  const [calendarMeta, setCalendarMeta] = useState<CalendarMetaItem[]>([]);
  const [counts, setCounts] = useState<ImmersionCounts>({
    total: 0,
    pendingTotal: 0,
    pendingDokkai: 0,
    pendingDouga: 0,
    completedTotal: 0,
  });
  const [loading, setLoading] = useState(true);

  const [kindFilter, setKindFilter] = useState<"all" | "dokkai" | "douga">(
    "all"
  );
  const [statusFilter, setStatusFilter] = useState<
    "all" | "pending" | "completed"
  >("all");
  const [query, setQuery] = useState("");

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [activeItem, setActiveItem] = useState<ImmersionItemRecord | null>(
    null
  );

  // Reader / Player modal states
  const [hideTranscript, setHideTranscript] = useState(false);
  const [shadowingMode, setShadowingMode] = useState(false);
  const [shadowingResults, setShadowingResults] = useState<
    Record<number, SpeechGradeResult>
  >({});
  const [showTranslation, setShowTranslation] = useState(false);
  const [revealedQuiz, setRevealedQuiz] = useState<Record<number, boolean>>({});
  const [selectedText, setSelectedText] = useState("");
  const [bookmarkPrefill, setBookmarkPrefill] = useState<{
    open: boolean;
    term: string;
    sourceUrl: string;
  }>({ open: false, term: "", sourceUrl: "" });

  const loadData = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        kind: kindFilter,
        status: statusFilter,
        ...(selectedDate ? { date: selectedDate } : {}),
        ...(query.trim() ? { q: query.trim() } : {}),
      });
      const res = await fetch(`/api/immersion?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setItems(data.items ?? []);
        setCalendarMeta(data.calendarMeta ?? []);
        if (data.counts) setCounts(data.counts);
      }
    } finally {
      setLoading(false);
    }
  }, [kindFilter, query, selectedDate, statusFilter]);

  useEffect(() => {
    loadData();
    const onAdded = () => loadData();
    window.addEventListener("ngapal:immersion-added", onAdded);
    return () => window.removeEventListener("ngapal:immersion-added", onAdded);
  }, [loadData]);

  // Weekly grid computation (Monday-first)
  const weekCells = useMemo(() => {
    const d = new Date(anchorDate);
    d.setHours(0, 0, 0, 0);
    const offset = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - offset);
    const cells: { dateStr: string; day: number; monthIdx: number }[] = [];
    for (let i = 0; i < 7; i++) {
      const cur = new Date(d);
      cur.setDate(d.getDate() + i);
      cells.push({
        dateStr: toYmd(cur),
        day: cur.getDate(),
        monthIdx: cur.getMonth(),
      });
    }
    return cells;
  }, [anchorDate]);

  const weekRangeLabel = useMemo(() => {
    if (weekCells.length < 7) return "";
    const first = weekCells[0];
    const last = weekCells[6];
    const firstM = MONTH_NAMES[first.monthIdx].slice(0, 3);
    const lastM = MONTH_NAMES[last.monthIdx].slice(0, 3);
    if (first.monthIdx === last.monthIdx) {
      return `${first.day} – ${last.day} ${lastM} ${anchorDate.getFullYear()}`;
    }
    return `${first.day} ${firstM} – ${last.day} ${lastM} ${anchorDate.getFullYear()}`;
  }, [anchorDate, weekCells]);

  // Calendar grid computation (Monday-first)
  const calendarCells = useMemo(() => {
    const { year, month } = calMonth;
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startOffset = (firstDay.getDay() + 6) % 7; // 0 = Monday

    const cells: { dateStr: string; day: number }[] = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateStr: "", day: 0 });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ dateStr, day: d });
    }
    return cells;
  }, [calMonth]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, CalendarMetaItem[]>();
    for (const m of calendarMeta) {
      if (!m.scheduledDate) continue;
      const arr = map.get(m.scheduledDate) ?? [];
      arr.push(m);
      map.set(m.scheduledDate, arr);
    }
    return map;
  }, [calendarMeta]);

  async function openReaderById(id: string) {
    const local = items.find((x) => x.id === id);
    if (local) {
      openReader(local);
      return;
    }
    const res = await fetch(`/api/immersion/${id}`);
    if (res.ok) {
      const data = await res.json();
      if (data.item) openReader(data.item);
    }
  }

  async function toggleCompleted(item: ImmersionItemRecord) {
    const next = !item.completed;
    setItems((prev) =>
      prev.map((x) => (x.id === item.id ? { ...x, completed: next } : x))
    );
    if (activeItem?.id === item.id) {
      setActiveItem({ ...activeItem, completed: next });
    }
    await fetch(`/api/immersion/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ completed: next }),
    });
    await loadData();
  }

  async function updateSchedule(item: ImmersionItemRecord, newDate: string) {
    await fetch(`/api/immersion/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scheduledDate: newDate }),
    });
    if (activeItem?.id === item.id) {
      setActiveItem({ ...activeItem, scheduledDate: newDate });
    }
    await loadData();
  }

  async function handleDelete(id: string) {
    if (
      !(await confirmDialog({
        title: "Hapus Materi Immersion",
        message: "Hapus materi immersion ini?",
        confirmLabel: "Hapus",
        variant: "danger",
      }))
    ) {
      return;
    }
    await fetch(`/api/immersion/${id}`, { method: "DELETE" });
    if (activeItem?.id === id) setActiveItem(null);
    await loadData();
  }

  function openReader(item: ImmersionItemRecord) {
    setActiveItem(item);
    setHideTranscript(item.kind === "douga");
    setShowTranslation(false);
    setRevealedQuiz({});
    setSelectedText("");
  }

  function handleContentSelection() {
    if (typeof window === "undefined") return;
    const sel = window.getSelection()?.toString().trim() ?? "";
    if (sel.length > 0 && sel.length <= 120) {
      setSelectedText(sel);
    }
  }

  useEffect(() => {
    setShadowingMode(false);
    setShadowingResults({});
  }, [activeItem?.id]);

  const shadowingSentences = useMemo(() => {
    if (!activeItem?.content) return [];
    return splitJapaneseSentences(activeItem.content);
  }, [activeItem?.content]);

  const avgShadowingScore = useMemo(() => {
    const vals = Object.values(shadowingResults);
    if (vals.length === 0) return null;
    const sum = vals.reduce((acc, r) => acc + r.score, 0);
    return Math.round((sum / vals.length) * 100);
  }, [shadowingResults]);

  const { toggleSpeak, isSpeakingText } = useTts();

  function speakJapanese(text: string) {
    toggleSpeak(text, activeItem?.title);
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CalendarIcon className="w-5 h-5 text-[var(--accent)]" />
          <h1 className="text-xl sm:text-2xl font-bold font-editorial tracking-tight text-[var(--foreground)]">
            Immersion: Dokkai &amp; Douga
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setAddModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold shadow-xs transition-colors"
        >
          <Plus className="w-4 h-4" />
          Tambah Materi
        </button>
      </div>

      {/* Centered Large Calendar (Weekly Default, Switchable) */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {calView !== "agenda" && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (calView === "week") {
                      setAnchorDate((prev) => {
                        const d = new Date(prev);
                        d.setDate(d.getDate() - 7);
                        return d;
                      });
                    } else {
                      setCalMonth((prev) =>
                        prev.month === 0
                          ? { year: prev.year - 1, month: 11 }
                          : { year: prev.year, month: prev.month - 1 }
                      );
                    }
                  }}
                  className="p-2 rounded-xl border border-stone-200 dark:border-stone-800 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-500"
                  aria-label="Sebelumnya"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <h2 className="text-base sm:text-lg font-bold min-w-[165px] text-center">
                  {calView === "week"
                    ? weekRangeLabel
                    : `${MONTH_NAMES[calMonth.month]} ${calMonth.year}`}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    if (calView === "week") {
                      setAnchorDate((prev) => {
                        const d = new Date(prev);
                        d.setDate(d.getDate() + 7);
                        return d;
                      });
                    } else {
                      setCalMonth((prev) =>
                        prev.month === 11
                          ? { year: prev.year + 1, month: 0 }
                          : { year: prev.year, month: prev.month + 1 }
                      );
                    }
                  }}
                  className="p-2 rounded-xl border border-stone-200 dark:border-stone-800 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-500"
                  aria-label="Berikutnya"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
            {calView === "agenda" && (
              <h2 className="text-base sm:text-lg font-bold">
                Agenda Jadwal Materi
              </h2>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              title={`${counts.pendingTotal} Belum selesai`}
              aria-label={`${counts.pendingTotal} Belum selesai`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-semibold tabular-nums"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{counts.pendingTotal}</span>
            </span>
            <span
              title={`${counts.completedTotal} Selesai`}
              aria-label={`${counts.completedTotal} Selesai`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{counts.completedTotal}</span>
            </span>
            <button
              type="button"
              onClick={() => setSelectedDate("")}
              className={`px-3 py-1.5 rounded-xl font-medium border transition-colors ${
                selectedDate === ""
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                  : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              Semua Tanggal
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                setAnchorDate(now);
                setCalMonth({ year: now.getFullYear(), month: now.getMonth() });
                setSelectedDate(todayStr);
              }}
              className={`px-3 py-1.5 rounded-xl font-medium border transition-colors ${
                selectedDate === todayStr
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                  : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              Hari Ini
            </button>
            <div className="w-44">
              <ModernSelect
                hideEmptyOption
                value={calView}
                onChange={(val) =>
                  setCalView(val as "week" | "month" | "agenda")
                }
                options={[
                  { value: "week", label: "Tampilan: Mingguan" },
                  { value: "month", label: "Tampilan: Bulanan" },
                  { value: "agenda", label: "Tampilan: Agenda" },
                ]}
              />
            </div>
          </div>
        </div>

        {calView === "week" ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
            {weekCells.map((cell, idx) => {
              const dayItems = itemsByDate.get(cell.dateStr) ?? [];
              const previewItems = dayItems.slice(0, 5);
              const extraCount = dayItems.length - previewItems.length;
              const isToday = cell.dateStr === todayStr;
              const isSelected = cell.dateStr === selectedDate;

              return (
                <div
                  key={cell.dateStr}
                  onClick={() =>
                    setSelectedDate((prev) =>
                      prev === cell.dateStr ? "" : cell.dateStr
                    )
                  }
                  className={`min-h-[104px] lg:min-h-[180px] rounded-xl border p-2.5 flex flex-col gap-1.5 cursor-pointer transition-colors ${
                    isSelected
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]/40"
                      : isToday
                        ? "border-[var(--accent)]/60 bg-[var(--accent-soft)]/45 hover:bg-[var(--surface-muted)]/70"
                        : "border-[var(--border)] hover:bg-[var(--surface-muted)]/60"
                  }`}
                >
                  <div className="flex items-center justify-between pb-1 border-b border-[var(--border)]">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[var(--muted)]">
                        {WEEKDAYS[idx]}
                      </span>
                      <span
                        className={`text-xs tabular-nums ${
                          isSelected || isToday
                            ? "font-bold text-[var(--accent)]"
                            : "font-semibold text-[var(--foreground)]"
                        }`}
                      >
                        {cell.day}
                      </span>
                    </div>
                    {dayItems.length > 0 && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--surface-muted)] text-[var(--muted)] tabular-nums">
                        {dayItems.length}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1 flex-1 overflow-hidden">
                    {previewItems.length === 0 ? (
                      <div className="text-[10px] text-stone-300 dark:text-stone-700 pt-1">
                        —
                      </div>
                    ) : (
                      previewItems.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openReaderById(m.id);
                          }}
                          title={m.title}
                          className={`w-full flex items-center gap-1.5 px-1.5 py-1 rounded-lg text-[11px] text-left transition-colors ${
                            m.completed
                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 line-through opacity-75"
                              : m.kind === "douga"
                                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25"
                                : "bg-sky-500/15 text-sky-700 dark:text-sky-300 hover:bg-sky-500/25"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              m.completed
                                ? "bg-emerald-500"
                                : m.kind === "douga"
                                  ? "bg-rose-500"
                                  : "bg-sky-500"
                            }`}
                          />
                          <span className="truncate">{m.title}</span>
                        </button>
                      ))
                    )}
                    {extraCount > 0 && (
                      <div className="px-1 text-[10px] font-medium text-stone-400">
                        +{extraCount} lagi
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : calView === "month" ? (
          <>
            <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-semibold text-stone-400">
              {WEEKDAYS.map((w) => (
                <div key={w} className="py-1">
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {calendarCells.map((cell, idx) => {
                if (!cell.dateStr) {
                  return (
                    <div
                      key={`empty-${idx}`}
                      className="min-h-[84px] sm:min-h-[100px] rounded-xl bg-stone-50/40 dark:bg-stone-900/20"
                    />
                  );
                }
                const dayItems = itemsByDate.get(cell.dateStr) ?? [];
                const previewItems = dayItems.slice(0, 2);
                const extraCount = dayItems.length - previewItems.length;
                const isToday = cell.dateStr === todayStr;
                const isSelected = cell.dateStr === selectedDate;

                return (
                  <div
                    key={cell.dateStr}
                    onClick={() =>
                      setSelectedDate((prev) =>
                        prev === cell.dateStr ? "" : cell.dateStr
                      )
                    }
                    className={`min-h-[84px] sm:min-h-[100px] rounded-xl border p-1.5 flex flex-col gap-1 cursor-pointer transition-colors ${
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]/40"
                        : isToday
                          ? "border-[var(--accent)]/60 bg-[var(--accent-soft)]/45 hover:bg-[var(--surface-muted)]/70"
                          : "border-[var(--border)] hover:bg-[var(--surface-muted)]/60"
                    }`}
                  >
                    <div className="flex items-center justify-between px-0.5">
                      <span
                        className={`text-xs tabular-nums ${
                          isSelected || isToday
                            ? "font-bold text-amber-600 dark:text-amber-400"
                            : "font-medium text-stone-600 dark:text-stone-300"
                        }`}
                      >
                        {cell.day}
                      </span>
                      {dayItems.length > 0 && (
                        <span className="text-[10px] text-stone-400 tabular-nums">
                          {dayItems.length}
                        </span>
                      )}
                    </div>

                    <div className="space-y-1 overflow-hidden">
                      {previewItems.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openReaderById(m.id);
                          }}
                          title={m.title}
                          className={`w-full flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] text-left truncate transition-colors ${
                            m.completed
                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 line-through opacity-75"
                              : m.kind === "douga"
                                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25"
                                : "bg-sky-500/15 text-sky-700 dark:text-sky-300 hover:bg-sky-500/25"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              m.completed
                                ? "bg-emerald-500"
                                : m.kind === "douga"
                                  ? "bg-rose-500"
                                  : "bg-sky-500"
                            }`}
                          />
                          <span className="truncate">{m.title}</span>
                        </button>
                      ))}
                      {extraCount > 0 && (
                        <div className="px-1 text-[10px] font-medium text-stone-400">
                          +{extraCount} lagi
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
            {Array.from(itemsByDate.entries())
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([dateStr, dayItems]) => (
                <div
                  key={dateStr}
                  className="rounded-xl border border-stone-200/70 dark:border-stone-800 p-3 space-y-2"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedDate((prev) =>
                        prev === dateStr ? "" : dateStr
                      )
                    }
                    className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline tabular-nums"
                  >
                    {dateStr} {dateStr === todayStr ? "(Hari Ini)" : ""}
                  </button>
                  <div className="flex flex-wrap gap-1.5">
                    {dayItems.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => openReaderById(m.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs transition-colors ${
                          m.completed
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 line-through opacity-75"
                            : m.kind === "douga"
                              ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25"
                              : "bg-sky-500/15 text-sky-700 dark:text-sky-300 hover:bg-sky-500/25"
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            m.completed
                              ? "bg-emerald-500"
                              : m.kind === "douga"
                                ? "bg-rose-500"
                                : "bg-sky-500"
                          }`}
                        />
                        <span>{m.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            {itemsByDate.size === 0 && (
              <div className="py-6 text-center text-xs text-stone-400">
                Belum ada materi yang memiliki jadwal tanggal.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Section: Dropdown Filters + To-Do List */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2.5">
            <div className="sm:w-48">
              <ModernSelect
                hideEmptyOption
                value={kindFilter}
                onChange={(val) =>
                  setKindFilter(val as "all" | "dokkai" | "douga")
                }
                options={[
                  { value: "all", label: "Semua Jenis" },
                  { value: "dokkai", label: `Dokkai (${counts.pendingDokkai})` },
                  { value: "douga", label: `Douga (${counts.pendingDouga})` },
                ]}
              />
            </div>

            <div className="sm:w-44">
              <ModernSelect
                hideEmptyOption
                value={statusFilter}
                onChange={(val) =>
                  setStatusFilter(val as "all" | "pending" | "completed")
                }
                options={[
                  { value: "all", label: "Semua Status" },
                  { value: "pending", label: "Belum Selesai" },
                  { value: "completed", label: "Sudah Selesai" },
                ]}
              />
            </div>
          </div>

            <div className="relative sm:w-64">
            <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari judul / teks..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
        </div>

        {selectedDate && (
          <div className="flex items-center justify-between rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/30 px-3.5 py-2 text-xs text-[var(--foreground)]">
            <span>
              Menampilkan jadwal tanggal: <strong>{selectedDate}</strong>
            </span>
            <button
              type="button"
              onClick={() => setSelectedDate("")}
              className="font-semibold text-[var(--accent)] hover:underline"
            >
              Tampilkan Semua
            </button>
          </div>
        )}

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
            <BookOpen className="w-8 h-8 text-stone-300 dark:text-stone-700 mx-auto" />
            <p className="text-sm font-medium text-stone-600 dark:text-stone-300">
              Belum ada materi {selectedDate ? `untuk ${selectedDate}` : ""}.
            </p>
            <p className="text-xs text-stone-400">
              Klik &ldquo;Tambah Materi&rdquo; untuk menyimpan artikel Dokkai
              atau video Douga.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((item) => {
              const isDouga = item.kind === "douga";
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl bg-white dark:bg-[#18181B] border p-4 flex items-start gap-3 transition-colors ${
                    item.completed
                      ? "border-stone-200/60 dark:border-stone-800/70 opacity-75"
                      : "border-stone-200/90 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleCompleted(item)}
                    className="mt-0.5 shrink-0 text-stone-400 hover:text-emerald-500 dark:hover:text-emerald-400 transition-colors"
                    title={
                      item.completed
                        ? "Tandai belum selesai"
                        : "Tandai sudah dibaca / dipelajari"
                    }
                  >
                    {item.completed ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                    ) : (
                      <Circle className="w-5 h-5" />
                    )}
                  </button>

                  <div
                    onClick={() => openReader(item)}
                    className="flex-1 min-w-0 cursor-pointer space-y-1"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          isDouga
                            ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                            : "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300"
                        }`}
                      >
                        {isDouga ? (
                          <Video className="w-3 h-3" />
                        ) : (
                          <BookOpen className="w-3 h-3" />
                        )}
                        {isDouga ? "Douga" : "Dokkai"}
                      </span>
                      {item.jlptLevel && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                          {item.jlptLevel}
                        </span>
                      )}
                      {item.scheduledDate && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-700 dark:text-amber-300 tabular-nums">
                          {item.scheduledDate}
                        </span>
                      )}
                    </div>

                    <h3
                      className={`text-sm font-bold leading-snug ${
                        item.completed
                          ? "line-through text-stone-400 dark:text-stone-500"
                          : "text-stone-900 dark:text-stone-100"
                      }`}
                    >
                      {item.title}
                    </h3>

                    {item.content && (
                      <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-2">
                        {stripFurigana(item.content)}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openReader(item)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-muted)] hover:bg-[var(--accent-soft)] text-xs font-semibold text-[var(--foreground)] hover:text-[var(--accent)] transition-colors"
                    >
                      {isDouga ? "Tonton" : "Baca"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      title="Hapus"
                      className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Reader / Player Modal */}
      {activeItem && (
        <div
          onClick={() => setActiveItem(null)}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-3xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-100 dark:border-stone-800">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      activeItem.kind === "douga"
                        ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                        : "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300"
                    }`}
                  >
                    {activeItem.kind === "douga" ? "Douga" : "Dokkai"}
                  </span>
                  {activeItem.jlptLevel && (
                    <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                      {activeItem.jlptLevel}
                    </span>
                  )}
                  {activeItem.sourceUrl && (
                    <a
                      href={activeItem.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Buka Sumber
                    </a>
                  )}
                </div>
                <h2 className="text-lg font-bold tracking-tight">
                  {activeItem.title}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleCompleted(activeItem)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    activeItem.completed
                      ? "bg-emerald-500 text-white"
                      : "border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800"
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {activeItem.completed ? "Selesai" : "Tandai Selesai"}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveItem(null)}
                  className="w-8 h-8 rounded-lg border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Schedule date quick editor */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-stone-500">Jadwal:</span>
                <input
                  type="date"
                  value={activeItem.scheduledDate}
                  onChange={(e) => updateSchedule(activeItem, e.target.value)}
                  className="rounded-lg border border-stone-200 dark:border-stone-700 bg-transparent px-2.5 py-1 text-xs"
                />
              </div>

              <div className="flex items-center gap-2">
                {activeItem.kind === "douga" && activeItem.content && (
                  <button
                    type="button"
                    onClick={() => setHideTranscript((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-medium hover:bg-stone-100 dark:hover:bg-stone-800"
                  >
                    {hideTranscript ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Tampilkan Transkrip
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        Sembunyikan Transkrip (Blind Listening)
                      </>
                    )}
                  </button>
                )}
                {activeItem.content && (
                  <button
                    type="button"
                    onClick={() => setShadowingMode((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                      shadowingMode
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800"
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    Shadowing
                  </button>
                )}
                {activeItem.content && (
                  <button
                    type="button"
                    onClick={() => speakJapanese(activeItem.content)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                      isSpeakingText(activeItem.content)
                        ? "border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400"
                        : "border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800"
                    }`}
                    title={
                      isSpeakingText(activeItem.content)
                        ? "Hentikan suara"
                        : "Dengarkan teks (TTS)"
                    }
                  >
                    {isSpeakingText(activeItem.content) ? (
                      <>
                        <Square className="w-3 h-3 fill-current" />
                        Stop
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                        TTS
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* YouTube Player for Douga */}
            {activeItem.kind === "douga" &&
              getYoutubeEmbedUrl(activeItem.sourceUrl) && (
                <div className="aspect-video w-full overflow-hidden rounded-xl bg-black border border-stone-200 dark:border-stone-800">
                  <iframe
                    src={getYoutubeEmbedUrl(activeItem.sourceUrl)!}
                    title={activeItem.title}
                    className="w-full h-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              )}

            {/* Text Selection Mining Bar */}
            {selectedText && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/30 px-3.5 py-2 text-xs">
                <span className="truncate">
                  Teks dipilih: <strong>&ldquo;{selectedText}&rdquo;</strong>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setBookmarkPrefill({
                      open: true,
                      term: selectedText,
                      sourceUrl: activeItem.sourceUrl,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold shrink-0 transition-colors"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  Simpan ke Bookmark
                </button>
              </div>
            )}

            {/* Content / Transcript or Shadowing Mode */}
            {activeItem.content &&
              !(activeItem.kind === "douga" && hideTranscript) &&
              (shadowingMode ? (
                <div className="rounded-2xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/80 dark:border-stone-800 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200/70 dark:border-stone-800">
                    <div className="text-xs font-semibold text-[var(--foreground)] flex items-center gap-1.5">
                      <Mic className="w-3.5 h-3.5 text-[var(--accent)]" />
                      Latihan Shadowing ({shadowingSentences.length} kalimat)
                    </div>
                    {avgShadowingScore !== null && (
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                        Rata-rata Skor: {avgShadowingScore}%
                      </span>
                    )}
                  </div>

                  <div className="space-y-3">
                    {shadowingSentences.map((sentence, idx) => {
                      const res = shadowingResults[idx];
                      const speakingThis = isSpeakingText(sentence);
                      return (
                        <div
                          key={`${idx}-${sentence.slice(0, 12)}`}
                          className="rounded-xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-3.5 space-y-2.5"
                        >
                          <div className="text-base leading-relaxed text-stone-900 dark:text-stone-100">
                            <FuriganaText text={sentence} />
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => speakJapanese(sentence)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                                speakingThis
                                  ? "border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400"
                                  : "border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
                              }`}
                            >
                              {speakingThis ? (
                                <>
                                  <Square className="w-3 h-3 fill-current" />
                                  Stop
                                </>
                              ) : (
                                <>
                                  <Volume2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                                  Dengar
                                </>
                              )}
                            </button>

                            <SpeechInputPad
                              compact
                              onTranscriptSubmit={(spoken) => {
                                const grade = gradeJapaneseSpeech(
                                  spoken,
                                  sentence
                                );
                                setShadowingResults((prev) => ({
                                  ...prev,
                                  [idx]: grade,
                                }));
                              }}
                            />
                          </div>

                          {res && (
                            <div
                              className={`rounded-lg border px-3 py-2 text-xs space-y-0.5 ${
                                res.verdict === "correct"
                                  ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200"
                                  : res.verdict === "almost"
                                    ? "border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200"
                                    : "border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200"
                              }`}
                            >
                              <div className="font-semibold">
                                Skor Pelafalan: {Math.round(res.score * 100)}% •{" "}
                                {res.feedback}
                              </div>
                              <div className="opacity-85">
                                Terdengar: &ldquo;{res.normalizedSpoken}&rdquo;
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div
                  onMouseUp={handleContentSelection}
                  className="rounded-2xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/80 dark:border-stone-800 p-4 text-base leading-loose whitespace-pre-wrap select-text"
                >
                  <FuriganaText text={activeItem.content} />
                  <div className="mt-3 pt-2 border-t border-stone-200/60 dark:border-stone-800 text-[11px] text-stone-400">
                    Tips: Blok kata atau kalimat di atas untuk langsung disimpan
                    ke Bookmark.
                  </div>
                </div>
              ))}

            {/* Translation Toggle */}
            {activeItem.translation && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowTranslation((v) => !v)}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  {showTranslation
                    ? "Sembunyikan Terjemahan"
                    : "Lihat Terjemahan / Ringkasan"}
                </button>
                {showTranslation && (
                  <div className="rounded-xl bg-stone-50 dark:bg-stone-900/50 border border-stone-200/80 dark:border-stone-800 p-3.5 text-sm text-stone-700 dark:text-stone-300 whitespace-pre-wrap">
                    {activeItem.translation}
                  </div>
                )}
              </div>
            )}

            {/* Notes */}
            {activeItem.notes && (
              <div className="rounded-xl bg-stone-50 dark:bg-stone-900/40 p-3 text-xs text-stone-600 dark:text-stone-300 whitespace-pre-wrap">
                <span className="font-semibold block mb-1">Catatan:</span>
                {activeItem.notes}
              </div>
            )}

            {/* Comprehension Questions */}
            {parseQuiz(activeItem.quizJson).length > 0 && (
              <div className="space-y-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <HelpCircle className="w-4 h-4 text-[var(--accent)]" />
                  Latihan Soal Pemahaman
                </div>
                {parseQuiz(activeItem.quizJson).map((q, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-stone-200 dark:border-stone-800 p-3 space-y-1.5 text-xs"
                  >
                    <div className="font-medium text-stone-800 dark:text-stone-200">
                      {idx + 1}. {q.question}
                    </div>
                    {q.answer && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedQuiz((p) => ({ ...p, [idx]: !p[idx] }))
                          }
                          className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                        >
                          {revealedQuiz[idx]
                            ? "Sembunyikan Jawaban"
                            : "Lihat Jawaban"}
                        </button>
                        {revealedQuiz[idx] && (
                          <div className="mt-1 text-emerald-700 dark:text-emerald-300">
                            {q.answer}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <QuickImmersionModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        defaultDate={selectedDate || todayStr}
        onCreated={loadData}
      />

      <QuickBookmarkModal
        key={`${bookmarkPrefill.term}-${bookmarkPrefill.open}`}
        open={bookmarkPrefill.open}
        onClose={() =>
          setBookmarkPrefill({ open: false, term: "", sourceUrl: "" })
        }
        prefillTerm={bookmarkPrefill.term}
        prefillSourceUrl={bookmarkPrefill.sourceUrl}
      />
    </div>
  );
}
