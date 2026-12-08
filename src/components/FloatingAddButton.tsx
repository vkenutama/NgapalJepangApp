"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Bookmark, CalendarDays, Layers, Plus } from "lucide-react";
import { QuickAddModal } from "@/components/QuickAddModal";
import { QuickBookmarkModal } from "@/components/QuickBookmarkModal";
import { QuickImmersionModal } from "@/components/QuickImmersionModal";

export function FloatingAddButton() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [bookmarkModalOpen, setBookmarkModalOpen] = useState(false);
  const [immersionModalOpen, setImmersionModalOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutside(e: MouseEvent) {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [menuOpen]);

  if (pathname.startsWith("/quick-add") || pathname.startsWith("/login")) {
    return null;
  }

  let defaultDeckId = "";
  const deckMatch = pathname.match(/^\/(?:decks|study)\/([^/]+)/);
  if (deckMatch && deckMatch[1] && deckMatch[1] !== "all") {
    defaultDeckId = deckMatch[1];
  }

  return (
    <>
      <div
        ref={wrapperRef}
        className="fixed right-5 bottom-20 md:bottom-6 z-30 flex flex-col items-end gap-2.5"
      >
        {menuOpen && (
          <div className="w-60 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xl p-1.5 space-y-1">
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Tambahkan ke mana?
            </div>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setCardModalOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-[var(--surface-muted)] transition-colors"
            >
              <span className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-[var(--foreground)]">
                  Tambah Kartu (Deck)
                </span>
                <span className="block text-[11px] text-[var(--muted)] truncate">
                  Langsung masuk deck belajar
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setBookmarkModalOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-[var(--surface-muted)] transition-colors"
            >
              <span className="w-8 h-8 rounded-lg bg-[var(--surface-muted)] text-[var(--matcha)] flex items-center justify-center shrink-0">
                <Bookmark className="w-4 h-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-[var(--foreground)]">
                  Simpan ke Bookmark
                </span>
                <span className="block text-[11px] text-[var(--muted)] truncate">
                  Tampung Kotoba / Bunpou dulu
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setImmersionModalOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-[var(--surface-muted)] transition-colors"
            >
              <span className="w-8 h-8 rounded-lg bg-[var(--surface-muted)] text-[var(--aizome)] flex items-center justify-center shrink-0">
                <CalendarDays className="w-4 h-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-[var(--foreground)]">
                  Materi Immersion
                </span>
                <span className="block text-[11px] text-[var(--muted)] truncate">
                  Artikel Dokkai / Video Douga
                </span>
              </span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          title="Tambah Kartu atau Bookmark"
          aria-label="Tambah Kartu atau Bookmark"
          className="w-12 h-12 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all"
        >
          <Plus
            className={`w-5 h-5 stroke-[2.5] transition-transform duration-200 ${
              menuOpen ? "rotate-45" : ""
            }`}
          />
        </button>
      </div>

      <QuickAddModal
        open={cardModalOpen}
        onClose={() => setCardModalOpen(false)}
        defaultDeckId={defaultDeckId}
      />

      <QuickBookmarkModal
        open={bookmarkModalOpen}
        onClose={() => setBookmarkModalOpen(false)}
      />

      <QuickImmersionModal
        open={immersionModalOpen}
        onClose={() => setImmersionModalOpen(false)}
      />
    </>
  );
}
