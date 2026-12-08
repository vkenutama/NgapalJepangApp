import path from "node:path";
import JSZip from "jszip";
import initSqlJs from "sql.js";
import type { FieldDef, NoteFields } from "@/lib/types";

export function stripHtml(raw: string): string {
  return raw
    .replace(/\[sound:[^\]]+\]/g, "")
    .replace(/<rp>[^<]*<\/rp>/gi, "")
    .replace(/<ruby>([\s\S]*?)<rt>([\s\S]*?)<\/rt><\/ruby>/gi, "$1[$2]")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(div|p|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface AnkiTextDirectives {
  delimiter?: "," | "\t" | ";";
  isHtml: boolean;
  body: string;
}

export function extractAnkiDirectives(content: string): AnkiTextDirectives {
  const lines = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  let delimiter: "," | "\t" | ";" | undefined;
  let isHtml = false;
  let bodyStartIdx = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("#")) {
      bodyStartIdx = i;
      break;
    }
    const lower = line.toLowerCase();
    if (lower.startsWith("#separator:")) {
      const val = lower.slice("#separator:".length).trim();
      if (val === "tab" || val === "\\t") delimiter = "\t";
      else if (val === "comma" || val === ",") delimiter = ",";
      else if (val === "semicolon" || val === ";") delimiter = ";";
    } else if (lower.startsWith("#html:")) {
      isHtml = lower.slice("#html:".length).trim() === "true";
    }
    bodyStartIdx = i + 1;
  }

  return {
    delimiter,
    isHtml,
    body: lines.slice(bodyStartIdx).join("\n"),
  };
}

export function parseDelimitedText(
  content: string,
  delimiter: "," | "\t" | ";" = "\t"
): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentVal = "";
  let inQuotes = false;

  const text = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        currentVal += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentVal += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentVal.trim());
        currentVal = "";
      } else if (ch === "\n") {
        currentRow.push(currentVal.trim());
        if (currentRow.some((cell) => cell.length > 0)) {
          rows.push(currentRow);
        }
        currentRow = [];
        currentVal = "";
      } else {
        currentVal += ch;
      }
    }
  }

  if (currentVal.length > 0 || currentRow.length > 0) {
    currentRow.push(currentVal.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

export function mapRowToFields(
  row: string[],
  fieldDefs: FieldDef[],
  options?: { isHtml?: boolean; noteTypeKind?: string }
): NoteFields {
  const clean = (val: string) =>
    options?.isHtml || /<[a-z][\s\S]*>/i.test(val) ? stripHtml(val) : val;

  const fields: NoteFields = {};

  // Smart mapping for standard 4-column Anki Kotoba exports:
  // [word, reading, meaning, contextSentence] (skipping partOfSpeech select)
  if (
    options?.noteTypeKind === "kotoba" &&
    row.length === 4 &&
    fieldDefs.some((d) => d.key === "contextSentence")
  ) {
    const partOfSpeechDef = fieldDefs.find((d) => d.key === "partOfSpeech");
    const col3 = clean(row[3] ?? "");
    const isPosOption = partOfSpeechDef?.options?.includes(col3) ?? false;

    if (!isPosOption) {
      fields.word = clean(row[0] ?? "");
      fields.reading = clean(row[1] ?? "");
      fields.meaning = clean(row[2] ?? "");
      fields.contextSentence = col3;
      return fields;
    }
  }

  fieldDefs.forEach((def, idx) => {
    fields[def.key] = clean(row[idx] ?? "");
  });
  return fields;
}

export interface ParsedApkgNote {
  fields: string[];
  tags: string;
}

export async function parseApkgBuffer(
  buffer: Buffer
): Promise<{ notes: ParsedApkgNote[]; modelName?: string }> {
  const zip = await JSZip.loadAsync(buffer);

  // Prefer collection.anki21 over collection.anki2
  const dbEntry =
    zip.file("collection.anki21") ?? zip.file("collection.anki2");

  if (!dbEntry) {
    throw new Error(
      "File .apkg tidak valid (tidak ditemukan collection.anki21 atau collection.anki2)."
    );
  }

  const dbBytes = await dbEntry.async("uint8array");

  const SQL = await initSqlJs({
    locateFile: (file) =>
      path.join(process.cwd(), "node_modules", "sql.js", "dist", file),
  });

  const db = new SQL.Database(dbBytes);
  try {
    const res = db.exec("SELECT flds, tags FROM notes");
    if (!res.length) {
      return { notes: [] };
    }

    const notes: ParsedApkgNote[] = res[0].values.map((row) => {
      const rawFlds = String(row[0] ?? "");
      const rawTags = String(row[1] ?? "").trim();
      const fields = rawFlds.split("\u001f").map((f) => stripHtml(f));
      const tags = rawTags
        .split(/\s+/)
        .filter(Boolean)
        .join(",");
      return { fields, tags };
    });

    return { notes };
  } finally {
    db.close();
  }
}
