import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PROCESS_STOP_GRACE_MS } from "./serverProcess.js";

/**
 * When Cocoon is killed or crashes, its server lives on and keeps gigabytes that nobody uses: two of
 * them left no room for a third (25 December 2026). Each server is written down, and the next start ends it.
 */
interface Left {
  pid: number;
  port: number;
  model: string;
  /** The Cocoon that started it. */
  owner: number;
}

const fileIn = (stateDir: string): string => path.join(stateDir, "engine-running.json");

function read(stateDir: string): Left | null {
  try {
    const { pid, port, model, owner } = JSON.parse(fs.readFileSync(fileIn(stateDir), "utf8")) as Left;
    // To the system, 0, 1 and what is under them mean a whole group of programs, never one server.
    return [pid, port, owner].every(Number.isInteger) && pid > 1 && typeof model === "string" ? { pid, port, model, owner } : null;
  } catch {
    return null;
  }
}

function isAlive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** A number of process can be given again: the port must still answer with the same model. */
async function isStillOurs({ port, model }: Left): Promise<boolean> {
  try {
    const answer = await fetch(`http://127.0.0.1:${port}/props`, { redirect: "error", signal: AbortSignal.timeout(2_000) });
    return ((await answer.json()) as { model_path?: unknown }).model_path === model;
  } catch {
    return false;
  }
}

export function writeDown(stateDir: string | undefined, server: Omit<Left, "owner">): void {
  if (!stateDir) return;
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(fileIn(stateDir), JSON.stringify({ ...server, owner: process.pid } satisfies Left), { mode: 0o600 });
  } catch {
    // Without the note the server works as well: only its end after a crash is lost.
  }
}

/** The server ended: its note goes, unless another server has written its own since. */
export function strikeOut(stateDir: string | undefined, pid: number | undefined): void {
  if (stateDir && read(stateDir)?.pid === pid) fs.rmSync(fileIn(stateDir), { force: true });
}

/** Ends the server that a Cocoon now dead left running. One that still has its Cocoon is left alone. */
export async function endLeftServer(stateDir: string | undefined): Promise<void> {
  const left = stateDir ? read(stateDir) : null;
  if (!left || isAlive(left.owner) || !isAlive(left.pid) || !(await isStillOurs(left))) return;
  try {
    process.kill(left.pid, "SIGTERM");
    for (const deadline = Date.now() + PROCESS_STOP_GRACE_MS; isAlive(left.pid) && Date.now() < deadline; ) await delay(50);
    if (isAlive(left.pid)) process.kill(left.pid, "SIGKILL");
  } catch {
    // It ended by itself in between.
  }
}
