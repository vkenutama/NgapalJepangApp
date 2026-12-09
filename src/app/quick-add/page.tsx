"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Eye, Plus, Sparkles, Sliders } from "lucide-react";
import { CardLivePreview } from "@/components/CardLivePreview";
import { DeckSelect } from "@/components/DeckSelect";
import { ModernSelect } from "@/components/ModernSelect";
import { parseFieldDefsJson, type FieldDef } from "@/lib/types";

interface DeckOption {
  id: string;
  name: string;
  category: string;
  parentId?: string | null;
}

interface NoteTypeOption {
  id: string;
  name: string;
  kind: string;
  fieldsJson: string;
  frontField: string;
  backField: string;
}

function QuickAddForm() {
  const searchParams = useSearchParams();
  const initialDeckId = searchParams.get("deckId") ?? "";

  const [decks, setDecks] = useState<DeckOption[]>([]);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOption[]>([]);
  const [deckId, setDeckId] = useState(initialDeckId);
  const [noteTypeId, setNoteTypeId] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [tags, setTags] = useState("");
  const [createReverse, setCreateReverse] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Custom NoteType builder
  const [showCustomType, setShowCustomType] = useState(false);
  const [showMobilePreview, setShowMobilePreview] = useState(false);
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

    const deckList: DeckOption[] = dData.decks ?? [];
    const ntList: NoteTypeOption[] = ntData.noteTypes ?? [];

    setDecks(deckList);
    setNoteTypes(ntList);

    if (!deckId && deckList.length > 0) {
      setDeckId(initialDeckId || deckList[0].id);
    }
    if (!noteTypeId && ntList.length > 0) {
      // Default to Kotoba for quick add unless deck is bunpou
      const selectedDeck = deckList.find(
        (d) => d.id === (initialDeckId || deckList[0]?.id)
      );
      const preferred =
        selectedDeck?.category === "bunpou"
          ? ntList.find((nt) => nt.kind === "bunpou")
          : ntList.find((nt) => nt.kind === "kotoba");
      setNoteTypeId((preferred ?? ntList[0]).id);
    }
  }, [deckId, initialDeckId, noteTypeId]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    const hasDraft =
      Object.values(values).some((v) => v.trim().length > 0) ||
      tags.trim().length > 0;
    if (!hasDraft) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [tags, values]);

  const activeNoteType = noteTypes.find((nt) => nt.id === noteTypeId);
  const fieldDefs: FieldDef[] = activeNoteType
    ? parseFieldDefsJson(activeNoteType.fieldsJson)
    : [];

  function handleFieldChange(key: string, val: string) {
    setValues((prev) => ({ ...prev, [key]: val }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!deckId || !noteTypeId) return;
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
      setSavedBanner(`Tersimpan: "${previewFront}" siap dipelajari!`);
      setValues({});
      setTags("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setSaving(false);
    }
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
      }),
    });

    if (res.ok) {
      const data = await res.json();
      setNoteTypes((prev) => [...prev, data.noteType]);
      setNoteTypeId(data.noteType.id);
      setCustomTypeName("");
      setShowCustomType(false);
      setValues({});
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Quick Add</h1>
          <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
            Tambah Kotoba atau Bunpou dari HP, langsung tersinkron ke PC.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowMobilePreview((v) => !v)}
            className={`lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
              showMobilePreview
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800"
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Preview
          </button>
          <button
            type="button"
            onClick={() => setShowCustomType((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium hover:bg-stone-50 dark:hover:bg-stone-800"
          >
            <Sliders className="w-3.5 h-3.5" />
            Custom Field
          </button>
        </div>
      </div>

      {showCustomType && (
        <form
          onSubmit={handleCreateCustomType}
          className="rounded-2xl bg-white dark:bg-[#18181B] border border-indigo-200 dark:border-indigo-900/60 p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="w-4 h-4 text-indigo-500" />
            Buat Tipe Catatan Kustom (ala Anki)
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-stone-500 mb-1">
                Nama Tipe
              </label>
              <input
                type="text"
                required
                value={customTypeName}
                onChange={(e) => setCustomTypeName(e.target.value)}
                placeholder="Mis. Kanji Detail / Keigo"
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-stone-500 mb-1">
                Daftar Field (pisahkan dengan koma)
              </label>
              <input
                type="text"
                required
                value={customFieldsRaw}
                onChange={(e) => setCustomFieldsRaw(e.target.value)}
                placeholder="Kanji, Onyomi, Kunyomi, Arti"
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-transparent px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCustomType(false)}
              className="px-3 py-1.5 text-xs text-stone-500"
            >
              Tutup
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-medium"
            >
              Simpan Tipe
            </button>
          </div>
        </form>
      )}

      {savedBanner && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-4 py-2.5 text-sm text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-800 p-5 space-y-4 shadow-xs"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-stone-500 mb-1">
              Deck Tujuan
            </label>
            <DeckSelect
              decks={decks}
              value={deckId}
              onChange={setDeckId}
              placeholder="Pilih deck tujuan..."
              allowCreate
              onDeckCreated={(newDeck) => {
                setDecks((prev) =>
                  prev.some((d) => d.id === newDeck.id)
                    ? prev
                    : [
                        ...prev,
                        {
                          id: newDeck.id,
                          name: newDeck.name,
                          category: newDeck.category ?? "mixed",
                          parentId: newDeck.parentId ?? null,
                        },
                      ]
                );
                setDeckId(newDeck.id);
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-500 mb-1">
              Tipe Catatan (Template Field)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {noteTypes.map((nt) => (
                <button
                  key={nt.id}
                  type="button"
                  onClick={() => {
                    setNoteTypeId(nt.id);
                    setValues({});
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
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

        {/* Dynamic Fields */}
        <div className="space-y-3.5 pt-3 border-t border-stone-100 dark:border-stone-800">
          {fieldDefs.map((field) => (
            <div key={field.key}>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5">
                {field.label}
                {field.required && <span className="text-rose-500 ml-0.5">*</span>}
              </label>

              {field.type === "select" && field.options ? (
                <ModernSelect
                  options={field.options}
                  value={values[field.key] ?? ""}
                  onChange={(val) => handleFieldChange(field.key, val)}
                  placeholder={`Pilih ${field.label.toLowerCase()}...`}
                  emptyLabel="Tidak dipilih"
                />
              ) : field.type === "textarea" ? (
                <textarea
                  rows={3}
                  required={field.required}
                  value={values[field.key] ?? ""}
                  onChange={(e) => handleFieldChange(field.key, e.target.value)}
                  placeholder={field.placeholder}
                  className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] focus:bg-white dark:focus:bg-[#18181B] px-3.5 py-2.5 text-sm placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-[var(--accent)] transition-colors"
                />
              ) : (
                <input
                  type="text"
                  required={field.required}
                  value={values[field.key] ?? ""}
                  onChange={(e) => handleFieldChange(field.key, e.target.value)}
                  placeholder={field.placeholder}
                  className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] focus:bg-white dark:focus:bg-[#18181B] px-3.5 py-2.5 text-sm placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-[var(--accent)] transition-colors"
                />
              )}
            </div>
          ))}

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5">
              Tag (pisahkan dengan koma)
            </label>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="mis. N3, kerja, percakapan"
              className="w-full rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] focus:bg-white dark:focus:bg-[#18181B] px-3.5 py-2.5 text-sm placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-[var(--accent)] transition-colors"
            />
          </div>

          <label className="flex items-center gap-2.5 rounded-xl border border-stone-200 dark:border-stone-700/80 bg-stone-50/70 dark:bg-[#18181B] px-3.5 py-2.5 text-xs text-stone-700 dark:text-stone-200 cursor-pointer hover:border-stone-300 dark:hover:border-stone-600 transition-colors">
            <input
              type="checkbox"
              checked={createReverse}
              onChange={(e) => setCreateReverse(e.target.checked)}
              className="rounded border-stone-300 accent-[var(--accent)] focus:ring-[var(--accent)]"
            />
            <span className="font-medium">
              Buat kartu bolak-balik (Depan→Belakang &amp; Belakang→Depan)
            </span>
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-semibold text-sm shadow-xs transition-colors disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          {saving ? "Menyimpan..." : "Simpan Kartu"}
        </button>
      </form>

      <div
        className={`lg:col-span-5 lg:sticky lg:top-20 ${
          showMobilePreview ? "block" : "hidden lg:block"
        }`}
      >
        <CardLivePreview
          fields={values}
          fieldDefs={fieldDefs}
          frontField={activeNoteType?.frontField ?? "word"}
          backField={activeNoteType?.backField ?? "meaning"}
          deckName={decks.find((d) => d.id === deckId)?.name ?? "Deck"}
          noteTypeName={activeNoteType?.name ?? "Kotoba"}
          createReverse={createReverse}
        />
      </div>
      </div>
    </div>
  );
}

export default function QuickAddPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-stone-500">Memuat...</div>}>
      <QuickAddForm />
    </Suspense>
  );
}
