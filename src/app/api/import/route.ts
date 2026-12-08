import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ensureDefaults } from "@/lib/ensure-defaults";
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

      const importedCount = await prisma.$transaction(async (tx) => {
        let count = 0;
        for (const item of items) {
          const tags = String(item.tags ?? "imported").trim();
          const note = await tx.note.create({
            data: {
              deckId,
              noteTypeId,
              fieldsJson: JSON.stringify(item.fields ?? {}),
              tags,
              searchText: buildSearchText(item.fields ?? {}, tags),
            },
          });
          await tx.card.create({
            data: {
              noteId: note.id,
              deckId,
              direction: "forward",
            },
          });
          count++;
        }
        return count;
      });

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

    // Batch insert in a transaction
    const createdCount = await prisma.$transaction(async (tx) => {
      let count = 0;
      for (const item of itemsToCreate) {
        const note = await tx.note.create({
          data: {
            deckId,
            noteTypeId,
            fieldsJson: JSON.stringify(item.fields),
            tags: item.tags,
            searchText: buildSearchText(item.fields, item.tags),
          },
        });
        await tx.card.create({
          data: {
            noteId: note.id,
            deckId,
            direction: "forward",
          },
        });
        count++;
      }
      return count;
    });

    return NextResponse.json({
      ok: true,
      importedCount: createdCount,
    });
  } catch (err) {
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
