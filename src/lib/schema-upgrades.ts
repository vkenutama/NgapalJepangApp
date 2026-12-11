import type { PrismaClient } from "@/generated/prisma";

async function ensureColumn(
  db: PrismaClient,
  table: string,
  column: string,
  sqlType: string,
) {
  const columns = await db.$queryRawUnsafe<{ name: string }[]>(
    `PRAGMA table_info("${table}")`,
  );
  if (!columns.length) return; // A new database is created by prisma db push.
  if (!columns.some((c) => c.name === column)) {
    try {
      await db.$executeRawUnsafe(
        `ALTER TABLE "${table}" ADD COLUMN "${column}" ${sqlType}`,
      );
    } catch (error) {
      // Another server process may have performed the same additive migration.
      const current = await db.$queryRawUnsafe<{ name: string }[]>(
        `PRAGMA table_info("${table}")`,
      );
      if (!current.some((c) => c.name === column)) throw error;
    }
  }
}

/** Additive, idempotent upgrade shared by local SQLite and the libSQL adapter.
 * Existing Electron databases use this same server module on startup.
 */
export async function upgradeCardConfigSchema(db: PrismaClient) {
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "LanguagePracticeAttempt" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "cardId" TEXT NOT NULL REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "skill" TEXT NOT NULL, "outcome" TEXT NOT NULL, "createdMs" BIGINT NOT NULL
  )`);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "LanguagePracticeAttempt_cardId_skill_createdMs_idx"
    ON "LanguagePracticeAttempt" ("cardId", "skill", "createdMs")`);
  await ensureColumn(db, "Deck", "maximumInterval", "INTEGER");
  await ensureColumn(db, "Deck", "sortOrder", "INTEGER NOT NULL DEFAULT 0");
  // Older review logs stored DateTime as Unix milliseconds. Normalize them to
  // ISO strings so SQLite date range filters include those historical rows.
  await db.$executeRawUnsafe(`UPDATE "ReviewLog"
    SET "reviewedAt" = strftime('%Y-%m-%dT%H:%M:%fZ', "reviewedAt" / 1000.0, 'unixepoch')
    WHERE typeof("reviewedAt") = 'integer'`);
  await ensureColumn(db, "Note", "cardConfigJson", "TEXT");
  await ensureColumn(db, "Card", "skillStatsJson", "TEXT");
  await ensureColumn(db, "ReviewLog", "skillKey", "TEXT");
  await ensureColumn(db, "ReviewLog", "accuracyScore", "REAL");
  await ensureColumn(db, "ReviewLog", "isSessionRetry", "BOOLEAN NOT NULL DEFAULT 0");
  await ensureColumn(db, "ReviewLog", "scheduledDaysBefore", "REAL");
}
