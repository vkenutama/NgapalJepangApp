import { NextRequest, NextResponse } from "next/server";
import { ensureDefaults } from "@/lib/ensure-defaults";
import { buildAnkiTxt, buildApkgBuffer } from "@/lib/exporter";
import { prisma } from "@/lib/prisma";

function sanitizeFilename(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf_-]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "ngapal-export"
  );
}

export async function GET(req: NextRequest) {
  try {
    await ensureDefaults();
    const { searchParams } = new URL(req.url);
    const format = searchParams.get("format") === "txt" ? "txt" : "apkg";
    const deckId = searchParams.get("deckId")?.trim() || "all";
    const includeSubdecks = searchParams.get("includeSubdecks") !== "false";

    const allDecks = await prisma.deck.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        description: true,
        parentId: true,
      },
    });

    let targetDeckIds: string[] | null = null;
    let baseName = "ngapal-jepang-backup";

    if (deckId && deckId !== "all") {
      const rootDeck = allDecks.find((d) => d.id === deckId);
      if (!rootDeck) {
        return NextResponse.json(
          { error: "Deck tidak ditemukan" },
          { status: 404 }
        );
      }
      baseName = sanitizeFilename(rootDeck.name);

      if (includeSubdecks) {
        const childrenByParent = new Map<string, string[]>();
        for (const d of allDecks) {
          if (d.parentId) {
            const arr = childrenByParent.get(d.parentId) ?? [];
            arr.push(d.id);
            childrenByParent.set(d.parentId, arr);
          }
        }
        const collected = new Set<string>();
        const queue = [deckId];
        while (queue.length > 0) {
          const curr = queue.shift()!;
          if (collected.has(curr)) continue;
          collected.add(curr);
          for (const kid of childrenByParent.get(curr) ?? []) {
            if (!collected.has(kid)) queue.push(kid);
          }
        }
        targetDeckIds = Array.from(collected);
      } else {
        targetDeckIds = [deckId];
      }
    }

    const decksToExport = targetDeckIds
      ? allDecks.filter((d) => targetDeckIds!.includes(d.id))
      : allDecks;

    // Also pass allDecks for full parent::child path resolution if exporting a subdeck
    const notes = await prisma.note.findMany({
      where: targetDeckIds ? { deckId: { in: targetDeckIds } } : undefined,
      orderBy: { createdAt: "asc" },
      include: {
        cards: {
          orderBy: { direction: "asc" },
          select: {
            direction: true,
            state: true,
            reps: true,
            lapses: true,
            scheduledDays: true,
            due: true,
            suspended: true,
          },
        },
      },
    });

    const usedNoteTypeIds = new Set(notes.map((n) => n.noteTypeId));
    const allNoteTypes = await prisma.noteType.findMany({
      orderBy: { createdAt: "asc" },
    });
    const noteTypes =
      usedNoteTypeIds.size > 0
        ? allNoteTypes.filter((nt) => usedNoteTypeIds.has(nt.id))
        : allNoteTypes;

    const dateStamp = new Date().toISOString().slice(0, 10);
    const filename = `${baseName}-${dateStamp}.${format}`;

    if (format === "txt") {
      const txt = buildAnkiTxt({
        decks: allDecks,
        noteTypes,
        notes,
      });
      return new NextResponse(txt, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": `attachment; filename="${encodeURIComponent(filename)}"`,
        },
      });
    }

    const apkgBuffer = await buildApkgBuffer({
      decks: decksToExport,
      allDecksForPath: allDecks,
      noteTypes,
      notes,
    });

    return new NextResponse(new Uint8Array(apkgBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${encodeURIComponent(filename)}"`,
      },
    });
  } catch (err) {
    console.error("GET /api/export error:", err);
    return NextResponse.json(
      { error: "Gagal membuat file export Anki" },
      { status: 500 }
    );
  }
}
