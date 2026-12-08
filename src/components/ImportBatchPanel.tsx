"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  Search,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";
import { FuriganaText } from "@/components/FuriganaText";
import { parseFieldDefsJson, type FieldDef, type NoteFields } from "@/lib/types";

interface NoteTypeOption {
  id: string;
  name: string;
  fieldsJson: string;
  frontField: string;
  backField: string;
}

interface PreviewItem {
  fields: NoteFields;
  tags: string;
  sourceFile: string;
}

interface FileSummary {
  fileName: string;
  count: number;
  format: string;
}

interface ImportBatchPanelProps {
  decks: DeckSelectItem[];
  noteTypes: NoteTypeOption[];
  defaultDeckId?: string;
  defaultNoteTypeId?: string;
  onSuccess?: (count: number, deckId: string) => void;
  onDeckCreated?: (deck: DeckSelectItem) => void;
  onClose?: () => void;
}

export function ImportBatchPanel({
  decks,
  noteTypes,
  defaultDeckId = "",
  defaultNoteTypeId = "",
  onSuccess,
  onDeckCreated,
  onClose,
}: ImportBatchPanelProps) {
  const [createdDecks, setCreatedDecks] = useState<DeckSelectItem[]>([]);
  const localDecks = useMemo(() => {
    const ids = new Set(decks.map((d) => d.id));
    return [...decks, ...createdDecks.filter((d) => !ids.has(d.id))];
  }, [decks, createdDecks]);
  const [deckId, setDeckId] = useState(defaultDeckId || decks[0]?.id || "");
  const [noteTypeId, setNoteTypeId] = useState(
    defaultNoteTypeId || noteTypes[0]?.id || ""
  );
  const [files, setFiles] = useState<File[]>([]);
  const [rawText, setRawText] = useState("");
  const [hasHeader, setHasHeader] = useState(false);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewItems, setPreviewItems] = useState<PreviewItem[] | null>(null);
  const [fileSummaries, setFileSummaries] = useState<FileSummary[]>([]);
  const [checkedIndices, setCheckedIndices] = useState<Set<number>>(new Set());
  const [previewQuery, setPreviewQuery] = useState("");
  const [previewPage, setPreviewPage] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!deckId && (defaultDeckId || localDecks[0]?.id)) {
      setDeckId(defaultDeckId || localDecks[0].id);
    }
  }, [deckId, localDecks, defaultDeckId]);

  useEffect(() => {
    if (!noteTypeId && (defaultNoteTypeId || noteTypes[0]?.id)) {
      setNoteTypeId(defaultNoteTypeId || noteTypes[0].id);
    }
  }, [defaultNoteTypeId, noteTypeId, noteTypes]);

  const selectedNt = noteTypes.find((nt) => nt.id === noteTypeId);
  const fieldDefs: FieldDef[] = selectedNt
    ? parseFieldDefsJson(selectedNt.fieldsJson)
    : [];

  async function handlePreview(e: React.FormEvent) {
    e.preventDefault();
    if (!noteTypeId || (files.length === 0 && !rawText.trim())) return;

    setPreviewLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setPreviewItems(null);

    try {
      const formData = new FormData();
      formData.append("noteTypeId", noteTypeId);
      formData.append("hasHeader", String(hasHeader));
      for (const f of files) {
        formData.append("files", f);
      }
      if (files.length === 0 && rawText.trim()) {
        formData.append("text", rawText);
      }

      const res = await fetch("/api/import/preview", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memproses preview");

      const items: PreviewItem[] = data.items ?? [];
      setPreviewItems(items);
      setFileSummaries(data.files ?? []);
      setCheckedIndices(new Set(items.map((_, idx) => idx)));
      setPreviewQuery("");
      setPreviewPage(0);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal preview data");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleConfirmImport() {
    if (!previewItems || !deckId || !noteTypeId) return;
    const selected = previewItems.filter((_, idx) => checkedIndices.has(idx));
    if (selected.length === 0) return;

    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deckId,
          noteTypeId,
          items: selected,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Import gagal");

      setSuccessMsg(
        `Berhasil menyimpan ${data.importedCount} kartu ke deck!`
      );
      setPreviewItems(null);
      setFileSummaries([]);
      setFiles([]);
      setRawText("");
      window.dispatchEvent(new CustomEvent("ngapal:note-added"));
      onSuccess?.(data.importedCount, deckId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  }

  function toggleRow(idx: number) {
    setCheckedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }

  const allChecked =
    previewItems !== null &&
    previewItems.length > 0 &&
    checkedIndices.size === previewItems.length;

  return (
    <div className="space-y-4">
      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
          {errorMsg}
        </div>
      )}

      {/* Step 1: Target Deck, NoteType & Files/Text */}
      {!previewItems ? (
        <form onSubmit={handlePreview} className="space-y-3.5">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-stone-500 mb-1">
                Deck Tujuan
              </label>
              <DeckSelect
                decks={localDecks}
                value={deckId}
                onChange={setDeckId}
                placeholder="Pilih deck..."
                allowCreate
                onDeckCreated={(newDeck) => {
                  setCreatedDecks((prev) =>
                    prev.some((d) => d.id === newDeck.id) ? prev : [...prev, newDeck]
                  );
                  setDeckId(newDeck.id);
                  onDeckCreated?.(newDeck);
                }}
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-500 mb-1">
                Tipe Catatan Target
              </label>
              <div className="flex flex-wrap gap-1.5">
                {noteTypes.map((nt) => (
                  <button
                    key={nt.id}
                    type="button"
                    onClick={() => setNoteTypeId(nt.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                      nt.id === noteTypeId
                        ? "bg-amber-400 text-stone-950 border-amber-400 font-semibold"
                        : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800"
                    }`}
                  >
                    {nt.name}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {fieldDefs.length > 0 && (
            <div className="rounded-xl bg-stone-50 dark:bg-stone-900/60 px-3 py-2 text-[11px] text-stone-500 dark:text-stone-400">
              <span className="font-semibold">Urutan kolom: </span>
              {fieldDefs.map((f, i) => `${i + 1}. ${f.label}`).join(" → ")}
            </div>
          )}

          {/* Multi-file Batch Upload */}
          <div>
            <label className="flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-stone-300 dark:border-stone-700 p-4 cursor-pointer hover:border-amber-400 transition-colors">
              <Upload className="w-5 h-5 text-stone-400" />
              <span className="text-xs font-medium text-stone-600 dark:text-stone-300 text-center">
                Pilih 1 atau banyak file sekaligus (Batch: .apkg, .txt Anki, .csv, .tsv)
              </span>
              <input
                type="file"
                multiple
                accept=".apkg,.csv,.tsv,.txt"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  if (picked.length > 0) setFiles((prev) => [...prev, ...picked]);
                }}
                className="hidden"
              />
            </label>

            {files.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {files.map((f, idx) => (
                  <span
                    key={`${f.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stone-100 dark:bg-stone-800 text-[11px] font-medium"
                  >
                    <FileSpreadsheet className="w-3 h-3 text-amber-500" />
                    {f.name}
                    <button
                      type="button"
                      onClick={() =>
                        setFiles((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-stone-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Or Paste Batch Text */}
          <textarea
            rows={4}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            disabled={files.length > 0}
            placeholder={`Atau tempel batch teks CSV/TSV/Anki di sini:\n適性\tてきせい\tBakat alami\t彼[かれ]は適性[てきせい]がある。`}
            className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-amber-400 disabled:opacity-50"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-stone-600 dark:text-stone-300 cursor-pointer">
              <input
                type="checkbox"
                checked={hasHeader}
                onChange={(e) => setHasHeader(e.target.checked)}
                className="rounded border-stone-300 text-amber-500"
              />
              Lewati baris pertama (header)
            </label>

            <div className="flex gap-2 ml-auto">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl text-xs text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  Tutup
                </button>
              )}
              <button
                type="submit"
                disabled={
                  previewLoading || (files.length === 0 && !rawText.trim())
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-semibold disabled:opacity-40 transition-colors"
              >
                <Eye className="w-3.5 h-3.5" />
                {previewLoading ? "Memproses..." : "Preview Data"}
              </button>
            </div>
          </div>
        </form>
      ) : (
        /* Step 2: Detailed Preview Table Before Saving */
        (() => {
          const PAGE_SIZE = 100;
          const visibleColumns = fieldDefs.filter(
            (def) =>
              def.required ||
              def.key === selectedNt?.frontField ||
              def.key === selectedNt?.backField ||
              previewItems.some((it) => Boolean(it.fields[def.key]?.trim()))
          );
          const showSourceCol = fileSummaries.length > 1;
          const q = previewQuery.trim().toLowerCase();
          const indexedItems = previewItems.map((item, idx) => ({ item, idx }));
          const filteredItems = q
            ? indexedItems.filter(({ item }) =>
                Object.values(item.fields)
                  .join(" ")
                  .toLowerCase()
                  .includes(q)
              )
            : indexedItems;
          const totalPages = Math.max(
            1,
            Math.ceil(filteredItems.length / PAGE_SIZE)
          );
          const safePage = Math.min(previewPage, totalPages - 1);
          const pageStart = safePage * PAGE_SIZE;
          const pageRows = filteredItems.slice(
            pageStart,
            pageStart + PAGE_SIZE
          );
          const targetDeckName =
            localDecks.find((d) => d.id === deckId)?.name ?? "Deck";

          return (
            <div className="space-y-3">
              {/* Detailed Summary Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/70 border border-stone-200/80 dark:border-stone-800 px-3 py-2">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    Total Kata / Kartu
                  </div>
                  <div className="text-base font-bold tabular-nums text-stone-900 dark:text-stone-50">
                    {previewItems.length.toLocaleString("id-ID")}
                  </div>
                </div>
                <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/70 border border-stone-200/80 dark:border-stone-800 px-3 py-2">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    Dipilih Disimpan
                  </div>
                  <div className="text-base font-bold tabular-nums text-amber-600 dark:text-amber-400">
                    {checkedIndices.size.toLocaleString("id-ID")}
                  </div>
                </div>
                <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/70 border border-stone-200/80 dark:border-stone-800 px-3 py-2">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    Deck Tujuan
                  </div>
                  <div className="text-xs sm:text-sm font-semibold truncate mt-0.5 text-stone-900 dark:text-stone-100">
                    {targetDeckName}
                  </div>
                </div>
                <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/70 border border-stone-200/80 dark:border-stone-800 px-3 py-2">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    Tipe & Kolom
                  </div>
                  <div className="text-xs sm:text-sm font-semibold truncate mt-0.5 text-stone-900 dark:text-stone-100">
                    {selectedNt?.name ?? "-"} · {visibleColumns.length} kolom
                  </div>
                </div>
              </div>

              {/* File Badges + Search + Select All */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {fileSummaries.map((fs, i) => (
                    <span
                      key={i}
                      className="px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold tabular-nums"
                    >
                      {fs.fileName}: {fs.count.toLocaleString("id-ID")} ({fs.format})
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-2.5">
                  <div className="relative flex-1 sm:w-52">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={previewQuery}
                      onChange={(e) => {
                        setPreviewQuery(e.target.value);
                        setPreviewPage(0);
                      }}
                      placeholder="Cari di preview..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCheckedIndices(
                        allChecked
                          ? new Set()
                          : new Set(previewItems.map((_, idx) => idx))
                      )
                    }
                    className="shrink-0 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                  >
                    {allChecked ? "Batal semua" : "Pilih semua"}
                  </button>
                </div>
              </div>

              {/* Structured Data Table */}
              <div className="max-h-96 overflow-auto rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-stone-100/95 dark:bg-zinc-900/95 backdrop-blur-xs border-b border-stone-200 dark:border-stone-800 text-[11px] font-semibold uppercase tracking-wider text-stone-600 dark:text-stone-300">
                    <tr>
                      <th className="w-9 px-3 py-2.5 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setCheckedIndices(
                              allChecked
                                ? new Set()
                                : new Set(previewItems.map((_, idx) => idx))
                            )
                          }
                          title={allChecked ? "Batal semua" : "Pilih semua"}
                          aria-label={allChecked ? "Batal semua" : "Pilih semua"}
                          className="inline-flex items-center justify-center"
                        >
                          {allChecked ? (
                            <CheckSquare className="w-4 h-4 text-amber-500" />
                          ) : (
                            <Square className="w-4 h-4 text-stone-400" />
                          )}
                        </button>
                      </th>
                      <th className="w-12 px-2.5 py-2.5 text-center">No.</th>
                      {visibleColumns.map((col) => (
                        <th
                          key={col.key}
                          className="px-3 py-2.5 whitespace-nowrap"
                        >
                          {col.label}
                        </th>
                      ))}
                      {showSourceCol && (
                        <th className="px-3 py-2.5 whitespace-nowrap">
                          Sumber
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80">
                    {pageRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={
                            2 + visibleColumns.length + (showSourceCol ? 1 : 0)
                          }
                          className="px-4 py-8 text-center text-stone-500 dark:text-stone-400"
                        >
                          Tidak ada data yang cocok dengan pencarian.
                        </td>
                      </tr>
                    ) : (
                      pageRows.map(({ item, idx }) => {
                        const checked = checkedIndices.has(idx);
                        return (
                          <tr
                            key={idx}
                            onClick={() => toggleRow(idx)}
                            className={`cursor-pointer transition-colors ${
                              checked
                                ? "bg-white dark:bg-[#18181B] hover:bg-stone-50 dark:hover:bg-zinc-900/70"
                                : "bg-stone-50/70 dark:bg-zinc-900/40 opacity-50 hover:opacity-75"
                            }`}
                          >
                            <td className="px-3 py-2.5 text-center align-top">
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-amber-500 inline-block" />
                              ) : (
                                <Square className="w-4 h-4 text-stone-400 inline-block" />
                              )}
                            </td>
                            <td className="px-2.5 py-2.5 text-center align-top tabular-nums text-stone-400 font-mono">
                              {idx + 1}
                            </td>
                            {visibleColumns.map((col) => {
                              const val = item.fields[col.key] ?? "";
                              const isFront = col.key === selectedNt?.frontField;
                              const isCompactCol =
                                col.key === "reading" ||
                                col.key === "partOfSpeech" ||
                                col.key === "jlptLevel";

                              return (
                                <td
                                  key={col.key}
                                  title={val}
                                  className={`px-3 py-2.5 align-top ${
                                    isFront
                                      ? "font-bold text-stone-900 dark:text-stone-50 min-w-[120px] whitespace-nowrap"
                                      : isCompactCol
                                        ? "text-indigo-600 dark:text-indigo-400 whitespace-nowrap"
                                        : "text-stone-700 dark:text-stone-300 min-w-[180px] max-w-[320px]"
                                  }`}
                                >
                                  {val ? (
                                    <div
                                      className={
                                        isFront || isCompactCol
                                          ? ""
                                          : "line-clamp-2 whitespace-pre-wrap"
                                      }
                                    >
                                      <FuriganaText text={val} mode="show" />
                                    </div>
                                  ) : (
                                    <span className="text-stone-300 dark:text-zinc-700">
                                      —
                                    </span>
                                  )}
                                </td>
                              );
                            })}
                            {showSourceCol && (
                              <td className="px-3 py-2.5 align-top text-[11px] text-stone-400 whitespace-nowrap">
                                {item.sourceFile}
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination Bar */}
              {filteredItems.length > PAGE_SIZE && (
                <div className="flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                  <span>
                    Menampilkan {(pageStart + 1).toLocaleString("id-ID")}–
                    {Math.min(
                      pageStart + PAGE_SIZE,
                      filteredItems.length
                    ).toLocaleString("id-ID")}{" "}
                    dari {filteredItems.length.toLocaleString("id-ID")} kartu
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safePage === 0}
                      onClick={() => setPreviewPage((p) => Math.max(0, p - 1))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      Prev
                    </button>
                    <span className="px-2 font-medium">
                      {safePage + 1} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages - 1}
                      onClick={() =>
                        setPreviewPage((p) => Math.min(totalPages - 1, p + 1))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-40"
                    >
                      Next
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Footer Actions */}
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPreviewItems(null)}
                  className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium hover:bg-stone-100 dark:hover:bg-zinc-800"
                >
                  ← Ubah File / Teks
                </button>

                <button
                  type="button"
                  disabled={saving || checkedIndices.size === 0}
                  onClick={handleConfirmImport}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-semibold disabled:opacity-40 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {saving
                    ? "Menyimpan..."
                    : `Simpan ${checkedIndices.size.toLocaleString("id-ID")} Kartu`}
                </button>
              </div>
            </div>
          );
        })()
      )}
    </div>
  );
}
