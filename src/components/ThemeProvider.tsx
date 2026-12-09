"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export type ThemeMode = "light" | "dark";
export type SeasonalTheme = "sakura" | "christmas" | "none";
export type AccentPreset =
  | "indigo"
  | "sakura"
  | "matcha"
  | "amber"
  | "crimson"
  | "custom";

export interface AccentPalette {
  id: Exclude<AccentPreset, "custom">;
  label: string;
  light: string;
  dark: string;
}

export const ACCENT_PRESETS: AccentPalette[] = [
  { id: "indigo", label: "Aizome", light: "#5d6ca8", dark: "#95a4e2" },
  { id: "sakura", label: "Sakura", light: "#db2777", dark: "#f472b6" },
  { id: "matcha", label: "Matcha", light: "#059669", dark: "#34d399" },
  { id: "amber", label: "Kintsugi", light: "#d97706", dark: "#fbbf24" },
  { id: "crimson", label: "Natal Red", light: "#dc2626", dark: "#f87171" },
];

interface ThemeContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (mode: ThemeMode) => void;
  seasonalTheme: SeasonalTheme;
  setSeasonalTheme: (seasonal: SeasonalTheme) => void;
  accentPreset: AccentPreset;
  customAccentHex: string;
  setAccentTheme: (preset: AccentPreset, customHex?: string) => void;
  performanceMode: boolean;
  setPerformanceMode: (enabled: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  toggleTheme: () => {},
  setTheme: () => {},
  seasonalTheme: "sakura",
  setSeasonalTheme: () => {},
  accentPreset: "indigo",
  customAccentHex: "#5d6ca8",
  setAccentTheme: () => {},
  performanceMode: false,
  setPerformanceMode: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

const STORAGE_KEY = "ngapal:theme";
const SEASONAL_STORAGE_KEY = "ngapal:seasonal-theme";
const ACCENT_STORAGE_KEY = "ngapal:accent-theme";
const CUSTOM_HEX_STORAGE_KEY = "ngapal:accent-custom";
const PERF_MODE_STORAGE_KEY = "ngapal:perf-mode";

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace("#", "").trim();
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function adjustHex(hex: string, delta: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  const r = clamp(rgb.r + delta).toString(16).padStart(2, "0");
  const g = clamp(rgb.g + delta).toString(16).padStart(2, "0");
  const b = clamp(rgb.b + delta).toString(16).padStart(2, "0");
  return `#${r}${g}${b}`;
}

function getContrastFg(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return "#ffffff";
  const lum = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
  return lum > 0.62 ? "#101114" : "#ffffff";
}

function applyThemeClass(mode: ThemeMode) {
  const root = document.documentElement;
  if (mode === "dark") {
    root.classList.add("dark");
    root.classList.remove("light");
  } else {
    root.classList.add("light");
    root.classList.remove("dark");
  }
}

function applyAccentVariables(
  mode: ThemeMode,
  preset: AccentPreset,
  customHex: string
) {
  const root = document.documentElement;
  root.dataset.accent = preset;

  let baseHex = customHex;
  if (preset !== "custom") {
    const found = ACCENT_PRESETS.find((p) => p.id === preset) ?? ACCENT_PRESETS[0];
    baseHex = mode === "dark" ? found.dark : found.light;
  }

  const rgb = hexToRgb(baseHex);
  const hoverHex = adjustHex(baseHex, mode === "dark" ? 16 : -16);
  const fgHex = getContrastFg(baseHex);
  const softRgba = rgb
    ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${mode === "dark" ? 0.18 : 0.12})`
    : "rgba(93, 108, 168, 0.14)";

  root.style.setProperty("--accent", baseHex);
  root.style.setProperty("--accent-hover", hoverHex);
  root.style.setProperty("--accent-fg", fgHex);
  root.style.setProperty("--accent-soft", softRgba);
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>("dark");
  const themeHydratedRef = React.useRef(false);

  const [seasonalTheme, setSeasonalState] = useState<SeasonalTheme>("sakura");
  const [accentPreset, setAccentPresetState] = useState<AccentPreset>("indigo");
  const [customAccentHex, setCustomAccentHexState] = useState("#5d6ca8");
  const [performanceMode, setPerformanceModeState] = useState(false);

  useEffect(() => {
    if (!themeHydratedRef.current) return;
    applyThemeClass(theme);
  }, [theme]);

  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem(STORAGE_KEY);
      const resolvedTheme: ThemeMode =
        savedTheme === "light" || savedTheme === "dark"
          ? savedTheme
          : window.matchMedia("(prefers-color-scheme: dark)").matches
            ? "dark"
            : "light";
      themeHydratedRef.current = true;
      setThemeState(resolvedTheme);
      applyThemeClass(resolvedTheme);

      const savedSeasonal = window.localStorage.getItem(SEASONAL_STORAGE_KEY);
      if (
        savedSeasonal === "sakura" ||
        savedSeasonal === "christmas" ||
        savedSeasonal === "none"
      ) {
        setSeasonalState(savedSeasonal);
      }

      const savedAccent = window.localStorage.getItem(ACCENT_STORAGE_KEY);
      const savedCustom = window.localStorage.getItem(CUSTOM_HEX_STORAGE_KEY);
      if (savedCustom && /^#[0-9a-f]{6}$/i.test(savedCustom)) {
        setCustomAccentHexState(savedCustom);
      }
      if (
        savedAccent === "indigo" ||
        savedAccent === "sakura" ||
        savedAccent === "matcha" ||
        savedAccent === "amber" ||
        savedAccent === "crimson" ||
        savedAccent === "custom"
      ) {
        setAccentPresetState(savedAccent);
      }

      const savedPerfMode =
        window.localStorage.getItem(PERF_MODE_STORAGE_KEY) === "true";
      setPerformanceModeState(savedPerfMode);
      document.documentElement.classList.toggle("perf-mode", savedPerfMode);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const syncVisibility = () => {
      document.documentElement.classList.toggle("page-hidden", document.hidden);
    };
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.seasonal = seasonalTheme;
  }, [seasonalTheme]);

  useEffect(() => {
    applyAccentVariables(theme, accentPreset, customAccentHex);
  }, [accentPreset, customAccentHex, theme]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    applyThemeClass(mode);
    try {
      window.localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [setTheme, theme]);

  const setSeasonalTheme = useCallback((seasonal: SeasonalTheme) => {
    setSeasonalState(seasonal);
    document.documentElement.dataset.seasonal = seasonal;
    try {
      window.localStorage.setItem(SEASONAL_STORAGE_KEY, seasonal);
    } catch {
      // ignore storage errors
    }
  }, []);

  const setAccentTheme = useCallback(
    (preset: AccentPreset, customHex?: string) => {
      const nextHex = customHex ?? customAccentHex;
      setAccentPresetState(preset);
      if (customHex) setCustomAccentHexState(customHex);
      applyAccentVariables(theme, preset, nextHex);
      try {
        window.localStorage.setItem(ACCENT_STORAGE_KEY, preset);
        if (customHex) {
          window.localStorage.setItem(CUSTOM_HEX_STORAGE_KEY, customHex);
        }
      } catch {
        // ignore storage errors
      }
    },
    [customAccentHex, theme]
  );

  const setPerformanceMode = useCallback((enabled: boolean) => {
    setPerformanceModeState(enabled);
    document.documentElement.classList.toggle("perf-mode", enabled);
    try {
      window.localStorage.setItem(PERF_MODE_STORAGE_KEY, String(enabled));
    } catch {
      // ignore storage errors
    }
  }, []);

  const contextValue = useMemo(
    () => ({
      theme,
      toggleTheme,
      setTheme,
      seasonalTheme,
      setSeasonalTheme,
      accentPreset,
      customAccentHex,
      setAccentTheme,
      performanceMode,
      setPerformanceMode,
    }),
    [
      theme,
      toggleTheme,
      setTheme,
      seasonalTheme,
      setSeasonalTheme,
      accentPreset,
      customAccentHex,
      setAccentTheme,
      performanceMode,
      setPerformanceMode,
    ]
  );

  return (
    <ThemeContext.Provider value={contextValue}>
      {children}
    </ThemeContext.Provider>
  );
}
