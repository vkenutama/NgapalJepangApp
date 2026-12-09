"use client";

import React, { useEffect, useState } from "react";
import { Bookmark, CheckCircle2, ChevronDown, Plus, X } from "lucide-react";
import { FuriganaText } from "@/components/FuriganaText";
import { ModernSelect } from "@/components/ModernSelect";

interface QuickBookmarkModalProps {
  open: boolean;
  onClose: () => void;
  prefillTerm?: string;
  prefillExample?: string;
  prefillSourceUrl?: string;
}

const KOTOBA_POS = ["N", "V1", "V5", "V3", "いA", "なA", "Adv", "Exp"];
const BUNPOU_JLPT = ["N5", "N4", "N3", "N2", "N1", "Lainnya"];

export function QuickBookmarkModal({
  open,
  onClose,
  prefillTerm = "",
  prefillExample = "",
  prefillSourceUrl = "",
}: QuickBookmarkModalProps) {
  const [kind, setKind] = useState<"kotoba" | "bunpou">("kotoba");
  const [term, setTerm] = useState(prefillTerm);
  const [reading, setReading] = useState("");
  const [subLabel, setSubLabel] = useState("");
  const [meaning, setMeaning] = useState("");
  const [example, setExample] = useState(prefillExample);
  const [notes, setNotes] = useState("");
  const [sourceUrl, setSourceUrl] = useState(prefillSourceUrl);
  const [tags, setTags] = useState("");
  const [showDetails, setShowDetails] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!term.trim()) return;
    setSaving(true);
    setError(null);
    setSavedBanner(null);

    try {
      const res = await fetch("/api/inbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          term,
          reading,
          subLabel,
          meaning,
          example,
          notes,
          sourceUrl,
          tags,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan bookmark");

      setSavedBanner(`Tersimpan ke Bookmark: "${data.item.term}"`);
      setTerm("");
      setReading("");
      setSubLabel("");
      setMeaning("");
      setExample("");
      setNotes("");
      setSourceUrl("");
      setTags("");
      window.dispatchEvent(new CustomEvent("ngapal:bookmark-added"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3 pb-2 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-2">
            <Bookmark className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-base font-bold tracking-tight">
              Simpan ke Bookmark
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Tutup"
            className="w-8 h-8 rounded-lg border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {savedBanner && (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{savedBanner}</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-100 dark:bg-stone-900/70 border border-stone-200/80 dark:border-stone-800">
            {(["kotoba", "bunpou"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setKind(k);
                  setSubLabel("");
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  kind === k
                    ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs"
                    : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
                }`}
              >
                {k === "kotoba" ? "Kotoba (Kosakata)" : "Bunpou (Tata Bahasa)"}
              </button>
            ))}
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5">
                {kind === "kotoba" ? "Kata (Kanji / Kana)" : "Pola Kalimat"}
                <span className="text-rose-500 ml-0.5">*</span>
              </label>
              <input
                type="text"
                required
                autoFocus
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder={
                  kind === "kotoba" ? "contoh: 覚える" : "contoh: ～てばかりいる"
                }
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] focus:bg-white dark:focus:bg-[#18181B] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5">
                {kind === "kotoba" ? "Cara Baca (Opsional)" : "Koneksi (Opsional)"}
              </label>
              <input
                type="text"
                value={reading}
                onChange={(e) => setReading(e.target.value)}
                placeholder={
                  kind === "kotoba"
                    ? "contoh: おぼえる"
                    : "contoh: Vて + ばかりいる"
                }
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] focus:bg-white dark:focus:bg-[#18181B] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200 transition-colors"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                showDetails ? "rotate-180" : ""
              }`}
            />
            {showDetails
              ? "Sembunyikan detail tambahan"
              : "Tambah detail opsional (arti, contoh, tag...)"}
          </button>

          {showDetails && (
            <div className="space-y-3 pt-1">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5">
                    Arti
                  </label>
                  <input
                    type="text"
                    value={meaning}
                    onChange={(e) => setMeaning(e.target.value)}
                    placeholder="Arti dalam bahasa Indonesia..."
                    className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] focus:bg-white dark:focus:bg-[#18181B] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5">
                    {kind === "kotoba" ? "Jenis Kata" : "Level JLPT"}
                  </label>
                  <ModernSelect
                    options={kind === "kotoba" ? KOTOBA_POS : BUNPOU_JLPT}
                    value={subLabel}
                    onChange={setSubLabel}
                    placeholder="Pilih..."
                    emptyLabel="Tidak dipilih"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5">
                  Contoh Kalimat (+ Furigana)
                </label>
                <textarea
                  rows={2}
                  value={example}
                  onChange={(e) => setExample(e.target.value)}
                  placeholder="毎日[まいにち]単語[たんご]を覚[おぼ]えます。"
                  className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] focus:bg-white dark:focus:bg-[#18181B] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
              </div>

              {example && (
                <div className="rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/25 p-2.5 text-xs">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent)] mb-1">
                    Preview Furigana
                  </div>
                  <FuriganaText text={example} className="leading-relaxed text-sm" />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5">
                  Catatan / Nuansa
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Catatan tambahan (opsional)..."
                  className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] focus:bg-white dark:focus:bg-[#18181B] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="URL sumber (opsional)"
                  className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
                <input
                  type="text"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="Tag (pisah koma, opsional)"
                  className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold text-xs shadow-xs transition-colors disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {saving ? "Menyimpan..." : "Simpan ke Bookmark"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
