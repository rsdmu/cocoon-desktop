import fs from "node:fs";
import path from "node:path";
import { createLlamaModel, loopbackTransport, profileFor, withoutMarks, type LocalModel } from "@cocoon/harness";
import type { AdapterBridge } from "../adapterBridge.js";
import { diskFull, ENGINE_ERRORS, GatewayError, type Making, type ModelPort } from "@cocoon/gateway";

/** A small computer writes slowly: a long letter takes its time, as long as something comes. */
const SILENCE_MS = 5 * 60_000;

/**
 * What a file tuned for Cocoon writes at once, without thinking first, as it was trained. The one place that says so.
 * Sheets and slides think until a tuned file is measured both ways: without it, they came whole and wrong.
 */
const AT_ONCE: ReadonlySet<Making> = new Set<Making>(["text"]);

/** A file that Cocoon knows: one of a size that is gone stays on the disk, and does not make the assistant ready. */
function hasModelFile(folder: string, depth = 2): boolean {
  try {
    return fs.readdirSync(folder, { withFileTypes: true }).some((entry) => {
      if (/\.gguf$/i.test(entry.name) && profileFor(entry.name).family !== "unknown") return true;
      return depth > 0 && entry.isDirectory() && hasModelFile(path.join(folder, entry.name), depth - 1);
    });
  } catch {
    return false;
  }
}

/** Takes out `<think>…</think>`, even when a tag arrives in pieces. */
export class ThoughtFilter {
  private held = "";
  private inside = false;

  push(text: string): string {
    this.held += text;
    let out = "";
    for (;;) {
      const tag = this.inside ? "</think>" : "<think>";
      const at = this.held.indexOf(tag);
      if (at >= 0) {
        if (!this.inside) out += this.held.slice(0, at);
        this.held = this.held.slice(at + tag.length);
        this.inside = !this.inside;
        continue;
      }
      let keep = 0;
      for (let n = Math.min(tag.length - 1, this.held.length); n > 0 && !keep; n -= 1) if (tag.startsWith(this.held.slice(-n))) keep = n;
      if (!this.inside) out += this.held.slice(0, this.held.length - keep);
      this.held = this.held.slice(this.held.length - keep);
      return out;
    }
  }

  end(): string {
    const rest = this.inside ? "" : this.held;
    this.held = "";
    return rest;
  }
}

/** A server that works answers one word long before this, even on a small computer. */
const CHECK_MS = 60_000;

/** The error may come from the server itself, not from what was asked. */
function mayBeBroken(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if ("status" in error) return Number(error.status) >= 500;
  return /\(HTTP 5\d\d\)|SSE stream error|ECONN|socket hang up|fetch failed/.test(`${error.message} ${error.cause instanceof Error ? error.cause.message : ""}`);
}

/** Asks for one word, with no setting that a model could refuse. */
async function answers(baseUrl: string, signal: AbortSignal): Promise<boolean> {
  try {
    await loopbackTransport(baseUrl).post("/v1/chat/completions", { messages: [{ role: "user", content: "Hi" }], max_tokens: 1 }, { signal: AbortSignal.any([signal, AbortSignal.timeout(CHECK_MS)]) });
    return true;
  } catch {
    return false;
  }
}

type Runtime = NonNullable<Awaited<ReturnType<AdapterBridge["acquireWarmLlamaSession"]>>>["runtime"];

/** The model behind a server, with all its means; the same one as long as the server and its file are the same. */
function modelBehind(): (runtime: Runtime) => Promise<LocalModel | null> {
  let kept: { key: string; model: LocalModel } | null = null;
  return async (runtime) => {
    const { baseUrl, modelFilename, contextTokens } = await runtime.health();
    if (!baseUrl || !modelFilename) return null;
    const key = `${baseUrl} ${modelFilename} ${contextTokens}`;
    if (kept?.key !== key) kept = { key, model: createLlamaModel({ transport: loopbackTransport(baseUrl), profile: profileFor(modelFilename, { contextTokens }) }) };
    return kept.model;
  };
}

