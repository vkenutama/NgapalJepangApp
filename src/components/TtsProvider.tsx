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
  Loader2,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { stripFurigana } from "@/lib/furigana";
import { ModernSelect, type ModernSelectOption } from "@/components/ModernSelect";

export type PlaybackRate = 0.75 | 0.95 | 1.15;
export type TtsEngine = "edge" | "voicevox" | "browser";
export type TtsAudioSource = "edge" | "voicevox" | "cache" | "browser" | null;

export interface TtsSpeakerOption {
  id: number;
  name: string;
  speakerName: string;
  styleName: string;
  shortName?: string;
}

interface TtsContextValue {
  speak: (text: string, label?: string) => void;
  toggleSpeak: (text: string, label?: string) => void;
  stop: () => void;
  isSpeakingText: (text: string) => boolean;
  isPlaying: boolean;
  isPaused: boolean;
  currentText: string;
  engine: TtsEngine;
  setEngine: (engine: TtsEngine) => Promise<void>;
  speakerId: number;
  setSpeakerId: (speakerId: number) => Promise<void>;
  speakers: TtsSpeakerOption[];
  voicevoxAvailable: boolean;
  voicevoxVersion: string | null;
  refreshTtsStatus: () => Promise<void>;
}

const DEFAULT_EDGE_SPEAKERS: TtsSpeakerOption[] = [
  { id: 1, name: "Nanami — Wanita, Cerah & Natural", speakerName: "Nanami", styleName: "Natural", shortName: "ja-JP-NanamiNeural" },
  { id: 2, name: "Keita — Pria, Tenang & Jelas", speakerName: "Keita", styleName: "Natural", shortName: "ja-JP-KeitaNeural" },
];

const DEFAULT_VOICEVOX_SPEAKERS: TtsSpeakerOption[] = [
  { id: 2, name: "四国めたん (ノーマル)", speakerName: "四国めたん", styleName: "ノーマル" },
  { id: 3, name: "ずんだもん (ノーマル)", speakerName: "ずんだもん", styleName: "ノーマル" },
  { id: 8, name: "春日部つむぎ (ノーマル)", speakerName: "春日部つむぎ", styleName: "ノーマル" },
  { id: 10, name: "雨晴はう (ノーマル)", speakerName: "雨晴はう", styleName: "ノーマル" },
  { id: 13, name: "青山龍星 (ノーマル)", speakerName: "青山龍星", styleName: "ノーマル" },
  { id: 14, name: "冥鳴ひまり (ノーマル)", speakerName: "冥鳴ひまり", styleName: "ノーマル" },
];

const TtsContext = createContext<TtsContextValue>({
  speak: () => {},
  toggleSpeak: () => {},
  stop: () => {},
  isSpeakingText: () => false,
  isPlaying: false,
  isPaused: false,
  currentText: "",
  engine: "edge",
  setEngine: async () => {},
  speakerId: 1,
  setSpeakerId: async () => {},
  speakers: DEFAULT_EDGE_SPEAKERS,
  voicevoxAvailable: false,
  voicevoxVersion: null,
  refreshTtsStatus: async () => {},
});

export function useTts() {
  return useContext(TtsContext);
}

const RATES: PlaybackRate[] = [0.75, 0.95, 1.15];
const RATE_STORAGE_KEY = "ngapal-tts-rate";
const MAX_MEMORY_CACHE_ITEMS = 80;

function pickBestJapaneseVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return null;
  }
  const voices = window.speechSynthesis.getVoices();
  const jaVoices = voices.filter((v) =>
    v.lang.toLowerCase().replace("_", "-").startsWith("ja")
  );
  if (jaVoices.length === 0) return null;

  const scored = jaVoices
    .map((v) => {
      let score = 0;
      const name = v.name.toLowerCase();
      if (name.includes("natural")) score += 100;
      if (name.includes("online")) score += 60;
      if (name.includes("google")) score += 50;
      if (
        name.includes("nanami") ||
        name.includes("keita") ||
        name.includes("ayumi") ||
        name.includes("haruka")
      ) {
        score += 40;
      }
      if (!v.localService) score += 20;
      if (v.lang.toLowerCase().replace("_", "-") === "ja-jp") score += 10;
      return { voice: v, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored[0]?.voice ?? null;
}

export function TtsProvider({ children }: { children: React.ReactNode }) {
  const [visible, setVisible] = useState(false);
  const [currentText, setCurrentText] = useState("");
  const [label, setLabel] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [loop, setLoop] = useState(false);
  const [rate, setRate] = useState<PlaybackRate>(0.95);
  const [progressPct, setProgressPct] = useState(0);

  const [engine, setEngineState] = useState<TtsEngine>("edge");
  const [speakerId, setSpeakerIdState] = useState<number>(1);
  const [edgeSpeakers, setEdgeSpeakers] = useState<TtsSpeakerOption[]>(
    DEFAULT_EDGE_SPEAKERS
  );
  const [voicevoxSpeakers, setVoicevoxSpeakers] = useState<TtsSpeakerOption[]>(
    DEFAULT_VOICEVOX_SPEAKERS
  );
  const [voicevoxAvailable, setVoicevoxAvailable] = useState(false);
  const [voicevoxVersion, setVoicevoxVersion] = useState<string | null>(null);
  const [activeSource, setActiveSource] = useState<TtsAudioSource>(null);

  const loopRef = useRef(loop);
  const rateRef = useRef(rate);
  const engineRef = useRef(engine);
  const speakerIdRef = useRef(speakerId);
  const fullTextRef = useRef("");
  const charIndexRef = useRef(0);
  const manualCancelRef = useRef(false);
  const activeModeRef = useRef<"audio" | "browser" | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const memoryCacheRef = useRef<Map<string, string>>(new Map());

  const startUtteranceRef = useRef<
    (text: string, offset?: number, speed?: PlaybackRate) => void
  >(() => {});

  useEffect(() => {
    loopRef.current = loop;
  }, [loop]);

  useEffect(() => {
    rateRef.current = rate;
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
      audioRef.current.preservesPitch = true;
    }
  }, [rate]);

  useEffect(() => {
    engineRef.current = engine;
  }, [engine]);

  useEffect(() => {
    speakerIdRef.current = speakerId;
  }, [speakerId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      try {
        const savedRate = Number(localStorage.getItem(RATE_STORAGE_KEY));
        if (savedRate === 0.75 || savedRate === 0.95 || savedRate === 1.15) {
          setRate(savedRate);
          rateRef.current = savedRate;
        }
      } catch {
        // Ignore storage errors
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const refreshTtsStatus = useCallback(async () => {
    try {
      const [settingsRes, statusRes] = await Promise.all([
        fetch("/api/settings").then((r) => (r.ok ? r.json() : null)),
        fetch("/api/tts/status").then((r) => (r.ok ? r.json() : null)),
      ]);
      if (settingsRes?.settings) {
        const rawEng = settingsRes.settings.ttsEngine;
        const nextEng: TtsEngine =
          rawEng === "voicevox" || rawEng === "browser" ? rawEng : "edge";
        setEngineState(nextEng);
        engineRef.current = nextEng;

        const rawSpeaker = settingsRes.settings.ttsSpeakerId;
        const normalizedSpeaker =
          nextEng === "edge" && (typeof rawSpeaker !== "number" || rawSpeaker < 1 || rawSpeaker > 2)
            ? 1
            : typeof rawSpeaker === "number"
              ? rawSpeaker
              : 1;
        setSpeakerIdState(normalizedSpeaker);
        speakerIdRef.current = normalizedSpeaker;
      }
      if (statusRes) {
        setVoicevoxAvailable(Boolean(statusRes.available));
        setVoicevoxVersion(statusRes.version ?? null);
        if (Array.isArray(statusRes.speakers) && statusRes.speakers.length > 0) {
          setVoicevoxSpeakers(statusRes.speakers);
        }
        if (
          Array.isArray(statusRes.edgeSpeakers) &&
          statusRes.edgeSpeakers.length > 0
        ) {
          setEdgeSpeakers(statusRes.edgeSpeakers);
        }
      }
    } catch {
      // Non-blocking initialization
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void refreshTtsStatus();
    }, 0);
    return () => clearTimeout(timer);
  }, [refreshTtsStatus]);

  const setEngine = useCallback(
    async (nextEngine: TtsEngine) => {
      setEngineState(nextEngine);
      engineRef.current = nextEngine;

      let nextSpeaker = speakerIdRef.current;
      if (
        nextEngine === "edge" &&
        !edgeSpeakers.some((s) => s.id === nextSpeaker)
      ) {
        nextSpeaker = 1;
      } else if (
        nextEngine === "voicevox" &&
        !voicevoxSpeakers.some((s) => s.id === nextSpeaker)
      ) {
        nextSpeaker = voicevoxSpeakers[0]?.id ?? 2;
      }

      if (nextSpeaker !== speakerIdRef.current) {
        setSpeakerIdState(nextSpeaker);
        speakerIdRef.current = nextSpeaker;
      }

      try {
        await fetch("/api/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ttsEngine: nextEngine,
            ttsSpeakerId: nextSpeaker,
          }),
        });
      } catch {
        // Ignore network failure
      }
    },
    [edgeSpeakers, voicevoxSpeakers]
  );

  const setSpeakerId = useCallback(async (nextSpeakerId: number) => {
    setSpeakerIdState(nextSpeakerId);
    speakerIdRef.current = nextSpeakerId;
    try {
      await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ttsSpeakerId: nextSpeakerId }),
      });
    } catch {
      // Ignore network failure
    }
  }, []);

  const stopActivePlayback = useCallback(() => {
    if (fetchAbortRef.current) {
      fetchAbortRef.current.abort();
      fetchAbortRef.current = null;
    }

    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.ontimeupdate = null;
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      manualCancelRef.current = true;
      window.speechSynthesis.cancel();
      manualCancelRef.current = false;
    }

    activeModeRef.current = null;
    setIsLoadingAudio(false);
  }, []);

  const startBrowserUtterance = useCallback(
    (text: string, offset = 0, speed?: PlaybackRate) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      const slice = text.slice(offset);
      if (!slice.trim()) return;

      stopActivePlayback();
      activeModeRef.current = "browser";
      setActiveSource("browser");

      charIndexRef.current = offset;
      setProgressPct(
        text.length > 0 ? Math.min(100, Math.round((offset / text.length) * 100)) : 0
      );

      const utter = new SpeechSynthesisUtterance(slice);
      utter.lang = "ja-JP";
      utter.rate = speed ?? rateRef.current;
      const bestVoice = pickBestJapaneseVoice();
      if (bestVoice) {
        utter.voice = bestVoice;
      }

      utter.onstart = () => {
        setIsPlaying(true);
        setIsPaused(false);
      };

      utter.onboundary = (e) => {
        if (typeof e.charIndex === "number") {
          const pos = offset + e.charIndex;
          charIndexRef.current = pos;
          setProgressPct(
            text.length > 0 ? Math.min(100, Math.round((pos / text.length) * 100)) : 0
          );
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
        setProgressPct(100);
        charIndexRef.current = text.length;
      };

      utter.onerror = () => {
        if (manualCancelRef.current) return;
        setIsPlaying(false);
        setIsPaused(false);
      };

      window.speechSynthesis.speak(utter);
    },
    [stopActivePlayback]
  );

  const playAudioUrl = useCallback(
    (objectUrl: string, source: TtsAudioSource) => {
      stopActivePlayback();
      activeModeRef.current = "audio";
      setActiveSource(source);

      const audio = new Audio(objectUrl);
      audio.playbackRate = rateRef.current;
      audio.preservesPitch = true;
      audioRef.current = audio;

      audio.onplay = () => {
        setIsPlaying(true);
        setIsPaused(false);
      };

      audio.ontimeupdate = () => {
        if (audio.duration && Number.isFinite(audio.duration) && audio.duration > 0) {
          setProgressPct(
            Math.min(100, Math.round((audio.currentTime / audio.duration) * 100))
          );
        }
      };

      audio.onended = () => {
        if (loopRef.current) {
          audio.currentTime = 0;
          void audio.play().catch(() => {});
          return;
        }
        setIsPlaying(false);
        setIsPaused(false);
        setProgressPct(100);
      };

      audio.onerror = () => {
        setIsPlaying(false);
        setIsPaused(false);
      };

      void audio.play().catch(() => {
        if (fullTextRef.current) {
          startBrowserUtterance(fullTextRef.current, 0);
        }
      });
    },
    [startBrowserUtterance, stopActivePlayback]
  );

  const startPlayback = useCallback(
    async (text: string, offset = 0, speed?: PlaybackRate) => {
      const activeEngine = engineRef.current;
      if (activeEngine === "browser" || offset > 0) {
        startBrowserUtterance(text, offset, speed);
        return;
      }

      const activeSpeaker = speakerIdRef.current;
      const cacheKey = `${activeEngine}:${activeSpeaker}:${text}`;
      const memUrl = memoryCacheRef.current.get(cacheKey);
      if (memUrl) {
        playAudioUrl(memUrl, "cache");
        return;
      }

      stopActivePlayback();
      setIsLoadingAudio(true);
      setProgressPct(0);

      const controller = new AbortController();
      fetchAbortRef.current = controller;

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text,
            speakerId: activeSpeaker,
            engine: activeEngine,
          }),
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        if (!res.ok) {
          setIsLoadingAudio(false);
          startBrowserUtterance(text, 0, speed);
          return;
        }

        const cacheHeader = res.headers.get("X-TTS-Cache");
        const source: TtsAudioSource =
          cacheHeader === "HIT" ? "cache" : activeEngine;
        const blob = await res.blob();
        if (controller.signal.aborted) return;

        const objectUrl = URL.createObjectURL(blob);
        if (memoryCacheRef.current.size >= MAX_MEMORY_CACHE_ITEMS) {
          const oldestKey = memoryCacheRef.current.keys().next().value;
          if (oldestKey) {
            const oldUrl = memoryCacheRef.current.get(oldestKey);
            if (oldUrl) URL.revokeObjectURL(oldUrl);
            memoryCacheRef.current.delete(oldestKey);
          }
        }
        memoryCacheRef.current.set(cacheKey, objectUrl);

        setIsLoadingAudio(false);
        playAudioUrl(objectUrl, source);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setIsLoadingAudio(false);
        startBrowserUtterance(text, 0, speed);
      }
    },
    [playAudioUrl, startBrowserUtterance, stopActivePlayback]
  );

  useEffect(() => {
    startUtteranceRef.current = (text, offset, speed) => {
      void startPlayback(text, offset, speed);
    };
  }, [startPlayback]);

  const speak = useCallback(
    (rawText: string, customLabel?: string) => {
      const clean = stripFurigana(rawText).replace(/～/g, "").trim();
      if (!clean) return;

      fullTextRef.current = clean;
      setCurrentText(clean);
      setLabel(customLabel?.trim() || clean);
      setVisible(true);
      void startPlayback(clean, 0);
    },
    [startPlayback]
  );

  const stop = useCallback(() => {
    stopActivePlayback();
    setIsPlaying(false);
    setIsPaused(false);
    setProgressPct(0);
    charIndexRef.current = 0;
  }, [stopActivePlayback]);

  const isSpeakingText = useCallback(
    (rawText: string) => {
      if (!isPlaying && !isPaused && !isLoadingAudio) return false;
      const clean = stripFurigana(rawText).replace(/～/g, "").trim();
      return Boolean(clean) && clean === currentText;
    },
    [currentText, isLoadingAudio, isPaused, isPlaying]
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
    setActiveSource(null);
    fullTextRef.current = "";
  }, [stop]);

  const togglePlayPause = useCallback(() => {
    if (!fullTextRef.current) return;

    if (activeModeRef.current === "audio" && audioRef.current) {
      if (isPlaying && !isPaused) {
        audioRef.current.pause();
        setIsPaused(true);
        return;
      }
      if (isPaused) {
        void audioRef.current.play().catch(() => {});
        setIsPaused(false);
        return;
      }
      audioRef.current.currentTime = 0;
      void audioRef.current.play().catch(() => {});
      return;
    }

    if (
      activeModeRef.current === "browser" &&
      typeof window !== "undefined" &&
      "speechSynthesis" in window
    ) {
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
    }

    void startPlayback(fullTextRef.current, 0);
  }, [isPaused, isPlaying, startPlayback]);

  const restart = useCallback(() => {
    if (!fullTextRef.current) return;
    if (activeModeRef.current === "audio" && audioRef.current) {
      audioRef.current.currentTime = 0;
      void audioRef.current.play().catch(() => {});
      setIsPlaying(true);
      setIsPaused(false);
      return;
    }
    void startPlayback(fullTextRef.current, 0);
  }, [startPlayback]);

  const cycleRate = useCallback(() => {
    const nextIdx = (RATES.indexOf(rate) + 1) % RATES.length;
    const nextRate = RATES[nextIdx];
    setRate(nextRate);
    rateRef.current = nextRate;
    try {
      localStorage.setItem(RATE_STORAGE_KEY, String(nextRate));
    } catch {
      // Ignore storage errors
    }

    if (activeModeRef.current === "audio" && audioRef.current) {
      audioRef.current.playbackRate = nextRate;
      audioRef.current.preservesPitch = true;
      return;
    }

    if (
      activeModeRef.current === "browser" &&
      isPlaying &&
      !isPaused &&
      fullTextRef.current
    ) {
      const resumeOffset =
        charIndexRef.current < fullTextRef.current.length ? charIndexRef.current : 0;
      startBrowserUtterance(fullTextRef.current, resumeOffset, nextRate);
    }
  }, [isPaused, isPlaying, rate, startBrowserUtterance]);

  useEffect(() => {
    const cacheMap = memoryCacheRef.current;
    return () => {
      stopActivePlayback();
      for (const url of cacheMap.values()) {
        URL.revokeObjectURL(url);
      }
      cacheMap.clear();
    };
  }, [stopActivePlayback]);

  const speakers = useMemo(
    () => (engine === "voicevox" ? voicevoxSpeakers : edgeSpeakers),
    [edgeSpeakers, engine, voicevoxSpeakers]
  );

  const speakerSelectOptions: ModernSelectOption[] = useMemo(
    () =>
      speakers.map((s) => ({
        value: String(s.id),
        label: s.name,
      })),
    [speakers]
  );

  const ttsContextValue = useMemo(
    () => ({
      speak,
      toggleSpeak,
      stop,
      isSpeakingText,
      isPlaying,
      isPaused,
      currentText,
      engine,
      setEngine,
      speakerId,
      setSpeakerId,
      speakers,
      voicevoxAvailable,
      voicevoxVersion,
      refreshTtsStatus,
    }),
    [
      speak,
      toggleSpeak,
      stop,
      isSpeakingText,
      isPlaying,
      isPaused,
      currentText,
      engine,
      setEngine,
      speakerId,
      setSpeakerId,
      speakers,
      voicevoxAvailable,
      voicevoxVersion,
      refreshTtsStatus,
    ]
  );

  const sourceLabel =
    activeSource === "edge"
      ? "Edge Neural"
      : activeSource === "voicevox"
        ? "VOICEVOX"
        : activeSource === "cache"
          ? "Cache Offline"
          : activeSource === "browser"
            ? "Browser Fallback"
            : null;

  return (
    <TtsContext.Provider value={ttsContextValue}>
      {children}

      {visible && (
        <div
          role="region"
          aria-label="TTS Audio Player"
          className="fixed bottom-24 left-3 right-20 md:bottom-5 md:left-1/2 md:-translate-x-1/2 md:right-auto md:w-[460px] z-[60] rounded-2xl bg-[var(--surface)]/95 backdrop-blur-md border border-[var(--border)] shadow-xl px-3.5 py-2.5 space-y-2"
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
                  isLoadingAudio
                    ? "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
                    : isPlaying && !isPaused
                      ? "bg-[var(--accent)] text-[var(--accent-fg)] animate-pulse"
                      : "bg-[var(--surface-muted)] text-[var(--muted)]"
                }`}
              >
                {isLoadingAudio ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold truncate text-[var(--foreground)]">
                  {label}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--muted)]">
                  <span>
                    {isLoadingAudio
                      ? "Menyiapkan suara..."
                      : isPlaying && !isPaused
                        ? "Sedang diputar"
                        : isPaused
                          ? "Dijeda"
                          : "Selesai"}
                    {loop ? " • Ulang" : ""}
                  </span>
                  {sourceLabel && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full font-semibold ${
                        activeSource === "browser"
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                          : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                      }`}
                    >
                      {sourceLabel}
                    </span>
                  )}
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

          {engine !== "browser" && speakerSelectOptions.length > 0 && (
            <div className="pt-1 border-t border-[var(--border)]/60 flex items-center justify-between gap-2">
              <span className="text-[10px] font-medium text-[var(--muted)] shrink-0">
                Suara:
              </span>
              <div className="min-w-0 flex-1">
                <ModernSelect
                  options={speakerSelectOptions}
                  value={String(speakerId)}
                  onChange={(val) => {
                    const nextId = Number(val);
                    if (Number.isInteger(nextId) && nextId >= 0) {
                      void setSpeakerId(nextId);
                      if (fullTextRef.current) {
                        speakerIdRef.current = nextId;
                        void startPlayback(fullTextRef.current, 0);
                      }
                    }
                  }}
                  hideEmptyOption
                  direction="up"
                  compact
                />
              </div>
            </div>
          )}
        </div>
      )}
    </TtsContext.Provider>
  );
}
