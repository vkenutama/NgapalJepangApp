import { PrismaClient } from "@/generated/prisma";
import { PrismaLibSQL } from "@prisma/adapter-libsql";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { upgradeCardConfigSchema } from "./schema-upgrades";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaCardConfigV2: PrismaClient | undefined;
  prismaPragmasApplied: boolean | undefined;
};

function getDatabaseConfig(): { url: string; authToken?: string } | null {
  let url =
    process.env.TURSO_DATABASE_URL?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    "";

  if (!url) return null;

  if (url.startsWith("file:")) {
    const configuredPath = url.slice("file:".length);
    if (!isAbsolute(configuredPath)) {
      // Prisma resolves SQLite paths relative to prisma/schema.prisma. The
      // libSQL client resolves them from cwd, so preserve Prisma's behavior.
      const relativePath = configuredPath.replace(/^[.][\\/]/, "");
      const absolutePath = relativePath.startsWith(`prisma${process.platform === "win32" ? "\\" : "/"}`)
        ? resolve(process.cwd(), relativePath)
        : resolve(process.cwd(), "prisma", relativePath);
      url = pathToFileURL(absolutePath).href;
    }
  }

  return {
    url,
    authToken:
      url.startsWith("libsql://") || url.startsWith("https://")
        ? process.env.TURSO_AUTH_TOKEN?.trim() || undefined
        : undefined,
  };
}

function createPrismaClient(): PrismaClient {
  const log: ("error" | "warn")[] =
    process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"];

  const database = getDatabaseConfig();
  if (!database) throw new Error("DATABASE_URL is not configured");

  // Use the driver adapter for both local SQLite files and remote libSQL.
  // Generate Prisma Client with its engine enabled; --no-engine output cannot
  // be constructed with the adapter option.
  const adapter = new PrismaLibSQL(database);
  return new PrismaClient({ adapter, log });
}

function createUpgradedClient(): PrismaClient {
  const base = createPrismaClient();
  let ready: Promise<void> | undefined;
  const ensureReady = () =>
    (ready ??= upgradeCardConfigSchema(base).catch((error) => {
      ready = undefined;
      throw error;
    }));
  return base.$extends({
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          await ensureReady();
          return query(args);
        },
      },
    },
  }) as unknown as PrismaClient;
}
export const prisma =
  globalForPrisma.prismaCardConfigV2 ?? createUpgradedClient();

const databaseConfig = getDatabaseConfig();
const isLocalSqlite = databaseConfig?.url.startsWith("file:") ?? false;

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
  globalForPrisma.prismaCardConfigV2 = prisma;
}
