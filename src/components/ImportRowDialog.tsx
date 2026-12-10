"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./ImportWorkbench.module.css";

export function ImportRowDialog({ children, onClose, returnFocusTarget }: { children: ReactNode; onClose: () => void; returnFocusTarget: HTMLElement | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previousBodyOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    dialog?.showModal();
    return () => {
      dialog?.close();
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      const target = returnFocusTarget?.isConnected ? returnFocusTarget
        : document.querySelector<HTMLInputElement>('input[aria-label="Cari di pratinjau"]');
      target?.focus({ preventScroll: true });
    };
  }, [returnFocusTarget]);
  return <dialog ref={ref} role="dialog" aria-modal="true" aria-labelledby="import-row-title" className={styles.dialog}
    onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    {children}
  </dialog>;
}
