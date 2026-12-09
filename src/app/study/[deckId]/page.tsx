"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowLeftRight,
  Brain,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  HelpCircle,
  Keyboard,
  Layers,
  Pencil,
  Redo2,
  Rocket,
  RotateCcw,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Timer,
  Undo2,
  X,
  Zap,
} from "lucide-react";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { ModernSelect } from "@/components/ModernSelect";
import { useFurigana, type FuriganaMode } from "@/components/FuriganaProvider";
import {
  gradeTypedAnswer,
  type AnswerGradeResult,
} from "@/lib/answer-grader";
import {
  gradeReadingAnswer,
  selectNextChallenge,
  toHiragana,
  type ChallengeType,
  type SystemJudgmentResult,
} from "@/lib/mastery-judge";
import {
  formatPartOfSpeech,
  parseFieldDefsJson,
  parseFieldsJson,
} from "@/lib/types";

interface GradePreview {
  rating: number;
  key: string;
  label: string;
  interval: string;
}

interface StudyCard {
  id: string;
  direction: string;
  due: string;
  stability: number;
  difficulty: number;
  elapsedDays: number;
  scheduledDays: number;
  state: number;
  reps: number;
  lapses: number;
  lastReview: string | null;
  masteryScore: number;
  masteryStage: number;
  readingHits: number;
  recallHits: number;
  avgResponseMs: number;
  deck: { id: string; name: string };
  note: {
    id: string;
    fieldsJson: string;
    tags: string;
    noteType: {
      id: string;
      name: string;
      kind: string;
      fieldsJson: string;
      frontField: string;
      backField: string;
    };
  };
  gradePreviews: GradePreview[];
}

interface DeckInfo {
  name: string;
  description: string | null;
  category: string;
  totalCards: number;
  newCount: number;
  learningCount: number;
  reviewDueCount: number;
}

interface HistoryEntry {
  cardId: string;
  cardIndex: number;
  rating: number;
  logMode: string;
  applyFsrs: boolean;
  logId: string;
  requeued: boolean;
  beforeSnapshot: {
    due: string;
    stability: number;
    difficulty: number;
    elapsedDays: number;
    scheduledDays: number;
    reps: number;
    lapses: number;
    state: number;
    lastReview: string | null;
    masteryScore?: number;
    masteryStage?: number;
    readingHits?: number;
    recallHits?: number;
    avgResponseMs?: number;
  };
}

