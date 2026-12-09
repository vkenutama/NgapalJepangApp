"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { stripFurigana } from "@/lib/furigana";

type PlaybackRate = 0.75 | 0.95 | 1.15;

interface TtsContextValue {
  speak: (text: string, label?: string) => void;
  toggleSpeak: (text: string, label?: string) => void;
  stop: () => void;
  isSpeakingText: (text: string) => boolean;
  isPlaying: boolean;
  isPaused: boolean;
  currentText: string;
}

const TtsContext = createContext<TtsContextValue>({
  speak: () => {},
  toggleSpeak: () => {},
  stop: () => {},
  isSpeakingText: () => false,
  isPlaying: false,
  isPaused: false,
  currentText: "",
});

export function useTts() {
  return useContext(TtsContext);
}

const RATES: PlaybackRate[] = [0.75, 0.95, 1.15];

export function TtsProvider({ children }: { children: React.ReactNode }) {
  const [visible, setVisible] = useState(false);
  const [currentText, setCurrentText] = useState("");
  const [label, setLabel] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [loop, setLoop] = useState(false);
  const [rate, setRate] = useState<PlaybackRate>(0.95);
  const [charIndex, setCharIndex] = useState(0);

  const loopRef = useRef(loop);
  const rateRef = useRef(rate);
  const fullTextRef = useRef("");
  const charOffsetRef = useRef(0);
  const manualCancelRef = useRef(false);
  const startUtteranceRef = useRef<
    (text: string, offset?: number, speed?: PlaybackRate) => void
  >(() => {});

  useEffect(() => {
    loopRef.current = loop;
  }, [loop]);

  useEffect(() => {
    rateRef.current = rate;
  }, [rate]);

  const startUtterance = useCallback((text: string, offset = 0, speed?: PlaybackRate) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const slice = text.slice(offset);
    if (!slice.trim()) return;

    manualCancelRef.current = true;
    window.speechSynthesis.cancel();
    manualCancelRef.current = false;

    charOffsetRef.current = offset;
    setCharIndex(offset);

    const utter = new SpeechSynthesisUtterance(slice);
    utter.lang = "ja-JP";
    utter.rate = speed ?? rateRef.current;

    utter.onstart = () => {
      setIsPlaying(true);
      setIsPaused(false);
    };

    utter.onboundary = (e) => {
      if (typeof e.charIndex === "number") {
        setCharIndex(offset + e.charIndex);
      }
    };

    utter.onend = () => {
      if (manualCancelRef.current) return;
      if (loopRef.current && fullTextRef.current) {
        startUtteranceRef.current(fullTextRef.current, 0);
        return;
      }
      setIsPlaying(false);
      setIsPaused(false);
      setCharIndex(text.length);
    };

    utter.onerror = () => {
      if (manualCancelRef.current) return;
      setIsPlaying(false);
      setIsPaused(false);
    };

    window.speechSynthesis.speak(utter);
  }, []);

  useEffect(() => {
    startUtteranceRef.current = startUtterance;
  }, [startUtterance]);

  const speak = useCallback(
    (rawText: string, customLabel?: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      const clean = stripFurigana(rawText).replace(/～/g, "").trim();
      if (!clean) return;

      fullTextRef.current = clean;
      setCurrentText(clean);
      setLabel(customLabel?.trim() || clean);
      setVisible(true);
      startUtterance(clean, 0);
    },
    [startUtterance]
  );

  const stop = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      manualCancelRef.current = true;
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
    setIsPaused(false);
    setCharIndex(0);
  }, []);

  const isSpeakingText = useCallback(
    (rawText: string) => {
      if (!isPlaying && !isPaused) return false;
      const clean = stripFurigana(rawText).replace(/～/g, "").trim();
      return Boolean(clean) && clean === currentText;
    },
    [currentText, isPaused, isPlaying]
  );

  const toggleSpeak = useCallback(
    (rawText: string, customLabel?: string) => {
      if (isSpeakingText(rawText)) {
        stop();
      } else {
        speak(rawText, customLabel);
      }
    },
    [isSpeakingText, speak, stop]
  );

  const closePlayer = useCallback(() => {
    stop();
    setVisible(false);
    setCurrentText("");
    setLabel("");
    fullTextRef.current = "";
  }, [stop]);

  const togglePlayPause = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (!fullTextRef.current) return;

    if (isPlaying && !isPaused) {
      window.speechSynthesis.pause();
      setIsPaused(true);
      return;
    }

    if (isPaused) {
      window.speechSynthesis.resume();
      setIsPaused(false);
      return;
    }

    // Finished or stopped: replay from beginning
    startUtterance(fullTextRef.current, 0);
  }, [isPaused, isPlaying, startUtterance]);

  const restart = useCallback(() => {
    if (!fullTextRef.current) return;
    startUtterance(fullTextRef.current, 0);
  }, [startUtterance]);

  const cycleRate = useCallback(() => {
    const nextIdx = (RATES.indexOf(rate) + 1) % RATES.length;
    const nextRate = RATES[nextIdx];
    setRate(nextRate);
    rateRef.current = nextRate;

    if (isPlaying && !isPaused && fullTextRef.current) {
      const resumeOffset =
        charIndex < fullTextRef.current.length ? charIndex : 0;
      startUtterance(fullTextRef.current, resumeOffset, nextRate);
    }
  }, [charIndex, isPaused, isPlaying, rate, startUtterance]);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        manualCancelRef.current = true;
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const progressPct =
    currentText.length > 0
      ? Math.min(100, Math.round((charIndex / currentText.length) * 100))
      : 0;

  const ttsContextValue = useMemo(
    () => ({
      speak,
      toggleSpeak,
      stop,
      isSpeakingText,
      isPlaying,
      isPaused,
      currentText,
    }),
    [speak, toggleSpeak, stop, isSpeakingText, isPlaying, isPaused, currentText]
  );

  return (
    <TtsContext.Provider value={ttsContextValue}>
      {children}

      {visible && (
        <div
          role="region"
          aria-label="TTS Audio Player"
          className="fixed bottom-24 left-3 right-20 md:bottom-5 md:left-1/2 md:-translate-x-1/2 md:right-auto md:w-[440px] z-[60] rounded-2xl bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border)] shadow-xl px-3.5 py-2.5 space-y-2"
        >
          {/* Progress bar */}
          <div className="h-1 w-full rounded-full bg-[var(--surface-muted)] overflow-hidden">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <span
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                  isPlaying && !isPaused
                    ? "bg-[var(--accent)] text-[var(--accent-fg)] animate-pulse"
                    : "bg-[var(--surface-muted)] text-[var(--muted)]"
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate text-[var(--foreground)]">
                  {label}
                </div>
                <div className="text-[10px] text-[var(--muted)]">
                  {isPlaying && !isPaused
                    ? "Sedang diputar"
                    : isPaused
                      ? "Dijeda"
                      : "Selesai"}
                  {loop ? " • Ulang" : ""}
                </div>
              </div>
            </div>

            {/* MP3 Controls */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={restart}
                title="Ulangi dari awal"
                aria-label="Ulangi dari awal"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)] transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={togglePlayPause}
                title={isPlaying && !isPaused ? "Jeda (Pause)" : "Putar (Play)"}
                aria-label={isPlaying && !isPaused ? "Pause" : "Play"}
                className="w-8 h-8 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] flex items-center justify-center shadow-xs transition-colors"
              >
                {isPlaying && !isPaused ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={stop}
                title="Berhenti (Stop)"
                aria-label="Stop"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-stone-100 dark:text-stone-300 dark:hover:text-stone-100 dark:hover:bg-stone-800 transition-colors"
              >
                <Square className="w-3 h-3 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => setLoop((v) => !v)}
                title={loop ? "Matikan ulang otomatis" : "Ulang otomatis (Repeat)"}
                aria-label="Toggle Repeat"
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                  loop
                    ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={cycleRate}
                title="Ubah kecepatan suara"
                className="px-1.5 h-7 rounded-lg text-[11px] font-bold tabular-nums text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
              >
                {rate}x
              </button>

              <button
                type="button"
                onClick={closePlayer}
                title="Tutup player"
                aria-label="Tutup player"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-700 hover:bg-stone-100 dark:hover:text-stone-200 dark:hover:bg-stone-800 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </TtsContext.Provider>
  );
}
