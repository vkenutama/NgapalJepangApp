"use client";
import { parseNoteConfig, resolveNoteConfig } from "@/lib/card-config";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Grid2x2,
  Layers,
  Link2,
  Search,
  Volume2,
  X,
} from "lucide-react";
import { FuriganaText } from "@/components/FuriganaText";
import { MeaningText } from "@/components/MeaningText";
import { ModernSelect } from "@/components/ModernSelect";
import { useTts } from "@/components/TtsProvider";
import {
  mergeNoteFieldDefs,
  parseDeckCardTemplate,
  resolveStudyFieldRoles,
} from "@/lib/deck-field-layout";
import { matchesSearchQuery } from "@/lib/search";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  formatPartOfSpeech,
  parseFieldDefsJson,
  parseFieldsJson,
} from "@/lib/types";

interface HeatmapCard {
  id: string;
  state: number;
  reps: number;
  lapses: number;
  scheduledDays: number;
  masteryScore: number;
  masteryStage: number;
}

interface HeatmapNote {
  id: string;
  fieldsJson: string;
  cardConfigJson?: string | null;
  tags: string;
  deck: { id: string; name: string; cardTemplateJson?: string | null };
  noteType: {
    id: string;
    name: string;
    kind?: string;
    fieldsJson: string;
    frontField: string;
    backField: string;
  };
  cards: HeatmapCard[];
}

interface HeatmapDeck {
  id: string;
  name: string;
  cardTemplateJson?: string | null;
  subdecks?: { id: string; name: string }[];
  notes: HeatmapNote[];
}

interface TileItem {
  id: string;
  front: string;
  reading: string;
  meaning: string;
  setsuzoku: string;
  fields: Record<string, string>;
  fieldDefs: ReturnType<typeof parseFieldDefsJson>;
  frontField: string;
  backField: string;
  readingField: string | null;
  setsuzokuField: string | null;
  noteTypeName: string;
  deckId: string;
  deckName: string;
  score: number;
  level: 0 | 1 | 2 | 3 | 4;
  reps: number;
  lapses: number;
  scheduledDays: number;
  state: number;
}

type HeatmapGroupBy = "none" | "tier" | "state" | "subdeck";

function computeMasteryLevel(score: number, state: number, reps: number): 0 | 1 | 2 | 3 | 4 {
  if (reps === 0 && state === 0 && score === 0) return 0;
  if (score >= 85) return 4;
  if (score >= 60) return 3;
  if (score >= 30) return 2;
  return 1;
}

function getTileStyle(level: 0 | 1 | 2 | 3 | 4, selected: boolean): string {
  const ring = selected ? "ring-2 ring-white dark:ring-white/90 scale-[1.03]" : "";
  switch (level) {
    case 4:
      return `bg-emerald-400/95 text-stone-950 border-emerald-300 font-bold shadow-[0_0_16px_rgba(52,211,153,0.45)] backdrop-blur-xs ${ring}`;
    case 3:
      return `bg-emerald-400/70 dark:bg-emerald-500/72 text-emerald-950 dark:text-emerald-50 border-emerald-400/70 font-semibold shadow-[0_0_10px_rgba(52,211,153,0.2)] backdrop-blur-xs ${ring}`;
    case 2:
      return `bg-emerald-500/45 dark:bg-emerald-800/75 text-emerald-900 dark:text-emerald-100 border-emerald-500/45 backdrop-blur-xs ${ring}`;
    case 1:
      return `bg-emerald-950/28 dark:bg-emerald-950/82 text-stone-800 dark:text-emerald-300/90 border-emerald-900/35 dark:border-emerald-800/50 backdrop-blur-xs ${ring}`;
    default:
      return `bg-stone-200/80 dark:bg-[#18181B]/85 text-stone-500 dark:text-zinc-500 border-stone-200 dark:border-zinc-800 backdrop-blur-xs ${ring}`;
  }
}

