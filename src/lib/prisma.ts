import { PrismaClient } from "@prisma/client";
import { PrismaLibSQL } from "@prisma/adapter-libsql";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaPragmasApplied: boolean | undefined;
};

function getTursoConfig(): { url: string; authToken?: string } | null {
  const url =
    process.env.TURSO_DATABASE_URL?.trim() ||
    (process.env.DATABASE_URL?.trim().startsWith("libsql://") ||
    process.env.DATABASE_URL?.trim().startsWith("https://")
      ? process.env.DATABASE_URL.trim()
      : "");

  if (!url) return null;

  return {
    url,
    authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined,
  };
}

function createPrismaClient(): PrismaClient {
  const log: ("error" | "warn")[] =
    process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"];

  const turso = getTursoConfig();
  if (turso) {
    const adapter = new PrismaLibSQL(turso);
    return new PrismaClient({ adapter, log });
  }

  return new PrismaClient({ log });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

const isLocalSqlite = !getTursoConfig();

if (isLocalSqlite && !globalForPrisma.prismaPragmasApplied) {
  globalForPrisma.prismaPragmasApplied = true;
  void (async () => {
    try {
      await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
      await prisma.$queryRawUnsafe("PRAGMA synchronous = NORMAL;");
      await prisma.$queryRawUnsafe("PRAGMA temp_store = MEMORY;");
      await prisma.$queryRawUnsafe("PRAGMA cache_size = -16000;");
    } catch {
      globalForPrisma.prismaPragmasApplied = false;
    }
  })();
}

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
