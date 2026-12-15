"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  HelpCircle,
  Keyboard,
  RotateCcw,
  Sparkles,
  Volume2,
  XCircle,
} from "lucide-react";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { useTts } from "@/components/TtsProvider";
import {
  buildMeaningGradeContext,
  type AnswerGradeResult,
} from "@/lib/answer-grader";
import { gradeMeaningHybrid } from "@/lib/semantic-grade-client";
import {
  formatPartOfSpeech,
  parseFieldDefsJson,
  parseFieldsJson,
} from "@/lib/types";

export interface LearnStudyCard {
  id: string;
  direction: string;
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
  deck: { id: string; name: string };
}

interface GuidedLearnSessionProps {
  cards: LearnStudyCard[];
  onCardGraduated: (cardId: string) => void;
  onSwitchMode: (mode: "fsrs" | "free") => void;
  onReload: () => void;
}

const LEARN_BATCH_SIZE = 5;

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function GuidedLearnSession({
  cards,
  onCardGraduated,
  onSwitchMode,
  onReload,
}: GuidedLearnSessionProps) {
  const { toggleSpeak, isSpeakingText } = useTts();

  const [roundStartIdx, setRoundStartIdx] = useState(0);
  const [phase, setPhase] = useState<"introduce" | "quiz">("introduce");
  const [introIdx, setIntroIdx] = useState(0);
  const [quizQueue, setQuizQueue] = useState<LearnStudyCard[]>([]);
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizStyle, setQuizStyle] = useState<"choice" | "type">("choice");
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [typedAnswer, setTypedAnswer] = useState("");
  const [writeResult, setWriteResult] = useState<AnswerGradeResult | null>(null);
  const [gradingTyped, setGradingTyped] = useState(false);
  const [quizAnsweredCorrect, setQuizAnsweredCorrect] = useState<boolean | null>(
    null
  );
  const [submitting, setSubmitting] = useState(false);
  const [graduatedCount, setGraduatedCount] = useState(0);
  const [sessionDone, setSessionDone] = useState(false);

  // Reset when cards prop changes (e.g. reload)
  useEffect(() => {
    setRoundStartIdx(0);
    setPhase("introduce");
    setIntroIdx(0);
    setQuizQueue([]);
    setQuizIdx(0);
    setSelectedChoice(null);
    setTypedAnswer("");
    setWriteResult(null);
    setQuizAnsweredCorrect(null);
    setGraduatedCount(0);
    setSessionDone(false);
  }, [cards]);

  const roundCards = useMemo(
    () => cards.slice(roundStartIdx, roundStartIdx + LEARN_BATCH_SIZE),
    [cards, roundStartIdx]
  );

  const currentIntroCard = roundCards[introIdx] ?? null;
  const currentQuizCard = quizQueue[quizIdx] ?? null;

  const getCardContent = useCallback((card: LearnStudyCard) => {
    const fields = parseFieldsJson(card.note.fieldsJson);
    const defs = parseFieldDefsJson(card.note.noteType.fieldsJson);
    const frontKey = card.note.noteType.frontField;
    const backKey = card.note.noteType.backField;
    const front = fields[frontKey] ?? "";
    const back = fields[backKey] ?? "";
    const extraDefs = defs.filter(
      (d) => d.key !== frontKey && d.key !== backKey && fields[d.key]
    );
    return { fields, defs, front, back, extraDefs };
  }, []);

  const quizChoices = useMemo(() => {
    if (!currentQuizCard || phase !== "quiz") return [];
    const { back } = getCardContent(currentQuizCard);
    const others = cards
      .filter((c) => c.id !== currentQuizCard.id)
      .map((c) => getCardContent(c).back)
      .filter((b) => b && b !== back);
    const distractors = shuffleArray(Array.from(new Set(others))).slice(0, 3);
    return shuffleArray([back, ...distractors]);
  }, [cards, currentQuizCard, getCardContent, phase]);

  const startQuizPhase = useCallback(() => {
    setPhase("quiz");
    setQuizQueue(shuffleArray(roundCards));
    setQuizIdx(0);
    setSelectedChoice(null);
    setTypedAnswer("");
    setWriteResult(null);
    setQuizAnsweredCorrect(null);
    // If fewer than 2 cards total, default to typing so there's a real recall test
    setQuizStyle(cards.length >= 2 ? "choice" : "type");
  }, [cards.length, roundCards]);

  const handleNextIntro = useCallback(() => {
    if (introIdx + 1 < roundCards.length) {
      setIntroIdx((i) => i + 1);
    } else {
      startQuizPhase();
    }
  }, [introIdx, roundCards.length, startQuizPhase]);

  const graduateCard = useCallback(
    async (cardId: string) => {
      setSubmitting(true);
      try {
        const res = await fetch("/api/study/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cardId,
            rating: 3, // Rating.Good — graduates New card into FSRS Learning/Review
            mode: "learn",
            applyFsrs: true,
          }),
        });
        if (!res.ok) return;
        setGraduatedCount((c) => c + 1);
        onCardGraduated(cardId);
      } finally {
        setSubmitting(false);
      }
    },
    [onCardGraduated]
  );

  const handleSelectChoice = useCallback(
    async (choice: string) => {
      if (!currentQuizCard || selectedChoice !== null || submitting) return;
      const { back } = getCardContent(currentQuizCard);
      const isCorrect = choice === back;
      setSelectedChoice(choice);
      setQuizAnsweredCorrect(isCorrect);

      if (isCorrect) {
        await graduateCard(currentQuizCard.id);
      } else {
        setQuizQueue((prev) => [...prev, currentQuizCard]);
      }
    },
    [currentQuizCard, getCardContent, graduateCard, selectedChoice, submitting]
  );

  const handleSubmitTyped = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!currentQuizCard || writeResult !== null || submitting || gradingTyped) return;
      if (!typedAnswer.trim()) return;

      const { back, fields } = getCardContent(currentQuizCard);
      setGradingTyped(true);
      try {
        const result = await gradeMeaningHybrid(
          typedAnswer,
          back,
          buildMeaningGradeContext(fields)
        );
        const passed = result.verdict === "correct" || result.verdict === "almost";
        setWriteResult(result);
        setQuizAnsweredCorrect(passed);

        if (passed) {
          await graduateCard(currentQuizCard.id);
        } else {
          setQuizQueue((prev) => [...prev, currentQuizCard]);
        }
      } finally {
        setGradingTyped(false);
      }
    },
    [
      currentQuizCard,
      getCardContent,
      gradingTyped,
      graduateCard,
      submitting,
      typedAnswer,
      writeResult,
    ]
  );

  const handleNextQuiz = useCallback(() => {
    if (quizIdx + 1 < quizQueue.length) {
      setQuizIdx((i) => i + 1);
      setSelectedChoice(null);
      setTypedAnswer("");
      setWriteResult(null);
      setQuizAnsweredCorrect(null);
    } else {
      const nextRoundStart = roundStartIdx + LEARN_BATCH_SIZE;
      if (nextRoundStart < cards.length) {
        setRoundStartIdx(nextRoundStart);
        setPhase("introduce");
        setIntroIdx(0);
        setQuizQueue([]);
        setQuizIdx(0);
        setSelectedChoice(null);
        setTypedAnswer("");
        setWriteResult(null);
        setQuizAnsweredCorrect(null);
      } else {
        setSessionDone(true);
      }
    }
  }, [cards.length, quizIdx, quizQueue.length, roundStartIdx]);

  // Keyboard shortcuts for fast guided learning
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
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
      if (sessionDone) return;

      if (phase === "introduce") {
        if (e.code === "Enter" || e.code === "Space" || e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleNextIntro();
        }
        return;
      }

      if (phase === "quiz") {
        const answered =
          quizStyle === "choice" ? selectedChoice !== null : writeResult !== null;
        if (answered && (e.code === "Enter" || e.code === "Space" || e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          handleNextQuiz();
          return;
        }
        if (quizStyle === "choice" && !answered) {
          let num = 0;
          if (e.code === "Digit1" || e.code === "Numpad1" || e.key === "1") num = 1;
          else if (e.code === "Digit2" || e.code === "Numpad2" || e.key === "2") num = 2;
          else if (e.code === "Digit3" || e.code === "Numpad3" || e.key === "3") num = 3;
          else if (e.code === "Digit4" || e.code === "Numpad4" || e.key === "4") num = 4;
          if (num >= 1 && num <= quizChoices.length) {
            e.preventDefault();
            void handleSelectChoice(quizChoices[num - 1]);
          }
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleNextIntro,
    handleNextQuiz,
    handleSelectChoice,
    phase,
    quizChoices,
    quizStyle,
    selectedChoice,
    sessionDone,
    writeResult,
  ]);

  if (cards.length === 0 || sessionDone) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-8 text-center space-y-4 shadow-xs">
        <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-500" />
        <div>
          <h2 className="text-lg font-bold">
            {cards.length === 0
              ? "Tidak Ada Kotoba Baru"
              : "Sesi Belajar Selesai!"}
          </h2>
          <p className="text-sm text-stone-600 dark:text-stone-300 mt-1">
            {cards.length === 0
              ? "Semua kartu baru di deck ini sudah pernah dipelajari. Lanjutkan ke Review FSRS atau Latihan Bebas."
              : `${graduatedCount} kotoba baru berhasil dipelajari dan masuk ke jadwal Review FSRS.`}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          <button
            type="button"
            onClick={() => onSwitchMode("fsrs")}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors"
          >
            <BookOpen className="w-4 h-4" />
            Lanjut Review FSRS
          </button>
          <button
            type="button"
            onClick={() => onSwitchMode("free")}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            Latihan Bebas (Knowt)
          </button>
          <button
            type="button"
            onClick={onReload}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Muat Batch Baru
          </button>
        </div>
      </div>
    );
  }

  const totalRounds = Math.ceil(cards.length / LEARN_BATCH_SIZE);
  const currentRoundNum = Math.floor(roundStartIdx / LEARN_BATCH_SIZE) + 1;

  // PHASE 1: INTRODUCE
  if (phase === "introduce" && currentIntroCard) {
    const { fields, front, back, extraDefs } = getCardContent(currentIntroCard);
    const posText = formatPartOfSpeech(fields.partOfSpeech);
    const isLastInRound = introIdx + 1 >= roundCards.length;

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">
            <BookOpen className="w-3.5 h-3.5" />
            Tahap 1: Kenalkan ({introIdx + 1}/{roundCards.length})
          </span>
          <span className="text-stone-500 dark:text-stone-400 tabular-nums">
            Ronde {currentRoundNum}/{totalRounds} • Lulus: {graduatedCount}/{cards.length}
          </span>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-6 sm:p-8 shadow-xs space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-wider text-stone-400">
                {currentIntroCard.deck.name} • {currentIntroCard.note.noteType.name}
              </span>
              <div className="text-3xl sm:text-5xl font-bold tracking-wide text-stone-900 dark:text-stone-50 pt-1">
                <FuriganaText text={front} mode="show" />
              </div>
              {fields.reading && (
                <p className="text-lg sm:text-xl font-medium text-amber-600 dark:text-amber-400 pt-1">
                  {fields.reading}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => toggleSpeak(front, "Kotoba")}
              title="Putar pelafalan Jepang"
              aria-label="Putar pelafalan Jepang"
              className={`shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-xl border transition-colors ${
                isSpeakingText(front)
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
              }`}
            >
              <Volume2 className="w-5 h-5" />
            </button>
          </div>

          <div className="pt-4 border-t border-stone-100 dark:border-stone-800 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {posText && (
                <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-[11px] font-semibold text-stone-700 dark:text-stone-300">
                  {posText}
                </span>
              )}
              <div className="text-lg sm:text-xl font-semibold text-stone-900 dark:text-stone-100">
                <MeaningText text={back} />
              </div>
            </div>

            {extraDefs
              .filter((d) => d.key !== "reading" && d.key !== "partOfSpeech")
              .map((d) => (
                <div
                  key={d.key}
                  className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/70 dark:border-stone-800 px-3.5 py-2.5 space-y-0.5"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    {d.label}
                  </p>
                  <p className="text-sm text-stone-900 dark:text-stone-100 whitespace-pre-wrap leading-relaxed">
                    <FuriganaText text={fields[d.key] ?? ""} mode="show" />
                  </p>
                </div>
              ))}
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-[11px] text-stone-500 dark:text-stone-400">
              Tekan <kbd className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 font-mono">Enter</kbd> untuk lanjut
            </span>
            <button
              type="button"
              onClick={handleNextIntro}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors shadow-xs"
            >
              {isLastInRound ? "Mulai Uji Ronde Ini" : "Paham, Lanjut"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // PHASE 2: ACTIVE RECALL QUIZ
  if (phase === "quiz" && currentQuizCard) {
    const { fields, front, back } = getCardContent(currentQuizCard);
    const answered =
      quizStyle === "choice" ? selectedChoice !== null : writeResult !== null;

    const numColors = [
      "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
      "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
      "bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300",
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
    ];

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            Tahap 2: Uji Aktif ({quizIdx + 1}/{quizQueue.length})
          </span>

          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-stone-100 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700">
            <button
              type="button"
              disabled={answered || cards.length < 2}
              onClick={() => setQuizStyle("choice")}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors disabled:opacity-40 ${
                quizStyle === "choice"
                  ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                  : "text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100"
              }`}
            >
              <HelpCircle className="w-3 h-3" />
              Pilihan
            </button>
            <button
              type="button"
              disabled={answered}
              onClick={() => setQuizStyle("type")}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors disabled:opacity-40 ${
                quizStyle === "type"
                  ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                  : "text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100"
              }`}
            >
              <Keyboard className="w-3 h-3" />
              Ketik
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-6 sm:p-8 shadow-xs space-y-5">
          {/* Active Recall Protection: hide reading/furigana before answer submission */}
          <div className="text-center space-y-1.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-stone-400">
              Apa arti dari kotoba ini?
            </p>
            <div className="text-3xl sm:text-5xl font-bold tracking-wide text-stone-900 dark:text-stone-50 py-2">
              <FuriganaText text={front} mode={answered ? "show" : "hide"} />
            </div>
            {answered && fields.reading && (
              <p className="text-base font-medium text-amber-600 dark:text-amber-400">
                {fields.reading}
              </p>
            )}
          </div>

          {quizStyle === "choice" ? (
            <div className="grid sm:grid-cols-2 gap-2.5">
              {quizChoices.map((choice, idx) => {
                const isThisSelected = selectedChoice === choice;
                const isCorrectChoice = choice === back;
                let cls =
                  "border-stone-200 dark:border-stone-700 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]";
                if (answered) {
                  if (isCorrectChoice) {
                    cls =
                      "border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-900 dark:text-emerald-100";
                  } else if (isThisSelected) {
                    cls =
                      "border-rose-500 bg-rose-50 dark:bg-rose-500/15 text-rose-900 dark:text-rose-100";
                  } else {
                    cls = "border-stone-200 dark:border-stone-800 opacity-50";
                  }
                }
                return (
                  <button
                    key={choice}
                    type="button"
                    disabled={answered || submitting}
                    onClick={() => void handleSelectChoice(choice)}
                    className={`flex items-center gap-3 text-left rounded-xl border px-3.5 py-3 transition-colors ${cls}`}
                  >
                    <span
                      className={`shrink-0 w-6 h-6 rounded-lg text-xs font-bold flex items-center justify-center ${
                        numColors[idx % numColors.length]
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="text-sm font-medium text-stone-900 dark:text-stone-100">
                      <MeaningText text={choice} />
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <form onSubmit={handleSubmitTyped} className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  autoFocus
                  disabled={answered || submitting || gradingTyped}
                  value={typedAnswer}
                  onChange={(e) => setTypedAnswer(e.target.value)}
                  placeholder="Ketik artinya lalu tekan Enter..."
                  className="flex-1 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900/60 px-4 py-2.5 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
                {!answered && (
                  <button
                    type="submit"
                    disabled={!typedAnswer.trim() || submitting || gradingTyped}
                    className="px-4 py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold disabled:opacity-50 transition-colors"
                  >
                    {gradingTyped ? "Menilai..." : "Cek"}
                  </button>
                )}
              </div>
              {writeResult && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                    writeResult.verdict !== "wrong"
                      ? "border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200"
                      : "border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200"
                  }`}
                >
                  <p className="font-semibold flex flex-wrap items-center gap-1.5">
                    <span>
                      {writeResult.verdict === "correct"
                        ? "Tepat!"
                        : writeResult.verdict === "almost"
                          ? `Hampir tepat! (${back})`
                          : `Belum tepat. Jawaban benar: ${back}`}
                    </span>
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
                  </p>
                  {writeResult.reason && (
                    <p className="mt-0.5 opacity-85">{writeResult.reason}</p>
                  )}
                </div>
              )}
            </form>
          )}

          {answered && (
            <div className="flex items-center justify-between pt-3 border-t border-stone-100 dark:border-stone-800">
              <div className="flex items-center gap-2 text-xs font-semibold">
                {quizAnsweredCorrect ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    Lulus! Masuk ke antrean Review FSRS.
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                    <XCircle className="w-4 h-4" />
                    Diulang lagi di akhir ronde ini.
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleNextQuiz}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-200 text-xs font-semibold transition-colors"
              >
                Lanjut
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return null;
}
