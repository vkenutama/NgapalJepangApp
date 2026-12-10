"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Eye,
  FileSpreadsheet,
  Pencil,
  Plus,
  RotateCcw,
  Scissors,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { CardLivePreview } from "@/components/CardLivePreview";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";
import { FuriganaText } from "@/components/FuriganaText";
import { ModernSelect } from "@/components/ModernSelect";
import {
  buildDefaultStudyFieldRoles,
  getStudyRoleWarnings,
  parseStudyFieldRoles,
  splitKanaAndMeaning,
  type StudyFieldRoleKey,
  type StudyFieldRoles,
} from "@/lib/deck-field-layout";
import { parseFieldDefsJson, type FieldDef, type NoteFields } from "@/lib/types";
import { StudyOptionalRoleFieldsEditor } from "@/components/StudyOptionalRoleFieldsEditor";

interface NoteTypeOption {
  id: string;
  name: string;
  kind?: string;
  fieldsJson: string;
  frontField: string;
  backField: string;
  studyRolesJson?: string | null;
  isBuiltin?: boolean;
}

interface PreviewItem {
  fields: NoteFields;
  rawColumns?: string[];
  tags: string;
  sourceFile: string;
}

interface ExpandedSourceColumn {
  key: string;
  sourceIdx: number;
  part: "whole" | "reading" | "meaning";
  label: string;
  sample: string;
}

function mapExpandedRawColumns(
  rawColumns: string[],
  expandedColumns: ExpandedSourceColumn[],
  mappingMap: Record<string, string>
): NoteFields {
  const fields: NoteFields = {};
  for (const col of expandedColumns) {
    const targetKey = mappingMap[col.key];
    if (!targetKey) continue;
    const rawVal = (rawColumns[col.sourceIdx] ?? "").trim();
    if (!rawVal) continue;
    let val = rawVal;
    if (col.part !== "whole") {
      const split = splitKanaAndMeaning(rawVal);
      if (split) {
        val = col.part === "reading" ? split.reading : split.meaning;
      } else {
        val = col.part === "meaning" ? rawVal : "";
      }
    }
    if (!val) continue;
    fields[targetKey] = fields[targetKey] ? `${fields[targetKey]}\n${val}` : val;
  }
  return fields;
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
  onNoteTypeCreated?: (noteType: NoteTypeOption) => void;
  onNoteTypeUpdated?: (noteType: NoteTypeOption) => void;
  onClose?: () => void;
}

