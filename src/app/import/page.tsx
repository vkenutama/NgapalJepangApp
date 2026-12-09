"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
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
    Promise.all([fetch("/api/decks?minimal=1"), fetch("/api/note-types")]).then(
      async ([dRes, ntRes]) => {
        const dData = await dRes.json();
        const ntData = await ntRes.json();
        setDecks(dData.decks ?? []);
        setNoteTypes(ntData.noteTypes ?? []);
      }
    );
  }, []);

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Download className="w-5 h-5 text-[var(--accent)]" />
          <h1 className="text-xl sm:text-2xl font-bold font-editorial tracking-tight text-[var(--foreground)]">
            Import &amp; Batch
          </h1>
        </div>
        {lastDeckId && (
          <Link
            href={`/decks/${lastDeckId}`}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold hover:opacity-85 transition-opacity shrink-0"
          >
            Buka Deck →
          </Link>
        )}
      </div>

      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-5 sm:p-6 shadow-xs">
        <ImportBatchPanel
          decks={decks}
          noteTypes={noteTypes}
          onDeckCreated={(newDeck) =>
            setDecks((prev) =>
              prev.some((d) => d.id === newDeck.id) ? prev : [...prev, newDeck]
            )
          }
          onNoteTypeCreated={(newNt) =>
            setNoteTypes((prev) =>
              prev.some((nt) => nt.id === newNt.id) ? prev : [...prev, newNt]
            )
          }
          onNoteTypeUpdated={(updatedNt) =>
            setNoteTypes((prev) =>
              prev.map((nt) => (nt.id === updatedNt.id ? updatedNt : nt))
            )
          }
          onSuccess={(_count, deckId) => setLastDeckId(deckId)}
        />
      </div>
    </div>
  );
}
