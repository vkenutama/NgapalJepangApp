"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, EyeOff, Plus, RotateCcw } from "lucide-react";
import {
  newFieldKey,
  resolveNoteConfig,
  type ConfigurableType,
  type FieldConfig,
} from "@/lib/card-config";
import {
  getOptimalDefaultPlacement,
  resolveStudyFieldRoles,
  type DeckCardTemplate,
  type StudyFieldRoles,
} from "@/lib/deck-field-layout";
import type { FieldDef, NoteFields } from "@/lib/types";
import { TicketPreview } from "./CardPreview";
import s from "./FieldWorkbench.module.css";

export function FieldConfigEditor({
  type,
  template,
  value,
  onChange,
  values = {},
}: {
  type: ConfigurableType;
  template?: DeckCardTemplate;
  value: FieldConfig;
  onChange: (config: FieldConfig) => void;
  values?: NoteFields;
}) {
  const [name, setName] = useState("");
  const resolved = resolveNoteConfig(type, values, template, value);
  const roles = resolveStudyFieldRoles(
    { ...type, kind: type.kind ?? "custom" },
    values,
    template,
    value,
  );
  function updateDef(key: string, patch: Partial<FieldDef>) {
    const fields = value.fields ?? [];
    const original = resolved.allFields.find((f) => f.key === key);
    if (!original) return;
    onChange({
      ...value,
      fields: fields.some((f) => f.key === key)
        ? fields.map((f) => (f.key === key ? { ...f, ...patch } : f))
        : [...fields, { ...original, ...patch }],
    });
  }
  function move(key: string, delta: number) {
    const order = resolved.fields.map((f) => f.key);
    const index = order.indexOf(key);
    if (index + delta < 0 || index + delta >= order.length) return;
    [order[index], order[index + delta]] = [order[index + delta], order[index]];
    onChange({ ...value, order });
  }
  function add() {
    if (!name.trim()) return;
    const key = newFieldKey(name, resolved.allFields);
    onChange({
      ...value,
      fields: [
        ...(value.fields ?? []),
        { key, label: name.trim(), type: "textarea", required: false },
      ],
      order: [...resolved.fields.map((f) => f.key), key],
      fieldLayout: { ...value.fieldLayout, [key]: "back" },
    });
    setName("");
  }
  const roleLabels: [keyof StudyFieldRoles, string][] = [
    ["frontField", "Pertanyaan utama"],
    ["meaningField", "Arti / jawaban"],
    ["readingField", "Cara baca"],
    ["contextField", "Kalimat konteks"],
    ["setsuzokuField", "Koneksi tata bahasa"],
  ];
  return (
    <div className={s.layout}>
      <div>
        <div className={s.rows}>
          {resolved.fields.map((field, index) => {
            const placement =
              resolved.fieldLayout[field.key] ??
              getOptimalDefaultPlacement(
                field.key,
                roles.frontField,
                roles.meaningField,
              );
            return (
              <div className={s.row} key={field.key}>
                <div className={s.rowTop}>
                  <input
                    className={`${s.input} ${s.name}`}
                    aria-label={`Nama field ${field.label}`}
                    value={field.label}
                    onChange={(e) =>
                      updateDef(field.key, { label: e.target.value })
                    }
                  />
                  <button
                    className={s.icon}
                    type="button"
                    aria-label={`Naikkan ${field.label}`}
                    disabled={index === 0}
                    onClick={() => move(field.key, -1)}
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    className={s.icon}
                    type="button"
                    aria-label={`Turunkan ${field.label}`}
                    disabled={index === resolved.fields.length - 1}
                    onClick={() => move(field.key, 1)}
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button
                    className={s.icon}
                    type="button"
                    aria-label={`Simpan dan sembunyikan ${field.label}`}
                    title="Keluarkan field; isi tetap tersimpan"
                    onClick={() =>
                      onChange({
                        ...value,
                        removed: [
                          ...new Set([...(value.removed ?? []), field.key]),
                        ],
                        restored: (value.restored ?? []).filter(
                          (key) => key !== field.key,
                        ),
                      })
                    }
                  >
                    <EyeOff size={15} />
                  </button>
                </div>
                <div
                  className={s.placements}
                  aria-label={`Posisi ${field.label}`}
                >
                  {(
                    [
                      ["front", "Depan"],
                      ["back", "Belakang"],
                      ["hide", "Sembunyi"],
                    ] as const
                  ).map(([position, label]) => (
                    <button
                      key={position}
                      type="button"
                      aria-pressed={placement === position}
                      onClick={() =>
                        onChange({
                          ...value,
                          fieldLayout: {
                            ...value.fieldLayout,
                            [field.key]: position,
                          },
                        })
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        <div className={`${s.toolbar} ${s.section}`}>
          <input
            className={s.input}
            style={{ flex: "1 1 180px" }}
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            aria-label="Nama field baru"
            placeholder="Nama field baru, mis. Mnemonic"
          />
          <button
            className={s.button}
            disabled={!name.trim()}
            type="button"
            onClick={add}
          >
            <Plus size={15} />
            Tambah field
          </button>
        </div>
        <details className={s.details}>
          <summary>Field tersimpan ({resolved.removed.length})</summary>
          <p className={s.muted}>
            Isi tetap ada. Pulihkan field untuk menampilkannya kembali.
          </p>
          {resolved.removed.map((key) => (
            <div key={key} className={`${s.toolbar} ${s.row}`}>
              <span style={{ flex: 1 }}>
                {resolved.allFields.find((f) => f.key === key)?.label ?? key}
              </span>
              <button
                className={s.button}
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    removed: (value.removed ?? []).filter((k) => k !== key),
                    restored: [...new Set([...(value.restored ?? []), key])],
                    fieldLayout: { ...value.fieldLayout, [key]: "back" },
                  })
                }
              >
                <RotateCcw size={14} />
                Pulihkan
              </button>
            </div>
          ))}
          {!resolved.removed.length && (
            <p className={s.muted}>Belum ada field yang dikeluarkan.</p>
          )}
        </details>
        <details className={s.details}>
          <summary>Peran field saat belajar</summary>
          <div className={s.grid}>
            {roleLabels.map(([key, label]) => (
              <label key={key}>
                <span className={s.label}>{label}</span>
                <select
                  className={s.select}
                  value={value.roles?.[key] ?? "__auto"}
                  onChange={(e) => {
                    const next = { ...value.roles };
                    if (e.target.value === "__auto") delete next[key];
                    else next[key] = e.target.value;
                    onChange({ ...value, roles: next });
                  }}
                >
                  <option value="__auto">
                    Otomatis (
                    {resolved.fields.find((f) => f.key === roles[key])?.label ??
                      "tidak digunakan"}
                    )
                  </option>
                  {!["frontField", "meaningField"].includes(key) && (
                    <option value="">Tidak digunakan</option>
                  )}
                  {resolved.fields.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </details>
      </div>
      <TicketPreview
        values={values}
        frontFields={resolved.fields.filter(
          (field) =>
            (resolved.fieldLayout[field.key] ??
              getOptimalDefaultPlacement(
                field.key,
                roles.frontField,
                roles.meaningField,
              )) === "front",
        )}
        backFields={resolved.fields.filter(
          (field) =>
            (resolved.fieldLayout[field.key] ??
              getOptimalDefaultPlacement(
                field.key,
                roles.frontField,
                roles.meaningField,
              )) === "back",
        )}
      />
    </div>
  );
}
