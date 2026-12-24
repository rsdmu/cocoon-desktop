/** Prints the words of the interface as JSON, `{area: {en, fr}}`: the journeys name controls as a person reads them. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const folder = path.join(root, "packages/desktop/src/renderer/i18n");
const files = fs.readdirSync(folder).filter((name) => name.endsWith(".ts") && name !== "index.ts");

/** The dictionaries need no store: only their hooks do. */
const withoutStore = {
  name: "without-store",
  setup(builder) {
    builder.onResolve({ filter: /client\/store/ }, () => ({ path: "store", namespace: "none" }));
    builder.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export const useLocale = () => 'en';" }));
  },
};

const { outputFiles } = await build({
  stdin: {
    contents: files.map((name) => `export * from "./${name.replace(/\.ts$/, ".js")}";`).join("\n"),
    resolveDir: folder,
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  loader: { ".css": "empty" },
  logLevel: "error",
  plugins: [withoutStore],
});
const all = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
const areas = Object.entries(all).filter(([, value]) => value && typeof value === "object" && "en" in value && "fr" in value);
process.stdout.write(JSON.stringify(Object.fromEntries(areas.map(([name, value]) => [name.replace(/Words$/, ""), value]))));
