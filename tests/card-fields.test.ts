import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execSync } from "node:child_process";
import { PrismaClient } from "../src/generated/prisma";
import { resolveNoteConfig, validateFieldConfig } from "../src/lib/card-config";
import {
  resolveCardFieldGroups,
  resolveStudyFieldRoles,
} from "../src/lib/deck-field-layout";
import { BUILTIN_BUNPOU_FIELDS, BUILTIN_KOTOBA_FIELDS } from "../src/lib/types";
import { conversionPlan } from "../src/lib/note-conversion";
import { upgradeCardConfigSchema } from "../src/lib/schema-upgrades";
import { buildAnkiTxt, buildApkgBuffer } from "../src/lib/exporter";
import JSZip from "jszip";
import initSqlJs from "sql.js";

const bunpou = {
  id: "bunpou",
  name: "Bunpou",
  kind: "bunpou",
  fieldsJson: JSON.stringify(BUILTIN_BUNPOU_FIELDS),
  frontField: "pattern",
  backField: "meaning",
  updatedAt: new Date("2026-01-01"),
};
const kotoba = {
  id: "kotoba",
  name: "Kotoba",
  kind: "kotoba",
  fieldsJson: JSON.stringify(BUILTIN_KOTOBA_FIELDS),
  frontField: "word",
  backField: "meaning",
  updatedAt: new Date("2026-01-01"),
};

test("deck profiles, note overrides, empty fields, order and recoverable removal", () => {
  const template = {
    version: 2 as const,
    profiles: {
      bunpou: {
        fields: [{ key: "memo", label: "Mnemonic", type: "textarea" as const }],
        order: ["memo", "pattern", "meaning"],
        removed: ["setsuzoku"],
        fieldLayout: { memo: "front" as const },
      },
    },
  };
  const fields = {
    pattern: "〜ながら",
    meaning: "sambil",
    memo: "",
    setsuzoku: "辞書形",
  };
  const result = resolveNoteConfig(bunpou, fields, template);
  assert.equal(result.fields[0].key, "memo");
  assert(result.fields.some((f) => f.key === "memo"));
  assert(!result.fields.some((f) => f.key === "setsuzoku"));
  assert.equal(fields.setsuzoku, "辞書形");
  const restored = resolveNoteConfig(bunpou, fields, template, {
    restored: ["setsuzoku"],
  });
  assert(restored.fields.some((f) => f.key === "setsuzoku"));
  const changedDeck = {
    ...template,
    profiles: {
      bunpou: {
        ...template.profiles.bunpou,
        removed: ["setsuzoku", "examples"],
      },
    },
  };
  const inherited = resolveNoteConfig(bunpou, fields, changedDeck, {
    removed: ["jlptLevel"],
    restored: ["setsuzoku"],
    fields: [{ key: "memo", label: "Memo pribadi", type: "textarea" }],
  });
  assert(!inherited.fields.some((f) => f.key === "examples"));
  assert(!inherited.fields.some((f) => f.key === "jlptLevel"));
  assert(inherited.fields.some((f) => f.key === "setsuzoku"));
  const kotobaResult = resolveNoteConfig(kotoba, {}, template);
  assert(!kotobaResult.fields.some((f) => f.key === "memo"));
  const roles = resolveStudyFieldRoles(bunpou, fields, template, {
    roles: { frontField: "memo" },
  });
  assert.equal(roles.frontField, "memo");
  const groups = resolveCardFieldGroups(
    [],
    { ...fields, memo: "ingat" },
    "pattern",
    "meaning",
    undefined,
    undefined,
    { type: bunpou, template },
  );
  assert.equal(groups.frontDefs[0].key, "memo");
  assert(!groups.backDefs.some((f) => f.key === "setsuzoku"));
  assert(
    validateFieldConfig({
      fields: [
        { key: "x", label: "A", type: "text" },
        { key: "x", label: "B", type: "text" },
      ],
    }),
  );
});

