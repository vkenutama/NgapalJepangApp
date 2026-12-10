"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Save,
  ScanLine,
  Sliders,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { CardLivePreview } from "@/components/CardLivePreview";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";
import { ModernSelect } from "@/components/ModernSelect";

const ImportBatchPanel = dynamic(
  () =>
    import("@/components/ImportBatchPanel").then((m) => m.ImportBatchPanel),
  {
    ssr: false,
    loading: () => (
      <div className="py-8 text-center text-xs text-[var(--muted)]">
        Memuat panel import...
      </div>
    ),
  }
);

const ScreenshotScanPanel = dynamic(
  () =>
    import("@/components/ScreenshotScanPanel").then(
      (m) => m.ScreenshotScanPanel
    ),
  {
    ssr: false,
    loading: () => (
      <div className="py-8 text-center text-xs text-[var(--muted)]">
        Memuat scanner OCR...
      </div>
    ),
  }
);
import {
  buildDefaultStudyFieldRoles,
  getStudyRoleWarnings,
  parseStudyFieldRoles,
  type StudyFieldRoleKey,
  type StudyFieldRoles,
} from "@/lib/deck-field-layout";
import {
  parseFieldDefsJson,
  type FieldDef,
  type FieldInputType,
} from "@/lib/types";
import { StudyOptionalRoleFieldsEditor } from "@/components/StudyOptionalRoleFieldsEditor";

interface NoteTypeOption {
  id: string;
  name: string;
  kind: string;
  fieldsJson: string;
  frontField: string;
  backField: string;
  studyRolesJson?: string | null;
  isBuiltin?: boolean;
}

interface QuickAddModalProps {
  open: boolean;
  onClose: () => void;
  defaultDeckId?: string;
}

function buildInitialValues(defs: FieldDef[]): Record<string, string> {
  const init: Record<string, string> = {};
  for (const d of defs) {
    if (d.defaultValue) init[d.key] = d.defaultValue;
  }
  return init;
}

