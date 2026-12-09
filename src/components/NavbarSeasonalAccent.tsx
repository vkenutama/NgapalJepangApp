"use client";

import React, { useEffect, useRef } from "react";
import type { SeasonalTheme } from "@/components/ThemeProvider";

interface NavbarSeasonalAccentProps {
  seasonalTheme: SeasonalTheme;
  layer?: "back" | "front";
  performanceMode?: boolean;
}

interface SwingingCharmProps {
  className: string;
  children: React.ReactNode;
}

function SwingingCharm({ className, children }: SwingingCharmProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const angleRef = useRef(0);
  const velRef = useRef(0);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const baseAngleRef = useRef(0);
  const lastTRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  function applyTransform(deg: number) {
    if (containerRef.current) {
      containerRef.current.style.transform = `rotate(${deg.toFixed(2)}deg)`;
    }
  }

  function stopAnim() {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }

  function startPendulumSpring() {
    stopAnim();
    let prevTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.032, (now - prevTime) / 1000);
      prevTime = now;

      // Underdamped pendulum spring: natural back-and-forth swing
      const stiffness = 175;
      const damping = 4.2;
      const acc = -stiffness * angleRef.current - damping * velRef.current;
      velRef.current += acc * dt;
      angleRef.current += velRef.current * dt;

      if (
        Math.abs(angleRef.current) < 0.08 &&
        Math.abs(velRef.current) < 0.35
      ) {
        angleRef.current = 0;
        velRef.current = 0;
        applyTransform(0);
        rafRef.current = null;
        return;
      }

      applyTransform(angleRef.current);
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    stopAnim();
    draggingRef.current = true;
    startXRef.current = e.clientX;
    baseAngleRef.current = angleRef.current;
    lastTRef.current = performance.now();
    velRef.current = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    const now = performance.now();
    const dxTotal = e.clientX - startXRef.current;
    // Pulling right tilts bottom right -> negative CSS rotation around top-center
    const raw = baseAngleRef.current - dxTotal * 0.65;
    // Soft rubber-band clamp around +-44 deg
    const maxDeg = 44;
    const clamped =
      Math.abs(raw) <= maxDeg
        ? raw
        : Math.sign(raw) * (maxDeg + (Math.abs(raw) - maxDeg) * 0.25);

    const dt = Math.max(4, now - lastTRef.current) / 1000;
    const dAngle = clamped - angleRef.current;
    velRef.current = Math.max(-320, Math.min(320, dAngle / dt));

    angleRef.current = clamped;
    lastTRef.current = now;
    applyTransform(clamped);
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    startPendulumSpring();
  }

  function handlePointerEnter(e: React.PointerEvent<HTMLDivElement>) {
    if (draggingRef.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (document.documentElement.classList.contains("perf-mode")) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dir = e.clientX < rect.left + rect.width / 2 ? -1 : 1;
    velRef.current += dir * 85;
    if (rafRef.current === null) {
      startPendulumSpring();
    }
  }

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerEnter={handlePointerEnter}
      style={{
        transform: "rotate(0deg)",
        transformOrigin: "top center",
      }}
      className={`${className} pointer-events-auto cursor-grab active:cursor-grabbing select-none touch-none`}
    >
      {children}
    </div>
  );
}

const CHRISTMAS_BULBS = [
  { left: "0.4%", top: "62%", color: "#fb923c", delay: "0.2s" },
  { left: "0.2%", top: "36%", color: "#ef4444", delay: "0.9s" },
  { left: "1.5%", top: "14%", color: "#4ade80", delay: "0.4s" },
  { left: "6%", top: "4%", color: "#60a5fa", delay: "0.1s" },
  { left: "13%", top: "9%", color: "#fb923c", delay: "0.7s" },
  { left: "21%", top: "3%", color: "#ef4444", delay: "1.2s" },
  { left: "29%", top: "8%", color: "#4ade80", delay: "0.5s" },
  { left: "37%", top: "3%", color: "#60a5fa", delay: "1.0s" },
  { left: "45%", top: "9%", color: "#fb923c", delay: "0.3s" },
  { left: "53%", top: "3%", color: "#ef4444", delay: "0.8s" },
  { left: "61%", top: "8%", color: "#4ade80", delay: "1.4s" },
  { left: "69%", top: "3%", color: "#60a5fa", delay: "0.6s" },
  { left: "77%", top: "9%", color: "#fb923c", delay: "1.1s" },
  { left: "85%", top: "3%", color: "#ef4444", delay: "0.2s" },
  { left: "93%", top: "8%", color: "#4ade80", delay: "0.9s" },
  { left: "98.5%", top: "16%", color: "#ef4444", delay: "0.5s" },
  { left: "99.6%", top: "40%", color: "#4ade80", delay: "1.0s" },
  { left: "99.4%", top: "64%", color: "#60a5fa", delay: "0.3s" },
];

