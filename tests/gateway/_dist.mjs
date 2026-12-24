// Loads a compiled module: `await load("gateway/vault.js")` from @cocoon/gateway,
// `await load("services/compose.js")` from the desktop's main process.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const HOMES = { gateway: "packages/gateway/dist", main: "packages/desktop/dist/main" };

export function load(name) {
  const file = name.startsWith("gateway/") ? path.join(HOMES.gateway, name.slice("gateway/".length)) : path.join(HOMES.main, name);
  return import(pathToFileURL(path.join(repoRoot, file)).href);
}
