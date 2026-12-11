"use client";

import { useEffect, useRef, useState } from "react";
import { useTts } from "@/components/TtsProvider";
import { SpeechInputPad } from "@/components/SpeechInputPad";
import { normalizeForKanaSearch } from "@/lib/search";
import { toHiragana } from "@/lib/mastery-judge";
import {
  skillLabels,
  type Outcome,
  type PracticeMode,
  type PracticeSet,
  type Task,
} from "@/lib/language-practice";

const button =
  "rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium hover:bg-stone-100 dark:border-stone-700 dark:hover:bg-stone-800 disabled:opacity-50";
const primary =
  "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50";

function Exercise({ task, advance }: { task: Task; advance: () => void }) {
  const { speak } = useTts();
  const [entry, setEntry] = useState("");
  const [choice, setChoice] = useState("");
  const [help, setHelp] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [heard, setHeard] = useState(false);
  const requestId = useRef("");
  const sending = useRef(false);
  const outcomeRef = useRef<Outcome | null>(null);
  const written = task.skill === "writeSentence";
  const oral = task.skill === "speakSentence";
  const kana = task.skill === "kanji";
  const self = !task.choices && !kana;
  const correct = kana
    ? task.answer
        .split(/[,、;/／]/u)
        .some(
          (v) =>
            normalizeForKanaSearch(toHiragana(v.trim())) ===
            normalizeForKanaSearch(toHiragana(entry.trim())),
        )
    : choice === task.answer;

  async function save(outcome: Outcome) {
    if (sending.current) return;
    sending.current = true;
    outcomeRef.current ??= outcome;
    setBusy(true);
    setError("");
    requestId.current ||= Array.from(
      crypto.getRandomValues(new Uint32Array(4)),
      (n) => n.toString(16).padStart(8, "0"),
    ).join("");
    try {
      const response = await fetch("/api/language-practice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: requestId.current,
          cardId: task.cardId,
          skill: task.skill,
          outcome: outcomeRef.current,
        }),
      });
      if (!response.ok) throw new Error();
      advance();
    } catch {
      setError("Hasil belum tersimpan. Coba simpan lagi.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <h3 className="font-semibold">{skillLabels[task.skill]}</h3>
      <p>{task.prompt}</p>
      {task.text && (
        <p className="rounded-lg bg-stone-100 p-3 text-lg dark:bg-stone-800">
          {task.text}
        </p>
      )}
      {task.audio && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            className={button}
            onClick={() => {
              speak(task.audio!, "Latihan menyimak");
              setHeard(true);
            }}
          >
            Putar audio
          </button>
          {!revealed && (
            <button className={button} onClick={() => setHelp(true)}>
              Lihat transkrip
            </button>
          )}
          {help && <span lang="ja">{task.audio}</span>}
        </div>
      )}
      {!revealed && oral && (
        <details>
          <summary className="cursor-pointer text-sm">
            Gunakan mikrofon (opsional)
          </summary>
          <SpeechInputPad
            onTranscriptSubmit={(value) => {
              setEntry(value);
              setRevealed(true);
            }}
          />
        </details>
      )}
      {revealed && oral && entry && (
        <p>
          Transkrip ucapanmu: <span lang="ja">{entry}</span>
        </p>
      )}
      {!revealed && !task.audio && (
        <div>
          {help ? (
            <p className="text-sm">
              {task.guide ??
                "Awal jawaban: " + Array.from(task.answer)[0] + "…"}
            </p>
          ) : (
            <button className={button} onClick={() => setHelp(true)}>
              Lihat petunjuk
            </button>
          )}
        </div>
      )}
      {(written || kana || (self && !oral)) && (
        <input
          aria-label="Jawabanmu"
          placeholder={kana ? "Kana atau romaji, misalnya oboeru" : "Jawabanmu"}
          className="w-full rounded-lg border border-stone-300 p-3 dark:border-stone-700"
          value={entry}
          disabled={revealed}
          onChange={(e) => setEntry(e.target.value)}
        />
      )}
      {!revealed && task.choices && (
        <div className="grid gap-2 sm:grid-cols-2">
          {task.choices.map((value) => (
            <button
              key={value}
              className={button}
              disabled={!!task.audio && !heard && !help}
              onClick={() => {
                setChoice(value);
                setRevealed(true);
              }}
            >
              {value}
            </button>
          ))}
        </div>
      )}
      {!revealed && !task.choices && (
        <button
          className={primary}
          disabled={
            (!oral && !entry.trim()) || (!!task.audio && !heard && !help)
          }
          onClick={() => setRevealed(true)}
        >
          {oral
            ? "Sudah mengucapkan · lihat contoh"
            : written
              ? "Bandingkan dengan contoh"
              : "Periksa jawaban"}
        </button>
      )}
      {revealed && (
        <div className="space-y-3">
          <div
            className={`space-y-2 rounded-xl border p-3 ${
              self
                ? "border-stone-200 dark:border-stone-700"
                : correct
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                  : "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
            }`}
            aria-live="polite"
          >
            <p className="font-semibold">
              {self
                ? "Contoh jawaban"
                : correct
                  ? "✓ Jawaban benar"
                  : "✗ Jawaban salah"}
            </p>
            {kana && <p>Jawabanmu: <span lang="ja">{entry}</span></p>}
            {task.choices && !correct && <p>Pilihanmu: {choice}</p>}
            <p>{task.answer}</p>
            {task.guide && <p>{task.guide}</p>}
          </div>
          {error ? (
            <>
              <p role="alert">{error}</p>
              <button
                className={button}
                disabled={busy}
                onClick={() => save(outcomeRef.current!)}
              >
                Coba simpan lagi
              </button>
            </>
          ) : self ? (
            <div className="flex gap-2">
              <button
                className={primary}
                disabled={busy}
                onClick={() => save(help ? "assisted" : "independent")}
              >
                Sudah bisa
              </button>
              <button
                className={button}
                disabled={busy}
                onClick={() => save("again")}
              >
                Perlu latihan lagi
              </button>
            </div>
          ) : (
            <button
              className={primary}
              disabled={busy}
              onClick={() =>
                save(!correct ? "again" : help ? "assisted" : "independent")
              }
            >
              Lanjut
            </button>
          )}
        </div>
      )}
      {!revealed && (
        <button className={button} onClick={advance}>
          Tunda
        </button>
      )}
    </div>
  );
}

