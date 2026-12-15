"use client";
import { LanguagePractice } from "@/components/LanguagePractice";
import { parseNoteConfig, resolveNoteConfig } from "@/lib/card-config";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowLeftRight,
  Brain,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  HelpCircle,
  History,
  Keyboard,
  Layers,
  ListOrdered,
  Mic,
  PanelsTopLeft,
  Pencil,
  Redo2,
  Rocket,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Shuffle,
  Sparkles,
  Timer,
  Undo2,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { ModernSelect } from "@/components/ModernSelect";
import { SpeechInputPad } from "@/components/SpeechInputPad";
import { useFurigana, type FuriganaMode } from "@/components/FuriganaProvider";
import { useTts } from "@/components/TtsProvider";
import {
  buildMeaningGradeContext,
  type AnswerGradeResult,
  type AnswerMatchMethod,
  type AnswerMatchSource,
} from "@/lib/answer-grader";
import { gradeMeaningHybrid } from "@/lib/semantic-grade-client";
import { gradeJapaneseSpeech } from "@/lib/speech-judge";
import {
  mergeNoteFieldDefs,
  parseDeckCardTemplate,
  resolveCardFieldGroups,
  resolveStudyFieldRoles,
} from "@/lib/deck-field-layout";
import {
  buildClozePrompt,
  gradeJapaneseProduction,
  gradeReadingAnswer,
  parseCardSkillStats,
  resolveChallengeForChoiceCount,
  selectNextChallengeDetailed,
  SKILL_LABELS,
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
  skillStatsJson?: string | null;
  queueSkillKey?: string;
  selectionReason?: string;
  queueChallengeType?: ChallengeType;
  sessionRetryNum?: number;
  deck: { id: string; name: string; cardTemplateJson?: string | null };
  note: {
    id: string;
    fieldsJson: string;
    cardConfigJson?: string | null;
    tags: string;
    noteType: {
      id: string;
      name: string;
      kind: string;
      fieldsJson: string;
      frontField: string;
      backField: string;
      studyRolesJson?: string | null;
    };
  };
  gradePreviews: GradePreview[];
}

interface DeckInfo {
  name: string;
  parentName?: string | null;
  description: string | null;
  category: string;
  cardTemplateJson?: string | null;
  totalCards: number;
  newCount: number;
  learningCount: number;
  reviewDueCount: number;
}

interface QueueMeta {
  effectiveDailyReviewLimit: number;
  reviewedTodayCount: number;
  remainingToday: number;
  totalEligibleDueNow: number;
  hasMoreDueInDeck: boolean;
  dailyLimitReached: boolean;
}

interface HistoryEntry {
  cardId: string;
  cardIndex: number;
  rating: number;
  logMode: string;
  applyFsrs: boolean;
  logId: string;
  requeued: boolean;
  requeuedAtIndex?: number;
  requeuedCard?: StudyCard;
  systemJudged?: boolean;
  isSessionRetry?: boolean;
  systemTelemetry?: {
    accuracyScore: number;
    responseTimeMs: number;
    peekedFurigana: boolean;
    sprintMode: boolean;
    challengeType: ChallengeType;
  };
  objectiveTelemetry?: HistoryEntry["systemTelemetry"];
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
    skillStatsJson?: string | null;
  };
}