test("conversion preserves unmatched fields and resolves target conflicts without overwriting resolution", () => {
  const note = {
    id: "n",
    fieldsJson: JSON.stringify({
      pattern: "〜ながら",
      word: "既存",
      meaning: "sambil",
      setsuzoku: "辞書形",
    }),
    cardConfigJson: null,
    updatedAt: new Date(),
    noteTypeId: bunpou.id,
    noteType: bunpou,
    deck: { cardTemplateJson: null },
  };
  const preview = conversionPlan(note, kotoba);
  assert.equal(preview.conflicts.length, 1);
  const commit = conversionPlan(
    note,
    kotoba,
    {},
    { [preview.conflicts[0].id]: "source" },
  );
  assert.equal(commit.fields.word, "〜ながら");
  assert.equal(commit.fields.meaning, "sambil");
  assert(commit.preview.front.some((field) => field.key === "word"));
  assert(commit.preview.back.some((field) => field.key === "meaning"));
  assert(!commit.preview.back.some((field) => field.key === "setsuzoku"));
  assert(
    commit.config.archive?.some((a) => a.key === "word" && a.value === "既存"),
  );
  assert(commit.config.archive?.some((a) => a.key === "setsuzoku"));
  assert(commit.config.removed?.includes("pattern"));
  assert.equal(note.noteTypeId, "bunpou");
  const unmapped = conversionPlan(note, kotoba, { bunpou: { meaning: "" } });
  assert(!unmapped.fields.meaning);
  assert(unmapped.errors.some((error) => error.includes("Arti")));
  assert(
    unmapped.config.archive?.some(
      (item) => item.key === "meaning" && item.value === "sambil",
    ),
  );
});

test("TXT and APKG retain custom, hidden and archived values", async () => {
  const note = {
    id: "n",
    deckId: "d",
    noteTypeId: "bunpou",
    fieldsJson: JSON.stringify({
      pattern: "〜ながら",
      meaning: "sambil",
      custom: "CUSTOM_PAYLOAD",
    }),
    cardConfigJson: JSON.stringify({
      archive: [
        {
          key: "old",
          label: "Isi lama",
          value: "ARCHIVE_PAYLOAD",
          sourceType: "Bunpou",
        },
      ],
    }),
    tags: "",
    createdAt: new Date(),
    updatedAt: new Date(),
    cards: [],
  };
  const params = {
    decks: [{ id: "d", name: "Test", description: null, parentId: null }],
    noteTypes: [bunpou],
    notes: [note],
  };
  const txt = buildAnkiTxt(params);
  assert(txt.includes("CUSTOM_PAYLOAD"));
  assert(txt.includes("ARCHIVE_PAYLOAD"));
  const buffer = await buildApkgBuffer(params);
  const zip = await JSZip.loadAsync(buffer);
  const bytes = await zip.file("collection.anki2")!.async("uint8array");
  const SQL = await initSqlJs({
    locateFile: (file) =>
      path.join(process.cwd(), "node_modules/sql.js/dist", file),
  });
  const db = new SQL.Database(bytes);
  const rows = db.exec("SELECT flds FROM notes");
  assert(String(rows[0].values[0][0]).includes("CUSTOM_PAYLOAD"));
  assert(String(rows[0].values[0][0]).includes("ARCHIVE_PAYLOAD"));
  db.close();
});

