"use client";

import React, { useEffect, useState } from "react";
import {
  Play,
  Plus,
  RotateCcw,
  Save,
  Sliders,
  Trash2,
} from "lucide-react";

interface TuningConfig {
  lexicalBypassThreshold: number;
  correctSimilarityThreshold: number;
  almostSimilarityThreshold: number;
  timeoutMs: number;
}

interface TestCaseRow {
  id: string;
  userInput: string;
  targetMeaning: string;
  notes?: string;
  contextSentence?: string;
}

interface TestResultRow {
  userInput: string;
  targetMeaning: string;
  verdict: "correct" | "almost" | "wrong";
  score: number;
  lexicalScore?: number;
  semanticSimilarity?: number;
  matchMethod?: string;
  matchedSource?: string;
  matchedTarget: string;
  reason?: string;
  latencyMs: number;
}

const DEFAULT_CASES: TestCaseRow[] = [
  { id: "c1", userInput: "terus menerus", targetMeaning: "terus-menerus melakukan... / bukan berarti..." },
  { id: "c2", userInput: "poin, nilai", targetMeaning: "① Poin / Nilai\n② Poin penting / Inti" },
  { id: "c3", userInput: "perwat", targetMeaning: "Perawat" },
  { id: "c4", userInput: "santap malam", targetMeaning: "makan malam" },
  {
    id: "c5",
    userInput: "meminta arahan",
    targetMeaning: "① Memohon atau meminta (arahan, petunjuk, keputusan, dukungan) kepada pihak yang lebih tinggi.",
    notes: "Kolokasi bisnis wajib: 指示を仰ぐ (meminta arahan), 判断を仰ぐ (meminta keputusan).",
    contextSentence: "① 重要な案件なので、部長の指示を仰ぎたいと思います。\nKarena ini proyek penting, saya ingin **memohon** arahan dari kepala departemen.",
  },
  {
    id: "c6",
    userInput: "jelek",
    targetMeaning: "Sulit dilihat / tidak jelas terbaca",
    notes: "Hati-hati dengan kanji 醜い (みにくい) yang berarti jelek/buruk rupa. Kata ini khusus untuk masalah visibilitas.",
    contextSentence: "Karena tulisan di dokumen ini kecil dan sulit dilihat, tolong ubah ke ukuran font yang sedikit lebih besar.",
  },
  { id: "c7", userInput: "tidur", targetMeaning: "makan" },
];