type StudyMode = "fsrs" | "extra_ahead" | "free" | "weak";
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
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialMode = (searchParams.get("mode") as StudyMode) || "fsrs";
  const deckIdsParam = searchParams.get("deckIds") || "";
  const cardIdsParam = searchParams.get("cardIds") || "";
  const { speak } = useTts();

  const [mode, setMode] = useState<StudyMode>(initialMode);
  const [cardStyle, setCardStyle] = useState<CardStyle>("system");
  const [activeHelp, setActiveHelp] = useState<"queue" | "format" | null>(null);
  const [aheadDays, setAheadDays] = useState(3);
  const [weakLimit, setWeakLimit] = useState(10);
  const [applyFsrsInAhead, setApplyFsrsInAhead] = useState(false);
  const [applyFsrsInFree, setApplyFsrsInFree] = useState(false);
  const [showFreeSettings, setShowFreeSettings] = useState(false);
  const [autoPlayTts, setAutoPlayTts] = useState(false);
  const [speechEnabled, setSpeechEnabled] = useState(false);
  const { furiganaMode: globalFuriganaMode } = useFurigana();
  const [furiganaOverride, setFuriganaOverride] =
    useState<FuriganaMode | null>(null);
  const activeFuriganaMode = furiganaOverride ?? globalFuriganaMode;

  const queueHelpText =
    mode === "fsrs"
      ? "FSRS mengambil kartu jatuh tempo, belajar ulang, dan kartu baru sesuai batas harian. Jawaban memperbarui jadwal."
      : mode === "extra_ahead"
        ? "Mengambil kartu yang akan jatuh tempo dalam rentang terpilih. Jadwal FSRS hanya diperbarui jika opsi Perbarui jadwal FSRS diaktifkan."
        : mode === "free"
          ? "Latihan bebas tidak mengubah jadwal FSRS kecuali opsi pembaruan jadwal diaktifkan."
          : "Smart Review memilih tantangan untuk skill yang ditargetkan dan mencatat progres otomatis tanpa mengubah jadwal FSRS.";
  const formatHelpText =
    cardStyle === "flip"
      ? "Flashcard menampilkan sisi kartu secara bergantian. Anda menilai sendiri hasil ingatan; akurasi tidak dinilai otomatis."
      : cardStyle === "quiz"
        ? "Pilihan Ganda menguji ingatan lewat beberapa opsi dan menilai jawaban secara otomatis."
        : cardStyle === "write"
          ? "Ketik meminta Anda menulis jawaban, lalu menilainya secara otomatis."
          : "Smart Review memilih tantangan belajar dan menilai jawaban secara otomatis.";

  useEffect(() => {
    try {
      setAutoPlayTts(localStorage.getItem("ngapal:study-autoplay-tts") === "true");
      setSpeechEnabled(localStorage.getItem("ngapal:study-smart-speech") === "true");
    } catch {}
  }, []);

  function toggleSpeechEnabled() {
    setSpeechEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("ngapal:study-smart-speech", String(next));
      } catch {}
      return next;
    });
  }

  function toggleAutoPlayTts() {
    setAutoPlayTts((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("ngapal:study-autoplay-tts", String(next));
      } catch {}
      return next;
    });
  }

  function cycleFuriganaMode() {
    const order: FuriganaMode[] = ["hover", "show", "hide"];
    const next = order[(order.indexOf(activeFuriganaMode) + 1) % order.length];
    setFuriganaOverride(next);
  }

  const [cards, setCards] = useState<StudyCard[]>([]);
  const [distractorPool, setDistractorPool] = useState<{
    meanings: string[];
    fronts: string[];
    setsuzoku: string[];
  }>({ meanings: [], fronts: [], setsuzoku: [] });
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
  const [gradingSemantic, setGradingSemantic] = useState(false);
  const [systemMatchInfo, setSystemMatchInfo] = useState<{
    method?: AnswerMatchMethod;
    source?: AnswerMatchSource;
    reason?: string;
  } | null>(null);
  const [sprintMode, setSprintMode] = useState(false);
  const [skippedSpeechCardId, setSkippedSpeechCardId] = useState<string | null>(null);
  const [spokenTranscript, setSpokenTranscript] = useState<string | null>(null);
  const [peekedFurigana, setPeekedFurigana] = useState(false);
  const [systemJudgment, setSystemJudgment] =
    useState<SystemJudgmentResult | null>(null);
  const [systemSubmitting, setSystemSubmitting] = useState(false);
  const [sessionMissCounts, setSessionMissCounts] = useState<
    Record<string, number>
  >({});
  const [relearnedCardIds, setRelearnedCardIds] = useState<Set<string>>(
    () => new Set()
  );
  const [lastRequeueLag, setLastRequeueLag] = useState<number | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [queueMeta, setQueueMeta] = useState<QueueMeta | null>(null);
  const [gradeSubmitting, setGradeSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sessionResults, setSessionResults] = useState<
    {
      cardId: string;
      card: StudyCard;
      front: string;
      back: string;
      reading: string;
      rating: number;
      responseTimeMs: number;
    }[]
  >([]);
  const questionStartMsRef = useRef<number>(Date.now());
  const typedAnswerInputRef = useRef<HTMLInputElement>(null);
  const lastAutoSpokenKeyRef = useRef<string>("");
  const cardsRef = useRef<StudyCard[]>(cards);
  cardsRef.current = cards;

  const [practiceSession, setPracticeSession] = useState(0);
  const loadQueue = useCallback(async () => {
    setPracticeSession(v => v + 1);
    setLoading(true);
    setQueueError(null);
    setActionError(null);
    setQueueMeta(null);
    setIndex(0);
    setFlipped(false);
    setSelectedChoice(null);
    setTypedAnswer("");
    setWriteResult(null);
    setGradingSemantic(false);
    setPeekedFurigana(false);
    setSystemJudgment(null);
    setSystemMatchInfo(null);
    setSpokenTranscript(null);
    setSkippedSpeechCardId(null);
    setSessionMissCounts({});
    setRelearnedCardIds(new Set());
    setLastRequeueLag(null);
    setSessionResults([]);
    lastAutoSpokenKeyRef.current = "";
    questionStartMsRef.current = Date.now();
    setCompletedCount(0);
    setUndoStack([]);
    setRedoStack([]);

    try {
      const qs = new URLSearchParams({
        deckId: params.deckId,
        mode,
        aheadDays: String(aheadDays),
        limit: mode === "fsrs" ? "all" : String(mode === "weak" ? weakLimit : 100),
        ...(deckIdsParam ? { deckIds: deckIdsParam } : {}),
        ...(cardIdsParam ? { cardIds: cardIdsParam } : {}),
      });
      const res = await fetch(`/api/study/queue?${qs.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setQueueError(data.error || "Gagal memuat antrean belajar.");
        setDeckInfo(null);
        setQueueMeta(null);
        setCards([]);
        return;
      }
      const loaded: StudyCard[] = data.cards ?? [];
      setDeckInfo(data.deckInfo ?? null);
      setQueueMeta(data.queueMeta ?? null);
      setDistractorPool({
        meanings: Array.isArray(data.distractorPool?.meanings)
          ? data.distractorPool.meanings
          : [],
        fronts: Array.isArray(data.distractorPool?.fronts)
          ? data.distractorPool.fronts
          : [],
        setsuzoku: Array.isArray(data.distractorPool?.setsuzoku)
          ? data.distractorPool.setsuzoku
          : [],
      });
      setCards(mode === "free" ? shuffleArray(loaded) : loaded);
    } catch {
      setQueueError("Gagal terhubung ke server saat memuat antrean belajar.");
      setQueueMeta(null);
      setCards([]);
    } finally {
      setLoading(false);
    }
  }, [params.deckId, deckIdsParam, cardIdsParam, mode, aheadDays, weakLimit]);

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
      const rawDefs = parseFieldDefsJson(card.note.noteType.fieldsJson);
      let defs = mergeNoteFieldDefs(rawDefs, fields);
      const template = parseDeckCardTemplate(
        card.deck.cardTemplateJson ?? deckInfo?.cardTemplateJson
      );
      defs = resolveNoteConfig(card.note.noteType, fields, template, parseNoteConfig(card.note.cardConfigJson)).fields;
      const roles = resolveStudyFieldRoles(card.note.noteType, fields, template, parseNoteConfig(card.note.cardConfigJson));
      const { frontDefs, backDefs } = resolveCardFieldGroups(
        defs,
        fields,
        roles.frontField,
        roles.meaningField,
        template.fieldLayout, undefined, { type: card.note.noteType, template, note: parseNoteConfig(card.note.cardConfigJson) }
      );
      const rawFront = fields[roles.frontField] ?? "";
      const rawBack = fields[roles.meaningField] ?? "";
      const readingVal = roles.readingField
        ? (fields[roles.readingField] ?? "")
        : "";
      const setsuzokuVal = roles.setsuzokuField
        ? (fields[roles.setsuzokuField] ?? "")
        : "";
      const contextVal = roles.contextField
        ? (fields[roles.contextField] ?? "")
        : "";
      const isReverse = (card.direction === "reverse") !== swapFrontBack;
      return {
        fields,
        defs,
        roles,
        readingVal,
        setsuzokuVal,
        contextVal,
        isReverse,
        frontDefs: isReverse ? backDefs : frontDefs,
        backDefs: isReverse ? frontDefs : backDefs,
        front: isReverse ? rawBack : rawFront,
        back: isReverse ? rawFront : rawBack,
      };
    },
    [deckInfo?.cardTemplateJson, swapFrontBack]
  );

  const selectedChallengeDetail = useMemo(() => {
    if (!currentCard || cardStyle !== "system") return null;
    const { fields, front, roles, isReverse } = getFrontBack(currentCard);
    const skillStats = parseCardSkillStats(currentCard.skillStatsJson, {
      masteryStage: currentCard.masteryStage,
      masteryScore: currentCard.masteryScore,
      readingHits: currentCard.readingHits,
      recallHits: currentCard.recallHits,
    });
    const allowSpeechForCard =
      speechEnabled && skippedSpeechCardId !== currentCard.id;
    return selectNextChallengeDetailed(
      currentCard.masteryStage ?? 0,
      currentCard.note.noteType.kind,
      fields,
      front,
      roles,
      {
        enableSpeech: allowSpeechForCard,
        reps: currentCard.reps,
        reverse: isReverse,
        skillStats,
      }
    );
  }, [cardStyle, currentCard, getFrontBack, skippedSpeechCardId, speechEnabled]);
  const selectedChallenge = selectedChallengeDetail?.challenge ?? null;

  const quizOptions = useMemo(() => {
    const challenge =
      mode === "weak" && currentCard?.queueChallengeType
        ? currentCard.queueChallengeType
        : selectedChallenge;
    const isQuiz =
      cardStyle === "quiz" ||
      (cardStyle === "system" &&
        (challenge === "quiz_meaning" ||
          challenge === "quiz_setsuzoku"));
    if (!currentCard || !isQuiz) return [];

    if (cardStyle === "system" && challenge === "quiz_setsuzoku") {
      const target = getFrontBack(currentCard).setsuzokuVal;
      if (!target.trim()) return [];
      const others = [
        ...cardsRef.current.filter((c) => c.id !== currentCard.id).map((c) => getFrontBack(c).setsuzokuVal),
        ...distractorPool.setsuzoku,
      ].filter((s) => s && s !== target);
      const uniqueOthers = Array.from(new Set(others));
      const distractors = shuffleArray(uniqueOthers).slice(0, 3);
      return shuffleArray([target, ...distractors]);
    }

    const { back } = getFrontBack(currentCard);
    if (!back.trim()) return [];
    const others = [
      ...cardsRef.current.filter((c) => c.id !== currentCard.id).map((c) => getFrontBack(c).back),
      ...distractorPool.meanings,
    ].filter((b) => b && b !== back);

    const uniqueOthers = Array.from(new Set(others));
    const distractors = shuffleArray(uniqueOthers).slice(0, 3);
    return shuffleArray([back, ...distractors]);
  }, [cardStyle, currentCard, distractorPool, getFrontBack, mode, selectedChallenge]);

  const activeChallenge: ChallengeType | null =
    mode === "weak" && currentCard?.queueChallengeType
      ? currentCard.queueChallengeType
      : cardStyle === "system" && selectedChallenge
      ? resolveChallengeForChoiceCount(
          selectedChallenge,
          quizOptions.length,
          Boolean(currentCard && getFrontBack(currentCard).isReverse)
        )
      : selectedChallenge;

  useEffect(() => {
    if (
      (cardStyle === "write" ||
        (cardStyle === "system" &&
          (activeChallenge === "type_reading" ||
            activeChallenge === "cloze_context" ||
            activeChallenge === "produce_japanese" ||
            activeChallenge === "type_meaning"))) &&
      !writeResult &&
      !systemJudgment &&
      !systemSubmitting &&
      !gradingSemantic
    ) {
      typedAnswerInputRef.current?.focus();
    }
  }, [activeChallenge, cardStyle, gradingSemantic, index, systemJudgment, systemSubmitting, writeResult]);

  useEffect(() => {
    if (cardStyle === "system" || cardStyle === "write") {
      fetch("/api/study/grade-meaning?warmup=1").catch(() => {});
    }
  }, [cardStyle]);

  const challengeReason =
    mode === "weak" && currentCard?.selectionReason
      ? currentCard.selectionReason
      :
    selectedChallengeDetail && activeChallenge !== selectedChallengeDetail.challenge
      ? "Pilihan terbatas; lanjutkan dengan recall aktif"
      : selectedChallengeDetail?.reason;

  const clozePrompt = useMemo(() => {
    if (!currentCard || cardStyle !== "system" || activeChallenge !== "cloze_context") {
      return null;
    }
    const { fields, front, back, roles, isReverse } = getFrontBack(currentCard);
    return buildClozePrompt(fields, isReverse ? back : front, roles);
  }, [activeChallenge, cardStyle, currentCard, getFrontBack]);

  const submitGrade = useCallback(
    async (rating: number) => {
      if (!currentCard || historyBusy || gradeSubmitting) return;

      const shouldApplyFsrs =
        mode === "fsrs" ||
        (mode === "extra_ahead" && applyFsrsInAhead) ||
        (mode === "free" && applyFsrsInFree);

      const logMode =
        mode === "free"
          ? `free_${cardStyle}`
          : mode === "extra_ahead"
            ? "extra_ahead"
            : mode === "weak"
              ? "weak"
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
        masteryScore: currentCard.masteryScore ?? 0,
        masteryStage: currentCard.masteryStage ?? 0,
        readingHits: currentCard.readingHits ?? 0,
        recallHits: currentCard.recallHits ?? 0,
        avgResponseMs: currentCard.avgResponseMs ?? 0,
        skillStatsJson: currentCard.skillStatsJson ?? null,
      };
      const objectiveTelemetry =
        cardStyle === "quiz" && selectedChoice !== null
          ? {
              accuracyScore: selectedChoice === getFrontBack(currentCard).back ? 1 : 0,
              responseTimeMs: Math.max(100, Date.now() - questionStartMsRef.current),
              peekedFurigana: false,
              sprintMode: false,
              challengeType: "quiz_meaning" as ChallengeType,
            }
          : cardStyle === "write" && writeResult
            ? {
                accuracyScore: writeResult.score,
                responseTimeMs: Math.max(100, Date.now() - questionStartMsRef.current),
                peekedFurigana: false,
                sprintMode: false,
                challengeType: "type_meaning" as ChallengeType,
              }
            : null;

      setGradeSubmitting(true);
      setActionError(null);
      try {
        const res = await fetch("/api/study/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cardId: currentCard.id,
            rating,
            mode: logMode,
            applyFsrs: shouldApplyFsrs,
            ...(objectiveTelemetry
              ? { systemJudged: true, preserveRating: true, systemTelemetry: objectiveTelemetry }
              : {}),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setActionError(
            data.error || "Gagal menyimpan hasil review. Silakan coba lagi."
          );
          return;
        }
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
            ...(objectiveTelemetry
              ? { objectiveTelemetry }
              : {}),
            beforeSnapshot,
          },
        ]);
        const snap = getFrontBack(currentCard);
        const responseTimeMs = Math.max(
          100,
          Date.now() - questionStartMsRef.current
        );
        setSessionResults((prev) => [
          ...prev,
          {
            cardId: currentCard.id,
            card: currentCard,
            front: snap.front,
            back: snap.back,
            reading: snap.readingVal,
            rating,
            responseTimeMs,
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
      } catch {
        setActionError(
          "Gagal terhubung ke server saat menyimpan hasil review."
        );
      } finally {
        setGradeSubmitting(false);
      }
    },
    [
      applyFsrsInFree,
      applyFsrsInAhead,
      cardStyle,
      currentCard,
      getFrontBack,
      gradeSubmitting,
      historyBusy,
      index,
      mode,
      selectedChoice,
      writeResult,
    ]
  );

  const submitSystemAttempt = useCallback(
    async (
      accuracyScore: number,
      challengeType: ChallengeType,
      responseTimeMsOverride?: number
    ) => {
      if (!currentCard || systemSubmitting || systemJudgment) return;
      setSystemSubmitting(true);
      setActionError(null);
      const responseTimeMs =
        responseTimeMsOverride ??
        Math.max(100, Date.now() - questionStartMsRef.current);
      const isSessionRetry = Boolean(currentCard.sessionRetryNum);
      const shouldApplyFsrs =
        !isSessionRetry &&
        (mode === "fsrs" ||
          (mode === "extra_ahead" && applyFsrsInAhead) ||
          (mode === "free" && applyFsrsInFree));
      const logMode =
        mode === "free"
          ? `free_system_${challengeType}`
          : mode === "extra_ahead"
            ? `extra_system_${challengeType}`
            : mode === "weak"
              ? `weak_system_${challengeType}`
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
        skillStatsJson: currentCard.skillStatsJson ?? null,
      };

      try {
        const res = await fetch("/api/study/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cardId: currentCard.id,
            mode: logMode,
            applyFsrs: shouldApplyFsrs,
            isSessionRetry,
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
          const judgment = data.judgment as SystemJudgmentResult;
          setSystemJudgment(judgment);

          let requeued = false;
          let requeuedAtIndex: number | undefined;
          let requeuedCard: StudyCard | undefined;

          if (judgment.shouldRequeue) {
            const nextMissCount = (sessionMissCounts[currentCard.id] ?? 0) + 1;
            const lag = nextMissCount === 1 ? 3 : 5;
            const insertIdx = Math.min(index + 1 + lag, cards.length);
            requeued = true;
            requeuedAtIndex = insertIdx;
            requeuedCard = {
              ...currentCard,
              masteryStage: judgment.nextStage,
              masteryScore: judgment.nextScore,
              sessionRetryNum: nextMissCount,
            };
            const cardToInsert = requeuedCard;
            setSessionMissCounts((prev) => ({
              ...prev,
              [currentCard.id]: nextMissCount,
            }));
            setCards((prev) => {
              const copy = [...prev];
              const safeIdx = Math.min(insertIdx, copy.length);
              copy.splice(safeIdx, 0, cardToInsert);
              return copy;
            });
            setLastRequeueLag(Math.max(1, insertIdx - index));
          } else {
            setLastRequeueLag(null);
            if (isSessionRetry && judgment.rating >= 3) {
              setRelearnedCardIds((prev) => {
                const next = new Set(prev);
                next.add(currentCard.id);
                return next;
              });
            }
          }

          setUndoStack((prev) => [
            ...prev,
            {
              cardId: currentCard.id,
              cardIndex: index,
              rating: judgment.rating,
              logMode,
              applyFsrs: shouldApplyFsrs,
              logId: data.log?.id ?? "",
              requeued,
              requeuedAtIndex,
              requeuedCard,
              systemJudged: true,
              isSessionRetry,
              systemTelemetry: {
                accuracyScore,
                responseTimeMs,
                peekedFurigana,
                sprintMode,
                challengeType,
              },
              beforeSnapshot,
            },
          ]);
          const snap = getFrontBack(currentCard);
          setSessionResults((prev) => [
            ...prev,
            {
              cardId: currentCard.id,
              card: currentCard,
              front: snap.front,
              back: snap.back,
              reading: snap.readingVal,
              rating: judgment.rating,
              responseTimeMs,
            },
          ]);
          setRedoStack([]);
        } else {
          setSelectedChoice(null);
          setActionError(
            data?.error || "Gagal menyimpan penilaian sistem. Silakan coba lagi."
          );
        }
      } catch {
        setSelectedChoice(null);
        setActionError("Gagal terhubung ke server saat menilai jawaban.");
      } finally {
        setSystemSubmitting(false);
      }
    },
    [
      applyFsrsInFree,
      applyFsrsInAhead,
      cards.length,
      currentCard,
      getFrontBack,
      index,
      mode,
      peekedFurigana,
      sessionMissCounts,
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
    setGradingSemantic(false);
    setPeekedFurigana(false);
    setSystemJudgment(null);
    setSystemMatchInfo(null);
    setSpokenTranscript(null);
    setSkippedSpeechCardId(null);
    setLastRequeueLag(null);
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
          if (entry.requeuedAtIndex !== undefined) {
            const removeIdx = entry.requeuedAtIndex;
            setCards((prev) => prev.filter((_, idx) => idx !== removeIdx));
          } else {
            setCards((prev) => prev.slice(0, -1));
          }
        }
        setUndoStack((prev) => prev.slice(0, -1));
        setSessionResults((prev) => prev.slice(0, -1));
        setRedoStack((prev) => [...prev, entry]);
        setIndex(entry.cardIndex);
        setCompletedCount((c) => Math.max(0, c - 1));
        setFlipped(cardStyle === "flip");
        setCardSeconds(0);
        setSelectedChoice(null);
        setTypedAnswer("");
        setWriteResult(null);
        setPeekedFurigana(false);
        setSystemJudgment(null);
        setLastRequeueLag(null);
      }
    } finally {
      setHistoryBusy(false);
    }
  }, [cardStyle, historyBusy, undoStack]);

  // Auto-play Japanese TTS when card answer is revealed
  useEffect(() => {
    if (!autoPlayTts || !currentCard || editing) return;
    const isRevealed =
      (cardStyle === "flip" && flipped) ||
      (cardStyle === "quiz" && selectedChoice !== null) ||
      (cardStyle === "write" && writeResult !== null) ||
      (cardStyle === "system" && systemJudgment !== null);
    if (!isRevealed) return;

    const key = `${currentCard.id}:${index}:${cardStyle}`;
    if (lastAutoSpokenKeyRef.current === key) return;
    lastAutoSpokenKeyRef.current = key;

    const { front, back } = getFrontBack(currentCard);
    const isReverse = (currentCard.direction === "reverse") !== swapFrontBack;
    const jpText = isReverse ? back : front;
    if (jpText.trim()) {
      speak(jpText, "Kotoba");
    }
  }, [
    autoPlayTts,
    cardStyle,
    currentCard,
    editing,
    flipped,
    getFrontBack,
    index,
    selectedChoice,
    speak,
    swapFrontBack,
    systemJudgment,
    writeResult,
  ]);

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
          ...(entry.systemJudged ? {} : { rating: entry.rating }),
          mode: entry.logMode,
          applyFsrs: entry.applyFsrs,
          isSessionRetry: entry.isSessionRetry ?? false,
          ...(entry.systemJudged
            ? { systemJudged: true, systemTelemetry: entry.systemTelemetry }
            : entry.objectiveTelemetry
              ? {
                  systemJudged: true,
                  preserveRating: true,
                  systemTelemetry: entry.objectiveTelemetry,
                }
              : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      const newLogId = data?.log?.id ?? "";
      if (res.ok) {
        if (entry.requeued) {
          if (entry.requeuedAtIndex !== undefined && entry.requeuedCard) {
            const insertAt = entry.requeuedAtIndex;
            const cardToInsert = entry.requeuedCard;
            setCards((prev) => {
              const copy = [...prev];
              copy.splice(Math.min(insertAt, copy.length), 0, cardToInsert);
              return copy;
            });
          } else {
            const targetCard = cards[entry.cardIndex];
            if (targetCard) setCards((prev) => [...prev, targetCard]);
          }
        }
        setRedoStack((prev) => prev.slice(0, -1));
        setUndoStack((prev) => [...prev, { ...entry, logId: newLogId }]);
        setIndex(entry.cardIndex + 1);
        setCompletedCount((c) => c + 1);
        setFlipped(false);
        setCardSeconds(0);
        setSelectedChoice(null);
        setWriteResult(null);
        setSystemJudgment(null);
        setLastRequeueLag(null);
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
      const target = e.target;
      if (
        (target instanceof HTMLInputElement &&
          !target.disabled &&
          !["checkbox", "radio", "button", "submit", "reset"].includes(
            target.type
          )) ||
        (target instanceof HTMLTextAreaElement && !target.disabled) ||
        (target instanceof HTMLElement && target.isContentEditable)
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
        if (
          isSystemQuiz &&
          selectedChoice === null &&
          !systemSubmitting &&
          activeChallenge
        ) {
          const idx = resolveChoiceIndex(e);
          if (idx !== -1 && quizOptions[idx] !== undefined) {
            e.preventDefault();
            const chosen = quizOptions[idx];
            setSelectedChoice(chosen);
            const expected =
              activeChallenge === "quiz_setsuzoku"
                ? getFrontBack(currentCard).setsuzokuVal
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
    systemSubmitting,
    writeResult,
  ]);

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
            <div className="flex items-center gap-2">
              <h1 className="text-sm sm:text-base font-bold tracking-tight truncate">
                {deckInfo?.parentName && (
                  <span className="text-stone-400 dark:text-stone-500 font-medium">
                    {deckInfo.parentName} /{" "}
                  </span>
                )}
                {deckInfo?.name ?? "Memuat..."}
              </h1>
              {cardIdsParam && (
                <span className="px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 text-[10px] font-semibold text-rose-700 dark:text-rose-300 shrink-0">
                  Fokus Kartu Sulit
                </span>
              )}
            </div>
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
              aria-label={`Baru ${deckInfo.newCount}, belajar ${deckInfo.learningCount}, review ${deckInfo.reviewDueCount}`}
            >
              <span className="text-sky-600 dark:text-sky-400">
                {deckInfo.newCount} baru
              </span>
              <span className="text-rose-600 dark:text-rose-400">
                {deckInfo.learningCount} belajar
              </span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {deckInfo.reviewDueCount} review
              </span>
            </div>
            <span className="text-stone-500 dark:text-stone-400 tabular-nums">
              {deckInfo.totalCards} kartu
            </span>
          </div>
        )}
      </div>

      {/* Compact queue and answer format selectors */}
      <div className="grid gap-2 lg:grid-cols-[25rem_minmax(0,1fr)] lg:items-end">
        <div className="grid w-full grid-cols-2 gap-2 lg:w-[25rem] lg:shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="relative flex items-center justify-between gap-1">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
                <ListOrdered aria-hidden="true" className="h-3.5 w-3.5 text-[var(--accent)]" />
                Antrean
              </span>
              <button
                type="button"
                aria-label="Bantuan antrean"
                aria-expanded={activeHelp === "queue"}
                aria-controls="study-queue-help"
                title="Bantuan antrean"
                onClick={() => setActiveHelp((current) => current === "queue" ? null : "queue")}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:bg-stone-800 dark:hover:text-stone-200"
              >
                <HelpCircle aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
              {activeHelp === "queue" && (
                <div className="absolute left-0 top-full z-40 mt-1 w-full max-w-[calc(100vw-2rem)] rounded-lg border border-stone-200 bg-white p-2 shadow-lg dark:border-stone-700 dark:bg-stone-900">
                  <p id="study-queue-help" className="text-[11px] leading-relaxed text-stone-600 dark:text-stone-300">
                    {queueHelpText}
                  </p>
                </div>
              )}
            </div>
            <ModernSelect
              ariaLabel="Antrean"
              compact
              hideEmptyOption
              value={mode}
              onChange={(value) => {
                const nextMode = value as StudyMode;
                setMode(nextMode);
                setActiveHelp(null);
                if (nextMode === "weak") setCardStyle("system");
              }}
              options={[
                { value: "fsrs", label: "FSRS", icon: <RotateCcw aria-hidden="true" className="h-3.5 w-3.5 text-indigo-500" /> },
                { value: "extra_ahead", label: "Latihan lebih awal", icon: <Rocket aria-hidden="true" className="h-3.5 w-3.5 text-amber-500" /> },
                { value: "free", label: "Latihan bebas", icon: <Shuffle aria-hidden="true" className="h-3.5 w-3.5 text-teal-500" /> },
                { value: "weak", label: "Kemampuan lemah", icon: <Brain aria-hidden="true" className="h-3.5 w-3.5 text-rose-500" /> },
              ]}
            />
          </div>

          <div className="min-w-0 space-y-1">
            <div className="relative flex items-center justify-between gap-1">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-stone-500 dark:text-stone-400">
                <PanelsTopLeft aria-hidden="true" className="h-3.5 w-3.5 text-[var(--accent)]" />
                Format
              </span>
              <button
                type="button"
                aria-label="Bantuan format"
                aria-expanded={activeHelp === "format"}
                aria-controls="study-format-help"
                title="Bantuan format"
                onClick={() => setActiveHelp((current) => current === "format" ? null : "format")}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:bg-stone-800 dark:hover:text-stone-200"
              >
                <HelpCircle aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
              {activeHelp === "format" && (
                <div className="absolute left-0 top-full z-40 mt-1 w-full max-w-[calc(100vw-2rem)] rounded-lg border border-stone-200 bg-white p-2 shadow-lg dark:border-stone-700 dark:bg-stone-900">
                  <p id="study-format-help" className="text-[11px] leading-relaxed text-stone-600 dark:text-stone-300">
                    {formatHelpText}
                  </p>
                </div>
              )}
            </div>
            {mode === "weak" ? (
              <div
                className="flex h-[34px] items-center gap-2 rounded-xl border border-stone-200 bg-stone-100 px-3 text-xs font-semibold text-stone-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-300"
                aria-label="Smart Review digunakan untuk antrean kemampuan lemah"
              >
                <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                Smart Review
              </div>
            ) : (
              <ModernSelect
                ariaLabel="Format"
                compact
                hideEmptyOption
                value={cardStyle}
                onChange={(value) => {
                  setCardStyle(value as CardStyle);
                  setActiveHelp(null);
                  setFlipped(false);
                  setSelectedChoice(null);
                  setWriteResult(null);
                  setPeekedFurigana(false);
                  setSystemJudgment(null);
                  questionStartMsRef.current = Date.now();
                }}
                options={[
                  { value: "system", label: "Smart Review", icon: <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-indigo-500" /> },
                  { value: "flip", label: "Flashcard", icon: <Layers aria-hidden="true" className="h-3.5 w-3.5 text-sky-500" /> },
                  { value: "quiz", label: "Pilihan Ganda", icon: <HelpCircle aria-hidden="true" className="h-3.5 w-3.5 text-amber-500" /> },
                  { value: "write", label: "Ketik", icon: <Keyboard aria-hidden="true" className="h-3.5 w-3.5 text-teal-500" /> },
                ]}
              />
            )}
          </div>
        </div>

        {/* Right: Stopwatch + Tools (left) & Bicara + Sprint (far right) */}
        <div className="grid min-h-[60px] min-w-0 grid-rows-[28px_28px] content-end justify-items-end gap-1">
          {cardStyle === "system" && (
            <div className="relative row-start-1 flex items-center justify-end gap-1">
              {mode === "free" && (
                <>
                  <button
                    type="button"
                    aria-label="Pengaturan latihan bebas"
                    aria-expanded={showFreeSettings}
                    title="Pengaturan latihan bebas"
                    onClick={() => setShowFreeSettings((value) => !value)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-stone-200 text-stone-500 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-400 dark:hover:bg-stone-800"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                  </button>
                  {showFreeSettings && (
                    <div className="absolute right-0 top-full z-40 mt-2 min-w-52 rounded-xl border border-stone-200 bg-white p-3 shadow-lg dark:border-stone-700 dark:bg-stone-900">
                      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700 dark:text-stone-200">
                        <input
                          type="checkbox"
                          checked={applyFsrsInFree}
                          onChange={(event) => setApplyFsrsInFree(event.target.checked)}
                          className="rounded text-teal-600 focus:ring-teal-500"
                        />
                        Update jadwal FSRS
                      </label>
                    </div>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={toggleSpeechEnabled}
                title={
                  speechEnabled
                    ? "Mode Bicara (STT) aktif — klik untuk mematikan"
                    : "Aktifkan tantangan berbicara"
                }
                aria-label="Toggle tantangan berbicara"
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                  speechEnabled
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-stone-200 text-stone-500 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-400 dark:hover:bg-stone-800"
                }`}
              >
                <Mic className="w-3 h-3" />
                <span className="hidden sm:inline">Bicara</span>
              </button>
              <button
                type="button"
                onClick={() => setSprintMode((v) => !v)}
                title="Sprint Mode: jawaban >10 detik dinilai Hard"
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                  sprintMode
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-stone-200 text-stone-500 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-400 dark:hover:bg-stone-800"
                }`}
              >
                <Timer className="w-3 h-3" />
                <span className="hidden sm:inline">Sprint</span>
              </button>
            </div>
          )}
          <div className="row-start-2 flex flex-wrap items-center justify-end gap-1">
            <div
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-stone-100 px-2 text-[11px] font-mono tabular-nums text-stone-700 dark:bg-stone-800/80 dark:text-stone-300"
              title="Waktu kartu saat ini / Total waktu sesi"
            >
              <Clock className="w-3 h-3 text-[var(--accent)]" />
              <span>{formatTimer(cardSeconds)}</span>
              <span className="hidden text-stone-400 sm:inline">/</span>
              <span className="hidden text-stone-500 dark:text-stone-400 sm:inline">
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
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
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
            onClick={toggleAutoPlayTts}
            className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-colors ${
              autoPlayTts
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800 text-stone-500 dark:text-stone-400"
            }`}
            title={
              autoPlayTts
                ? "Auto-Audio saat jawaban terbuka: AKTIF"
                : "Auto-Audio saat jawaban terbuka: NONAKTIF"
            }
            aria-label="Toggle Auto-Audio"
          >
            {autoPlayTts ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
          </button>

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
      </div>

      {mode === "weak" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/25 border border-rose-200/80 dark:border-rose-900/60 px-3.5 py-2 text-xs">
          <div>
            <div className="font-semibold text-rose-900 dark:text-rose-200">Latih kemampuan lemah</div>
            <p className="mt-0.5 text-rose-800/80 dark:text-rose-300/80">Memilih kartu dari seluruh deck dan mencatat progres skill tanpa mengubah jadwal FSRS.</p>
          </div>
          <ModernSelect
            hideEmptyOption
            value={String(weakLimit)}
            onChange={(val) => setWeakLimit(Number(val))}
            options={[
              { value: "5", label: "5 kartu" },
              { value: "10", label: "10 kartu" },
              { value: "20", label: "20 kartu" },
            ]}
          />
        </div>
      )}

      {/* Extra-ahead queue and explicit schedule choice */}
      {mode === "extra_ahead" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 px-3.5 py-2 text-xs">
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={applyFsrsInAhead}
              onChange={(e) => setApplyFsrsInAhead(e.target.checked)}
              className="mt-0.5 rounded text-amber-600 focus:ring-amber-500"
            />
            <span>
              <span className="block font-semibold text-amber-950 dark:text-amber-100">Perbarui jadwal FSRS</span>
              <span className="block text-amber-900/80 dark:text-amber-200/80">Nonaktif secara default; jika dimatikan, tanggal review tetap.</span>
            </span>
          </label>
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
        </div>
        <div className="h-2 w-full rounded-full bg-stone-200/80 dark:bg-stone-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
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

      {/* Action Error Banner */}
      {actionError && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Tutup pesan error"
            className="shrink-0 p-1 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Study Card */}
      {loading ? (
        <div className="h-72 rounded-2xl bg-stone-200/60 dark:bg-stone-800/50 animate-pulse" />
      ) : queueError ? (
        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-rose-200 dark:border-rose-900/70 p-8 text-center space-y-4 shadow-xs">
          <div className="text-base font-bold text-rose-700 dark:text-rose-300">
            Gagal Memuat Sesi Belajar
          </div>
          <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-300">
            {queueError}
          </p>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={loadQueue}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Coba Lagi
            </button>
          </div>
        </div>
      ) : !currentCard ? (
        (() => {
          const totalAnswered = sessionResults.length;
          const againCnt = sessionResults.filter((r) => r.rating === 1).length;
          const hardCnt = sessionResults.filter((r) => r.rating === 2).length;
          const goodCnt = sessionResults.filter((r) => r.rating === 3).length;
          const easyCnt = sessionResults.filter((r) => r.rating === 4).length;
          const accuracyPct =
            totalAnswered > 0
              ? Math.round(((goodCnt + easyCnt) / totalAnswered) * 100)
              : 0;
          const missedMap = new Map<
            string,
            {
              cardId: string;
              front: string;
              back: string;
              reading: string;
              rating: number;
              missCount: number;
            }
          >();
          for (const r of sessionResults) {
            if (r.rating <= 2) {
              const prev = missedMap.get(r.cardId);
              if (prev) {
                prev.missCount++;
                if (r.rating < prev.rating) prev.rating = r.rating;
              } else {
                missedMap.set(r.cardId, {
                  cardId: r.cardId,
                  front: r.front,
                  back: r.back,
                  reading: r.reading,
                  rating: r.rating,
                  missCount: 1,
                });
              }
            }
          }
          const missedList = Array.from(missedMap.values());
          const reviewLogHref =
            params.deckId === "all"
              ? "/reviews/today"
              : `/reviews/today?deckId=${params.deckId}`;

          return (
            <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-6 sm:p-8 space-y-6 shadow-xs">
              <div className="text-center space-y-2">
                <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-500" />
                <h2 className="text-lg font-bold">
                  {mode === "fsrs" && queueMeta?.dailyLimitReached
                    ? "Batas Review Harian Tercapai"
                    : mode === "fsrs" && queueMeta?.hasMoreDueInDeck
                      ? "Batch Sesi Selesai!"
                      : "Sesi Selesai!"}
                </h2>
                <p className="text-sm text-stone-500 dark:text-stone-400">
                  {mode === "fsrs" && queueMeta?.dailyLimitReached
                    ? `Anda sudah menyelesaikan batas harian ${queueMeta.effectiveDailyReviewLimit} kartu hari ini. Masih ada ${queueMeta.totalEligibleDueNow} kartu jatuh tempo untuk besok atau bisa dilanjut lewat Extra Review.`
                    : mode === "fsrs" && queueMeta?.hasMoreDueInDeck
                      ? `Batch ini selesai, dan masih ada kartu jatuh tempo yang siap direview hari ini.`
                      : mode === "fsrs"
                        ? "Semua kartu yang jatuh tempo sudah direview. Mau tambah porsi review?"
                        : "Semua kartu dalam sesi ini telah dipelajari."}
                </p>
                {relearnedCardIds.size > 0 && (
                  <div className="pt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <Sparkles className="w-3.5 h-3.5" />
                    Dikuasai ulang (Successive Relearning): {relearnedCardIds.size} kartu
                  </div>
                )}
              </div>

              {/* Session Statistics Strip */}
              {totalAnswered > 0 && (
                <div className="rounded-2xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/80 dark:border-stone-800 p-4 space-y-3">
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div>
                      <div className="text-[11px] text-stone-500 dark:text-stone-400">
                        Akurasi Sesi
                      </div>
                      <div className="text-xl font-bold font-editorial text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {accuracyPct}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-stone-500 dark:text-stone-400">
                        Kartu Selesai
                      </div>
                      <div className="text-xl font-bold font-editorial tabular-nums">
                        {totalAnswered}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-stone-500 dark:text-stone-400">
                        Durasi Sesi
                      </div>
                      <div className="text-xl font-bold font-editorial tabular-nums">
                        {formatTimer(sessionSeconds)}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-medium tabular-nums pt-2.5 border-t border-stone-200/70 dark:border-stone-800">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 text-stone-600 dark:text-stone-300">
                      <RotateCcw className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
                      Again
                      <span className="font-bold text-stone-900 dark:text-stone-100">{againCnt}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 text-stone-600 dark:text-stone-300">
                      <Clock className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                      Hard
                      <span className="font-bold text-stone-900 dark:text-stone-100">{hardCnt}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 text-stone-600 dark:text-stone-300">
                      <Check className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
                      Good
                      <span className="font-bold text-stone-900 dark:text-stone-100">{goodCnt}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 text-stone-600 dark:text-stone-300">
                      <Zap className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
                      Easy
                      <span className="font-bold text-stone-900 dark:text-stone-100">{easyCnt}</span>
                    </span>
                  </div>
                </div>
              )}

              {/* Missed / Hard Card Recommendations */}
              {missedList.length > 0 && (
                <div className="rounded-2xl bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-900/60 p-4 space-y-3 text-left">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-rose-800 dark:text-rose-200">
                        Saran Pengulangan ({missedList.length} kartu perlu diperkuat)
                      </h3>
                      <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80">
                        Kartu di bawah ini mendapat rating Again atau Hard pada sesi ini.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const ids = missedList.map((m) => m.cardId).join(",");
                        router.push(
                          `/study/${params.deckId}?mode=free&cardIds=${encodeURIComponent(ids)}`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 dark:bg-rose-500 dark:hover:bg-rose-600 text-white text-xs font-semibold transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Ulangi Kartu Sulit Ini ({missedList.length})
                    </button>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2">
                    {missedList.slice(0, 8).map((item) => (
                      <div
                        key={item.cardId}
                        className="rounded-xl bg-white dark:bg-[#18181B] border border-rose-200/70 dark:border-rose-900/50 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-stone-900 dark:text-stone-100 truncate">
                            <FuriganaText text={item.front} mode="hover" />
                          </div>
                          <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                            {item.reading ? `${item.reading} • ` : ""}
                            {item.back}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            item.rating === 1
                              ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                              : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                          }`}
                        >
                          {item.rating === 1 ? "Again" : "Hard"}
                          {item.missCount > 1 ? ` ×${item.missCount}` : ""}
                        </span>
                      </div>
                    ))}
                  </div>
                  {missedList.length > 8 && (
                    <div className="text-[11px] text-rose-700 dark:text-rose-300">
                      +{missedList.length - 8} kartu lainnya ikut masuk saat klik Ulangi.
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {mode === "fsrs" && queueMeta?.hasMoreDueInDeck && (
                  <button
                    type="button"
                    onClick={loadQueue}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Sesi Berikutnya
                  </button>
                )}
                {mode === "fsrs" && (
                  <button
                    type="button"
                    onClick={() => setMode("extra_ahead")}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors"
                  >
                    <Zap className="w-4 h-4" />
                    Extra Review
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMode("free")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 dark:hover:bg-teal-500 text-white text-xs font-semibold transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  Latihan Bebas
                </button>
                <Link
                  href={reviewLogHref}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] hover:bg-stone-100 dark:hover:bg-zinc-800 text-stone-700 dark:text-stone-200 text-xs font-semibold transition-colors"
                >
                  <History className="w-4 h-4" />
                  Log Hari Ini
                </Link>
                {params.deckId !== "all" && (
                  <Link
                    href={`/learn/${params.deckId}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] hover:bg-stone-100 dark:hover:bg-zinc-800 text-stone-700 dark:text-stone-200 text-xs font-semibold transition-colors"
                  >
                    <Brain className="w-4 h-4" />
                    Belajar
                  </Link>
                )}
                <button
                  type="button"
                  onClick={loadQueue}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] hover:bg-stone-100 dark:hover:bg-zinc-800 text-stone-700 dark:text-stone-200 text-xs font-semibold transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  Muat Ulang
                </button>
              </div>
            </div>
          );
        })()
      ) : (
        (() => {
          const {
            fields,
            roles,
            readingVal,
            setsuzokuVal,
            contextVal,
            isReverse,
            frontDefs,
            backDefs,
            front,
            back,
          } = getFrontBack(currentCard);
          const contextDefs = backDefs.filter(
            (d) =>
              d.key !== roles.frontField &&
              d.key !== roles.meaningField &&
              d.key !== roles.readingField &&
              d.key !== roles.setsuzokuField &&
              d.key !== "jlptLevel" &&
              d.key !== "partOfSpeech" &&
              fields[d.key]
          );

          // SYSTEM-JUDGED MASTERY MODE (Uji Sistem)
          if (cardStyle === "system" && activeChallenge) {
            const targetJapanese = isReverse ? back : front;
            const meaningCue = isReverse ? front : back;
            const isSystemQuiz =
              activeChallenge === "quiz_meaning" ||
              activeChallenge === "quiz_setsuzoku";
            const expectedQuizAnswer =
              activeChallenge === "quiz_setsuzoku" ? setsuzokuVal : back;

            const challengePrompt =
              activeChallenge === "quiz_meaning"
                ? `Pilih ${isReverse ? "kata Jepang" : "arti"} yang tepat (${quizOptions.length} pilihan)`
                : activeChallenge === "type_reading"
                  ? "Ketik cara baca (hiragana atau romaji)"
                  : activeChallenge === "quiz_setsuzoku"
                    ? `Pilih koneksi tata bahasa (${quizOptions.length} pilihan)`
                    : activeChallenge === "cloze_context"
                      ? "Lengkapi bagian yang kosong"
                      : activeChallenge === "produce_japanese"
                        ? "Tulis kata atau cara baca dalam bahasa Jepang"
                        : activeChallenge === "speak_japanese"
                          ? "Ucapkan dalam bahasa Jepang"
                          : "Ketik artinya";

            const isJapaneseInputChallenge =
              activeChallenge === "type_reading" ||
              activeChallenge === "cloze_context" ||
              activeChallenge === "produce_japanese";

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
                    {sprintMode && (
                      <span className="rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[10px] font-semibold text-[var(--muted)]">
                        Sprint
                      </span>
                    )}
                    {currentCard.sessionRetryNum && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-300 font-semibold tabular-nums">
                        Ulang #{currentCard.sessionRetryNum}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-semibold tabular-nums">
                      Tahap {displayStage}/3
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold tabular-nums">
                      Penguasaan {displayScore}%
                    </span>
                  </div>
                </div>

                {challengeReason && !systemJudgment && (
                  <div className="-mt-2 text-center">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300">
                      <Sparkles className="h-3 w-3" />
                      {challengeReason}
                    </span>
                  </div>
                )}
                {systemJudgment && (
                  <div className="-mt-2 text-center text-xs font-semibold text-[var(--accent)]" aria-live="polite">
                    {SKILL_LABELS[systemJudgment.skillKey]}: {systemJudgment.skillScoreBefore}% → {systemJudgment.skillScoreAfter}%
                  </div>
                )}

                {/* Front Prompt Area */}
                <div className="text-center py-3 space-y-2">
                  {activeChallenge === "cloze_context" && clozePrompt ? (
                    <div className="space-y-2">
                      <div className="text-lg sm:text-xl font-bold leading-relaxed text-stone-900 dark:text-stone-100">
                        {clozePrompt.maskedSentence
                          .split("＿＿＿")
                          .map((part, partIdx, arr) => (
                            <React.Fragment key={partIdx}>
                              <span>{part}</span>
                              {partIdx < arr.length - 1 && (
                                <span className="inline-block mx-1 px-2.5 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 font-mono text-base align-baseline">
                                  {systemJudgment
                                    ? clozePrompt.targetWord
                                    : "＿＿＿"}
                                </span>
                              )}
                            </React.Fragment>
                          ))}
                      </div>
                      <div className="text-xs text-stone-500 dark:text-stone-400">
                        Petunjuk arti:{" "}
                        <span className="font-medium text-stone-700 dark:text-stone-200">
                          <MeaningText
                            text={meaningCue}
                            furiganaMode={
                              systemJudgment
                                ? activeFuriganaMode
                                : activeFuriganaMode === "show"
                                  ? "hover"
                                  : activeFuriganaMode
                            }
                            compact
                          />
                        </span>
                      </div>
                    </div>
                  ) : activeChallenge === "produce_japanese" ? (
                    <div className="space-y-1.5">
                      <div className="text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-100">
                        <MeaningText
                          text={meaningCue}
                          furiganaMode={
                            systemJudgment
                              ? activeFuriganaMode
                              : activeFuriganaMode === "show"
                                ? "hover"
                                : activeFuriganaMode
                          }
                          compact
                        />
                      </div>
                      {systemJudgment && (
                        <div className="text-lg font-bold text-amber-600 dark:text-amber-400">
                          <FuriganaText text={targetJapanese} mode={activeFuriganaMode} />
                        </div>
                      )}
                    </div>
                  ) : (
                    (() => {
                      const frontHasRuby = /\[[^\]]+\]|<ruby>/i.test(front);
                      const canPeekReading =
                        !systemJudgment &&
                        activeChallenge !== "type_reading" &&
                        activeChallenge !== "cloze_context" &&
                        activeChallenge !== "speak_japanese" &&
                        (Boolean(readingVal.trim()) || frontHasRuby);
                      return (
                        <>
                          <div className="text-2xl sm:text-3xl font-bold">
                            <FuriganaText
                              text={front}
                              mode={
                                systemJudgment
                                  ? activeFuriganaMode
                                  : activeChallenge === "type_reading"
                                    ? "hide"
                                    : peekedFurigana
                                      ? "show"
                                      : "hide"
                              }
                            />
                          </div>
                          {canPeekReading && !peekedFurigana && (
                            <div>
                              <button
                                type="button"
                                onClick={() => setPeekedFurigana(true)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Intip Bacaan (maks. Hard)
                              </button>
                            </div>
                          )}
                          {!systemJudgment && peekedFurigana && (
                            <div className="text-[11px] text-amber-600 dark:text-amber-400">
                              Hint bacaan digunakan (nilai maksimal: Hard)
                            </div>
                          )}
                        </>
                      );
                    })()
                  )}
                  {(systemJudgment || peekedFurigana) && readingVal && (
                    <div className="text-sm text-[var(--accent)] font-medium">
                      {readingVal}
                    </div>
                  )}
                </div>

                {/* Challenge Input Area */}
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                    {challengePrompt}
                  </div>

                  {activeChallenge === "speak_japanese" && !systemJudgment ? (
                    <SpeechInputPad
                      disabled={systemSubmitting}
                      onTranscriptSubmit={(spoken) => {
                        const capturedResponseTimeMs = Math.max(
                          100,
                          Date.now() - questionStartMsRef.current
                        );
                        setSpokenTranscript(spoken);
                        setSystemMatchInfo(null);
                        const res = gradeJapaneseSpeech(
                          spoken,
                          targetJapanese,
                          readingVal
                        );
                        submitSystemAttempt(
                          res.score,
                          "speak_japanese",
                          capturedResponseTimeMs
                        );
                      }}
                      onSkipUnavailable={() => {
                        setSkippedSpeechCardId(currentCard.id);
                        setSpokenTranscript(null);
                      }}
                      onDontKnow={() =>
                        submitSystemAttempt(0, "speak_japanese")
                      }
                    />
                  ) : isSystemQuiz ? (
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
                                weight="normal"
                              />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!typedAnswer.trim() || systemJudgment || gradingSemantic || systemSubmitting) return;
                        const capturedResponseTimeMs = Math.max(
                          100,
                          Date.now() - questionStartMsRef.current
                        );
                        if (activeChallenge === "type_reading") {
                          const res = gradeReadingAnswer(
                            typedAnswer,
                            readingVal
                          );
                          setSystemMatchInfo(null);
                          submitSystemAttempt(res.score, "type_reading", capturedResponseTimeMs);
                        } else if (activeChallenge === "cloze_context") {
                          const res = gradeJapaneseProduction(
                            typedAnswer,
                            clozePrompt?.targetWord || targetJapanese,
                            readingVal
                          );
                          setSystemMatchInfo(null);
                          submitSystemAttempt(res.score, "cloze_context", capturedResponseTimeMs);
                        } else if (activeChallenge === "produce_japanese") {
                          const res = gradeJapaneseProduction(
                            typedAnswer,
                            targetJapanese,
                            readingVal
                          );
                          setSystemMatchInfo(null);
                          submitSystemAttempt(res.score, "produce_japanese", capturedResponseTimeMs);
                        } else {
                          setGradingSemantic(true);
                          try {
                            const meaningContext = isReverse
                              ? undefined
                              : buildMeaningGradeContext(fields, contextVal);
                            const res = await gradeMeaningHybrid(
                              typedAnswer,
                              back,
                              meaningContext
                            );
                            setSystemMatchInfo({
                              method: res.matchMethod,
                              source: res.matchedSource,
                              reason: res.reason,
                            });
                            await submitSystemAttempt(
                              res.score,
                              "type_meaning",
                              capturedResponseTimeMs
                            );
                          } finally {
                            setGradingSemantic(false);
                          }
                        }
                      }}
                      className="space-y-2.5"
                    >
                      <input
                        ref={typedAnswerInputRef}
                        type="text"
                        value={typedAnswer}
                        onChange={(e) => setTypedAnswer(e.target.value)}
                        disabled={Boolean(systemJudgment) || systemSubmitting || gradingSemantic}
                        placeholder={
                          activeChallenge === "type_reading"
                            ? "Ketik bacaan hiragana atau romaji (mis. tekisei)..."
                            : activeChallenge === "cloze_context" ||
                                activeChallenge === "produce_japanese"
                              ? "Ketik Kanji, Hiragana, atau Romaji..."
                              : "Ketik arti kata / pola kalimat..."
                        }
                        autoFocus
                        className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:opacity-70"
                      />
                      {isJapaneseInputChallenge &&
                        typedAnswer.trim() &&
                        !systemJudgment && (
                          <div className="text-xs text-stone-500 dark:text-stone-400">
                            Preview Hiragana:{" "}
                            <span className="font-semibold text-indigo-500 dark:text-indigo-400">
                              {toHiragana(typedAnswer)}
                            </span>
                          </div>
                        )}
                      {!systemJudgment && (
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            disabled={!typedAnswer.trim() || systemSubmitting || gradingSemantic}
                            className="flex-1 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold disabled:opacity-40 transition-colors"
                          >
                            {gradingSemantic
                              ? "Memahami makna..."
                              : systemSubmitting
                                ? "Sistem Menilai..."
                                : "Nilai Jawaban"}
                          </button>
                          <button
                            type="button"
                            disabled={systemSubmitting || gradingSemantic}
                            onClick={() =>
                              submitSystemAttempt(0, activeChallenge)
                            }
                            className="px-4 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 hover:text-stone-900 dark:hover:text-stone-100 text-xs font-semibold disabled:opacity-40 transition-colors shrink-0"
                          >
                            Tidak Tahu
                          </button>
                        </div>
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
                      <div className="text-xs opacity-90 flex flex-wrap items-center gap-1.5">
                        <span>{systemJudgment.reason}</span>
                        {spokenTranscript && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-black/10 dark:bg-white/10 text-[10px] font-semibold">
                            Terdengar: &ldquo;{spokenTranscript}&rdquo;
                          </span>
                        )}
                        {systemMatchInfo?.method === "semantic" && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-black/10 dark:bg-white/10 text-[10px] font-semibold">
                            AI Semantik
                          </span>
                        )}
                        {systemMatchInfo?.source &&
                          systemMatchInfo.source !== "meaning" && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-black/10 dark:bg-white/10 text-[10px] font-semibold">
                              {systemMatchInfo.source === "context"
                                ? "Dari Contoh Kalimat"
                                : systemMatchInfo.source === "nuance"
                                  ? "Dari Nuansa"
                                  : "Dari Catatan"}
                            </span>
                          )}
                        {systemMatchInfo?.reason && (
                          <span className="text-[11px] opacity-85">
                            • {systemMatchInfo.reason}
                          </span>
                        )}
                      </div>
                      {systemJudgment.shouldRequeue && lastRequeueLag !== null && (
                        <div className="text-[11px] font-semibold pt-0.5">
                          Micro-spacing aktif: akan diulang otomatis{" "}
                          {lastRequeueLag} kartu ke depan sampai berhasil.
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 p-3.5 space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                        Jawaban Referensi
                      </div>
                      {activeChallenge === "type_reading" && readingVal && (
                        <div className="text-base font-bold text-[var(--accent)]">
                          {readingVal}
                        </div>
                      )}
                      {activeChallenge === "quiz_setsuzoku" && setsuzokuVal && (
                        <div className="text-base font-bold text-rose-600 dark:text-rose-400">
                          {setsuzokuVal}
                        </div>
                      )}
                      {isReverse &&
                        systemJudgment &&
                        activeChallenge !== "produce_japanese" &&
                        activeChallenge !== "speak_japanese" &&
                        activeChallenge !== "cloze_context" && (
                          <div className="text-base font-bold text-stone-900 dark:text-stone-100">
                            <FuriganaText text={targetJapanese} mode={activeFuriganaMode} />
                          </div>
                        )}
                      {(activeChallenge === "produce_japanese" ||
                        activeChallenge === "speak_japanese" ||
                        activeChallenge === "cloze_context") && (
                        <div className="text-base font-bold text-stone-900 dark:text-stone-100">
                          <FuriganaText text={targetJapanese} mode={activeFuriganaMode} />
                        </div>
                      )}
                      <div className={activeChallenge === "type_reading" || activeChallenge === "quiz_setsuzoku" ? "text-xs text-stone-600 dark:text-stone-300" : ""}>
                        <MeaningText
                          text={meaningCue}
                          furiganaMode={activeFuriganaMode}
                          compact
                        />
                      </div>
                      {setsuzokuVal && activeChallenge !== "quiz_setsuzoku" && (
                        <div className="text-xs text-rose-600 dark:text-rose-400 pt-1">
                          <span className="font-semibold">Setsuzoku: </span>
                          {setsuzokuVal}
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
                        className="ml-auto px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors"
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
                  {selectedChoice !== null && readingVal && (
                    <div className="text-sm text-[var(--accent)] font-medium mt-1">
                      {readingVal}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                    Pilih jawaban yang cocok ({quizOptions.length} pilihan · tekan 1–{quizOptions.length})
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
                              weight="normal"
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
                        className="ml-auto px-5 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors"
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
                  {writeResult && readingVal && (
                    <div className="text-sm text-[var(--accent)] font-medium mt-1">
                      {readingVal}
                    </div>
                  )}
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!typedAnswer.trim() || writeResult || gradingSemantic) return;
                    setGradingSemantic(true);
                    try {
                      const meaningContext = isReverse
                        ? undefined
                        : buildMeaningGradeContext(fields, contextVal);
                      const res = await gradeMeaningHybrid(
                        typedAnswer,
                        back,
                        meaningContext
                      );
                      setWriteResult(res);
                    } finally {
                      setGradingSemantic(false);
                    }
                  }}
                  className="space-y-3"
                >
                  <input
                    ref={typedAnswerInputRef}
                    type="text"
                    value={typedAnswer}
                    onChange={(e) => setTypedAnswer(e.target.value)}
                    disabled={Boolean(writeResult) || gradingSemantic}
                    placeholder="Ketik arti atau jawaban..."
                    autoFocus
                    className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:opacity-70"
                  />
                  {!writeResult && (
                    <button
                      type="submit"
                      disabled={!typedAnswer.trim() || gradingSemantic}
                      className="w-full py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold disabled:opacity-40 transition-colors"
                    >
                      {gradingSemantic ? "Memahami makna..." : "Periksa Jawaban"}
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
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                          <span>{verdictTitle}</span>
                          {writeResult.matchMethod === "semantic" && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-black/10 dark:bg-white/10 text-[10px] font-semibold">
                              AI Semantik
                            </span>
                          )}
                          {writeResult.matchedSource &&
                            writeResult.matchedSource !== "meaning" && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-black/10 dark:bg-white/10 text-[10px] font-semibold">
                                {writeResult.matchedSource === "context"
                                  ? "Dari Contoh Kalimat"
                                  : writeResult.matchedSource === "nuance"
                                    ? "Dari Nuansa"
                                    : "Dari Catatan"}
                              </span>
                            )}
                        </div>
                        <div className="text-xs opacity-80 mt-0.5">
                          Kecocokan: {Math.round(writeResult.score * 100)}% •
                          Judgement:{" "}
                          <span className="font-semibold">
                            {writeResult.suggestedLabel}
                          </span>
                          {showInterval && suggestedPreview
                            ? ` (${suggestedPreview.interval})`
                            : ""}
                          {writeResult.reason ? ` • ${writeResult.reason}` : ""}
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
                        className="ml-auto py-2.5 px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs sm:text-sm font-semibold transition-colors"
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
                {[...frontDefs, ...backDefs].some(d => d.key === "partOfSpeech") && fields.partOfSpeech && (
                  <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 font-semibold">
                    {formatPartOfSpeech(fields.partOfSpeech)}
                  </span>
                )}
                {[...frontDefs, ...backDefs].some(d => d.key === "jlptLevel") && fields.jlptLevel && (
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
                      {frontDefs
                        .filter(
                          (d) =>
                            d.key !== (isReverse ? roles.meaningField : roles.frontField) &&
                            d.key !== "partOfSpeech" &&
                            d.key !== "jlptLevel" &&
                            fields[d.key]
                        )
                        .map((d) => (
                          <div
                            key={d.key}
                            className="text-sm sm:text-base text-stone-600 dark:text-stone-300 font-medium"
                          >
                            {d.key === roles.readingField ? (
                              fields[d.key]
                            ) : (
                              <FuriganaText
                                text={fields[d.key]}
                                mode={activeFuriganaMode}
                              />
                            )}
                          </div>
                        ))}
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
                        {backDefs.some(d => d.key === roles.readingField) && readingVal && (
                          <div className="text-base text-[var(--accent)] font-medium">
                            {readingVal}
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

                        {backDefs.some(d => d.key === roles.setsuzokuField) && setsuzokuVal && (
                          <div className="rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/50 px-3.5 py-2 text-xs">
                            <span className="font-semibold text-rose-700 dark:text-rose-300">
                              Koneksi (Setsuzoku):{" "}
                            </span>
                            <span>{setsuzokuVal}</span>
                          </div>
                        )}

                        {contextDefs.map((d) => (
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
                className="px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                {savingEdit ? "Menyimpan..." : "Simpan"}
              </button>
            </div>
          </form>
        </div>
      )}
      {cardStyle === "system" && (mode === "fsrs" || mode === "weak") && (
        <LanguagePractice
          key={practiceSession}
          deckId={params.deckId}
          mode={mode === "weak" ? "weak" : "supplement"}
          deckIds={deckIdsParam}
          cardIds={cardIdsParam}
        />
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