export function ImportBatchPanel({
  decks,
  noteTypes,
  defaultDeckId = "",
  defaultNoteTypeId = "",
  onSuccess,
  onDeckCreated,
  onNoteTypeCreated,
  onNoteTypeUpdated,
  onClose,
}: ImportBatchPanelProps) {
  const confirmDialog = useConfirm();
  const [createdDecks, setCreatedDecks] = useState<DeckSelectItem[]>([]);
  const localDecks = useMemo(() => {
    const ids = new Set(decks.map((d) => d.id));
    return [...decks, ...createdDecks.filter((d) => !ids.has(d.id))];
  }, [decks, createdDecks]);

  const [createdNoteTypes, setCreatedNoteTypes] = useState<NoteTypeOption[]>(
    []
  );
  const [updatedNoteTypes, setUpdatedNoteTypes] = useState<
    Record<string, NoteTypeOption>
  >({});
  const localNoteTypes = useMemo(() => {
    const ids = new Set(noteTypes.map((nt) => nt.id));
    const merged = [
      ...noteTypes,
      ...createdNoteTypes.filter((nt) => !ids.has(nt.id)),
    ];
    return merged.map((nt) => updatedNoteTypes[nt.id] ?? nt);
  }, [noteTypes, createdNoteTypes, updatedNoteTypes]);

  const [deckId, setDeckId] = useState(defaultDeckId || decks[0]?.id || "");
  const [noteTypeId, setNoteTypeId] = useState(
    defaultNoteTypeId || noteTypes[0]?.id || ""
  );

  // Custom NoteType & Field/Front-Back editor state
  const [ntEditorMode, setNtEditorMode] = useState<"none" | "create" | "edit">(
    "none"
  );
  const [customTypeName, setCustomTypeName] = useState("");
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
  const [showFieldManager, setShowFieldManager] = useState(false);
  const [renamingFieldKey, setRenamingFieldKey] = useState<string | null>(null);
  const [renamingFieldLabel, setRenamingFieldLabel] = useState("");
  const [savingNt, setSavingNt] = useState(false);
  const [quickFieldLabel, setQuickFieldLabel] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [rawText, setRawText] = useState("");
  const [hasHeader, setHasHeader] = useState(false);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewItems, setPreviewItems] = useState<PreviewItem[] | null>(null);
  const [sourceColumnLabels, setSourceColumnLabels] = useState<string[]>([]);
  const [defaultMapping, setDefaultMapping] = useState<string[]>([]);
  const [columnMappingMap, setColumnMappingMap] = useState<
    Record<string, string>
  >({});
  const [splitColumns, setSplitColumns] = useState<Set<number>>(
    () => new Set()
  );
  const [fileSummaries, setFileSummaries] = useState<FileSummary[]>([]);
  const [checkedIndices, setCheckedIndices] = useState<Set<number>>(new Set());
  const [lastClickedIdx, setLastClickedIdx] = useState<number | null>(null);
  const [flashcardPreviewIdx, setFlashcardPreviewIdx] = useState<number | null>(
    null
  );
  const [modalMode, setModalMode] = useState<"preview" | "edit">("preview");
  const [previewShowBack, setPreviewShowBack] = useState(false);
  const [rowOverrides, setRowOverrides] = useState<
    Record<number, { fields: NoteFields; tags?: string }>
  >({});
  const [editCardFields, setEditCardFields] = useState<NoteFields>({});
  const [editCardTags, setEditCardTags] = useState("");
  const [previewQuery, setPreviewQuery] = useState("");
  const [previewPage, setPreviewPage] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isCardModalOpen = flashcardPreviewIdx !== null;

  useEffect(() => {
    if (isCardModalOpen) {
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
    };
  }, [isCardModalOpen]);

  useEffect(() => {
    if (!deckId && (defaultDeckId || localDecks[0]?.id)) {
      setDeckId(defaultDeckId || localDecks[0].id);
    }
  }, [deckId, localDecks, defaultDeckId]);

  useEffect(() => {
    if (!noteTypeId && (defaultNoteTypeId || localNoteTypes[0]?.id)) {
      setNoteTypeId(defaultNoteTypeId || localNoteTypes[0].id);
    }
  }, [defaultNoteTypeId, noteTypeId, localNoteTypes]);

  const selectedNt = localNoteTypes.find((nt) => nt.id === noteTypeId);
  const fieldDefs: FieldDef[] = useMemo(
    () => (selectedNt ? parseFieldDefsJson(selectedNt.fieldsJson) : []),
    [selectedNt]
  );

  function slugifyFieldKey(label: string, idx: number, existingKeys: Set<string>) {
    const base =
      label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "") || `field_${idx + 1}`;
    let candidate = base;
    let suffix = 2;
    while (existingKeys.has(candidate)) {
      candidate = `${base}_${suffix++}`;
    }
    return candidate;
  }

  function openCreateNoteType() {
    setNtEditorMode((m) => (m === "create" ? "none" : "create"));
    setCustomTypeName("");
    setDraftFields([
      { key: "kanji", label: "Kanji / Kata", type: "text", required: true },
      { key: "meaning", label: "Cara Baca & Arti", type: "text", required: true },
    ]);
    setDraftFront("kanji");
    setDraftBack("meaning");
    setDraftRoles(buildDefaultStudyFieldRoles(
      [
        { key: "kanji", label: "Kanji / Kata", type: "text", required: true },
        { key: "meaning", label: "Cara Baca & Arti", type: "text", required: true },
      ],
      "kanji",
      "meaning"
    ));
    setErrorMsg(null);
  }

  function openEditNoteType() {
    if (!selectedNt) return;
    const initialFront = selectedNt.frontField || fieldDefs[0]?.key || "";
    const initialBack = selectedNt.backField || fieldDefs[1]?.key || "";
    const inferredRoles = buildDefaultStudyFieldRoles(
      fieldDefs,
      initialFront,
      initialBack
    );
    const savedRoles = parseStudyFieldRoles(selectedNt.studyRolesJson);
    const resolvedBack = savedRoles.meaningField ?? inferredRoles.meaningField;
    setNtEditorMode((m) => (m === "edit" ? "none" : "edit"));
    setDraftFields(fieldDefs.map((f) => ({ ...f })));
    setDraftFront(initialFront);
    setDraftBack(resolvedBack);
    setDraftRoles({
      ...inferredRoles,
      ...savedRoles,
      frontField: initialFront,
      meaningField: resolvedBack,
    });
    setErrorMsg(null);
  }

  async function handleCreateNoteType(e: React.FormEvent) {
    e.preventDefault();
    const cleanedFields = draftFields
      .map((f) => ({ ...f, label: f.label.trim() }))
      .filter((f) => f.label.length > 0);
    if (!customTypeName.trim() || cleanedFields.length < 2) {
      setErrorMsg("Nama tipe dan minimal 2 field wajib diisi.");
      return;
    }

    const usedKeys = new Set<string>();
    const normalizedFields: FieldDef[] = cleanedFields.map((f, idx) => {
      const key =
        f.key && !usedKeys.has(f.key)
          ? f.key
          : slugifyFieldKey(f.label, idx, usedKeys);
      usedKeys.add(key);
      return { ...f, key, required: idx < 2 };
    });

    const frontField = normalizedFields.some((f) => f.key === draftFront)
      ? draftFront
      : normalizedFields[0].key;
    const backField = normalizedFields.some((f) => f.key === draftBack)
      ? draftBack
      : normalizedFields[1].key;

    setSavingNt(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/note-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: customTypeName.trim(),
          kind: "custom",
          fields: normalizedFields,
          frontField,
          backField,
          studyRoles: {
            ...draftRoles,
            frontField,
            meaningField: backField,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal membuat tipe catatan");

      const created: NoteTypeOption = data.noteType;
      setCreatedNoteTypes((prev) => [...prev, created]);
      setNoteTypeId(created.id);
      setNtEditorMode("none");
      setCustomTypeName("");
      onNoteTypeCreated?.(created);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal membuat tipe catatan"
      );
    } finally {
      setSavingNt(false);
    }
  }

  async function handleSaveNoteType(resetToDefault = false) {
    if (!selectedNt) return;
    setSavingNt(true);
    setErrorMsg(null);
    try {
      let payload: Record<string, unknown>;
      if (resetToDefault) {
        payload = { resetToDefault: true };
      } else {
        const cleaned = draftFields
          .map((f) => ({ ...f, label: f.label.trim() }))
          .filter((f) => f.label.length > 0);
        if (cleaned.length < 2) {
          throw new Error("Minimal harus ada 2 field.");
        }
        const usedKeys = new Set<string>();
        const normalizedFields: FieldDef[] = cleaned.map((f, idx) => {
          const key =
            f.key && !usedKeys.has(f.key)
              ? f.key
              : slugifyFieldKey(f.label, idx, usedKeys);
          usedKeys.add(key);
          return { ...f, key };
        });
        const frontField = normalizedFields.some((f) => f.key === draftFront)
          ? draftFront
          : normalizedFields[0].key;
        const backField = normalizedFields.some((f) => f.key === draftBack)
          ? draftBack
          : normalizedFields[1].key;
        payload = {
          fields: normalizedFields,
          frontField,
          backField,
          studyRoles: {
            ...draftRoles,
            frontField,
            meaningField: backField,
          },
        };
      }

      const res = await fetch(`/api/note-types/${selectedNt.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan fields");

      const updated: NoteTypeOption = data.noteType;
      setUpdatedNoteTypes((prev) => ({ ...prev, [updated.id]: updated }));
      setNtEditorMode("none");
      onNoteTypeUpdated?.(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menyimpan fields");
    } finally {
      setSavingNt(false);
    }
  }

  async function persistNoteTypePatch(
    payload: {
      fields?: FieldDef[];
      frontField?: string;
      backField?: string;
      studyRoles?: Partial<StudyFieldRoles>;
      resetToDefault?: boolean;
    },
    fallbackError: string
  ): Promise<NoteTypeOption | null> {
    if (!selectedNt) return null;
    setSavingNt(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/note-types/${selectedNt.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || fallbackError);
      const updated: NoteTypeOption = data.noteType;
      setUpdatedNoteTypes((prev) => ({ ...prev, [updated.id]: updated }));
      onNoteTypeUpdated?.(updated);
      return updated;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : fallbackError);
      return null;
    } finally {
      setSavingNt(false);
    }
  }

  async function handleQuickUpdateFrontBack(
    nextFront: string,
    nextBack: string
  ) {
    if (!selectedNt || fieldDefs.length < 2) return;
    await persistNoteTypePatch(
      {
        fields: fieldDefs,
        frontField: nextFront,
        backField: nextBack,
      },
      "Gagal memperbarui Depan/Belakang"
    );
  }

  async function handleQuickAddField() {
    const label = quickFieldLabel.trim();
    if (!selectedNt || !label) return;
    const usedKeys = new Set(fieldDefs.map((f) => f.key));
    const newKey = slugifyFieldKey(label, fieldDefs.length, usedKeys);
    const nextFields: FieldDef[] = [
      ...fieldDefs,
      { key: newKey, label, type: "text", required: false },
    ];
    const updated = await persistNoteTypePatch(
      {
        fields: nextFields,
        frontField: selectedNt.frontField,
        backField: selectedNt.backField,
      },
      "Gagal menambah field"
    );
    if (updated) setQuickFieldLabel("");
  }

  async function handleRenameField(key: string) {
    const label = renamingFieldLabel.trim();
    if (!selectedNt || !label) return;
    const nextFields = fieldDefs.map((f) =>
      f.key === key ? { ...f, label } : f
    );
    const updated = await persistNoteTypePatch(
      {
        fields: nextFields,
        frontField: selectedNt.frontField,
        backField: selectedNt.backField,
      },
      "Gagal mengubah nama field"
    );
    if (updated) {
      setRenamingFieldKey(null);
      setRenamingFieldLabel("");
    }
  }

  async function handleToggleFieldType(key: string) {
    if (!selectedNt) return;
    const nextFields: FieldDef[] = fieldDefs.map((f) =>
      f.key === key
        ? { ...f, type: f.type === "textarea" ? "text" : "textarea" }
        : f
    );
    await persistNoteTypePatch(
      {
        fields: nextFields,
        frontField: selectedNt.frontField,
        backField: selectedNt.backField,
      },
      "Gagal mengubah tipe field"
    );
  }

  async function handleMoveField(index: number, delta: -1 | 1) {
    if (!selectedNt) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= fieldDefs.length) return;
    const nextFields = [...fieldDefs];
    const [moved] = nextFields.splice(index, 1);
    nextFields.splice(targetIdx, 0, moved);
    await persistNoteTypePatch(
      {
        fields: nextFields,
        frontField: selectedNt.frontField,
        backField: selectedNt.backField,
      },
      "Gagal mengubah urutan field"
    );
  }

  async function handleDeleteField(field: FieldDef) {
    if (!selectedNt || fieldDefs.length <= 2) return;
    const ok = await confirmDialog({
      title: "Hapus Field",
      message: `Hapus field "${field.label}" dari tipe catatan ${selectedNt.name}?`,
      confirmLabel: "Hapus",
      variant: "danger",
    });
    if (!ok) return;

    const nextFields = fieldDefs.filter((f) => f.key !== field.key);
    const nextFront =
      selectedNt.frontField === field.key
        ? nextFields[0].key
        : selectedNt.frontField;
    const nextBack =
      selectedNt.backField === field.key
        ? (nextFields.find((f) => f.key !== nextFront)?.key ?? nextFields[0].key)
        : selectedNt.backField;

    const updated = await persistNoteTypePatch(
      {
        fields: nextFields,
        frontField: nextFront,
        backField: nextBack,
      },
      "Gagal menghapus field"
    );
    if (updated) {
      setColumnMappingMap((prev) => {
        const next = { ...prev };
        for (const [k, v] of Object.entries(next)) {
          if (v === field.key) next[k] = "";
        }
        return next;
      });
    }
  }

  async function handleResetNoteTypeDefault() {
    if (!selectedNt?.isBuiltin) return;
    const ok = await confirmDialog({
      title: "Reset Field Bawaan",
      message: `Kembalikan daftar field "${selectedNt.name}" ke bawaan default?`,
      confirmLabel: "Reset",
      variant: "warning",
    });
    if (!ok) return;
    await persistNoteTypePatch(
      { resetToDefault: true },
      "Gagal mereset field bawaan"
    );
  }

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
      const nextDefaultMapping: string[] = data.defaultMapping ?? [];
      const initialMap: Record<string, string> = {};
      nextDefaultMapping.forEach((targetKey, idx) => {
        initialMap[`${idx}:whole`] = targetKey;
      });
      setPreviewItems(items);
      setSourceColumnLabels(data.sourceColumnLabels ?? []);
      setDefaultMapping(nextDefaultMapping);
      setColumnMappingMap(initialMap);
      setSplitColumns(new Set());
      setFileSummaries(data.files ?? []);
      setCheckedIndices(new Set(items.map((_, idx) => idx)));
      setLastClickedIdx(null);
      setFlashcardPreviewIdx(null);
      setRowOverrides({});
      setPreviewQuery("");
      setPreviewPage(0);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal preview data");
    } finally {
      setPreviewLoading(false);
    }
  }

  const columnSamples = useMemo(() => {
    if (!previewItems || sourceColumnLabels.length === 0) return [];
    return sourceColumnLabels.map((_, colIdx) => {
      const sample = previewItems
        .slice(0, 20)
        .map((it) => (it.rawColumns?.[colIdx] ?? "").trim())
        .find((v) => v.length > 0);
      return sample ?? "";
    });
  }, [previewItems, sourceColumnLabels]);

  const splittableColumns = useMemo(() => {
    const result = new Set<number>();
    if (!previewItems || sourceColumnLabels.length === 0) return result;
    for (let colIdx = 0; colIdx < sourceColumnLabels.length; colIdx++) {
      const samples = previewItems
        .slice(0, 30)
        .map((it) => (it.rawColumns?.[colIdx] ?? "").trim())
        .filter((v) => v.length > 0);
      if (samples.length === 0) continue;
      const matchCount = samples.filter((v) =>
        Boolean(splitKanaAndMeaning(v))
      ).length;
      if (matchCount > 0 && matchCount / samples.length >= 0.3) {
        result.add(colIdx);
      }
    }
    return result;
  }, [previewItems, sourceColumnLabels]);

  const expandedColumns: ExpandedSourceColumn[] = useMemo(() => {
    const list: ExpandedSourceColumn[] = [];
    sourceColumnLabels.forEach((label, colIdx) => {
      const sample = columnSamples[colIdx] ?? "";
      if (splitColumns.has(colIdx)) {
        const splitSample = splitKanaAndMeaning(sample);
        list.push({
          key: `${colIdx}:reading`,
          sourceIdx: colIdx,
          part: "reading",
          label: `${label} — Bacaan`,
          sample: splitSample?.reading ?? "",
        });
        list.push({
          key: `${colIdx}:meaning`,
          sourceIdx: colIdx,
          part: "meaning",
          label: `${label} — Arti`,
          sample: splitSample?.meaning ?? sample,
        });
      } else {
        list.push({
          key: `${colIdx}:whole`,
          sourceIdx: colIdx,
          part: "whole",
          label,
          sample,
        });
      }
    });
    return list;
  }, [columnSamples, sourceColumnLabels, splitColumns]);

  const mappedPreviewItems = useMemo(() => {
    if (!previewItems) return null;
    return previewItems.map((item, idx) => {
      const baseFields =
        expandedColumns.length > 0 && item.rawColumns
          ? mapExpandedRawColumns(
              item.rawColumns,
              expandedColumns,
              columnMappingMap
            )
          : item.fields;
      const override = rowOverrides[idx];
      return {
        ...item,
        fields: override ? { ...baseFields, ...override.fields } : baseFields,
        tags: override?.tags !== undefined ? override.tags : item.tags,
      };
    });
  }, [previewItems, expandedColumns, columnMappingMap, rowOverrides]);

  function toggleSplitColumn(colIdx: number) {
    setSplitColumns((prev) => {
      const next = new Set(prev);
      if (next.has(colIdx)) {
        next.delete(colIdx);
      } else {
        next.add(colIdx);
        const hasReadingDef = fieldDefs.some((d) => d.key === "reading");
        const hasMeaningDef = fieldDefs.some((d) => d.key === "meaning");
        setColumnMappingMap((prevMap) => ({
          ...prevMap,
          [`${colIdx}:reading`]:
            prevMap[`${colIdx}:reading`] ?? (hasReadingDef ? "reading" : ""),
          [`${colIdx}:meaning`]:
            prevMap[`${colIdx}:meaning`] ??
            (hasMeaningDef ? "meaning" : (selectedNt?.backField ?? "")),
        }));
      }
      return next;
    });
  }

  async function handleConfirmImport() {
    if (!mappedPreviewItems || !deckId || !noteTypeId) return;
    const selected = mappedPreviewItems
      .filter((_, idx) => checkedIndices.has(idx))
      .map((item) => ({ fields: item.fields, tags: item.tags }));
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
      setSourceColumnLabels([]);
      setDefaultMapping([]);
      setColumnMappingMap({});
      setSplitColumns(new Set());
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

  function openCardModal(idx: number, mode: "preview" | "edit" = "preview") {
    const item = mappedPreviewItems?.[idx];
    setFlashcardPreviewIdx(idx);
    setModalMode(mode);
    setEditCardFields(item ? { ...item.fields } : {});
    setEditCardTags(item?.tags ?? "");
  }

  function updateDraftField(key: string, value: string) {
    setEditCardFields((prev) => {
      const nextFields = { ...prev, [key]: value };
      if (flashcardPreviewIdx !== null) {
        setRowOverrides((prevOv) => ({
          ...prevOv,
          [flashcardPreviewIdx]: {
            fields: nextFields,
            tags: editCardTags,
          },
        }));
      }
      return nextFields;
    });
  }

  function updateDraftTags(value: string) {
    setEditCardTags(value);
    if (flashcardPreviewIdx !== null) {
      setRowOverrides((prevOv) => ({
        ...prevOv,
        [flashcardPreviewIdx]: {
          fields: { ...editCardFields },
          tags: value,
        },
      }));
    }
  }

  function saveCardOverride(switchToPreview = false) {
    if (flashcardPreviewIdx === null) return;
    setRowOverrides((prev) => ({
      ...prev,
      [flashcardPreviewIdx]: {
        fields: { ...editCardFields },
        tags: editCardTags,
      },
    }));
    if (switchToPreview) setModalMode("preview");
  }

  function resetCardOverride(idx: number) {
    setRowOverrides((prev) => {
      const next = { ...prev };
      delete next[idx];
      return next;
    });
    if (previewItems?.[idx]) {
      const baseFields =
        expandedColumns.length > 0 && previewItems[idx].rawColumns
          ? mapExpandedRawColumns(
              previewItems[idx].rawColumns!,
              expandedColumns,
              columnMappingMap
            )
          : previewItems[idx].fields;
      setEditCardFields({ ...baseFields });
      setEditCardTags(previewItems[idx].tags ?? "");
    }
  }

  function toggleRow(
    idx: number,
    e?: React.MouseEvent,
    orderedIndices?: number[]
  ) {
    if (
      e?.shiftKey &&
      lastClickedIdx !== null &&
      orderedIndices &&
      orderedIndices.length > 0
    ) {
      e.preventDefault();
      const posA = orderedIndices.indexOf(lastClickedIdx);
      const posB = orderedIndices.indexOf(idx);
      if (posA !== -1 && posB !== -1) {
        const start = Math.min(posA, posB);
        const end = Math.max(posA, posB);
        const targetChecked = !checkedIndices.has(idx);
        setCheckedIndices((prev) => {
          const next = new Set(prev);
          for (let p = start; p <= end; p++) {
            const rowIdx = orderedIndices[p];
            if (targetChecked) next.add(rowIdx);
            else next.delete(rowIdx);
          }
          return next;
        });
        setLastClickedIdx(idx);
        return;
      }
    }

    setCheckedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
    setLastClickedIdx(idx);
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
      {!mappedPreviewItems ? (
        <form onSubmit={handlePreview} className="space-y-3.5">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1.5">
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
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                  Tipe Catatan Target
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={openEditNoteType}
                    disabled={!selectedNt}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium border transition-colors ${
                      ntEditorMode === "edit"
                        ? "bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300"
                        : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    Atur Fields
                  </button>
                  <button
                    type="button"
                    onClick={openCreateNoteType}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium border transition-colors ${
                      ntEditorMode === "create"
                        ? "bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200"
                        : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                    Tipe Custom
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {localNoteTypes.map((nt) => (
                  <button
                    key={nt.id}
                    type="button"
                    onClick={() => {
                      setNoteTypeId(nt.id);
                      setNtEditorMode("none");
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                      nt.id === noteTypeId
                        ? "bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)] font-semibold"
                        : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)]"
                    }`}
                  >
                    {nt.name}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Inline Custom NoteType / Field Editor */}
          {ntEditorMode !== "none" && (
            <div className="rounded-2xl bg-stone-50/90 dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-4 space-y-3">
              {ntEditorMode === "edit" && selectedNt &&
                getStudyRoleWarnings(selectedNt).map((warning) => (
                  <div key={warning} className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                    {warning}
                  </div>
                ))}
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                  {ntEditorMode === "create"
                    ? "Buat Tipe Catatan Custom"
                    : `Atur Fields & Depan/Belakang — ${selectedNt?.name ?? ""}`}
                </div>
                <button
                  type="button"
                  onClick={() => setNtEditorMode("none")}
                  aria-label="Tutup editor field"
                  className="p-1 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-zinc-800 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {ntEditorMode === "create" && (
                <div>
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                    Nama Tipe Catatan
                  </label>
                  <input
                    type="text"
                    value={customTypeName}
                    onChange={(e) => setCustomTypeName(e.target.value)}
                    placeholder="misal: N3 Kanji-Arti, Kotoba 2 Kolom"
                    className="w-full rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
                    Daftar Fields (minimal 2)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftFields((prev) => [
                        ...prev,
                        {
                          key: `field_${prev.length + 1}`,
                          label: `Field ${prev.length + 1}`,
                          type: "text",
                          required: false,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                  >
                    <Plus className="w-3 h-3" />
                    Tambah Field
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 gap-2">
                  {draftFields.map((f, idx) => (
                    <div
                      key={`${f.key}-${idx}`}
                      className="flex items-center gap-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-stone-200/80 dark:border-stone-800 px-2.5 py-1.5"
                    >
                      <span className="text-[10px] font-mono text-stone-400 w-4 shrink-0">
                        {idx + 1}.
                      </span>
                      <input
                        type="text"
                        value={f.label}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraftFields((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, label: val } : item
                            )
                          );
                        }}
                        placeholder={`Nama field ${idx + 1}`}
                        className="min-w-0 flex-1 bg-transparent text-xs text-stone-900 dark:text-stone-100 focus:outline-none"
                      />
                      {draftFields.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftFields((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          aria-label={`Hapus field ${f.label}`}
                          className="p-1 text-stone-400 hover:text-rose-500 dark:hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                    Field Depan (Pertanyaan)
                  </label>
                  <ModernSelect
                    compact
                    hideEmptyOption
                    options={draftFields
                      .filter((f) => f.label.trim())
                      .map((f) => ({ value: f.key, label: f.label }))}
                    value={draftFront}
                    onChange={setDraftFront}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                    Field Belakang (Jawaban &amp; Pilihan Ganda)
                  </label>
                  <ModernSelect
                    compact
                    hideEmptyOption
                    options={draftFields
                      .filter((f) => f.label.trim())
                      .map((f) => ({ value: f.key, label: f.label }))}
                    value={draftBack}
                    onChange={setDraftBack}
                  />
                </div>
              </div>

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

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {ntEditorMode === "edit" && selectedNt?.isBuiltin ? (
                  <button
                    type="button"
                    disabled={savingNt}
                    onClick={() => void handleSaveNoteType(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset Bawaan
                  </button>
                ) : (
                  <span className="text-[11px] text-stone-400">
                    Depan &amp; Belakang menentukan soal serta opsi Pilihan Ganda.
                  </span>
                )}

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setNtEditorMode("none")}
                    className="px-3 py-1.5 rounded-lg text-xs text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
                  >
                    Batal
                  </button>
                  {ntEditorMode === "create" ? (
                    <button
                      type="button"
                      disabled={savingNt || !customTypeName.trim()}
                      onClick={(e) => void handleCreateNoteType(e)}
                      className="px-3.5 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40 transition-colors"
                    >
                      {savingNt ? "Menyimpan..." : "Buat & Pilih"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={savingNt}
                      onClick={() => void handleSaveNoteType(false)}
                      className="px-3.5 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40 transition-colors"
                    >
                      {savingNt ? "Menyimpan..." : "Simpan Fields"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {fieldDefs.length > 0 && (
            <div className="rounded-xl bg-[var(--surface-muted)]/70 border border-[var(--border)] px-3.5 py-2 text-[11px] text-[var(--muted)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-[var(--foreground)]">Urutan default: </span>
                {fieldDefs.map((f, i) => `${i + 1}. ${f.label}`).join(" → ")}
              </div>
              <div className="text-[11px]">
                <span className="font-medium text-[var(--foreground)]">Depan:</span>{" "}
                {fieldDefs.find((f) => f.key === selectedNt?.frontField)?.label ?? selectedNt?.frontField}
                {" · "}
                <span className="font-medium text-[var(--foreground)]">Belakang:</span>{" "}
                {fieldDefs.find((f) => f.key === selectedNt?.backField)?.label ?? selectedNt?.backField}
              </div>
            </div>
          )}

          {/* Multi-file Batch Upload */}
          <div>
            <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--border)] bg-[var(--surface-muted)]/35 p-6 cursor-pointer hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40 transition-colors">
              <Upload className="w-5 h-5 text-[var(--accent)]" />
              <span className="text-xs font-medium text-[var(--foreground)] text-center">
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
                    <FileSpreadsheet className="w-3 h-3 text-[var(--accent)]" />
                    {f.name}
                    <button
                      type="button"
                      onClick={() =>
                        setFiles((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-stone-400 hover:text-rose-500 dark:hover:text-rose-400"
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
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/40 px-3.5 py-2.5 text-xs font-mono text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:opacity-50"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-[var(--muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={hasHeader}
                onChange={(e) => setHasHeader(e.target.checked)}
                className="rounded border-[var(--border)] accent-[var(--accent)]"
              />
              Lewati baris pertama (header)
            </label>

            <div className="flex gap-2 ml-auto">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl text-xs text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)] transition-colors"
                >
                  Tutup
                </button>
              )}
              <button
                type="submit"
                disabled={
                  previewLoading || (files.length === 0 && !rawText.trim())
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40 transition-colors shadow-xs"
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
          const mappedKeys = new Set(
            expandedColumns
              .map((c) => columnMappingMap[c.key])
              .filter(Boolean)
          );
          const visibleColumns = fieldDefs.filter(
            (def) =>
              def.required ||
              def.key === selectedNt?.frontField ||
              def.key === selectedNt?.backField ||
              mappedKeys.has(def.key) ||
              mappedPreviewItems.some((it) => Boolean(it.fields[def.key]?.trim()))
          );
          const showSourceCol = fileSummaries.length > 1;
          const q = previewQuery.trim().toLowerCase();
          const indexedItems = mappedPreviewItems.map((item, idx) => ({
            item,
            idx,
          }));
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

          const frontKey = selectedNt?.frontField ?? "";
          const backKey = selectedNt?.backField ?? "";
          const frontLabel =
            fieldDefs.find((f) => f.key === frontKey)?.label ?? frontKey;
          const backLabel =
            fieldDefs.find((f) => f.key === backKey)?.label ?? backKey;
          const hasAnyFront =
            !frontKey ||
            mappedPreviewItems.some((it) => Boolean(it.fields[frontKey]?.trim()));
          const hasAnyBack =
            !backKey ||
            mappedPreviewItems.some((it) => Boolean(it.fields[backKey]?.trim()));
          const fieldSelectOptions = fieldDefs.map((f) => ({
            value: f.key,
            label:
              f.key === frontKey
                ? `${f.label} (Depan)`
                : f.key === backKey
                  ? `${f.label} (Belakang)`
                  : f.label,
          }));

          return (
            <div className="space-y-3">
              {/* Detailed Summary Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/70 border border-stone-200/80 dark:border-stone-800 px-3 py-2">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    Total Kata / Kartu
                  </div>
                  <div className="text-base font-bold tabular-nums text-stone-900 dark:text-stone-50">
                    {mappedPreviewItems.length.toLocaleString("id-ID")}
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
                <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/70 border border-stone-200/80 dark:border-stone-800 px-3 py-2 space-y-1">
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    Deck Tujuan
                  </div>
                  <DeckSelect
                    decks={localDecks}
                    value={deckId}
                    onChange={setDeckId}
                    allowCreate
                    onDeckCreated={(newDeck) => {
                      setCreatedDecks((prev) =>
                        prev.some((d) => d.id === newDeck.id)
                          ? prev
                          : [...prev, newDeck]
                      );
                      setDeckId(newDeck.id);
                    }}
                  />
                </div>
                <div className="rounded-xl bg-stone-50 dark:bg-zinc-900/70 border border-stone-200/80 dark:border-stone-800 px-3 py-2 space-y-1">
                  <div className="flex items-center justify-between gap-1 text-[11px] text-stone-500 dark:text-stone-400">
                    <span>Tipe Catatan</span>
                    <span className="tabular-nums">{visibleColumns.length} kolom</span>
                  </div>
                  <ModernSelect
                    compact
                    hideEmptyOption
                    options={localNoteTypes.map((nt) => ({
                      value: nt.id,
                      label: nt.name,
                    }))}
                    value={noteTypeId}
                    onChange={setNoteTypeId}
                  />
                </div>
              </div>

              {/* Customizable Column Mapping */}
              {sourceColumnLabels.length > 0 && (
                <div className="rounded-2xl bg-stone-50/80 dark:bg-zinc-900/60 border border-stone-200/80 dark:border-stone-800 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Columns3 className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                          Pemetaan Kolom ke Field
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-stone-400">
                          Sesuaikan kolom mana yang masuk ke setiap field (atau lewati).
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedNt && (
                        <button
                          type="button"
                          onClick={() => setShowFieldManager((v) => !v)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                            showFieldManager
                              ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]"
                              : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800"
                          }`}
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                          Kelola Field ({fieldDefs.length})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const resetMap: Record<string, string> = {};
                          defaultMapping.forEach((k, idx) => {
                            resetMap[`${idx}:whole`] = k;
                          });
                          setSplitColumns(new Set());
                          setColumnMappingMap(resetMap);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset Default
                      </button>
                    </div>
                  </div>

                  {splittableColumns.size > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                      <span>
                        Terdeteksi kolom gabungan{" "}
                        <strong>Bacaan + Arti</strong> (mis.{" "}
                        <code className="font-mono">あいだ/ま Saat,sambil</code>
                        ). Klik <strong>Pisah Bacaan &amp; Arti</strong> pada kolom di bawah jika ingin memisahkannya otomatis.
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {expandedColumns.map((col) => {
                      const canSplit = splittableColumns.has(col.sourceIdx);
                      const isSplit = splitColumns.has(col.sourceIdx);
                      const showSplitBtn =
                        (canSplit && !isSplit) ||
                        (isSplit && col.part === "reading");

                      return (
                        <div
                          key={col.key}
                          className="rounded-xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-2.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-stone-800 dark:text-stone-200 truncate">
                              {col.label}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {showSplitBtn && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    toggleSplitColumn(col.sourceIdx)
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
                                    isSplit
                                      ? "bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/60"
                                      : "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 hover:bg-amber-200 dark:hover:bg-amber-900/70"
                                  }`}
                                >
                                  <Scissors className="w-2.5 h-2.5" />
                                  {isSplit
                                    ? "Batal Pisah"
                                    : "Pisah Bacaan & Arti"}
                                </button>
                              )}
                              <span className="text-[10px] font-mono text-stone-400">
                                #{col.sourceIdx + 1}
                              </span>
                            </div>
                          </div>
                          {col.sample && (
                            <div
                              title={col.sample}
                              className="text-[11px] text-stone-500 dark:text-stone-400 truncate"
                            >
                              Contoh: {col.sample}
                            </div>
                          )}
                          <ModernSelect
                            compact
                            emptyLabel="Lewati (Jangan impor)"
                            placeholder="Pilih field..."
                            options={fieldSelectOptions}
                            value={columnMappingMap[col.key] ?? ""}
                            onChange={(nextFieldKey) => {
                              setColumnMappingMap((prev) => ({
                                ...prev,
                                [col.key]: nextFieldKey,
                              }));
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>

                  {/* Quick Front/Back & Add Custom Field right inside Preview */}
                  {selectedNt && (
                    <div className="pt-2 border-t border-stone-200/70 dark:border-stone-800 grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                          Kartu Depan (Front)
                        </label>
                        <ModernSelect
                          compact
                          hideEmptyOption
                          options={fieldDefs.map((f) => ({
                            value: f.key,
                            label: f.label,
                          }))}
                          value={frontKey}
                          onChange={(nextFront) =>
                            void handleQuickUpdateFrontBack(nextFront, backKey)
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                          Kartu Belakang (Pilihan Ganda)
                        </label>
                        <ModernSelect
                          compact
                          hideEmptyOption
                          options={fieldDefs.map((f) => ({
                            value: f.key,
                            label: f.label,
                          }))}
                          value={backKey}
                          onChange={(nextBack) =>
                            void handleQuickUpdateFrontBack(frontKey, nextBack)
                          }
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                          Tambah Field Custom
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={quickFieldLabel}
                            onChange={(e) => setQuickFieldLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void handleQuickAddField();
                              }
                            }}
                            placeholder="Nama field baru..."
                            className="min-w-0 flex-1 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] px-2.5 py-1.5 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <button
                            type="button"
                            disabled={savingNt || !quickFieldLabel.trim()}
                            onClick={() => void handleQuickAddField()}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-xs font-semibold disabled:opacity-40 hover:opacity-90 transition-opacity shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Tambah
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {selectedNt && showFieldManager && (
                    <div className="rounded-xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-semibold text-stone-700 dark:text-stone-200">
                          Kelola Field Tipe &ldquo;{selectedNt.name}&rdquo;
                          <span className="ml-1.5 font-normal text-stone-400">
                            (edit nama, ubah tipe, urutkan, atau hapus)
                          </span>
                        </div>
                        {selectedNt.isBuiltin && (
                          <button
                            type="button"
                            disabled={savingNt}
                            onClick={() => void handleResetNoteTypeDefault()}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Reset Bawaan
                          </button>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        {fieldDefs.map((f, idx) => {
                          const isRenaming = renamingFieldKey === f.key;
                          const isFront = f.key === frontKey;
                          const isBack = f.key === backKey;

                          return (
                            <div
                              key={f.key}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200/80 dark:border-stone-800 bg-stone-50/70 dark:bg-zinc-900/50 px-2.5 py-1.5 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1">
                                <span className="text-[10px] font-mono text-stone-400 w-4 text-center shrink-0">
                                  {idx + 1}
                                </span>
                                {isRenaming ? (
                                  <div className="flex items-center gap-1 flex-1 min-w-0">
                                    <input
                                      type="text"
                                      value={renamingFieldLabel}
                                      onChange={(e) =>
                                        setRenamingFieldLabel(e.target.value)
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          void handleRenameField(f.key);
                                        } else if (e.key === "Escape") {
                                          setRenamingFieldKey(null);
                                        }
                                      }}
                                      autoFocus
                                      className="min-w-0 flex-1 rounded-md border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#18181B] px-2 py-0.5 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                                    />
                                    <button
                                      type="button"
                                      disabled={
                                        savingNt || !renamingFieldLabel.trim()
                                      }
                                      onClick={() => void handleRenameField(f.key)}
                                      className="p-1 rounded-md bg-[var(--accent)] text-[var(--accent-fg)] disabled:opacity-40"
                                      title="Simpan nama"
                                    >
                                      <Check className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setRenamingFieldKey(null)}
                                      className="p-1 rounded-md text-stone-500 hover:bg-stone-200 dark:hover:bg-zinc-800"
                                      title="Batal"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="font-semibold text-stone-800 dark:text-stone-100 truncate">
                                      {f.label}
                                    </span>
                                    <span className="text-[10px] font-mono text-stone-400 hidden sm:inline">
                                      ({f.key})
                                    </span>
                                    {isFront && (
                                      <span className="px-1.5 py-0.2 rounded-sm bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                                        Depan
                                      </span>
                                    )}
                                    {isBack && (
                                      <span className="px-1.5 py-0.2 rounded-sm bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                                        Belakang
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={savingNt}
                                  onClick={() => void handleToggleFieldType(f.key)}
                                  title="Ubah tipe input (Teks pendek / Paragraf)"
                                  className="px-2 py-0.5 rounded-md border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] text-[10px] font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                                >
                                  {f.type === "textarea" ? "Paragraf" : "Teks"}
                                </button>
                                <button
                                  type="button"
                                  disabled={savingNt}
                                  onClick={() => {
                                    setRenamingFieldKey(f.key);
                                    setRenamingFieldLabel(f.label);
                                  }}
                                  title="Edit nama field"
                                  aria-label={`Edit nama field ${f.label}`}
                                  className="p-1 rounded-md text-stone-500 hover:text-stone-800 hover:bg-stone-200/70 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-zinc-800 transition-colors"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={savingNt || idx === 0}
                                  onClick={() => void handleMoveField(idx, -1)}
                                  title="Naikkan urutan"
                                  aria-label={`Naikkan ${f.label}`}
                                  className="p-1 rounded-md text-stone-500 hover:text-stone-800 hover:bg-stone-200/70 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-zinc-800 disabled:opacity-30 transition-colors"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    savingNt || idx === fieldDefs.length - 1
                                  }
                                  onClick={() => void handleMoveField(idx, 1)}
                                  title="Turunkan urutan"
                                  aria-label={`Turunkan ${f.label}`}
                                  className="p-1 rounded-md text-stone-500 hover:text-stone-800 hover:bg-stone-200/70 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-zinc-800 disabled:opacity-30 transition-colors"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={savingNt || fieldDefs.length <= 2}
                                  onClick={() => void handleDeleteField(f)}
                                  title={
                                    fieldDefs.length <= 2
                                      ? "Minimal harus ada 2 field"
                                      : "Hapus field"
                                  }
                                  aria-label={`Hapus field ${f.label}`}
                                  className="p-1 rounded-md text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:text-rose-300 dark:hover:bg-rose-950/50 disabled:opacity-30 transition-colors"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {(!hasAnyFront || !hasAnyBack) && (
                    <div className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/70 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                      <div className="space-y-0.5">
                        {!hasAnyFront && (
                          <div>
                            Field depan (<strong>{frontLabel}</strong>) belum dipetakan atau kosong.
                          </div>
                        )}
                        {!hasAnyBack && (
                          <div>
                            Field belakang / arti (<strong>{backLabel}</strong>) belum dipetakan atau kosong — mode Pilihan Ganda di Smart Review membutuhkan field ini.
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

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

                <div className="flex flex-wrap items-center gap-2.5">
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
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                    />
                  </div>
                  {filteredItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openCardModal(filteredItems[0].idx, "preview")}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] hover:bg-stone-50 dark:hover:bg-zinc-800 text-xs font-medium text-stone-700 dark:text-stone-200 transition-colors shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5 text-[var(--accent)]" />
                      Preview Flashcard
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setCheckedIndices(
                        allChecked
                          ? new Set()
                          : new Set(mappedPreviewItems.map((_, idx) => idx))
                      )
                    }
                    className="shrink-0 text-xs font-semibold text-[var(--accent)] hover:underline"
                  >
                    {allChecked ? "Batal semua" : "Pilih semua"}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400 px-0.5">
                <span>
                  Tip: Gunakan <strong>Shift + Klik</strong> pada baris untuk memilih atau mengecualikan banyak kartu sekaligus.
                </span>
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
                                : new Set(mappedPreviewItems.map((_, idx) => idx))
                            )
                          }
                          title={allChecked ? "Batal semua" : "Pilih semua"}
                          aria-label={allChecked ? "Batal semua" : "Pilih semua"}
                          className="inline-flex items-center justify-center"
                        >
                          {allChecked ? (
                            <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
                          ) : (
                            <Square className="w-4 h-4 text-stone-400" />
                          )}
                        </button>
                      </th>
                      <th className="w-12 px-2.5 py-2.5 text-center">No.</th>
                      <th className="w-16 px-2 py-2.5 text-center">Aksi</th>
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
                            3 + visibleColumns.length + (showSourceCol ? 1 : 0)
                          }
                          className="px-4 py-8 text-center text-stone-500 dark:text-stone-400"
                        >
                          Tidak ada data yang cocok dengan pencarian.
                        </td>
                      </tr>
                    ) : (
                      pageRows.map(({ item, idx }) => {
                        const checked = checkedIndices.has(idx);
                        const orderedFilteredIndices = filteredItems.map(
                          (f) => f.idx
                        );
                        return (
                          <tr
                            key={idx}
                            onClick={(e) =>
                              toggleRow(idx, e, orderedFilteredIndices)
                            }
                            className={`cursor-pointer select-none transition-colors ${
                              checked
                                ? "bg-white dark:bg-[#18181B] hover:bg-stone-50 dark:hover:bg-zinc-900/70"
                                : "bg-stone-50/70 dark:bg-zinc-900/40 opacity-50 hover:opacity-75"
                            }`}
                          >
                            <td className="px-3 py-2.5 text-center align-top">
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-[var(--accent)] inline-block" />
                              ) : (
                                <Square className="w-4 h-4 text-stone-400 inline-block" />
                              )}
                            </td>
                            <td className="px-2.5 py-2.5 text-center align-top tabular-nums text-stone-400 font-mono">
                              {idx + 1}
                            </td>
                            <td className="px-2 py-2 text-center align-top whitespace-nowrap">
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCardModal(idx, "preview");
                                  }}
                                  title="Preview sebagai flashcard"
                                  aria-label={`Preview flashcard baris ${idx + 1}`}
                                  className="inline-flex items-center justify-center w-6 h-6 rounded-lg text-stone-400 hover:text-[var(--accent)] hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCardModal(idx, "edit");
                                  }}
                                  title="Edit calon kartu ini"
                                  aria-label={`Edit kartu baris ${idx + 1}`}
                                  className={`inline-flex items-center justify-center w-6 h-6 rounded-lg transition-colors ${
                                    rowOverrides[idx]
                                      ? "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60"
                                      : "text-stone-400 hover:text-[var(--accent)] hover:bg-stone-100 dark:hover:bg-zinc-800"
                                  }`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              </div>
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
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {saving
                    ? "Menyimpan..."
                    : `Simpan ${checkedIndices.size.toLocaleString("id-ID")} Kartu`}
                </button>
              </div>

              {/* Flashcard Live Preview & Edit Modal */}
              {flashcardPreviewIdx !== null &&
                mappedPreviewItems[flashcardPreviewIdx] &&
                (() => {
                  const previewItem = mappedPreviewItems[flashcardPreviewIdx];
                  const posInFiltered = filteredItems.findIndex(
                    (f) => f.idx === flashcardPreviewIdx
                  );
                  const hasPrev = posInFiltered > 0;
                  const hasNext =
                    posInFiltered !== -1 &&
                    posInFiltered < filteredItems.length - 1;
                  const isIncluded = checkedIndices.has(flashcardPreviewIdx);
                  const isEdited = Boolean(rowOverrides[flashcardPreviewIdx]);

                  return createPortal(
                    <div
                      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs overflow-hidden overscroll-none"
                      onClick={() => setFlashcardPreviewIdx(null)}
                    >
                      <div
                        style={{ maxWidth: 520, maxHeight: "85dvh" }}
                        className="w-full rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl flex flex-col overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 pt-4 pb-3 border-b border-stone-200/80 dark:border-stone-800">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                              Kartu #{flashcardPreviewIdx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleRow(flashcardPreviewIdx)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold transition-colors ${
                                isIncluded
                                  ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
                                  : "bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25"
                              }`}
                            >
                              {isIncluded ? (
                                <CheckSquare className="w-3 h-3" />
                              ) : (
                                <Square className="w-3 h-3" />
                              )}
                              {isIncluded ? "Ikut" : "Skip"}
                            </button>
                            <div className="inline-flex rounded-lg bg-stone-100 dark:bg-zinc-900 p-0.5 border border-stone-200 dark:border-stone-800 text-[11px]">
                              <button
                                type="button"
                                onClick={() => setModalMode("preview")}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium transition-colors ${
                                  modalMode === "preview"
                                    ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                                    : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
                                }`}
                              >
                                <Eye className="w-3 h-3" />
                                Preview
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditCardFields({ ...previewItem.fields });
                                  setEditCardTags(previewItem.tags ?? "");
                                  setModalMode("edit");
                                }}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium transition-colors ${
                                  modalMode === "edit"
                                    ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                                    : "text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
                                }`}
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setFlashcardPreviewIdx(null)}
                            aria-label="Tutup preview"
                            className="p-1.5 rounded-lg text-stone-500 hover:text-stone-800 hover:bg-stone-100 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-zinc-800 transition-colors"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-3.5">
                        {modalMode === "preview" ? (
                          <CardLivePreview
                            key={`preview-${flashcardPreviewIdx}-${isEdited}`}
                            fields={previewItem.fields}
                            fieldDefs={fieldDefs}
                            frontField={frontKey}
                            backField={backKey}
                            deckName={targetDeckName}
                            noteTypeName={selectedNt?.name ?? "Kotoba"}
                            showBack={previewShowBack}
                            onToggleBack={() => setPreviewShowBack((v) => !v)}
                          />
                        ) : (
                          <div className="space-y-2.5 rounded-xl bg-stone-50/70 dark:bg-zinc-900/50 border border-stone-200 dark:border-stone-800 p-3.5">
                            {fieldDefs.map((f) => {
                              const val = editCardFields[f.key] ?? "";
                              const isLong =
                                (f.type === "textarea" && f.key !== "reading") ||
                                val.includes("\n") ||
                                val.length > 60;
                              return (
                                <div key={f.key} className="space-y-1">
                                  <label className="block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                                    {f.label}
                                  </label>
                                  {isLong ? (
                                    <textarea
                                      rows={Math.min(
                                        10,
                                        Math.max(5, val.split("\n").length + 1)
                                      )}
                                      value={val}
                                      onChange={(e) =>
                                        updateDraftField(f.key, e.target.value)
                                      }
                                      className="w-full min-h-[120px] max-h-[260px] overflow-y-auto resize-y px-2.5 py-2 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-700 text-xs leading-relaxed text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                                    />
                                  ) : (
                                    <input
                                      type="text"
                                      value={val}
                                      onChange={(e) =>
                                        updateDraftField(f.key, e.target.value)
                                      }
                                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                                    />
                                  )}
                                </div>
                              );
                            })}
                            <div className="space-y-1">
                              <label className="block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                                Tags
                              </label>
                              <input
                                type="text"
                                value={editCardTags}
                                onChange={(e) => updateDraftTags(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                              />
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <div className="flex items-center gap-2">
                                {isEdited ? (
                                  <>
                                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                                      Tersimpan otomatis
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        resetCardOverride(flashcardPreviewIdx)
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      Reset Baris
                                    </button>
                                  </>
                                ) : (
                                  <span className="text-[11px] text-stone-400">
                                    Perubahan tersimpan otomatis
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => saveCardOverride(true)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Lihat Preview
                              </button>
                            </div>
                          </div>
                        )}
                        </div>

                        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-t border-stone-200/80 dark:border-stone-800 bg-stone-50/50 dark:bg-zinc-900/40">
                          <button
                            type="button"
                            disabled={!hasPrev}
                            onClick={() => {
                              if (hasPrev) {
                                openCardModal(
                                  filteredItems[posInFiltered - 1].idx,
                                  modalMode
                                );
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                            Sebelumnya
                          </button>
                          <span className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums">
                            {posInFiltered >= 0
                              ? `${posInFiltered + 1} / ${filteredItems.length}`
                              : `1 / ${mappedPreviewItems.length}`}
                          </span>
                          <button
                            type="button"
                            disabled={!hasNext}
                            onClick={() => {
                              if (hasNext) {
                                openCardModal(
                                  filteredItems[posInFiltered + 1].idx,
                                  modalMode
                                );
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
                          >
                            Berikutnya
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>,
                    document.body
                  );
                })()}
            </div>
          );
        })()
      )}
    </div>
  );
}
