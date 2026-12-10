import { createHash } from "node:crypto";
import {
  resolveStudyFieldRoles,
  resolveCardFieldGroups,
  parseDeckCardTemplate,
} from "./deck-field-layout";
import {
  parseNoteConfig,
  resolveNoteConfig,
  type ConfigurableType,
  type NoteConfig,
} from "./card-config";
import { parseFieldsJson, type NoteFields } from "./types";

export interface ConversionNote {
  id: string;
  fieldsJson: string;
  cardConfigJson: string | null;
  updatedAt: Date;
  noteTypeId: string;
  noteType: ConfigurableType & { id: string; kind: string; name: string };
  deck: { cardTemplateJson: string | null };
}
export type ConversionMappings = Record<string, Record<string, string>>;
export type ConversionResolutions = Record<string, "source" | "target">;

export function conversionPlan(
  note: ConversionNote,
  target: ConfigurableType & {
    id: string;
    kind: string;
    name: string;
    updatedAt: Date;
  },
  mappings: ConversionMappings = {},
  resolutions: ConversionResolutions = {},
) {
  const values = parseFieldsJson(note.fieldsJson);
  const old = parseNoteConfig(note.cardConfigJson);
  const template = parseDeckCardTemplate(note.deck.cardTemplateJson);
  const source = resolveNoteConfig(note.noteType, values, template, old);
  const targetConfig = resolveNoteConfig(target, {}, template);
  const sourceRoles = resolveStudyFieldRoles(
    note.noteType,
    values,
    template,
    old,
  );
  const targetRoles = resolveStudyFieldRoles(target, {}, template);
  const targetKeys = new Set(targetConfig.fields.map((f) => f.key));
  const fieldMap: Record<string, string> = {};
  for (const def of source.fields) {
    const explicit = mappings[note.noteTypeId]?.[def.key];
    if (explicit !== undefined) {
      if (explicit && !targetKeys.has(explicit))
        throw new Error("Field tujuan pemetaan tidak ditemukan.");
      fieldMap[def.key] = explicit;
      continue;
    }
    const semantic = Object.entries(sourceRoles).find(
      ([, key]) => key === def.key,
    )?.[0] as keyof typeof targetRoles | undefined;
    fieldMap[def.key] = targetKeys.has(def.key)
      ? def.key
      : semantic
        ? targetRoles[semantic] || ""
        : "";
  }
  const next: NoteFields = { ...values };
  const removed = new Set([...source.removed, ...targetConfig.removed]);
  const archive = [...(old.archive ?? [])];
  const conflicts: {
    id: string;
    key: string;
    label: string;
    current: string;
    incoming: string;
  }[] = [];
  const used = new Set<string>();
  const store = (key: string, value: string) => {
    if (
      value &&
      !archive.some(
        (a) =>
          a.key === key &&
          a.value === value &&
          a.sourceType === note.noteType.name,
      )
    )
      archive.push({
        key,
        label: source.allFields.find((f) => f.key === key)?.label ?? key,
        value,
        sourceType: note.noteType.name,
      });
  };
  // A source explicitly moved to another field must not silently remain in a
  // destination of the same name. Archive it before computing the new values.
  for (const def of source.fields) {
    if (fieldMap[def.key] !== def.key) {
      store(def.key, values[def.key] ?? "");
      if (targetKeys.has(def.key)) delete next[def.key];
    }
  }
  for (const def of source.fields) {
    const dest = fieldMap[def.key];
    const incoming = values[def.key] ?? "";
    // The destination's original value was already considered by an earlier
    // mapped source. Do not overwrite that resolution with its identity map.
    if (dest === def.key && used.has(dest)) continue;
    if (!dest) {
      removed.add(def.key);
      store(def.key, incoming);
      continue;
    }
    if (dest !== def.key) removed.add(def.key);
    const current = next[dest] ?? "";
    if (
      incoming.trim() &&
      current.trim() &&
      current !== incoming &&
      dest !== def.key
    ) {
      const conflictId = `${note.id}:${def.key}:${dest}`;
      const resolution = resolutions[conflictId];
      if (!resolution)
        conflicts.push({
          id: conflictId,
          key: dest,
          label: targetConfig.fields.find((f) => f.key === dest)?.label ?? dest,
          current,
          incoming,
        });
      if (resolution !== "source") {
        store(def.key, incoming);
        used.add(dest);
        continue;
      }
      store(dest, current);
    }
    if (incoming.trim() || !used.has(dest)) next[dest] = incoming || current;
    used.add(dest);
  }
  for (const key of targetKeys) removed.delete(key);
  const required = new Set([
    targetRoles.frontField,
    targetRoles.meaningField,
    ...targetConfig.fields.filter((f) => f.required).map((f) => f.key),
  ]);
  const errors = [...required]
    .filter((key) => key && !next[key]?.trim())
    .map(
      (key) =>
        `${targetConfig.fields.find((f) => f.key === key)?.label ?? key} wajib diisi.`,
    );
  const config: NoteConfig = {
    version: 2,
    archive,
    removed: [...removed],
    fields: old.fields,
    order: undefined,
  };
  const sameType = note.noteTypeId === target.id;
  const fields = sameType ? values : next;
  const resultConfig = sameType ? old : config;
  const previewRoles = resolveStudyFieldRoles(
    target,
    fields,
    template,
    resultConfig,
  );
  const previewGroups = resolveCardFieldGroups(
    targetConfig.fields,
    fields,
    previewRoles.frontField,
    previewRoles.meaningField,
    undefined,
    undefined,
    { type: target, template, note: resultConfig },
  );
  const version = createHash("sha256")
    .update(
      JSON.stringify([
        note.updatedAt.toISOString(),
        note.fieldsJson,
        note.cardConfigJson,
        note.noteType,
        note.deck.cardTemplateJson,
        target,
        fieldMap,
        resolutions,
      ]),
    )
    .digest("hex");
  return {
    id: note.id,
    sourceTypeId: note.noteTypeId,
    sourceType: note.noteType.name,
    title:
      values[sourceRoles.frontField] ||
      Object.values(values)
        .find((v) => v.trim())
        ?.slice(0, 80) ||
      "Kartu",
    sourceValues: values,
    fields,
    config: resultConfig,
    mapping: fieldMap,
    sourceFields: source.fields,
    targetFields: targetConfig.fields,
    preview: { front: previewGroups.frontDefs, back: previewGroups.backDefs },
    conflicts: sameType ? [] : conflicts,
    errors: sameType ? [] : errors,
    version,
    unchanged: sameType,
    archivedCount: resultConfig.archive?.length ?? 0,
  };
}