/** A model that this computer cannot hold is refused before it starts: trying again changes nothing. */
function notStarted(error: unknown): GatewayError {
  const { memoryCheck, hardware } = (error ?? {}) as { memoryCheck?: { fits: boolean }; hardware?: { storage: { freeDiskGb: number } } };
  if (!memoryCheck || memoryCheck.fits) return new GatewayError("model_failed", ENGINE_ERRORS.model_failed);
  if (hardware && hardware.storage.freeDiskGb < 0.5) return diskFull();
  return new GatewayError("model_failed", {
    en: "This computer does not have enough memory for the assistant. You can still change your documents by hand.",
    fr: "Cet ordinateur n’a pas assez de mémoire pour l’assistant. Vous pouvez toujours modifier vos documents à la main.",
  });
}

/** The model holds more memory than all the rest of Cocoon, and comes back in some seconds. */
const LEAVES_AFTER_MS = 15 * 60_000;
const QUIET_AFTER_MS = 3 * 60_000;

/** One request after the other. Some time after the last one it is quiet, then `leave` is called, until `stay`. */
function oneAtATime(leave: () => Promise<unknown>, atRest: (leaving: boolean, signal: AbortSignal) => Promise<unknown>) {
  let queue: Promise<unknown> = Promise.resolve();
  let turns = 0;
  let timers: NodeJS.Timeout[] = [];
  let rest = new AbortController();
  const stay = (): void => {
    timers.forEach(clearTimeout);
    rest.abort();
  };
  const restFor = (ms: number, leaving: boolean, { signal }: AbortController): NodeJS.Timeout =>
    setTimeout(() => {
      queue = queue.then(async () => {
        if (!signal.aborted) await atRest(leaving, signal);
        if (leaving && !signal.aborted) await leave();
      }).catch(() => undefined);
    }, ms).unref();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    stay();
    const turn = (turns += 1);
    const mine = queue.then(work);
    queue = mine.catch(() => undefined).then(() => {
      if (turn !== turns) return;
      rest = new AbortController();
      timers = [restFor(QUIET_AFTER_MS, false, rest), restFor(LEAVES_AFTER_MS, true, rest)];
    });
    return mine;
  };
  return { inTurn, stay };
}

type AtRest = Parameters<NonNullable<ModelPort["atRest"]>>[0];
/** Without its message: that could hold the person's words. */
const sayFailed = (error: unknown): void => console.error(`[model] what is done at rest failed: ${error instanceof Error ? error.name : typeof error}`);