export default function DeckHeatmapPage() {
  const params = useParams<{ id: string }>();
  const { toggleSpeak, isSpeakingText } = useTts();

  const [deck, setDeck] = useState<HeatmapDeck | null>(null);
  const [loading, setLoading] = useState(true);
  const [subdeckFilter, setSubdeckFilter] = useState("all");
  const [tierFilter, setTierFilter] = useState("all");
  const [groupBy, setGroupBy] = useState<HeatmapGroupBy>("none");
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(50);
  const [page, setPage] = useState(0);
  const [pageInput, setPageInput] = useState("1");
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query.trim());
  const [selectedTile, setSelectedTile] = useState<TileItem | null>(null);

  useEffect(() => {
    try {
      const savedGroup = localStorage.getItem("ngapal:heatmap-group");
      if (
        savedGroup === "none" ||
        savedGroup === "tier" ||
        savedGroup === "state" ||
        savedGroup === "subdeck"
      ) {
        setGroupBy(savedGroup);
      }
      const savedSize = Number(localStorage.getItem("ngapal:heatmap-page-size"));
      if (savedSize === 25 || savedSize === 50 || savedSize === 100) {
        setPageSize(savedSize);
      }
    } catch {}
  }, []);

  useEffect(() => {
    setPage(0);
  }, [subdeckFilter, tierFilter, query, groupBy, pageSize]);

  useEffect(() => {
    setPageInput(String(page + 1));
  }, [page]);

  function handleGroupChange(next: HeatmapGroupBy) {
    setGroupBy(next);
    try {
      localStorage.setItem("ngapal:heatmap-group", next);
    } catch {}
  }

  function handlePageSizeChange(next: 25 | 50 | 100) {
    setPageSize(next);
    try {
      localStorage.setItem("ngapal:heatmap-page-size", String(next));
    } catch {}
  }

  useEffect(() => {
    fetch(`/api/decks/${params.id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.deck) setDeck(data.deck);
      })
      .finally(() => setLoading(false));
  }, [params.id]);

  const tiles = useMemo<TileItem[]>(() => {
    if (!deck) return [];
    return deck.notes.map((note) => {
      const fields = parseFieldsJson(note.fieldsJson);
      const rawDefs = parseFieldDefsJson(note.noteType.fieldsJson);
      let defs = mergeNoteFieldDefs(rawDefs, fields);
      const template = parseDeckCardTemplate(
        note.deck.cardTemplateJson ?? deck.cardTemplateJson
      );
      defs = resolveNoteConfig(note.noteType, fields, template, parseNoteConfig(note.cardConfigJson)).fields;
      const roles = resolveStudyFieldRoles(
        {
          id: note.noteType.id,
          kind: note.noteType.kind ?? "kotoba",
          frontField: note.noteType.frontField,
          backField: note.noteType.backField,
          fieldsJson: note.noteType.fieldsJson,
        },
        fields,
        template, parseNoteConfig(note.cardConfigJson)
      );
      const front =
        fields[roles.frontField] ||
        Object.values(fields)[0] ||
        "(kosong)";
      const reading = roles.readingField ? (fields[roles.readingField] ?? "") : "";
      const meaning = fields[roles.meaningField] || fields.meaning || "";
      const setsuzoku = roles.setsuzokuField
        ? (fields[roles.setsuzokuField] ?? "")
        : "";
      const card = note.cards[0];
      const reps = card?.reps ?? 0;
      const state = card?.state ?? 0;
      const scheduledDays = card?.scheduledDays ?? 0;
      // Fallback score estimate if masteryScore hasn't been populated yet
      const rawScore =
        card?.masteryScore && card.masteryScore > 0
          ? card.masteryScore
          : state === 2
            ? Math.min(100, 45 + scheduledDays * 3)
            : reps > 0
              ? 20
              : 0;
      const level = computeMasteryLevel(rawScore, state, reps);

      return {
        id: note.id,
        front,
        reading,
        meaning,
        setsuzoku,
        fields,
        fieldDefs: defs,
        frontField: roles.frontField,
        backField: roles.meaningField,
        readingField: roles.readingField,
        setsuzokuField: roles.setsuzokuField,
        noteTypeName: note.noteType.name,
        deckId: note.deck.id,
        deckName: note.deck.name,
        score: rawScore,
        level,
        reps,
        lapses: card?.lapses ?? 0,
        scheduledDays,
        state,
      };
    });
  }, [deck]);

  const filteredTiles = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    return tiles.filter((t) => {
      if (subdeckFilter !== "all" && t.deckId !== subdeckFilter) return false;
      if (tierFilter === "dim" && t.level > 1) return false;
      if (tierFilter === "mid" && t.level !== 2) return false;
      if (tierFilter === "bright" && t.level < 3) return false;
      if (q && !matchesSearchQuery(q, t.front, t.reading, t.meaning, t.deckName)) {
        return false;
      }
      return true;
    });
  }, [debouncedQuery, subdeckFilter, tierFilter, tiles]);

  const tierCounts = useMemo(() => {
    let dim = 0;
    let mid = 0;
    let bright = 0;
    for (const t of tiles) {
      if (t.level <= 1) dim++;
      else if (t.level === 2) mid++;
      else bright++;
    }
    return { dim, mid, bright };
  }, [tiles]);

  const totalPages = Math.max(1, Math.ceil(filteredTiles.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageStart = safePage * pageSize;
  const pagedTiles = useMemo(
    () => filteredTiles.slice(pageStart, pageStart + pageSize),
    [filteredTiles, pageStart, pageSize]
  );

  const groupedSections = useMemo(() => {
    if (groupBy === "none") {
      return [{ key: "all", label: "", items: pagedTiles }];
    }

    const groups = new Map<string, { key: string; label: string; order: number; items: TileItem[] }>();
    for (const tile of pagedTiles) {
      let key = "";
      let label = "";
      let order = 0;

      if (groupBy === "tier") {
        if (tile.level <= 1) {
          key = "tier-dim";
          label = "Belum Dikuasai (0–29%)";
          order = 0;
        } else if (tile.level === 2) {
          key = "tier-mid";
          label = "Sedang Dipelajari (30–59%)";
          order = 1;
        } else if (tile.level === 3) {
          key = "tier-near";
          label = "Hampir Dikuasai (60–84%)";
          order = 2;
        } else {
          key = "tier-bright";
          label = "Sudah Dikuasai (85–100%)";
          order = 3;
        }
      } else if (groupBy === "state") {
        if (tile.state === 3) {
          key = "state-3";
          label = "Relearning";
          order = 0;
        } else if (tile.state === 1) {
          key = "state-1";
          label = "Belajar";
          order = 1;
        } else if (tile.state === 0) {
          key = "state-0";
          label = "Baru";
          order = 2;
        } else {
          key = "state-2";
          label = "Review";
          order = 3;
        }
      } else {
        key = `sub-${tile.deckId}`;
        label = tile.deckName;
        order = 0;
      }

      const existing = groups.get(key);
      if (existing) {
        existing.items.push(tile);
      } else {
        groups.set(key, { key, label, order, items: [tile] });
      }
    }

    const arr = Array.from(groups.values());
    if (groupBy === "subdeck") {
      arr.sort((a, b) => a.label.localeCompare(b.label, "id"));
    } else {
      arr.sort((a, b) => a.order - b.order);
    }
    return arr;
  }, [groupBy, pagedTiles]);

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-[var(--muted)]">
        Memuat Kotoba Heatmap...
      </div>
    );
  }

  if (!deck) {
    return (
      <div className="py-12 text-center space-y-3">
        <p className="text-sm text-[var(--muted)]">Deck tidak ditemukan.</p>
        <Link href="/" className="text-xs text-[var(--accent)] hover:underline">
          ← Kembali ke Daftar Deck
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-36 md:pb-24">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Link
            href={`/decks/${deck.id}`}
            className="inline-flex items-center gap-1 text-xs font-medium text-stone-700 hover:text-stone-950 dark:text-stone-200 dark:hover:text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Kembali ke {deck.name}
          </Link>
          <div className="flex items-center gap-2">
            <Grid2x2 className="w-5 h-5 text-emerald-400" />
            <h1 className="font-editorial text-xl sm:text-2xl font-bold tracking-tight">
              Kotoba Heatmap — {deck.name}
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-[var(--muted)]">
            Pantau status penguasaan setiap kata: semakin <strong>hijau</strong>{" "}
            menandakan kata sudah <strong>dikuasai</strong>, sedangkan{" "}
            <strong>abu-abu</strong> berarti <strong>belum dikuasai</strong>.
          </p>
        </div>

        <Link
          href={`/study/${deck.id}?mode=fsrs`}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold transition-colors"
        >
          <GraduationCap className="w-4 h-4" />
          Mulai Review
        </Link>
      </div>

      {/* Legend + Summary */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="text-[var(--muted)] font-medium">Belum Dikuasai</span>
          <div className="flex items-center gap-1.5">
            {[0, 1, 2, 3, 4].map((lvl) => (
              <span
                key={lvl}
                title={
                  lvl === 0
                    ? "Belum Dikuasai · Baru (0%)"
                    : lvl === 1
                      ? "Belum Dikuasai · Lemah (1-29%)"
                      : lvl === 2
                        ? "Sedang Dipelajari (30-59%)"
                        : lvl === 3
                          ? "Hampir Dikuasai (60-84%)"
                          : "Sudah Dikuasai (85-100%)"
                }
                className={`w-5 h-5 rounded-md border ${getTileStyle(
                  lvl as 0 | 1 | 2 | 3 | 4,
                  false
                )}`}
              />
            ))}
          </div>
          <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
            Sudah Dikuasai
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums text-[var(--muted)]">
          <span>
            Belum Dikuasai:{" "}
            <strong className="text-[var(--foreground)]">{tierCounts.dim}</strong>
          </span>
          <span>·</span>
          <span>
            Sedang Dipelajari:{" "}
            <strong className="text-emerald-600 dark:text-emerald-300">
              {tierCounts.mid}
            </strong>
          </span>
          <span>·</span>
          <span>
            Sudah Dikuasai:{" "}
            <strong className="text-emerald-600 dark:text-emerald-400">
              {tierCounts.bright}
            </strong>
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          {(deck.subdecks?.length ?? 0) > 0 && (
            <div className="w-44">
              <ModernSelect
                hideEmptyOption
                value={subdeckFilter}
                onChange={setSubdeckFilter}
                options={[
                  { value: "all", label: "Semua Subdeck" },
                  ...(deck.subdecks ?? []).map((s) => ({
                    value: s.id,
                    label: s.name,
                  })),
                ]}
              />
            </div>
          )}

          <div className="w-52">
            <ModernSelect
              hideEmptyOption
              value={tierFilter}
              onChange={setTierFilter}
              options={[
                { value: "all", label: `Semua (${tiles.length})` },
                { value: "dim", label: `Belum Dikuasai (${tierCounts.dim})` },
                { value: "mid", label: `Sedang Dipelajari (${tierCounts.mid})` },
                { value: "bright", label: `Sudah Dikuasai (${tierCounts.bright})` },
              ]}
            />
          </div>

          <div className="w-48">
            <ModernSelect
              hideEmptyOption
              icon={<Layers className="w-3.5 h-3.5 text-stone-400 shrink-0" />}
              value={groupBy}
              onChange={(v) => handleGroupChange(v as HeatmapGroupBy)}
              options={[
                { value: "none", label: "Grup: Tanpa Grup" },
                { value: "tier", label: "Grup: Penguasaan" },
                { value: "state", label: "Grup: Status FSRS" },
                ...((deck.subdecks?.length ?? 0) > 0
                  ? [{ value: "subdeck", label: "Grup: Subdeck" }]
                  : []),
              ]}
            />
          </div>
        </div>

        <div className="relative sm:w-64">
          <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari kata atau arti..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>
      </div>

      {/* Heatmap + Split Preview Layout */}
      {filteredTiles.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border)] p-10 text-center text-sm text-[var(--muted)]">
          Tidak ada kartu yang cocok dengan filter.
        </div>
      ) : (
        <div
          className={
            selectedTile
              ? "flex flex-col lg:flex-row gap-5 items-start"
              : ""
          }
        >
          {/* Heatmap Grid (Full grid when idle, 1-column/row scrollable on left when selected) */}
          <div
            className={
              selectedTile
                ? "w-full lg:w-[280px] xl:w-[320px] shrink-0 flex flex-row lg:flex-col gap-3 overflow-x-auto lg:overflow-y-auto lg:max-h-[calc(100vh-220px)] p-1.5 lg:p-2"
                : "space-y-5"
            }
          >
            {groupedSections.map((section) => (
              <div
                key={section.key}
                className={
                  selectedTile
                    ? "flex flex-row lg:flex-col gap-2 shrink-0"
                    : "space-y-2.5"
                }
              >
                {section.label && !selectedTile && (
                  <div className="flex items-center justify-between gap-2 px-1">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                      {section.label}
                    </h3>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 tabular-nums">
                      {section.items.length}
                    </span>
                  </div>
                )}
                <div
                  className={
                    selectedTile
                      ? "flex flex-row lg:flex-col gap-2"
                      : "grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5"
                  }
                >
                  {section.items.map((tile) => {
                    const isSelected = selectedTile?.id === tile.id;
                    return (
                      <button
                        key={tile.id}
                        type="button"
                        onClick={() =>
                          setSelectedTile((prev) =>
                            prev?.id === tile.id ? null : tile
                          )
                        }
                        className={`rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer flex flex-col justify-between gap-1.5 ${
                          selectedTile
                            ? "shrink-0 w-[165px] lg:w-full min-h-[64px]"
                            : "min-h-[72px]"
                        } ${getTileStyle(tile.level, isSelected)}`}
                        title={`${tile.front} — Penguasaan ${tile.score}%`}
                      >
                        <div className="font-editorial text-sm leading-snug line-clamp-2">
                          {tile.front.replace(/\[[^\]]+\]/g, "")}
                        </div>
                        <div className="flex items-center justify-between text-[10px] opacity-80 tabular-nums">
                          <span className="truncate max-w-[70%]">{tile.deckName}</span>
                          <span className="font-mono">{tile.score}%</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Right: Full Learn-Mode Style Preview */}
          {selectedTile && (() => {
            const fields = selectedTile.fields;
            const posText = formatPartOfSpeech(fields.partOfSpeech);
            const stateMeta =
              selectedTile.state === 0
                ? {
                    label: "Baru",
                    cls: "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
                  }
                : selectedTile.state === 1
                  ? {
                      label: "Belajar",
                      cls: "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
                    }
                  : selectedTile.state === 3
                    ? {
                        label: "Relearning",
                        cls: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
                      }
                    : {
                        label: "Review",
                        cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
                      };

            const extraDefs = selectedTile.fieldDefs.filter(
              (d) =>
                d.key !== selectedTile.frontField &&
                d.key !== selectedTile.backField &&
                d.key !== selectedTile.readingField &&
                d.key !== "jlptLevel" &&
                d.key !== "partOfSpeech" &&
                d.key !== selectedTile.setsuzokuField &&
                fields[d.key]?.trim()
            );

            return (
              <div className="flex-1 min-w-0 w-full lg:sticky lg:top-6 rounded-2xl bg-white dark:bg-[#18181B] border border-stone-200/90 dark:border-stone-800 p-5 sm:p-7 shadow-xs space-y-5">
                {/* Top Metadata & Actions */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span
                      className={`px-2 py-0.5 rounded-full font-semibold ${stateMeta.cls}`}
                    >
                      {stateMeta.label}
                    </span>
                    {fields.jlptLevel && (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-semibold">
                        {fields.jlptLevel}
                      </span>
                    )}
                    {posText && (
                      <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-medium">
                        {posText}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400">
                      {selectedTile.deckName}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleSpeak(selectedTile.front, "Kotoba")}
                      title="Putar pelafalan Jepang"
                      aria-label="Putar pelafalan Jepang"
                      className={`inline-flex items-center justify-center w-9 h-9 rounded-xl border transition-colors ${
                        isSpeakingText(selectedTile.front)
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                      }`}
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedTile(null)}
                      title="Tutup preview"
                      aria-label="Tutup preview"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Big Expression & Reading */}
                <div className="text-center py-2 space-y-2">
                  <div className="text-4xl sm:text-5xl font-bold tracking-wide text-stone-900 dark:text-stone-50">
                    <FuriganaText text={selectedTile.front} mode="show" />
                  </div>
                  {selectedTile.reading && (
                    <p className="text-lg sm:text-xl font-medium text-amber-600 dark:text-amber-400">
                      {selectedTile.reading}
                    </p>
                  )}
                </div>

                {/* Meaning, Setsuzoku & Extra Fields */}
                <div className="pt-4 border-t border-stone-100 dark:border-stone-800 space-y-3">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                      Arti
                    </div>
                    <div className="text-lg sm:text-xl font-semibold text-stone-900 dark:text-stone-50">
                      <MeaningText
                        text={selectedTile.meaning}
                        furiganaMode="show"
                      />
                    </div>
                  </div>

                  {selectedTile.setsuzoku && (() => {
                    const patterns = selectedTile.setsuzoku
                      .split(/\n+/)
                      .map((l) =>
                        l
                          .trim()
                          .replace(/^(?:[①②③④⑤⑥⑦⑧⑨⑩]|\d+[.)]|[-*•])\s*/, "")
                      )
                      .filter(Boolean);
                    return (
                      <div className="rounded-xl border border-stone-200 dark:border-stone-800 border-l-4 border-l-indigo-500 bg-stone-50/80 dark:bg-stone-900/60 px-4 py-3 space-y-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Setsuzoku · Pola Koneksi</span>
                        </div>
                        <div className="space-y-2">
                          {patterns.map((pattern, pIdx) => (
                            <div
                              key={pIdx}
                              className="flex items-start gap-2.5"
                            >
                              <span className="shrink-0 mt-0.5 w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 text-[11px] font-bold flex items-center justify-center tabular-nums">
                                {pIdx + 1}
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5 text-sm sm:text-base font-medium text-stone-900 dark:text-stone-100">
                                {pattern.split(/\s*\+\s*/).map((part, idx, arr) => (
                                  <React.Fragment key={idx}>
                                    <span className="px-2.5 py-0.5 rounded-lg bg-white dark:bg-[#18181B] border border-stone-200/80 dark:border-stone-700/80 shadow-2xs">
                                      {part.trim()}
                                    </span>
                                    {idx < arr.length - 1 && (
                                      <span className="text-xs font-bold text-indigo-500 dark:text-indigo-400">
                                        +
                                      </span>
                                    )}
                                  </React.Fragment>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {extraDefs.map((d) => {
                    const rawVal = fields[d.key] ?? "";
                    const isExampleField =
                      d.key.toLowerCase().includes("example") ||
                      d.key.toLowerCase().includes("context") ||
                      d.key.toLowerCase().includes("kalimat");

                    const exampleBlocks = isExampleField
                      ? rawVal
                          .replace(/\s*([①②③④⑤⑥⑦⑧⑨⑩])/g, "\n\n$1")
                          .split(/\n{2,}/)
                          .map((b) =>
                            b
                              .trim()
                              .replace(/^(?:[①②③④⑤⑥⑦⑧⑨⑩]|\d+[.)])\s*/, "")
                          )
                          .filter(Boolean)
                      : [];

                    return (
                      <div
                        key={d.key}
                        className="rounded-xl bg-stone-50 dark:bg-stone-900/60 border border-stone-200/70 dark:border-stone-800 px-4 py-3 space-y-2"
                      >
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                          {d.label}
                        </div>
                        {isExampleField && exampleBlocks.length > 0 ? (
                          <div className="space-y-3">
                            {exampleBlocks.map((block, bIdx) => (
                              <div
                                key={bIdx}
                                className="flex items-start gap-3 text-base sm:text-lg text-stone-900 dark:text-stone-100 leading-relaxed"
                              >
                                <span className="shrink-0 mt-1 w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 text-xs font-bold flex items-center justify-center tabular-nums">
                                  {bIdx + 1}
                                </span>
                                <div className="min-w-0 flex-1 whitespace-pre-wrap">
                                  <FuriganaText text={block} mode="show" />
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-base sm:text-lg text-stone-900 dark:text-stone-100 whitespace-pre-wrap leading-relaxed">
                            <FuriganaText text={rawVal} mode="show" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* FSRS Stats Strip */}
                <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex flex-wrap items-center gap-3 text-xs text-stone-500 dark:text-stone-400 tabular-nums">
                  <span>
                    Penguasaan:{" "}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {selectedTile.score}%
                    </strong>
                  </span>
                  <span>·</span>
                  <span>Review: {selectedTile.reps}x</span>
                  <span>·</span>
                  <span>Salah: {selectedTile.lapses}x</span>
                  <span>·</span>
                  <span>Interval: {selectedTile.scheduledDays} hari</span>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Fixed Floating Pagination Footer (Default 50/page with Prev/Next + Jump) */}
      {filteredTiles.length > 0 && (
        <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-3xl rounded-2xl bg-white/95 dark:bg-[#18181B]/95 backdrop-blur-md border border-stone-200 dark:border-stone-700 shadow-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
          <div className="text-[var(--muted)] tabular-nums">
            Menampilkan{" "}
            <strong className="text-[var(--foreground)]">
              {pageStart + 1}–{Math.min(pageStart + pageSize, filteredTiles.length)}
            </strong>{" "}
            dari{" "}
            <strong className="text-[var(--foreground)]">
              {filteredTiles.length}
            </strong>{" "}
            kata
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-stone-100 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700">
              {([25, 50, 100] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => handlePageSizeChange(sz)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold tabular-nums transition-colors ${
                    pageSize === sz
                      ? "bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 shadow-xs"
                      : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 0}
                onClick={() => {
                  const next = Math.max(0, safePage - 1);
                  setPage(next);
                  setPageInput(String(next + 1));
                }}
                aria-label="Halaman sebelumnya"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-35 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = Number(pageInput);
                  if (!Number.isFinite(parsed) || parsed < 1) {
                    setPageInput(String(safePage + 1));
                    return;
                  }
                  const clamped = Math.min(totalPages, Math.max(1, Math.round(parsed)));
                  setPage(clamped - 1);
                  setPageInput(String(clamped));
                }}
                className="inline-flex items-center gap-1.5"
              >
                <input
                  type="text"
                  inputMode="numeric"
                  value={pageInput}
                  onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ""))}
                  aria-label="Nomor halaman"
                  className="w-11 text-center py-1 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] text-stone-900 dark:text-stone-100 font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
                <span className="text-[var(--muted)] tabular-nums">
                  / {totalPages}
                </span>
              </form>

              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() => {
                  const next = Math.min(totalPages - 1, safePage + 1);
                  setPage(next);
                  setPageInput(String(next + 1));
                }}
                aria-label="Halaman berikutnya"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#18181B] text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-zinc-800 disabled:opacity-35 transition-colors"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
