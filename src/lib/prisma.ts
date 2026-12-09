import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaPragmasApplied: boolean | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (!globalForPrisma.prismaPragmasApplied) {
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
