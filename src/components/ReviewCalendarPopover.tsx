"use client";

import React, { useEffect, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";

interface ReviewCalendarPopoverProps {
  selectedDate: string;
  todayKey: string;
  onSelectDate: (date: string) => void;
}

const WEEKDAYS = [
  { short: "Min", full: "Minggu" },
  { short: "Sen", full: "Senin" },
  { short: "Sel", full: "Selasa" },
  { short: "Rab", full: "Rabu" },
  { short: "Kam", full: "Kamis" },
  { short: "Jum", full: "Jumat" },
  { short: "Sab", full: "Sabtu" },
];

function dateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function ReviewCalendarPopover({
  selectedDate,
  todayKey,
  onSelectDate,
}: ReviewCalendarPopoverProps) {
  const initialMonth = selectedDate.slice(0, 7);
  const [open, setOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(initialMonth);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [completedRequestKey, setCompletedRequestKey] = useState("");
  const requestKey = `${visibleMonth}:${retryCount}`;
  const loading = open && completedRequestKey !== requestKey;

  useEffect(() => {
    if (!open) return;

    const controller = new AbortController();
    const currentRequestKey = `${visibleMonth}:${retryCount}`;
    fetch(`/api/study/calendar?month=${visibleMonth}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Gagal memuat kalender review.");
        }
        return data as { counts?: Record<string, number> };
      })
      .then((data) => {
        setCounts(data.counts ?? {});
        setLoadError(null);
        setCompletedRequestKey(currentRequestKey);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setCounts({});
        setLoadError(
          error instanceof Error ? error.message : "Gagal memuat kalender review."
        );
        setCompletedRequestKey(currentRequestKey);
      });

    return () => controller.abort();
  }, [open, visibleMonth, retryCount]);

  const [yearText, monthText] = visibleMonth.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const firstWeekday = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const weekRows = Array.from({ length: cells.length / 7 }, (_, index) =>
    cells.slice(index * 7, index * 7 + 7)
  );

  const currentMonth = todayKey.slice(0, 7);
  const monthLabel = new Date(year, month - 1, 1).toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric",
  });
  const [selectedYear, selectedMonth, selectedDay] = selectedDate.split("-").map(Number);
  const selectedDateButtonLabel = new Date(
    selectedYear,
    selectedMonth - 1,
    selectedDay
  ).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    ...(selectedYear !== Number(todayKey.slice(0, 4)) ? { year: "numeric" } : {}),
  });
  const isTodaySelected = selectedDate === todayKey;

  function renderDay(day: number | null) {
    if (loading) {
      return (
        <div
          aria-hidden="true"
          className="h-10 w-full animate-pulse rounded-lg bg-[var(--surface-muted)]"
        />
      );
    }
    if (!day) return <div aria-hidden="true" className="h-10" />;

    const key = dateKey(year, month, day);
    const count = counts[key] ?? 0;
    const selected = key === selectedDate;
    const today = key === todayKey;
    const future = key > todayKey;
    const spokenDate = new Date(year, month - 1, day).toLocaleDateString(
      "id-ID",
      { day: "numeric", month: "long", year: "numeric" }
    );

    return (
      <button
        type="button"
        aria-pressed={selected}
        aria-current={today ? "date" : undefined}
        aria-label={`${spokenDate}, ${count} review`}
        disabled={future}
        onClick={() => {
          setOpen(false);
          onSelectDate(key);
        }}
        className={`flex h-10 w-full flex-col items-center justify-center rounded-lg text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-30 ${
          selected
            ? "bg-[var(--accent)] font-semibold text-[var(--accent-fg)]"
            : today
              ? "border border-[var(--accent)] text-[var(--foreground)]"
              : "text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
        }`}
      >
        <span className="leading-none">{day}</span>
        <span
          className={`mt-0.5 min-h-[10px] text-[10px] leading-none tabular-nums ${
            selected ? "text-[var(--accent-fg)]/75" : "text-[var(--muted)]"
          }`}
        >
          {count > 0 ? count : ""}
        </span>
      </button>
    );
  }

  function changeMonth(offset: number) {
    const next = new Date(year, month - 1 + offset, 1);
    setVisibleMonth(
      `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`
    );
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="review-calendar-popover"
        aria-label={`Pilih tanggal: ${isTodaySelected ? "Hari Ini" : selectedDateButtonLabel}`}
        title={isTodaySelected ? "Hari Ini" : selectedDateButtonLabel}
        onClick={() => {
          setVisibleMonth(selectedDate.slice(0, 7));
          setOpen((value) => !value);
        }}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-zinc-800"
      >
        <CalendarDays className="h-3.5 w-3.5 text-stone-500" />
        {isTodaySelected ? "Hari Ini" : selectedDateButtonLabel}
      </button>

      {open && (
        <div
          id="review-calendar-popover"
          role="region"
          aria-label="Kalender aktivitas review"
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
          className="absolute right-0 top-full z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xl"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="text-sm font-semibold capitalize text-[var(--foreground)]">
              {monthLabel}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Bulan sebelumnya"
                disabled={visibleMonth <= "2000-01" || loading}
                onClick={() => changeMonth(-1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--surface-muted)] disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Bulan berikutnya"
                disabled={visibleMonth >= currentMonth || loading}
                onClick={() => changeMonth(1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--surface-muted)] disabled:opacity-35"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Tutup kalender"
                onClick={() => setOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--surface-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {loadError && !loading ? (
            <div role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-800 dark:bg-rose-950/30 dark:text-rose-200">
              <p>{loadError}</p>
              <button
                type="button"
                onClick={() => setRetryCount((value) => value + 1)}
                className="mt-2 font-semibold underline underline-offset-2"
              >
                Coba lagi
              </button>
            </div>
          ) : (
            <table
              aria-label={`Review pada ${monthLabel}`}
              className="w-full table-fixed"
            >
              <thead>
                <tr>
                  {WEEKDAYS.map((weekday) => (
                    <th
                      key={weekday.full}
                      scope="col"
                      className="py-1 text-center text-[10px] font-medium text-[var(--muted)]"
                    >
                      <span title={weekday.full}>{weekday.short}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {weekRows.map((week, rowIndex) => (
                  <tr key={`week-${rowIndex}`}>
                    {week.map((day, colIndex) => (
                      <td key={`${rowIndex}-${colIndex}`} className="p-0.5">
                        {renderDay(day)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
