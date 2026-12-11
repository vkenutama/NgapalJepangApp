import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import initSqlJs from "sql.js";
import { importRowErrors } from "../src/lib/import-validation";
import { BUILTIN_KOTOBA_FIELDS } from "../src/lib/types";
import { parseDeckCardTemplate } from "../src/lib/deck-field-layout";

const type = { id: "test-kotoba", name: "Kotoba test", kind: "kotoba", fieldsJson: JSON.stringify(BUILTIN_KOTOBA_FIELDS), frontField: "word", backField: "meaning" };

test("each row requires a prompt and meaning, regardless of valid neighboring rows", () => {
  const rows = [{ word: "努力", meaning: "usaha" }, { word: "習慣", meaning: " " }];
  assert.deepEqual(importRowErrors(rows[0], type), []);
  assert(importRowErrors(rows[1], type).some((error) => error.includes("Arti")));
  assert.equal(importRowErrors({}, type).length, 2);
});

test("deck-only required fields and role overrides match effective card configuration", () => {
  const template = parseDeckCardTemplate(JSON.stringify({ version: 2, profiles: { [type.id]: {
    fields: [{ key: "translation", label: "Terjemahan deck", type: "text", required: true }],
    roles: { meaningField: "translation" }, removed: ["meaning"],
  } } }));
  assert.deepEqual(importRowErrors({ word: "努力", translation: "usaha" }, type, template), []);
  assert(importRowErrors({ word: "努力", meaning: "usaha" }, type, template).some((error) => error.includes("Terjemahan deck")));
});

test("malformed field payloads are rejected before resolving configuration", () => {
  for (const fields of [null, [], "text", { word: 123 }, JSON.parse('{"__proto__":"bad"}')]) {
    assert.deepEqual(importRowErrors(fields, type), ["Isi kolom harus berupa teks yang valid."]);
  }
});

test("import API rejects the whole invalid batch and saves valid data without changing shared types", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "ngapal-import-test-"));
  process.env.DATABASE_URL = `file:${path.join(directory, "fixture.db").replaceAll("\\", "/")}`;
  process.env.TURSO_DATABASE_URL = "";
  let db: import("../src/generated/prisma").PrismaClient | undefined;
  try {
    const sql = execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "diff", "--from-empty", "--to-schema-datamodel", "prisma/schema.prisma", "--script"], { env: process.env }).toString();
    const SQL = await initSqlJs({ locateFile: (file) => path.join(process.cwd(), "node_modules/sql.js/dist", file) });
    const fixture = new SQL.Database();
    fixture.run(sql);
    writeFileSync(path.join(directory, "fixture.db"), fixture.export());
    fixture.close();
    db = (await import("../src/lib/prisma")).prisma;
    await db.noteType.create({ data: type });
    await db.deck.create({ data: { id: "test-deck", name: "Import fixture" } });
    const { POST } = await import("../src/app/api/import/route");
    const { NextRequest } = await import("next/server");
    const request = (items: unknown[], deckId = "test-deck") => POST(new NextRequest("http://localhost/api/import", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deckId, noteTypeId: type.id, items }),
    }));
    const invalid = await request([{ fields: { word: "努力", meaning: "usaha" } }, { fields: { word: "習慣", meaning: "" } }]);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).rows[0].row, 2);
    assert.equal(await db.note.count(), 0);
    assert.equal((await request([{ fields: { word: 123, meaning: "bad" } }])).status, 400);
    assert.equal((await request([null])).status, 400);
    assert.equal((await request([{ fields: { word: "語", meaning: "kata" } }], "absent")).status, 400);
    const valid = await request([{ fields: { word: "努力", meaning: "usaha", custom: "retained" }, tags: "fixture" }]);
    assert.equal(valid.status, 200);
    assert.equal((await valid.json()).importedCount, 1);
    assert.equal(await db.note.count(), 1);
    assert.equal(await db.card.count(), 1);
    const saved = await db.note.findFirstOrThrow();
    assert.equal(JSON.parse(saved.fieldsJson).custom, "retained");
    assert.equal(saved.tags, "fixture");
    assert.equal((await db.noteType.findUniqueOrThrow({ where: { id: type.id } })).fieldsJson, type.fieldsJson);
    await db.deck.update({ where: { id: "test-deck" }, data: { cardTemplateJson: JSON.stringify({ version: 2, profiles: {
      [type.id]: { fields: [{ key: "source", label: "Sumber deck", type: "text", required: true }] },
    } }) } });
    const missingDeckField = await request([{ fields: { word: "語", meaning: "kata" } }]);
    assert.equal(missingDeckField.status, 400);
    assert((await missingDeckField.json()).rows[0].errors.some((error: string) => error.includes("Sumber deck")));
    assert.equal(await db.note.count(), 1);
    const { POST: preview } = await import("../src/app/api/import/preview/route");
    const form = new FormData();
    form.set("deckId", "test-deck");
    form.set("noteTypeId", type.id);
    form.set("text", "語\tご\tkata");
    const previewResult = await preview(new NextRequest("http://localhost/api/import/preview", { method: "POST", body: form }));
    assert.equal(previewResult.status, 200);
    assert((await previewResult.json()).fieldDefs.some((field: { key: string }) => field.key === "source"));
    const { GET: fields } = await import("../src/app/api/decks/[id]/fields/route");
    const lightweight = await fields(new NextRequest("http://localhost/api/decks/test-deck/fields?templateOnly=1"), { params: Promise.resolve({ id: "test-deck" }) });
    assert.equal(lightweight.status, 200);
    const config = await lightweight.json();
    assert(config.deck.cardTemplateJson.includes("Sumber deck"));
    assert.equal(config.types, undefined);
  } finally {
    await db?.$disconnect();
    const resolved = path.resolve(directory);
    if (resolved.startsWith(path.resolve(tmpdir()) + path.sep + "ngapal-import-test-")) rmSync(resolved, { recursive: true, force: true });
  }
});
