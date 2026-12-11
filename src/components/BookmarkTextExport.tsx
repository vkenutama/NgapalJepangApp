"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Copy, Download, FileText } from "lucide-react";

interface ExportItem {
  kind: "kotoba" | "bunpou";
  term: string;
  reading: string;
  subLabel: string;
  meaning: string;
  example: string;
  notes: string;
  sourceUrl: string;
  tags: string;
}

export function BookmarkTextExport({ items, children, actions }: {
  items: ExportItem[];
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const [message, setMessage] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [copying, setCopying] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const previewRef = useRef<HTMLTextAreaElement>(null);
  // Reset selection-specific UI before rendering an empty selection.
  if (items.length === 0 && (showPreview || menuOpen || message)) {
    setShowPreview(false);
    setMenuOpen(false);
    setMessage("");
  }
  useEffect(() => {
    if (!menuOpen) return;
    function closeOutside(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [menuOpen]);
  const text = items.length === 0 ? "" : [
    `Daftar Kotoba & Bunpou (${items.length} item)`,
    ...items.map((item, index) => [
      `${index + 1}. ${item.term} (${item.kind === "kotoba" ? "Kotoba" : "Bunpou"})`,
      item.reading && `${item.kind === "kotoba" ? "Cara baca" : "Koneksi"}: ${item.reading}`,
      item.subLabel && `${item.kind === "kotoba" ? "Jenis kata" : "JLPT"}: ${item.subLabel}`,
      item.meaning && `Arti: ${item.meaning}`,
      item.example && `Contoh: ${item.example}`,
      item.notes && `Catatan: ${item.notes}`,
      item.tags && `Tag: ${item.tags}`,
      item.sourceUrl && `Sumber: ${item.sourceUrl}`,
    ].filter(Boolean).join("\n")),
  ].join("\n\n");

  async function copyText() {
    if (!text) return;
    setMenuOpen(false);
    setCopying(true);
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Teks disalin. Siap ditempel ke AI.");
    } catch {
      setShowPreview(true);
      setMessage("Salin otomatis gagal. Pilih teks di bawah, lalu tekan Ctrl+C atau gunakan menu Salin.");
      requestAnimationFrame(() => {
        previewRef.current?.focus();
        previewRef.current?.select();
      });
    } finally {
      setCopying(false);
    }
  }

  function downloadText() {
    if (!text) return;
    setMenuOpen(false);
    const url = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `ngapal-tersimpan-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const buttonClass = "inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--border)] px-3 py-2 text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface-muted)] disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] transition-colors";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {children}
          <div
            ref={menuRef}
            className="relative w-fit"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setMenuOpen(false);
                triggerRef.current?.focus();
              }
            }}
          >
            <button ref={triggerRef} type="button" disabled={!text || copying} aria-expanded={menuOpen && !!text} aria-controls={menuId} onClick={() => setMenuOpen((v) => !v)} className={buttonClass}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {copying ? "Menyalin…" : "Ekspor"}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${menuOpen ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>
            {menuOpen && !!text && (
              <div id={menuId} role="group" aria-label="Pilihan ekspor" className="absolute left-0 top-full z-20 mt-2 flex w-44 flex-col gap-1 rounded-xl bg-[var(--surface)] p-1.5 shadow-lg">
                <button type="button" onClick={copyText} className={`${buttonClass} border-0 rounded-lg`}>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Salin Teks
                </button>
                <button type="button" onClick={downloadText} className={`${buttonClass} border-0 rounded-lg`}>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Unduh .txt
                </button>
                <button type="button" aria-expanded={showPreview} aria-controls="bookmark-text-preview" onClick={() => { setShowPreview((v) => !v); setMenuOpen(false); triggerRef.current?.focus(); }} className={`${buttonClass} border-0 rounded-lg`}>
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" /> {showPreview ? "Tutup Teks" : "Lihat Teks"}
                </button>
              </div>
            )}
          </div>
        </div>
        {actions && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{actions}</div>}
      </div>
      <p role="status" className="text-xs text-[var(--foreground)] empty:hidden">{message}</p>
      {showPreview && (
        <div id="bookmark-text-preview">
          <label htmlFor="bookmark-export-text" className="mb-2 block text-xs font-medium text-[var(--foreground)]">Teks pilihan ({items.length} item)</label>
          <textarea ref={previewRef} id="bookmark-export-text" readOnly value={text} rows={10} onFocus={(event) => event.currentTarget.select()} className="w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-sm leading-relaxed text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]" />
        </div>
      )}
    </div>
  );
}
