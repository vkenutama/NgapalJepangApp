"use client";

import React from "react";
import { parseFurigana } from "@/lib/furigana";
import { useFurigana, type FuriganaMode } from "@/components/FuriganaProvider";

interface FuriganaTextProps {
  text?: string | null;
  mode?: FuriganaMode;
  showFurigana?: boolean;
  className?: string;
  onPeek?: () => void;
}

function renderRubySegments(
  raw: string,
  effectiveMode: FuriganaMode,
  onPeek?: () => void
) {
  const segments = parseFurigana(raw);
  return segments.map((seg, segIdx) =>
    seg.reading ? (
      <ruby
        key={segIdx}
        onMouseEnter={effectiveMode === "hover" ? onPeek : undefined}
        className={effectiveMode === "hover" ? "ruby-hover" : undefined}
      >
        {seg.text}
        {effectiveMode !== "hide" && <rt>{seg.reading}</rt>}
      </ruby>
    ) : (
      <React.Fragment key={segIdx}>{seg.text}</React.Fragment>
    )
  );
}

/**
 * Renders inline **bold**, *italic*, and `code` tokens while preserving
 * furigana (`漢字[かんじ]` and `<ruby>漢字<rt>かんじ</rt></ruby>`) inside them.
 */
function renderInlineRichText(
  line: string,
  effectiveMode: FuriganaMode,
  onPeek?: () => void
) {
  const tokenRe = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <React.Fragment key={keyIdx++}>
          {renderRubySegments(
            line.slice(lastIndex, match.index),
            effectiveMode,
            onPeek
          )}
        </React.Fragment>
      );
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong
          key={keyIdx++}
          className="font-bold text-stone-950 dark:text-white"
        >
          {renderRubySegments(token.slice(2, -2), effectiveMode, onPeek)}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(
        <em key={keyIdx++} className="italic">
          {renderRubySegments(token.slice(1, -1), effectiveMode, onPeek)}
        </em>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={keyIdx++}
          className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-[0.9em] font-mono"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < line.length) {
    parts.push(
      <React.Fragment key={keyIdx++}>
        {renderRubySegments(line.slice(lastIndex), effectiveMode, onPeek)}
      </React.Fragment>
    );
  }

  return parts;
}

const HAS_BLOCK_MARKDOWN_RE = /(^|\n)\s*(#{2,4}\s+|[-*•]\s+)/;
const HAS_INLINE_MARKDOWN_RE = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/;

export const FuriganaText = React.memo(function FuriganaText({
  text,
  mode,
  showFurigana,
  className = "",
  onPeek,
}: FuriganaTextProps) {
  const { furiganaMode: globalMode } = useFurigana();

  if (!text) return null;

  const effectiveMode: FuriganaMode =
    mode ??
    (showFurigana === false
      ? "hide"
      : showFurigana === true
        ? "show"
        : globalMode);

  const lines = text.split("\n");
  const hasBlockMarkdown = HAS_BLOCK_MARKDOWN_RE.test(text);
  const hasInlineMarkdown = HAS_INLINE_MARKDOWN_RE.test(text);

  // Inline path for regular kotoba / single-line or inline-bold text
  if (!hasBlockMarkdown) {
    return (
      <span className={className}>
        {lines.map((line, lineIdx) => (
          <React.Fragment key={lineIdx}>
            {hasInlineMarkdown
              ? renderInlineRichText(line, effectiveMode, onPeek)
              : renderRubySegments(line, effectiveMode, onPeek)}
            {lineIdx < lines.length - 1 && <br />}
          </React.Fragment>
        ))}
      </span>
    );
  }

  // Rich Markdown + Furigana path (safe for any field: Bunpou, notes, examples, meanings)
  return (
    <div className={`space-y-1.5 text-left ${className}`}>
      {lines.map((rawLine, idx) => {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1" />;
        }

        // ### Heading 3
        const h3 = trimmed.match(/^###\s+(.+)$/);
        if (h3) {
          return (
            <h3
              key={idx}
              className="text-base sm:text-lg font-bold tracking-tight text-stone-950 dark:text-stone-50 pt-1"
            >
              {renderInlineRichText(h3[1], effectiveMode, onPeek)}
            </h3>
          );
        }

        // #### Heading 4
        const h4 = trimmed.match(/^####\s+(.+)$/);
        if (h4) {
          return (
            <h4
              key={idx}
              className="text-xs sm:text-sm font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 pt-2"
            >
              {renderInlineRichText(h4[1], effectiveMode, onPeek)}
            </h4>
          );
        }

        // ## Heading 2
        const h2 = trimmed.match(/^##\s+(.+)$/);
        if (h2) {
          return (
            <h2
              key={idx}
              className="text-lg sm:text-xl font-bold tracking-tight text-stone-950 dark:text-stone-50 pt-1"
            >
              {renderInlineRichText(h2[1], effectiveMode, onPeek)}
            </h2>
          );
        }

        // Bullet list (* item or   * nested item or - item)
        const bullet = rawLine.match(/^(\s*)[-*•]\s+(.+)$/);
        if (bullet) {
          const indentSpaces = bullet[1].length;
          const isNested = indentSpaces >= 2;
          return (
            <div
              key={idx}
              className={`flex items-start gap-2 leading-relaxed ${
                isNested ? "pl-5" : "pl-1"
              }`}
            >
              <span
                className={`shrink-0 mt-2 rounded-full ${
                  isNested
                    ? "w-1.5 h-1.5 border border-stone-400 dark:border-stone-500"
                    : "w-1.5 h-1.5 bg-indigo-500 dark:bg-indigo-400"
                }`}
              />
              <div className="min-w-0 flex-1">
                {renderInlineRichText(bullet[2], effectiveMode, onPeek)}
              </div>
            </div>
          );
        }

        // Indented continuation line (e.g. translation line under a bullet example)
        const isIndented = /^\s{2,}\S/.test(rawLine);
        return (
          <p
            key={idx}
            className={`leading-relaxed ${isIndented ? "pl-5 text-stone-700 dark:text-stone-300" : ""}`}
          >
            {renderInlineRichText(trimmed, effectiveMode, onPeek)}
          </p>
        );
      })}
    </div>
  );
});
