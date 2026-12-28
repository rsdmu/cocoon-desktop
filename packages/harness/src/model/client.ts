/** A model behind llama-server. The transport is given: node:http, fetch, or a script in a test. */
import type { Finish, GenerateRequest, GenerateResult, LocalModel, Message, ModelProfile, Sampling } from "../types.js";
import { createGuard, createTextGuard } from "./guard.js";
import { withoutMarks } from "./marks.js";
import { createSpeed } from "./speed.js";

export interface Transport {
  /** With `onFrame`, every parsed SSE frame as it comes; resolves when the stream is over. */
  post(path: string, body: unknown, options: { signal: AbortSignal; onFrame?(frame: unknown): void }): Promise<unknown>;
}
export class TransportError extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = "TransportError"; }
}

type Json = Record<string, unknown>;
type Probs = NonNullable<GenerateResult["probs"]>;
interface Token { token?: string; logprob?: number; top_logprobs?: Token[] }
interface Frame {
  choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null; logprobs?: { content?: Token[] | null } | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  timings?: { cache_n?: number; prompt_n?: number; prompt_ms?: number; predicted_n?: number; predicted_ms?: number };
  prompt_progress?: { total?: number; cache?: number };
  error?: { message?: string; code?: number };
}

/** Four old cores read one batch of 2,048 tokens in two minutes and a half, and say nothing meanwhile. */
const SILENCE_MS = 5 * 60_000;
const KEPT_COUNTS = 500;
const probability = (token: Token): number => Math.exp(token.logprob ?? -Infinity);

function samplingFields(sampling: Sampling): Json {
  const { temperature, topP, topK, minP, repeatPenalty, dryMultiplier } = sampling;
  const all: Json = { temperature, top_p: topP, top_k: topK, min_p: minP, repeat_penalty: repeatPenalty, dry_multiplier: dryMultiplier };
  return Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined));
}

function foldSystem(messages: Message[], role: ModelProfile["systemRole"]): Message[] {
  const system = messages.filter((one) => one.role === "system").map((one) => one.content).join("\n\n");
  if (role === "native" || !system) return messages;
  const rest = messages.filter((one) => one.role !== "system");
  const first = rest.findIndex((one) => one.role === "user");
  return rest.map((one, index) => (index === first ? { ...one, content: `${system}\n\n${one.content}` } : one));
}

function withForm(messages: Message[], ask: string | undefined): Message[] {
  const last = messages.findLastIndex((one) => one.role === "user");
  return ask ? messages.map((one, index) => (index === last ? { ...one, content: `${one.content}

${ask}` } : one)) : messages;
}

/** What the answer must look like. Without thoughts, some models are first held to the tokens that open an answer. */
function grammarOf({ shape }: GenerateRequest, opening: readonly string[] | undefined): string | undefined {
  if (!opening) return shape?.grammar;
  const rest = shape ? shape.grammar.replace(/^root ::=/m, "answer ::=") : "answer ::= [^\\x00]*";
  return `root ::= ${opening.join(" ")} answer\n${rest}`;
}

/** Takes the opening off the first words, however they are cut. */
function withoutOpening(opening: string): (delta: string) => string {
  let held: string | null = "";
  return (delta) => {
    if (held === null) return delta;
    held += delta;
    if (opening.startsWith(held) && held !== opening) return "";
    const words = held.startsWith(opening) ? held.slice(opening.length) : held;
    held = null;
    return words;
  };
}

const thinks = (request: GenerateRequest, { thinking }: ModelProfile): boolean => Boolean(request.think && thinking.on && !request.shape);

function requestBody(request: GenerateRequest, profile: ModelProfile): Json {
  // An ordinary grammar holds from the first token, so it would hold the thoughts too.
  const think = thinks(request, profile);
  const opening = think ? undefined : profile.thinking.opening;
  const grammar = grammarOf(request, opening);
  // Room beside the answer: for the thoughts, or for the opening. A question of one word has none to lend.
  const budget = think ? (profile.thinking.budgetTokens ?? 0) : 0;
  const beside = budget + (opening?.length ?? 0);
  const limit = Math.min(request.maxTokens, request.shape?.maxTokens ?? Infinity, profile.contextTokens);
  return {
    messages: withForm(foldSystem(request.messages, profile.systemRole), request.shape?.ask).map((one) => ({ ...one, content: withoutMarks(one.content) })),
    stream: true,
    stream_options: { include_usage: true },
    // Frames while a long prompt is read: silence then means trouble.
    return_progress: true,
    cache_prompt: true,
    max_tokens: limit + beside,
    ...samplingFields({ ...profile.sampling[request.kind], ...request.sampling }),
    ...(think ? { ...profile.thinking.on, ...(budget ? { thinking_budget_tokens: budget } : {}) } : profile.thinking.off),
    ...(grammar ? { grammar } : {}),
    ...(request.stop?.length ? { stop: request.stop } : {}),
    ...(request.seed === undefined ? {} : { seed: request.seed }),
    ...(request.topProbs ? { logprobs: true, top_logprobs: request.topProbs } : {}),
  };
}

