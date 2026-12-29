import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { GatewayError } from "@cocoon/gateway";
import type { Read } from "./dictation.js";

/** A program that turns sound into words, asked as OpenAI's is: `/health`, then `/v1/audio/transcriptions`. */
export interface Program {
  file: string;
  args: string[];
  /** The variable in which it reads the key it wants with each request. */
  keyName: string;
  /** Where it is written down, so that the next start ends one that a crash left. */
  stateDir: string;
  /** The file of the model, by which it is known again. */
  model: string;
}

const START_MS = 60_000;
const READ_MS = 60_000;
/** It keeps about a gigabyte: it goes when nobody has spoken for this long. */
const IDLE_MS = 2 * 60_000;

interface Server {
  url: string;
  key: string;
  end(): Promise<void>;
}

const failed = (): GatewayError =>
  new GatewayError("model_failed", { en: "The words did not come. Press the microphone again.", fr: "Les mots ne sont pas venus. Appuyez de nouveau sur le micro." });

const isUp = async (url: string): Promise<boolean> => {
  try {
    return (await fetch(`${url}/health`, { redirect: "error", signal: AbortSignal.timeout(1_500) })).ok;
  } catch {
    return false; // Not listening yet.
  }
};

/** Starts the program and waits until it answers. `whenGone`: it ended, whoever ended it. */
async function start({ file, args, keyName, stateDir, model }: Program, signal: AbortSignal, whenGone: () => void): Promise<Server> {
  const { buildLlamaServerSpawnEnv, endLeftServer, findEphemeralLoopbackPort, strikeOut, terminateProcess, writeDown } = await import("@cocoon/inference");
  await endLeftServer(stateDir);
  const port = await findEphemeralLoopbackPort();
  const key = randomBytes(24).toString("hex");
  signal.throwIfAborted();
  // What it prints is not kept: it could hold what was said.
  const child = spawn(file, [...args, "--host", "127.0.0.1", "--port", String(port)], {
    env: { ...buildLlamaServerSpawnEnv(file), [keyName]: key }, stdio: "ignore", windowsHide: true,
  });
  let gone = false;
  const left = () => {
    gone = true;
    strikeOut(stateDir, child.pid);
    whenGone();
  };
  child.once("error", left).once("exit", left);
  if (child.pid) writeDown(stateDir, { pid: child.pid, port, model });
  const end = () => terminateProcess(child);
  const url = `http://127.0.0.1:${port}`;
  for (const until = Date.now() + START_MS; Date.now() < until && !gone && !signal.aborted; await delay(50)) if (await isUp(url)) return { url, key, end };
  await end();
  throw failed();
}

/** The program, started for the first word and let go after the last. */
export function createHearing(programOf: () => Program, idleMs = IDLE_MS) {
  let current: { server: Promise<Server>; stop: AbortController } | null = null;
  let idle: NodeJS.Timeout | undefined;

  const stop = async (): Promise<void> => {
    clearTimeout(idle);
    const ending = current;
    current = null;
    ending?.stop.abort();
    await (await ending?.server.catch(() => null))?.end();
  };

  /** The same one as long as it lives. */
  const ready = (): Promise<Server> => {
    clearTimeout(idle);
    idle = setTimeout(() => void stop(), idleMs);
    idle.unref();
    if (current) return current.server;
    const abort = new AbortController();
    const forget = () => {
      if (current === mine) current = null;
    };
    const mine = { server: start(programOf(), abort.signal, forget), stop: abort };
    mine.server.catch(forget);
    current = mine;
    return mine.server;
  };

  const ask = async (wav: Buffer, signal: AbortSignal): Promise<string> => {
    const { url, key } = await ready();
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "sound.wav");
    form.set("response_format", "json");
    const answer = await fetch(`${url}/v1/audio/transcriptions`, {
      method: "POST", headers: { authorization: `Bearer ${key}` }, body: form, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(READ_MS)]),
    });
    const { text } = (await answer.json()) as { text?: unknown };
    if (!answer.ok || typeof text !== "string") throw failed();
    return text;
  };

  /** A program that no longer answers is started again, once. */
  const read: Read = async (wav, signal) => {
    try {
      return await ask(wav, signal);
    } catch {
      signal.throwIfAborted();
      await stop();
      return ask(wav, signal).catch(() => {
        signal.throwIfAborted();
        throw failed();
      });
    }
  };

  return {
    read, stop,
    /** While the first words are being said. */
    warm: () => void ready().catch(() => undefined),
  };
}
