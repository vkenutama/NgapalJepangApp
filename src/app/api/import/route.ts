import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { importRowErrors } from "@/lib/import-validation";
import { parseDeckCardTemplate } from "@/lib/deck-field-layout";
import {
  buildSearchText,
  parseFieldDefsJson,
  type NoteFields,
} from "@/lib/types";
import {
  extractAnkiDirectives,
  mapRowToFields,
  parseApkgBuffer,
  parseDelimitedText,
} from "@/lib/importer";

class ImportValidationError extends Error {
  constructor(message: string, public rows: { row: number; errors: string[] }[] = []) { super(message); }
}

async function bulkCreateNotesAndCards(
  deckId: string,
  noteTypeId: string,
  items: { fields: NoteFields; tags: string }[]
): Promise<number> {
  const [deck, type] = await Promise.all([
    prisma.deck.findUnique({ where: { id: deckId } }),
    prisma.noteType.findUnique({ where: { id: noteTypeId } }),
  ]);
  if (!deck || !type) throw new ImportValidationError("Deck atau tipe catatan tidak ditemukan. Muat ulang pilihan impor.");
  const template = parseDeckCardTemplate(deck.cardTemplateJson);
  const rows = items.flatMap((item, index) => {
    const errors = importRowErrors(item.fields, type, template);
    return errors.length ? [{ row: index + 1, errors }] : [];
  });
  if (rows.length) throw new ImportValidationError(`${rows.length} baris belum valid. Tidak ada kartu yang disimpan.`, rows);
  const CHUNK_SIZE = 500;
  const now = new Date();
  const noteRows = items.map((item) => {
    const id = randomUUID();
    const fields = item.fields ?? {};
    const tags = item.tags || "imported";
    return {
      id,
      deckId,
      noteTypeId,
      fieldsJson: JSON.stringify(fields),
      tags,
      searchText: buildSearchText(fields, tags),
      createdAt: now,
      updatedAt: now,
    };
  });

  const cardRows = noteRows.map((n) => ({
    id: randomUUID(),
    noteId: n.id,
    deckId,
    direction: "forward",
    due: now,
    createdAt: now,
    updatedAt: now,
  }));

  await prisma.$transaction(
    async (tx) => {
      for (let i = 0; i < noteRows.length; i += CHUNK_SIZE) {
        await tx.note.createMany({
          data: noteRows.slice(i, i + CHUNK_SIZE),
        });
        await tx.card.createMany({
          data: cardRows.slice(i, i + CHUNK_SIZE),
        });
      }
    },
    { timeout: 60000 }
  );

  return noteRows.length;
}

export async function POST(req: NextRequest) {
  try {
    await ensureDefaults();
    const contentType = req.headers.get("content-type") ?? "";

    // Support direct JSON batch import from Preview UI
    if (contentType.includes("application/json")) {
      const body = await req.json();
      const deckId = String(body.deckId ?? "");
      const noteTypeId = String(body.noteTypeId ?? "");
      const items: { fields: NoteFields; tags?: string }[] = Array.isArray(
        body.items
      )
        ? body.items
        : [];

      if (!deckId || !noteTypeId || items.length === 0) {
        return NextResponse.json(
          { error: "deckId, noteTypeId, dan items wajib diisi" },
          { status: 400 }
        );
      }

      const importedCount = await bulkCreateNotesAndCards(
        deckId,
        noteTypeId,
        items.map((item) => ({
          fields: item?.fields ?? {},
          tags: String(item?.tags ?? "imported").trim(),
        }))
      );

      return NextResponse.json({ ok: true, importedCount });
    }

    const formData = await req.formData();

    const deckId = String(formData.get("deckId") ?? "");
    const noteTypeId = String(formData.get("noteTypeId") ?? "");
    const format = String(formData.get("format") ?? "auto"); // "apkg" | "csv" | "tsv" | "auto"
    const hasHeader = formData.get("hasHeader") === "true";
    const rawText = formData.get("text") ? String(formData.get("text")) : "";
    const file = formData.get("file") as File | null;

    if (!deckId || !noteTypeId) {
      return NextResponse.json(
        { error: "deckId dan noteTypeId wajib dipilih" },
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
    const itemsToCreate: { fields: NoteFields; tags: string }[] = [];

    const fileName = file?.name?.toLowerCase() ?? "";
    const isApkg =
      format === "apkg" || (format === "auto" && fileName.endsWith(".apkg"));

    if (isApkg) {
      if (!file) {
        return NextResponse.json(
          { error: "File .apkg wajib diunggah" },
          { status: 400 }
        );
      }
      const arrayBuf = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const { notes } = await parseApkgBuffer(buffer);

      for (const n of notes) {
        const fields = mapRowToFields(n.fields, fieldDefs);
        // If Anki has extra fields beyond NoteType, append to last field
        if (n.fields.length > fieldDefs.length && fieldDefs.length > 0) {
          const lastKey = fieldDefs[fieldDefs.length - 1].key;
          const extras = n.fields.slice(fieldDefs.length).filter(Boolean);
          if (extras.length > 0) {
            fields[lastKey] = [fields[lastKey], ...extras]
              .filter(Boolean)
              .join("\n");
          }
        }
        itemsToCreate.push({ fields, tags: n.tags || "anki-import" });
      }
    } else {
      const textContent = file ? await file.text() : rawText;
      if (!textContent.trim()) {
        return NextResponse.json(
          { error: "Data CSV/TSV kosong" },
          { status: 400 }
        );
      }

      const directives = extractAnkiDirectives(textContent);

      const detectedDelimiter: "," | "\t" | ";" =
        directives.delimiter ??
        (format === "csv" || (format === "auto" && fileName.endsWith(".csv"))
          ? ","
          : format === "tsv" ||
              (format === "auto" && fileName.endsWith(".tsv"))
            ? "\t"
            : directives.body.includes("\t")
              ? "\t"
              : ",");

      const rows = parseDelimitedText(directives.body, detectedDelimiter);
      const dataRows = hasHeader ? rows.slice(1) : rows;

      for (const row of dataRows) {
        const fields = mapRowToFields(row, fieldDefs, {
          isHtml: directives.isHtml,
          noteTypeKind: noteType.kind,
        });
        itemsToCreate.push({ fields, tags: "imported" });
      }
    }

    if (itemsToCreate.length === 0) {
      return NextResponse.json(
        { error: "Tidak ada baris data yang bisa diimpor" },
        { status: 400 }
      );
    }

    // Batch insert in chunked createMany transaction (handles thousands of cards fast)
    const createdCount = await bulkCreateNotesAndCards(
      deckId,
      noteTypeId,
      itemsToCreate
    );

    return NextResponse.json({
      ok: true,
      importedCount: createdCount,
    });
  } catch (err) {
    if (err instanceof ImportValidationError) {
      return NextResponse.json({ error: err.message, rows: err.rows }, { status: 400 });
    }
    console.error("POST /api/import error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal mengimpor file. Periksa format file.",
      },
      { status: 500 }
    );
  }
}
