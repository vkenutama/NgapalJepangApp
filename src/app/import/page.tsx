"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { type DeckSelectItem } from "@/components/DeckSelect";
import { ImportBatchPanel } from "@/components/ImportBatchPanel";

interface NoteTypeOption {
  id: string;
  name: string;
  fieldsJson: string;
  frontField: string;
  backField: string;
}

export default function ImportPage() {
  const [decks, setDecks] = useState<DeckSelectItem[]>([]);
  const [noteTypes, setNoteTypes] = useState<NoteTypeOption[]>([]);
  const [lastDeckId, setLastDeckId] = useState("");

  useEffect(() => {
    Promise.all([fetch("/api/decks"), fetch("/api/note-types")]).then(
      async ([dRes, ntRes]) => {
        const dData = await dRes.json();
        const ntData = await ntRes.json();
        setDecks(dData.decks ?? []);
        setNoteTypes(ntData.noteTypes ?? []);
      }
    );
  }, []);

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
            Import &amp; Batch (.apkg / .txt / CSV / TSV)
          </h1>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Unggah satu atau banyak file sekaligus, pratinjau hasilnya terlebih dahulu, lalu simpan ke deck.
          </p>
        </div>
        {lastDeckId && (
          <Link
            href={`/decks/${lastDeckId}`}
            className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline shrink-0"
          >
            Buka Deck →
          </Link>
        )}
      </div>

      <div className="rounded-2xl bg-white dark:bg-[#161922] border border-stone-200/80 dark:border-stone-800 p-5 shadow-xs">
        <ImportBatchPanel
          decks={decks}
          noteTypes={noteTypes}
          onDeckCreated={(newDeck) =>
            setDecks((prev) =>
              prev.some((d) => d.id === newDeck.id) ? prev : [...prev, newDeck]
            )
          }
          onSuccess={(_count, deckId) => setLastDeckId(deckId)}
        />
      </div>
    </div>
  );
}
