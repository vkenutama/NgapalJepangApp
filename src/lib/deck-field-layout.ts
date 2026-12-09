import { parseFieldDefsJson, type FieldDef, type NoteFields } from "@/lib/types";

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
  noteFields: NoteFields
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
    if (typeof rawVal !== "string" || !rawVal.trim()) continue;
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
  backField: string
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
  cardLayout?: FieldLayoutMap
): ResolvedCardFieldGroups {
  const allDefs = mergeNoteFieldDefs(noteTypeDefs, fields);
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

  frontDefs.sort((a, b) => {
    const rank = (k: string) =>
      k === frontField ? 0 : k === "partOfSpeech" || k === "jlptLevel" ? 2 : 1;
    return rank(a.key) - rank(b.key);
  });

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

export interface DeckCardTemplate {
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

export function resolveStudyFieldRoles(
  noteType: {
    frontField: string;
    backField: string;
    kind: string;
    fieldsJson: string;
  },
  fields: NoteFields,
  template?: DeckCardTemplate | null
): StudyFieldRoles {
  const ntDefs = parseFieldDefsJson(noteType.fieldsJson);
  const allDefs = mergeNoteFieldDefs(ntDefs, fields);
  const hasKey = (k: string) =>
    allDefs.some((d) => d.key === k) || Boolean(fields[k]?.trim());

  const frontField =
    template?.roles?.frontField || noteType.frontField || allDefs[0]?.key || "";
  const meaningField =
    template?.roles?.meaningField ||
    noteType.backField ||
    allDefs[1]?.key ||
    "";

  const readingField =
    template?.roles?.readingField !== undefined
      ? template.roles.readingField
      : hasKey("reading")
        ? "reading"
        : "";

  const contextField =
    template?.roles?.contextField !== undefined
      ? template.roles.contextField
      : fields.contextSentence?.trim()
        ? "contextSentence"
        : fields.examples?.trim()
          ? "examples"
          : hasKey("contextSentence")
            ? "contextSentence"
            : hasKey("examples")
              ? "examples"
              : "";

  const setsuzokuField =
    template?.roles?.setsuzokuField !== undefined
      ? template.roles.setsuzokuField
      : fields.setsuzoku?.trim() || hasKey("setsuzoku")
        ? "setsuzoku"
        : "";

  return {
    frontField,
    meaningField,
    readingField,
    contextField,
    setsuzokuField,
  };
}

const KANA_MEANING_SPLIT_RE =
  /^([\u3040-\u309F\u30A0-\u30FFー・\/／、〜～()（）\s]+?)\s+([^\u3040-\u309F\u30A0-\u30FF].+)$/;

/**
 * Splits legacy combined cells such as "あいだ/ま Saat,sambil,antara"
 * into separate { reading, meaning } parts.
 */
export function splitKanaAndMeaning(
  raw: string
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