/** The model of this computer, kept warm by the bridge. It answers one request at a time. */
export function createLocalModel({ bridge }: { bridge: AdapterBridge }): ModelPort {
  let work: AtRest | null = null;
  const { inTurn, stay } = oneAtATime(() => bridge.dispose(), async (leaving, signal) => {
    if (bridge.isLoaded && work?.isDue(leaving)) await held(signal, work.run).catch((error: unknown) => signal.aborted || sayFailed(error));
  });
  let warm = false;
  const modelOf = modelBehind();

  const ready = (): boolean => {
    if (warm) return true;
    const named = process.env.COCOON_MODEL_PATH?.trim();
    return Boolean(named && fs.existsSync(named)) || hasModelFile(bridge.paths.modelsDir) || hasModelFile(path.join(bridge.paths.dataDir, "models"));
  };

  /**
   * Lets the server go when it can no longer work. When the graphics memory runs out, llama-server
   * stays up and refuses every request after that: only a new one answers again. A server that
   * refused this one request and answers another is kept.
   */
  const letGoIfBroken = async (error: unknown, runtime: Runtime | undefined, signal: AbortSignal): Promise<boolean> => {
    if (!mayBeBroken(error)) return false;
    const baseUrl = runtime && (await runtime.health()).baseUrl;
    if (baseUrl && (await answers(baseUrl, signal))) return false;
    signal.throwIfAborted();
    await bridge.dispose();
    return true;
  };

  const run = async (input: Parameters<ModelPort["generate"]>[0], again = true): Promise<string> => {
    const { requestId, signal } = input;
    let said = false;
    let runtime: Runtime | undefined;
    signal.throwIfAborted();
    const cancel = () => bridge.cancel(requestId);
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const session = await bridge.acquireWarmLlamaSession(requestId);
      signal.throwIfAborted();
      if (!session) {
        warm = false;
        throw ready() ? notStarted(bridge.startError) : new GatewayError("model_missing", ENGINE_ERRORS.model_missing);
      }
      warm = true;
      runtime = session.runtime;
      const thoughts = new ThoughtFilter();
      let text = "";
      const give = (words: string) => {
        if (!words || signal.aborted) return;
        text += words;
        said = true;
        input.onDelta(words);
      };
      try {
        const messages = [{ role: "system" as const, content: input.system }, ...input.messages];
        if (session.runtime.isTuned() && AT_ONCE.has(input.making ?? "text")) {
          // By the way of the steps: a low effort alone does not stop every model from thinking, and there its answer is opened for it.
          const model = await modelOf(session.runtime);
          if (!model) throw new GatewayError("model_failed", ENGINE_ERRORS.model_failed);
          const { finish } = await model.generate({ messages, kind: "write", asItComes: true, maxTokens: session.maxOutputTokens, signal: AbortSignal.any([signal, session.signal]), onDelta: give });
          if (finish !== "stop") input.onCut?.();
          return text.trim();
        }
        const done = await session.runtime.streamChatCompletion({
          messages: messages.map((one) => ({ ...one, content: withoutMarks(one.content) })),
          maxTokens: session.maxOutputTokens,
          signal: session.signal,
          timeoutMs: SILENCE_MS,
          onToken: (delta) => give(thoughts.push(delta)),
        });
        give(thoughts.end());
        if (done.finishReason === "length") input.onCut?.();
        return text || done.content.trim();
      } finally {
        session.release();
      }
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof GatewayError) throw error;
      // Nothing was shown yet: a new server is asked, once.
      if ((await letGoIfBroken(error, runtime, signal)) && again && !said) return await run(input, false);
      throw new GatewayError("model_failed", ENGINE_ERRORS.model_failed);
    } finally {
      signal.removeEventListener("abort", cancel);
      bridge.clearCancellation(requestId);
    }
  };

  let calls = 0;

  /** The engine is held while `work` runs, so that it is neither stopped nor changed under it. */
  const held = async <T>(signal: AbortSignal, work: (model: LocalModel, stop: AbortSignal) => Promise<T>): Promise<T | null> => {
    signal.throwIfAborted();
    const requestId = `harness-${(calls += 1)}`;
    const cancel = () => bridge.cancel(requestId);
    let runtime: Runtime | undefined;
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const session = await bridge.acquireWarmLlamaSession(requestId);
      if (!session) return null;
      warm = true;
      runtime = session.runtime;
      try {
        const model = await modelOf(session.runtime);
        return model && (await work(model, AbortSignal.any([signal, session.signal])));
      } finally {
        session.release();
      }
    } catch (error) {
      signal.throwIfAborted();
      await letGoIfBroken(error, runtime, signal);
      throw error instanceof GatewayError ? error : new GatewayError("model_failed", ENGINE_ERRORS.model_failed);
    } finally {
      signal.removeEventListener("abort", cancel);
      bridge.clearCancellation(requestId);
    }
  };

  return {
    ready,
    async local(signal) {
      const first = await held(signal, async (model) => model);
      if (!first) return null;
      return {
        profile: first.profile,
        countTokens: (text) => first.countTokens(text),
        estimateMs: (prompt, output) => first.estimateMs(prompt, output),
        generate(request) {
          return inTurn(() => held(request.signal, (model, stop) => model.generate({ ...request, signal: stop }))).then((result) => {
            if (!result) throw new GatewayError("model_failed", ENGINE_ERRORS.model_failed);
            return result;
          });
        },
      };
    },
    isAway: () => bridge.isAway,
    generate: (input) => inTurn(() => run(input)),
    warm() {
      // One that did not start is not tried at each letter: the request itself tries again, and says why.
      if (!ready() || bridge.startError) return;
      void bridge.acquireWarmLlamaSession(`warm-${(calls += 1)}`).then((session) => session?.release());
      void inTurn(async () => undefined);
    },
    atRest(next) {
      work = next;
    },
    dispose() {
      stay();
      return bridge.dispose();
    },
  };
}
