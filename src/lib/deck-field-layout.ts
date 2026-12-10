import {
  parseFieldDefsJson,
  type FieldDef,
  type NoteFields,
} from "@/lib/types";
import {
  resolveNoteConfig,
  validateFieldConfig,
  type FieldConfig,
  type NoteConfig,
  type ConfigurableType,
} from "./card-config";

export type FieldPlacement = "front" | "back" | "hide";
export type FieldLayoutMap = Record<string, FieldPlacement>;

export const KNOWN_FIELD_LABELS: Record<string, string> = {
  word: "Kata (Kanji / Kana)",
  reading: "Cara Baca (Furigana)",
  meaning: "Arti",
  partOfSpeech: "Jenis Kata",
  contextSentence: "Kalimat Konteks",
  notes: "Catatan / Mnemonic",
  pattern: "Pola Kalimat (Bunpou)",
  setsuzoku: "Koneksi (Setsuzoku)",
  jlptLevel: "Level JLPT",
  examples: "Contoh Kalimat (+ Furigana)",
  nuance: "Catatan Nuansa & Perbandingan",
  front: "Depan",
  back: "Belakang",
  extra: "Catatan Tambahan",
};

const TEXTAREA_KEYS = new Set([
  "contextSentence",
  "examples",
  "notes",
  "nuance",
  "extra",
]);

/**
 * Merges a NoteType's declared FieldDefs with any non-empty keys actually stored
 * on the Note's fieldsJson so existing data (e.g. contextSentence, meaning, notes)
 * is never silently dropped if a NoteType was trimmed or customized.
 */
export function mergeNoteFieldDefs(
  noteTypeDefs: FieldDef[],
  noteFields: NoteFields,
): FieldDef[] {
  const seen = new Set<string>();
  const merged: FieldDef[] = [];

  for (const def of noteTypeDefs) {
    if (!seen.has(def.key)) {
      seen.add(def.key);
      merged.push(def);
    }
  }

  for (const [key, rawVal] of Object.entries(noteFields)) {
    if (seen.has(key)) continue;
    if (typeof rawVal !== "string") continue;
    seen.add(key);
    merged.push({
      key,
      label: KNOWN_FIELD_LABELS[key] ?? key,
      type: TEXTAREA_KEYS.has(key) ? "textarea" : "text",
      required: false,
    });
  }

  return merged;
}

/**
 * Optimal default split between Front (recall cue + compact metadata)
 * and Back (phonetics/reading + meaning + grammar/context/notes).
 */
export function getOptimalDefaultPlacement(
  key: string,
  frontField: string,
  backField: string,
): FieldPlacement {
  if (key === frontField || key === "partOfSpeech" || key === "jlptLevel") {
    return "front";
  }
  if (key === backField) {
    return "back";
  }
  return "back";
}

const BACK_ORDER_PRIORITY: Record<string, number> = {
  reading: 1,
  meaning: 2,
  back: 2,
  setsuzoku: 3,
  contextSentence: 4,
  examples: 4,
  nuance: 5,
  notes: 6,
  extra: 7,
};

export interface ResolvedCardFieldGroups {
  frontDefs: FieldDef[];
  backDefs: FieldDef[];
  allDefs: FieldDef[];
}

