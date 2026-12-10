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
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    async function loadOptions() {
      setLoading(true);
      setLoadError(null);
      try {
        const [dRes, ntRes] = await Promise.all([
          fetch("/api/decks?minimal=1"),
          fetch("/api/note-types"),
        ]);
        const [dData, ntData] = await Promise.all([dRes.json(), ntRes.json()]);
        if (!dRes.ok || !ntRes.ok) {
          throw new Error(
            dData.error || ntData.error || "Gagal memuat deck dan tipe catatan."
          );
        }
        setDecks(dData.decks ?? []);
        setNoteTypes(ntData.noteTypes ?? []);
      } catch (error) {
        setLoadError(
          error instanceof Error
            ? error.message
            : "Gagal memuat deck dan tipe catatan."
        );
      } finally {
        setLoading(false);
      }
    }

    void loadOptions();
  }, [retryCount]);

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Download className="w-5 h-5 text-[var(--accent)]" />
          <h1 className="text-xl sm:text-2xl font-bold font-editorial tracking-tight text-[var(--foreground)]">
            Impor &amp; Tambah Massal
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
        {loading ? (
          <div role="status" className="animate-pulse space-y-3">
            <span className="sr-only">Memuat pilihan impor...</span>
            <div className="h-5 w-48 rounded bg-[var(--surface-muted)]" />
            <div className="h-12 rounded-xl bg-[var(--surface-muted)]" />
            <div className="h-32 rounded-xl bg-[var(--surface-muted)]" />
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"
          >
            <p>{loadError}</p>
            <button
              type="button"
              onClick={() => setRetryCount((count) => count + 1)}
              className="font-semibold underline underline-offset-2"
            >
              Coba lagi
            </button>
          </div>
        ) : (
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
        )}
      </div>
    </div>
  );
}
