import initSqlJs from "sql.js";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { PracticeSet } from "../src/lib/language-practice";

// The adapter can hold the SQLite file open on Windows until its process exits.
if (!process.argv.includes("--fixture"))
  test("guided practice carries independent skill retries across sessions without rescheduling", async () => {
    const directory = mkdtempSync(
      path.join(tmpdir(), "ngapal-language-practice-"),
    );
    try {
      const env = {
        ...process.env,
        DATABASE_URL:
          "file:" + path.join(directory, "practice.db").replaceAll("\\", "/"),
        TURSO_DATABASE_URL: "",
      };
      const sql = execFileSync(
        process.execPath,
        [
          "node_modules/prisma/build/index.js",
          "migrate",
          "diff",
          "--from-empty",
          "--to-schema-datamodel",
          "prisma/schema.prisma",
          "--script",
        ],
        { env },
      ).toString();
      const SQL = await initSqlJs({
        locateFile: (file) => path.resolve("node_modules/sql.js/dist", file),
      });
      const sqlite = new SQL.Database();
      sqlite.run(sql);
      writeFileSync(path.join(directory, "practice.db"), sqlite.export());
      sqlite.close();
      execFileSync(
        process.execPath,
        ["--import", "tsx", __filename, "--fixture"],
        { env, stdio: "pipe" },
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
async function fixture() {
  const { prisma } = await import("../src/lib/prisma");
  const { ensureDefaults } = await import("../src/lib/ensure-defaults");
  const { GET, POST } = await import("../src/app/api/language-practice/route");
  const { kotobaType } = await ensureDefaults();
  const deck = await prisma.deck.create({ data: { name: "Test kelompok" } });
  const due = new Date("2030-01-01T00:00:00Z");
  for (const [id, word, reading, meaning] of [
    ["a", "入口", "いりぐち", "pintu masuk"],
    ["b", "出口", "でぐち", "pintu keluar"],
    ["c", "右", "みぎ", "kanan"],
    ["d", "左", "ひだり", "kiri"],
  ]) {
    await prisma.note.create({
      data: {
        id,
        deckId: deck.id,
        noteTypeId: kotobaType.id,
        fieldsJson: JSON.stringify({
          word,
          reading,
          meaning,
          contextSentence: "入口はここです。\nPintu masuk ada di sini.",
        }),
        cards: { create: { id, deckId: deck.id, due } },
      },
    });
  }
  const read = async (mode: string, extra = ""): Promise<PracticeSet> =>
    (
      await GET(
        new Request(
          "http://local/practice?deckId=" + deck.id + "&mode=" + mode + extra,
        ),
      )
    ).json();
  const save = async (skill: string, outcome: string, id = randomUUID()) => {
    const response = await POST(
      new Request("http://local/practice", {
        method: "POST",
        body: JSON.stringify({ id, cardId: "a", skill, outcome }),
      }),
    );
    assert.equal(response.status, 200);
  };
  const group = await read("guided");
  assert.equal(group.words.length, 3);
  assert.equal((await read("guided", "&after=" + group.next)).words.length, 1);
  assert.equal(new Set(group.tasks.map((t) => t.skill)).size, 7);
  assert.ok(
    group.tasks.some(
      (t) => t.skill === "listenMessage" && t.audio === "入口はここです。",
    ),
  );
  const token = randomUUID();
  await save("listenMessage", "assisted", token);
  await save("listenMessage", "assisted", token);
  for (const skill of ["writeSentence", "speakSentence", "readMessage"])
    await save(skill, "again");
  const first = await read("supplement");
  assert.equal(first.tasks.length, 3);
  assert.equal(first.tasks[0].skill, "listenMessage");
  assert.ok(
    (await read("weak")).tasks.some((t) => t.skill === "speakSentence"),
  );
  for (const t of first.tasks) await save(t.skill, "independent");
  assert.deepEqual(
    (await read("supplement")).tasks.map((t) => t.skill),
    ["readMessage"],
  );
  assert.equal(
    (
      await prisma.card.findUniqueOrThrow({ where: { id: "a" } })
    ).due.toISOString(),
    due.toISOString(),
  );
  assert.equal(await prisma.reviewLog.count(), 0);
  await prisma.$disconnect();
}
if (process.argv.includes("--fixture"))
  fixture().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