export function resolveCardFieldGroups(
  noteTypeDefs: FieldDef[],
  fields: NoteFields,
  frontField: string,
  backField: string,
  deckLayout?: FieldLayoutMap,
  cardLayout?: FieldLayoutMap,
  config?: {
    type: ConfigurableType;
    template?: DeckCardTemplate;
    note?: NoteConfig;
  },
): ResolvedCardFieldGroups {
  const resolved = config
    ? resolveNoteConfig(config.type, fields, config.template, config.note)
    : null;
  const allDefs = resolved?.fields ?? mergeNoteFieldDefs(noteTypeDefs, fields);
  if (resolved) deckLayout = { ...deckLayout, ...resolved.fieldLayout };
  const frontDefs: FieldDef[] = [];
  const backDefs: FieldDef[] = [];

  for (const def of allDefs) {
    const val = fields[def.key];
    if (!val || !val.trim()) continue;

    const placement =
      cardLayout?.[def.key] ??
      deckLayout?.[def.key] ??
      getOptimalDefaultPlacement(def.key, frontField, backField);

    if (placement === "hide") continue;
    if (placement === "front") {
      frontDefs.push(def);
    } else {
      backDefs.push(def);
    }
  }

  if (!resolved?.order)
    frontDefs.sort((a, b) => {
      const rank = (k: string) =>
        k === frontField
          ? 0
          : k === "partOfSpeech" || k === "jlptLevel"
            ? 2
            : 1;
      return rank(a.key) - rank(b.key);
    });

  if (!resolved?.order)
    backDefs.sort((a, b) => {
      const rankA =
        a.key === backField && a.key !== "reading"
          ? 2
          : (BACK_ORDER_PRIORITY[a.key] ?? 10);
      const rankB =
        b.key === backField && b.key !== "reading"
          ? 2
          : (BACK_ORDER_PRIORITY[b.key] ?? 10);
      return rankA - rankB;
    });

  return { frontDefs, backDefs, allDefs };
}

export interface StudyFieldRoles {
  frontField: string;
  meaningField: string;
  readingField: string;
  contextField: string;
  setsuzokuField: string;
}

export type StudyFieldRoleKey = keyof StudyFieldRoles;

export function parseStudyFieldRoles(
  raw?: string | null,
): Partial<StudyFieldRoles> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const roles: Partial<StudyFieldRoles> = {};
    for (const key of [
      "frontField",
      "meaningField",
      "readingField",
      "contextField",
      "setsuzokuField",
    ] as const) {
      if (typeof parsed[key] === "string") roles[key] = parsed[key];
    }
    return roles;
  } catch {
    return {};
  }
}

export function buildDefaultStudyFieldRoles(
  fields: FieldDef[],
  frontField: string,
  backField: string,
): StudyFieldRoles {
  const keys = new Set(fields.map((field) => field.key));
  const find = (...candidates: string[]) =>
    candidates.find((key) => keys.has(key)) ?? "";
  const answerAlias = find("meaning", "arti", "translation", "back");
  const answerField =
    ["reading", "yomi", "furigana"].includes(backField) && answerAlias
      ? answerAlias
      : backField;
  return {
    frontField,
    meaningField: answerField,
    readingField: find("reading", "yomi", "furigana"),
    contextField: find("contextSentence", "examples", "example", "context"),
    setsuzokuField: find("setsuzoku", "connection", "conjugation"),
  };
}

export function validateStudyFieldRoles(
  roles: Partial<StudyFieldRoles>,
  fields: FieldDef[],
): string | null {
  if (!roles || typeof roles !== "object" || Array.isArray(roles)) {
    return "Pemetaan peran field tidak valid.";
  }
  if (
    !Array.isArray(fields) ||
    fields.some(
      (field) => !field || typeof field.key !== "string" || !field.key.trim(),
    )
  ) {
    return "Setiap field harus memiliki key yang tidak kosong.";
  }
  const keys = new Set(fields.map((field) => field.key));
  if (keys.size !== fields.length) {
    return "Setiap field harus memiliki key unik dan tidak kosong.";
  }
  const allowedRoles = new Set<StudyFieldRoleKey>([
    "frontField",
    "meaningField",
    "readingField",
    "contextField",
    "setsuzokuField",
  ]);
  for (const [role, key] of Object.entries(roles)) {
    if (!allowedRoles.has(role as StudyFieldRoleKey)) {
      return `Peran field tidak dikenal: ${role}.`;
    }
    if (key === "") continue;
    if (typeof key !== "string")
      return `Key field untuk ${role} harus berupa teks.`;
    if (!keys.has(key)) return `Key field untuk ${role} tidak ditemukan.`;
  }
  if (
    roles.frontField &&
    roles.meaningField &&
    roles.frontField === roles.meaningField
  ) {
    return "Field prompt dan jawaban harus berbeda.";
  }
  return null;
}