export function SemanticTuningClient() {
  const [config, setConfig] = useState<TuningConfig>({
    lexicalBypassThreshold: 0.82,
    correctSimilarityThreshold: 0.72,
    almostSimilarityThreshold: 0.52,
    timeoutMs: 12000,
  });
  const [modelStatus, setModelStatus] = useState<string>("idle");
  const [cachedTargets, setCachedTargets] = useState<number>(0);
  const [cases, setCases] = useState<TestCaseRow[]>(DEFAULT_CASES);
  const [results, setResults] = useState<TestResultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/dev/semantic-tuning")
      .then((r) => r.json())
      .then((data) => {
        if (data.config) setConfig(data.config);
        if (data.modelInfo) {
          setModelStatus(data.modelInfo.status);
          setCachedTargets(data.modelInfo.cachedTargets ?? 0);
        }
      })
      .catch(() => setError("Gagal memuat konfigurasi tuning."))
      .finally(() => setLoading(false));
  }, []);

  async function runTestBatch() {
    const validCases = cases
      .map((c) => ({
        userInput: c.userInput.trim(),
        targetMeaning: c.targetMeaning.trim(),
        ...(c.notes?.trim() ? { notes: c.notes.trim() } : {}),
        ...(c.contextSentence?.trim()
          ? { contextSentence: c.contextSentence.trim() }
          : {}),
      }))
      .filter((c) => c.userInput && c.targetMeaning);

    if (validCases.length === 0) return;

    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/dev/semantic-tuning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "test",
          cases: validCases,
          config,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal menjalankan uji semantik.");
        return;
      }
      setResults(data.results ?? []);
      if (data.modelInfo) {
        setModelStatus(data.modelInfo.status);
        setCachedTargets(data.modelInfo.cachedTargets ?? 0);
      }
    } catch {
      setError("Gagal terhubung ke endpoint tuning.");
    } finally {
      setRunning(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/dev/semantic-tuning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          config,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Gagal menyimpan konfigurasi.");
        return;
      }
      setConfig(data.config);
      setNotice("Parameter tuning disimpan ke .cache/semantic-tuning.json dan langsung aktif.");
    } catch {
      setError("Gagal menyimpan konfigurasi.");
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/dev/semantic-tuning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset" }),
      });
      const data = await res.json();
      if (res.ok && data.config) {
        setConfig(data.config);
        setNotice("Parameter dikembalikan ke nilai default.");
      }
    } catch {
      setError("Gagal mereset konfigurasi.");
    } finally {
      setSaving(false);
    }
  }

  function addCaseRow() {
    setCases((prev) => [
      ...prev,
      { id: `c-${Date.now()}`, userInput: "", targetMeaning: "" },
    ]);
  }

  function removeCaseRow(id: string) {
    setCases((prev) => prev.filter((c) => c.id !== id));
  }

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto p-6 text-sm text-stone-500 dark:text-stone-400">
        Memuat Dev Tuning Console...
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[11px] font-semibold mb-1.5">
            DEV MODE ONLY
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--foreground)] flex items-center gap-2">
            <Sliders className="w-5 h-5 text-[var(--accent)]" />
            Semantic Grader Tuning
          </h1>
        </div>
        <div className="text-xs text-[var(--muted)]">
          Model:{" "}
          <span className="font-semibold text-[var(--foreground)]">
            {modelStatus}
          </span>{" "}
          • Cache target: {cachedTargets}
        </div>
      </div>

      {/* Parameter Sliders */}
      <div className="rounded-2xl bg-[var(--surface)] dark:bg-[#18181B] border border-[var(--border)] p-5 space-y-4 shadow-xs">
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-[var(--foreground)]">
                Lexical Bypass Threshold
              </span>
              <span className="font-mono text-[var(--accent)]">
                {config.lexicalBypassThreshold.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={1.0}
              step={0.01}
              value={config.lexicalBypassThreshold}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  lexicalBypassThreshold: Number(e.target.value),
                }))
              }
              className="w-full accent-[var(--accent)]"
            />
            <p className="text-[11px] text-[var(--muted)]">
              Skor Layer 1 ≥ nilai ini langsung lulus tanpa memanggil AI semantik.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-[var(--foreground)]">
                Correct Similarity Threshold
              </span>
              <span className="font-mono text-[var(--accent)]">
                {config.correctSimilarityThreshold.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={0.95}
              step={0.01}
              value={config.correctSimilarityThreshold}
              onChange={(e) => {
                const next = Number(e.target.value);
                setConfig((prev) => ({
                  ...prev,
                  correctSimilarityThreshold: next,
                  almostSimilarityThreshold: Math.min(
                    prev.almostSimilarityThreshold,
                    Number((next - 0.04).toFixed(2))
                  ),
                }));
              }}
              className="w-full accent-[var(--accent)]"
            />
            <p className="text-[11px] text-[var(--muted)]">
              Cosine similarity ≥ nilai ini dianggap Tepat (Good).
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-[var(--foreground)]">
                Almost Similarity Threshold
              </span>
              <span className="font-mono text-[var(--accent)]">
                {config.almostSimilarityThreshold.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0.3}
              max={0.88}
              step={0.01}
              value={config.almostSimilarityThreshold}
              onChange={(e) => {
                const next = Number(e.target.value);
                setConfig((prev) => ({
                  ...prev,
                  almostSimilarityThreshold: next,
                  correctSimilarityThreshold: Math.max(
                    prev.correctSimilarityThreshold,
                    Number((next + 0.04).toFixed(2))
                  ),
                }));
              }}
              className="w-full accent-[var(--accent)]"
            />
            <p className="text-[11px] text-[var(--muted)]">
              Cosine similarity ≥ nilai ini dianggap Hampir (Hard).
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-[var(--foreground)]">
                Inference Timeout (ms)
              </span>
              <span className="font-mono text-[var(--accent)]">
                {config.timeoutMs} ms
              </span>
            </div>
            <input
              type="range"
              min={1000}
              max={20000}
              step={500}
              value={config.timeoutMs}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  timeoutMs: Number(e.target.value),
                }))
              }
              className="w-full accent-[var(--accent)]"
            />
            <p className="text-[11px] text-[var(--muted)]">
              Batas waktu tunggu AI sebelum fallback ke skor Layer 1.
            </p>
          </div>
        </div>

        {notice && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
          <button
            type="button"
            disabled={running}
            onClick={runTestBatch}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50 transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            {running ? "Menguji..." : "Uji Semua Kasus"}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-zinc-900 hover:bg-stone-100 dark:hover:bg-zinc-800 text-stone-800 dark:text-stone-100 text-xs font-semibold disabled:opacity-50 transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            Simpan Parameter
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 hover:text-stone-900 dark:hover:text-stone-100 text-xs font-semibold disabled:opacity-50 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Default
          </button>
        </div>
      </div>

      {/* Test Cases Editor */}
      <div className="rounded-2xl bg-[var(--surface)] dark:bg-[#18181B] border border-[var(--border)] p-5 space-y-3 shadow-xs">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">
            Kasus Uji (Jawaban User vs Arti Target)
          </h2>
          <button
            type="button"
            onClick={addCaseRow}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Baris
          </button>
        </div>

        <div className="space-y-3">
          {cases.map((row) => (
            <div
              key={row.id}
              className="rounded-xl border border-stone-200/80 dark:border-stone-800 p-3 space-y-2"
            >
              <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-2">
                <input
                  type="text"
                  value={row.userInput}
                  onChange={(e) =>
                    setCases((prev) =>
                      prev.map((c) =>
                        c.id === row.id ? { ...c, userInput: e.target.value } : c
                      )
                    )
                  }
                  placeholder="Ketikan user..."
                  className="rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-xs text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
                <input
                  type="text"
                  value={row.targetMeaning}
                  onChange={(e) =>
                    setCases((prev) =>
                      prev.map((c) =>
                        c.id === row.id
                          ? { ...c, targetMeaning: e.target.value }
                          : c
                      )
                    )
                  }
                  placeholder="Arti target di kartu..."
                  className="rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-xs text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => removeCaseRow(row.id)}
                  title="Hapus baris"
                  aria-label="Hapus baris"
                  className="p-2 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-500 dark:text-stone-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-300 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={row.notes ?? ""}
                  onChange={(e) =>
                    setCases((prev) =>
                      prev.map((c) =>
                        c.id === row.id ? { ...c, notes: e.target.value } : c
                      )
                    )
                  }
                  placeholder="Opsional: Catatan / Nuansa (notes)..."
                  className="rounded-xl border border-stone-200/80 dark:border-stone-800 bg-transparent px-3 py-1.5 text-xs text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
                <input
                  type="text"
                  value={row.contextSentence ?? ""}
                  onChange={(e) =>
                    setCases((prev) =>
                      prev.map((c) =>
                        c.id === row.id
                          ? { ...c, contextSentence: e.target.value }
                          : c
                      )
                    )
                  }
                  placeholder="Opsional: Contoh kalimat (contextSentence)..."
                  className="rounded-xl border border-stone-200/80 dark:border-stone-800 bg-transparent px-3 py-1.5 text-xs text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Results Table */}
      {results.length > 0 && (
        <div className="rounded-2xl bg-[var(--surface)] dark:bg-[#18181B] border border-[var(--border)] p-5 space-y-3 shadow-xs overflow-x-auto">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">
            Hasil Evaluasi
          </h2>
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-stone-200 dark:border-stone-800 text-[var(--muted)]">
                <th className="py-2 pr-3">Input</th>
                <th className="py-2 pr-3">Target</th>
                <th className="py-2 pr-3">Verdict</th>
                <th className="py-2 pr-3">L1 Skor</th>
                <th className="py-2 pr-3">Cosine</th>
                <th className="py-2 pr-3">Final</th>
                <th className="py-2 pr-3">Metode</th>
                <th className="py-2 pr-3">Sumber</th>
                <th className="py-2">Latensi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {results.map((r, i) => (
                <tr key={`${r.userInput}-${i}`}>
                  <td className="py-2 pr-3 font-medium text-[var(--foreground)]">
                    {r.userInput}
                  </td>
                  <td className="py-2 pr-3 text-[var(--muted)]">
                    {r.targetMeaning}
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full font-semibold ${
                        r.verdict === "correct"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                          : r.verdict === "almost"
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                            : "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300"
                      }`}
                    >
                      {r.verdict}
                    </span>
                  </td>
                  <td className="py-2 pr-3 font-mono">
                    {r.lexicalScore !== undefined
                      ? `${Math.round(r.lexicalScore * 100)}%`
                      : "-"}
                  </td>
                  <td className="py-2 pr-3 font-mono">
                    {r.semanticSimilarity !== undefined
                      ? r.semanticSimilarity.toFixed(3)
                      : "-"}
                  </td>
                  <td className="py-2 pr-3 font-mono font-semibold">
                    {Math.round(r.score * 100)}%
                  </td>
                  <td className="py-2 pr-3 font-mono text-[var(--muted)]">
                    {r.matchMethod ?? "-"}
                  </td>
                  <td className="py-2 pr-3 font-mono text-[var(--muted)]">
                    {r.matchedSource ?? "meaning"}
                  </td>
                  <td className="py-2 font-mono text-[var(--muted)]">
                    {r.latencyMs} ms
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
