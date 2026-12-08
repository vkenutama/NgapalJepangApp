"use client";

import React, { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

const CIRCLED_NUMS = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
const CIRCLED_RE = /[①②③④⑤⑥⑦⑧⑨⑩]/;

interface StructuredFieldEditorProps {
  kind: "meaning" | "example";
  value: string;
  onChange: (nextValue: string) => void;
}

function splitMeanings(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [""];

  // Separate inline (Nuansa: ...) onto its own line before splitting
  const withNewlines = trimmed
    .replace(/\s*(\(Nuansa:[^)]*\))/gi, "\n$1")
    .replace(/\s*([①②③④⑤⑥⑦⑧⑨⑩])/g, "\n$1")
    .trim();

  const lines = withNewlines
    .split("\n")
    .map((l) => l.trim().replace(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*/, ""))
    .filter(Boolean);

  return lines.length > 0 ? lines : [""];
}

function joinMeanings(items: string[]): string {
  const cleaned = items.map((s) => s.trim()).filter(Boolean);
  if (cleaned.length === 0) return "";

  const regular = cleaned.filter(
    (s) => !/^(\()?nuansa:/i.test(s)
  );
  const nuances = cleaned.filter((s) => /^(\()?nuansa:/i.test(s));

  const formattedRegular =
    regular.length > 1
      ? regular.map((s, i) => `${CIRCLED_NUMS[i] ?? `${i + 1}.`} ${s}`)
      : regular;

  return [...formattedRegular, ...nuances].join("\n");
}

function splitExamples(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [""];

  let blocks: string[];
  if (CIRCLED_RE.test(trimmed)) {
    blocks = trimmed
      .replace(/\s*([①②③④⑤⑥⑦⑧⑨⑩])/g, "\n\n$1")
      .split(/\n{2,}/)
      .map((b) => b.trim().replace(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*/, ""))
      .filter(Boolean);
  } else {
    blocks = trimmed
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);
  }

  return blocks.length > 0 ? blocks : [""];
}

function joinExamples(items: string[]): string {
  const cleaned = items.map((s) => s.trim()).filter(Boolean);
  if (cleaned.length === 0) return "";
  if (cleaned.length === 1) return cleaned[0];
  return cleaned
    .map((s, i) => `${CIRCLED_NUMS[i] ?? `${i + 1}.`} ${s}`)
    .join("\n\n");
}

function AutoGrowTextarea({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="flex-1 min-w-0 w-full bg-transparent text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none resize-none overflow-hidden leading-relaxed"
    />
  );
}

/**
 * Splits multi-entry Japanese meanings or context examples into individual,
 * easy-to-read cards while preserving newline / ①② formatting on save.
 */
export function StructuredFieldEditor({
  kind,
  value,
  onChange,
}: StructuredFieldEditorProps) {
  const [rawMode, setRawMode] = useState(false);
  const [localItems, setLocalItems] = useState<string[]>(() =>
    kind === "meaning" ? splitMeanings(value) : splitExamples(value)
  );

  function syncOut(nextItems: string[]) {
    setLocalItems(nextItems);
    onChange(kind === "meaning" ? joinMeanings(nextItems) : joinExamples(nextItems));
  }

  function updateItem(idx: number, nextText: string) {
    const next = localItems.map((item, i) => (i === idx ? nextText : item));
    syncOut(next);
  }

  function removeItem(idx: number) {
    const next = localItems.filter((_, i) => i !== idx);
    syncOut(next.length > 0 ? next : [""]);
  }

  function addItem() {
    setLocalItems((prev) => [...prev, ""]);
  }

  function toggleRawMode() {
    if (rawMode) {
      setLocalItems(
        kind === "meaning" ? splitMeanings(value) : splitExamples(value)
      );
    }
    setRawMode((v) => !v);
  }

  return (
    <div className="space-y-2">
      {rawMode ? (
        <textarea
          rows={kind === "example" ? 5 : 3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      ) : (
        <div className="space-y-2">
          {localItems.map((item, idx) => {
            const isNuance =
              kind === "meaning" && /^(\()?nuansa:/i.test(item.trim());
            const badge = isNuance
              ? "Nuansa"
              : CIRCLED_NUMS[idx] ?? `#${idx + 1}`;

            return (
              <div
                key={idx}
                className="flex items-start gap-2 rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-stone-900/50 p-2"
              >
                <span
                  className={`shrink-0 mt-1 px-1.5 py-0.5 rounded-md text-[11px] font-bold ${
                    isNuance
                      ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                      : "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
                  }`}
                >
                  {badge}
                </span>

                <AutoGrowTextarea
                  value={item}
                  onChange={(next) => updateItem(idx, next)}
                  placeholder={
                    kind === "meaning"
                      ? "Tulis satu arti..."
                      : "Baris 1: Kalimat Jepang\nBaris 2: Terjemahan Indonesia"
                  }
                />

                {localItems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeItem(idx)}
                    title="Hapus baris ini"
                    aria-label="Hapus baris ini"
                    className="shrink-0 p-1 rounded-lg text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-stone-200/70 dark:hover:bg-stone-800 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between">
        {!rawMode ? (
          <button
            type="button"
            onClick={addItem}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
          >
            <Plus className="w-3 h-3" />
            {kind === "meaning" ? "Tambah Arti" : "Tambah Contoh Kalimat"}
          </button>
        ) : (
          <span />
        )}

        <button
          type="button"
          onClick={toggleRawMode}
          className="text-[11px] text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 underline-offset-2 hover:underline"
        >
          {rawMode ? "Mode Per-Item" : "Mode Teks Mentah"}
        </button>
      </div>
    </div>
  );
}
