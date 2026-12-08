"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Cloud, Download, Eye, EyeOff, FileText, Flower2, Moon, Package, Palette, Sliders, Snowflake, Sun } from "lucide-react";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";
import { useFurigana, type FuriganaMode } from "@/components/FuriganaProvider";
import { ACCENT_PRESETS, useTheme, type SeasonalTheme } from "@/components/ThemeProvider";

export default function SettingsPage() {
  const { setFuriganaMode: setGlobalFuriganaMode } = useFurigana();
  const {
    theme,
    setTheme,
    seasonalTheme,
    setSeasonalTheme,
    accentPreset,
    customAccentHex,
    setAccentTheme,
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

  useEffect(() => {
    Promise.all([
      fetch("/api/settings").then((r) => r.json()),
      fetch("/api/decks").then((r) => r.json()),
    ])
      .then(([data, dData]) => {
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
      })
      .finally(() => setLoading(false));
  }, []);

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
      <div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
          Pengaturan
        </h1>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Atur tampilan tema, algoritma FSRS, tampilan furigana, dan backup data.
        </p>
      </div>

      {/* Appearance & Seasonal Theme */}
      <div className="rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-5 space-y-5 shadow-xs">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Palette className="w-4 h-4 text-indigo-500" />
          Tampilan &amp; Tema Musiman
        </div>

        {/* Light / Dark Mode */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-stone-800 dark:text-stone-100">
              Mode Warna
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400">
              Pilih tampilan terang atau gelap sesuai kenyamanan mata.
            </div>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs">
            <button
              type="button"
              onClick={() => setTheme("light")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                theme === "light"
                  ? "bg-white dark:bg-[#18181B] text-stone-900 shadow-xs"
                  : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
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
                  ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                  : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-indigo-400" />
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
                      ? "border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40"
                      : "border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800/50"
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
      </div>

      {saved && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          Pengaturan FSRS berhasil disimpan!
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="rounded-2xl bg-white dark:bg-[#161922] border border-stone-200/80 dark:border-stone-800 p-5 space-y-5 shadow-xs"
      >
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Sliders className="w-4 h-4 text-indigo-500" />
          Parameter FSRS
        </div>

        <div>
          <div className="flex items-center justify-between text-xs font-medium mb-1">
            <span>Target Retensi (Desired Retention)</span>
            <span className="text-indigo-600 dark:text-indigo-400 font-bold text-sm">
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
            className="w-full accent-indigo-600"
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
                className={`px-2.5 py-1 rounded-lg text-xs border ${
                  Math.abs(requestRetention - preset.val) < 0.005
                    ? "bg-indigo-600 text-white border-indigo-600"
                    : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-stone-500 mt-1.5">
            Semakin tinggi target retensi (mis. 94%–95%), interval FSRS menjadi lebih pendek sehingga kartu lebih sering muncul untuk direview.
          </p>
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-stone-500 mb-1">
              Kartu Baru / Hari
            </label>
            <input
              type="number"
              min={0}
              max={500}
              value={dailyNewLimit}
              onChange={(e) => setDailyNewLimit(Number(e.target.value))}
              className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-500 mb-1">
              Batas Review / Hari
            </label>
            <input
              type="number"
              min={10}
              max={2000}
              value={dailyReviewLimit}
              onChange={(e) => setDailyReviewLimit(Number(e.target.value))}
              className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-stone-500 mb-1">
              Interval Maks (Hari)
            </label>
            <input
              type="number"
              min={7}
              max={3650}
              value={maximumInterval}
              onChange={(e) => setMaximumInterval(Number(e.target.value))}
              className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-stone-600 dark:text-stone-300 cursor-pointer">
          <input
            type="checkbox"
            checked={enableFuzz}
            onChange={(e) => setEnableFuzz(e.target.checked)}
            className="rounded border-stone-300 text-indigo-600"
          />
          Aktifkan Fuzzing (sedikit acak jadwal agar review tidak menumpuk di satu hari)
        </label>

        {/* Furigana Display Mode */}
        <div className="pt-4 border-t border-stone-100 dark:border-stone-800 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Eye className="w-4 h-4 text-indigo-500" />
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
                    ? "border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40"
                    : "border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800/50"
                }`}
              >
                <div className="text-xs font-semibold">{opt.title}</div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                  {opt.desc}
                </div>
              </button>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold disabled:opacity-50"
        >
          {saving ? "Menyimpan..." : "Simpan Pengaturan"}
        </button>
      </form>

      {/* Backup & Export ke Anki Card */}
      <div className="rounded-2xl bg-white dark:bg-[#161922] border border-stone-200/80 dark:border-stone-800 p-5 space-y-4 shadow-xs">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Download className="w-4 h-4 text-amber-500" />
          Backup &amp; Export ke Anki
        </div>
        <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
          Ekspor seluruh koleksi atau deck tertentu ke format <code>.apkg</code> (mempertahankan struktur deck/subdeck, field, tag, furigana, dan progres dasar) atau <code>.txt</code> (tab-separated Anki).
        </p>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-stone-500 mb-1">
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
            <label className="flex items-center gap-2 text-xs text-stone-600 dark:text-stone-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSubdecks}
                onChange={(e) => setIncludeSubdecks(e.target.checked)}
                className="rounded border-stone-300 text-amber-500 focus:ring-amber-400"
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
            className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-semibold transition-colors disabled:opacity-50"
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
            className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800/70 text-stone-700 dark:text-stone-200 text-xs font-semibold transition-colors disabled:opacity-50"
          >
            <FileText className="w-4 h-4 text-stone-500" />
            {exportingFormat === "txt"
              ? "Menyiapkan .txt..."
              : "Export .txt (Anki Text)"}
          </button>
        </div>
      </div>

      {/* Sync Info Card */}
      <div className="rounded-2xl bg-stone-100/80 dark:bg-stone-900/60 border border-stone-200 dark:border-stone-800 p-5 space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Cloud className="w-4 h-4 text-indigo-500" />
          Sinkronisasi HP ↔ PC
        </div>
        <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
          Saat ini aplikasi berjalan dengan database SQLite lokal (<code>prisma/dev.db</code>). Anda bisa mengaksesnya dari HP dalam jaringan Wi-Fi yang sama dengan menjalankan <code>npm run dev -- -H 0.0.0.0</code>, atau saat siap deploy ke cloud, cukup ubah <code>provider = &quot;postgresql&quot;</code> di <code>prisma/schema.prisma</code> dan arahkan <code>DATABASE_URL</code> ke Supabase/PostgreSQL.
        </p>
      </div>
    </div>
  );
}
