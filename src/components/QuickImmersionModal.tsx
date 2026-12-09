"use client";

import React, { useEffect, useState } from "react";
import { BookOpen, CheckCircle2, Plus, Trash2, Video, X } from "lucide-react";
import { ModernSelect } from "@/components/ModernSelect";

export interface QuizQuestion {
  question: string;
  answer: string;
}

interface QuickImmersionModalProps {
  open: boolean;
  onClose: () => void;
  defaultDate?: string;
  onCreated?: () => void;
}

const JLPT_LEVELS = ["N5", "N4", "N3", "N2", "N1", "Umum"];

export function QuickImmersionModal({
  open,
  onClose,
  defaultDate = "",
  onCreated,
}: QuickImmersionModalProps) {
  const [kind, setKind] = useState<"dokkai" | "douga">("dokkai");
  const [title, setTitle] = useState("");
  const [jlptLevel, setJlptLevel] = useState("");
  const [scheduledDate, setScheduledDate] = useState(defaultDate);
  const [sourceUrl, setSourceUrl] = useState("");
  const [content, setContent] = useState("");
  const [translation, setTranslation] = useState("");
  const [notes, setNotes] = useState("");
  const [tags, setTags] = useState("");
  const [quizItems, setQuizItems] = useState<QuizQuestion[]>([]);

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
    if (!title.trim()) return;
    setSaving(true);
    setError(null);
    setSavedBanner(null);

    try {
      const cleanQuiz = quizItems.filter((q) => q.question.trim());
      const res = await fetch("/api/immersion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          title,
          jlptLevel,
          scheduledDate: scheduledDate || defaultDate,
          sourceUrl,
          content,
          translation,
          notes,
          tags,
          quizJson: cleanQuiz.length > 0 ? JSON.stringify(cleanQuiz) : "",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan materi");

      setSavedBanner(`Tersimpan: "${data.item.title}"`);
      setTitle("");
      setJlptLevel("");
      setSourceUrl("");
      setContent("");
      setTranslation("");
      setNotes("");
      setTags("");
      setQuizItems([]);
      window.dispatchEvent(new CustomEvent("ngapal:immersion-added"));
      onCreated?.();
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
        className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-3 pb-2 border-b border-stone-100 dark:border-stone-800">
          <div className="flex items-center gap-2">
            {kind === "dokkai" ? (
              <BookOpen className="w-4 h-4 text-[var(--accent)]" />
            ) : (
              <Video className="w-4 h-4 text-rose-500" />
            )}
            <h2 className="text-base font-bold tracking-tight">
              Tambah Materi Immersion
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
            <button
              type="button"
              onClick={() => setKind("dokkai")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                kind === "dokkai"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs"
                  : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Dokkai (Artikel Bacaan)
            </button>
            <button
              type="button"
              onClick={() => setKind("douga")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                kind === "douga"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs"
                  : "text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100"
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              Douga (Video / Choukai)
            </button>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1.5">
                Judul Materi <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  kind === "dokkai"
                    ? "contoh: NHK Easy News - Berita..."
                    : "contoh: JLPT N3 Choukai Practice #1"
                }
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1.5">
                Level JLPT
              </label>
              <ModernSelect
                options={JLPT_LEVELS}
                value={jlptLevel}
                onChange={setJlptLevel}
                placeholder="Pilih level..."
                emptyLabel="Tidak dipilih"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1.5">
                {kind === "dokkai" ? "URL Artikel (Opsional)" : "URL YouTube / Video"}
              </label>
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder={
                  kind === "dokkai"
                    ? "https://www3.nhk.or.jp/news/easy/..."
                    : "https://www.youtube.com/watch?v=..."
                }
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1.5">
                Target Tanggal Belajar
              </label>
              <input
                type="date"
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1.5">
              {kind === "dokkai"
                ? "Teks Artikel Jepang (+ Furigana 漢字[かんじ])"
                : "Transkrip / Subtitle Jepang (+ Furigana 漢字[かんじ])"}
            </label>
            <textarea
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                kind === "dokkai"
                  ? "Tempel teks artikel bahasa Jepang di sini..."
                  : "Tempel transkrip audio/video di sini (bisa disembunyikan saat latihan dengar)..."
              }
              className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3.5 py-2.5 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1.5">
                Terjemahan / Ringkasan
              </label>
              <textarea
                rows={2}
                value={translation}
                onChange={(e) => setTranslation(e.target.value)}
                placeholder="Terjemahan atau inti isi materi..."
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 mb-1.5">
                Catatan Belajar
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Poin penting, kecepatan bicara, dll..."
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
          </div>

          {/* Optional Comprehension Questions */}
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                Soal Pemahaman (Opsional)
              </span>
              <button
                type="button"
                onClick={() =>
                  setQuizItems((prev) => [...prev, { question: "", answer: "" }])
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Soal
              </button>
            </div>
            {quizItems.map((q, idx) => (
              <div
                key={idx}
                className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200 dark:border-stone-800 p-2.5 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={q.question}
                    onChange={(e) =>
                      setQuizItems((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, question: e.target.value } : item
                        )
                      )
                    }
                    placeholder={`Pertanyaan ${idx + 1}...`}
                    className="flex-1 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setQuizItems((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="p-1 text-stone-400 hover:text-rose-500 dark:hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <input
                  type="text"
                  value={q.answer}
                  onChange={(e) =>
                    setQuizItems((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, answer: e.target.value } : item
                      )
                    )
                  }
                  placeholder="Kunci jawaban / penjelasan..."
                  className="w-full rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] px-2.5 py-1.5 text-xs"
                />
              </div>
            ))}
          </div>

          <input
            type="text"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="Tag (pisah koma, opsional: nhk, berita, jlpt)"
            className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />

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
              {saving ? "Menyimpan..." : "Simpan Materi"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
