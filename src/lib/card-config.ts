import {
  mergeNoteFieldDefs,
  parseStudyFieldRoles,
  type DeckCardTemplate,
  type FieldLayoutMap,
  type StudyFieldRoles,
} from "./deck-field-layout";
import { parseFieldDefsJson, type FieldDef, type NoteFields } from "./types";

export interface FieldConfig {
  fields?: FieldDef[];
  order?: string[];
  fieldLayout?: FieldLayoutMap;
  roles?: Partial<StudyFieldRoles>;
  removed?: string[];
  restored?: string[];
}
export interface NoteConfig extends FieldConfig {
  version?: 2;
  archive?: { key: string; label: string; value: string; sourceType: string }[];
}
export interface ConfigurableType {
  id?: string;
  kind?: string;
  name?: string;
  fieldsJson: string;
  frontField: string;
  backField: string;
  studyRolesJson?: string | null;
}
export function parseNoteConfig(raw?: string | null): NoteConfig {
  try {
    const value = JSON.parse(raw || "{}");
    return value && typeof value === "object" && !Array.isArray(value)
      ? value
      : {};
  } catch {
    return {};
  }
}

export function validateFieldConfig(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return "Pengaturan field harus berupa objek.";
  const c = value as Record<string, unknown>;
  if (c.fields !== undefined) {
    if (!Array.isArray(c.fields) || c.fields.length > 200)
      return "Maksimal 200 field.";
    const keys = new Set<string>();
    for (const f of c.fields as FieldDef[]) {
      if (
        !f ||
        typeof f.key !== "string" ||
        !/^[a-zA-Z0-9_]+$/.test(f.key) ||
        ["__proto__", "constructor", "prototype"].includes(f.key) ||
        keys.has(f.key)
      )
        return "Identitas field harus unik dan valid.";
      if (
        typeof f.label !== "string" ||
        !f.label.trim() ||
        f.label.length > 200 ||
        !["text", "textarea", "select", "furigana"].includes(f.type)
      )
        return "Nama atau jenis field tidak valid.";
      keys.add(f.key);
    }
  }
  for (const key of ["order", "removed", "restored"]) {
    if (
      c[key] !== undefined &&
      (!Array.isArray(c[key]) ||
        (c[key] as unknown[]).some((k) => typeof k !== "string") ||
        new Set(c[key] as string[]).size !== (c[key] as string[]).length)
    )
      return "Urutan atau field tersimpan tidak valid.";
  }
  if (
    c.fieldLayout !== undefined &&
    (!c.fieldLayout ||
      typeof c.fieldLayout !== "object" ||
      Array.isArray(c.fieldLayout) ||
      Object.values(c.fieldLayout).some(
        (v) => !["front", "back", "hide"].includes(String(v)),
      ))
  )
    return "Posisi field tidak valid.";
  if (
    c.roles !== undefined &&
    (!c.roles ||
      typeof c.roles !== "object" ||
      Array.isArray(c.roles) ||
      Object.entries(c.roles).some(
        ([k, v]) =>
          ![
            "frontField",
            "meaningField",
            "readingField",
            "contextField",
            "setsuzokuField",
          ].includes(k) || typeof v !== "string",
      ))
  )
    return "Peran belajar tidak valid.";
  const roles = c.roles as Partial<StudyFieldRoles> | undefined;
  if (roles?.frontField && roles.frontField === roles.meaningField)
    return "Field pertanyaan dan jawaban harus berbeda.";
  return null;
}

export function effectiveConfig(
  type: ConfigurableType,
  template?: DeckCardTemplate | null,
  noteConfig?: NoteConfig,
): FieldConfig {
  const profile = template?.profiles?.[type.id || ""] ?? {};
  const layers: FieldConfig[] = [template ?? {}, profile, noteConfig ?? {}];
  const fields = new Map<string, FieldDef>();
  const removed = new Set<string>();
  for (const f of parseFieldDefsJson(type.fieldsJson)) fields.set(f.key, f);
  const result: FieldConfig = {
    fields: [],
    fieldLayout: {},
    roles: parseStudyFieldRoles(type.studyRolesJson),
    removed: [],
  };
  for (const c of layers) {
    for (const f of c.fields ?? []) fields.set(f.key, f);
    result.fieldLayout = { ...result.fieldLayout, ...c.fieldLayout };
    result.roles = { ...result.roles, ...c.roles };
    if (c.order) result.order = c.order;
    for (const key of c.removed ?? []) removed.add(key);
    for (const key of c.restored ?? []) removed.delete(key);
  }
  result.fields = [...fields.values()];
  result.removed = [...removed];
  return result;
}

export function resolveNoteConfig(
  type: ConfigurableType,
  values: NoteFields,
  template?: DeckCardTemplate | null,
  noteConfig?: NoteConfig,
) {
  const config = effectiveConfig(type, template, noteConfig);
  const defs = mergeNoteFieldDefs(config.fields ?? [], values);
  const removed = new Set(config.removed ?? []);
  const active = defs.filter((f) => !removed.has(f.key));
  const order = config.order ?? [];
  active.sort((a, b) => {
    const ai = order.indexOf(a.key),
      bi = order.indexOf(b.key);
    return (ai < 0 ? 10000 : ai) - (bi < 0 ? 10000 : bi);
  });
  const roles = { ...config.roles };
  for (const [role, key] of Object.entries(roles))
    if (key && removed.has(key)) delete roles[role as keyof StudyFieldRoles];
  const layout = { ...config.fieldLayout };
  for (const key of removed) layout[key] = "hide";
  return {
    ...config,
    fields: active,
    allFields: defs,
    removed: [...removed],
    fieldLayout: layout,
    roles,
  };
}

export function newFieldKey(label: string, existing: FieldDef[]): string {
  const base =
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "") || "field";
  let key = base,
    i = 2;
  while (
    existing.some((f) => f.key === key) ||
    ["__proto__", "constructor", "prototype"].includes(key)
  )
    key = `${base}_${i++}`;
  return key;
}
