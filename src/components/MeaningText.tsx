"use client";

import React from "react";
import { FuriganaText } from "@/components/FuriganaText";
import type { FuriganaMode } from "@/components/FuriganaProvider";

interface MeaningTextProps {
  text?: string | null;
  furiganaMode?: FuriganaMode;
  compact?: boolean;
  weight?: "normal" | "medium" | "semibold";
}

export const MeaningText = React.memo(function MeaningText({
  text,
  furiganaMode,
  compact = false,
  weight = "semibold",
}: MeaningTextProps) {
  if (!text) return null;

  const lines = text.split("\n");

  const weightClass =
    weight === "normal"
      ? "font-normal"
      : weight === "medium"
        ? "font-medium"
        : "font-semibold";

  return (
    <div className={compact ? "space-y-1" : "space-y-1.5"}>
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1.5" />;
        }

        const isNuance =
          line.startsWith("(Nuansa:") || line.startsWith("Nuansa:");

        return (
          <div
            key={idx}
            className={
              isNuance
                ? `${compact ? "text-xs" : "text-sm"} font-normal text-stone-500 dark:text-stone-400 leading-relaxed`
                : `${compact ? "text-sm" : "text-base sm:text-lg"} ${weightClass} leading-snug`
            }
          >
            <FuriganaText text={line} mode={furiganaMode} />
          </div>
        );
      })}
    </div>
  );
});
