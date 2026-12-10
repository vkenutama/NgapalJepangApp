"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import type { FieldDef, NoteFields } from "@/lib/types";
import { FuriganaText } from "./FuriganaText";
import s from "./FieldWorkbench.module.css";

function CardFace({
  fields,
  values,
  primary = false,
}: {
  fields: FieldDef[];
  values: NoteFields;
  primary?: boolean;
}) {
  if (!fields.length)
    return (
      <p className={s.previewEmpty}>
        Belum ada field yang ditampilkan pada sisi ini.
      </p>
    );
  return (
    <div className={s.cardFields}>
      {fields.map((field, index) => (
        <div key={field.key} className={s.previewField}>
          <small>{field.label}</small>
          <div
            className={
              primary && index === 0 && values[field.key]
                ? s.cardPrimary
                : s.cardValue
            }
          >
            {values[field.key] ? (
              <FuriganaText text={values[field.key]} />
            ) : (
              <span className={s.muted}>Belum diisi</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function TicketPreview({
  frontFields,
  backFields,
  values,
}: {
  frontFields: FieldDef[];
  backFields: FieldDef[];
  values: NoteFields;
}) {
  return (
    <aside className={s.preview} aria-label="Pratinjau kartu">
      <h3 className={s.previewTitle}>Pratinjau kartu</h3>
      <div className={s.ticket}>
        <section
          className={`${s.ticketFace} ${s.ticketFront}`}
          aria-label="Sisi depan"
        >
          <span className={s.cardSideLabel}>Depan</span>
          <CardFace fields={frontFields} values={values} primary />
        </section>
        <div className={s.ticketSeam} aria-hidden="true" />
        <section
          className={`${s.ticketFace} ${s.ticketBack}`}
          aria-label="Sisi belakang"
        >
          <span className={s.cardSideLabel}>Belakang</span>
          <CardFace fields={backFields} values={values} />
        </section>
      </div>
    </aside>
  );
}

export function FlashcardPreview({
  frontFields,
  backFields,
  values,
  typeName,
  ariaLabel = "Flashcard hasil konversi",
}: {
  frontFields: FieldDef[];
  backFields: FieldDef[];
  values: NoteFields;
  typeName: string;
  ariaLabel?: string;
}) {
  const [back, setBack] = useState(false);
  return (
    <section className={s.flashcard} aria-label={ariaLabel}>
      <div className={s.flashcardHeader}>
        <span className={s.cardSideLabel}>{back ? "Belakang" : "Depan"}</span>
        <span className={s.muted}>{typeName}</span>
      </div>
      <div key={back ? "back" : "front"} className={s.flashcardBody}>
        <CardFace
          fields={back ? backFields : frontFields}
          values={values}
          primary={!back}
        />
      </div>
      <button
        className={s.flipButton}
        type="button"
        onClick={() => setBack((value) => !value)}
        aria-label="Balik kartu pratinjau"
      >
        <RotateCcw size={15} aria-hidden="true" />
        {back ? "Lihat depan" : "Balik ke belakang"}
      </button>
    </section>
  );
}