export function getStudyRoleWarnings(noteType: {
  frontField: string;
  backField: string;
  fieldsJson: string;
  studyRolesJson?: string | null;
}): string[] {
  const defs = parseFieldDefsJson(noteType.fieldsJson);
  const keys = new Set(defs.map((field) => field.key));
  const warnings: string[] = [];
  if (!keys.has(noteType.frontField))
    warnings.push("Field depan lama tidak ada di definisi tipe catatan.");
  if (!keys.has(noteType.backField))
    warnings.push("Field belakang lama tidak ada di definisi tipe catatan.");
  if (
    ["reading", "yomi", "furigana"].includes(noteType.backField) &&
    ["meaning", "arti", "translation", "back"].some((key) => keys.has(key))
  ) {
    warnings.push(
      "Field belakang menunjuk ke bacaan, padahal field arti tersedia. Periksa pemetaan jawaban.",
    );
  }
  for (const [role, key] of Object.entries(
    parseStudyFieldRoles(noteType.studyRolesJson),
  )) {
    if (key && !keys.has(key))
      warnings.push(`Peran ${role} menunjuk ke field yang sudah tidak ada.`);
  }
  return Array.from(new Set(warnings));
}

export interface DeckCardTemplate extends FieldConfig {
  version?: 2;
  profiles?: Record<string, FieldConfig>;
  fieldLayout?: FieldLayoutMap;
  roles?: Partial<StudyFieldRoles>;
}

export function parseDeckCardTemplate(raw?: string | null): DeckCardTemplate {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return parsed as DeckCardTemplate;
    }
    return {};
  } catch {
    return {};
  }
}

export function validateDeckCardTemplate(raw: unknown): string | null {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return "cardTemplateJson tidak valid.";
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return "Template deck harus berupa objek.";
  }
  const template = value as Record<string, unknown>;
  const configError = validateFieldConfig(template);
  if (configError) return configError;
  if (template.profiles !== undefined) {
    if (
      !template.profiles ||
      typeof template.profiles !== "object" ||
      Array.isArray(template.profiles)
    )
      return "Profil tipe kartu tidak valid.";
    for (const profile of Object.values(template.profiles)) {
      const error = validateFieldConfig(profile);
      if (error) return error;
    }
  }
  if (template.roles !== undefined) {
    if (
      !template.roles ||
      typeof template.roles !== "object" ||
      Array.isArray(template.roles)
    ) {
      return "Peran field template tidak valid.";
    }
    const allowed = new Set<StudyFieldRoleKey>([
      "frontField",
      "meaningField",
      "readingField",
      "contextField",
      "setsuzokuField",
    ]);
    for (const [key, roleValue] of Object.entries(template.roles)) {
      if (
        !allowed.has(key as StudyFieldRoleKey) ||
        typeof roleValue !== "string"
      ) {
        return `Peran field template tidak valid: ${key}.`;
      }
    }
    const roles = template.roles as Partial<StudyFieldRoles>;
    if (roles.frontField && roles.frontField === roles.meaningField) {
      return "Field prompt dan jawaban pada template harus berbeda.";
    }
  }
  if (template.fieldLayout !== undefined) {
    if (
      !template.fieldLayout ||
      typeof template.fieldLayout !== "object" ||
      Array.isArray(template.fieldLayout)
    ) {
      return "Tata letak field template tidak valid.";
    }
    for (const [key, placement] of Object.entries(template.fieldLayout)) {
      if (!key || !["front", "back", "hide"].includes(String(placement))) {
        return `Posisi field template tidak valid: ${key}.`;
      }
    }
  }
  return null;
}

