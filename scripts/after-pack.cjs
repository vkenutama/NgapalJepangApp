const fs = require("node:fs");
const path = require("node:path");

exports.default = async function afterPack(context) {
  const rootDir = path.resolve(__dirname, "..");
  const standaloneModulesSrc = path.join(rootDir, ".next", "standalone", "node_modules");
  const standaloneModulesDest = path.join(
    context.appOutDir,
    "resources",
    "standalone",
    "node_modules"
  );

  if (!fs.existsSync(standaloneModulesSrc)) {
    throw new Error(`Missing standalone node_modules at ${standaloneModulesSrc}`);
  }

  console.log(`  • afterPack: copying standalone node_modules -> ${standaloneModulesDest}`);
  fs.cpSync(standaloneModulesSrc, standaloneModulesDest, {
    recursive: true,
    force: true,
  });
};