export function LanguagePractice({
  deckId,
  mode,
  deckIds = "",
  cardIds = "",
}: {
  deckId: string;
  mode: PracticeMode;
  deckIds?: string;
  cardIds?: string;
}) {
  const [after, setAfter] = useState("");
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<PracticeSet | null>(null);
  const [index, setIndex] = useState(-1);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      deckId,
      mode,
      after,
      deckIds,
      cardIds,
    });
    fetch("/api/language-practice?" + query, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const result: PracticeSet = await r.json();
        if (!controller.signal.aborted) {
          setData(result);
          setIndex(-1);
          setError(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [deckId, mode, after, reload, deckIds, cardIds]);

  if (
    !error &&
    (!data || (!data.tasks.length && !data.next && mode !== "guided"))
  )
    return null;
  const task = data?.tasks[index];
  const title =
    mode === "guided"
      ? "Latihan kelompok kata"
      : mode === "weak"
        ? "Latihan kemampuan bahasa"
        : "Latihan tambahan";
  return (
    <section
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
      className="space-y-3 rounded-2xl border border-indigo-200 bg-white p-4 shadow-sm dark:border-indigo-900 dark:bg-stone-900"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold">{title}</h2>
        {task && (
          <span className="text-sm">
            {index + 1} / {data?.tasks.length}
          </span>
        )}
      </div>
      {error ? (
        <button className={button} onClick={() => setReload((v) => v + 1)}>
          Gagal memuat · coba lagi
        </button>
      ) : task ? (
        <Exercise
          key={index}
          task={task}
          advance={() => setIndex((v) => v + 1)}
        />
      ) : index < 0 && !!data?.tasks.length ? (
        <>
          {mode === "guided" && (
            <ul className="grid gap-2 sm:grid-cols-3">
              {data.words.map((w) => (
                <li
                  key={w.cardId}
                  className="rounded-lg bg-stone-100 p-3 dark:bg-stone-800"
                >
                  <strong lang="ja">{w.word}</strong>
                  <p>{w.reading}</p>
                  <p>{w.meaning}</p>
                </li>
              ))}
            </ul>
          )}
          <button className={primary} onClick={() => setIndex(0)}>
            Mulai {data.tasks.length} latihan
          </button>
        </>
      ) : (
        <>
          <p>
            {data?.tasks.length
              ? "Sesi latihan selesai."
              : "Belum ada kata yang cocok dalam kelompok ini."}
          </p>
          {data?.next && (
            <button
              className={button}
              onClick={() => {
                setData(null);
                setAfter(data.next!);
              }}
            >
              Kelompok berikutnya
            </button>
          )}
        </>
      )}
    </section>
  );
}
