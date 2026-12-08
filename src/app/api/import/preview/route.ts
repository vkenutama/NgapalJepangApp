import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { parseFieldDefsJson, type NoteFields } from "@/lib/types";
import {
  extractAnkiDirectives,
  mapRowToFields,
  parseApkgBuffer,
  parseDelimitedText,
} from "@/lib/importer";

export async function POST(req: NextRequest) {
  try {
    await ensureDefaults();
    const formData = await req.formData();

    const noteTypeId = String(formData.get("noteTypeId") ?? "");
    const hasHeader = formData.get("hasHeader") === "true";
    const rawText = formData.get("text") ? String(formData.get("text")) : "";
    const files = formData
      .getAll("files")
      .filter((f): f is File => f instanceof File && f.size > 0);
    const singleFile = formData.get("file");
    if (
      files.length === 0 &&
      singleFile instanceof File &&
      singleFile.size > 0
    ) {
      files.push(singleFile);
    }

    if (!noteTypeId) {
      return NextResponse.json(
        { error: "Tipe catatan wajib dipilih" },
        { status: 400 }
      );
    }

    const noteType = await prisma.noteType.findUnique({
      where: { id: noteTypeId },
    });
    if (!noteType) {
      return NextResponse.json(
        { error: "NoteType tidak ditemukan" },
        { status: 404 }
      );
    }

    const fieldDefs = parseFieldDefsJson(noteType.fieldsJson);
    const items: { fields: NoteFields; tags: string; sourceFile: string }[] =
      [];
    const fileSummaries: { fileName: string; count: number; format: string }[] =
      [];

    for (const file of files) {
      const fileName = file.name.toLowerCase();
      if (fileName.endsWith(".apkg")) {
        const buffer = Buffer.from(await file.arrayBuffer());
        const { notes } = await parseApkgBuffer(buffer);
        let count = 0;
        for (const n of notes) {
          const fields = mapRowToFields(n.fields, fieldDefs);
          if (n.fields.length > fieldDefs.length && fieldDefs.length > 0) {
            const lastKey = fieldDefs[fieldDefs.length - 1].key;
            const extras = n.fields.slice(fieldDefs.length).filter(Boolean);
            if (extras.length > 0) {
              fields[lastKey] = [fields[lastKey], ...extras]
                .filter(Boolean)
                .join("\n");
            }
          }
          items.push({
            fields,
            tags: n.tags || "anki-import",
            sourceFile: file.name,
          });
          count++;
        }
        fileSummaries.push({ fileName: file.name, count, format: "APKG" });
      } else {
        const textContent = await file.text();
        if (!textContent.trim()) continue;
        const directives = extractAnkiDirectives(textContent);
        const delimiter: "," | "\t" | ";" =
          directives.delimiter ??
          (fileName.endsWith(".csv")
            ? ","
            : fileName.endsWith(".tsv")
              ? "\t"
              : directives.body.includes("\t")
                ? "\t"
                : ",");
        const rows = parseDelimitedText(directives.body, delimiter);
        const dataRows = hasHeader ? rows.slice(1) : rows;
        for (const row of dataRows) {
          const fields = mapRowToFields(row, fieldDefs, {
            isHtml: directives.isHtml,
            noteTypeKind: noteType.kind,
          });
          items.push({
            fields,
            tags: "imported",
            sourceFile: file.name,
          });
        }
        fileSummaries.push({
          fileName: file.name,
          count: dataRows.length,
          format: delimiter === "\t" ? "TSV" : "CSV",
        });
      }
    }

    if (files.length === 0 && rawText.trim()) {
      const directives = extractAnkiDirectives(rawText);
      const delimiter: "," | "\t" | ";" =
        directives.delimiter ?? (directives.body.includes("\t") ? "\t" : ",");
      const rows = parseDelimitedText(directives.body, delimiter);
      const dataRows = hasHeader ? rows.slice(1) : rows;
      for (const row of dataRows) {
        const fields = mapRowToFields(row, fieldDefs, {
          isHtml: directives.isHtml,
          noteTypeKind: noteType.kind,
        });
        items.push({
          fields,
          tags: "imported",
          sourceFile: "Teks Tempelan",
        });
      }
      fileSummaries.push({
        fileName: "Teks Tempelan",
        count: dataRows.length,
        format: delimiter === "\t" ? "TSV" : "CSV",
      });
    }

    if (items.length === 0) {
      return NextResponse.json(
        { error: "Tidak ada data yang bisa dipratinjau" },
        { status: 400 }
      );
    }

    return NextResponse.json({
      totalCount: items.length,
      files: fileSummaries,
      items,
      fieldDefs,
    });
  } catch (err) {
    console.error("POST /api/import/preview error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Gagal memproses preview import",
      },
      { status: 500 }
    );
  }
}
