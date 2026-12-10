"use client";

import React, { useState } from "react";
import {
  BookOpen,
  Layers,
  Link2,
  RotateCw,
  Volume2,
} from "lucide-react";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { useTts } from "@/components/TtsProvider";
import { mergeNoteFieldDefs } from "@/lib/deck-field-layout";
import { formatPartOfSpeech, type FieldDef } from "@/lib/types";

interface CardLivePreviewProps {
  fields: Record<string, string>;
  fieldDefs: FieldDef[];
  frontField: string;
  backField: string;
  deckName?: string;
  noteTypeName?: string;
  createReverse?: boolean;
  showBack?: boolean;
  onToggleBack?: () => void;
}

export function CardLivePreview({
  fields,
  fieldDefs,
  frontField,
  backField,
  deckName = "Deck",
  noteTypeName = "Kotoba",
  createReverse = false,
  showBack: controlledShowBack,
  onToggleBack,
}: CardLivePreviewProps) {
  const [previewMode, setPreviewMode] = useState<"review" | "learn">("review");
  const [internalShowBack, setInternalShowBack] = useState(false);
  const showBack =
    controlledShowBack !== undefined ? controlledShowBack : internalShowBack;
  const toggleBack =
    onToggleBack ?? (() => setInternalShowBack((v) => !v));
  const { toggleSpeak, isSpeakingText } = useTts();

  const mergedDefs = mergeNoteFieldDefs(fieldDefs, fields);
  const frontVal = fields[frontField] ?? "";
  const backVal = fields[backField] ?? "";
  const readingVal = fields.reading ?? "";
  const setsuzokuVal = fields.setsuzoku ?? "";
  const posText = formatPartOfSpeech(fields.partOfSpeech);

  const extraDefs = mergedDefs.filter(
    (d) =>
      d.key !== frontField &&
      d.key !== backField &&
      d.key !== "reading" &&
      d.key !== "partOfSpeech" &&
      d.key !== "jlptLevel" &&
      d.key !== "setsuzoku" &&
      Boolean(fields[d.key]?.trim())
  );

  return (
    <div className="rounded-2xl bg-stone-50 dark:bg-zinc-900/70 border border-stone-200 dark:border-stone-800 p-4 space-y-3">
      {/* Header + Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-stone-700 dark:text-stone-200">
          <span>Preview Kartu</span>
          {createReverse && (
            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 text-[10px] font-semibold">
              Bolak-balik
            </span>
          )}
        </div>

        <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-stone-200/80 dark:bg-stone-800 text-[11px]">
          <button
            type="button"
            onClick={() => setPreviewMode("review")}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold transition-colors ${
              previewMode === "review"
                ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
            }`}
          >
            <Layers className="w-3 h-3" />
            Review
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode("learn")}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold transition-colors ${
              previewMode === "learn"
                ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
            }`}
          >
            <BookOpen className="w-3 h-3" />
            Learn
          </button>
        </div>
      </div>

      {/* Preview Card Surface */}
      <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-5 space-y-4 shadow-xs">
        <div className="flex items-center justify-between gap-2 text-[11px] text-stone-400">
          <span className="truncate">
            {deckName} • {noteTypeName}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {fields.jlptLevel && (
              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 font-semibold">
                {fields.jlptLevel}
              </span>
            )}
            {posText && (
              <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 font-medium">
                {posText}
              </span>
            )}
            {frontVal.trim() && (
              <button
                type="button"
                onClick={() => toggleSpeak(frontVal, "Preview")}
                title="Putar pelafalan"
                aria-label="Putar pelafalan"
                className={`w-6 h-6 rounded-full border flex items-center justify-center transition-colors ${
                  isSpeakingText(frontVal)
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-stone-200 dark:border-stone-700 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800"
                }`}
              >
                <Volume2 className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {previewMode === "review" ? (
          <>
            <div className="text-center py-2 space-y-1.5">
              <div className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900 dark:text-stone-50">
                {frontVal.trim() ? (
                  <FuriganaText text={frontVal} mode="hover" />
                ) : (
                  <span className="text-stone-300 dark:text-stone-600 text-lg font-normal">
                    (Tampilan sisi depan)
                  </span>
                )}
              </div>
              {showBack && readingVal.trim() && (
                <div className="text-sm font-medium text-[var(--accent)]">
                  {readingVal}
                </div>
              )}
            </div>

            {showBack && (
              <div className="pt-3 border-t border-stone-100 dark:border-stone-800 space-y-3">
                <div className="text-base sm:text-lg font-semibold text-stone-900 dark:text-stone-100">
                  {backVal.trim() ? (
                    <MeaningText text={backVal} furiganaMode="hover" />
                  ) : (
                    <span className="text-stone-400 text-sm font-normal">
                      (Isi arti / belakang belum diisi)
                    </span>
                  )}
                </div>

                {setsuzokuVal.trim() && (
                  <div className="rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/50 px-3 py-2 text-xs">
                    <span className="font-semibold text-rose-700 dark:text-rose-300">
                      Koneksi (Setsuzoku):{" "}
                    </span>
                    <span className="text-stone-800 dark:text-stone-200">
                      {setsuzokuVal}
                    </span>
                  </div>
                )}

                {extraDefs.map((d) => (
                  <div
                    key={d.key}
                    className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/70 dark:border-stone-800 px-3 py-2 space-y-0.5"
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                      {d.label}
                    </div>
                    <div className="text-base text-stone-900 dark:text-stone-100 leading-relaxed whitespace-pre-wrap">
                      <FuriganaText text={fields[d.key]} mode="hover" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={toggleBack}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-zinc-700 text-xs font-semibold text-stone-700 dark:text-stone-200 transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
                {showBack ? "Tutup Sisi Belakang" : "Balik Kartu (Lihat Belakang)"}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="text-center py-1 space-y-1.5">
              <div className="text-3xl font-bold tracking-wide text-stone-900 dark:text-stone-50">
                {frontVal.trim() ? (
                  <FuriganaText text={frontVal} mode="show" />
                ) : (
                  <span className="text-stone-300 dark:text-stone-600 text-lg font-normal">
                    (Kotoba / Pola)
                  </span>
                )}
              </div>
              {readingVal.trim() && (
                <p className="text-base font-medium text-amber-600 dark:text-amber-400">
                  {readingVal}
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-stone-100 dark:border-stone-800 space-y-3">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-0.5">
                  Arti
                </div>
                <div className="text-base font-semibold text-stone-900 dark:text-stone-50">
                  {backVal.trim() ? (
                    <MeaningText text={backVal} furiganaMode="show" />
                  ) : (
                    <span className="text-stone-400 text-sm font-normal">
                      (Belum diisi)
                    </span>
                  )}
                </div>
              </div>

              {setsuzokuVal.trim() && (
                <div className="rounded-xl border border-stone-200 dark:border-stone-800 border-l-4 border-l-indigo-500 bg-stone-50/80 dark:bg-stone-900/60 px-3 py-2 space-y-1">
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    <Link2 className="w-3 h-3" />
                    <span>Setsuzoku</span>
                  </div>
                  <div className="text-sm text-stone-900 dark:text-stone-100 whitespace-pre-wrap">
                    {setsuzokuVal}
                  </div>
                </div>
              )}

              {extraDefs.map((d) => (
                <div
                  key={d.key}
                  className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/70 dark:border-stone-800 px-3 py-2 space-y-0.5"
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    {d.label}
                  </div>
                  <div className="text-base text-stone-900 dark:text-stone-100 whitespace-pre-wrap leading-relaxed">
                    <FuriganaText text={fields[d.key]} mode="show" />
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
