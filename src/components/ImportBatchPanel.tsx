"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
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
import { FlashcardPreview } from "@/components/CardPreview";
import { ImportRowDialog } from "@/components/ImportRowDialog";
import { importRowErrors } from "@/lib/import-validation";
import { resolveNoteConfig } from "@/lib/card-config";
import { parseDeckCardTemplate, resolveCardFieldGroups, resolveStudyFieldRoles } from "@/lib/deck-field-layout";
import styles from "./ImportWorkbench.module.css";
import { useConfirm } from "@/components/ConfirmDialogProvider";
import { matchesSearchQuery } from "@/lib/search";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { DeckSelect, type DeckSelectItem } from "@/components/DeckSelect";
import { FuriganaText } from "@/components/FuriganaText";
import type { ModernSelectOption } from "@/components/ModernSelect";

function ModernSelect({ options, value, onChange, placeholder = "Pilih field", emptyLabel = "Lewati kolom ini", hideEmptyOption = false, label }: {
  options: ModernSelectOption[]; value: string; onChange: (value: string) => void;
  placeholder?: string; emptyLabel?: string; hideEmptyOption?: boolean; compact?: boolean; label?: string;
}) {
  return <select className={styles.select} aria-label={label || placeholder} value={value} onChange={(event) => onChange(event.target.value)}>
    {!hideEmptyOption && <option value="">{emptyLabel}</option>}
    {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>;
}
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
  const [savingNt, setSavingNt] = useState(false);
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
  const [rowOverrides, setRowOverrides] = useState<
    Record<number, { fields: NoteFields; tags?: string }>
  >({});
  const [editCardFields, setEditCardFields] = useState<NoteFields>({});
  const [editCardTags, setEditCardTags] = useState("");
  const [previewQuery, setPreviewQuery] = useState("");
  const debouncedPreviewQuery = useDebouncedValue(previewQuery.trim());
  const [previewPage, setPreviewPage] = useState(0);
  const [invalidOnly, setInvalidOnly] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [modalReturnFocus, setModalReturnFocus] = useState<HTMLElement | null>(null);
  const isCardModalOpen = flashcardPreviewIdx !== null;

  useEffect(() => {
    if (!deckId && (defaultDeckId || localDecks[0]?.id)) {
      // Deck choices may hydrate after this panel mounts.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDeckId(defaultDeckId || localDecks[0].id);
    }
  }, [deckId, localDecks, defaultDeckId]);

  useEffect(() => {
    if (!noteTypeId && (defaultNoteTypeId || localNoteTypes[0]?.id)) {
      // Note types may hydrate after this panel mounts.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNoteTypeId(defaultNoteTypeId || localNoteTypes[0].id);
    }
  }, [defaultNoteTypeId, noteTypeId, localNoteTypes]);

  const [deckTemplate, setDeckTemplate] = useState(() => parseDeckCardTemplate());
  const [templateLoading, setTemplateLoading] = useState(true);
  const [templateError, setTemplateError] = useState("");
  const [templateRetry, setTemplateRetry] = useState(0);
  const allowLeave = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    // Reset request state whenever the destination deck changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTemplateLoading(true);
    setTemplateError("");
    fetch(`/api/decks/${deckId}/fields?templateOnly=1`, { signal: controller.signal }).then(async (res) => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memuat susunan field deck.");
      if (!controller.signal.aborted) setDeckTemplate(parseDeckCardTemplate(data.deck.cardTemplateJson));
    }).catch((error) => {
      if (!controller.signal.aborted) setTemplateError(error instanceof Error ? error.message : "Gagal memuat susunan field.");
    }).finally(() => { if (!controller.signal.aborted) setTemplateLoading(false); });
    return () => controller.abort();
  }, [deckId, templateRetry]);

  const hasDraft = Boolean(previewItems || rawText.trim() || files.length || ntEditorMode !== "none");
  useEffect(() => {
    if (!hasDraft) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!allowLeave.current) { event.preventDefault(); event.returnValue = ""; }
    };
    const guardLink = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download") || link.href === window.location.href || link.origin !== window.location.origin) return;
      event.preventDefault();
      event.stopPropagation();
      void confirmDialog({ title: "Tinggalkan draft impor?", message: "File, pemetaan, dan koreksi kartu belum disimpan. Draft akan hilang jika meninggalkan halaman ini.", confirmLabel: "Tinggalkan draft", variant: "warning" }).then((leave) => {
        if (leave) { allowLeave.current = true; window.location.assign(link.href); }
      });
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guardLink, true);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", guardLink, true); };
  }, [hasDraft, confirmDialog]);

  const selectedNt = localNoteTypes.find((nt) => nt.id === noteTypeId);
  const fieldDefs: FieldDef[] = useMemo(
    () => (selectedNt ? resolveNoteConfig(selectedNt, {}, deckTemplate).fields : []),
    [selectedNt, deckTemplate]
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
    const typeFields = parseFieldDefsJson(selectedNt.fieldsJson);
    const initialFront = selectedNt.frontField || typeFields[0]?.key || "";
    const initialBack = selectedNt.backField || typeFields[1]?.key || "";
    const inferredRoles = buildDefaultStudyFieldRoles(
      typeFields,
      initialFront,
      initialBack
    );
    const savedRoles = parseStudyFieldRoles(selectedNt.studyRolesJson);
    const resolvedBack = savedRoles.meaningField ?? inferredRoles.meaningField;
    setNtEditorMode((m) => (m === "edit" ? "none" : "edit"));
    setDraftFields(typeFields.map((f) => ({ ...f })));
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
    if (!(await confirmDialog({ title: "Simpan perubahan tipe bersama?", message: "Perubahan ini berlaku untuk semua kartu yang memakai tipe " + selectedNt.name + ", di semua deck. Impor kartu belum disimpan.", confirmLabel: "Simpan tipe bersama", variant: "warning" }))) return;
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
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan tipe catatan");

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

  async function handlePreview(e: React.FormEvent) {
    e.preventDefault();
    if (ntEditorMode !== "none") {
      setErrorMsg("Simpan atau tutup editor tipe bersama sebelum membuat pratinjau.");
      return;
    }
    if (!noteTypeId || !deckId || templateLoading || templateError || (files.length === 0 && !rawText.trim())) return;

    setPreviewLoading(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setPreviewItems(null);

    try {
      const formData = new FormData();
      formData.append("noteTypeId", noteTypeId);
      formData.append("deckId", deckId);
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
      if (!res.ok) throw new Error(data.error || "Gagal memproses pratinjau");

      const items: PreviewItem[] = data.items ?? [];
      const nextDefaultMapping: string[] = data.defaultMapping ?? [];
      const initialMap: Record<string, string> = {};
      nextDefaultMapping.forEach((targetKey, idx) => {
        initialMap[`${idx}:whole`] = targetKey;
      });
      setInvalidOnly(false);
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
      requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal memuat pratinjau");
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

  const rowErrors = useMemo(() => (mappedPreviewItems || []).map((item) => selectedNt ? importRowErrors(item.fields, selectedNt, deckTemplate) : ["Pilih tipe catatan."]), [mappedPreviewItems, selectedNt, deckTemplate]);
  const invalidSelected = rowErrors.filter((errors, index) => errors.length && checkedIndices.has(index)).length;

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
    if (!mappedPreviewItems || !deckId || !noteTypeId || templateLoading || templateError) return;
    if (invalidSelected) { setErrorMsg(invalidSelected + " baris terpilih belum valid. Perbaiki atau keluarkan baris yang ditandai."); return; }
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
      requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  }

  function openCardModal(idx: number, mode: "preview" | "edit" = "preview", trigger?: HTMLElement) {
    if (!isCardModalOpen) setModalReturnFocus(trigger || document.activeElement as HTMLElement);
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
    <fieldset disabled={saving || previewLoading || savingNt} className={styles.workbench}>
      <p className={styles.help}>Pilih sumber → Periksa kartu → Simpan ke deck. Perubahan pratinjau belum masuk ke koleksi.</p>
      {templateLoading && <p role="status" className={styles.help}>Memuat susunan field deck…</p>}
      {templateError && <p role="alert" className={styles.rowError}>{templateError} <button type="button" onClick={() => setTemplateRetry((value) => value + 1)}>Coba lagi</button></p>}
      {successMsg && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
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
              </div>
              <div className="flex flex-wrap gap-1.5">
                {localNoteTypes.map((nt) => (
                  <button
                    key={nt.id}
                    type="button"
                    aria-pressed={nt.id === noteTypeId}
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

          {/* Multi-file Batch Upload */}
          <div>
            <label className={styles.upload + " flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--border)] bg-[var(--surface-muted)]/35 p-6 cursor-pointer hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40 transition-colors"}>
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
                aria-label="Pilih file impor"
                className={styles.fileInput}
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
                      aria-label={"Keluarkan file " + f.name}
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
          <label htmlFor="import-text" className={styles.label}>Atau tempel data teks</label>
          <p className={styles.help}>Pisahkan kolom dengan tab atau koma. Sesuaikan kolom pada tahap berikutnya.</p>
          <textarea
            id="import-text"
            rows={4}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            disabled={files.length > 0}
            placeholder={selectedNt?.kind === "bunpou" ? "〜ようにする\tberusaha untuk ~\tKata kerja + ようにする" : "努力\tどりょく\tusaha, kerja keras"}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/40 px-3.5 py-2.5 text-xs font-mono text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:opacity-50"
          />

          <div className={styles.sourceActions}>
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
                  onClick={async () => { if (!hasDraft || await confirmDialog({ title: "Tutup draft impor?", message: "Draft belum disimpan ke koleksi dan akan hilang saat panel ditutup.", confirmLabel: "Tutup draft", variant: "warning" })) onClose(); }}
                  className="px-3.5 py-2 rounded-xl text-xs text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-muted)] transition-colors"
                >
                  Tutup
                </button>
              )}
              <button
                type="submit"
                disabled={
                  previewLoading || templateLoading || Boolean(templateError) || !deckId || !noteTypeId || (files.length === 0 && !rawText.trim())
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40 transition-colors shadow-xs"
              >
                <Eye className="w-3.5 h-3.5" />
                {previewLoading ? "Memproses..." : "Pratinjau data"}
              </button>
            </div>
          </div>
          <details className={styles.advanced}>
            <summary>Pengaturan tipe catatan bersama</summary>
            <p className={styles.help}>Pilihan lanjutan. Perubahan tipe berlaku untuk semua deck yang memakainya, terpisah dari pemetaan impor.</p>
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
                    Edit tipe bersama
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
                    Tipe baru
                  </button>
                </div>

          {/* Inline Custom NoteType / Field Editor */}
          {ntEditorMode !== "none" && (
            <div className="rounded-2xl bg-stone-50/90 dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 p-4 space-y-3">
              <p className={styles.help}>Pengaturan tipe bersama berlaku di semua deck yang memakai tipe ini. Perubahan hanya diterapkan setelah Anda menyimpan tipe; bukan saat memetakan kolom impor.</p>
              {ntEditorMode === "edit" && selectedNt &&
                getStudyRoleWarnings(selectedNt).map((warning) => (
                  <div key={warning} className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                    {warning}
                  </div>
                ))}
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                  {ntEditorMode === "create"
                    ? "Buat tipe catatan baru"
                    : `Edit tipe bersama dan sisi kartu — ${selectedNt?.name ?? ""}`}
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
                    aria-label="Nama tipe catatan baru"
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
                    Daftar field (minimal 2)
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
                        aria-label={"Nama field " + (idx + 1)}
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
                    label="Field pertanyaan tipe bersama"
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
                    label="Field jawaban tipe bersama"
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
                      {savingNt ? "Menyimpan..." : "Simpan tipe bersama"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          </details>

          <details className={styles.example}>
            <summary>Lihat contoh untuk {selectedNt?.name || "tipe terpilih"}</summary>
            <p className={styles.help}>Contoh TSV dengan baris judul. Centang “Lewati baris pertama” jika Anda menggunakan baris judul.</p>
            <pre>{fieldDefs.map((field) => field.label).join("\t") + "\n" + fieldDefs.map((field) => {
              if (field.key === "reading") return "どりょく";
              if (field.key === "jlptLevel") return "N4";
              if (field.key === selectedNt?.frontField) return selectedNt?.kind === "bunpou" ? "〜ようにする" : "努力";
              if (field.key === selectedNt?.backField) return selectedNt?.kind === "bunpou" ? "berusaha untuk ~" : "usaha, kerja keras";
              return "";
            }).join("\t")}</pre>
          </details>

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
          const q = debouncedPreviewQuery.toLowerCase();
          const indexedItems = mappedPreviewItems.map((item, idx) => ({
            item,
            idx,
          }));
          const filteredItems = indexedItems.filter(({ item, idx }) => (!q || matchesSearchQuery(q, ...Object.values(item.fields))) && (!invalidOnly || rowErrors[idx]?.length));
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

          const effectiveRoles = selectedNt ? resolveStudyFieldRoles({ ...selectedNt, kind: selectedNt.kind || "custom" }, {}, deckTemplate) : null;
          const frontKey = effectiveRoles?.frontField || selectedNt?.frontField || "";
          const backKey = effectiveRoles?.meaningField || selectedNt?.backField || "";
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
            <div className={styles.review + (onClose ? " " + styles.embeddedReview : "")}>
              <div className={styles.summaryGrid}>
                <div className={styles.summaryCount}>
                  <h2>Periksa kartu</h2>
                  <p>{mappedPreviewItems.length.toLocaleString("id-ID")} baris ditemukan · {checkedIndices.size.toLocaleString("id-ID")} dipilih</p>
                </div>
                <div><span className={styles.label}>Deck tujuan</span>
                  <DeckSelect decks={localDecks} value={deckId} onChange={setDeckId} allowCreate
                    onDeckCreated={(newDeck) => {
                      setCreatedDecks((prev) => prev.some((deck) => deck.id === newDeck.id) ? prev : [...prev, newDeck]);
                      setDeckId(newDeck.id); onDeckCreated?.(newDeck);
                    }} />
                </div>
                <label className={styles.label}>Tipe catatan
                  <ModernSelect hideEmptyOption label="Tipe catatan untuk impor"
                    options={localNoteTypes.map((type) => ({ value: type.id, label: type.name }))}
                    value={noteTypeId} onChange={setNoteTypeId} />
                </label>
              </div>

              {/* Customizable Column Mapping */}
              {sourceColumnLabels.length > 0 && (
                <details className={styles.mapping}>
                  <summary>Sesuaikan pemetaan kolom <span className={styles.help}>({expandedColumns.length} kolom · hanya untuk impor ini)</span></summary>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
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
                        Reset pemetaan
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
                            label={"Tujuan " + col.label}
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

                  <p className={styles.help}>Pemetaan hanya berlaku untuk impor ini. Susunan tampilan mengikuti pengaturan deck tujuan.</p>
                </details>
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
                      aria-label="Cari di pratinjau"
                      placeholder="Cari di pratinjau..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                    />
                  </div>
                  {filteredItems.length > 0 && (
                    <button
                      type="button"
                      onClick={(event) => openCardModal(filteredItems[0].idx, "preview", event.currentTarget)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B] hover:bg-stone-50 dark:hover:bg-zinc-800 text-xs font-medium text-stone-700 dark:text-stone-200 transition-colors shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5 text-[var(--accent)]" />
                      Pratinjau kartu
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
                  Centang baris yang akan disimpan. <strong>Shift + Klik</strong> memilih rentang baris.
                </span>
              </div>

              {(invalidOnly || rowErrors.some((errors) => errors.length > 0)) && <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className={styles.checkbox} checked={invalidOnly} onChange={(event) => { setInvalidOnly(event.target.checked); setPreviewPage(0); }} />
                Hanya baris bermasalah
              </label>}
              {/* Structured Data Table */}
              <div className="max-h-96 overflow-auto rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#18181B]">
                <table className="w-full text-left border-collapse text-xs">
                  <caption className="sr-only">Calon kartu impor. Centang baris yang akan disimpan, atau edit untuk memperbaiki isi.</caption>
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
                          aria-pressed={allChecked}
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
                          {invalidOnly ? "Tidak ada baris bermasalah yang cocok. Matikan filter untuk melihat semua kartu." : "Tidak ada data yang cocok dengan pencarian."}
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
                              <input type="checkbox" checked={checked} aria-label={"Sertakan baris " + (idx + 1)}
                                className={styles.checkbox} onClick={(event) => { event.stopPropagation(); toggleRow(idx, event, orderedFilteredIndices); }} onChange={() => {}} />
                            </td>
                            <td className="px-2.5 py-2.5 text-center align-top tabular-nums">
                              {idx + 1}
                              {Boolean(rowErrors[idx]?.length) && <p className={styles.rowError} role="status">{rowErrors[idx].join(" ")}</p>}
                            </td>
                            <td className="px-2 py-2 text-center align-top whitespace-nowrap">
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCardModal(idx, "preview", e.currentTarget);
                                  }}
                                  title="Pratinjau kartu"
                                  aria-label={`Pratinjau kartu baris ${idx + 1}`}
                                  className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-stone-400 hover:text-[var(--accent)] hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCardModal(idx, "edit", e.currentTarget);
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
                      Sebelumnya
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
                      Berikutnya
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Persistent review actions */}
              <div className={styles.reviewDock + (onClose ? " " + styles.embeddedDock : "")}>
                <div className={styles.reviewSummary}>
                  <strong>{checkedIndices.size} kartu dipilih</strong><span>Ke {targetDeckName} · {selectedNt?.name}</span>
                  {invalidSelected > 0 && <span className={styles.rowError} role="status">{invalidSelected} baris perlu diperbaiki atau dikeluarkan.</span>}
                </div>
                <div className={styles.reviewActions}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    if (Object.keys(rowOverrides).length && !(await confirmDialog({ title: "Kembali ke sumber?", message: "Koreksi baris akan dihapus saat pratinjau dibuat ulang. File dan teks sumber tetap tersedia.", confirmLabel: "Kembali ke sumber", variant: "warning" }))) return;
                    setPreviewItems(null);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium hover:bg-stone-100 dark:hover:bg-zinc-800"
                >
                  Ubah sumber
                </button>

                <button
                  type="button"
                  disabled={saving || checkedIndices.size === 0 || invalidSelected > 0 || templateLoading || Boolean(templateError)}
                  onClick={handleConfirmImport}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold disabled:opacity-40 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {saving
                    ? "Menyimpan..."
                    : `Simpan ${checkedIndices.size.toLocaleString("id-ID")} Kartu`}
                </button>
              </div>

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
                    <ImportRowDialog returnFocusTarget={modalReturnFocus} onClose={() => setFlashcardPreviewIdx(null)}>
                      <div
                        style={{ maxWidth: 520, maxHeight: "85dvh" }}
                        className="w-full rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-800 shadow-2xl flex flex-col overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 pt-4 pb-3 border-b border-stone-200/80 dark:border-stone-800">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <h2 id="import-row-title" className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                              Kartu #{flashcardPreviewIdx + 1}
                            </h2>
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
                              {isIncluded ? "Ikut" : "Lewati"}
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
                                Pratinjau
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
                            aria-label="Tutup pratinjau"
                            className="p-1.5 rounded-lg text-stone-500 hover:text-stone-800 hover:bg-stone-100 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-zinc-800 transition-colors"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-3.5">
                        {modalMode === "preview" ? (
                          <FlashcardPreview key={flashcardPreviewIdx} values={previewItem.fields}
                            frontFields={resolveCardFieldGroups(fieldDefs, previewItem.fields, frontKey, backKey, undefined, undefined,
                              selectedNt ? { type: selectedNt, template: deckTemplate } : undefined).frontDefs}
                            backFields={resolveCardFieldGroups(fieldDefs, previewItem.fields, frontKey, backKey, undefined, undefined,
                              selectedNt ? { type: selectedNt, template: deckTemplate } : undefined).backDefs}
                            typeName={(selectedNt?.name || "Kartu") + " · " + targetDeckName} ariaLabel="Pratinjau kartu impor" />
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
                                  <label htmlFor={"import-edit-" + f.key} className="block text-[11px] font-semibold text-stone-600 dark:text-stone-300">
                                    {f.label}
                                  </label>
                                  {isLong ? (
                                    <textarea
                                      rows={Math.min(
                                        10,
                                        Math.max(5, val.split("\n").length + 1)
                                      )}
                                      id={"import-edit-" + f.key}
                                      value={val}
                                      onChange={(e) =>
                                        updateDraftField(f.key, e.target.value)
                                      }
                                      className="w-full min-h-[120px] max-h-[260px] overflow-y-auto resize-y px-2.5 py-2 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200 dark:border-stone-700 text-xs leading-relaxed text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                                    />
                                  ) : (
                                    <input
                                      id={"import-edit-" + f.key}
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
                                Tag
                              </label>
                              <input
                                type="text"
                                aria-label="Tag kartu impor"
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
                                      Diterapkan ke pratinjau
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
                                    Draft hanya untuk pratinjau; simpan kartu untuk menyelesaikan.
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => saveCardOverride(true)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Lihat pratinjau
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
                    </ImportRowDialog>,
                    document.body
                  );
                })()}
            </div>
          );
        })()
      )}
    </fieldset>
  );
}
