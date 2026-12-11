import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const generated = new URL("../src/generated/prisma/", import.meta.url);

function readSchema(url) {
  // Prisma aligns columns when saving the generated schema. Preserve spaces
  // inside quoted strings, where they can affect defaults and mappings.
  return readFileSync(url, "utf8")
    .replace(/"(?:\\.|[^"\\])*"|\s+/g, (part) => part.startsWith('"') ? part : " ")
    .trim();
}

function canReuseWindowsClient() {
  if (process.platform !== "win32") return false;

  try {
    return (
      existsSync(new URL("query_engine-windows.dll.node", generated)) &&
      require("../src/generated/prisma").Prisma.prismaVersion.client ===
        require("@prisma/client/package.json").version &&
      readSchema(new URL("schema.prisma", generated)) ===
        readSchema(new URL("../prisma/schema.prisma", import.meta.url))
    );
  } catch {
    return false;
  }
}

if (canReuseWindowsClient()) {
  console.log("Prisma Client is up to date. Skipping generation.");
} else {
  const cli = require.resolve("prisma/build/index.js");
  const result = spawnSync(process.execPath, [cli, "generate"], { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
