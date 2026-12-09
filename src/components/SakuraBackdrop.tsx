"use client";

import React from "react";
import { useTheme } from "@/components/ThemeProvider";

/* ───────────────────────── Deterministic helpers ─────────────────────────
 * Everything is generated from a seeded PRNG at module level so server and
 * client render identical markup (no hydration mismatch).
 */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const f = (n: number) => Number(n.toFixed(2));

interface FlakeConfig {
  left: string;
  size: number;
  duration: string;
  delay: string;
  opacity: number;
  drift: number;
  rotateStart: number;
  kind: number;
}

function buildFalling(
  count: number,
  seed: number,
  sizeMin: number,
  sizeMax: number,
  opMin: number,
  opMax: number
): FlakeConfig[] {
  const rnd = seeded(seed);
  return Array.from({ length: count }, (_, i) => {
    const slot = (i + 0.5) / count;
    return {
      left: `${f(slot * 100 + (rnd() - 0.5) * (100 / count))}%`,
      size: f(sizeMin + rnd() * (sizeMax - sizeMin)),
      duration: `${f(15 + rnd() * 12)}s`,
      delay: `-${f(rnd() * 26)}s`,
      opacity: f(opMin + rnd() * (opMax - opMin)),
      drift: Math.round((rnd() > 0.5 ? 1 : -1) * (16 + rnd() * 20)),
      rotateStart: Math.round(rnd() * 160),
      kind: i % 3,
    };
  });
}

const PETALS = buildFalling(8, 4242, 9, 17, 0.2, 0.38);
const FLAKES = buildFalling(12, 9137, 7, 15, 0.3, 0.6);

interface StarConfig {
  x: number;
  y: number;
  r: number;
  delay: string;
  duration: string;
}

const STARS: StarConfig[] = (() => {
  const rnd = seeded(777);
  return Array.from({ length: 34 }, () => ({
    x: f(rnd() * 100),
    y: f(rnd() * 100),
    r: f(1 + rnd() * 1.8),
    delay: `-${f(rnd() * 6)}s`,
    duration: `${f(2.6 + rnd() * 3.4)}s`,
  }));
})();

/* String-lights garland (catenary segments across the top) */
const GARLAND_SEG = 240;
const GARLAND_SEGMENTS = 6;
const GARLAND_PATH = (() => {
  let d = "M0 6";
  for (let i = 0; i < GARLAND_SEGMENTS; i++) {
    const x0 = i * GARLAND_SEG;
    d += ` Q ${x0 + GARLAND_SEG / 2} 56 ${x0 + GARLAND_SEG} 6`;
  }
  return d;
})();
const BULB_COLORS = [
  "fill-rose-400",
  "fill-amber-300",
  "fill-emerald-400",
  "fill-sky-300",
];
const GARLAND_BULBS = (() => {
  const bulbs: { x: number; y: number; color: string; delay: string }[] = [];
  let idx = 0;
  for (let i = 0; i < GARLAND_SEGMENTS; i++) {
    const x0 = i * GARLAND_SEG;
    for (const t of [0.14, 0.38, 0.62, 0.86]) {
      const x =
        (1 - t) * (1 - t) * x0 +
        2 * (1 - t) * t * (x0 + GARLAND_SEG / 2) +
        t * t * (x0 + GARLAND_SEG);
      const y = (1 - t) * (1 - t) * 6 + 2 * (1 - t) * t * 56 + t * t * 6;
      bulbs.push({
        x: f(x),
        y: f(y + 5),
        color: BULB_COLORS[idx % BULB_COLORS.length],
        delay: `-${f((idx * 0.37) % 2.4)}s`,
      });
      idx++;
    }
  }
  return bulbs;
})();

/* Small pine forest silhouettes for the Christmas scene */
interface PineConfig {
  x: number;
  h: number;
  w: number;
}
const FOREST: PineConfig[] = (() => {
  const rnd = seeded(31);
  const pines: PineConfig[] = [];
  for (let x = 20; x < 1440; x += 38 + Math.round(rnd() * 34)) {
    // keep centre clear for the hero tree
    if (x > 560 && x < 880) continue;
    pines.push({
      x,
      h: Math.round(58 + rnd() * 62),
      w: Math.round(26 + rnd() * 20),
    });
  }
  return pines;
})();