export function resolveStudyFieldRoles(
  noteType: {
    id?: string;
    frontField: string;
    backField: string;
    kind: string;
    fieldsJson: string;
    studyRolesJson?: string | null;
  },
  fields: NoteFields,
  template?: DeckCardTemplate | null,
  noteConfig?: NoteConfig,
): StudyFieldRoles {
  const resolved = resolveNoteConfig(noteType, fields, template, noteConfig);
  const allDefs = resolved.fields;
  const inactive = new Set(resolved.removed);
  const hasKey = (k: string) =>
    !inactive.has(k) &&
    (allDefs.some((d) => d.key === k) || Boolean(fields[k]?.trim()));

  const typeRoles = parseStudyFieldRoles(noteType.studyRolesJson);
  const choose = (
    role: StudyFieldRoleKey,
    fallbackCandidates: string[],
  ): string => {
    const required = role === "frontField" || role === "meaningField";
    const deckValue = resolved.roles?.[role];
    if (
      typeof deckValue === "string" &&
      ((required && hasKey(deckValue)) ||
        (!required && (!deckValue || hasKey(deckValue))))
    ) {
      return deckValue;
    }
    const typeValue = typeRoles[role];
    if (typeof typeValue === "string" && typeValue && hasKey(typeValue)) {
      return typeValue;
    }
    return fallbackCandidates.find((key) => key && hasKey(key)) ?? "";
  };

  const frontField = choose("frontField", [
    noteType.frontField,
    "word",
    "pattern",
    "kanji",
    "front",
    allDefs[0]?.key ?? "",
  ]);
  const legacyBackIsReading =
    ["reading", "yomi", "furigana"].includes(noteType.backField) &&
    ["meaning", "arti", "translation", "back"].some(hasKey);
  const meaningField = choose("meaningField", [
    legacyBackIsReading ? "" : noteType.backField,
    "meaning",
    "arti",
    "translation",
    "back",
    allDefs.find((def) => def.key !== frontField)?.key ?? "",
  ]);

  const readingField = choose("readingField", ["reading", "yomi", "furigana"]);
  const contextField = choose("contextField", [
    "contextSentence",
    "examples",
    "example",
    "context",
  ]);
  const setsuzokuField = choose("setsuzokuField", [
    "setsuzoku",
    "connection",
    "conjugation",
  ]);

  return {
    frontField,
    meaningField,
    readingField,
    contextField,
    setsuzokuField,
  };
}

export function validateEffectiveFieldConfig(
  type: ConfigurableType,
  fields: NoteFields,
  template?: DeckCardTemplate,
  config?: NoteConfig,
): string | null {
  const resolved = resolveNoteConfig(type, fields, template, config);
  const roles = resolveStudyFieldRoles(
    { ...type, kind: type.kind ?? "custom" },
    fields,
    template,
    config,
  );
  if (
    !roles.frontField ||
    !roles.meaningField ||
    roles.frontField === roles.meaningField
  ) {
    return "Pilih dua field berbeda untuk pertanyaan dan jawaban pada Peran field saat belajar.";
  }
  if (
    resolved.fieldLayout[roles.frontField] === "hide" ||
    resolved.fieldLayout[roles.meaningField] === "hide"
  ) {
    return "Field pertanyaan dan jawaban perlu ditampilkan. Pilih peran lain sebelum menyembunyikannya.";
  }
  const questionSide = resolved.fieldLayout[roles.frontField] ?? "front";
  const answerSide = resolved.fieldLayout[roles.meaningField] ?? "back";
  if (questionSide !== "front" || answerSide !== "back")
    return "Tempatkan field pertanyaan di Depan dan jawaban di Belakang, atau sesuaikan Peran field saat belajar.";
  return null;
}

const KANA_MEANING_SPLIT_RE =
  /^([\u3040-\u309F\u30A0-\u30FFー・\/／、〜～()（） ]+?)\s+([^\u3040-\u309F\u30A0-\u30FF][\s\S]+)$/;

/**
 * Splits legacy combined cells such as "あいだ/ま Saat,sambil,antara"
 * into separate { reading, meaning } parts.
 */
export function splitKanaAndMeaning(
  raw: string,
): { reading: string; meaning: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = trimmed.match(KANA_MEANING_SPLIT_RE);
  if (!match) return null;
  const reading = match[1].trim();
  const meaning = match[2].trim();
  if (!reading || !meaning || !/[\u3040-\u30FF]/.test(reading)) {
    return null;
  }
  return { reading, meaning };
}
