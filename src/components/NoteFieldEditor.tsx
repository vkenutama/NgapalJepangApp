"use client";
import { useEffect, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import {
  parseNoteConfig,
  resolveNoteConfig,
  newFieldKey,
  validateFieldConfig,
  type ConfigurableType,
  type NoteConfig,
} from "@/lib/card-config";
import type { FieldLayoutMap } from "@/lib/deck-field-layout";
import { parseDeckCardTemplate } from "@/lib/deck-field-layout";
import { parseFieldsJson } from "@/lib/types";
import { FieldConfigEditor } from "./FieldConfigEditor";
import s from "./FieldWorkbench.module.css";

export interface EditableNote {
  id: string;
  fieldsJson: string;
  tags: string;
  cardConfigJson?: string | null;
  updatedAt?: string;
  noteType: ConfigurableType & { id: string; name: string };
  deck: { id: string };
}
export function NoteFieldEditor({
  note,
  onCancel,
  onSaved,
  onConvert,
  initialTab = "isi",
  onStatusChange,
}: {
  note: EditableNote;
  onCancel: () => void;
  onSaved: () => void;
  onConvert: () => void;
  initialTab?: "isi" | "susunan";
  onStatusChange?: (status: { dirty: boolean; busy: boolean }) => void;
}) {
  const [fields, setFields] = useState(() => parseFieldsJson(note.fieldsJson));
  const [tags, setTags] = useState(note.tags);
  const [config, setConfig] = useState<NoteConfig>(() =>
    parseNoteConfig(note.cardConfigJson),
  );
  const [template, setTemplate] = useState(() => parseDeckCardTemplate());
  const [tab, setTab] = useState(initialTab);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [legacy, setLegacy] = useState<FieldLayoutMap | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = JSON.parse(
          localStorage.getItem(`ngapal:card-field-layouts:${note.deck.id}`) ||
            "{}",
        )[note.id];
        if (
          saved &&
          Object.keys(saved).length &&
          !validateFieldConfig({ fieldLayout: saved })
        )
          setLegacy(saved);
      } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, [note.id, note.deck.id]);
  useEffect(() => {
    let active = true;
    fetch(`/api/decks/${note.deck.id}/fields`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        if (active) {
          setTemplate(parseDeckCardTemplate(data.deck.cardTemplateJson));
          setLoaded(true);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [note.deck.id]);
  const resolved = resolveNoteConfig(note.noteType, fields, template, config);
  const dirty =
    JSON.stringify(fields) !==
      JSON.stringify(parseFieldsJson(note.fieldsJson)) ||
    tags !== note.tags ||
    JSON.stringify(config) !==
      JSON.stringify(parseNoteConfig(note.cardConfigJson));
  useEffect(() => {
    onStatusChange?.({ dirty, busy });
  }, [dirty, busy, onStatusChange]);
  async function save() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fields,
          tags,
          cardConfig: config,
          expectedUpdatedAt: note.updatedAt,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan kartu.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className={s.workbench}
      style={{ paddingTop: 16, borderTop: "1px solid var(--border)" }}
    >
      <div className={s.header}>
        <div>
          <h3 className={s.heading}>Edit kartu</h3>
          <p className={s.muted}>
            Perubahan berlaku untuk kedua arah dari istilah ini.
          </p>
        </div>
        <div className={s.toolbar}>
          <span className={s.pill}>{note.noteType.name}</span>
          <button
            className={s.button}
            disabled={busy || dirty}
            title={
              dirty
                ? "Simpan atau batalkan edit sebelum mengubah tipe"
                : "Ubah tipe dengan pratinjau"
            }
            onClick={onConvert}
          >
            Ubah tipe…
          </button>
        </div>
      </div>
      <div className={s.tabs} role="tablist" aria-label="Editor kartu">
        <button
          className={s.tab}
          role="tab"
          aria-selected={tab === "isi"}
          onClick={() => setTab("isi")}
        >
          Isi kartu
        </button>
        <button
          className={s.tab}
          role="tab"
          aria-selected={tab === "susunan"}
          onClick={() => setTab("susunan")}
        >
          Susunan field
        </button>
      </div>
      {legacy && (
        <div
          className={`${s.notice} ${s.toolbar}`}
          style={{ marginBottom: 16 }}
        >
          <span style={{ flex: 1 }}>
            Pengaturan kartu lama tersedia di perangkat ini.
          </span>
          <button
            className={s.button}
            onClick={() => {
              setConfig((prev) => ({
                ...prev,
                fieldLayout: { ...prev.fieldLayout, ...legacy },
              }));
              setLegacy(null);
            }}
          >
            Impor untuk ditinjau
          </button>
        </div>
      )}
      {!loaded ? (
        <p className={s.muted}>Memuat pengaturan deck…</p>
      ) : tab === "isi" ? (
        <>
          <div className={s.grid}>
            {resolved.fields.map((f) => (
              <label
                key={f.key}
                style={
                  f.type === "textarea" ? { gridColumn: "1 / -1" } : undefined
                }
              >
                <span className={s.label}>{f.label}</span>
                {f.type === "textarea" ? (
                  <textarea
                    className={s.textarea}
                    value={fields[f.key] ?? ""}
                    onChange={(e) =>
                      setFields((prev) => ({
                        ...prev,
                        [f.key]: e.target.value,
                      }))
                    }
                  />
                ) : f.type === "select" ? (
                  <select
                    className={s.select}
                    value={fields[f.key] ?? ""}
                    onChange={(e) =>
                      setFields((prev) => ({
                        ...prev,
                        [f.key]: e.target.value,
                      }))
                    }
                  >
                    <option value="">Pilih…</option>
                    {[
                      ...new Set([
                        ...(f.options ?? []),
                        ...(fields[f.key] ? [fields[f.key]] : []),
                      ]),
                    ].map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    className={s.input}
                    value={fields[f.key] ?? ""}
                    onChange={(e) =>
                      setFields((prev) => ({
                        ...prev,
                        [f.key]: e.target.value,
                      }))
                    }
                  />
                )}
              </label>
            ))}
          </div>
          <p className={s.muted} style={{ marginTop: 16 }}>
            Tambah atau pulihkan field melalui tab Susunan field.
          </p>
          <label className={s.section} style={{ display: "block" }}>
            <span className={s.label}>Tag (pisahkan dengan koma)</span>
            <input
              className={s.input}
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          </label>
          {!!config.archive?.length && (
            <details className={s.details}>
              <summary>Arsip konversi ({config.archive.length})</summary>
              <p className={s.muted}>
                Pulihkan sebagai field tambahan agar isi yang sedang digunakan
                tetap terjaga.
              </p>
              {config.archive.map((a, i) => (
                <div key={i} className={s.row}>
                  <strong>{a.label}</strong>
                  <p className={s.muted}>{a.sourceType}</p>
                  <p style={{ whiteSpace: "pre-wrap", margin: "8px 0" }}>
                    {a.value}
                  </p>
                  <button
                    className={s.button}
                    onClick={() => {
                      const key = newFieldKey(
                        `${a.key}_pulih`,
                        resolved.allFields,
                      );
                      setFields((prev) => ({ ...prev, [key]: a.value }));
                      setConfig((prev) => ({
                        ...prev,
                        fields: [
                              ...(prev.fields ?? []),
                          {
                            key,
                            label: `${a.label} (dipulihkan)`,
                            type: "textarea",
                          },
                        ],
                      }));
                    }}
                  >
                    <RotateCcw size={14} />
                    Pulihkan salinan
                  </button>
                </div>
              ))}
            </details>
          )}
        </>
      ) : (
        <>
          <div
            className={s.toolbar}
            style={{ justifyContent: "space-between", marginBottom: 20 }}
          >
            <p className={s.muted}>
              Sesuaikan kartu ini atau kembali mengikuti bawaan deck.
            </p>
            <button
              className={s.button}
              disabled={busy}
              onClick={() => setConfig({ version: 2, archive: config.archive })}
            >
              <RotateCcw size={14} />
              Ikuti bawaan deck
            </button>
          </div>
          <FieldConfigEditor
            type={note.noteType}
            template={template}
            value={config}
            values={fields}
            onChange={(next) => setConfig({ ...config, ...next })}
          />
        </>
      )}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <div className={s.footer}>
        {dirty && (
          <span className={s.muted} style={{ marginRight: "auto" }}>
            Ada perubahan belum disimpan
          </span>
        )}
        <button className={s.button} disabled={busy} onClick={onCancel}>
          Batal
        </button>
        <button className={s.primary} disabled={!loaded || busy} onClick={save}>
          <Check size={15} />
          {busy ? "Menyimpan…" : "Simpan kartu"}
        </button>
      </div>
    </div>
  );
}
