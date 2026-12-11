"use client";

import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Crop } from "lucide-react";

export type ScreenshotCrop = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

const FULL_IMAGE: ScreenshotCrop = { left: 0, top: 0, right: 100, bottom: 100 };
const INITIAL_FRAME: ScreenshotCrop = { left: 10, top: 10, right: 90, bottom: 90 };
const MIN_SIZE = 1;
const BORDER_ACTION = "inline-flex min-h-10 items-center justify-center rounded-xl border border-[var(--border)] px-3 text-xs font-medium hover:bg-[var(--surface-muted)]";

const CORNERS = [
  { id: "top-left", label: "Sudut kiri atas", position: "left-0 top-0 cursor-nwse-resize" },
  { id: "top-right", label: "Sudut kanan atas", position: "left-full top-0 cursor-nesw-resize" },
  { id: "bottom-left", label: "Sudut kiri bawah", position: "left-0 top-full cursor-nesw-resize" },
  { id: "bottom-right", label: "Sudut kanan bawah", position: "left-full top-full cursor-nwse-resize" },
] as const;
type AdjustMode = "move" | (typeof CORNERS)[number]["id"];
type DragMode = "draw" | AdjustMode;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function adjustCrop(crop: ScreenshotCrop, mode: AdjustMode, dx: number, dy: number): ScreenshotCrop {
  if (mode === "move") {
    const x = clamp(dx, -crop.left, 100 - crop.right);
    const y = clamp(dy, -crop.top, 100 - crop.bottom);
    return { left: crop.left + x, right: crop.right + x, top: crop.top + y, bottom: crop.bottom + y };
  }

  return {
    left: mode.endsWith("left") ? clamp(crop.left + dx, 0, crop.right - MIN_SIZE) : crop.left,
    right: mode.endsWith("right") ? clamp(crop.right + dx, crop.left + MIN_SIZE, 100) : crop.right,
    top: mode.startsWith("top") ? clamp(crop.top + dy, 0, crop.bottom - MIN_SIZE) : crop.top,
    bottom: mode.startsWith("bottom") ? clamp(crop.bottom + dy, crop.top + MIN_SIZE, 100) : crop.bottom,
  };
}

