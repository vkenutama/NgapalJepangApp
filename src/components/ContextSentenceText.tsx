"use client";

import { FuriganaText } from "@/components/FuriganaText";
import type { FuriganaMode } from "@/components/FuriganaProvider";

/** Keep sentence translations separate from the kanji reading controls. */
export function ContextSentenceText({ text, furiganaMode }: {
  text: string;
  furiganaMode: FuriganaMode;
}) {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  // Examples can be numbered or use Markdown; translations begin with Latin text.
  const isTranslation = (line: string) => /^[^\p{L}]*[A-Za-z]/u.test(line);
  const hasTranslation = lines.some(isTranslation);

  return (
    <div className="space-y-3">
      {lines.map((line, index) => isTranslation(line) ? (
        <div key={index} className="space-y-1 border-t border-stone-200 pt-3 dark:border-stone-800">
          <p className="text-[11px] font-semibold text-stone-500 dark:text-stone-400">Terjemahan Indonesia</p>
          <div className="text-sm leading-relaxed text-stone-700 dark:text-stone-300">
            <FuriganaText text={line} mode="hide" />
          </div>
        </div>
      ) : (
        <div key={index} lang="ja" className="text-base leading-loose">
          <FuriganaText text={line} mode={furiganaMode} />
        </div>
      ))}
      {!hasTranslation && (
        <p className="text-xs text-stone-500 dark:text-stone-400">Terjemahan Indonesia belum tersedia pada kartu ini.</p>
      )}
    </div>
  );
}
