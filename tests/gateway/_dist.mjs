// Loads a compiled module: `await load("gateway/vault.js")` from @cocoon/gateway,
// `await load("services/compose.js")` from the desktop's main process.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const HOMES = { gateway: "packages/gateway/dist", main: "packages/desktop/dist/main" };

// Windows runners give a short temporary folder (RUNNER~1); Cocoon answers with real paths.
if (process.platform === "win32") process.env.TEMP = process.env.TMP = fs.realpathSync.native(os.tmpdir());

export function load(name) {
  const file = name.startsWith("gateway/") ? path.join(HOMES.gateway, name.slice("gateway/".length)) : path.join(HOMES.main, name);
  return import(pathToFileURL(path.join(repoRoot, file)).href);
}