const SAKURA_BLOOMS = [
  { left: "0.6%", top: "54%", color: "#f9a8d4", size: 7, delay: "0.3s" },
  { left: "1.4%", top: "18%", color: "#fbcfe8", size: 8, delay: "0.8s" },
  { left: "8%", top: "5%", color: "#f472b6", size: 7, delay: "0.1s" },
  { left: "20%", top: "8%", color: "#fbcfe8", size: 6, delay: "1.1s" },
  { left: "33%", top: "4%", color: "#f9a8d4", size: 8, delay: "0.5s" },
  { left: "46%", top: "8%", color: "#fbcfe8", size: 6, delay: "0.9s" },
  { left: "59%", top: "4%", color: "#f9a8d4", size: 7, delay: "0.2s" },
  { left: "72%", top: "8%", color: "#f472b6", size: 6, delay: "1.2s" },
  { left: "85%", top: "4%", color: "#fbcfe8", size: 8, delay: "0.6s" },
  { left: "94%", top: "8%", color: "#f9a8d4", size: 7, delay: "0.4s" },
  { left: "98.6%", top: "20%", color: "#f9a8d4", size: 8, delay: "0.7s" },
  { left: "99.3%", top: "56%", color: "#fbcfe8", size: 7, delay: "1.3s" },
];

// Front passes (top -> bottom across the front of the capsule)
const FRONT_COIL_PATHS =
  "M 174 7 C 181 24, 183 46, 177 63 M 188 7 C 195 24, 197 46, 191 63 M 202 7 C 209 24, 211 46, 205 63 " +
  "M 868 7 C 874 24, 876 46, 871 63 M 881 7 C 887 24, 889 46, 884 63 M 894 7 C 900 24, 902 46, 897 63 " +
  "M 940 7 C 945 24, 947 46, 942 63 M 951 7 C 956 24, 958 46, 953 63";

// Back return passes (bottom -> top behind the capsule) + organic zig-zag cord connecting the 3 clusters behind the navbar
const BACK_COIL_PATHS =
  "M 177 63 C 175 44, 181 22, 188 7 M 191 63 C 189 44, 195 22, 202 7 " +
  "M 205 63 Q 275 12, 360 48 T 510 18 T 665 50 T 795 16 Q 838 34, 868 7 " +
  "M 871 63 C 869 44, 875 22, 881 7 M 884 63 C 882 44, 888 22, 894 7 " +
  "M 897 63 Q 912 20, 924 44 Q 932 24, 940 7 " +
  "M 942 63 C 940 44, 946 22, 951 7";

