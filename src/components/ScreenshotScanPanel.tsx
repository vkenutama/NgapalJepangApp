"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  ClipboardPaste,
  Crop,
  Loader2,
  Plus,
  ScanText,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";
import { ScreenshotCropEditor, type ScreenshotCrop } from "@/components/ScreenshotCropEditor";
import {
  parseOcrTextToVocab,
  type JapaneseScriptType,
  type OcrSplitMode,
  type ParsedOcrVocabItem,
} from "@/lib/japanese-ocr-parser";
import { preprocessScreenshotForOcr } from "@/lib/ocr-image-preprocess";
import { parseFieldDefsJson } from "@/lib/types";
import type { Worker } from "tesseract.js";

let cachedJpnWorkerPromise: Promise<Worker> | null = null;

async function getCachedJapaneseWorker(): Promise<Worker> {
  if (!cachedJpnWorkerPromise) {
    cachedJpnWorkerPromise = (async () => {
      const { createWorker } = await import("tesseract.js");
      return createWorker("jpn", 1);
    })().catch((err) => {
      cachedJpnWorkerPromise = null;
      throw err;
    });
  }
  return cachedJpnWorkerPromise;
}

interface NoteTypeOption {
  id: string;
  name: string;
  kind: string;
  fieldsJson: string;
  frontField: string;
  backField: string;
}

interface ScreenshotScanPanelProps {
  decks?: DeckSelectItem[];
  noteTypes?: NoteTypeOption[];
  defaultDeckId?: string;
  defaultNoteTypeId?: string;
  saveTarget?: "deck" | "bookmark";
  allowCrop?: boolean;
  clipboardImage?: File | null;
  onDeckCreated?: (deck: DeckSelectItem) => void;
  onSuccess?: (importedCount: number, deckId: string) => void;
  onBookmarksSaved?: (savedCount: number) => void;
}

type OcrEngine = "tesseract" | "gemini";
type ScriptFilter = "all" | "kanji" | "katakana" | "hiragana";

const SCRIPT_BADGE: Record<JapaneseScriptType, { label: string; cls: string }> = {
  kanji: {
    label: "Kanji",
    cls: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
  },
  katakana: {
    label: "Katakana",
    cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  },
  hiragana: {
    label: "Hiragana",
    cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  },
  mixed: {
    label: "Campuran",
    cls: "bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-200",
  },
};

