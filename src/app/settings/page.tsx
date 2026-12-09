"use client";

import React, { useEffect, useState } from "react";
import { Brain, CheckCircle2, Cloud, Download, Eye, EyeOff, FileText, Flower2, Gauge, Moon, Package, Palette, RefreshCw, Settings as SettingsIcon, Sliders, Snowflake, Sparkles, Sun, Trash2, Volume2 } from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";
import { useFurigana, type FuriganaMode } from "@/components/FuriganaProvider";
import { ModernSelect } from "@/components/ModernSelect";
import { ACCENT_PRESETS, useTheme, type SeasonalTheme } from "@/components/ThemeProvider";
import { useTts } from "@/components/TtsProvider";

export default function SettingsPage() {
  const { setFuriganaMode: setGlobalFuriganaMode } = useFurigana();
  const confirmDialog = useConfirm();
  const {
    speak,
    engine: ttsEngine,
    setEngine: setTtsEngine,
    speakerId: ttsSpeakerId,
    setSpeakerId: setTtsSpeakerId,
    speakers: ttsSpeakers,
    voicevoxAvailable,
    voicevoxVersion,
    refreshTtsStatus,
  } = useTts();
  const {
    theme,
    setTheme,
    seasonalTheme,
    setSeasonalTheme,
    accentPreset,
    customAccentHex,
    setAccentTheme,
    performanceMode,
    setPerformanceMode,
  } = useTheme();
  const [requestRetention, setRequestRetention] = useState(0.92);
  const [dailyNewLimit, setDailyNewLimit] = useState(20);
  const [dailyReviewLimit, setDailyReviewLimit] = useState(200);
  const [maximumInterval, setMaximumInterval] = useState(365);
  const [enableFuzz, setEnableFuzz] = useState(true);
  const [furiganaMode, setFuriganaMode] = useState<FuriganaMode>("hover");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [decks, setDecks] = useState<DeckSelectItem[]>([]);
  const [exportDeckId, setExportDeckId] = useState("");
  const [includeSubdecks, setIncludeSubdecks] = useState(true);
  const [exportingFormat, setExportingFormat] = useState<"apkg" | "txt" | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [semanticStatus, setSemanticStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [semanticError, setSemanticError] = useState<string | null>(null);
  const [ttsCacheCount, setTtsCacheCount] = useState(0);
  const [ttsCacheSizeBytes, setTtsCacheSizeBytes] = useState(0);
  const [checkingTts, setCheckingTts] = useState(false);
  const [clearingTtsCache, setClearingTtsCache] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch("/api/settings").then((r) => r.json()),
      fetch("/api/decks?minimal=1").then((r) => r.json()),
      fetch("/api/study/grade-meaning")
        .then((r) => r.json())
        .catch(() => null),
      fetch("/api/tts/status")
        .then((r) => r.json())
        .catch(() => null),
    ])
      .then(([data, dData, semData, ttsData]) => {
        if (data.settings) {
          setRequestRetention(data.settings.requestRetention);
          setDailyNewLimit(data.settings.dailyNewLimit);
          setDailyReviewLimit(data.settings.dailyReviewLimit);
          setMaximumInterval(data.settings.maximumInterval);
          setEnableFuzz(data.settings.enableFuzz);
          if (
            data.settings.furiganaMode === "hover" ||
            data.settings.furiganaMode === "show" ||
            data.settings.furiganaMode === "hide"
          ) {
            setFuriganaMode(data.settings.furiganaMode);
          }
        }
        setDecks(dData.decks ?? []);
        if (semData?.status) {
          setSemanticStatus(semData.status);
          setSemanticError(semData.errorMessage ?? null);
        }
        if (ttsData) {
          setTtsCacheCount(ttsData.cacheCount ?? 0);
          setTtsCacheSizeBytes(ttsData.cacheSizeBytes ?? 0);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (semanticStatus !== "loading") return;
    const id = setInterval(() => {
      fetch("/api/study/grade-meaning")
        .then((r) => r.json())
        .then((d) => {
          if (d?.status) {
            setSemanticStatus(d.status);
            setSemanticError(d.errorMessage ?? null);
          }
        })
        .catch(() => {});
    }, 2000);
    return () => clearInterval(id);
  }, [semanticStatus]);

  function handleWarmupSemantic() {
    setSemanticStatus("loading");
    setSemanticError(null);
    fetch("/api/study/grade-meaning?warmup=1")
      .then((r) => r.json())
      .then((d) => {
        if (d?.status) {
          setSemanticStatus(d.status);
          setSemanticError(d.errorMessage ?? null);
        }
      })
      .catch(() => {
        setSemanticStatus("error");
        setSemanticError("Gagal menghubungi server untuk memuat model.");
      });
  }

  async function handleCheckTtsConnection() {
    setCheckingTts(true);
    try {
      await refreshTtsStatus();
      const res = await fetch("/api/tts/status");
      if (res.ok) {
        const data = await res.json();
        setTtsCacheCount(data.cacheCount ?? 0);
        setTtsCacheSizeBytes(data.cacheSizeBytes ?? 0);
      }
    } finally {
      setCheckingTts(false);
    }
  }

  async function handleClearTtsCache() {
    const ok = await confirmDialog({
      title: "Bersihkan Cache Audio TTS?",
      message: `Hapus ${ttsCacheCount} file audio (.wav) dari data/tts-cache? Audio dapat dibuat ulang otomatis saat VOICEVOX aktif.`,
      confirmLabel: "Bersihkan Cache",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;

    setClearingTtsCache(true);
    try {
      const res = await fetch("/api/tts/status", { method: "DELETE" });
      if (res.ok) {
        const data = await res.json();
        setTtsCacheCount(data.cacheCount ?? 0);
        setTtsCacheSizeBytes(data.cacheSizeBytes ?? 0);
      }
    } finally {
      setClearingTtsCache(false);
    }
  }

  async function handleExport(format: "apkg" | "txt") {
    setExportingFormat(format);
    setExportError(null);
    try {
      const params = new URLSearchParams({
        format,
        deckId: exportDeckId || "all",
        includeSubdecks: String(includeSubdecks),
      });
      const res = await fetch(`/api/export?${params.toString()}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Gagal mengekspor data");
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
      const fallbackName = `ngapal-jepang-backup.${format}`;
      const filename = match?.[1] ? decodeURIComponent(match[1]) : fallbackName;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Gagal mengekspor data");
    } finally {
      setExportingFormat(null);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestRetention,
          dailyNewLimit,
          dailyReviewLimit,
          maximumInterval,
          enableFuzz,
          furiganaMode,
        }),
      });
      if (res.ok) {
        setGlobalFuriganaMode(furiganaMode);
        setSaved(true);
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="p-6 text-sm text-stone-500">Memuat pengaturan...</div>;
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="flex items-center gap-2">
        <SettingsIcon className="w-5 h-5 text-[var(--accent)]" />
        <h1 className="text-xl sm:text-2xl font-bold font-editorial tracking-tight text-[var(--foreground)]">
          Pengaturan
        </h1>
      </div>

      {/* Appearance & Seasonal Theme */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-5 shadow-xs">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
          <Palette className="w-4 h-4 text-[var(--accent)]" />
          Tampilan &amp; Tema Musiman
        </div>

        {/* Light / Dark Mode */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-[var(--foreground)]">
              Mode Warna
            </div>
            <div className="text-[11px] text-[var(--muted)]">
              Pilih tampilan terang atau gelap sesuai kenyamanan mata.
            </div>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs">
            <button
              type="button"
              onClick={() => setTheme("light")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                theme === "light"
                  ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--foreground)]"
              }`}
            >
              <Sun className="w-3.5 h-3.5 text-amber-500" />
              Terang
            </button>
            <button
              type="button"
              onClick={() => setTheme("dark")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                theme === "dark"
                  ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--foreground)]"
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-[var(--accent)]" />
              Gelap
            </button>
          </div>
        </div>

        {/* Custom Accent Color */}
        <div className="pt-4 border-t border-stone-100 dark:border-stone-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-stone-800 dark:text-stone-100">
              Warna Aksen (Theme Color)
            </div>
            <span className="text-[11px] font-mono text-stone-500 dark:text-stone-400">
              {accentPreset === "custom"
                ? customAccentHex.toUpperCase()
                : ACCENT_PRESETS.find((p) => p.id === accentPreset)?.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ACCENT_PRESETS.map((preset) => {
              const active = accentPreset === preset.id;
              const swatch = theme === "dark" ? preset.dark : preset.light;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setAccentTheme(preset.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-stone-900 dark:text-stone-100"
                      : "border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800/60"
                  }`}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0 ring-1 ring-black/10 dark:ring-white/20"
                    style={{ backgroundColor: swatch }}
                  />
                  {preset.label}
                </button>
              );
            })}

            <label
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                accentPreset === "custom"
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-stone-900 dark:text-stone-100"
                  : "border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800/60"
              }`}
            >
              <input
                type="color"
                value={customAccentHex}
                onChange={(e) => setAccentTheme("custom", e.target.value)}
                aria-label="Pilih warna tema kustom"
                className="w-4 h-4 rounded-full border-0 bg-transparent p-0 cursor-pointer"
              />
              Kustom
            </label>
          </div>
        </div>

        {/* Seasonal Theme */}
        <div className="pt-4 border-t border-stone-100 dark:border-stone-800 space-y-2.5">
          <div className="text-xs font-semibold text-stone-800 dark:text-stone-100">
            Tema Musiman (Seasonal Background)
          </div>
          <div className="grid sm:grid-cols-3 gap-2.5">
            {(
              [
                {
                  id: "sakura",
                  title: "Sakura & Torii",
                  desc: "Kelopak sakura jatuh & siluet gerbang kuil.",
                  Icon: Flower2,
                  iconCls: "text-rose-400",
                },
                {
                  id: "christmas",
                  title: "Natal (Christmas)",
                  desc: "Salju lembut, pohon pinus & nuansa hangat Desember.",
                  Icon: Snowflake,
                  iconCls: "text-sky-400",
                  badge: "Musim Ini",
                },
                {
                  id: "none",
                  title: "Polos (Minimal)",
                  desc: "Latar bersih tanpa animasi partikel.",
                  Icon: EyeOff,
                  iconCls: "text-stone-400",
                },
              ] as Array<{
                id: SeasonalTheme;
                title: string;
                desc: string;
                Icon: React.ComponentType<{ className?: string }>;
                iconCls: string;
                badge?: string;
              }>
            ).map((opt) => {
              const Icon = opt.Icon;
              const active = seasonalTheme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSeasonalTheme(opt.id)}
                  className={`text-left rounded-xl border p-3 transition-colors ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                      : "border-[var(--border)] hover:bg-[var(--surface-muted)]/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-900 dark:text-stone-100">
                      <Icon className={`w-4 h-4 ${opt.iconCls}`} />
                      {opt.title}
                    </span>
                    {opt.badge && (
                      <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                        {opt.badge}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                    {opt.desc}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* GPU Performance Mode */}
        <div className="pt-4 border-t border-stone-100 dark:border-stone-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-stone-800 dark:text-stone-100 flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5 text-[var(--accent)]" />
              Mode Hemat GPU (Performa Maksimal)
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400">
              Nonaktifkan animasi partikel dan blur kaca untuk menjaga GPU tetap dingin &amp; responsif.
            </div>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs">
            <button
              type="button"
              onClick={() => setPerformanceMode(false)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                !performanceMode
                  ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--foreground)]"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
              Normal
            </button>
            <button
              type="button"
              onClick={() => setPerformanceMode(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                performanceMode
                  ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs"
                  : "text-[var(--muted)] hover:text-[var(--foreground)]"
              }`}
            >
              <Gauge className="w-3.5 h-3.5 text-emerald-500" />
              Hemat GPU
            </button>
          </div>
        </div>
      </div>

      {saved && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          Pengaturan FSRS berhasil disimpan!
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-5 shadow-xs"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
          <Sliders className="w-4 h-4 text-[var(--accent)]" />
          Parameter FSRS
        </div>

        <div>
          <div className="flex items-center justify-between text-xs font-medium mb-1.5">
            <span className="text-[var(--foreground)]">Target Retensi (Desired Retention)</span>
            <span className="text-[var(--accent)] font-bold text-sm tabular-nums">
              {Math.round(requestRetention * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.75}
            max={0.98}
            step={0.01}
            value={requestRetention}
            onChange={(e) => setRequestRetention(Number(e.target.value))}
            className="w-full accent-[var(--accent)]"
          />
          <div className="flex flex-wrap gap-2 mt-2">
            {[
              { label: "90% (Standar Anki)", val: 0.9 },
              { label: "92% (Rekomendasi)", val: 0.92 },
              { label: "95% (Review Padat)", val: 0.95 },
            ].map((preset) => (
              <button
                key={preset.val}
                type="button"
                onClick={() => setRequestRetention(preset.val)}
                className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                  Math.abs(requestRetention - preset.val) < 0.005
                    ? "bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] font-semibold"
                    : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-[var(--muted)] mt-1.5">
            Semakin tinggi target retensi (mis. 94%–95%), interval FSRS menjadi lebih pendek sehingga kartu lebih sering muncul untuk direview.
          </p>
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[var(--muted)] mb-1">
              Kartu Baru / Hari
            </label>
            <input
              type="number"
              min={0}
              max={500}
              value={dailyNewLimit}
              onChange={(e) => setDailyNewLimit(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/55 px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--muted)] mb-1">
              Batas Review / Hari
            </label>
            <input
              type="number"
              min={10}
              max={2000}
              value={dailyReviewLimit}
              onChange={(e) => setDailyReviewLimit(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/55 px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--muted)] mb-1">
              Interval Maks (Hari)
            </label>
            <input
              type="number"
              min={7}
              max={3650}
              value={maximumInterval}
              onChange={(e) => setMaximumInterval(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/55 px-3 py-2 text-sm text-[var(--foreground)] tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-[var(--muted)] hover:text-[var(--foreground)] cursor-pointer transition-colors">
          <input
            type="checkbox"
            checked={enableFuzz}
            onChange={(e) => setEnableFuzz(e.target.checked)}
            className="rounded border-[var(--border)] accent-[var(--accent)]"
          />
          Aktifkan Fuzzing (sedikit acak jadwal agar review tidak menumpuk di satu hari)
        </label>

        {/* Furigana Display Mode */}
        <div className="pt-4 border-t border-[var(--border)] space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
            <Eye className="w-4 h-4 text-[var(--accent)]" />
            Tampilan Furigana
          </div>
          <div className="grid sm:grid-cols-3 gap-2">
            {(
              [
                {
                  id: "hover",
                  title: "Hover (Default)",
                  desc: "Tersembunyi, muncul saat kanji diarahkan kursor.",
                },
                {
                  id: "show",
                  title: "Always Show",
                  desc: "Selalu tampilkan furigana di semua kartu.",
                },
                {
                  id: "hide",
                  title: "Always Hide",
                  desc: "Sembunyikan furigana sepenuhnya.",
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFuriganaMode(opt.id)}
                className={`text-left rounded-xl border p-3 transition-colors ${
                  furiganaMode === opt.id
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                    : "border-[var(--border)] hover:bg-[var(--surface-muted)]/70"
                }`}
              >
                <div className="text-xs font-semibold text-[var(--foreground)]">{opt.title}</div>
                <div className="text-[11px] text-[var(--muted)] mt-0.5">
                  {opt.desc}
                </div>
              </button>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-2.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold disabled:opacity-50 transition-colors shadow-xs"
        >
          {saving ? "Menyimpan..." : "Simpan Pengaturan"}
        </button>
      </form>

      {/* Backup & Export ke Anki Card */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-4 shadow-xs">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
          <Download className="w-4 h-4 text-[var(--accent)]" />
          Backup &amp; Export ke Anki
        </div>
        <p className="text-xs text-[var(--muted)] leading-relaxed">
          Ekspor seluruh koleksi atau deck tertentu ke format <code>.apkg</code> (mempertahankan struktur deck/subdeck, field, tag, furigana, dan progres dasar) atau <code>.txt</code> (tab-separated Anki).
        </p>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-[var(--muted)] mb-1">
              Pilih Deck untuk Diexport
            </label>
            <DeckSelect
              decks={decks}
              value={exportDeckId}
              onChange={setExportDeckId}
              allowRootOption
              rootLabel="Semua Deck (Full Backup)"
            />
          </div>

          {exportDeckId && (
            <label className="flex items-center gap-2 text-xs text-[var(--muted)] hover:text-[var(--foreground)] cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={includeSubdecks}
                onChange={(e) => setIncludeSubdecks(e.target.checked)}
                className="rounded border-[var(--border)] accent-[var(--accent)]"
              />
              Sertakan semua subdeck di bawah deck ini
            </label>
          )}
        </div>

        {exportError && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200">
            {exportError}
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => handleExport("apkg")}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors disabled:opacity-50 shadow-xs"
          >
            <Package className="w-4 h-4" />
            {exportingFormat === "apkg"
              ? "Menyiapkan .apkg..."
              : "Export .apkg (Anki Package)"}
          </button>
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => handleExport("txt")}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/40 hover:bg-[var(--surface-muted)] text-[var(--foreground)] text-xs font-semibold transition-colors disabled:opacity-50"
          >
            <FileText className="w-4 h-4 text-[var(--muted)]" />
            {exportingFormat === "txt"
              ? "Menyiapkan .txt..."
              : "Export .txt (Anki Text)"}
          </button>
        </div>
      </div>

      {/* Neural TTS Card */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
            <Volume2 className="w-4 h-4 text-[var(--accent)]" />
            Suara &amp; TTS Neural
          </div>
          <span
            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
              ttsEngine === "edge"
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                : ttsEngine === "voicevox"
                  ? voicevoxAvailable
                    ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                    : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                  : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300"
            }`}
          >
            {ttsEngine === "edge"
              ? "Edge Neural Aktif"
              : ttsEngine === "voicevox"
                ? voicevoxAvailable
                  ? `VOICEVOX Terhubung (v${voicevoxVersion ?? "lokal"})`
                  : "VOICEVOX Offline (Fallback Browser)"
                : "Browser Default"}
          </span>
        </div>

        <p className="text-xs text-[var(--muted)] leading-relaxed">
          Menggunakan suara neural Microsoft (<code>Nanami</code>, <code>Keita</code>, dll.) yang natural dan konsisten di semua browser &amp; HP tanpa install aplikasi tambahan. Audio otomatis di-cache ke <code>data/tts-cache</code> agar review ulang instan &amp; bisa offline; jika offline untuk kata baru, otomatis fallback ke suara browser.
        </p>

        <div className="space-y-3">
          <div>
            <div className="text-xs font-medium text-[var(--foreground)] mb-1.5">
              Engine Suara
            </div>
            <div className="inline-flex flex-wrap rounded-xl bg-[var(--surface-muted)] p-1 gap-1">
              <button
                type="button"
                onClick={() => void setTtsEngine("edge")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  ttsEngine === "edge"
                    ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs"
                    : "text-[var(--muted)] hover:text-[var(--foreground)]"
                }`}
              >
                Edge Neural (Default)
              </button>
              <button
                type="button"
                onClick={() => void setTtsEngine("voicevox")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  ttsEngine === "voicevox"
                    ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs"
                    : "text-[var(--muted)] hover:text-[var(--foreground)]"
                }`}
              >
                VOICEVOX (Lokal Eksternal)
              </button>
              <button
                type="button"
                onClick={() => void setTtsEngine("browser")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  ttsEngine === "browser"
                    ? "bg-[var(--surface)] text-[var(--foreground)] shadow-xs"
                    : "text-[var(--muted)] hover:text-[var(--foreground)]"
                }`}
              >
                Browser Default
              </button>
            </div>
          </div>

          {ttsEngine !== "browser" && (
            <div className="grid sm:grid-cols-[1fr_auto] gap-2.5 items-end">
              <div>
                <div className="text-xs font-medium text-[var(--foreground)] mb-1.5">
                  Pilih Karakter / Voice
                </div>
                <ModernSelect
                  options={ttsSpeakers.map((s) => ({
                    value: String(s.id),
                    label: s.name,
                  }))}
                  value={String(ttsSpeakerId)}
                  onChange={(val) => {
                    const id = Number(val);
                    if (Number.isInteger(id) && id >= 0) {
                      void setTtsSpeakerId(id);
                    }
                  }}
                  hideEmptyOption
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  speak("こんにちは、日本語の勉強を頑張りましょう！", "Tes Suara TTS")
                }
                className="inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors shadow-xs"
              >
                <Volume2 className="w-3.5 h-3.5" />
                Tes Suara
              </button>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-[var(--surface-muted)]/50 border border-[var(--border)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-[var(--muted)]">
            Cache lokal:{" "}
            <span className="font-semibold text-[var(--foreground)]">
              {ttsCacheCount} file
            </span>{" "}
            ({(ttsCacheSizeBytes / (1024 * 1024)).toFixed(2)} MB)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={checkingTts}
              onClick={() => void handleCheckTtsConnection()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[var(--foreground)] text-xs font-medium transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingTts ? "animate-spin" : ""}`} />
              Cek Ulang Status
            </button>
            <button
              type="button"
              disabled={clearingTtsCache || ttsCacheCount === 0}
              onClick={() => void handleClearTtsCache()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-medium transition-colors disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Bersihkan Cache
            </button>
          </div>
        </div>
      </div>

      {/* Offline Semantic AI Card */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
            <Brain className="w-4 h-4 text-[var(--accent)]" />
            AI Semantik Offline (Write &amp; Smart Review)
          </div>
          <span
            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
              semanticStatus === "ready"
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                : semanticStatus === "loading"
                  ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                  : semanticStatus === "error"
                    ? "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                    : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300"
            }`}
          >
            {semanticStatus === "ready"
              ? "Siap Offline"
              : semanticStatus === "loading"
                ? "Menyiapkan Model..."
                : semanticStatus === "error"
                  ? "Gagal Memuat"
                  : "Belum Aktif"}
          </span>
        </div>
        <p className="text-xs text-[var(--muted)] leading-relaxed">
          Menilai jawaban arti berdasarkan kemiripan makna dan sinonim (<code>paraphrase-multilingual-MiniLM-L12-v2</code>). Model (~120 MB) cukup diunduh satu kali dan disimpan lokal di <code>.cache/huggingface</code> agar bisa dipakai 100% offline.
        </p>
        {semanticError && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200">
            {semanticError}
          </div>
        )}
        <button
          type="button"
          disabled={semanticStatus === "loading" || semanticStatus === "ready"}
          onClick={handleWarmupSemantic}
          className="inline-flex items-center gap-2 py-2 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          {semanticStatus === "ready"
            ? "Model Offline Sudah Siap"
            : semanticStatus === "loading"
              ? "Mengunduh & Memuat Model..."
              : "Siapkan Model Offline"}
        </button>
      </div>

      {/* Sync Info Card */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
          <Cloud className="w-4 h-4 text-[var(--accent)]" />
          Sinkronisasi HP ↔ PC
        </div>
        <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
          Saat ini aplikasi berjalan dengan database SQLite lokal (<code>prisma/dev.db</code>). Anda bisa mengaksesnya dari HP dalam jaringan Wi-Fi yang sama dengan menjalankan <code>npm run dev -- -H 0.0.0.0</code>, atau saat siap deploy ke cloud, cukup ubah <code>provider = &quot;postgresql&quot;</code> di <code>prisma/schema.prisma</code> dan arahkan <code>DATABASE_URL</code> ke Supabase/PostgreSQL.
        </p>
      </div>
    </div>
  );
}