export function QuickAddModal({
  open,
  onClose,
  defaultDeckId = "",
}: QuickAddModalProps) {
  const [decks, setDecks] = useState<DeckSelectItem[]>([]);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOption[]>([]);
  const [deckId, setDeckId] = useState(defaultDeckId);
  const [noteTypeId, setNoteTypeId] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [tags, setTags] = useState("");
  const [createReverse, setCreateReverse] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Tab: Single Add vs Batch Import vs Screenshot OCR
  const [addTab, setAddTab] = useState<"single" | "import" | "screenshot">("single");
  const [showSinglePreview, setShowSinglePreview] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  // Anki-style Fields Editor for active NoteType
  const [panelMode, setPanelMode] = useState<"none" | "fields" | "newType">(
    "none"
  );
  const [draftFields, setDraftFields] = useState<FieldDef[]>([]);
  const [draftFront, setDraftFront] = useState("");
  const [draftBack, setDraftBack] = useState("");
  const [draftRoles, setDraftRoles] = useState<StudyFieldRoles>({
    frontField: "",
    meaningField: "",
    readingField: "",
    contextField: "",
    setsuzokuField: "",
  });
  const [savingFields, setSavingFields] = useState(false);

  // Create new NoteType state
  const [customTypeName, setCustomTypeName] = useState("");
  const [customFieldsRaw, setCustomFieldsRaw] = useState(
    "Kanji, Reading, Meaning, Contoh Kalimat"
  );

  const loadMeta = useCallback(async () => {
    const [dRes, ntRes] = await Promise.all([
      fetch("/api/decks?minimal=1"),
      fetch("/api/note-types"),
    ]);
    const dData = await dRes.json();
    const ntData = await ntRes.json();

    const deckList: DeckSelectItem[] = dData.decks ?? [];
    const ntList: NoteTypeOption[] = ntData.noteTypes ?? [];

    setDecks(deckList);
    setNoteTypes(ntList);

    const resolvedDeckId = defaultDeckId || deckList[0]?.id || "";
    setDeckId(resolvedDeckId);

    if (ntList.length > 0) {
      const selectedDeck = deckList.find((d) => d.id === resolvedDeckId);
      const preferred =
        selectedDeck?.category === "bunpou"
          ? ntList.find((nt) => nt.kind === "bunpou")
          : ntList.find((nt) => nt.kind === "kotoba");
      const chosen =
        ntList.find((nt) => nt.id === noteTypeId) ?? preferred ?? ntList[0];
      setNoteTypeId(chosen.id);
      setValues(buildInitialValues(parseFieldDefsJson(chosen.fieldsJson)));
    }
  }, [defaultDeckId, noteTypeId]);

  const activeNoteType = useMemo(
    () => noteTypes.find((nt) => nt.id === noteTypeId),
    [noteTypes, noteTypeId]
  );
  const fieldDefs: FieldDef[] = useMemo(
    () => (activeNoteType ? parseFieldDefsJson(activeNoteType.fieldsJson) : []),
    [activeNoteType]
  );

  const hasUnsavedChanges = useMemo(() => {
    if (addTab !== "single") return false;
    if (tags.trim().length > 0 || panelMode !== "none") return true;
    const defaults = buildInitialValues(fieldDefs);
    const allKeys = new Set([...Object.keys(values), ...Object.keys(defaults)]);
    for (const key of allKeys) {
      if ((values[key] ?? "").trim() !== (defaults[key] ?? "").trim()) {
        return true;
      }
    }
    return false;
  }, [addTab, fieldDefs, panelMode, tags, values]);

  const canSaveCurrentCard = useMemo(() => {
    if (!deckId || !noteTypeId) return false;
    return fieldDefs
      .filter((f) => f.required)
      .every((f) => (values[f.key] ?? "").trim().length > 0);
  }, [deckId, fieldDefs, noteTypeId, values]);

  const requestClose = useCallback(() => {
    if (saving) return;
    if (hasUnsavedChanges) {
      setShowExitConfirm(true);
      return;
    }
    onClose();
  }, [hasUnsavedChanges, onClose, saving]);

  useEffect(() => {
    if (!open) return;
    setSavedBanner(null);
    setError(null);
    setPanelMode("none");
    setShowSinglePreview(false);
    setShowExitConfirm(false);
    loadMeta();
  }, [open, loadMeta]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        if (showExitConfirm) {
          setShowExitConfirm(false);
        } else {
          requestClose();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, requestClose, showExitConfirm]);

  useEffect(() => {
    if (!open) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [open]);

  if (!open) return null;

  function openFieldsEditor() {
    if (!activeNoteType) return;
    if (panelMode === "fields") {
      setPanelMode("none");
      return;
    }
    const defs = parseFieldDefsJson(activeNoteType.fieldsJson);
    const inferredRoles = buildDefaultStudyFieldRoles(
      defs,
      activeNoteType.frontField,
      activeNoteType.backField
    );
    const savedRoles = parseStudyFieldRoles(activeNoteType.studyRolesJson);
    const initialBack = savedRoles.meaningField ?? inferredRoles.meaningField;
    setDraftFields(defs);
    setDraftFront(activeNoteType.frontField);
    setDraftBack(initialBack);
    setDraftRoles({
      ...inferredRoles,
      ...savedRoles,
      frontField: activeNoteType.frontField,
      meaningField: initialBack,
    });
    setPanelMode("fields");
  }

  function moveDraftField(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= draftFields.length) return;
    const copy = [...draftFields];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    setDraftFields(copy);
  }

  function addDraftField() {
    const num = draftFields.length + 1;
    setDraftFields((prev) => [
      ...prev,
      {
        key: `field_${Date.now()}`,
        label: `Field ${num}`,
        type: "text",
        required: false,
        defaultValue: "",
      },
    ]);
  }

  async function saveDraftFields(resetToDefault = false) {
    if (!activeNoteType) return;
    setSavingFields(true);
    setError(null);
    try {
      const res = await fetch(`/api/note-types/${activeNoteType.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          resetToDefault
            ? { resetToDefault: true }
            : {
                fields: draftFields.map((f) => ({
                  ...f,
                  label: f.label.trim() || f.key,
                })),
                frontField: draftFront,
                backField: draftBack,
                studyRoles: {
                  ...draftRoles,
                  frontField: draftFront,
                  meaningField: draftBack,
                },
              }
        ),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan fields");

      setNoteTypes((prev) =>
        prev.map((nt) => (nt.id === data.noteType.id ? data.noteType : nt))
      );
      setValues(
        buildInitialValues(parseFieldDefsJson(data.noteType.fieldsJson))
      );
      setPanelMode("none");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan fields");
    } finally {
      setSavingFields(false);
    }
  }

  async function saveCurrentCard(closeAfter = false): Promise<boolean> {
    if (!canSaveCurrentCard) {
      setShowExitConfirm(false);
      setShowSinglePreview(false);
      setError("Lengkapi field wajib (*) terlebih dahulu sebelum menyimpan.");
      return false;
    }
    setSaving(true);
    setError(null);
    setSavedBanner(null);

    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deckId,
          noteTypeId,
          fields: values,
          tags,
          createReverse,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Gagal menyimpan catatan");
      }

      const previewFront =
        values[activeNoteType?.frontField ?? ""] || "Catatan baru";
      setValues(buildInitialValues(fieldDefs));
      setTags("");
      window.dispatchEvent(new CustomEvent("ngapal:note-added"));

      if (closeAfter) {
        setShowExitConfirm(false);
        onClose();
      } else {
        setSavedBanner(`Tersimpan: "${previewFront}"`);
      }
      return true;
    } catch (err) {
      setShowExitConfirm(false);
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await saveCurrentCard(false);
  }

  async function handleCreateCustomType(e: React.FormEvent) {
    e.preventDefault();
    const parts = customFieldsRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!customTypeName.trim() || parts.length < 2) return;

    const fields: FieldDef[] = parts.map((label, idx) => ({
      key: label.toLowerCase().replace(/[^a-z0-9]+/g, "_") || `field_${idx}`,
      label,
      type: idx >= 2 ? "textarea" : "text",
      required: idx < 2,
    }));

    const res = await fetch("/api/note-types", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: customTypeName.trim(),
        kind: "custom",
        fields,
        frontField: fields[0].key,
        backField: fields[1].key,
        studyRoles: buildDefaultStudyFieldRoles(fields, fields[0].key, fields[1].key),
      }),
    });

    if (res.ok) {
      const data = await res.json();
      setNoteTypes((prev) => [...prev, data.noteType]);
      setNoteTypeId(data.noteType.id);
      setCustomTypeName("");
      setPanelMode("none");
      setValues({});
    }
  }

  return (
    <div
      onClick={requestClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs overscroll-contain flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 shadow-2xl"
      >
        {/* Sticky Modal Header */}
        <div className="shrink-0 px-5 pt-4 pb-3 border-b border-stone-100 dark:border-stone-800 space-y-3 bg-white/95 dark:bg-[#18181B]/95 backdrop-blur-xs">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold tracking-tight">
                    Tambah Kartu
                  </h2>
                  {hasUnsavedChanges && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-semibold">
                      Draft belum disimpan
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {addTab === "single" && (
                <>
                  <button
                    type="button"
                    onClick={openFieldsEditor}
                    title="Atur Fields (ala Anki)"
                    className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-xl border text-xs font-medium transition-colors ${
                      panelMode === "fields"
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Fields</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPanelMode((p) => (p === "newType" ? "none" : "newType"))
                    }
                    title="Buat Tipe Catatan Baru"
                    className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-xl border text-xs font-medium transition-colors ${
                      panelMode === "newType"
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Tipe</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={requestClose}
                title="Tutup"
                aria-label="Tutup"
                className="w-8 h-8 rounded-xl border border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-stone-100 dark:bg-zinc-900/80 border border-stone-200/70 dark:border-stone-800 text-xs">
            <button
              type="button"
              onClick={() => setAddTab("single")}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg font-semibold transition-all ${
                addTab === "single"
                  ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                  : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Satuan</span>
            </button>
            <button
              type="button"
              onClick={() => setAddTab("import")}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg font-semibold transition-all ${
                addTab === "import"
                  ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                  : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Import / Batch</span>
            </button>
            <button
              type="button"
              onClick={() => setAddTab("screenshot")}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg font-semibold transition-all ${
                addTab === "screenshot"
                  ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                  : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
              }`}
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Scan OCR</span>
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">

        {/* Anki-style Fields Editor Panel */}
        {panelMode === "fields" && activeNoteType && (
          <div className="rounded-xl bg-stone-50 dark:bg-stone-900/70 border border-stone-200 dark:border-stone-800 p-4 space-y-3">
            {getStudyRoleWarnings(activeNoteType).map((warning) => (
              <div key={warning} className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                {warning}
              </div>
            ))}
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold">
                  Fields untuk &ldquo;{activeNoteType.name}&rdquo;
                </div>
                <div className="text-[11px] text-stone-500">
                  Atur urutan, default value, serta mana field Depan &amp; Belakang.
                </div>
              </div>
              {activeNoteType.isBuiltin && (
                <button
                  type="button"
                  disabled={savingFields}
                  onClick={() => saveDraftFields(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium hover:bg-stone-100 dark:hover:bg-stone-800"
                  title="Kembalikan ke field bawaan"
                >
                  <RotateCcw className="w-3 h-3" />
                  Default
                </button>
              )}
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {draftFields.map((f, idx) => (
                <div
                  key={f.key}
                  className="rounded-xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-mono text-stone-400 w-4">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={f.label}
                      onChange={(e) =>
                        setDraftFields((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, label: e.target.value } : item
                          )
                        )
                      }
                      placeholder="Nama field"
                      className="flex-1 min-w-[120px] rounded-lg border border-stone-200 dark:border-stone-700 bg-transparent px-2.5 py-1 text-xs font-medium"
                    />
                    <div className="w-36 shrink-0">
                      <ModernSelect
                        hideEmptyOption
                        value={f.type}
                        onChange={(val) =>
                          setDraftFields((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    type: val as FieldInputType,
                                  }
                                : item
                            )
                          )
                        }
                        options={[
                          { value: "text", label: "Teks Singkat" },
                          { value: "textarea", label: "Teks Panjang" },
                          { value: "select", label: "Pilihan (Select)" },
                        ]}
                      />
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveDraftField(idx, -1)}
                        disabled={idx === 0}
                        className="p-1 rounded hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-30"
                        title="Naik"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveDraftField(idx, 1)}
                        disabled={idx === draftFields.length - 1}
                        className="p-1 rounded hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-30"
                        title="Turun"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={draftFields.length <= 2}
                        onClick={() =>
                          setDraftFields((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        className="p-1 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-30"
                        title="Hapus field"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
                    <input
                      type="text"
                      value={f.defaultValue ?? ""}
                      onChange={(e) =>
                        setDraftFields((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, defaultValue: e.target.value }
                              : item
                          )
                        )
                      }
                      placeholder="Nilai default (opsional, mis. N2)"
                      className="flex-1 min-w-[140px] rounded-lg border border-stone-200 dark:border-stone-700 bg-transparent px-2.5 py-1 text-[11px]"
                    />
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setDraftFront(f.key)}
                        className={`px-2 py-0.5 rounded-md border ${
                          draftFront === f.key
                            ? "border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-semibold"
                            : "border-stone-200 dark:border-stone-700 text-stone-500"
                        }`}
                      >
                        Depan
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraftBack(f.key)}
                        className={`px-2 py-0.5 rounded-md border ${
                          draftBack === f.key
                            ? "border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-semibold"
                            : "border-stone-200 dark:border-stone-700 text-stone-500"
                        }`}
                      >
                        Belakang
                      </button>
                      <label className="flex items-center gap-1 text-stone-500 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(f.required)}
                          onChange={(e) =>
                            setDraftFields((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, required: e.target.checked }
                                  : item
                              )
                            )
                          }
                          className="rounded border-stone-300"
                        />
                        Wajib
                      </label>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-1">
              <StudyOptionalRoleFieldsEditor
                fields={draftFields}
                roles={{
                  ...draftRoles,
                  frontField: draftFront,
                  meaningField: draftBack,
                }}
                onChange={(key: StudyFieldRoleKey, value) =>
                  setDraftRoles((prev) => ({ ...prev, [key]: value }))
                }
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={addDraftField}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-medium hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Field
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPanelMode("none")}
                  className="px-3 py-1.5 text-xs text-stone-500"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={savingFields}
                  onClick={() => saveDraftFields(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  {savingFields ? "Menyimpan..." : "Simpan Fields"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Create New NoteType Drawer */}
        {panelMode === "newType" && (
          <form
            onSubmit={handleCreateCustomType}
            className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200 dark:border-stone-800 p-3.5 space-y-2.5"
          >
            <div className="text-xs font-semibold">
              Buat Tipe Catatan Kustom (ala Anki)
            </div>
            <div className="grid sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={customTypeName}
                onChange={(e) => setCustomTypeName(e.target.value)}
                placeholder="Nama Tipe (mis. Kanji)"
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                value={customFieldsRaw}
                onChange={(e) => setCustomFieldsRaw(e.target.value)}
                placeholder="Field (pisah koma)"
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPanelMode("none")}
                className="px-2.5 py-1 text-xs text-stone-500"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-3 py-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors"
              >
                Simpan Tipe
              </button>
            </div>
          </form>
        )}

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

        {addTab === "import" ? (
          <ImportBatchPanel
            decks={decks}
            noteTypes={noteTypes}
            defaultDeckId={deckId}
            defaultNoteTypeId={noteTypeId}
            onDeckCreated={(newDeck) => {
              setDecks((prev) =>
                prev.some((d) => d.id === newDeck.id) ? prev : [...prev, newDeck]
              );
              setDeckId(newDeck.id);
            }}
            onNoteTypeCreated={(newNt) => {
              const normalized = { ...newNt, kind: newNt.kind ?? "custom" };
              setNoteTypes((prev) =>
                prev.some((nt) => nt.id === normalized.id)
                  ? prev
                  : [...prev, normalized]
              );
              setNoteTypeId(normalized.id);
            }}
            onNoteTypeUpdated={(updatedNt) => {
              const normalized = {
                ...updatedNt,
                kind: updatedNt.kind ?? "custom",
              };
              setNoteTypes((prev) =>
                prev.map((nt) => (nt.id === normalized.id ? normalized : nt))
              );
            }}
            onClose={onClose}
          />
        ) : addTab === "screenshot" ? (
          <ScreenshotScanPanel
            decks={decks}
            noteTypes={noteTypes}
            defaultDeckId={deckId}
            defaultNoteTypeId={noteTypeId}
            onDeckCreated={(newDeck) => {
              setDecks((prev) =>
                prev.some((d) => d.id === newDeck.id) ? prev : [...prev, newDeck]
              );
              setDeckId(newDeck.id);
            }}
          />
        ) : (
        <form id="quick-add-single-form" onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
              {showSinglePreview
                ? "Tinjau tampilan kartu sebelum disimpan"
                : "Isi detail kartu lalu preview atau simpan"}
            </span>
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-stone-100 dark:bg-zinc-900 border border-stone-200/80 dark:border-stone-800 text-xs">
              <button
                type="button"
                onClick={() => setShowSinglePreview(false)}
                className={`px-3 py-1 rounded-lg font-semibold transition-colors ${
                  !showSinglePreview
                    ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                    : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
                }`}
              >
                Form
              </button>
              <button
                type="button"
                onClick={() => setShowSinglePreview(true)}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg font-semibold transition-colors ${
                  showSinglePreview
                    ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                    : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Preview Kartu
              </button>
            </div>
          </div>

          {showSinglePreview ? (
            <CardLivePreview
              fields={values}
              fieldDefs={fieldDefs}
              frontField={activeNoteType?.frontField ?? "word"}
              backField={activeNoteType?.backField ?? "meaning"}
              deckName={decks.find((d) => d.id === deckId)?.name ?? "Deck"}
              noteTypeName={activeNoteType?.name ?? "Kotoba"}
              createReverse={createReverse}
            />
          ) : (
          <>
          <div className="rounded-2xl bg-stone-50/80 dark:bg-zinc-900/60 border border-stone-200/80 dark:border-stone-800 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-stone-500 mb-1">
                Deck Tujuan
              </label>
              <DeckSelect
                decks={decks}
                value={deckId}
                onChange={setDeckId}
                placeholder="Pilih deck..."
                allowCreate
                onDeckCreated={(newDeck) => {
                  setDecks((prev) =>
                    prev.some((d) => d.id === newDeck.id) ? prev : [...prev, newDeck]
                  );
                  setDeckId(newDeck.id);
                }}
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-stone-500 mb-1">
                Tipe Catatan
              </label>
              <div className="flex flex-wrap gap-1.5">
                {noteTypes.map((nt) => (
                  <button
                    key={nt.id}
                    type="button"
                    onClick={() => {
                      setNoteTypeId(nt.id);
                      setPanelMode("none");
                      setValues(
                        buildInitialValues(parseFieldDefsJson(nt.fieldsJson))
                      );
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                      nt.id === noteTypeId
                        ? "bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] font-semibold"
                        : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800"
                    }`}
                  >
                    {nt.name}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-3.5 pt-3 border-t border-stone-100 dark:border-stone-800">
            {fieldDefs.map((field) => (
              <div key={field.key}>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5">
                  {field.label}
                  {field.required && (
                    <span className="text-rose-500 ml-0.5">*</span>
                  )}
                </label>

                {field.type === "select" && field.options ? (
                  <ModernSelect
                    options={field.options}
                    value={values[field.key] ?? ""}
                    onChange={(val) =>
                      setValues((p) => ({ ...p, [field.key]: val }))
                    }
                    placeholder={`Pilih ${field.label.toLowerCase()}...`}
                    emptyLabel="Tidak dipilih"
                  />
                ) : field.type === "textarea" ? (
                  <textarea
                    rows={2}
                    required={field.required}
                    value={values[field.key] ?? ""}
                    onChange={(e) =>
                      setValues((p) => ({ ...p, [field.key]: e.target.value }))
                    }
                    placeholder={field.placeholder}
                    className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] focus:bg-white dark:focus:bg-[#18181B] px-3.5 py-2.5 text-sm placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-[var(--accent)] transition-colors"
                  />
                ) : (
                  <input
                    type="text"
                    required={field.required}
                    value={values[field.key] ?? ""}
                    onChange={(e) =>
                      setValues((p) => ({ ...p, [field.key]: e.target.value }))
                    }
                    placeholder={field.placeholder}
                    className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] focus:bg-white dark:focus:bg-[#18181B] px-3.5 py-2.5 text-sm placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-[var(--accent)] transition-colors"
                  />
                )}
              </div>
            ))}

            <div className="grid sm:grid-cols-2 gap-3 pt-1 items-center">
              <input
                type="text"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="Tag (pisah koma, opsional)"
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] focus:bg-white dark:focus:bg-[#18181B] px-3.5 py-2 text-xs placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-[var(--accent)] transition-colors"
              />
              <label className="flex items-center gap-2.5 rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3.5 py-2 text-xs text-stone-700 dark:text-stone-200 cursor-pointer hover:border-stone-300 dark:hover:border-stone-600 transition-colors">
                <input
                  type="checkbox"
                  checked={createReverse}
                  onChange={(e) => setCreateReverse(e.target.checked)}
                  className="rounded border-stone-300 accent-[var(--accent)] focus:ring-[var(--accent)]"
                />
                <span className="font-medium">Kartu bolak-balik</span>
              </label>
            </div>
          </div>
          </>
          )}
        </form>
        )}
        </div>

        {/* Sticky Modal Footer for Single Add */}
        {addTab === "single" && (
          <div className="shrink-0 px-5 py-3.5 border-t border-stone-100 dark:border-stone-800 bg-white/95 dark:bg-[#18181B]/95 backdrop-blur-xs flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-stone-500 dark:text-stone-400">
              {canSaveCurrentCard ? "Siap disimpan" : "Field bertanda * wajib diisi"}
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={requestClose}
                className="px-4 py-2 rounded-xl text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
              >
                Tutup
              </button>
              <button
                type="submit"
                form="quick-add-single-form"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold text-xs shadow-xs transition-colors disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? "Menyimpan..." : "Simpan Kartu"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Unsaved Changes Exit Confirmation Modal (matches ConfirmDialogProvider) */}
      {showExitConfirm && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setShowExitConfirm(false);
          }}
          className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-add-exit-title"
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <h3
                    id="quick-add-exit-title"
                    className="text-sm font-bold text-stone-900 dark:text-stone-100"
                  >
                    Simpan kartu sebelum keluar?
                  </h3>
                  <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                    Anda memiliki draft kartu yang belum disimpan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                aria-label="Tutup konfirmasi"
                className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
              <button
                type="button"
                onClick={() => {
                  setShowExitConfirm(false);
                  onClose();
                }}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
              >
                Buang
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowExitConfirm(false)}
                  className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveCurrentCard(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? "Menyimpan..." : "Simpan & Tutup"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