/* Christmas tree light positions (x, y, colour) */
const TREE_LIGHTS: { x: number; y: number; color: string }[] = [
  { x: 720, y: 150, color: "fill-amber-300" },
  { x: 700, y: 188, color: "fill-rose-400" },
  { x: 738, y: 204, color: "fill-sky-300" },
  { x: 684, y: 236, color: "fill-amber-300" },
  { x: 722, y: 252, color: "fill-emerald-300" },
  { x: 758, y: 240, color: "fill-rose-400" },
  { x: 668, y: 290, color: "fill-sky-300" },
  { x: 706, y: 306, color: "fill-rose-400" },
  { x: 746, y: 296, color: "fill-amber-300" },
  { x: 782, y: 318, color: "fill-emerald-300" },
  { x: 654, y: 338, color: "fill-amber-300" },
  { x: 694, y: 352, color: "fill-sky-300" },
  { x: 738, y: 346, color: "fill-rose-400" },
  { x: 786, y: 354, color: "fill-sky-300" },
];

function fallingStyle(p: FlakeConfig, size: number): React.CSSProperties {
  return {
    left: p.left,
    width: `${size}px`,
    height: `${size}px`,
    opacity: p.opacity,
    animationDuration: p.duration,
    animationDelay: p.delay,
    "--sakura-drift": `${p.drift}px`,
    "--sakura-rot": `${p.rotateStart}deg`,
  } as React.CSSProperties;
}