export function createLlamaModel({ transport, profile, silenceMs = SILENCE_MS }: { transport: Transport; profile: ModelProfile; silenceMs?: number }): LocalModel {
  const speed = createSpeed();
  const counts = new Map<string, number>();
  let lane: Promise<unknown> = Promise.resolve();

  async function stream(request: GenerateRequest): Promise<GenerateResult> {
    const stopper = new AbortController();
    const guard = request.asItComes ? createTextGuard(request.messages.map((one) => one.content)) : createGuard();
    const probs: Probs = [];
    const opening = (!thinks(request, profile) && profile.thinking.opening) || [];
    const clean = withoutOpening(opening.join(""));
    const usage: GenerateResult["usage"] = { prompt: 0, output: 0 };
    let text = "";
    let ended: Finish | undefined;
    let serverEnd: string | undefined;
    let failure: TransportError | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = (finish: Finish): void => { ended ??= finish; stopper.abort(); };
    const cancel = (): void => end("cancelled");
    const wake = (): void => { clearTimeout(timer); timer = setTimeout(() => end("timeout"), silenceMs); };

    const onFrame = (raw: unknown): void => {
      if (ended) return;
      wake();
      const frame = raw as Frame;
      if (frame.error) { failure = new TransportError(frame.error.code ?? 500, frame.error.message ?? "The model stopped"); stopper.abort(); return; }
      // Stopped by us, an answer gets no final count: these are the best we know until then.
      if (frame.prompt_progress) { usage.prompt = frame.prompt_progress.total ?? 0; usage.cached = frame.prompt_progress.cache ?? 0; }
      if (frame.usage) { usage.prompt = frame.usage.prompt_tokens ?? 0; usage.output = frame.usage.completion_tokens ?? 0; }
      const { timings } = frame;
      if (timings) {
        usage.cached = timings.cache_n ?? 0;
        if (frame.choices?.[0]?.finish_reason || !frame.choices?.length) {
          speed.note({ promptTokens: timings.prompt_n ?? 0, promptMs: timings.prompt_ms ?? 0, outputTokens: timings.predicted_n ?? 0, outputMs: timings.predicted_ms ?? 0 });
        }
      }
      const pick = frame.choices?.[0];
      if (!pick) return;
      serverEnd = pick.finish_reason ?? serverEnd;
      for (const token of pick.logprobs?.content ?? []) {
        if (!opening.includes(token.token ?? "")) probs.push({ token: token.token ?? "", p: probability(token), top: (token.top_logprobs ?? []).map((one) => ({ token: one.token ?? "", p: probability(one) })) });
      }
      const delta = clean(pick.delta?.content ?? "");
      if (!delta) return;
      text += delta;
      usage.output += 1;
      request.onDelta?.(delta);
      const trouble = guard.push(text);
      if (trouble) end(trouble);
    };

    if (request.signal.aborted) return { text, finish: "cancelled", usage };
    request.signal.addEventListener("abort", cancel, { once: true });
    wake();
    try {
      await transport.post("/v1/chat/completions", requestBody(request, profile), { signal: stopper.signal, onFrame });
    } catch (error) {
      if (!ended && !failure) throw error;
    } finally {
      clearTimeout(timer);
      request.signal.removeEventListener("abort", cancel);
    }
    if (failure) throw failure;
    // A stream that closes without its last word is an answer cut short.
    const finish: Finish = ended ?? (serverEnd === "stop" ? "stop" : "length");
    return { text, finish, usage, ...(request.topProbs ? { probs } : {}) };
  }

  async function generate(request: GenerateRequest): Promise<GenerateResult> {
    const first = await stream(request);
    // Words already shown cannot be taken back; the caller decides then.
    if ((first.finish !== "loop" && first.finish !== "runaway") || request.onDelta) return first;
    const temperature = (request.sampling?.temperature ?? profile.sampling[request.kind].temperature) + 0.3;
    return stream({ ...request, seed: (request.seed ?? 0) + 1, sampling: { ...request.sampling, temperature, dryMultiplier: 0.5 } });
  }

  return {
    profile,
    /** One at a time: the server has one slot, and a waiting request must not count as silence. */
    generate(request) {
      const run = lane.then(() => generate(request));
      lane = run.catch(() => undefined);
      return run;
    },
    async countTokens(text) {
      const known = counts.get(text);
      if (known !== undefined) return known;
      try {
        const answer = (await transport.post("/tokenize", { content: text }, { signal: AbortSignal.timeout(5000) })) as { tokens?: unknown[] };
        if (!Array.isArray(answer?.tokens)) throw new TypeError("No tokens");
        if (counts.size >= KEPT_COUNTS) counts.delete(counts.keys().next().value as string);
        counts.set(text, answer.tokens.length);
        return answer.tokens.length;
      } catch {
        return Math.ceil(text.length / 3);
      }
    },
    estimateMs: speed.estimateMs,
  };
}
