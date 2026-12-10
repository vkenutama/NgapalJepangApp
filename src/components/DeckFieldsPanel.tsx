"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, Plus, X } from "lucide-react";
import {
  parseDeckCardTemplate,
  type DeckCardTemplate,
} from "@/lib/deck-field-layout";
import { newFieldKey, type ConfigurableType } from "@/lib/card-config";
import { validateFieldConfig } from "@/lib/card-config";
import type { FieldLayoutMap } from "@/lib/deck-field-layout";
import { parseFieldsJson } from "@/lib/types";
import { FieldConfigEditor } from "./FieldConfigEditor";
import s from "./FieldWorkbench.module.css";

type Profile = ConfigurableType & {
  id: string;
  name: string;
  noteCount: number;
  sample: { fieldsJson: string } | null;
};
export function DeckFieldsPanel({
  deckId,
  onClose,
  onSaved,
}: {
  deckId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [types, setTypes] = useState<Profile[]>([]);
  const [typeId, setTypeId] = useState("");
  const [template, setTemplate] = useState<DeckCardTemplate>({});
  const [original, setOriginal] = useState<string | null>(null);
  const [legacy, setLegacy] = useState<FieldLayoutMap | null>(null);
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [showCreateType, setShowCreateType] = useState(false);
  const [newTypeName, setNewTypeName] = useState("");
  const [newFrontLabel, setNewFrontLabel] = useState("");
  const [newBackLabel, setNewBackLabel] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/decks/${deckId}/fields`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setTypes(data.types);
      setTypeId(
        data.types.find((t: Profile) => t.noteCount > 0)?.id ??
          data.types[0]?.id ??
          "",
      );
      setTemplate(parseDeckCardTemplate(data.deck.cardTemplateJson));
      setOriginal(data.deck.cardTemplateJson);
      try {
        const saved = JSON.parse(
          localStorage.getItem(`ngapal:deck-field-layout:${deckId}`) || "null",
        );
        if (
          saved &&
          Object.keys(saved).length &&
          !validateFieldConfig({ fieldLayout: saved })
        )
          setLegacy(saved);
      } catch {}
    } catch (e) {
      setError(e instanceof Error ? e.message : "Pengaturan gagal dimuat.");
    } finally {
      setLoading(false);
    }
  }, [deckId]);
  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);
  const type = types.find((t) => t.id === typeId);
  async function createType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newTypeName.trim();
    const frontLabel = newFrontLabel.trim();
    const backLabel = newBackLabel.trim();
    if (!name || !frontLabel || !backLabel) {
      setError("Nama tipe dan nama field depan/belakang wajib diisi.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const frontField = newFieldKey(frontLabel, []);
      const backField = newFieldKey(backLabel, [
        { key: frontField, label: frontLabel, type: "text", required: true },
      ]);
      const res = await fetch("/api/note-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          kind: "custom",
          frontField,
          backField,
          fields: [
            { key: frontField, label: frontLabel, type: "text", required: true },
            { key: backField, label: backLabel, type: "textarea", required: true },
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal membuat tipe kartu.");
      const created: Profile = { ...data.noteType, noteCount: 0, sample: null };
      setTypes((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setTypeId(created.id);
      setShowCreateType(false);
      setNewTypeName("");
      setNewFrontLabel("");
      setNewBackLabel("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membuat tipe kartu.");
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/decks/${deckId}/fields`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedTemplate: original,
          template: { ...template, version: 2 },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={`${s.workbench} ${s.panel}`}
      aria-label="Pengaturan field deck"
    >
      <div className={s.header}>
        <div>
          <h2 className={s.heading}>Atur field deck</h2>
          <p className={s.muted}>
            Bawaan untuk kartu di deck ini. Setiap kartu tetap bisa disesuaikan.
          </p>
        </div>
        <button
          className={s.icon}
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label="Batal pengaturan field"
        >
          <X size={18} />
        </button>
      </div>
      {loading ? (
        <p className={s.muted}>Memuat field seluruh deck…</p>
      ) : (
        <>
          {legacy && (
            <div
              className={`${s.notice} ${s.toolbar}`}
              style={{ marginBottom: 20 }}
            >
              <span style={{ flex: 1 }}>
                Ada pengaturan lama di perangkat ini. Impor untuk meninjaunya
                sebelum menyimpan.
              </span>
              <button
                className={s.button}
                type="button"
                onClick={() => {
                  setTemplate((prev) => ({
                    ...prev,
                    fieldLayout: { ...prev.fieldLayout, ...legacy },
                  }));
                  setLegacy(null);
                }}
              >
                Impor pengaturan lama
              </button>
            </div>
          )}
          <label className={s.label} htmlFor="deck-field-type">
            Tipe kartu
          </label>
          <div className={s.typeControls}>
            <select
              id="deck-field-type"
              className={`${s.select} ${s.typeSelect}`}
              value={typeId}
              onChange={(e) => setTypeId(e.target.value)}
            >
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.noteCount} istilah
                </option>
              ))}
            </select>
            <button
              className={s.button}
              type="button"
              disabled={busy}
              onClick={() => {
                setShowCreateType((value) => !value);
                setError("");
              }}
            >
              <Plus size={15} /> Tambah tipe kartu
            </button>
          </div>
          {showCreateType && (
            <form className={s.createType} onSubmit={createType}>
              <p className={s.muted}>
                Tipe baru disimpan ke database dan tersedia di semua deck. Susunan khusus deck ini disimpan saat menekan “Simpan pengaturan deck”.
              </p>
              <label className={s.label} htmlFor="new-note-type-name">Nama tipe kartu</label>
              <input id="new-note-type-name" className={s.input} value={newTypeName} onChange={(e) => setNewTypeName(e.target.value)} placeholder="Mis. Kanji" required />
              <div className={s.createFields}>
                <div>
                  <label className={s.label} htmlFor="new-note-type-front">Field depan</label>
                  <input id="new-note-type-front" className={s.input} value={newFrontLabel} onChange={(e) => setNewFrontLabel(e.target.value)} placeholder="Mis. Kanji" required />
                </div>
                <div>
                  <label className={s.label} htmlFor="new-note-type-back">Field belakang</label>
                  <input id="new-note-type-back" className={s.input} value={newBackLabel} onChange={(e) => setNewBackLabel(e.target.value)} placeholder="Mis. Arti dan bacaan" required />
                </div>
              </div>
              <button className={s.primary} type="submit" disabled={busy || !newTypeName.trim() || !newFrontLabel.trim() || !newBackLabel.trim()}>
                {busy ? "Membuat…" : "Buat tipe kartu"}
              </button>
            </form>
          )}
          {type && (
            <FieldConfigEditor
              key={type.id}
              type={type}
              template={{
                ...template,
                profiles: { ...template.profiles, [type.id]: {} },
              }}
              values={parseFieldsJson(type.sample?.fieldsJson ?? "{}")}
              value={template.profiles?.[type.id] ?? {}}
              onChange={(config) =>
                setTemplate((prev) => ({
                  ...prev,
                  version: 2,
                  profiles: { ...prev.profiles, [type.id]: config },
                }))
              }
            />
          )}
        </>
      )}
      {error && (
        <p className={s.error} role="alert">
          {error}{" "}
          <button type="button" onClick={load}>
            Muat ulang
          </button>
        </p>
      )}
      <div className={s.footer}>
        <button
          className={s.button}
          type="button"
          onClick={onClose}
          disabled={busy}
        >
          Batal
        </button>
        <button
          className={s.primary}
          type="button"
          onClick={save}
          disabled={loading || busy || !type}
        >
          <Check size={15} />
          {busy ? "Menyimpan…" : "Simpan pengaturan deck"}
        </button>
      </div>
    </section>
  );
}