export function NavbarSeasonalAccent({
  seasonalTheme,
  layer = "front",
  performanceMode = false,
}: NavbarSeasonalAccentProps) {
  if (seasonalTheme !== "christmas") return null;

  if (layer === "back") {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-1.5 -top-2 -bottom-1.5 z-[1]"
      >
        <svg
          viewBox="0 0 1000 72"
          preserveAspectRatio="none"
          className="w-full h-full opacity-35"
          fill="none"
        >
          <path
            d={BACK_COIL_PATHS}
            stroke="rgba(251, 191, 36, 0.7)"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -inset-x-1.5 -top-2 -bottom-1.5 z-20"
    >
      <svg
        viewBox="0 0 1000 72"
        preserveAspectRatio="none"
        className="w-full h-full"
        fill="none"
      >
        {/* Outer fairy-light wire */}
        <path
          d="M 4 50 C 3 22, 14 7, 40 7 Q 95 2, 150 7 T 270 7 T 390 7 T 510 7 T 630 7 T 750 7 T 870 7 T 960 7 C 986 7, 997 22, 996 50"
          stroke="rgba(226, 232, 240, 0.35)"
          strokeWidth="1"
        />
        <path
          d="M 7 42 C 7 18, 20 9, 55 8 Q 115 11, 180 6 T 310 8 T 440 6 T 570 8 T 700 6 T 830 8 T 945 7 C 980 8, 993 18, 993 42"
          stroke="rgba(148, 163, 184, 0.25)"
          strokeWidth="0.8"
        />
        {/* Front coil passes */}
        <path
          d={FRONT_COIL_PATHS}
          stroke="rgba(251, 191, 36, 0.6)"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>

      {/* Glowing fairy-light bulbs */}
      {CHRISTMAS_BULBS.map((b, i) => (
        <span
          key={i}
          style={{
            left: b.left,
            top: b.top,
            backgroundColor: b.color,
            boxShadow: performanceMode ? undefined : `0 0 6px 1px ${b.color}`,
            animationDelay: performanceMode ? undefined : b.delay,
          }}
          className={`${performanceMode ? "" : "seasonal-bulb "}absolute w-1.5 h-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full`}
        />
      ))}

      {/* Cluster 1 ornament: Cute Gingerbread Man */}
      <SwingingCharm className="hidden md:block absolute left-[18.1%] -bottom-4">
        <svg
          viewBox="0 0 22 26"
          className="w-6 h-7 drop-shadow-sm"
          fill="none"
        >
          <line x1="11" y1="0" x2="11" y2="4" stroke="#fcd34d" strokeWidth="1.1" />
          <circle cx="11" cy="8" r="4" fill="#b45309" />
          <path
            d="M5 13 C5 11.5, 17 11.5, 17 13 L19 15.5 C19.5 16.5, 18 17.5, 17 16.5 L15 15 L15.5 23 C15.5 24.5, 12.5 24.5, 12.5 23 L12 19 L10 19 L9.5 23 C9.5 24.5, 6.5 24.5, 6.5 23 L7 15 L5 16.5 C4 17.5, 2.5 16.5, 3 15.5 Z"
            fill="#b45309"
          />
          <circle cx="9.6" cy="7.5" r="0.7" fill="#fef3c7" />
          <circle cx="12.4" cy="7.5" r="0.7" fill="#fef3c7" />
          <path d="M9.5 9.5 Q11 10.6 12.5 9.5" stroke="#fef3c7" strokeWidth="0.9" strokeLinecap="round" />
          <circle cx="11" cy="14" r="0.9" fill="#f43f5e" />
          <circle cx="11" cy="16.8" r="0.9" fill="#34d399" />
        </svg>
      </SwingingCharm>

      {/* Cluster 2 ornament: Cute Snowman with Red Scarf */}
      <SwingingCharm className="hidden md:block absolute left-[87.5%] -bottom-4">
        <svg
          viewBox="0 0 22 26"
          className="w-6 h-7 drop-shadow-sm"
          fill="none"
        >
          <line x1="11" y1="0" x2="11" y2="4" stroke="#fcd34d" strokeWidth="1.1" />
          <circle cx="11" cy="18.5" r="5" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="0.7" />
          <circle cx="11" cy="10" r="3.8" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="0.7" />
          <rect x="7.8" y="13" width="6.4" height="2" rx="1" fill="#e11d48" />
          <path d="M12.5 14.5 L14 18.5 L12.2 18.5 L11.5 14.5 Z" fill="#be123c" />
          <circle cx="9.7" cy="9.3" r="0.65" fill="#1e293b" />
          <circle cx="12.3" cy="9.3" r="0.65" fill="#1e293b" />
          <path d="M11 10.2 L13.8 10.7 L11 11.2 Z" fill="#f97316" />
          <circle cx="11" cy="17.5" r="0.6" fill="#1e293b" />
          <circle cx="11" cy="20" r="0.6" fill="#1e293b" />
        </svg>
      </SwingingCharm>

      {/* Cluster 3 ornament: Mini Gift Box */}
      <SwingingCharm className="hidden md:block absolute left-[94%] -bottom-3">
        <svg
          viewBox="0 0 24 24"
          className="w-5 h-5 drop-shadow-sm"
          fill="none"
        >
          <rect x="4" y="9" width="16" height="12" rx="2" fill="#e11d48" />
          <rect x="3" y="7" width="18" height="3.5" rx="1" fill="#fb7185" />
          <rect x="10.5" y="7" width="3" height="14" fill="#fde047" />
          <path d="M12 7 C9 3.5 6 5 8 7 Z M12 7 C15 3.5 18 5 16 7 Z" fill="#fde047" />
        </svg>
      </SwingingCharm>

      {/* 4-point golden sparkles */}
      <svg
        viewBox="0 0 16 16"
        className={`${performanceMode ? "" : "seasonal-twinkle "}absolute left-0.5 top-1 w-3.5 h-3.5`}
        fill="#fcd34d"
      >
        <path d="M8 0 L9.6 6.4 L16 8 L9.6 9.6 L8 16 L6.4 9.6 L0 8 L6.4 6.4 Z" />
      </svg>
      <svg
        viewBox="0 0 16 16"
        style={performanceMode ? undefined : { animationDelay: "1.1s" }}
        className={`${performanceMode ? "" : "seasonal-twinkle "}absolute right-4 -top-0.5 w-3.5 h-3.5`}
        fill="#fcd34d"
      >
        <path d="M8 0 L9.6 6.4 L16 8 L9.6 9.6 L8 16 L6.4 9.6 L0 8 L6.4 6.4 Z" />
      </svg>
    </div>
  );
}