export function ScreenshotCropEditor({
  source,
  initialCrop,
  onApply,
  onCancel,
}: {
  source: string;
  initialCrop?: ScreenshotCrop;
  onApply: (dataUrl: string, crop: ScreenshotCrop) => void;
  onCancel: () => void;
}) {
  const helpId = useId();
  const imageRef = useRef<HTMLImageElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; mode: DragMode; x: number; y: number; previous: ScreenshotCrop } | null>(null);
  const [crop, setCrop] = useState(initialCrop ?? INITIAL_FRAME);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  function imagePoint(event: PointerEvent<HTMLElement>, stage: HTMLDivElement) {
    const image = stage.getBoundingClientRect();
    return {
      x: ((event.clientX - image.left) / image.width) * 100,
      y: ((event.clientY - image.top) / image.height) * 100,
    };
  }

  function startDrag(event: PointerEvent<HTMLElement>, mode: DragMode) {
    const stage = stageRef.current;
    if (!stage || !ready || drag.current || event.button !== 0) return;
    event.stopPropagation();
    const point = imagePoint(event, stage);
    drag.current = {
      x: mode === "draw" ? clamp(point.x, 0, 100) : point.x,
      y: mode === "draw" ? clamp(point.y, 0, 100) : point.y,
      id: event.pointerId,
      mode,
      previous: crop,
    };
    stage.setPointerCapture(event.pointerId);
  }

  function updateDrag(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const end = imagePoint(event, event.currentTarget);
    if (start.mode === "draw") {
      end.x = clamp(end.x, 0, 100);
      end.y = clamp(end.y, 0, 100);
    }
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (start.mode !== "draw") {
      setCrop(adjustCrop(start.previous, start.mode, dx, dy));
      return;
    }
    if (Math.abs(dx) < MIN_SIZE || Math.abs(dy) < MIN_SIZE) {
      setCrop(start.previous);
      return;
    }
    setCrop({
      left: Math.min(start.x, end.x),
      top: Math.min(start.y, end.y),
      right: Math.max(start.x, end.x),
      bottom: Math.max(start.y, end.y),
    });
  }

  function handleArrows(event: KeyboardEvent<HTMLButtonElement>, mode: AdjustMode) {
    const step = event.shiftKey ? 5 : 1;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    setCrop((previous) => adjustCrop(previous, mode, dx, dy));
  }

  function applyCrop() {
    const image = imageRef.current;
    if (!image?.naturalWidth || !image.naturalHeight) return;

    const left = Math.floor((crop.left / 100) * image.naturalWidth);
    const top = Math.floor((crop.top / 100) * image.naturalHeight);
    const width = Math.ceil((crop.right / 100) * image.naturalWidth) - left;
    const height = Math.ceil((crop.bottom / 100) * image.naturalHeight) - top;

    try {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Crop tidak tersedia");
      context.drawImage(image, left, top, width, height, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/png");
      if (dataUrl === "data:,") throw new Error("Area terlalu besar");
      onApply(dataUrl, crop);
    } catch {
      setError("Area gambar tidak bisa dipotong. Coba pilih area yang lebih kecil.");
    }
  }

  const framePosition = {
    left: `${crop.left}%`,
    top: `${crop.top}%`,
    right: `${100 - crop.right}%`,
    bottom: `${100 - crop.bottom}%`,
  };

  return (
    <section aria-label="Potong gambar" className="space-y-3 text-left">
      <p id={helpId} className="text-xs text-[var(--muted)]">
        Geser bingkai untuk memindahkannya. Tarik sudut untuk mengubah ukuran, atau seret di luar bingkai untuk memilih area baru.
        <span className="sr-only"> Gunakan tombol panah saat bingkai atau sudut mendapat fokus.</span>
      </p>
      <div className="flex justify-center rounded-xl bg-[var(--surface-muted)] p-5">
        <div
          ref={stageRef}
          className="relative inline-block max-w-full touch-none select-none"
          onPointerDown={(event) => startDrag(event, "draw")}
          onPointerMove={updateDrag}
          onPointerUp={(event) => {
            updateDrag(event);
            if (drag.current?.id === event.pointerId) drag.current = null;
          }}
          onLostPointerCapture={(event) => {
            if (drag.current?.id !== event.pointerId) return;
            setCrop(drag.current.previous);
            drag.current = null;
          }}
        >
          <img
            ref={imageRef}
            src={source}
            alt="Gambar asli untuk dipotong"
            draggable={false}
            onLoad={() => setReady(true)}
            onError={() => setError("Gambar tidak bisa dibuka. Pilih file gambar lain.")}
            className="block h-auto max-h-96 w-auto max-w-full cursor-crosshair rounded-md"
          />
          {ready && (
            <>
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-md">
                <div
                  className="absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
                  style={framePosition}
                >
                  <div className="absolute inset-y-0 left-1/3 right-1/3 border-x border-white/50" />
                  <div className="absolute inset-x-0 top-1/3 bottom-1/3 border-y border-white/50" />
                </div>
              </div>
              <div className="pointer-events-none absolute" style={framePosition}>
                <button
                  type="button"
                  aria-label="Geser area potongan"
                  aria-describedby={helpId}
                  onPointerDown={(event) => startDrag(event, "move")}
                  onKeyDown={(event) => handleArrows(event, "move")}
                  className="pointer-events-auto absolute inset-0 cursor-grab focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                />
                {CORNERS.map(({ id, label, position }) => (
                  <button
                    key={id}
                    type="button"
                    aria-label={label}
                    aria-describedby={helpId}
                    onPointerDown={(event) => startDrag(event, id)}
                    onKeyDown={(event) => handleArrows(event, id)}
                    className={`pointer-events-auto absolute grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${position}`}
                  >
                    <span className="size-3.5 rounded-full border border-black/65 bg-white" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BORDER_ACTION} onClick={() => setCrop(FULL_IMAGE)}>Atur ulang area</button>
        <button type="button" className={BORDER_ACTION} onClick={onCancel}>Batal</button>
        <button
          type="button"
          disabled={!ready}
          onClick={applyCrop}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
        >
          <Crop className="size-4" aria-hidden="true" />
          Gunakan Potongan
        </button>
      </div>
    </section>
  );
}
