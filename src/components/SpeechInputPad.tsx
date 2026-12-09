"use client";

import React, { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Square, VolumeX } from "lucide-react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export interface SpeechInputPadProps {
  disabled?: boolean;
  compact?: boolean;
  lang?: string;
  onTranscriptSubmit: (transcript: string) => void;
  onSkipUnavailable?: () => void;
  onDontKnow?: () => void;
}

export function SpeechInputPad({
  disabled = false,
  compact = false,
  lang = "ja-JP",
  onTranscriptSubmit,
  onSkipUnavailable,
  onDontKnow,
}: SpeechInputPadProps) {
  const [supported, setSupported] = useState<boolean>(true);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [micError, setMicError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const latestTranscriptRef = useRef<string>("");
  const submittedRef = useRef<boolean>(false);

  useEffect(() => {
    setSupported(Boolean(getSpeechRecognitionCtor()));
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  function stopListening() {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
  }

  function startListening() {
    if (disabled || listening) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSupported(false);
      return;
    }

    setMicError(null);
    setTranscript("");
    latestTranscriptRef.current = "";
    submittedRef.current = false;

    try {
      const rec = new Ctor();
      rec.lang = lang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        setListening(true);
      };

      rec.onresult = (event) => {
        let combined = "";
        let hasFinal = false;
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          if (result?.[0]?.transcript) {
            combined += result[0].transcript;
          }
          if (result?.isFinal) {
            hasFinal = true;
          }
        }
        const cleaned = combined.trim();
        latestTranscriptRef.current = cleaned;
        setTranscript(cleaned);

        if (hasFinal && cleaned && !submittedRef.current) {
          submittedRef.current = true;
          setListening(false);
          try {
            rec.stop();
          } catch {
            // Ignore
          }
          onTranscriptSubmit(cleaned);
        }
      };

      rec.onerror = (event) => {
        setListening(false);
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setMicError(
            "Izin mikrofon ditolak. Aktifkan izin mic di browser atau lewati sementara."
          );
        } else if (event.error === "no-speech") {
          setMicError("Suara belum terdengar. Coba dekatkan mikrofon dan ulangi.");
        } else if (event.error !== "aborted") {
          setMicError(`Gagal mengenali suara (${event.error}).`);
        }
      };

      rec.onend = () => {
        setListening(false);
        recognitionRef.current = null;
        const pending = latestTranscriptRef.current.trim();
        if (pending && !submittedRef.current) {
          submittedRef.current = true;
          onTranscriptSubmit(pending);
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setListening(false);
      setMicError("Tidak dapat memulai mikrofon.");
    }
  }

  if (!supported) {
    return (
      <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 px-3.5 py-3 text-xs text-amber-800 dark:text-amber-200 space-y-2">
        <div className="flex items-center gap-2 font-semibold">
          <MicOff className="w-4 h-4 shrink-0" />
          Browser ini belum mendukung Web Speech API (gunakan Chrome atau Edge).
        </div>
        {onSkipUnavailable && (
          <button
            type="button"
            onClick={onSkipUnavailable}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors"
          >
            Beralih ke Mode Ketik
          </button>
        )}
      </div>
    );
  }

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={listening ? stopListening : startListening}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 ${
            listening
              ? "bg-rose-600 hover:bg-rose-700 text-white animate-pulse"
              : "bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]"
          }`}
        >
          {listening ? (
            <>
              <Square className="w-3 h-3 fill-current" />
              Berhenti
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5" />
              Shadowing
            </>
          )}
        </button>
        {listening && (
          <span className="text-xs text-stone-500 dark:text-stone-400 italic">
            {transcript ? `"${transcript}"` : "Mendengarkan..."}
          </span>
        )}
        {micError && (
          <span className="text-[11px] text-rose-600 dark:text-rose-400">
            {micError}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-900/50 p-4 flex flex-col items-center gap-3 text-center">
        <button
          type="button"
          disabled={disabled}
          onClick={listening ? stopListening : startListening}
          aria-label={listening ? "Hentikan rekaman suara" : "Mulai rekam suara"}
          className={`w-14 h-14 rounded-full flex items-center justify-center transition-all shadow-sm disabled:opacity-40 ${
            listening
              ? "bg-rose-600 hover:bg-rose-700 text-white ring-4 ring-rose-500/25 animate-pulse"
              : "bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)]"
          }`}
        >
          {listening ? (
            <Square className="w-5 h-5 fill-current" />
          ) : (
            <Mic className="w-6 h-6" />
          )}
        </button>

        <div className="space-y-1">
          <div className="text-xs font-semibold text-stone-800 dark:text-stone-100">
            {listening
              ? "Mendengarkan suara Jepang Anda..."
              : "Ketuk mikrofon lalu ucapkan dalam Bahasa Jepang"}
          </div>
          {transcript && (
            <div className="text-sm font-bold text-[var(--accent)]">
              &ldquo;{transcript}&rdquo;
            </div>
          )}
          {micError && (
            <div className="text-xs text-rose-600 dark:text-rose-400">
              {micError}
            </div>
          )}
        </div>
      </div>

      {(onSkipUnavailable || onDontKnow) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {onSkipUnavailable ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                stopListening();
                onSkipUnavailable();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 hover:text-stone-900 dark:hover:text-stone-100 text-xs font-semibold disabled:opacity-40 transition-colors"
            >
              <VolumeX className="w-3.5 h-3.5" />
              Tidak bisa bicara sekarang
            </button>
          ) : (
            <span />
          )}
          {onDontKnow && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                stopListening();
                onDontKnow();
              }}
              className="px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 hover:text-stone-900 dark:hover:text-stone-100 text-xs font-semibold disabled:opacity-40 transition-colors"
            >
              Tidak Tahu
            </button>
          )}
        </div>
      )}
    </div>
  );
}