test("legacy schema upgrades and atomic conversion preserve IDs, directions, schedules and review logs", async () => {
  const directory = mkdtempSync(
    path.join(tmpdir(), "ngapal-card-config-test-"),
  );
  process.env.DATABASE_URL = `file:${path.join(directory, "fixture.db").replaceAll("\\", "/")}`;
  process.env.TURSO_DATABASE_URL = "";
  let db: PrismaClient | undefined;
  try {
    const sql = execSync(
      "npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script",
      {
        cwd: process.cwd(),
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      },
    ).toString();
    const SQL = await initSqlJs({
      locateFile: (file) =>
        path.join(process.cwd(), "node_modules/sql.js/dist", file),
    });
    const fixture = new SQL.Database();
    fixture.run(sql);
    writeFileSync(path.join(directory, "fixture.db"), fixture.export());
    fixture.close();
    const raw = new PrismaClient();
    await raw.$executeRawUnsafe(
      'ALTER TABLE "Note" DROP COLUMN "cardConfigJson"',
    );
    await upgradeCardConfigSchema(raw);
    await upgradeCardConfigSchema(raw);
    const columns = await raw.$queryRawUnsafe<{ name: string }[]>(
      'PRAGMA table_info("Note")',
    );
    assert(columns.some((c) => c.name === "cardConfigJson"));
    await raw.$disconnect();
    const imported = await import("../src/lib/prisma");
    db = imported.prisma;
    await db.noteType.createMany({ data: [bunpou, kotoba] });
    await db.deck.create({ data: { id: "d", name: "Fixture" } });
    for (const [id, word] of [
      ["a", ""],
      ["b", "既存"],
    ]) {
      await db.note.create({
        data: {
          id,
          deckId: "d",
          noteTypeId: "bunpou",
          fieldsJson: JSON.stringify({
            pattern: "〜ながら",
            meaning: "sambil",
            ...(word ? { word } : {}),
            setsuzoku: "辞書形",
          }),
        },
      });
      for (const direction of ["forward", "reverse"])
        await db.card.create({
          data: {
            id: `${id}-${direction}`,
            noteId: id,
            deckId: "d",
            direction,
            state: 2,
            due: new Date("2027-01-01"),
            stability: 12,
            reps: 7,
          },
        });
    }
    await db.reviewLog.create({
      data: {
        id: "log",
        cardId: "a-forward",
        rating: 3,
        stateBefore: 2,
        stabilityBefore: 10,
        difficultyBefore: 4,
      },
    });
    const before = await db.card.findMany({ orderBy: { id: "asc" } });
    const { POST } = await import("../src/app/api/notes/convert/route");
    const { NextRequest } = await import("next/server");
    const request = (body: unknown) =>
      POST(
        new NextRequest("http://localhost/api/notes/convert", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
    const base = { noteIds: ["a", "b"], targetTypeId: "kotoba" };
    const preview = await (await request(base)).json();
    assert(preview.blocked);
    const failed = await request({ ...base, commit: true });
    assert.equal(failed.status, 409);
    assert.equal(await db.note.count({ where: { noteTypeId: "kotoba" } }), 0);
    const conflict = preview.plans.find((p: { id: string }) => p.id === "b")
      .conflicts[0];
    const resolutions = { [conflict.id]: "source" };
    const ready = await (await request({ ...base, resolutions })).json();
    assert(!ready.blocked);
    const versions = Object.fromEntries(
      ready.plans.map((p: { id: string; version: string }) => [
        p.id,
        p.version,
      ]),
    );
    await db.note.update({ where: { id: "a" }, data: { tags: "changed" } });
    const stale = await request({
      ...base,
      resolutions,
      versions,
      commit: true,
    });
    assert.equal(stale.status, 409);
    assert.equal(await db.note.count({ where: { noteTypeId: "kotoba" } }), 0);
    const fresh = await (await request({ ...base, resolutions })).json();
    const saved = await request({
      ...base,
      resolutions,
      versions: Object.fromEntries(
        fresh.plans.map((p: { id: string; version: string }) => [
          p.id,
          p.version,
        ]),
      ),
      commit: true,
    });
    assert.equal(saved.status, 200);
    assert((await saved.json()).committed);
    assert.equal(await db.note.count({ where: { noteTypeId: "kotoba" } }), 2);
    assert.deepEqual(
      await db.card.findMany({ orderBy: { id: "asc" } }),
      before,
    );
    assert.equal(await db.reviewLog.count(), 1);
    const converted = await db.note.findUniqueOrThrow({ where: { id: "b" } });
    assert.equal(JSON.parse(converted.fieldsJson).word, "〜ながら");
    const deckFields = await import("../src/app/api/decks/[id]/fields/route");
    const context = { params: Promise.resolve({ id: "d" }) };
    const settings = await (
      await deckFields.GET(
        new NextRequest("http://localhost/api/decks/d/fields"),
        context,
      )
    ).json();
    assert.equal(
      settings.types.find((t: { id: string }) => t.id === "kotoba").noteCount,
      2,
    );
    const template = {
      version: 2,
      profiles: {
        kotoba: {
          fields: [
            { key: "mnemonic", label: "Mnemonic baru", type: "textarea" },
          ],
          order: ["word", "mnemonic", "meaning"],
        },
      },
    };
    const saveSettings = await deckFields.PUT(
      new NextRequest("http://localhost/api/decks/d/fields", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template, expectedTemplate: null }),
      }),
      context,
    );
    assert.equal(saveSettings.status, 200);
    const staleSettings = await deckFields.PUT(
      new NextRequest("http://localhost/api/decks/d/fields", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template, expectedTemplate: null }),
      }),
      context,
    );
    assert.equal(staleSettings.status, 409);
    const { PATCH } = await import("../src/app/api/notes/[id]/route");
    const patch = (body: unknown) =>
      PATCH(
        new NextRequest("http://localhost/api/notes/b", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: "b" }) },
      );
    const custom = {
      fields: [
        { key: "empty_custom", label: "Field kosong tersimpan", type: "text" },
      ],
      removed: ["reading"],
    };
    assert.equal(
      (
        await patch({
          cardConfig: custom,
          expectedUpdatedAt: converted.updatedAt.toISOString(),
        })
      ).status,
      200,
    );
    const savedNote = await db.note.findUniqueOrThrow({ where: { id: "b" } });
    assert(
      resolveNoteConfig(
        kotoba,
        JSON.parse(savedNote.fieldsJson),
        template as Parameters<typeof resolveNoteConfig>[2],
        JSON.parse(savedNote.cardConfigJson!),
      ).fields.some((f) => f.key === "empty_custom"),
    );
    const invalid = await patch({
      cardConfig: { fieldLayout: { word: "hide" } },
    });
    assert.equal(invalid.status, 400);
    assert.equal((await patch({ cardConfig: null })).status, 200);
    const reset = await db.note.findUniqueOrThrow({ where: { id: "b" } });
    assert(JSON.parse(reset.cardConfigJson!).archive.length > 0);
    assert(!JSON.parse(reset.cardConfigJson!).fields);
    assert.deepEqual(
      await db.card.findMany({ orderBy: { id: "asc" } }),
      before,
    );
    assert.equal(
      (await db.noteType.findUniqueOrThrow({ where: { id: "kotoba" } }))
        .fieldsJson,
      kotoba.fieldsJson,
    );
    // Select-all uses the same filter as the paginated list, without a page limit.
    await db.deck.createMany({
      data: [
        { id: "child", name: "Child", parentId: "d" },
        { id: "outside", name: "Outside" },
      ],
    });
    await db.note.createMany({
      data: Array.from({ length: 55 }, (_, index) => ({
        id: `selection-${index}`,
        deckId: index % 2 ? "child" : "d",
        noteTypeId: "kotoba",
        fieldsJson: JSON.stringify({ word: `語${index}`, meaning: "arti" }),
        searchText: "selection fixture",
        starred: index % 3 === 0,
      })),
    });
    await db.note.create({
      data: {
        id: "outside-note",
        deckId: "outside",
        noteTypeId: "kotoba",
        fieldsJson: "{}",
        searchText: "selection fixture",
        starred: true,
      },
    });
    await db.card.createMany({
      data: Array.from({ length: 55 }, (_, index) => ({
        id: `selection-card-${index}`,
        noteId: `selection-${index}`,
        deckId: index % 2 ? "child" : "d",
        state: index % 2 === 0 ? 0 : 2,
      })),
    });
    const { GET: getDeck } = await import("../src/app/api/decks/[id]/route");
    const selectRequest = (query: string) =>
      getDeck(
        new NextRequest(`http://localhost/api/decks/d?${query}`),
        context,
      );
    const page = await (
      await selectRequest("page=1&pageSize=10&includeMeta=0&q=selection")
    ).json();
    assert.equal(page.notes.length, 10);
    assert.equal(page.totalFilteredNotes, 55);
    const selection = await (
      await selectRequest("selection=all&page=2&pageSize=10&q=selection")
    ).json();
    assert.equal(selection.noteIds.length, 55);
    assert.equal(selection.total, 55);
    assert(selection.noteIds.includes("selection-54"));
    assert(selection.noteIds.includes("selection-53"));
    assert(!selection.noteIds.includes("outside-note"));
    const starred = await (
      await selectRequest("selection=all&q=selection&state=starred")
    ).json();
    assert.equal(starred.total, 19);
    const newCards = await (
      await selectRequest("selection=all&q=selection&state=0")
    ).json();
    assert.equal(newCards.total, 28);
    const empty = await (
      await selectRequest("selection=all&q=no-match")
    ).json();
    assert.equal(empty.total, 0);
    const absent = await getDeck(
      new NextRequest("http://localhost/api/decks/missing?selection=all"),
      { params: Promise.resolve({ id: "missing" }) },
    );
    assert.equal(absent.status, 404);
  } finally {
    await db?.$disconnect();
    if (directory.startsWith(path.join(tmpdir(), "ngapal-card-config-test-")))
      rmSync(directory, { recursive: true, force: true });
  }
});
