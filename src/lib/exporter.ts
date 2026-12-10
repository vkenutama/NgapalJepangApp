import crypto from "node:crypto";
import path from "node:path";
import JSZip from "jszip";
import initSqlJs from "sql.js";
import { parseFieldDefsJson, type FieldDef } from "@/lib/types";
import { parseNoteConfig } from "./card-config";

export interface ExportDeckInput {
  id: string;
  name: string;
  description: string | null;
  parentId: string | null;
}

export interface ExportNoteTypeInput {
  id: string;
  name: string;
  kind: string;
  fieldsJson: string;
  frontField: string;
  backField: string;
}

export interface ExportCardInput {
  direction: string;
  state: number;
  reps: number;
  lapses: number;
  scheduledDays: number;
  due: Date;
  suspended: boolean;
}

export interface ExportNoteInput {
  id: string;
  deckId: string;
  noteTypeId: string;
  fieldsJson: string;
  tags: string;
  cardConfigJson?: string | null;
  createdAt: Date;
  updatedAt: Date;
  cards: ExportCardInput[];
}

export function buildDeckPathMap(
  decks: ExportDeckInput[],
): Map<string, string> {
  const byId = new Map(decks.map((d) => [d.id, d]));
  const cache = new Map<string, string>();

  function resolve(id: string, seen = new Set<string>()): string {
    const cached = cache.get(id);
    if (cached) return cached;
    const deck = byId.get(id);
    if (!deck) return "Default";
    const safeName = deck.name.replace(/::/g, " - ").trim() || "Deck";
    if (!deck.parentId || seen.has(id)) {
      cache.set(id, safeName);
      return safeName;
    }
    seen.add(id);
    const parentPath = resolve(deck.parentId, seen);
    const full = `${parentPath}::${safeName}`;
    cache.set(id, full);
    return full;
  }

  for (const d of decks) {
    resolve(d.id);
  }
  return cache;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Convert app text (with optional furigana `漢字[かんじ]` and newlines)
 * into clean Anki HTML.
 */
export function formatFieldForAnkiHtml(raw: string): string {
  const escaped = escapeHtml(raw ?? "");
  const withRuby = escaped.replace(
    /([^\s\[\]]+)\[([^\[\]]+)\]/g,
    "<ruby>$1<rt>$2</rt></ruby>",
  );
  return withRuby.replace(/\r\n|\r|\n/g, "<br>");
}

function computeAnkiChecksum(firstFieldPlain: string): number {
  const hex = crypto
    .createHash("sha1")
    .update(firstFieldPlain, "utf8")
    .digest("hex")
    .slice(0, 8);
  return parseInt(hex, 16);
}

function parseNoteFields(fieldsJson: string): Record<string, string> {
  try {
    const parsed = JSON.parse(fieldsJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {
    // ignore malformed json
  }
  return {};
}

function escapeCsvField(val: string): string {
  if (/[\t"\n\r]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

/** Export every stored value, including custom, hidden and archived fields.
 * APKG/TXT remain interchange formats, rather than a full app backup.
 */
function exportValues(note: ExportNoteInput): Record<string, string> {
  const values = parseNoteFields(note.fieldsJson);
  for (const [i, item] of (
    parseNoteConfig(note.cardConfigJson).archive ?? []
  ).entries()) {
    values[`archive_${i}_${item.key}`] = item.value;
  }
  return values;
}
function exportDefs(
  type: ExportNoteTypeInput,
  notes: ExportNoteInput[],
): FieldDef[] {
  const defs = new Map(
    parseFieldDefsJson(type.fieldsJson).map((f) => [f.key, f]),
  );
  for (const note of notes) {
    if (note.noteTypeId !== type.id) continue;
    const config = parseNoteConfig(note.cardConfigJson);
    for (const f of config.fields ?? [])
      if (!defs.has(f.key)) defs.set(f.key, f);
    for (const key of Object.keys(exportValues(note)))
      if (!defs.has(key)) defs.set(key, { key, label: key, type: "textarea" });
    for (const [i, item] of (config.archive ?? []).entries()) {
      const key = `archive_${i}_${item.key}`;
      defs.set(key, {
        key,
        label: `Arsip ${i + 1}: ${item.label}`,
        type: "textarea",
      });
    }
  }
  return [...defs.values()];
}

export function buildAnkiTxt(params: {
  decks: ExportDeckInput[];
  noteTypes: ExportNoteTypeInput[];
  notes: ExportNoteInput[];
}): string {
  const { decks, noteTypes, notes } = params;
  const deckPathMap = buildDeckPathMap(decks);

  // Determine max field count across included note types
  let maxFields = 2;
  const ntFieldsMap = new Map<string, FieldDef[]>();
  for (const nt of noteTypes) {
    const defs = exportDefs(nt, notes);
    ntFieldsMap.set(nt.id, defs);
    if (defs.length > maxFields) maxFields = defs.length;
  }

  const tagsColumn = 1 + maxFields + 1;
  const lines: string[] = [
    "#separator:tab",
    "#html:true",
    "#deck column:1",
    `#tags column:${tagsColumn}`,
  ];

  for (const note of notes) {
    const deckPath = deckPathMap.get(note.deckId) ?? "Default";
    const defs = ntFieldsMap.get(note.noteTypeId) ?? [];
    const parsed = exportValues(note);

    const fieldCells: string[] = [];
    for (let i = 0; i < maxFields; i++) {
      const def = defs[i];
      const rawVal = def ? String(parsed[def.key] ?? "") : "";
      fieldCells.push(formatFieldForAnkiHtml(rawVal));
    }

    const tagsSpace = note.tags
      .split(",")
      .map((t) => t.trim().replace(/\s+/g, "_"))
      .filter(Boolean)
      .join(" ");

    const row = [deckPath, ...fieldCells, tagsSpace].map(escapeCsvField);
    lines.push(row.join("\t"));
  }

  return "\uFEFF" + lines.join("\n");
}

export async function buildApkgBuffer(params: {
  decks: ExportDeckInput[];
  allDecksForPath?: ExportDeckInput[];
  noteTypes: ExportNoteTypeInput[];
  notes: ExportNoteInput[];
}): Promise<Buffer> {
  const { decks, allDecksForPath, noteTypes, notes } = params;
  const deckPathMap = buildDeckPathMap(allDecksForPath ?? decks);

  const SQL = await initSqlJs({
    locateFile: (file) =>
      path.join(process.cwd(), "node_modules", "sql.js", "dist", file),
  });

  const db = new SQL.Database();
  try {
    db.run(`
      CREATE TABLE col (
        id integer primary key,
        crt integer not null,
        mod integer not null,
        scm integer not null,
        ver integer not null,
        dty integer not null,
        usn integer not null,
        ls integer not null,
        conf text not null,
        models text not null,
        decks text not null,
        dconf text not null,
        tags text not null
      );
      CREATE TABLE notes (
        id integer primary key,
        guid text not null,
        mid integer not null,
        mod integer not null,
        usn integer not null,
        tags text not null,
        flds text not null,
        sfld text not null,
        csum integer not null,
        flags integer not null,
        data text not null
      );
      CREATE TABLE cards (
        id integer primary key,
        nid integer not null,
        did integer not null,
        ord integer not null,
        mod integer not null,
        usn integer not null,
        type integer not null,
        queue integer not null,
        due integer not null,
        ivl integer not null,
        factor integer not null,
        reps integer not null,
        lapses integer not null,
        left integer not null,
        odue integer not null,
        odid integer not null,
        flags integer not null,
        data text not null
      );
      CREATE TABLE revlog (
        id integer primary key,
        cid integer not null,
        usn integer not null,
        ease integer not null,
        ivl integer not null,
        lastIvl integer not null,
        factor integer not null,
        time integer not null,
        type integer not null
      );
      CREATE TABLE graves (
        usn integer not null,
        oid integer not null,
        type integer not null
      );
    `);

    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const crtDayStartSec = nowSec - (nowSec % 86400);

    // Assign numeric Anki IDs for decks (1 reserved for Default)
    const ankiDecks: Record<string, Record<string, unknown>> = {
      "1": {
        id: 1,
        mod: nowSec,
        name: "Default",
        usn: 0,
        lrnToday: [0, 0],
        revToday: [0, 0],
        newToday: [0, 0],
        timeToday: [0, 0],
        collapsed: false,
        browserCollapsed: false,
        desc: "",
        dyn: 0,
        conf: 1,
        extendNew: 10,
        extendRev: 50,
      },
    };

    const deckNumIdMap = new Map<string, number>();
    let nextDeckNumId = nowMs;
    for (const d of decks) {
      const numId = nextDeckNumId++;
      deckNumIdMap.set(d.id, numId);
      ankiDecks[String(numId)] = {
        id: numId,
        mod: nowSec,
        name: deckPathMap.get(d.id) ?? d.name,
        usn: -1,
        lrnToday: [0, 0],
        revToday: [0, 0],
        newToday: [0, 0],
        timeToday: [0, 0],
        collapsed: false,
        browserCollapsed: false,
        desc: d.description ?? "",
        dyn: 0,
        conf: 1,
        extendNew: 10,
        extendRev: 50,
      };
    }

    const firstDeckNumId =
      decks.length > 0 ? (deckNumIdMap.get(decks[0].id) ?? 1) : 1;

    // Assign numeric Anki Model IDs for noteTypes
    const ankiModels: Record<string, Record<string, unknown>> = {};
    const modelNumIdMap = new Map<string, number>();
    const modelFieldsMap = new Map<string, FieldDef[]>();
    let nextModelNumId = nowMs + 10000;

    for (const nt of noteTypes) {
      const mid = nextModelNumId++;
      modelNumIdMap.set(nt.id, mid);
      const defs = exportDefs(nt, notes);
      const safeDefs: FieldDef[] =
        defs.length > 0
          ? defs
          : [
              { key: "front", label: "Front", type: "text" },
              { key: "back", label: "Back", type: "text" },
            ];
      modelFieldsMap.set(nt.id, safeDefs);

      const frontDef =
        safeDefs.find((f) => f.key === nt.frontField) ?? safeDefs[0];
      const backDef =
        safeDefs.find((f) => f.key === nt.backField) ??
        safeDefs[1] ??
        safeDefs[0];

      const extraFieldsHtml = safeDefs
        .filter((f) => f.key !== frontDef.key && f.key !== backDef.key)
        .map(
          (f) =>
            `{{#${f.label}}}<div class="extra"><b>${escapeHtml(f.label)}:</b> {{${f.label}}}</div>{{/${f.label}}}`,
        )
        .join("\n");

      const forwardQfmt = `{{${frontDef.label}}}`;
      const forwardAfmt = `{{FrontSide}}<hr id=answer><div class="back">{{${backDef.label}}}</div>${extraFieldsHtml}`;
      const reverseQfmt = `{{${backDef.label}}}`;
      const reverseAfmt = `{{FrontSide}}<hr id=answer><div class="back">{{${frontDef.label}}}</div>${extraFieldsHtml}`;

      const hasReverse = notes.some(
        (n) =>
          n.noteTypeId === nt.id &&
          n.cards.some((c) => c.direction === "reverse"),
      );

      const tmpls = [
        {
          name: "Forward",
          ord: 0,
          qfmt: forwardQfmt,
          afmt: forwardAfmt,
          bqfmt: "",
          bafmt: "",
          did: null,
          bfont: "",
          bsize: 0,
        },
      ];

      if (hasReverse) {
        tmpls.push({
          name: "Reverse",
          ord: 1,
          qfmt: reverseQfmt,
          afmt: reverseAfmt,
          bqfmt: "",
          bafmt: "",
          did: null,
          bfont: "",
          bsize: 0,
        });
      }

      ankiModels[String(mid)] = {
        id: mid,
        name: nt.name,
        type: 0,
        mod: nowSec,
        usn: -1,
        sortf: 0,
        did: firstDeckNumId,
        tmpls,
        flds: safeDefs.map((f, idx) => ({
          name: f.label,
          ord: idx,
          sticky: false,
          rtl: false,
          font: "Arial",
          size: 20,
          media: [],
        })),
        css: `.card {
  font-family: "Hiragino Kaku Gothic Pro", "Yu Gothic", Arial, sans-serif;
  font-size: 20px;
  text-align: center;
  color: #1c1917;
  background-color: #ffffff;
  line-height: 1.6;
}
.back { margin-top: 8px; }
.extra { margin-top: 10px; font-size: 15px; color: #57534e; }
ruby rt { font-size: 0.6em; color: #78716c; }`,
        latexPre:
          "\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n",
        latexPost: "\\end{document}",
        tags: [],
        vers: [],
      };
    }

    const firstModelId =
      noteTypes.length > 0
        ? (modelNumIdMap.get(noteTypes[0].id) ?? nowMs)
        : nowMs;

    const conf = {
      activeDecks: [firstDeckNumId],
      curDeck: firstDeckNumId,
      newSpread: 0,
      collapseTime: 1200,
      timeLim: 0,
      estTimes: true,
      dueCounts: true,
      curModel: String(firstModelId),
      nextPos: notes.length + 1,
      sortType: "noteFld",
      sortBackwards: false,
      addToCur: true,
    };

    const dconf = {
      "1": {
        id: 1,
        mod: 0,
        name: "Default",
        usn: 0,
        maxTaken: 60,
        autoplay: true,
        timer: 0,
        replayq: true,
        new: {
          bury: false,
          delays: [1, 10],
          initialFactor: 2500,
          ints: [1, 4, 7],
          order: 1,
          perDay: 20,
        },
        rev: {
          bury: false,
          ease4: 1.3,
          fuzz: 0.05,
          ivlFct: 1,
          maxIvl: 36500,
          minSpace: 1,
          perDay: 200,
        },
        lapse: {
          delays: [10],
          leechAction: 0,
          leechFails: 8,
          minInt: 1,
          mult: 0,
        },
      },
    };

    db.run(`INSERT INTO col VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
      1,
      crtDayStartSec,
      nowMs,
      nowMs,
      11,
      0,
      0,
      0,
      JSON.stringify(conf),
      JSON.stringify(ankiModels),
      JSON.stringify(ankiDecks),
      JSON.stringify(dconf),
      "{}",
    ]);

    const insertNoteStmt = db.prepare(
      `INSERT INTO notes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertCardStmt = db.prepare(
      `INSERT INTO cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    let nextNoteNumId = nowMs + 20000;
    let nextCardNumId = nowMs + 500000;
    let newCardPos = 1;

    for (const note of notes) {
      const nid = nextNoteNumId++;
      const mid = modelNumIdMap.get(note.noteTypeId) ?? firstModelId;
      const did = deckNumIdMap.get(note.deckId) ?? 1;
      const defs = modelFieldsMap.get(note.noteTypeId) ?? [];
      const parsed = exportValues(note);

      const fieldValues = defs.map((def) =>
        formatFieldForAnkiHtml(String(parsed[def.key] ?? "")),
      );
      const sfld = defs.length > 0 ? String(parsed[defs[0].key] ?? "") : "";
      const flds = fieldValues.join("\u001f");
      const csum = computeAnkiChecksum(sfld);

      const tagList = note.tags
        .split(",")
        .map((t) => t.trim().replace(/\s+/g, "_"))
        .filter(Boolean);
      const tagsStr = tagList.length > 0 ? ` ${tagList.join(" ")} ` : "";
      const guid = crypto
        .createHash("md5")
        .update(note.id)
        .digest("base64url")
        .slice(0, 10);

      insertNoteStmt.run([
        nid,
        guid,
        mid,
        Math.floor(note.updatedAt.getTime() / 1000),
        -1,
        tagsStr,
        flds,
        sfld,
        csum,
        0,
        "",
      ]);

      const cardsToExport =
        note.cards.length > 0
          ? note.cards
          : [
              {
                direction: "forward",
                state: 0,
                reps: 0,
                lapses: 0,
                scheduledDays: 0,
                due: new Date(),
                suspended: false,
              },
            ];

      for (const card of cardsToExport) {
        const cid = nextCardNumId++;
        const ord = card.direction === "reverse" ? 1 : 0;
        const type = Math.min(Math.max(card.state, 0), 3);
        const queue = card.suspended ? -1 : type;

        let due = newCardPos++;
        if (type === 2) {
          // Days since collection creation
          due = Math.max(
            0,
            Math.floor((card.due.getTime() / 1000 - crtDayStartSec) / 86400),
          );
        } else if (type === 1 || type === 3) {
          due = Math.floor(card.due.getTime() / 1000);
        }

        insertCardStmt.run([
          cid,
          nid,
          did,
          ord,
          nowSec,
          -1,
          type,
          queue,
          due,
          card.scheduledDays,
          2500,
          card.reps,
          card.lapses,
          0,
          0,
          0,
          0,
          "",
        ]);
      }
    }

    insertNoteStmt.free();
    insertCardStmt.free();

    const sqliteBytes = db.export();
    const zip = new JSZip();
    zip.file("collection.anki2", sqliteBytes);
    zip.file("media", "{}");

    return await zip.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
    });
  } finally {
    db.close();
  }
}
