"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Tag } from "lucide-react";

export interface ModernSelectOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
}

interface ModernSelectProps {
  options: (string | ModernSelectOption)[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyLabel?: string;
  hideEmptyOption?: boolean;
  direction?: "down" | "up";
  compact?: boolean;
  icon?: React.ReactNode;
  ariaLabel?: string;
}

export function ModernSelect({
  options,
  value,
  onChange,
  placeholder = "Pilih...",
  emptyLabel = "Tidak dipilih",
  hideEmptyOption = false,
  direction = "down",
  compact = false,
  icon,
  ariaLabel,
}: ModernSelectProps) {
  const normalized = options.map((opt) =>
    typeof opt === "string" ? { value: opt, label: opt } : opt
  );
  const selectedOption = normalized.find((o) => o.value === value);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 rounded-xl border text-left transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
          compact ? "px-3 py-1.5 text-xs" : "px-3 py-2 text-sm"
        } ${
          open
            ? "border-indigo-500 bg-white dark:bg-[#18181B]"
            : "border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] hover:border-stone-300 dark:hover:border-stone-700"
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selectedOption ? (
            <>
              {selectedOption.icon ? (
                <span className="shrink-0 flex items-center">
                  {selectedOption.icon}
                </span>
              ) : icon ? (
                icon
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
              )}
              <span className="truncate font-semibold text-stone-900 dark:text-stone-100">
                {selectedOption.label}
              </span>
            </>
          ) : (
            <>
              {icon ?? <Tag className="w-3.5 h-3.5 text-stone-400 shrink-0" />}
              <span className="truncate text-stone-400 dark:text-stone-500">
                {placeholder}
              </span>
            </>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-stone-400 shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          className={`absolute left-0 right-0 z-50 min-w-[180px] rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-xl overflow-hidden ${
            direction === "up" ? "bottom-full mb-1.5" : "top-full mt-1.5"
          }`}
        >
          <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
            {!hideEmptyOption && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors ${
                  value === ""
                    ? "bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
                    : "text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800/70"
                }`}
              >
                <span>{emptyLabel}</span>
                {value === "" && <Check className="w-3.5 h-3.5 text-[var(--accent)]" />}
              </button>
            )}

            {normalized.map((opt) => {
              const isSelected = value === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors ${
                    isSelected
                      ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 font-semibold"
                      : "text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800/70"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {opt.icon ? (
                      <span className="shrink-0 flex items-center">{opt.icon}</span>
                    ) : (
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          isSelected
                            ? "bg-indigo-500"
                            : "bg-stone-300 dark:bg-stone-600"
                        }`}
                      />
                    )}
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
