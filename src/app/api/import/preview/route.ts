import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { parseFieldDefsJson, type NoteFields } from "@/lib/types";
import { resolveNoteConfig } from "@/lib/card-config";
import { parseDeckCardTemplate } from "@/lib/deck-field-layout";
import {
  applyColumnMapping,
  buildDefaultColumnMapping,
  extractAnkiDirectives,
  parseApkgBuffer,
  parseDelimitedText,
  stripHtml,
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

    const deckId = String(formData.get("deckId") ?? "");
    const deck = deckId ? await prisma.deck.findUnique({ where: { id: deckId } }) : null;
    if (deckId && !deck) return NextResponse.json({ error: "Deck tujuan tidak ditemukan." }, { status: 404 });
    const fieldDefs = deck
      ? resolveNoteConfig(noteType, {}, parseDeckCardTemplate(deck.cardTemplateJson)).fields
      : parseFieldDefsJson(noteType.fieldsJson);
    const rawItems: {
      rawColumns: string[];
      tags: string;
      sourceFile: string;
    }[] = [];
    const fileSummaries: { fileName: string; count: number; format: string }[] =
      [];
    let detectedLabels: string[] = [];

    const cleanCell = (val: string, isHtml: boolean) =>
      isHtml || /<[a-z][\s\S]*>/i.test(val) ? stripHtml(val) : val;

    for (const file of files) {
      const fileName = file.name.toLowerCase();
      if (fileName.endsWith(".apkg")) {
        const buffer = Buffer.from(await file.arrayBuffer());
        const { notes, fieldNames } = await parseApkgBuffer(buffer);
        if (detectedLabels.length === 0 && fieldNames?.length) {
          detectedLabels = fieldNames;
        }
        let count = 0;
        for (const n of notes) {
          rawItems.push({
            rawColumns: n.fields,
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
        if (hasHeader && rows.length > 0 && detectedLabels.length === 0) {
          detectedLabels = rows[0].map((h, i) =>
            cleanCell(h, directives.isHtml) || `Kolom ${i + 1}`
          );
        }
        const dataRows = hasHeader ? rows.slice(1) : rows;
        for (const row of dataRows) {
          rawItems.push({
            rawColumns: row.map((cell) => cleanCell(cell, directives.isHtml)),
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
      if (hasHeader && rows.length > 0 && detectedLabels.length === 0) {
        detectedLabels = rows[0].map((h, i) =>
          cleanCell(h, directives.isHtml) || `Kolom ${i + 1}`
        );
      }
      const dataRows = hasHeader ? rows.slice(1) : rows;
      for (const row of dataRows) {
        rawItems.push({
          rawColumns: row.map((cell) => cleanCell(cell, directives.isHtml)),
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

    if (rawItems.length === 0) {
      return NextResponse.json(
        { error: "Tidak ada data yang bisa dipratinjau" },
        { status: 400 }
      );
    }

    const maxColumns = Math.max(
      1,
      ...rawItems.map((it) => it.rawColumns.length)
    );
    const sourceColumnLabels = Array.from(
      { length: maxColumns },
      (_, idx) => detectedLabels[idx] || `Kolom ${idx + 1}`
    );
    const defaultMapping = buildDefaultColumnMapping(maxColumns, fieldDefs, {
      noteTypeKind: noteType.kind,
      sampleRows: rawItems.slice(0, 10).map((it) => it.rawColumns),
    });

    const items: {
      fields: NoteFields;
      rawColumns: string[];
      tags: string;
      sourceFile: string;
    }[] = rawItems.map((it) => ({
      fields: applyColumnMapping(it.rawColumns, defaultMapping),
      rawColumns: it.rawColumns,
      tags: it.tags,
      sourceFile: it.sourceFile,
    }));

    return NextResponse.json({
      totalCount: items.length,
      files: fileSummaries,
      items,
      fieldDefs,
      maxColumns,
      sourceColumnLabels,
      defaultMapping,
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
