"use client";

import { useEffect, useRef, useState } from "react";

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  suffix?: string;
  durationMs?: number;
  locale?: string;
}

function formatNumber(value: number, decimals: number, locale?: string): string {
  if (locale) {
    return value.toLocaleString(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  return decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
}

export function AnimatedNumber({
  value,
  decimals = 0,
  suffix = "",
  durationMs = 700,
  locale,
}: AnimatedNumberProps) {
  const [displayValue, setDisplayValue] = useState(0);
  const currentValueRef = useRef(0);
  const safeValue = Number.isFinite(value) ? value : 0;
  const precision = 10 ** decimals;

  useEffect(() => {
    const startValue = currentValueRef.current;
    if (startValue === safeValue) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      currentValueRef.current = safeValue;
      setDisplayValue(safeValue);
      return;
    }

    let frameId = 0;
    let startTime: number | null = null;
    const tick = (now: number) => {
      if (startTime === null) startTime = now;
      const progress = Math.min((now - startTime) / durationMs, 1);
      const easedProgress = 1 - (1 - progress) ** 3;
      const rollingProgress =
        easedProgress + Math.random() * (1 - easedProgress) * 0.25;
      const nextValue =
        Math.round(
          (startValue + (safeValue - startValue) * rollingProgress) * precision
        ) / precision;
      const monotonicValue =
        safeValue >= startValue
          ? Math.min(safeValue, Math.max(currentValueRef.current, nextValue))
          : Math.max(safeValue, Math.min(currentValueRef.current, nextValue));

      currentValueRef.current = monotonicValue;
      setDisplayValue(monotonicValue);

      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      } else {
        currentValueRef.current = safeValue;
        setDisplayValue(safeValue);
      }
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [durationMs, precision, safeValue]);

  const finalText = `${formatNumber(safeValue, decimals, locale)}${suffix}`;
  const displayText = `${formatNumber(displayValue, decimals, locale)}${suffix}`;

  return (
    <span>
      <span aria-hidden="true">{displayText}</span>
      <span className="sr-only">{finalText}</span>
    </span>
  );
}