export function ScreenshotScanPanel({
  decks = [],
  noteTypes = [],
  defaultDeckId = "",
  defaultNoteTypeId = "",
  saveTarget = "deck",
  allowCrop = false,
  clipboardImage,
  onDeckCreated,
  onSuccess,
  onBookmarksSaved,
}: ScreenshotScanPanelProps) {
  const [localDecks, setLocalDecks] = useState<DeckSelectItem[]>(decks);
  const [deckId, setDeckId] = useState(defaultDeckId);
  const [noteTypeId, setNoteTypeId] = useState(defaultNoteTypeId);

  const [engine, setEngine] = useState<OcrEngine>("tesseract");
  const [geminiAvailable, setGeminiAvailable] = useState(false);
  const [scriptFilter, setScriptFilter] = useState<ScriptFilter>("all");
  const [splitMode, setSplitMode] = useState<OcrSplitMode>("line");
  const [enhanceContrast, setEnhanceContrast] = useState(true);
  const [verticalText, setVerticalText] = useState(false);

  const [originalImage, setOriginalImage] = useState<{ dataUrl: string; mimeType: string } | null>(null);
  const [croppedImage, setCroppedImage] = useState<{ dataUrl: string; area: ScreenshotCrop } | null>(null);
  const [editingCrop, setEditingCrop] = useState(false);
  const [readingImage, setReadingImage] = useState(false);
  const readerRef = useRef<FileReader | null>(null);
  const lastClipboardImage = useRef<File | null>(null);
  const imageBase64 = croppedImage?.dataUrl ?? originalImage?.dataUrl ?? null;
  const imageMimeType = croppedImage ? "image/png" : originalImage?.mimeType ?? "image/png";

  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<number>(0);
  const [scanStatus, setScanStatus] = useState<string>("");
  const [rawOcrText, setRawOcrText] = useState<string>("");
  const [items, setItems] = useState<ParsedOcrVocabItem[]>([]);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const clearScanResults = useCallback(() => {
    setItems([]);
    setRawOcrText("");
    setErrorMsg(null);
    setSuccessMsg(null);
  }, []);

  useEffect(() => () => {
    const reader = readerRef.current;
    readerRef.current = null;
    lastClipboardImage.current = null;
    reader?.abort();
  }, []);

  useEffect(() => {
    setLocalDecks(decks);
  }, [decks]);

  useEffect(() => {
    if (!deckId && defaultDeckId) setDeckId(defaultDeckId);
  }, [deckId, defaultDeckId]);

  useEffect(() => {
    if (!noteTypeId && defaultNoteTypeId) setNoteTypeId(defaultNoteTypeId);
  }, [noteTypeId, defaultNoteTypeId]);

  // Check if GEMINI_API_KEY is configured on server
  useEffect(() => {
    fetch("/api/ocr/screenshot")
      .then((r) => r.json())
      .then((d) => setGeminiAvailable(Boolean(d.geminiAvailable)))
      .catch(() => setGeminiAvailable(false));
  }, []);

  const loadImageFile = useCallback((file: File) => {
    if (scanning || saving) return;
    if (!file.type.startsWith("image/")) {
      setErrorMsg("File harus berupa gambar (.png, .jpg, .webp).");
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);

    const reader = new FileReader();
    readerRef.current?.abort();
    readerRef.current = reader;
    setReadingImage(true);
    reader.onload = () => {
      if (readerRef.current !== reader) return;
      readerRef.current = null;
      setReadingImage(false);
      const result = typeof reader.result === "string" ? reader.result : null;
      if (result) {
        setOriginalImage({ dataUrl: result, mimeType: file.type });
        setCroppedImage(null);
        setEditingCrop(false);
        clearScanResults();
      }
    };
    reader.onerror = () => {
      if (readerRef.current !== reader) return;
      readerRef.current = null;
      setReadingImage(false);
      setErrorMsg("Gambar tidak bisa dibaca. Coba pilih gambar lain.");
    };
    reader.readAsDataURL(file);
  }, [clearScanResults, saving, scanning]);

  useEffect(() => {
    if (!clipboardImage || lastClipboardImage.current === clipboardImage || scanning || saving) return;
    lastClipboardImage.current = clipboardImage;
    loadImageFile(clipboardImage);
  }, [clipboardImage, loadImageFile, saving, scanning]);

  // Global Ctrl+V paste support while Screenshot tab is active
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      if (scanning || saving) return;
      const clipItems = e.clipboardData?.items;
      if (!clipItems) return;
      for (let i = 0; i < clipItems.length; i++) {
        const item = clipItems[i];
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            loadImageFile(blob);
            break;
          }
        }
      }
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [loadImageFile, saving, scanning]);

  const handleScan = useCallback(async () => {
    if (editingCrop || readingImage || scanning || saving) return;
    if (!imageBase64) {
      setErrorMsg("Tempel (Ctrl+V) atau pilih gambar screenshot terlebih dahulu.");
      return;
    }

    setScanning(true);
    setScanProgress(0);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      if (engine === "gemini") {
        setScanStatus("Menganalisis screenshot dengan AI Vision...");
        const res = await fetch("/api/ocr/screenshot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageBase64,
            mimeType: imageMimeType,
            scriptFilter,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Gagal memproses dengan AI Vision");
        }
        const extracted: ParsedOcrVocabItem[] = data.items ?? [];
        setItems(extracted);
        if (extracted.length === 0) {
          setErrorMsg("Tidak ada kata Jepang yang terdeteksi dari gambar ini.");
        }
      } else {
        setScanStatus("Memproses gambar untuk Kanji...");
        const processedDataUrl = await preprocessScreenshotForOcr(imageBase64, {
          enhanceContrast,
        });
        setScanStatus("Menyiapkan mesin OCR Jepang...");
        setScanProgress(30);
        const worker = await getCachedJapaneseWorker();
        const { PSM } = await import("tesseract.js");
        await worker.setParameters({
          tessedit_pageseg_mode: verticalText
            ? PSM.SINGLE_BLOCK_VERT_TEXT
            : PSM.AUTO,
          preserve_interword_spaces: "0",
        });
        setScanStatus("Membaca Kanji / Kana...");
        setScanProgress(65);
        const result = await worker.recognize(processedDataUrl);
        setScanProgress(100);
        const text = result.data.text ?? "";
        setRawOcrText(text);
        const parsed = parseOcrTextToVocab(text, splitMode);
        setItems(parsed);
        if (parsed.length === 0) {
          setErrorMsg(
            "Teks Jepang belum terdeteksi jelas. Coba crop lebih dekat ke kotoba atau gunakan AI Vision."
          );
        }
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal melakukan scan screenshot."
      );
    } finally {
      setScanning(false);
      setScanStatus("");
    }
  }, [
    editingCrop,
    engine,
    enhanceContrast,
    imageBase64,
    imageMimeType,
    readingImage,
    saving,
    scanning,
    scriptFilter,
    splitMode,
    verticalText,
  ]);

  const filteredItems = useMemo(() => {
    if (scriptFilter === "all") return items;
    return items.filter(
      (item) =>
        item.scriptType === scriptFilter ||
        (scriptFilter === "kanji" && item.scriptType === "mixed")
    );
  }, [items, scriptFilter]);

  const selectedItems = useMemo(
    () => filteredItems.filter((item) => item.selected && item.expression.trim()),
    [filteredItems]
  );

  const activeNoteType = useMemo(
    () => noteTypes.find((nt) => nt.id === noteTypeId) ?? noteTypes[0],
    [noteTypeId, noteTypes]
  );

  const handleSaveToBookmarks = useCallback(async () => {
    if (selectedItems.length === 0) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      let savedCount = 0;
      for (const item of selectedItems) {
        const res = await fetch("/api/inbox", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "kotoba",
            term: item.expression.trim(),
            reading: item.reading.trim(),
            meaning: item.meaning.trim(),
            tags: "ocr-screenshot",
          }),
        });
        if (res.ok) savedCount++;
      }

      if (savedCount === 0) {
        throw new Error("Gagal menyimpan item ke Bookmark.");
      }

      setSuccessMsg(
        `Berhasil menambahkan ${savedCount} kotoba dari screenshot ke Bookmark!`
      );
      setItems([]);
      setOriginalImage(null);
      setCroppedImage(null);
      setRawOcrText("");
      window.dispatchEvent(new CustomEvent("ngapal:bookmark-added"));
      onBookmarksSaved?.(savedCount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menyimpan.");
    } finally {
      setSaving(false);
    }
  }, [onBookmarksSaved, selectedItems]);

  const handleSaveToDeck = useCallback(async () => {
    if (!deckId || !activeNoteType || selectedItems.length === 0) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const fieldDefs = parseFieldDefsJson(activeNoteType.fieldsJson);
      const hasReadingField = fieldDefs.some((d) => d.key === "reading");

      const payloadItems = selectedItems.map((item) => {
        const fields: Record<string, string> = {};
        for (const def of fieldDefs) {
          if (def.defaultValue) fields[def.key] = def.defaultValue;
        }
        fields[activeNoteType.frontField] = item.expression.trim();
        fields[activeNoteType.backField] = item.meaning.trim() || "-";
        if (hasReadingField && item.reading.trim()) {
          fields.reading = item.reading.trim();
        }
        return {
          fields,
          tags: "ocr-screenshot",
        };
      });

      const res = await fetch("/api/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deckId,
          noteTypeId: activeNoteType.id,
          items: payloadItems,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan ke deck");

      setSuccessMsg(
        `Berhasil menambahkan ${data.importedCount} kotoba dari screenshot ke deck!`
      );
      setItems([]);
      setOriginalImage(null);
      setCroppedImage(null);
      setRawOcrText("");
      window.dispatchEvent(new CustomEvent("ngapal:note-added"));
      onSuccess?.(data.importedCount, deckId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menyimpan.");
    } finally {
      setSaving(false);
    }
  }, [activeNoteType, deckId, onSuccess, selectedItems]);

  function updateItem(id: string, patch: Partial<ParsedOcrVocabItem>) {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  }

  function addEmptyRow() {
    setItems((prev) => [
      ...prev,
      {
        id: `manual-${Date.now()}`,
        expression: "",
        reading: "",
        meaning: "",
        scriptType: "kanji",
        selected: true,
      },
    ]);
  }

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

      {/* Target Deck & NoteType (hidden when saving directly to Bookmark) */}
      {saveTarget === "deck" && (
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
              setLocalDecks((prev) =>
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
                    ? "bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] font-semibold"
                    : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                }`}
              >
                {nt.name}
              </button>
            ))}
          </div>
        </div>
      </div>
      )}
      {/* OCR Engine & Script Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/80 dark:border-stone-800 p-2.5">
        <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-stone-200/70 dark:bg-stone-800 text-xs">
          <button
            type="button"
            onClick={() => setEngine("tesseract")}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold transition-colors ${
              engine === "tesseract"
                ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                : "text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100"
            }`}
          >
            <ScanText className="w-3.5 h-3.5" />
            Offline OCR
          </button>
          <button
            type="button"
            disabled={!geminiAvailable}
            onClick={() => setEngine("gemini")}
            title={
              geminiAvailable
                ? "Gunakan Gemini Vision (akurat untuk furigana & teks vertikal)"
                : "Tambahkan GEMINI_API_KEY di file .env untuk mengaktifkan AI Vision"
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold transition-colors disabled:opacity-45 ${
              engine === "gemini"
                ? "bg-white dark:bg-[#18181B] text-indigo-600 dark:text-indigo-300 shadow-xs"
                : "text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI Vision {!geminiAvailable && "(Butuh API Key)"}
          </button>
        </div>

        {/* Preprocessing & Script Filter */}
        <div className="flex flex-wrap items-center gap-2">
          {engine === "tesseract" && (
            <div className="inline-flex items-center gap-2 text-[11px] text-stone-600 dark:text-stone-300">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enhanceContrast}
                  onChange={(e) => setEnhanceContrast(e.target.checked)}
                  className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
                />
                Pertajam Kanji
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={verticalText}
                  onChange={(e) => setVerticalText(e.target.checked)}
                  className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
                />
                Vertikal
              </label>
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-stone-200/70 dark:bg-stone-800">
                {(
                  [
                    { id: "line", label: "Per Baris" },
                    { id: "token", label: "Pisah Kanji" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSplitMode(m.id);
                      if (rawOcrText) {
                        setItems(parseOcrTextToVocab(rawOcrText, m.id));
                      }
                    }}
                    className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                      splitMode === m.id
                        ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                        : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          )}

        {/* Script Filter */}
        <div className="inline-flex items-center gap-1 text-[11px]">
          {(
            [
              { id: "all", label: "Semua" },
              { id: "kanji", label: "Kanji" },
              { id: "katakana", label: "Katakana" },
              { id: "hiragana", label: "Hiragana" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setScriptFilter(f.id)}
              className={`px-2 py-1 rounded-lg font-medium border transition-colors ${
                scriptFilter === f.id
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        </div>
      </div>

      {/* Paste / Drop / Upload Zone */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const file = e.dataTransfer.files?.[0];
          if (file) loadImageFile(file);
        }}
        className="rounded-xl border-2 border-dashed border-stone-300 dark:border-stone-700 p-4 text-center space-y-3 hover:border-[var(--accent)] transition-colors"
      >
        {editingCrop && originalImage ? (
          <ScreenshotCropEditor
            source={originalImage.dataUrl}
            initialCrop={croppedImage?.area}
            onCancel={() => setEditingCrop(false)}
            onApply={(dataUrl, area) => {
              setCroppedImage({ dataUrl, area });
              setEditingCrop(false);
              clearScanResults();
            }}
          />
        ) : imageBase64 ? (
          <div className="space-y-3">
            <img
              src={imageBase64}
              alt={croppedImage ? "Pratinjau potongan untuk dipindai" : "Pratinjau screenshot"}
              className="max-h-52 mx-auto rounded-lg border border-stone-200 dark:border-stone-700 object-contain"
            />
            {croppedImage && (
              <p role="status" className="text-xs text-[var(--muted)]">Hanya area ini yang akan dipindai.</p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={scanning || readingImage || saving}
                onClick={() => void handleScan()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                {scanning ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
                )}
                {scanning
                  ? `${scanStatus || "Memindai..."} ${scanProgress > 0 ? `${scanProgress}%` : ""}`
                  : "Scan Kanji & Kana"}
              </button>
              {allowCrop && (
                <button
                  type="button"
                  disabled={scanning || readingImage || saving}
                  onClick={() => setEditingCrop(true)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border)] px-3 text-xs font-medium hover:bg-[var(--surface-muted)] disabled:opacity-50"
                >
                  <Crop className="size-3.5" aria-hidden="true" />
                  {croppedImage ? "Ubah Potongan" : "Potong Gambar"}
                </button>
              )}
              {croppedImage && (
                <button
                  type="button"
                  disabled={scanning || readingImage || saving}
                  onClick={() => {
                    setCroppedImage(null);
                    clearScanResults();
                  }}
                  className="min-h-9 rounded-xl px-3 text-xs font-medium text-[var(--accent)] hover:bg-[var(--surface-muted)] disabled:opacity-50"
                >
                  Pakai Gambar Asli
                </button>
              )}
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer transition-colors">
                <Upload className="w-3.5 h-3.5" />
                Ganti Gambar
                <input
                  type="file"
                  accept="image/*"
                  disabled={scanning || readingImage || saving}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) loadImageFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>
        ) : (
          <label className="flex flex-col items-center justify-center gap-2 py-4 cursor-pointer">
            <div className="w-10 h-10 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <ClipboardPaste className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                Tekan Ctrl+V untuk Paste Screenshot, atau klik untuk pilih gambar
              </p>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                Mendukung ekstraksi Kanji, Katakana, dan Hiragana dari screenshot (.png, .jpg, .webp)
              </p>
            </div>
            <input
              type="file"
              accept="image/*"
              disabled={readingImage}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) loadImageFile(f);
                e.target.value = "";
              }}
            />
          </label>
        )}
        {readingImage && <p role="status" className="text-xs text-[var(--muted)]">Membuka gambar…</p>}
      </div>

      {/* Editable Results Table */}
      {!editingCrop && !readingImage && items.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-stone-700 dark:text-stone-200">
              Hasil Ekstraksi ({selectedItems.length} dipilih dari {filteredItems.length})
            </span>
            <button
              type="button"
              onClick={addEmptyRow}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              <Plus className="w-3 h-3" />
              Tambah Baris
            </button>
          </div>

          <div className="max-h-60 overflow-y-auto rounded-xl border border-stone-200 dark:border-stone-800 divide-y divide-stone-100 dark:divide-stone-800">
            {filteredItems.map((item) => {
              const badge = SCRIPT_BADGE[item.scriptType];
              return (
                <div
                  key={item.id}
                  className="grid grid-cols-[auto_1fr_1fr_1fr_auto] items-center gap-2 p-2 bg-white dark:bg-[#18181B]"
                >
                  <input
                    type="checkbox"
                    checked={item.selected}
                    onChange={(e) =>
                      updateItem(item.id, { selected: e.target.checked })
                    }
                    className="rounded border-stone-300"
                  />
                  <div className="space-y-0.5">
                    <input
                      type="text"
                      value={item.expression}
                      onChange={(e) =>
                        updateItem(item.id, { expression: e.target.value })
                      }
                      placeholder="Kanji / Kana"
                      className="w-full rounded-lg border border-stone-200 dark:border-stone-700 bg-transparent px-2 py-1 text-xs font-medium"
                    />
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={item.reading}
                    onChange={(e) =>
                      updateItem(item.id, { reading: e.target.value })
                    }
                    placeholder="Bacaan (opsional)"
                    className="w-full rounded-lg border border-stone-200 dark:border-stone-700 bg-transparent px-2 py-1 text-xs"
                  />
                  <input
                    type="text"
                    value={item.meaning}
                    onChange={(e) =>
                      updateItem(item.id, { meaning: e.target.value })
                    }
                    placeholder="Arti"
                    className="w-full rounded-lg border border-stone-200 dark:border-stone-700 bg-transparent px-2 py-1 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) => prev.filter((x) => x.id !== item.id))
                    }
                    title="Hapus baris"
                    aria-label="Hapus baris"
                    className="p-1 rounded-lg text-stone-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {rawOcrText && (
            <details className="text-[11px] text-stone-500 dark:text-stone-400">
              <summary className="cursor-pointer hover:text-stone-800 dark:hover:text-stone-200">
                Lihat teks OCR mentah
              </summary>
              <pre className="mt-1 p-2 rounded-lg bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 whitespace-pre-wrap max-h-28 overflow-y-auto">
                {rawOcrText}
              </pre>
            </details>
          )}

          <div className="flex justify-end pt-1">
            {saveTarget === "bookmark" ? (
              <button
                type="button"
                disabled={selectedItems.length === 0 || scanning || saving}
                onClick={() => void handleSaveToBookmarks()}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                {saving
                  ? "Menyimpan..."
                  : `Simpan ${selectedItems.length} Kotoba ke Bookmark`}
              </button>
            ) : (
              <button
                type="button"
                disabled={!deckId || selectedItems.length === 0 || scanning || saving}
                onClick={() => void handleSaveToDeck()}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                {saving
                  ? "Menyimpan..."
                  : `Simpan ${selectedItems.length} Kotoba ke Deck`}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
