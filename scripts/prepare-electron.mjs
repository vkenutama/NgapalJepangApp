import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

function run(cmd, extraEnv = {}) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, {
    cwd: rootDir,
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
  });
}

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true, force: true });
}

async function main() {
  console.log("=== Preparing Ngapal Jepang for Electron Packaging ===");

  // 1. Ensure Prisma Client is generated (skip if already present to avoid Windows DLL lock)
  const generatedClientDir = path.join(rootDir, "src", "generated", "prisma");
  const prismaClientEntry = path.join(generatedClientDir, "index.js");
  const generatedPrismaClient = fs.existsSync(prismaClientEntry)
    ? fs.readFileSync(prismaClientEntry, "utf8")
    : "";
  const generatedPrismaSchema = fs.existsSync(path.join(generatedClientDir, "schema.prisma"))
    ? fs.readFileSync(path.join(generatedClientDir, "schema.prisma"), "utf8")
    : "";
  if (
    !generatedPrismaClient.includes('"engineType": "library"') ||
    !generatedPrismaSchema.includes("cardConfigJson")
  ) {
    run("npx prisma generate");
  } else {
    console.log("\n> Prisma Client already generated, skipping prisma generate.");
  }

  // 2. Build Next.js standalone (override .env secrets so they are never baked into distributable builds)
  run("npm run build", {
    APP_PASSWORD: "",
    AUTH_SECRET: "",
    GEMINI_API_KEY: "",
  });

  const standaloneDir = path.join(rootDir, ".next", "standalone");
  if (!fs.existsSync(path.join(standaloneDir, "server.js"))) {
    throw new Error("Next.js standalone output (.next/standalone/server.js) tidak ditemukan.");
  }

  // 3. Remove any dev/personal folders that Next.js file tracing may have copied into standalone
  for (const unwanted of [".cache", "data", "dist-electron", ".env", "build-resources"]) {
    const target = path.join(standaloneDir, unwanted);
    if (fs.existsSync(target)) {
      fs.rmSync(target, { recursive: true, force: true });
    }
  }

  // 4. Copy static & public assets into standalone
  console.log("\n> Copying .next/static and public into .next/standalone...");
  copyDir(
    path.join(rootDir, ".next", "static"),
    path.join(standaloneDir, ".next", "static")
  );
  copyDir(
    path.join(rootDir, "public"),
    path.join(standaloneDir, "public")
  );

  // 4. Ensure sql.js dist (WASM) is present in standalone node_modules
  const sqlJsSrc = path.join(rootDir, "node_modules", "sql.js", "dist");
  const sqlJsDest = path.join(standaloneDir, "node_modules", "sql.js", "dist");
  if (fs.existsSync(sqlJsSrc)) {
    console.log("> Ensuring sql.js/dist in standalone node_modules...");
    copyDir(sqlJsSrc, sqlJsDest);
  }

  // 5. Ensure .prisma/client is present in standalone node_modules
  const dotPrismaSrc = path.join(rootDir, "node_modules", ".prisma", "client");
  const dotPrismaDest = path.join(standaloneDir, "node_modules", ".prisma", "client");
  if (fs.existsSync(dotPrismaSrc)) {
    console.log("> Ensuring .prisma/client in standalone node_modules...");
    copyDir(dotPrismaSrc, dotPrismaDest);
  }
  const generatedClientDest = path.join(standaloneDir, "src", "generated", "prisma");
  if (fs.existsSync(generatedClientDir)) {
    copyDir(generatedClientDir, generatedClientDest);
  }

  // 6. Generate clean template.db (schema + built-in defaults + sample starter decks)
  const buildResourcesDir = path.join(rootDir, "build-resources");
  fs.mkdirSync(buildResourcesDir, { recursive: true });

  const templateDbPath = path.join(buildResourcesDir, "template.db");
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    const p = `${templateDbPath}${suffix}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }

  const templateDbUrl = `file:${templateDbPath}`;
  console.log(`\n> Creating clean template database at ${templateDbPath}...`);
  run("npx prisma db push --skip-generate", { DATABASE_URL: templateDbUrl });
  run("npx tsx prisma/seed.ts", { DATABASE_URL: templateDbUrl });

  // Clean up any WAL/SHM sidecar files after seeding
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    const p = `${templateDbPath}${suffix}`;
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }

  console.log("\n=== Electron preparation complete! ===");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
