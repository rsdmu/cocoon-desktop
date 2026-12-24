#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { compose } from "./services/compose.js";
import { createNodeHost, openInBrowser } from "./services/hostNode.js";
import { createFileKeeper } from "@cocoon/gateway";
import { findResources } from "./services/paths.js";

const STOP_AFTER_MS = 5000;

/** Apart from the window's folder: the window's key is wrapped by the system and cannot be read here. */
function defaultDataDir(): string {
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

function readVersion(): string {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../package.json");
  return (JSON.parse(fs.readFileSync(file, "utf-8")) as { version: string }).version;
}

function readPort(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`--port wants a number from 0 to 65535, not « ${value} ».`);
  return port;
}

async function serve(): Promise<void> {
  const { values } = parseArgs({
    options: {
      port: { type: "string" },
      data: { type: "string" },
      model: { type: "string", default: "local" },
      "no-open": { type: "boolean", default: false },
      "watch-parent": { type: "boolean", default: false },
    },
  });
  if (values.model !== "local" && values.model !== "scripted") throw new Error("--model is « local » or « scripted ».");

  const port = readPort(values.port);
  const dataDir = path.resolve(values.data ?? defaultDataDir());
  const cocoon = compose({
    dataDir,
    ownDataDir: Boolean(values.data ?? process.env.COCOON_DATA_DIR),
    resourcesPath: findResources(),
    host: createNodeHost(),
    keeper: createFileKeeper(dataDir),
    version: readVersion(),
    model: values.model,
    // A free port was asked for the page: the two others are free ones as well.
    ports: port === 0 ? { port, wordPort: 0, phonePort: 0 } : { port },
    client: { kind: "browser", name: "Cocoon" },
  });

  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(0), STOP_AFTER_MS).unref();
    void cocoon.dispose().finally(() => process.exit(0));
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  if (values["watch-parent"]) {
    const parent = process.ppid;
    setInterval(() => {
      if (process.ppid !== parent || !isAlive(parent)) stop();
    }, 1000).unref();
  }

  try {
    const { url } = await cocoon.start();
    process.stdout.write(`${JSON.stringify({ url })}\n`);
    if (!values["no-open"]) await openInBrowser(url).catch(() => undefined);
  } catch (error) {
    await cocoon.dispose();
    throw error;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

serve().catch((error: unknown) => {
  process.stderr.write(`Cocoon: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