/* ───────────────────────────── Sakura (Dusk) ───────────────────────────── */
function SakuraScene({ performanceMode }: { performanceMode: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="sakura-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden select-none opacity-60 dark:opacity-55"
    >
      {/* Twilight sky wash */}
      <div className="absolute inset-x-0 top-0 h-[55vh] bg-gradient-to-b from-[#95a4e2]/12 via-[#f2b5c7]/8 to-transparent dark:from-[#95a4e2]/10 dark:via-[#f2b5c7]/6" />

      {/* Moon with radial halo (no blur filter cost) */}
      <div className="absolute top-[7%] right-[10%]">
        <div
          className="absolute -inset-12 rounded-full pointer-events-none"
          style={{
            background:
              "radial-gradient(circle, rgba(246,215,195,0.42) 0%, rgba(246,215,195,0) 70%)",
          }}
        />
        <div className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-[#fff1e0] to-[#f7cfae] dark:from-[#f4f1ff] dark:to-[#c9d3ff] opacity-70 dark:opacity-55 shadow-[0_0_24px_rgba(247,207,174,0.35)] dark:shadow-[0_0_26px_rgba(201,211,255,0.28)]" />
      </div>

      {/* Lightweight static clouds */}
      {[
        { top: "13%", left: "16%", w: 300, h: 36, o: 0.45 },
        { top: "24%", left: "58%", w: 220, h: 28, o: 0.35 },
        { top: "8%", left: "40%", w: 180, h: 22, o: 0.3 },
      ].map((c, i) => (
        <div
          key={i}
          className="absolute rounded-full"
          style={{
            top: c.top,
            left: c.left,
            width: c.w,
            height: c.h,
            opacity: c.o,
            background:
              "radial-gradient(ellipse at center, rgba(255,255,255,0.65) 0%, rgba(255,255,255,0) 72%)",
          }}
        />
      ))}

      {/* Blossoming branch (top-left) */}
      <svg
        viewBox="0 0 440 280"
        className="absolute top-0 left-0 w-[min(52vw,440px)] h-auto opacity-80 dark:opacity-60"
      >
        <defs>
          <g id="sk-blossom">
            {[0, 72, 144, 216, 288].map((a) => (
              <ellipse
                key={a}
                cx="0"
                cy="-7"
                rx="4.6"
                ry="6.4"
                transform={`rotate(${a})`}
                fill="currentColor"
              />
            ))}
            <circle r="2.4" className="fill-[#fbe08a]" />
          </g>
        </defs>
        <g
          fill="none"
          strokeLinecap="round"
          className="text-[#8a6470] dark:text-[#b996a3]"
          stroke="currentColor"
          opacity="0.5"
        >
          <path d="M -10 40 C 90 36 150 78 214 96 S 330 140 396 132" strokeWidth="7" />
          <path d="M 120 60 C 134 20 168 8 208 14" strokeWidth="4" />
          <path d="M 214 96 C 236 62 282 50 330 62" strokeWidth="4" />
          <path d="M 270 118 C 276 154 262 192 232 218" strokeWidth="3.4" />
          <path d="M 60 44 C 50 80 56 114 82 146" strokeWidth="3" />
        </g>
        <g className="text-[#f0a5bb] dark:text-[#f2b5c7]" opacity="0.9">
          {[
            [208, 14, 1.15],
            [168, 12, 0.85],
            [140, 36, 1],
            [100, 62, 0.8],
            [330, 62, 1.1],
            [290, 56, 0.8],
            [240, 90, 1.2],
            [180, 84, 0.9],
            [232, 218, 1],
            [264, 196, 0.8],
            [82, 146, 0.95],
            [58, 110, 0.75],
            [396, 132, 1.1],
            [352, 128, 0.85],
            [310, 112, 0.9],
            [30, 40, 0.8],
          ].map(([x, y, s], i) => (
            <use
              key={i}
              href="#sk-blossom"
              transform={`translate(${x} ${y}) scale(${s}) rotate(${i * 23})`}
            />
          ))}
        </g>
      </svg>

      {/* Hanging paper lanterns (top-right) */}
      <svg
        viewBox="0 0 220 220"
        className="absolute top-0 right-[3%] w-[min(30vw,190px)] h-auto opacity-85 dark:opacity-70"
      >
        <defs>
          <radialGradient id="sk-lantern" cx="50%" cy="45%" r="60%">
            <stop offset="0%" stopColor="#ffd9a0" />
            <stop offset="100%" stopColor="#e5566d" />
          </radialGradient>
        </defs>
        {[
          { x: 48, len: 70, s: 0.9, d: "0s" },
          { x: 118, len: 118, s: 1.15, d: "-2s" },
          { x: 176, len: 54, s: 0.75, d: "-4s" },
        ].map((l, i) => (
          <g
            key={i}
            className={performanceMode ? undefined : "seasonal-sway"}
            style={
              performanceMode
                ? undefined
                : { animationDelay: l.d, animationDuration: `${6 + i}s` }
            }
          >
            <line
              x1={l.x}
              y1="0"
              x2={l.x}
              y2={l.len}
              stroke="#8a6470"
              strokeWidth="1.4"
              opacity="0.55"
            />
            <g transform={`translate(${l.x} ${l.len}) scale(${l.s})`}>
              <ellipse
                cx="0"
                cy="20"
                rx="30"
                ry="34"
                fill="#ff9aa8"
                opacity="0.25"
                className={performanceMode ? undefined : "seasonal-glow"}
              />
              <rect x="-9" y="0" width="18" height="5" rx="2" fill="#5a3a44" />
              <ellipse cx="0" cy="22" rx="20" ry="22" fill="url(#sk-lantern)" />
              <path
                d="M -18 14 Q 0 20 18 14 M -20 22 Q 0 28 20 22 M -18 30 Q 0 36 18 30"
                stroke="#a43a52"
                strokeWidth="1"
                fill="none"
                opacity="0.55"
              />
              <rect x="-9" y="42" width="18" height="5" rx="2" fill="#5a3a44" />
              <line x1="0" y1="47" x2="0" y2="58" stroke="#f0b04a" strokeWidth="1.6" />
              <circle cx="0" cy="60" r="2.6" fill="#f0b04a" />
            </g>
          </g>
        ))}
      </svg>

      {/* Landscape: Fuji, hills, blossom trees, torii */}
      <div className="absolute inset-x-0 bottom-0 h-[46vh] min-h-[280px] max-h-[460px]">
        <div
          className="absolute left-1/2 bottom-[22%] -translate-x-1/2 w-[560px] h-[260px] rounded-full opacity-55 dark:opacity-40"
          style={{
            background:
              "radial-gradient(circle, rgba(149,164,226,0.22) 0%, rgba(242,181,199,0.14) 48%, transparent 72%)",
          }}
        />

        <svg
          viewBox="0 0 1440 420"
          preserveAspectRatio="xMidYMax slice"
          className="w-full h-full"
        >
          <defs>
            <linearGradient id="sk-fuji" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.3" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
            </linearGradient>
            <linearGradient id="sk-hill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.2" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="sk-torii" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.32" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.04" />
            </linearGradient>
          </defs>

          {/* Mount Fuji (distant) */}
          <path
            d="M 820 352 Q 960 336 1030 244 Q 1062 198 1100 186 Q 1138 198 1170 244 Q 1240 336 1400 352 L 1400 420 L 820 420 Z"
            fill="url(#sk-fuji)"
            className="text-[#7f8cc0] dark:text-[#8996d6]"
          />
          <path
            d="M 1030 244 Q 1062 198 1100 186 Q 1138 198 1170 244 Q 1148 232 1134 248 Q 1118 228 1102 250 Q 1084 230 1066 250 Q 1050 234 1030 244 Z"
            className="fill-white/70 dark:fill-[#e6ebff]/40"
          />

          {/* Far hills */}
          <path
            d="M0 338 Q 220 292 470 332 T 940 322 T 1440 330 L 1440 420 L 0 420 Z"
            fill="url(#sk-hill)"
            className="text-[#9aa4cf] dark:text-[#6f7cb8]"
          />

          {/* Sakura tree crowns (left & right) */}
          <g className="text-[#f0a5bb] dark:text-[#e79ab0]" fill="currentColor">
            <rect x="196" y="318" width="9" height="46" rx="3" opacity="0.28" className="text-[#6b4a56]" />
            <circle cx="200" cy="304" r="34" opacity="0.2" />
            <circle cx="172" cy="322" r="26" opacity="0.17" />
            <circle cx="232" cy="322" r="28" opacity="0.17" />
            <circle cx="208" cy="280" r="22" opacity="0.18" />

            <rect x="1290" y="324" width="8" height="40" rx="3" opacity="0.28" className="text-[#6b4a56]" />
            <circle cx="1294" cy="312" r="30" opacity="0.2" />
            <circle cx="1268" cy="328" r="22" opacity="0.17" />
            <circle cx="1322" cy="328" r="24" opacity="0.17" />
          </g>

          {/* Near misty ground */}
          <path
            d="M0 350 Q 360 308 720 342 T 1440 332 L 1440 420 L 0 420 Z"
            fill="url(#sk-hill)"
            className="text-[#7e89ad] dark:text-[#637099]"
          />

          {/* Torii gate */}
          <g fill="url(#sk-torii)" className="text-[#c8445f] dark:text-[#e57a95]">
            <path d="M 540 140 Q 720 160 900 140 L 886 162 Q 720 178 554 162 Z" />
            <path d="M 570 166 Q 720 178 870 166 L 866 178 Q 720 188 574 178 Z" />
            <rect x="592" y="214" width="256" height="14" rx="3" />
            <rect x="710" y="176" width="20" height="39" rx="2" />
            <path d="M 630 175 L 650 175 L 641 394 L 620 394 Z" />
            <path d="M 790 175 L 810 175 L 820 394 L 799 394 Z" />
            <rect x="612" y="384" width="36" height="14" rx="3" />
            <rect x="792" y="384" width="36" height="14" rx="3" />
          </g>
        </svg>

        <div
          className="absolute inset-x-0 bottom-0 h-20"
          style={{
            background:
              "linear-gradient(to top, var(--background) 10%, transparent 100%)",
          }}
        />
      </div>

      {/* Falling petals & blossoms */}
      {!performanceMode &&
        PETALS.map((p, idx) => (
          <span
            key={idx}
            className="sakura-petal absolute -top-8"
            style={fallingStyle(p, p.size)}
          >
            {p.kind === 0 ? (
              <svg
                viewBox="-12 -12 24 24"
                className="w-full h-full text-[#f0a5bb] dark:text-[#f2b5c7]"
              >
                {[0, 72, 144, 216, 288].map((a) => (
                  <ellipse
                    key={a}
                    cx="0"
                    cy="-5.6"
                    rx="3.7"
                    ry="5.2"
                    transform={`rotate(${a})`}
                    fill="currentColor"
                  />
                ))}
                <circle r="2" className="fill-[#fbe08a]" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                className="w-full h-full text-[#e79ab0] dark:text-[#f2b5c7]"
              >
                <path d="M12 2C9.5 6 7 9.5 7 13.5C7 17 9.2 19.8 12 21C14.8 19.8 17 17 17 13.5C17 9.5 14.5 6 12 2ZM12 5.2C12.8 7.5 13.5 9.8 13.5 12.2C13.5 14.8 12.8 16.8 12 18.2C11.2 16.8 10.5 14.8 10.5 12.2C10.5 9.8 11.2 7.5 12 5.2Z" />
              </svg>
            )}
          </span>
        ))}
    </div>
  );
}

/* ─────────────────────────── Christmas (Winter Night / Day) ─────────────────────────── */
function ChristmasScene({
  isLight,
  performanceMode,
}: {
  isLight: boolean;
  performanceMode: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className="sakura-backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden select-none opacity-60 dark:opacity-55"
    >
      {/* Night sky wash */}
      <div className="absolute inset-x-0 top-0 h-[60vh] bg-gradient-to-b from-[#3b6bd6]/10 via-[#8b5cf6]/6 to-transparent dark:from-[#4f7cff]/14 dark:via-[#7c5cff]/8" />

      {/* Lightweight static aurora washes (no blur-3xl animation) */}
      <div className="absolute inset-x-0 top-0 h-[44vh] overflow-hidden">
        <div
          className="absolute -left-[10%] top-[6%] w-[75%] h-[42%] opacity-40 dark:opacity-55"
          style={{
            background:
              "radial-gradient(ellipse at 50% 50%, rgba(52,211,153,0.28) 0%, rgba(56,189,248,0.22) 45%, transparent 75%)",
          }}
        />
        <div
          className="absolute -right-[8%] top-[16%] w-[65%] h-[38%] opacity-30 dark:opacity-45"
          style={{
            background:
              "radial-gradient(ellipse at 50% 50%, rgba(167,139,250,0.28) 0%, rgba(244,114,182,0.18) 50%, transparent 75%)",
          }}
        />
      </div>

      {/* Static stars */}
      <svg
        className="absolute inset-x-0 top-0 w-full h-[46vh]"
        preserveAspectRatio="none"
        viewBox="0 0 100 100"
      >
        {STARS.map((s, i) => (
          <circle
            key={i}
            cx={s.x}
            cy={s.y}
            r={s.r * 0.22}
            className="fill-amber-400/80 dark:fill-amber-100/80"
          />
        ))}
      </svg>

      {/* Sun (light mode) or Crescent moon (dark mode) */}
      <div className="absolute top-[8%] right-[9%]">
        {isLight ? (
          <>
            <div
              className="absolute -inset-10 rounded-full pointer-events-none"
              style={{
                background:
                  "radial-gradient(circle, rgba(252,211,77,0.38) 0%, rgba(252,211,77,0) 70%)",
              }}
            />
            <svg
              viewBox="0 0 64 64"
              className="relative w-14 h-14 sm:w-[72px] sm:h-[72px] text-amber-400 opacity-90"
            >
              <circle cx="32" cy="32" r="14" fill="currentColor" />
              <g stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                <line x1="32" y1="6" x2="32" y2="12" />
                <line x1="32" y1="52" x2="32" y2="58" />
                <line x1="6" y1="32" x2="12" y2="32" />
                <line x1="52" y1="32" x2="58" y2="32" />
                <line x1="13.6" y1="13.6" x2="17.9" y2="17.9" />
                <line x1="46.1" y1="46.1" x2="50.4" y2="50.4" />
                <line x1="50.4" y1="13.6" x2="46.1" y2="17.9" />
                <line x1="17.9" y1="46.1" x2="13.6" y2="50.4" />
              </g>
            </svg>
          </>
        ) : (
          <>
            <div
              className="absolute -inset-10 rounded-full pointer-events-none"
              style={{
                background:
                  "radial-gradient(circle, rgba(253,230,138,0.22) 0%, rgba(253,230,138,0) 70%)",
              }}
            />
            <svg
              viewBox="0 0 64 64"
              className="relative w-14 h-14 sm:w-[72px] sm:h-[72px] text-amber-300 dark:text-amber-100 opacity-80 dark:opacity-70"
            >
              <path
                d="M44 6a26 26 0 1 0 14 40A22 22 0 0 1 44 6z"
                fill="currentColor"
              />
            </svg>
          </>
        )}
      </div>

      {/* Santa Claus Sleigh & Reindeer Silhouette (CSS-only trajectory, zero React re-renders) */}
      {!performanceMode && (
        <div className="santa-sleigh-0 absolute top-0 left-0 pointer-events-none select-none">
          <svg
            viewBox="0 0 210 48"
            className="w-40 sm:w-52 h-auto text-slate-700/75 dark:text-slate-100/70"
            fill="currentColor"
          >
          {/* Stardust trail behind sleigh */}
          <circle cx="6" cy="30" r="1.4" className="fill-amber-200/70" />
          <circle cx="16" cy="27" r="1.8" className="fill-amber-300/80" />
          <circle cx="25" cy="31" r="1.2" className="fill-amber-200/60" />

          {/* Sleigh runners */}
          <path
            d="M32 37 Q44 41 66 37 L71 33"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path d="M40 33 V37 M58 33 V37" stroke="currentColor" strokeWidth="1.6" />

          {/* Sleigh body & gift sack */}
          <path d="M33 22 C35 31 40 34 65 34 L70 25 C61 25 57 28 50 28 C42 28 38 23 33 22 Z" />
          <circle cx="42" cy="23" r="5" opacity="0.9" />

          {/* Santa silhouette with hat */}
          <circle cx="53" cy="20" r="3.6" />
          <path d="M49.5 18 Q53 11 58 16 Z" />
          <circle cx="58.5" cy="16.5" r="1.2" className="fill-white/80" />
          <rect x="49" y="23" width="8" height="6" rx="2" />

          {/* Reins */}
          <path
            d="M66 25 Q95 29 124 23 M66 26 Q110 31 156 22"
            fill="none"
            stroke="currentColor"
            strokeWidth="0.9"
            opacity="0.7"
          />

          {/* Reindeer 1 (back) */}
          <g transform="translate(110, 14)">
            <ellipse cx="14" cy="13" rx="7.5" ry="3.6" />
            <path d="M19 11 L23 5 L27 6 L24 9 Z" />
            <path d="M23 5 L21 1 M23 5 L25 1" stroke="currentColor" strokeWidth="1.1" fill="none" />
            <path d="M9 15 L6 23 M12 16 L11 23 M17 16 L19 23 M19 15 L23 22" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </g>

          {/* Reindeer 2 (Rudolph lead) */}
          <g transform="translate(148, 12)">
            <ellipse cx="14" cy="13" rx="7.5" ry="3.6" />
            <path d="M19 11 L23 5 L27 6 L24 9 Z" />
            <path d="M23 5 L21 1 M23 5 L25 1" stroke="currentColor" strokeWidth="1.1" fill="none" />
            <path d="M9 15 L6 23 M12 16 L11 23 M17 16 L19 23 M19 15 L23 22" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            {/* Glowing red Rudolph nose */}
            <circle
              cx="27.5"
              cy="6.2"
              r="1.7"
              className="fill-rose-400"
            />
          </g>
        </svg>
      </div>
      )}

      {/* String-lights garland */}
      <svg
        viewBox="0 0 1440 80"
        preserveAspectRatio="xMidYMin slice"
        className="absolute inset-x-0 top-0 w-full h-[64px] sm:h-[78px]"
      >
        <path
          d={GARLAND_PATH}
          fill="none"
          strokeWidth="2"
          className="stroke-emerald-700/50 dark:stroke-emerald-300/40"
        />
        {GARLAND_BULBS.map((b, i) => (
          <circle
            key={i}
            cx={b.x}
            cy={b.y}
            r="5"
            className={`${performanceMode ? "" : "seasonal-bulb "}${b.color}`}
            style={performanceMode ? undefined : { animationDelay: b.delay }}
          />
        ))}
      </svg>

      {/* Winter village landscape */}
      <div className="absolute inset-x-0 bottom-0 h-[48vh] min-h-[290px] max-h-[480px]">
        {/* Warm glow around the tree (radial gradient, no blur-3xl) */}
        <div
          className="absolute left-1/2 bottom-[20%] -translate-x-1/2 w-[600px] h-[300px] rounded-full opacity-55 dark:opacity-45"
          style={{
            background:
              "radial-gradient(circle, rgba(245,158,11,0.22) 0%, rgba(16,185,129,0.12) 46%, rgba(244,63,94,0.06) 70%, transparent 82%)",
          }}
        />

        <svg
          viewBox="0 0 1440 420"
          preserveAspectRatio="xMidYMax slice"
          className="w-full h-full"
        >
          <defs>
            <linearGradient id="xm-hill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.26" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="xm-pine" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.34" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.06" />
            </linearGradient>
            <radialGradient id="xm-window" cx="50%" cy="50%" r="60%">
              <stop offset="0%" stopColor="#fff3b0" />
              <stop offset="100%" stopColor="#f59e0b" />
            </radialGradient>
          </defs>

          {/* Distant snowy ridges */}
          <path
            d="M0 330 Q 200 270 420 316 T 860 300 T 1440 318 L 1440 420 L 0 420 Z"
            fill="url(#xm-hill)"
            className="text-sky-400 dark:text-slate-300"
          />

          {/* Pine forest (static for low GPU usage) */}
          <g fill="url(#xm-pine)" className="text-emerald-700 dark:text-emerald-400">
            {FOREST.map((p, i) => {
              const base = 352 + (i % 3) * 4;
              return (
                <g key={i}>
                  <polygon
                    points={`${p.x},${base - p.h} ${p.x - p.w / 2},${base - p.h * 0.34} ${p.x + p.w / 2},${base - p.h * 0.34}`}
                  />
                  <polygon
                    points={`${p.x},${base - p.h * 0.72} ${p.x - p.w * 0.66},${base} ${p.x + p.w * 0.66},${base}`}
                  />
                </g>
              );
            })}
          </g>

          {/* Cozy cabin (left) */}
          <g transform="translate(250 262)">
            <rect x="0" y="40" width="96" height="62" rx="3" className="fill-[#7a5a4a]/45 dark:fill-[#8b6a58]/55" />
            <polygon points="-10,42 48,0 106,42" className="fill-[#5a3f35]/55 dark:fill-[#6d4d41]/60" />
            <polygon points="-6,42 48,6 100,42 94,42 48,14 0,42" className="fill-white/70 dark:fill-slate-100/60" />
            <rect x="72" y="2" width="12" height="22" className="fill-[#5a3f35]/55 dark:fill-[#6d4d41]/60" />
            <rect x="70" y="-1" width="16" height="5" rx="2" className="fill-white/70 dark:fill-slate-100/60" />
            <rect x="14" y="58" width="30" height="26" rx="2" fill="url(#xm-window)" />
            <path d="M29 58 V84 M14 71 H44" stroke="#5a3f35" strokeWidth="2" opacity="0.55" />
            <rect x="58" y="62" width="22" height="40" rx="2" className="fill-[#5a3f35]/60" />
          </g>

          {/* Hero Christmas tree */}
          <rect x="708" y="372" width="24" height="26" className="fill-[#7a5a4a]/55" />
          <g
            className={performanceMode ? undefined : "seasonal-tree-sway"}
            style={performanceMode ? undefined : { animationDuration: "8s" }}
          >
            <g fill="url(#xm-pine)" className="text-emerald-700 dark:text-emerald-400">
              <polygon points="720,128 676,222 764,222" />
              <polygon points="720,172 658,286 782,286" />
              <polygon points="720,226 636,372 804,372" />
            </g>

            {/* Tree lights */}
            {TREE_LIGHTS.map((l, i) => (
              <circle
                key={i}
                cx={l.x}
                cy={l.y}
                r="4"
                className={`${performanceMode ? "" : "seasonal-bulb "}${l.color}`}
                style={
                  performanceMode
                    ? undefined
                    : { animationDelay: `-${f((i * 0.43) % 2.4)}s` }
                }
              />
            ))}

            {/* Star on top */}
            <g className={performanceMode ? undefined : "seasonal-glow"}>
              <polygon
                points="720,96 727,114 746,115 731,127 736,146 720,135 704,146 709,127 694,115 713,114"
                className="fill-amber-300"
              />
            </g>
          </g>

          {/* Gifts */}
          <g>
            <rect x="660" y="372" width="34" height="26" rx="2" className="fill-rose-400/70" />
            <rect x="675" y="372" width="5" height="26" className="fill-amber-200/80" />
            <rect x="660" y="383" width="34" height="5" className="fill-amber-200/80" />
            <rect x="748" y="378" width="28" height="20" rx="2" className="fill-sky-400/65" />
            <rect x="760" y="378" width="4" height="20" className="fill-white/80" />
            <rect x="748" y="386" width="28" height="4" className="fill-white/80" />
            <rect x="790" y="384" width="22" height="14" rx="2" className="fill-emerald-400/65" />
            <rect x="799" y="384" width="4" height="14" className="fill-amber-200/80" />
          </g>

          {/* Right-side snowman */}
          <g transform="translate(1150 300)" className="text-white dark:text-slate-100">
            <circle cx="0" cy="70" r="26" fill="currentColor" opacity="0.7" />
            <circle cx="0" cy="36" r="19" fill="currentColor" opacity="0.7" />
            <circle cx="0" cy="8" r="14" fill="currentColor" opacity="0.7" />
            <rect x="-14" y="-12" width="28" height="6" rx="2" className="fill-[#4b5563]/70" />
            <rect x="-9" y="-30" width="18" height="20" rx="2" className="fill-[#4b5563]/70" />
            <polygon points="0,8 16,12 0,14" className="fill-orange-400/80" />
            <circle cx="-5" cy="4" r="1.6" className="fill-slate-700/80" />
            <circle cx="5" cy="4" r="1.6" className="fill-slate-700/80" />
            <path d="M -14 24 Q 0 32 14 24 L 14 30 Q 0 38 -14 30 Z" className="fill-rose-400/75" />
          </g>

          {/* Foreground snowdrift */}
          <path
            d="M0 360 Q 240 326 520 352 T 1060 346 T 1440 342 L 1440 420 L 0 420 Z"
            fill="url(#xm-hill)"
            className="text-sky-300 dark:text-slate-200"
          />
        </svg>

        <div
          className="absolute inset-x-0 bottom-0 h-20"
          style={{
            background:
              "linear-gradient(to top, var(--background) 10%, transparent 100%)",
          }}
        />
      </div>

      {/* Falling snow */}
      {!performanceMode &&
        FLAKES.map((p, idx) => (
          <span
            key={idx}
            className="seasonal-flake absolute -top-8"
            style={fallingStyle(p, p.size)}
          >
            {p.kind === 0 ? (
              <svg viewBox="0 0 24 24" className="w-full h-full">
                <circle
                  cx="12"
                  cy="12"
                  r="7"
                  className="fill-sky-300 dark:fill-white"
                />
              </svg>
            ) : (
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                className="w-full h-full text-sky-400/90 dark:text-sky-100/90"
              >
                <line x1="12" y1="2" x2="12" y2="22" />
                <line x1="3.34" y1="7" x2="20.66" y2="17" />
                <line x1="20.66" y1="7" x2="3.34" y2="17" />
                <path d="M9 4.5 L12 7 L15 4.5 M9 19.5 L12 17 L15 19.5" />
              </svg>
            )}
          </span>
        ))}
    </div>
  );
}

export function SakuraBackdrop() {
  const { seasonalTheme, theme, performanceMode } = useTheme();

  if (seasonalTheme === "none") {
    return null;
  }

  if (seasonalTheme === "christmas") {
    return (
      <ChristmasScene
        isLight={theme === "light"}
        performanceMode={performanceMode}
      />
    );
  }

  return <SakuraScene performanceMode={performanceMode} />;
}
