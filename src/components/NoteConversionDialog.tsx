"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  X,
} from "lucide-react";
import type { FieldDef } from "@/lib/types";
import { FlashcardPreview } from "./CardPreview";
import s from "./FieldWorkbench.module.css";

interface Plan {
  id: string;
  sourceTypeId: string;
  sourceType: string;
  title: string;
  version: string;
  unchanged: boolean;
  fields: Record<string, string>;
  sourceValues: Record<string, string>;
  mapping: Record<string, string>;
  sourceFields: FieldDef[];
  targetFields: FieldDef[];
  preview: { front: FieldDef[]; back: FieldDef[] };
  conflicts: {
    id: string;
    key: string;
    label: string;
    current: string;
    incoming: string;
  }[];
  errors: string[];
  archivedCount: number;
}
type Mappings = Record<string, Record<string, string>>;
type Resolutions = Record<string, "source" | "target">;

export function NoteConversionDialog({
  noteIds,
  deckId,
  onClose,
  onSaved,
}: {
  noteIds: string[];
  deckId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [ids, setIds] = useState(noteIds);
  const [types, setTypes] = useState<
    { id: string; name: string; kind: string }[]
  >([]);
  const [target, setTarget] = useState("");
  const [mappings, setMappings] = useState<Mappings>({});
  const [resolutions, setResolutions] = useState<Resolutions>({});
  const [plans, setPlans] = useState<Plan[]>([]);
  const [busy, setBusy] = useState<"preview" | "commit" | null>(null);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(true);
  const [showPreview, setShowPreview] = useState(false);
  const [previewId, setPreviewId] = useState("");

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  useEffect(() => {
    let active = true;
    fetch(`/api/decks/${deckId}/fields`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        if (active)
          setTypes(
            data.types.filter((type: { kind: string }) =>
              ["bunpou", "kotoba"].includes(type.kind),
            ),
          );
      })
      .catch((error) => {
        if (active) setError(String(error.message));
      });
    return () => {
      active = false;
    };
  }, [deckId]);

  async function request(
    commit = false,
    initial?: { target: string; mappings: Mappings; resolutions: Resolutions },
  ) {
    setBusy(commit ? "commit" : "preview");
    setError("");
    try {
      const response = await fetch("/api/notes/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteIds: ids,
          targetTypeId: initial?.target ?? target,
          mappings: initial?.mappings ?? mappings,
          resolutions: initial?.resolutions ?? resolutions,
          commit,
          versions: Object.fromEntries(
            plans.map((plan) => [plan.id, plan.version]),
          ),
        }),
      });
      const data = await response.json();
      if (data.plans) {
        setPlans(data.plans);
        setStale(false);
      }
      if (!response.ok) throw new Error(data.error || "Konversi gagal.");
      if (data.committed) {
        onSaved();
        onClose();
      }
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Koneksi gagal. Coba lagi.",
      );
    } finally {
      setBusy(null);
    }
  }
  function remove(id: string) {
    setIds((previous) => previous.filter((value) => value !== id));
    setPlans((previous) => previous.filter((plan) => plan.id !== id));
    setStale(true);
  }
  const issues = plans.filter(
    (plan) => plan.conflicts.length || plan.errors.length,
  );
  const blocked = issues.length > 0;
  const sourceTypes = [...new Set(plans.map((plan) => plan.sourceTypeId))];
  const previewIndex = Math.max(
    0,
    plans.findIndex((plan) => plan.id === previewId),
  );
  const activePlan = plans[previewIndex];
  const typeName = types.find((type) => type.id === target)?.name ?? "";

  return (
    <dialog
      ref={ref}
      className={`${s.workbench} ${s.dialog}`}
      aria-labelledby="convert-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className={s.header}>
        <div>
          <h2 id="convert-title" className={s.heading}>
            Ubah tipe kartu
          </h2>
          <p className={s.muted}>
            {ids.length} istilah dipilih. Jadwal dan riwayat belajar tetap
            dipertahankan.
          </p>
        </div>
        <button
          className={s.icon}
          disabled={!!busy}
          onClick={onClose}
          aria-label="Tutup ubah tipe"
        >
          <X size={18} />
        </button>
      </div>
      <label className={s.label} htmlFor="conversion-target">
        Tipe tujuan
      </label>
      <select
        id="conversion-target"
        className={s.select}
        disabled={!!busy}
        value={target}
        onChange={(event) => {
          const next = event.target.value;
          setTarget(next);
          setMappings({});
          setResolutions({});
          setPlans([]);
          setPreviewId("");
          setStale(true);
          if (next)
            void request(false, {
              target: next,
              mappings: {},
              resolutions: {},
            });
        }}
      >
        <option value="">Pilih Bunpou atau Kotoba…</option>
        {types.map((type) => (
          <option key={type.id} value={type.id}>
            {type.name}
          </option>
        ))}
      </select>

      <div className={s.previewControls}>
        <label className={s.previewToggle}>
          <input
            type="checkbox"
            role="switch"
            checked={showPreview}
            disabled={!plans.length}
            aria-controls="conversion-preview"
            onChange={(event) => setShowPreview(event.target.checked)}
          />
          <span className={s.switchTrack} aria-hidden="true" />
          Lihat pratinjau
        </label>
        <p
          className={stale && plans.length ? s.staleNote : s.muted}
          aria-live="polite"
        >
          {busy === "preview"
            ? "Memperbarui hasil…"
            : !plans.length
              ? "Pilih tipe tujuan untuk memuat pemetaan."
              : stale
                ? "Pemetaan berubah. Refresh pratinjau sebelum menerapkan."
                : `${plans.length - issues.length} dari ${plans.length} kartu siap.`}
        </p>
      </div>

      <div
        className={`${s.conversionGrid} ${showPreview && activePlan ? s.conversionGridVisible : ""}`}
      >
        <div>
          {busy === "preview" && !plans.length && (
            <p className={s.notice}>Memuat pemetaan kartu…</p>
          )}
          {sourceTypes.map((typeId) => {
            const examples = plans.filter(
              (plan) => plan.sourceTypeId === typeId,
            );
            const sample = examples[0];
            const definitions = new Map(
              examples
                .flatMap((plan) => plan.sourceFields)
                .map((field) => [field.key, field]),
            );
            return (
              <section
                key={typeId}
                className={s.section}
                style={{ marginTop: 0, marginBottom: 24 }}
              >
                <h3 className={s.label}>Pemetaan dari {sample.sourceType}</h3>
                <p className={s.muted}>
                  Pilih tujuan tiap field. Isi tanpa pasangan tetap tersimpan.
                </p>
                {[...definitions.values()].map((field) => (
                  <label className={s.mapping} key={field.key}>
                    <span className={s.selectionTitle}>
                      {field.label}
                      <small
                        className={s.muted}
                        style={{ display: "block", fontWeight: 400 }}
                      >
                        {examples
                          .find((plan) => plan.sourceValues[field.key]?.trim())
                          ?.sourceValues[field.key]?.slice(0, 100) ||
                          "Belum diisi"}
                      </small>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                    <select
                      className={s.select}
                      disabled={!!busy}
                      aria-label={`Tujuan ${field.label} dari ${sample.sourceType}`}
                      value={
                        mappings[typeId]?.[field.key] ??
                        sample.mapping[field.key] ??
                        ""
                      }
                      onChange={(event) => {
                        setMappings((previous) => ({
                          ...previous,
                          [typeId]: {
                            ...previous[typeId],
                            [field.key]: event.target.value,
                          },
                        }));
                        setResolutions({});
                        setStale(true);
                      }}
                    >
                      <option value="">Simpan tanpa ditampilkan</option>
                      {sample.targetFields.map((destination) => (
                        <option key={destination.key} value={destination.key}>
                          {destination.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </section>
            );
          })}
        </div>
        {showPreview && activePlan && (
          <section
            id="conversion-preview"
            className={s.conversionPreview}
            aria-label="Pratinjau hasil konversi"
          >
            <div
              className={s.toolbar}
              style={{ justifyContent: "space-between" }}
            >
              <h3 className={s.previewTitle} style={{ margin: 0 }}>
                Pratinjau hasil
              </h3>
              <span className={s.muted}>
                {previewIndex + 1} / {plans.length}
              </span>
            </div>
            <div className={s.previewNavigation}>
              <button
                className={s.icon}
                aria-label="Kartu pratinjau sebelumnya"
                disabled={previewIndex === 0}
                onClick={() => setPreviewId(plans[previewIndex - 1].id)}
              >
                <ChevronLeft size={16} />
              </button>
              <select
                className={s.select}
                aria-label="Kartu yang dipratinjau"
                value={activePlan.id}
                onChange={(event) => setPreviewId(event.target.value)}
              >
                {plans.map((plan, index) => (
                  <option key={plan.id} value={plan.id}>
                    {index + 1}. {plan.title.slice(0, 65)}
                  </option>
                ))}
              </select>
              <button
                className={s.icon}
                aria-label="Kartu pratinjau berikutnya"
                disabled={previewIndex === plans.length - 1}
                onClick={() => setPreviewId(plans[previewIndex + 1].id)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
            {stale && (
              <p className={s.staleNote} style={{ marginBottom: 12 }}>
                Menampilkan hasil terakhir. Klik Refresh pratinjau untuk melihat
                pemetaan terbaru.
              </p>
            )}
            <FlashcardPreview
              key={`${activePlan.id}:${activePlan.version}`}
              frontFields={activePlan.preview.front}
              backFields={activePlan.preview.back}
              values={activePlan.fields}
              typeName={typeName}
            />
            <p className={s.muted} style={{ marginTop: 10 }}>
              {activePlan.unchanged
                ? "Tipe kartu ini sudah sesuai."
                : activePlan.errors.length || activePlan.conflicts.length
                  ? "Kartu ini masih perlu ditinjau."
                  : "Hasil pemetaan siap diterapkan."}{" "}
              {activePlan.archivedCount > 0 &&
                `${activePlan.archivedCount} isi field tersimpan dalam arsip.`}
            </p>
          </section>
        )}
      </div>

      {plans.length > 0 && (
        <section className={s.section} aria-label="Pemeriksaan kartu terpilih">
          <p className={s.notice}>
            {blocked
              ? `${issues.length} kartu perlu ditinjau. Koreksi pemetaan atau keluarkan kartu yang bermasalah.`
              : "Seluruh pilihan siap diterapkan bersama."}{" "}
            Seluruh perubahan disimpan sekaligus.
          </p>
          {blocked && (
            <details className={s.details}>
              <summary>Perlu ditinjau ({issues.length})</summary>
              {issues.map((plan) => (
                <details key={plan.id} className={s.results}>
                  <summary
                    className={s.selectionTitle}
                    style={{ cursor: "pointer" }}
                  >
                    <strong>{plan.title}</strong>
                    <span className={s.muted}>
                      {" "}
                      · {plan.errors.length + plan.conflicts.length} masalah
                    </span>
                  </summary>
                  {plan.errors.map((message, index) => (
                    <p className={s.error} key={index}>
                      {message}
                    </p>
                  ))}
                  {plan.conflicts.map((conflict) => (
                    <div
                      key={conflict.id}
                      className={`${s.notice} ${s.section}`}
                    >
                      <strong>{conflict.label}: dua isi berbeda</strong>
                      <div className={s.grid} style={{ marginTop: 12 }}>
                        <div>
                          <span className={s.label}>Isi tujuan saat ini</span>
                          <p
                            style={{
                              whiteSpace: "pre-wrap",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {conflict.current}
                          </p>
                        </div>
                        <div>
                          <span className={s.label}>Isi dari field asal</span>
                          <p
                            style={{
                              whiteSpace: "pre-wrap",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {conflict.incoming}
                          </p>
                        </div>
                      </div>
                      <label className={s.label} style={{ marginTop: 12 }}>
                        Pilih isi yang digunakan
                        <select
                          className={s.select}
                          disabled={!!busy}
                          value={resolutions[conflict.id] ?? ""}
                          onChange={(event) => {
                            setResolutions((previous) => ({
                              ...previous,
                              [conflict.id]: event.target.value as
                                | "source"
                                | "target",
                            }));
                            setStale(true);
                          }}
                        >
                          <option value="">Tinjau pilihan…</option>
                          <option value="target">
                            Pertahankan isi tujuan; arsipkan isi asal
                          </option>
                          <option value="source">
                            Gunakan isi asal; arsipkan isi tujuan
                          </option>
                        </select>
                      </label>
                    </div>
                  ))}
                  <button
                    className={s.button}
                    disabled={!!busy}
                    onClick={() => remove(plan.id)}
                  >
                    Keluarkan dari pilihan
                  </button>
                </details>
              ))}
            </details>
          )}
          <details className={s.details}>
            <summary>Daftar kartu terpilih ({ids.length})</summary>
            <div className={s.selectionList}>
              {plans.map((plan) => (
                <div key={plan.id} className={s.selectionItem}>
                  <div className={s.selectionTitle}>
                    <strong>{plan.title}</strong>
                    <p className={s.muted}>
                      {plan.unchanged
                        ? "Tipe sudah sesuai"
                        : plan.errors.length || plan.conflicts.length
                          ? "Perlu ditinjau"
                          : "Siap diubah"}
                    </p>
                  </div>
                  <button
                    className={s.icon}
                    aria-label={`Keluarkan ${plan.title} dari pilihan`}
                    disabled={!!busy}
                    onClick={() => remove(plan.id)}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>
          </details>
        </section>
      )}
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      <div className={`${s.footer} ${s.conversionFooter}`}>
        <button className={s.button} disabled={!!busy} onClick={onClose}>
          Batal
        </button>
        <button
          className={s.button}
          disabled={!!busy || !target || !ids.length}
          onClick={() => request()}
          title={
            stale
              ? "Perbarui hasil setelah pemetaan diubah"
              : "Hitung ulang pratinjau"
          }
        >
          <RefreshCw size={15} aria-hidden="true" />
          {busy === "preview" ? "Memperbarui…" : "Refresh pratinjau"}
        </button>
        <button
          className={s.primary}
          disabled={!!busy || stale || blocked || !plans.length || !ids.length}
          onClick={() => request(true)}
        >
          <Check size={15} aria-hidden="true" />
          {busy === "commit"
            ? "Menerapkan…"
            : `Terapkan ke ${ids.length} istilah`}
        </button>
      </div>
    </dialog>
  );
}
