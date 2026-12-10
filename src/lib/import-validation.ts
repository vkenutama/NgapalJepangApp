import { resolveNoteConfig, type ConfigurableType } from "./card-config";
import { resolveStudyFieldRoles, type DeckCardTemplate } from "./deck-field-layout";
import type { NoteFields } from "./types";

export function importRowErrors(
  fields: unknown,
  type: ConfigurableType & { frontField: string; backField: string },
  template?: DeckCardTemplate,
): string[] {
  if (!fields || typeof fields !== "object" || Array.isArray(fields) ||
    Object.entries(fields).some(([key, value]) =>
      ["__proto__", "constructor", "prototype"].includes(key) || typeof value !== "string")) {
    return ["Isi kolom harus berupa teks yang valid."];
  }
  const values = fields as NoteFields;
  const resolved = resolveNoteConfig(type, values, template);
  const roles = resolveStudyFieldRoles({ ...type, kind: type.kind || "custom" }, values, template);
  const required = new Set([
    ...resolved.fields.filter((field) => field.required).map((field) => field.key),
    roles.frontField, roles.meaningField,
  ].filter(Boolean));
  return [...required].filter((key) => !values[key]?.trim()).map((key) =>
    `${resolved.allFields.find((field) => field.key === key)?.label || key} wajib diisi.`);
}
