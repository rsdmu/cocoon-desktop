import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveRuntimePaths, type RuntimePaths } from "../runtimePaths.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export interface GatewayPaths {
  runtime: RuntimePaths;
  rendererDir: string;
  pluginsDir: string;
  /** Holds `word/manifest.xml`, the model of the add-in's manifest. */
  assetsDir: string;
  /** What turns sound into words: the program, and the files it reads. */
  voiceManifest: string;
}

/** The resources folder of an installed Cocoon, started without its window: `<resources>/app/dist/main/serve.js`. */
export function findResources(): string | undefined {
  const folder = path.resolve(here, "../../../..");
  return ["examples", "plugins"].every((part) => fs.existsSync(path.join(folder, part))) ? folder : undefined;
}

/** The one place that knows where things are, in a checkout and once installed. */
export function resolveGatewayPaths(dataDir: string, resourcesPath?: string): GatewayPaths {
  const runtime = resolveRuntimePaths(dataDir, resourcesPath);
  const holding = (part: string, folders: string[]) => folders.find((folder) => fs.existsSync(path.join(folder, part))) ?? folders[0];
  const packaged = resourcesPath ? [resourcesPath] : [];
  const desktop = path.resolve(here, "../../..");
  return {
    runtime,
    rendererDir: path.join(desktop, "dist", "renderer"),
    pluginsDir: path.join(holding("plugins", [...packaged, runtime.cocoonRoot]), "plugins"),
    assetsDir: holding("word", [...packaged, path.join(desktop, "assets")]),
    voiceManifest: process.env.COCOON_VOICE_MANIFEST ?? path.join(path.dirname(runtime.manifestPath), "voice.v1.json"),
  };
}

/** Shown in the settings from the start; made and granted at the first save only (`grants.saveFolder`). */
export function defaultSaveFolder(ownDataDir: string | null): string {
  if (ownDataDir) return path.join(ownDataDir, "outputs");
  const documents = path.join(os.homedir(), "Documents");
  return path.join(fs.existsSync(documents) ? documents : os.homedir(), "Cocoon");
}

/** Where Cocoon in a browser keeps things. Apart from the window's folder: the window's key is wrapped by the system and cannot be read here. */
export function browserDataDir(): string {
  if (process.env.COCOON_DATA_DIR) return process.env.COCOON_DATA_DIR;
  const home = os.homedir();
  const base =
    process.platform === "darwin"
      ? path.join(home, "Library", "Application Support")
      : process.platform === "win32"
        ? (process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local"))
        : (process.env.XDG_DATA_HOME ?? path.join(home, ".local", "share"));
  return path.join(base, "Cocoon Browser");
}
