"use client";

import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Bookmark, CalendarDays, Layers, Plus } from "lucide-react";

const QuickAddModal = dynamic(
  () => import("@/components/QuickAddModal").then((m) => m.QuickAddModal),
  { ssr: false }
);
const QuickBookmarkModal = dynamic(
  () =>
    import("@/components/QuickBookmarkModal").then((m) => m.QuickBookmarkModal),
  { ssr: false }
);
const QuickImmersionModal = dynamic(
  () =>
    import("@/components/QuickImmersionModal").then(
      (m) => m.QuickImmersionModal
    ),
  { ssr: false }
);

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
        className="fixed right-5 bottom-24 md:bottom-6 z-30 flex flex-col items-end gap-2.5"
      >
        {menuOpen && (
          <div className="w-48 rounded-2xl bg-[var(--surface)] border border-[var(--border)] shadow-xl p-1.5 space-y-1">
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Tambahkan ke mana?
            </div>
            <button
              type="button"
              title="Tambah kartu baru ke deck"
              onClick={() => {
                setMenuOpen(false);
                setCardModalOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-[var(--surface-muted)] transition-colors"
            >
              <span className="w-7 h-7 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
                <Layers className="w-3.5 h-3.5" />
              </span>
              <span className="text-xs font-semibold text-[var(--foreground)] truncate">
                Kartu Baru
              </span>
            </button>

            <button
              type="button"
              title="Simpan ke Bookmark"
              onClick={() => {
                setMenuOpen(false);
                setBookmarkModalOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-[var(--surface-muted)] transition-colors"
            >
              <span className="w-7 h-7 rounded-lg bg-[var(--surface-muted)] text-[var(--matcha)] flex items-center justify-center shrink-0">
                <Bookmark className="w-3.5 h-3.5" />
              </span>
              <span className="text-xs font-semibold text-[var(--foreground)] truncate">
                Bookmark
              </span>
            </button>

            <button
              type="button"
              title="Tambah materi Immersion"
              onClick={() => {
                setMenuOpen(false);
                setImmersionModalOpen(true);
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-[var(--surface-muted)] transition-colors"
            >
              <span className="w-7 h-7 rounded-lg bg-[var(--surface-muted)] text-[var(--aizome)] flex items-center justify-center shrink-0">
                <CalendarDays className="w-3.5 h-3.5" />
              </span>
              <span className="text-xs font-semibold text-[var(--foreground)] truncate">
                Immersion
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

      {cardModalOpen && (
        <QuickAddModal
          open={cardModalOpen}
          onClose={() => setCardModalOpen(false)}
          defaultDeckId={defaultDeckId}
        />
      )}

      {bookmarkModalOpen && (
        <QuickBookmarkModal
          open={bookmarkModalOpen}
          onClose={() => setBookmarkModalOpen(false)}
        />
      )}

      {immersionModalOpen && (
        <QuickImmersionModal
          open={immersionModalOpen}
          onClose={() => setImmersionModalOpen(false)}
        />
      )}
    </>
  );
}