type StudyMode = "fsrs" | "extra_ahead" | "free";
type CardStyle = "system" | "flip" | "quiz" | "write";

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function StudyPageInner() {
  const params = useParams<{ deckId: string }>();
  const searchParams = useSearchParams();
  const initialMode = (searchParams.get("mode") as StudyMode) || "fsrs";
  const deckIdsParam = searchParams.get("deckIds") || "";

  const [mode, setMode] = useState<StudyMode>(initialMode);
  const [cardStyle, setCardStyle] = useState<CardStyle>("flip");
  const [aheadDays, setAheadDays] = useState(3);
  const [applyFsrsInFree, setApplyFsrsInFree] = useState(false);
  const { furiganaMode: globalFuriganaMode } = useFurigana();
  const [furiganaOverride, setFuriganaOverride] =
    useState<FuriganaMode | null>(null);
  const activeFuriganaMode = furiganaOverride ?? globalFuriganaMode;

  function cycleFuriganaMode() {
    const order: FuriganaMode[] = ["hover", "show", "hide"];
    const next = order[(order.indexOf(activeFuriganaMode) + 1) % order.length];
    setFuriganaOverride(next);
  }

  const [cards, setCards] = useState<StudyCard[]>([]);
  const [deckInfo, setDeckInfo] = useState<DeckInfo | null>(null);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [swapFrontBack, setSwapFrontBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [completedCount, setCompletedCount] = useState(0);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<HistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryEntry[]>([]);
  const [historyBusy, setHistoryBusy] = useState(false);

  // Stopwatch state (seconds)
  const [cardSeconds, setCardSeconds] = useState(0);
  const [sessionSeconds, setSessionSeconds] = useState(0);

  // Inline Edit Modal state
  const [editing, setEditing] = useState(false);
  const [editFields, setEditFields] = useState<Record<string, string>>({});
  const [editTags, setEditTags] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Quiz, Write & System-Judged state
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [typedAnswer, setTypedAnswer] = useState("");
  const [writeResult, setWriteResult] = useState<AnswerGradeResult | null>(
    null
  );
  const [sprintMode, setSprintMode] = useState(false);
  const [peekedFurigana, setPeekedFurigana] = useState(false);
  const [systemJudgment, setSystemJudgment] =
    useState<SystemJudgmentResult | null>(null);
  const [systemSubmitting, setSystemSubmitting] = useState(false);
  const questionStartMsRef = useRef<number>(Date.now());

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setIndex(0);
    setFlipped(false);
    setSelectedChoice(null);
    setTypedAnswer("");
    setWriteResult(null);
    setPeekedFurigana(false);
    setSystemJudgment(null);
    questionStartMsRef.current = Date.now();
    setCompletedCount(0);
    setUndoStack([]);
    setRedoStack([]);

    try {
      const qs = new URLSearchParams({
        deckId: params.deckId,
        mode,
        aheadDays: String(aheadDays),
        limit: mode === "free" ? "100" : "50",
        ...(deckIdsParam ? { deckIds: deckIdsParam } : {}),
      });
      const res = await fetch(`/api/study/queue?${qs.toString()}`);
      const data = await res.json();
      const loaded: StudyCard[] = data.cards ?? [];
      setDeckInfo(data.deckInfo ?? null);
      setCards(mode === "free" ? shuffleArray(loaded) : loaded);
    } finally {
      setLoading(false);
    }
  }, [params.deckId, deckIdsParam, mode, aheadDays]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const currentCard = cards[index] ?? null;

  // Stopwatch ticker (pauses while loading, editing, or session finished)
  useEffect(() => {
    if (loading || !currentCard || editing) return;
    const timer = setInterval(() => {
      setCardSeconds((s) => s + 1);
      setSessionSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [loading, currentCard, editing]);

  function formatTimer(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function openEditCurrentCard() {
    if (!currentCard) return;
    setEditFields(parseFieldsJson(currentCard.note.fieldsJson));
    setEditTags(currentCard.note.tags);
    setEditing(true);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!currentCard) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/notes/${currentCard.note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: editFields, tags: editTags }),
      });
      if (res.ok) {
        const updatedFieldsJson = JSON.stringify(editFields);
        setCards((prev) =>
          prev.map((c) =>
            c.note.id === currentCard.note.id
              ? {
                  ...c,
                  note: {
                    ...c.note,
                    fieldsJson: updatedFieldsJson,
                    tags: editTags,
                  },
                }
              : c
          )
        );
        setEditing(false);
      }
    } finally {
      setSavingEdit(false);
    }
  }

  const getFrontBack = useCallback(
    (card: StudyCard) => {
      const fields = parseFieldsJson(card.note.fieldsJson);
      const defs = parseFieldDefsJson(card.note.noteType.fieldsJson);
      const rawFront = fields[card.note.noteType.frontField] ?? "";
      const rawBack = fields[card.note.noteType.backField] ?? "";
      const isReverse = (card.direction === "reverse") !== swapFrontBack;
      return {
        fields,
        defs,
        front: isReverse ? rawBack : rawFront,
        back: isReverse ? rawFront : rawBack,
      };
    },
    [swapFrontBack]
  );

  const activeChallenge: ChallengeType | null = useMemo(() => {
    if (!currentCard || cardStyle !== "system") return null;
    const fields = parseFieldsJson(currentCard.note.fieldsJson);
    return selectNextChallenge(
      currentCard.masteryStage ?? 0,
      currentCard.note.noteType.kind,
      fields
    );
  }, [cardStyle, currentCard]);

  const quizOptions = useMemo(() => {
    const isQuiz =
      cardStyle === "quiz" ||
      (cardStyle === "system" &&
        (activeChallenge === "quiz_meaning" ||
          activeChallenge === "quiz_setsuzoku"));
    if (!currentCard || !isQuiz) return [];

    if (cardStyle === "system" && activeChallenge === "quiz_setsuzoku") {
      const target =
        parseFieldsJson(currentCard.note.fieldsJson).setsuzoku ?? "";
      const others = cards
        .filter((c) => c.id !== currentCard.id)
        .map((c) => parseFieldsJson(c.note.fieldsJson).setsuzoku ?? "")
        .filter((s) => s && s !== target);
      const uniqueOthers = Array.from(new Set(others));
      const distractors = shuffleArray(uniqueOthers).slice(0, 3);
      return shuffleArray([target, ...distractors]);
    }

    const { back } = getFrontBack(currentCard);
    const others = cards
      .filter((c) => c.id !== currentCard.id)
      .map((c) => getFrontBack(c).back)
      .filter((b) => b && b !== back);

    const uniqueOthers = Array.from(new Set(others));
    const distractors = shuffleArray(uniqueOthers).slice(0, 3);
    return shuffleArray([back, ...distractors]);
  }, [activeChallenge, cardStyle, cards, currentCard, getFrontBack]);

  const submitGrade = useCallback(
    async (rating: number) => {
      if (!currentCard || historyBusy) return;

      const shouldApplyFsrs =
        mode === "fsrs" || mode === "extra_ahead" || applyFsrsInFree;

      const logMode =
        mode === "free"
          ? `free_${cardStyle}`
          : mode === "extra_ahead"
            ? "extra_ahead"
            : "fsrs";

      const beforeSnapshot = {
        due: currentCard.due,
        stability: currentCard.stability,
        difficulty: currentCard.difficulty,
        elapsedDays: currentCard.elapsedDays,
        scheduledDays: currentCard.scheduledDays,
        reps: currentCard.reps,
        lapses: currentCard.lapses,
        state: currentCard.state,
        lastReview: currentCard.lastReview,
      };

      const res = await fetch("/api/study/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: currentCard.id,
          rating,
          mode: logMode,
          applyFsrs: shouldApplyFsrs,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const logId = data?.log?.id ?? "";

      const requeued = mode === "free" && rating === 1;
      if (requeued) {
        setCards((prev) => [...prev, currentCard]);
      }

      setUndoStack((prev) => [
        ...prev,
        {
          cardId: currentCard.id,
          cardIndex: index,
          rating,
          logMode,
          applyFsrs: shouldApplyFsrs,
          logId,
          requeued,
          beforeSnapshot,
        },
      ]);
      setRedoStack([]);

      setCompletedCount((c) => c + 1);
      setIndex((i) => i + 1);
      setFlipped(false);
      setCardSeconds(0);
      setSelectedChoice(null);
      setTypedAnswer("");
      setWriteResult(null);
      setPeekedFurigana(false);
      setSystemJudgment(null);
      questionStartMsRef.current = Date.now();
    },
    [applyFsrsInFree, cardStyle, currentCard, historyBusy, index, mode]
  );

  const submitSystemAttempt = useCallback(
    async (accuracyScore: number, challengeType: ChallengeType) => {
      if (!currentCard || systemSubmitting || systemJudgment) return;
      setSystemSubmitting(true);
      const responseTimeMs = Math.max(
        100,
        Date.now() - questionStartMsRef.current
      );
      const shouldApplyFsrs =
        mode === "fsrs" || mode === "extra_ahead" || applyFsrsInFree;
      const logMode =
        mode === "free"
          ? `free_system_${challengeType}`
          : mode === "extra_ahead"
            ? `extra_system_${challengeType}`
            : `fsrs_system_${challengeType}`;

      const beforeSnapshot = {
        due: currentCard.due,
        stability: currentCard.stability,
        difficulty: currentCard.difficulty,
        elapsedDays: currentCard.elapsedDays,
        scheduledDays: currentCard.scheduledDays,
        reps: currentCard.reps,
        lapses: currentCard.lapses,
        state: currentCard.state,
        lastReview: currentCard.lastReview,
        masteryScore: currentCard.masteryScore ?? 0,
        masteryStage: currentCard.masteryStage ?? 0,
        readingHits: currentCard.readingHits ?? 0,
        recallHits: currentCard.recallHits ?? 0,
        avgResponseMs: currentCard.avgResponseMs ?? 0,
      };

      try {
        const res = await fetch("/api/study/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cardId: currentCard.id,
            mode: logMode,
            applyFsrs: shouldApplyFsrs,
            systemJudged: true,
            systemTelemetry: {
              accuracyScore,
              responseTimeMs,
              peekedFurigana,
              sprintMode,
              challengeType,
            },
          }),
        });
        const data = await res.json();
        if (res.ok && data.judgment) {
          setSystemJudgment(data.judgment as SystemJudgmentResult);
          setUndoStack((prev) => [
            ...prev,
            {
              cardId: currentCard.id,
              cardIndex: index,
              rating: data.judgment.rating,
              logMode,
              applyFsrs: shouldApplyFsrs,
              logId: data.log?.id ?? "",
              requeued: false,
              beforeSnapshot,
            },
          ]);
          setRedoStack([]);
        }
      } finally {
        setSystemSubmitting(false);
      }
    },
    [
      applyFsrsInFree,
      currentCard,
      index,
      mode,
      peekedFurigana,
      sprintMode,
      systemJudgment,
      systemSubmitting,
    ]
  );

  const advanceSystemCard = useCallback(() => {
    setCompletedCount((c) => c + 1);
    setIndex((i) => i + 1);
    setFlipped(false);
    setCardSeconds(0);
    setSelectedChoice(null);
    setTypedAnswer("");
    setWriteResult(null);
    setPeekedFurigana(false);
    setSystemJudgment(null);
    questionStartMsRef.current = Date.now();
  }, []);

  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0 || historyBusy) return;
    const entry = undoStack[undoStack.length - 1];
    setHistoryBusy(true);
    try {
      const res = await fetch("/api/study/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: entry.cardId,
          logId: entry.logId,
          applyFsrs: entry.applyFsrs,
          restoreState: entry.beforeSnapshot,
        }),
      });
      if (res.ok) {
        if (entry.requeued) {
          setCards((prev) => prev.slice(0, -1));
        }
        setUndoStack((prev) => prev.slice(0, -1));
        setRedoStack((prev) => [...prev, entry]);
        setIndex(entry.cardIndex);
        setCompletedCount((c) => Math.max(0, c - 1));
        setFlipped(true);
        setCardSeconds(0);
        setSelectedChoice(null);
        setWriteResult(null);
      }
    } finally {
      setHistoryBusy(false);
    }
  }, [historyBusy, undoStack]);

  const handleRedo = useCallback(async () => {
    if (redoStack.length === 0 || historyBusy) return;
    const entry = redoStack[redoStack.length - 1];
    setHistoryBusy(true);
    try {
      const res = await fetch("/api/study/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: entry.cardId,
          rating: entry.rating,
          mode: entry.logMode,
          applyFsrs: entry.applyFsrs,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const newLogId = data?.log?.id ?? "";
      if (res.ok) {
        if (entry.requeued) {
          const targetCard = cards[entry.cardIndex];
          if (targetCard) setCards((prev) => [...prev, targetCard]);
        }
        setRedoStack((prev) => prev.slice(0, -1));
        setUndoStack((prev) => [...prev, { ...entry, logId: newLogId }]);
        setIndex(entry.cardIndex + 1);
        setCompletedCount((c) => c + 1);
        setFlipped(false);
        setCardSeconds(0);
        setSelectedChoice(null);
        setWriteResult(null);
      }
    } finally {
      setHistoryBusy(false);
    }
  }, [cards, historyBusy, redoStack]);

  // Keyboard shortcuts for FSRS Flip, Quiz, Write, and System modes (1-4, A-D, Enter/Space)
  useEffect(() => {
    function resolveNumber1to4(e: KeyboardEvent): number {
      if (e.code === "Digit1" || e.code === "Numpad1" || e.key === "1") return 1;
      if (e.code === "Digit2" || e.code === "Numpad2" || e.key === "2") return 2;
      if (e.code === "Digit3" || e.code === "Numpad3" || e.key === "3") return 3;
      if (e.code === "Digit4" || e.code === "Numpad4" || e.key === "4") return 4;
      return 0;
    }

    function resolveChoiceIndex(e: KeyboardEvent): number {
      const num = resolveNumber1to4(e);
      if (num >= 1 && num <= 4) return num - 1;
      const lower = e.key.toLowerCase();
      return ["a", "b", "c", "d"].indexOf(lower);
    }

    function onKeyDown(e: KeyboardEvent) {
      if (editing) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (
        (e.target instanceof HTMLInputElement && !e.target.disabled) ||
        (e.target instanceof HTMLTextAreaElement && !e.target.disabled)
      ) {
        return;
      }
      if (!currentCard) return;

      if (cardStyle === "system") {
        const isSystemQuiz =
          activeChallenge === "quiz_meaning" ||
          activeChallenge === "quiz_setsuzoku";
        if (systemJudgment) {
          if (e.code === "Space" || e.code === "Enter") {
            e.preventDefault();
            advanceSystemCard();
          }
          return;
        }
        if (isSystemQuiz && selectedChoice === null && activeChallenge) {
          const idx = resolveChoiceIndex(e);
          if (idx !== -1 && quizOptions[idx] !== undefined) {
            e.preventDefault();
            const chosen = quizOptions[idx];
            setSelectedChoice(chosen);
            const expected =
              activeChallenge === "quiz_setsuzoku"
                ? (parseFieldsJson(currentCard.note.fieldsJson).setsuzoku ?? "")
                : getFrontBack(currentCard).back;
            submitSystemAttempt(chosen === expected ? 1 : 0, activeChallenge);
          }
        }
        return;
      }

      if (cardStyle === "quiz") {
        if (selectedChoice === null) {
          const idx = resolveChoiceIndex(e);
          if (idx !== -1 && quizOptions[idx] !== undefined) {
            e.preventDefault();
            setSelectedChoice(quizOptions[idx]);
          }
        } else if (e.code === "Space" || e.code === "Enter") {
          e.preventDefault();
          const { back } = getFrontBack(currentCard);
          submitGrade(selectedChoice === back ? 3 : 1);
        }
        return;
      }

      if (cardStyle === "write") {
        if (writeResult) {
          if (e.code === "Space" || e.code === "Enter") {
            e.preventDefault();
            submitGrade(writeResult.suggestedRating);
          } else {
            const num = resolveNumber1to4(e);
            if (num !== 0) {
              e.preventDefault();
              submitGrade(num);
            }
          }
        }
        return;
      }

      if (cardStyle !== "flip") return;

      if (e.code === "Space" || e.code === "Enter") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (flipped) {
        const num = resolveNumber1to4(e);
        if (num !== 0) {
          e.preventDefault();
          submitGrade(num);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeChallenge,
    advanceSystemCard,
    currentCard,
    editing,
    flipped,
    cardStyle,
    getFrontBack,
    quizOptions,
    selectedChoice,
    submitGrade,
    submitSystemAttempt,
    systemJudgment,
    writeResult,
  ]);

  const remaining = Math.max(0, cards.length - index);

  return (
    <div className="max-w-3xl mx-auto space-y-3 pb-28">
      {/* Combined Compact Back + Deck Status Header */}
      <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href={params.deckId === "all" ? "/" : `/decks/${params.deckId}`}
            title="Kembali"
            aria-label="Kembali"
            className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-stone-50 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-stone-800 shrink-0 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold tracking-tight truncate">
              {deckInfo?.name ?? "Memuat..."}
            </h1>
            {deckInfo?.description && (
              <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                {deckInfo.description}
              </p>
            )}
          </div>
        </div>

        {deckInfo && (
          <div className="flex items-center gap-2 shrink-0 text-xs">
            <div
              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-stone-100 dark:bg-stone-800/90 font-semibold tabular-nums"
              title="Biru: Baru • Merah: Salah / Belajar • Hijau: Sisa Review"
            >
              <span className="text-sky-600 dark:text-sky-400">
                {deckInfo.newCount}
              </span>
              <span className="text-rose-600 dark:text-rose-400">
                {deckInfo.learningCount}
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {deckInfo.reviewDueCount}
              </span>
            </div>
            <span className="text-stone-500 dark:text-stone-400 tabular-nums">
              {deckInfo.totalCards} kartu
            </span>
          </div>
        )}
      </div>

      {/* Unified Single-Row Study Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Left: Mode Switcher (FSRS / Extra / Knowt) */}
        <div className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-stone-200/70 dark:bg-stone-800/70">
          {(
            [
              {
                id: "fsrs",
                label: "FSRS",
                activeClass:
                  "bg-white dark:bg-[#18181B] text-indigo-600 dark:text-indigo-400 shadow-xs",
              },
              {
                id: "extra_ahead",
                label: "Extra",
                activeClass:
                  "bg-white dark:bg-[#18181B] text-amber-600 dark:text-amber-400 shadow-xs",
              },
              {
                id: "free",
                label: "Knowt",
                activeClass:
                  "bg-white dark:bg-[#18181B] text-teal-600 dark:text-teal-400 shadow-xs",
              },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                mode === m.id
                  ? m.activeClass
                  : "text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-200"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Center: Card Style (Uji Sistem / Flashcard / Pilihan Ganda / Ketik) */}
        <div className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-stone-100 dark:bg-stone-800/70 border border-stone-200/80 dark:border-stone-800">
          {(
            [
              { id: "system", label: "Uji Sistem", icon: ShieldCheck },
              { id: "flip", label: "Flashcard", icon: Layers },
              { id: "quiz", label: "Pilihan Ganda", icon: HelpCircle },
              { id: "write", label: "Ketik", icon: Keyboard },
            ] as const
          ).map((sub) => {
            const Icon = sub.icon;
            return (
              <button
                key={sub.id}
                type="button"
                title={sub.label}
                aria-label={sub.label}
                onClick={() => {
                  setCardStyle(sub.id);
                  setFlipped(false);
                  setSelectedChoice(null);
                  setWriteResult(null);
                  setPeekedFurigana(false);
                  setSystemJudgment(null);
                  questionStartMsRef.current = Date.now();
                }}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  cardStyle === sub.id
                    ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                    : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden md:inline">{sub.label}</span>
              </button>
            );
          })}
        </div>

        {/* Right: Stopwatch + Sprint + Tools */}
        <div className="flex items-center gap-1">
          {cardStyle === "system" && (
            <button
              type="button"
              onClick={() => setSprintMode((v) => !v)}
              title="Sprint Mode: jawaban >10 detik dinilai Hard"
              className={`inline-flex items-center gap-1 px-2 h-7 rounded-lg border text-[11px] font-semibold transition-colors ${
                sprintMode
                  ? "border-amber-400 bg-amber-400/20 text-amber-700 dark:text-amber-300"
                  : "border-stone-200 dark:border-stone-700 text-stone-500 hover:bg-stone-50 dark:hover:bg-stone-800"
              }`}
            >
              <Timer className="w-3 h-3" />
              <span className="hidden sm:inline">Sprint</span>
            </button>
          )}
          <div
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-stone-100 dark:bg-stone-800/80 text-[11px] font-mono tabular-nums text-stone-700 dark:text-stone-300"
            title="Waktu kartu saat ini / Total waktu sesi"
          >
            <Clock className="w-3 h-3 text-amber-500" />
            <span>{formatTimer(cardSeconds)}</span>
            <span className="text-stone-400 hidden sm:inline">/</span>
            <span className="text-stone-500 dark:text-stone-400 hidden sm:inline">
              {formatTimer(sessionSeconds)}
            </span>
          </div>

          <button
            type="button"
            disabled={undoStack.length === 0 || historyBusy}
            onClick={handleUndo}
            className="w-7 h-7 rounded-lg border border-stone-200 dark:border-stone-700 flex items-center justify-center hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
            title="Undo penilaian terakhir"
            aria-label="Undo"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={redoStack.length === 0 || historyBusy}
            onClick={handleRedo}
            className="w-7 h-7 rounded-lg border border-stone-200 dark:border-stone-700 flex items-center justify-center hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
            title="Redo penilaian"
            aria-label="Redo"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setSwapFrontBack((v) => !v);
              setFlipped(false);
            }}
            className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors ${
              swapFrontBack
                ? "border-amber-400 bg-amber-400/15 text-amber-600 dark:text-amber-300"
                : "border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800"
            }`}
            title={
              swapFrontBack
                ? "Mode: Belakang → Depan (klik untuk balik)"
                : "Balik Depan ↔ Belakang kartu"
            }
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (cards.length <= index + 1) return;
              const done = cards.slice(0, index);
              const rest = shuffleArray(cards.slice(index));
              setCards([...done, ...rest]);
              setFlipped(false);
              setCardSeconds(0);
            }}
            className="w-7 h-7 rounded-lg border border-stone-200 dark:border-stone-700 flex items-center justify-center hover:bg-stone-50 dark:hover:bg-stone-800"
            title="Acak sisa kartu (Shuffle)"
          >
            <Shuffle className="w-3.5 h-3.5" />
          </button>

          {currentCard && (
            <button
              type="button"
              onClick={openEditCurrentCard}
              className="w-7 h-7 rounded-lg border border-stone-200 dark:border-stone-700 flex items-center justify-center hover:bg-stone-50 dark:hover:bg-stone-800"
              title="Edit kartu ini"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={cycleFuriganaMode}
            className="w-7 h-7 rounded-lg border border-stone-200 dark:border-stone-700 flex items-center justify-center hover:bg-stone-50 dark:hover:bg-stone-800"
            title={`Furigana: ${
              activeFuriganaMode === "hover"
                ? "Hover"
                : activeFuriganaMode === "show"
                  ? "Tampil"
                  : "Sembunyi"
            } (klik untuk ubah)`}
          >
            {activeFuriganaMode === "hide" ? (
              <EyeOff className="w-3.5 h-3.5 text-stone-400" />
            ) : (
              <Eye className="w-3.5 h-3.5 text-indigo-500" />
            )}
          </button>
        </div>
      </div>

      {/* Optional Knowt FSRS Toggle */}
      {mode === "free" && (
        <div className="flex justify-end">
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-teal-800 dark:text-teal-300 cursor-pointer px-2.5 py-1 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-900/50">
            <input
              type="checkbox"
              checked={applyFsrsInFree}
              onChange={(e) => setApplyFsrsInFree(e.target.checked)}
              className="rounded text-teal-600 focus:ring-teal-500"
            />
            Update jadwal FSRS
          </label>
        </div>
      )}

      {/* Sub-controls for Extra Ahead */}
      {mode === "extra_ahead" && (
        <div className="flex items-center justify-between rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 px-3.5 py-2 text-xs">
          <span className="text-amber-900 dark:text-amber-200 font-medium">
            Tarik kartu yang akan jatuh tempo dalam:
          </span>
          <div className="w-40 shrink-0">
            <ModernSelect
              hideEmptyOption
              value={String(aheadDays)}
              onChange={(val) => setAheadDays(Number(val))}
              options={[
                { value: "1", label: "1 hari ke depan" },
                { value: "3", label: "3 hari ke depan" },
                { value: "7", label: "7 hari ke depan" },
                { value: "14", label: "14 hari ke depan" },
                { value: "30", label: "30 hari ke depan" },
              ]}
            />
          </div>
        </div>
      )}

      {/* Session Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-stone-500">
          <span>
            Progres sesi:{" "}
            <span className="font-semibold text-stone-700 dark:text-stone-300 tabular-nums">
              {completedCount} / {cards.length}
            </span>
          </span>
          <span className="tabular-nums">Tersisa: {remaining} kartu</span>
        </div>
        <div className="h-2 w-full rounded-full bg-stone-200/80 dark:bg-stone-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-amber-400 transition-all duration-300"
            style={{
              width: `${
                cards.length > 0
                  ? Math.min(100, Math.round((index / cards.length) * 100))
                  : 0
              }%`,
            }}
          />
        </div>
      </div>

      {/* Main Study Card */}
      {loading ? (
        <div className="h-72 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse" />
      ) : !currentCard ? (
        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-8 text-center space-y-4 shadow-xs">
          <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-500" />
          <div>
            <h2 className="text-lg font-bold">Sesi Selesai!</h2>
            <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
              {mode === "fsrs"
                ? "Semua kartu yang jatuh tempo sudah direview. Mau tambah porsi review?"
                : "Semua kartu dalam sesi ini telah dipelajari."}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            {mode === "fsrs" && (
              <button
                onClick={() => setMode("extra_ahead")}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
              >
                <Zap className="w-4 h-4" />
                Lanjut Extra Review / Ahead
              </button>
            )}
            <button
              onClick={() => setMode("free")}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold"
            >
              <Sparkles className="w-4 h-4" />
              Latihan Bebas (Knowt Mode)
            </button>
            <button
              onClick={loadQueue}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold"
            >
              <RotateCcw className="w-4 h-4" />
              Muat Ulang
            </button>
          </div>
        </div>
      ) : (
        (() => {
          const { fields, defs, front, back } = getFrontBack(currentCard);
          const extraDefs = defs.filter(
            (d) =>
              d.key !== currentCard.note.noteType.frontField &&
              d.key !== currentCard.note.noteType.backField &&
              fields[d.key]
          );
          const contextDefs = extraDefs.filter(
            (d) =>
              d.key !== "reading" &&
              d.key !== "jlptLevel" &&
              d.key !== "partOfSpeech" &&
              d.key !== "setsuzoku"
          );

          // SYSTEM-JUDGED MASTERY MODE (Uji Sistem)
          if (cardStyle === "system" && activeChallenge) {
            const isSystemQuiz =
              activeChallenge === "quiz_meaning" ||
              activeChallenge === "quiz_setsuzoku";
            const expectedQuizAnswer =
              activeChallenge === "quiz_setsuzoku"
                ? (fields.setsuzoku ?? "")
                : back;

            const challengePrompt =
              activeChallenge === "quiz_meaning"
                ? "Tahap 1 (Kenal) • Pilih arti yang tepat (1–4)"
                : activeChallenge === "type_reading"
                  ? "Tahap 2 (Baca Kanji) • Ketik cara baca (Hiragana / Romaji)"
                  : activeChallenge === "quiz_setsuzoku"
                    ? "Tahap 2 (Setsuzoku) • Pilih koneksi tata bahasa yang tepat"
                    : "Tahap 3 (Recall Aktif) • Ketik arti dengan tepat";

            const numColors = [
              "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
              "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
              "bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300",
              "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
            ];

            const ratingStyleMap: Record<number, string> = {
              1: "bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-200",
              2: "bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-200",
              3: "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-200",
              4: "bg-indigo-50 border-indigo-200 text-indigo-800 dark:bg-indigo-950/40 dark:border-indigo-900 dark:text-indigo-200",
            };

            const displayStage = systemJudgment
              ? systemJudgment.nextStage
              : currentCard.masteryStage;
            const displayScore = systemJudgment
              ? systemJudgment.nextScore
              : currentCard.masteryScore;

            return (
              <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-5 sm:p-6 space-y-5 shadow-xs">
                {/* Card Header: Deck + Mastery Telemetry */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-stone-400">
                    <span>{currentCard.deck.name}</span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Uji Sistem{sprintMode ? " (Sprint)" : ""}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-semibold tabular-nums">
                      Stage {displayStage}/3
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold tabular-nums">
                      Mastery {displayScore}%
                    </span>
                  </div>
                </div>

                {/* Front Word / Pattern */}
                <div className="text-center py-3 space-y-1.5">
                  <div className="text-2xl sm:text-3xl font-bold">
                    <FuriganaText
                      text={front}
                      mode={
                        systemJudgment
                          ? activeFuriganaMode
                          : activeFuriganaMode === "show"
                            ? "hover"
                            : activeFuriganaMode
                      }
                      onPeek={() => setPeekedFurigana(true)}
                    />
                  </div>
                  {systemJudgment && fields.reading && (
                    <div className="text-sm text-[var(--accent)] font-medium">
                      {fields.reading}
                    </div>
                  )}
                  {!systemJudgment && peekedFurigana && (
                    <div className="text-[11px] text-amber-600 dark:text-amber-400">
                      Mengintip furigana terdeteksi (nilai maksimal: Hard)
                    </div>
                  )}
                </div>

                {/* Challenge Input Area */}
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                    {challengePrompt}
                  </div>

                  {isSystemQuiz ? (
                    <div className="grid sm:grid-cols-2 gap-3">
                      {quizOptions.map((opt, idx) => {
                        const isCorrect = opt === expectedQuizAnswer;
                        const isSelected = selectedChoice === opt;
                        let btnStyle =
                          "border-stone-200 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 hover:bg-stone-50/70 dark:hover:bg-stone-800/40";
                        if (selectedChoice !== null) {
                          if (isCorrect) {
                            btnStyle =
                              "border-emerald-500 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100";
                          } else if (isSelected) {
                            btnStyle =
                              "border-rose-500 bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100";
                          } else {
                            btnStyle =
                              "border-stone-200 dark:border-stone-800 opacity-50";
                          }
                        }

                        return (
                          <button
                            key={idx}
                            type="button"
                            disabled={
                              selectedChoice !== null || systemSubmitting
                            }
                            onClick={() => {
                              setSelectedChoice(opt);
                              submitSystemAttempt(
                                opt === expectedQuizAnswer ? 1 : 0,
                                activeChallenge
                              );
                            }}
                            className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 ${btnStyle}`}
                          >
                            <span
                              className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                                numColors[idx % numColors.length]
                              }`}
                            >
                              {idx + 1}
                            </span>
                            <div className="min-w-0 flex-1 text-sm">
                              <MeaningText
                                text={opt}
                                furiganaMode={activeFuriganaMode}
                                compact
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!typedAnswer.trim() || systemJudgment) return;
                        if (activeChallenge === "type_reading") {
                          const res = gradeReadingAnswer(
                            typedAnswer,
                            fields.reading ?? ""
                          );
                          submitSystemAttempt(res.score, "type_reading");
                        } else {
                          const res = gradeTypedAnswer(typedAnswer, back);
                          submitSystemAttempt(res.score, "type_meaning");
                        }
                      }}
                      className="space-y-2.5"
                    >
                      <input
                        type="text"
                        value={typedAnswer}
                        onChange={(e) => setTypedAnswer(e.target.value)}
                        disabled={Boolean(systemJudgment) || systemSubmitting}
                        placeholder={
                          activeChallenge === "type_reading"
                            ? "Ketik bacaan hiragana atau romaji (mis. tekisei)..."
                            : "Ketik arti kata / pola kalimat..."
                        }
                        autoFocus
                        className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-70"
                      />
                      {activeChallenge === "type_reading" &&
                        typedAnswer.trim() &&
                        !systemJudgment && (
                          <div className="text-xs text-stone-500">
                            Preview Hiragana:{" "}
                            <span className="font-semibold text-indigo-500">
                              {toHiragana(typedAnswer)}
                            </span>
                          </div>
                        )}
                      {!systemJudgment && (
                        <button
                          type="submit"
                          disabled={!typedAnswer.trim() || systemSubmitting}
                          className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-sm font-semibold disabled:opacity-40 transition-colors"
                        >
                          {systemSubmitting
                            ? "Sistem Menilai..."
                            : "Nilai Jawaban"}
                        </button>
                      )}
                    </form>
                  )}
                </div>

                {/* System Verdict Panel */}
                {systemJudgment && (
                  <div className="space-y-3 pt-2 border-t border-stone-100 dark:border-stone-800">
                    <div
                      className={`rounded-xl border px-4 py-3 space-y-1 ${
                        ratingStyleMap[systemJudgment.rating]
                      }`}
                    >
                      <div className="flex items-center justify-between text-sm font-bold">
                        <span>
                          Penilaian Sistem: {systemJudgment.ratingLabel}
                        </span>
                        <span className="text-xs font-semibold tabular-nums">
                          Mastery {systemJudgment.masteryDelta >= 0 ? "+" : ""}
                          {systemJudgment.masteryDelta}% →{" "}
                          {systemJudgment.nextScore}%
                        </span>
                      </div>
                      <div className="text-xs opacity-90">
                        {systemJudgment.reason}
                      </div>
                    </div>

                    <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 p-3.5 space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                        Jawaban Referensi
                      </div>
                      <MeaningText
                        text={back}
                        furiganaMode={activeFuriganaMode}
                        compact
                      />
                      {fields.setsuzoku && (
                        <div className="text-xs text-rose-600 dark:text-rose-400 pt-1">
                          <span className="font-semibold">Setsuzoku: </span>
                          {fields.setsuzoku}
                        </div>
                      )}
                    </div>

                    {contextDefs.length > 0 && (
                      <div className="space-y-2">
                        {contextDefs.map((d) => (
                          <div
                            key={d.key}
                            className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/70 dark:border-stone-800 px-3.5 py-2.5 text-base"
                          >
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-0.5">
                              {d.label}
                            </div>
                            <div className="text-stone-900 dark:text-stone-100 leading-relaxed whitespace-pre-wrap">
                              <FuriganaText
                                text={fields[d.key]}
                                mode={activeFuriganaMode}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Floating Bottom Next Bar (No scroll needed) */}
                    <div className="fixed bottom-24 md:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl rounded-2xl bg-white/95 dark:bg-[#18181B]/95 backdrop-blur-md border border-stone-200 dark:border-stone-700 shadow-2xl px-4 py-3 flex items-center justify-between gap-3">
                      <span className="text-xs text-stone-500 dark:text-stone-400 hidden sm:inline">
                        Tekan{" "}
                        <kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800">
                          Enter
                        </kbd>{" "}
                        atau{" "}
                        <kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800">
                          Space
                        </kbd>{" "}
                        untuk lanjut
                      </span>
                      <button
                        type="button"
                        onClick={advanceSystemCard}
                        className="ml-auto px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-semibold transition-colors"
                      >
                        Lanjut →
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          }

          // QUIZ MODE (Pilihan Ganda 2x2 dengan shortcut 1-4)
          if (cardStyle === "quiz") {
            const numColors = [
              "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
              "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
              "bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300",
              "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
            ];

            return (
              <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-5 sm:p-6 space-y-5 shadow-xs">
                <div className="flex items-center justify-between text-xs text-stone-400">
                  <span>{currentCard.deck.name}</span>
                  <span>{currentCard.note.noteType.name}</span>
                </div>

                <div className="text-center py-3">
                  <div className="text-2xl sm:text-3xl font-bold">
                    <FuriganaText
                      text={front}
                      mode={
                        selectedChoice !== null
                          ? activeFuriganaMode
                          : activeFuriganaMode === "show"
                            ? "hover"
                            : activeFuriganaMode
                      }
                    />
                  </div>
                  {selectedChoice !== null && fields.reading && (
                    <div className="text-sm text-[var(--accent)] font-medium mt-1">
                      {fields.reading}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                    Pilih jawaban yang cocok (tekan <kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800">1</kbd>–<kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800">4</kbd>)
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {quizOptions.map((opt, idx) => {
                      const isCorrect = opt === back;
                      const isSelected = selectedChoice === opt;
                      let btnStyle =
                        "border-stone-200 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 hover:bg-stone-50/70 dark:hover:bg-stone-800/40";
                      if (selectedChoice !== null) {
                        if (isCorrect) {
                          btnStyle =
                            "border-emerald-500 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100";
                        } else if (isSelected) {
                          btnStyle =
                            "border-rose-500 bg-rose-50/80 dark:bg-rose-950/40 text-rose-900 dark:text-rose-100";
                        } else {
                          btnStyle =
                            "border-stone-200 dark:border-stone-800 opacity-50";
                        }
                      }

                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={selectedChoice !== null}
                          onClick={() => setSelectedChoice(opt)}
                          className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start gap-3 ${btnStyle}`}
                        >
                          <span
                            className={`w-7 h-7 rounded-full text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                              numColors[idx % numColors.length]
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1 text-sm">
                            <MeaningText
                              text={opt}
                              furiganaMode={activeFuriganaMode}
                              compact
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {selectedChoice !== null && (
                  <>
                    {contextDefs.length > 0 && (
                      <div className="space-y-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                        {contextDefs.map((d) => (
                          <div
                            key={d.key}
                            className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/70 dark:border-stone-800 px-3.5 py-2.5 text-base"
                          >
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-0.5">
                              {d.label}
                            </div>
                            <div className="text-stone-900 dark:text-stone-100 leading-relaxed whitespace-pre-wrap">
                              <FuriganaText
                                text={fields[d.key]}
                                mode={activeFuriganaMode}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Floating Bottom Next Bar (No scroll needed) */}
                    <div className="fixed bottom-24 md:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl rounded-2xl bg-white/95 dark:bg-[#18181B]/95 backdrop-blur-md border border-stone-200 dark:border-stone-700 shadow-2xl px-4 py-3 flex items-center justify-between gap-3">
                      <span className="text-xs text-stone-500 dark:text-stone-400 hidden sm:inline">
                        Tekan <kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800">Enter</kbd> atau <kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800">Space</kbd> untuk lanjut
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          submitGrade(selectedChoice === back ? 3 : 1)
                        }
                        className="ml-auto px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-semibold transition-colors"
                      >
                        Lanjut →
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          }

          // WRITE MODE (Ketik Jawaban dengan Auto-Judgement FSRS)
          if (cardStyle === "write") {
            const suggestedPreview = writeResult
              ? currentCard.gradePreviews.find(
                  (g) => g.rating === writeResult.suggestedRating
                )
              : null;
            const showInterval = mode !== "free" || applyFsrsInFree;

            const verdictBannerStyle =
              writeResult?.verdict === "correct"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-200"
                : writeResult?.verdict === "almost"
                  ? "bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-200"
                  : "bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-900 dark:text-rose-200";

            const verdictTitle =
              writeResult?.verdict === "correct"
                ? "Benar!"
                : writeResult?.verdict === "almost"
                  ? "Kurang Tepat / Hampir Benar"
                  : "Masih Salah";

            return (
              <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-6 space-y-5 shadow-xs">
                <div className="flex items-center justify-between text-xs text-stone-400">
                  <span>{currentCard.deck.name}</span>
                  <span>Mode Ketik</span>
                </div>

                <div className="text-center py-4">
                  <div className="text-2xl sm:text-3xl font-bold">
                    <FuriganaText
                      text={front}
                      mode={
                        writeResult
                          ? activeFuriganaMode
                          : activeFuriganaMode === "show"
                            ? "hover"
                            : activeFuriganaMode
                      }
                    />
                  </div>
                  {writeResult && fields.reading && (
                    <div className="text-sm text-[var(--accent)] font-medium mt-1">
                      {fields.reading}
                    </div>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!typedAnswer.trim()) return;
                    setWriteResult(gradeTypedAnswer(typedAnswer, back));
                  }}
                  className="space-y-3"
                >
                  <input
                    type="text"
                    value={typedAnswer}
                    onChange={(e) => setTypedAnswer(e.target.value)}
                    disabled={Boolean(writeResult)}
                    placeholder="Ketik arti atau jawaban..."
                    autoFocus
                    className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-70"
                  />
                  {!writeResult && (
                    <button
                      type="submit"
                      disabled={!typedAnswer.trim()}
                      className="w-full py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-sm font-semibold disabled:opacity-40 transition-colors"
                    >
                      Periksa Jawaban
                    </button>
                  )}
                </form>

                {writeResult && (
                  <div className="space-y-3 pt-2 border-t border-stone-100 dark:border-stone-800">
                    {/* Auto-Judgement Banner */}
                    <div
                      className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-2 ${verdictBannerStyle}`}
                    >
                      <div>
                        <div className="text-sm font-bold">{verdictTitle}</div>
                        <div className="text-xs opacity-80 mt-0.5">
                          Kecocokan: {Math.round(writeResult.score * 100)}% •
                          Judgement:{" "}
                          <span className="font-semibold">
                            {writeResult.suggestedLabel}
                          </span>
                          {showInterval && suggestedPreview
                            ? ` (${suggestedPreview.interval})`
                            : ""}
                        </div>
                      </div>
                    </div>

                    {/* Reference Answer */}
                    <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 p-3.5 space-y-1">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                        Arti / Jawaban Benar
                      </div>
                      <MeaningText
                        text={back}
                        furiganaMode={activeFuriganaMode}
                        compact
                      />
                    </div>

                    {contextDefs.length > 0 && (
                      <div className="space-y-2">
                        {contextDefs.map((d) => (
                          <div
                            key={d.key}
                            className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/70 dark:border-stone-800 px-3.5 py-2.5 text-base"
                          >
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-0.5">
                              {d.label}
                            </div>
                            <div className="text-stone-900 dark:text-stone-100 leading-relaxed whitespace-pre-wrap">
                              <FuriganaText
                                text={fields[d.key]}
                                mode={activeFuriganaMode}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Floating Primary Judgement Action (No scroll needed) */}
                    <div className="fixed bottom-24 md:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl rounded-2xl bg-white/95 dark:bg-[#18181B]/95 backdrop-blur-md border border-stone-200 dark:border-stone-700 shadow-2xl px-4 py-3 flex items-center justify-between gap-3">
                      <span className="text-xs text-stone-500 dark:text-stone-400 hidden sm:inline">
                        Simpan sebagai{" "}
                        <span className="font-semibold text-stone-800 dark:text-stone-100">
                          {writeResult.suggestedLabel}
                        </span>{" "}
                        · <kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800">Enter</kbd> lanjut / <kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800">1–4</kbd> pilih manual
                      </span>
                      <button
                        type="button"
                        onClick={() => submitGrade(writeResult.suggestedRating)}
                        className="ml-auto py-2.5 px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs sm:text-sm font-semibold transition-colors"
                      >
                        Lanjut — {writeResult.suggestedLabel}
                        {showInterval && suggestedPreview
                          ? ` (${suggestedPreview.interval})`
                          : ""}
                      </button>
                    </div>

                    {/* Optional Manual Override */}
                    <div className="grid grid-cols-4 gap-1.5 pt-1">
                      {currentCard.gradePreviews.map((g) => (
                        <button
                          key={g.rating}
                          type="button"
                          onClick={() => submitGrade(g.rating)}
                          className="py-1.5 px-2 rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-[11px] font-medium text-stone-600 dark:text-stone-300 transition-colors"
                        >
                          {g.label}
                          {showInterval ? ` (${g.interval})` : ""}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          }

          // FLIP CARD (FSRS, Extra Ahead, or Knowt Flip)
          const cardBadges = (
            <div className="flex items-center justify-between text-xs text-stone-400">
              <span>{currentCard.deck.name}</span>
              <div className="flex items-center gap-1.5">
                {fields.partOfSpeech && (
                  <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 font-semibold">
                    {formatPartOfSpeech(fields.partOfSpeech)}
                  </span>
                )}
                {fields.jlptLevel && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 font-semibold">
                    {fields.jlptLevel}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-500">
                  {currentCard.note.noteType.name}
                </span>
              </div>
            </div>
          );

          return (
            <div className="space-y-4">
              <div key={currentCard.id} className="flashcard-scene">
                <div
                  onClick={() => setFlipped((f) => !f)}
                  className={`flashcard-inner cursor-pointer select-none ${
                    flipped ? "is-flipped" : ""
                  }`}
                >
                  {/* Front Face */}
                  <div
                    aria-hidden={flipped}
                    className={`flashcard-face min-h-[280px] rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-6 flex flex-col justify-between shadow-xs hover:border-indigo-300 dark:hover:border-indigo-800 transition-colors ${
                      flipped ? "pointer-events-none" : ""
                    }`}
                  >
                    {cardBadges}

                    <div className="text-center py-6 my-auto space-y-2">
                      <div className="text-3xl sm:text-4xl font-bold tracking-tight">
                        <FuriganaText text={front} mode={activeFuriganaMode} />
                      </div>
                    </div>

                    <div className="text-center text-xs text-stone-400 pt-2">
                      Ketuk kartu atau tekan{" "}
                      <kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800">
                        Space
                      </kbd>{" "}
                      untuk melihat jawaban
                    </div>
                  </div>

                  {/* Back Face */}
                  <div
                    aria-hidden={!flipped}
                    className={`flashcard-face flashcard-face-back min-h-[280px] rounded-2xl bg-white dark:bg-[#18181B] border border-indigo-200/80 dark:border-indigo-900/60 p-6 flex flex-col justify-between shadow-sm hover:border-indigo-300 dark:hover:border-indigo-800 transition-colors ${
                      !flipped ? "pointer-events-none" : ""
                    }`}
                  >
                    <div className="space-y-4">
                      {cardBadges}

                      <div className="text-center py-2 space-y-1.5">
                        <div className="text-2xl sm:text-3xl font-bold tracking-tight">
                          <FuriganaText text={front} mode={activeFuriganaMode} />
                        </div>
                        {fields.reading && (
                          <div className="text-base text-[var(--accent)] font-medium">
                            {fields.reading}
                          </div>
                        )}
                      </div>

                      <div className="pt-4 border-t border-stone-100 dark:border-stone-800 space-y-3 text-left">
                        <div>
                          <div className="text-[11px] uppercase tracking-wider text-stone-400 font-semibold mb-1">
                            Arti / Jawaban
                          </div>
                          <MeaningText
                            text={back}
                            furiganaMode={activeFuriganaMode}
                          />
                        </div>

                        {fields.setsuzoku && (
                          <div className="rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/50 px-3.5 py-2 text-xs">
                            <span className="font-semibold text-rose-700 dark:text-rose-300">
                              Koneksi (Setsuzoku):{" "}
                            </span>
                            <span>{fields.setsuzoku}</span>
                          </div>
                        )}

                        {extraDefs
                          .filter(
                            (d) =>
                              d.key !== "reading" &&
                              d.key !== "jlptLevel" &&
                              d.key !== "partOfSpeech" &&
                              d.key !== "setsuzoku"
                          )
                          .map((d) => (
                            <div
                              key={d.key}
                              className="rounded-xl bg-stone-50 dark:bg-stone-900/60 px-3.5 py-2.5 text-base"
                            >
                              <div className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 mb-0.5">
                                {d.label}
                              </div>
                              <div className="leading-relaxed text-stone-900 dark:text-stone-100 whitespace-pre-wrap">
                                <FuriganaText
                                  text={fields[d.key]}
                                  mode={activeFuriganaMode}
                                />
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>

                    <div className="text-center text-xs text-stone-400 pt-4">
                      Ketuk kartu atau tekan{" "}
                      <kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800">
                        Space
                      </kbd>{" "}
                      untuk melihat sisi depan
                    </div>
                  </div>
                </div>
              </div>

              {/* Floating Grade Buttons (No scroll needed) */}
              {flipped && (
                <div className="fixed bottom-24 md:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl rounded-2xl bg-white/95 dark:bg-[#18181B]/95 backdrop-blur-md border border-stone-200 dark:border-stone-700 shadow-2xl p-2.5">
                  <div className="grid grid-cols-4 gap-2">
                  {currentCard.gradePreviews.map((g) => {
                    const colorMap: Record<number, string> = {
                      1: "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:hover:bg-rose-900/70 dark:text-rose-300 dark:border-rose-900",
                      2: "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:hover:bg-amber-900/70 dark:text-amber-300 dark:border-amber-900",
                      3: "bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/70 dark:text-emerald-300 dark:border-emerald-900",
                      4: "bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/70 dark:text-indigo-300 dark:border-indigo-900",
                    };
                    const iconMap: Record<number, React.ReactNode> = {
                      1: <RotateCcw className="w-4 h-4 mb-1 opacity-90" />,
                      2: <Brain className="w-4 h-4 mb-1 opacity-90" />,
                      3: <CheckCircle2 className="w-4 h-4 mb-1 opacity-90" />,
                      4: <Rocket className="w-4 h-4 mb-1 opacity-90" />,
                    };
                    const showInterval =
                      mode !== "free" || applyFsrsInFree;

                    return (
                      <button
                        key={g.rating}
                        onClick={() => submitGrade(g.rating)}
                        className={`flex flex-col items-center justify-center py-3 px-2 rounded-xl border text-xs font-semibold transition-all hover:scale-[1.02] active:scale-[0.98] ${colorMap[g.rating]}`}
                      >
                        {iconMap[g.rating]}
                        <span>
                          {g.label}{" "}
                          <span className="opacity-50 font-normal hidden sm:inline">
                            ({g.key})
                          </span>
                        </span>
                        {showInterval && (
                          <span className="text-[11px] font-normal opacity-80 mt-0.5">
                            {g.interval}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  </div>
                </div>
              )}
            </div>
          );
        })()
      )}

      {/* Edit Current Card Modal */}
      {editing && currentCard && (
        <div
          onClick={() => setEditing(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveEdit}
            className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between pb-2 border-b border-stone-100 dark:border-stone-800">
              <h3 className="text-sm font-bold">Edit Kartu</h3>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="w-8 h-8 rounded-lg border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {parseFieldDefsJson(currentCard.note.noteType.fieldsJson).map(
              (d) => (
                <div key={d.key}>
                  <label className="block text-[11px] font-medium text-stone-500 mb-1">
                    {d.label}
                  </label>
                  {d.type === "textarea" ? (
                    <textarea
                      rows={3}
                      value={editFields[d.key] ?? ""}
                      onChange={(e) =>
                        setEditFields((p) => ({
                          ...p,
                          [d.key]: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
                    />
                  ) : (
                    <input
                      type="text"
                      value={editFields[d.key] ?? ""}
                      onChange={(e) =>
                        setEditFields((p) => ({
                          ...p,
                          [d.key]: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
                    />
                  )}
                </div>
              )
            )}

            <div>
              <label className="block text-[11px] font-medium text-stone-500 mb-1">
                Tag
              </label>
              <input
                type="text"
                value={editTags}
                onChange={(e) => setEditTags(e.target.value)}
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-xl text-xs text-stone-500"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-semibold disabled:opacity-50"
              >
                {savingEdit ? "Menyimpan..." : "Simpan"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function StudyPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-stone-500">Memuat sesi belajar...</div>}>
      <StudyPageInner />
    </Suspense>
  );
}
