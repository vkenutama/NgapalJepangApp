import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { createClient, type InValue } from "@libsql/client";

const TABLE_ORDER = [
  "AppSettings",
  "NoteType",
  "Deck",
  "Note",
  "Card",
  "ReviewLog",
  "InboxItem",
  "ImmersionItem",
] as const;

const BATCH_SIZE = 200;

function makeIdempotentDdl(sql: string): string {
  return sql
    .replace(/^CREATE TABLE "/i, 'CREATE TABLE IF NOT EXISTS "')
    .replace(/^CREATE UNIQUE INDEX "/i, 'CREATE UNIQUE INDEX IF NOT EXISTS "')
    .replace(/^CREATE INDEX "/i, 'CREATE INDEX IF NOT EXISTS "');
}

function sortDecksTopologically(
  rows: Record<string, InValue>[]
): Record<string, InValue>[] {
  const byId = new Map<string, Record<string, InValue>>();
  for (const row of rows) {
    byId.set(String(row.id), row);
  }

  const visited = new Set<string>();
  const sorted: Record<string, InValue>[] = [];

  function visit(row: Record<string, InValue>) {
    const id = String(row.id);
    if (visited.has(id)) return;
    const parentId = row.parentId ? String(row.parentId) : null;
    if (parentId && byId.has(parentId)) {
      visit(byId.get(parentId)!);
    }
    visited.add(id);
    sorted.push(row);
  }

  for (const row of rows) {
    visit(row);
  }
  return sorted;
}

async function main() {
  const isDryRun = process.argv.includes("--dry-run");
  const localDbPath = path.resolve(process.cwd(), "prisma", "dev.db");

  if (!fs.existsSync(localDbPath)) {
    throw new Error(`Database lokal tidak ditemukan di: ${localDbPath}`);
  }

  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  const tursoAuthToken = process.env.TURSO_AUTH_TOKEN?.trim();

  if (!isDryRun && (!tursoUrl || !tursoAuthToken)) {
    throw new Error(
      "TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN harus diisi di .env sebelum menjalankan migrasi."
    );
  }

  const localClient = createClient({
    url: `file:${localDbPath}`,
  });

  console.log(`Membaca schema & data dari ${localDbPath}...`);

  const schemaRes = await localClient.execute(
    `SELECT type, name, sql FROM sqlite_master
     WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
     ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name`
  );

  const ddlStatements = schemaRes.rows
    .map((r) => String(r.sql))
    .map(makeIdempotentDdl);

  console.log(`Ditemukan ${ddlStatements.length} statement DDL (tabel & indeks).`);

  const tableCounts = new Map<string, number>();
  for (const table of TABLE_ORDER) {
    const countRes = await localClient.execute(`SELECT COUNT(*) AS cnt FROM "${table}"`);
    const cnt = Number(countRes.rows[0]?.cnt ?? 0);
    tableCounts.set(table, cnt);
    console.log(`  - ${table}: ${cnt} baris`);
  }

  if (isDryRun) {
    console.log("\n[Dry Run] Pembacaan prisma/dev.db berhasil. Tidak ada data yang dikirim ke Turso.");
    localClient.close();
    return;
  }

  const tursoClient = createClient({
    url: tursoUrl!,
    authToken: tursoAuthToken!,
  });

  console.log(`\nMenerapkan schema ke Turso (${tursoUrl})...`);
  for (const stmt of ddlStatements) {
    await tursoClient.execute(stmt);
  }

  // CREATE TABLE IF NOT EXISTS cannot upgrade an existing remote Note table.
  const noteColumns = await tursoClient.execute('PRAGMA table_info("Note")');
  if (!noteColumns.rows.some(column => column.name === "cardConfigJson")) {
    await tursoClient.execute('ALTER TABLE "Note" ADD COLUMN "cardConfigJson" TEXT');
  }

  console.log("Memigrasikan data per tabel...");
  for (const table of TABLE_ORDER) {
    const res = await localClient.execute(`SELECT * FROM "${table}"`);
    if (res.rows.length === 0) {
      console.log(`  - ${table}: 0 baris (lewati)`);
      continue;
    }

    const columns = res.columns;
    let rows: Record<string, InValue>[] = res.rows.map((row) => {
      const obj: Record<string, InValue> = {};
      for (const col of columns) {
        obj[col] = row[col] as InValue;
      }
      return obj;
    });

    if (table === "Deck") {
      rows = sortDecksTopologically(rows);
    }

    const colList = columns.map((c) => `"${c}"`).join(", ");
    const placeholders = columns.map(() => "?").join(", ");
    const insertSql = `INSERT OR IGNORE INTO "${table}" (${colList}) VALUES (${placeholders})`;

    let migrated = 0;
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const chunk = rows.slice(i, i + BATCH_SIZE);
      await tursoClient.batch(
        chunk.map((row) => ({
          sql: insertSql,
          args: columns.map((col) => row[col]),
        })),
        "write"
      );
      migrated += chunk.length;
    }

    const remoteCountRes = await tursoClient.execute(`SELECT COUNT(*) AS cnt FROM "${table}"`);
    const remoteCnt = Number(remoteCountRes.rows[0]?.cnt ?? 0);
    console.log(
      `  - ${table}: dikirim ${migrated} baris (total di Turso sekarang: ${remoteCnt})`
    );
  }

  localClient.close();
  tursoClient.close();
  console.log("\nMigrasi ke Turso selesai!");
}

main().catch((err) => {
  console.error("Migrasi gagal:", err);
  process.exit(1);
});
