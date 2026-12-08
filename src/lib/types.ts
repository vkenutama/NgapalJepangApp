export type FieldInputType = "text" | "textarea" | "select" | "furigana";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldInputType;
  required?: boolean;
  placeholder?: string;
  defaultValue?: string;
  options?: string[];
}

export type NoteFields = Record<string, string>;

export const BUILTIN_BUNPOU_FIELDS: FieldDef[] = [
  {
    key: "pattern",
    label: "Pola Kalimat (Bunpou)",
    type: "text",
    required: true,
    placeholder: "contoh: ～てばかりいる / ～わけではない",
  },
  {
    key: "meaning",
    label: "Arti",
    type: "text",
    required: true,
    placeholder: "contoh: terus-menerus melakukan... / bukan berarti...",
  },
  {
    key: "setsuzoku",
    label: "Koneksi (Setsuzoku)",
    type: "text",
    required: false,
    placeholder: "contoh: Kata kerja bentuk て + ばかりいる",
  },
  {
    key: "jlptLevel",
    label: "Level JLPT",
    type: "select",
    required: false,
    options: ["N5", "N4", "N3", "N2", "N1", "Lainnya"],
  },
  {
    key: "examples",
    label: "Contoh Kalimat (+ Furigana)",
    type: "textarea",
    required: false,
    placeholder:
      "例: 弟[おとうと]はゲームをしてばかりいる。\nArtinya: Adik laki-lakiku terus-terusan bermain game.",
  },
  {
    key: "nuance",
    label: "Catatan Nuansa & Perbandingan",
    type: "textarea",
    required: false,
    placeholder:
      "Sering bernuansa negatif/mengeluh. Bandingkan dengan ～てばかりだ.",
  },
];

export const BUILTIN_KOTOBA_FIELDS: FieldDef[] = [
  {
    key: "word",
    label: "Kata (Kanji / Kana)",
    type: "text",
    required: true,
    placeholder: "contoh: 覚える",
  },
  {
    key: "reading",
    label: "Cara Baca (Furigana)",
    type: "text",
    required: false,
    placeholder: "contoh: おぼえる",
  },
  {
    key: "meaning",
    label: "Arti",
    type: "text",
    required: true,
    placeholder: "contoh: mengingat, menghafal",
  },
  {
    key: "partOfSpeech",
    label: "Jenis Kata",
    type: "select",
    required: false,
    options: ["N", "V1", "V5", "V3", "いA", "なA", "Adv", "Exp"],
  },
  {
    key: "contextSentence",
    label: "Kalimat Konteks",
    type: "textarea",
    required: false,
    placeholder: "毎日[まいにち]新しい[あたらしい]単語[たんご]を覚[おぼ]えます。",
  },
  {
    key: "notes",
    label: "Catatan / Mnemonic",
    type: "textarea",
    required: false,
    placeholder: "Transitif (他動詞) — lawan dari 覚める",
  },
];

export const BUILTIN_BASIC_FIELDS: FieldDef[] = [
  {
    key: "front",
    label: "Depan (Front)",
    type: "textarea",
    required: true,
    placeholder: "Pertanyaan / kata / frasa",
  },
  {
    key: "back",
    label: "Belakang (Back)",
    type: "textarea",
    required: true,
    placeholder: "Jawaban / arti",
  },
  {
    key: "extra",
    label: "Catatan Tambahan",
    type: "textarea",
    required: false,
    placeholder: "Contoh atau catatan opsional",
  },
];

export const POS_SHORT_MAP: Record<string, string> = {
  "Kata Benda": "N",
  "Kata Kerja (Ichidan)": "V1",
  "Kata Kerja (Godan)": "V5",
  "Kata Kerja (Irregular)": "V3",
  "Kata Sifat-i": "いA",
  "Kata Sifat-na": "なA",
  "Kata Keterangan": "Adv",
  "Ekspresi / Lainnya": "Exp",
};

export function formatPartOfSpeech(val?: string): string {
  if (!val) return "";
  return POS_SHORT_MAP[val] ?? val;
}

export function parseFieldsJson(raw: string): NoteFields {
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

export function parseFieldDefsJson(raw: string): FieldDef[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function buildSearchText(fields: NoteFields, tags: string): string {
  return [...Object.values(fields), tags]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}
