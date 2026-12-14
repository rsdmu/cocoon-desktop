import http from "node:http";
import { StringDecoder } from "node:string_decoder";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export interface LoopbackHttpResponse {
  ok: boolean;
  status: number;
  text: string;
}

export interface LoopbackSseOptions {
  /** Optional AbortSignal for immediate socket cancellation mid-stream. */
  signal?: AbortSignal;
  /** Invoked live for every streamed `choices[0].delta.content` fragment. */
  onToken?: (delta: string, accumulatedContent: string) => void;
  /** Invoked live for every streamed `choices[0].delta.reasoning_content` / `reasoning` fragment. */
  onReasoningToken?: (delta: string, accumulatedReasoning: string) => void;
}

export interface ReconstructedOpenAiToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

/**
 * Standard OpenAI-compatible non-streaming completion shape reconstructed from
 * incremental SSE frames so `@cocoon/model-adapters`'s `normalizeCompletionResponse`
 * and `llama.cpp` timings extraction work identically for streaming and non-streaming calls.
 */
export interface ReconstructedSseChatCompletion {
  id?: string;
  object: "chat.completion";
  created?: number;
  model?: string;
  choices: Array<{
    index: number;
    message: {
      role: string;
      content: string;
      reasoning_content?: string;
      tool_calls?: ReconstructedOpenAiToolCall[];
    };
    finish_reason: string;
  }>;
  usage?: Record<string, unknown>;
  timings?: Record<string, unknown>;
}

interface AccumulatedToolCall {
  index: number;
  id: string;
  type: string;
  name: string;
  arguments: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toAbortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error) {
    return signal.reason;
  }
  if (typeof signal?.reason === "string" && signal.reason.trim().length > 0) {
    return new Error(signal.reason);
  }
  return new Error("Request aborted.");
}

function extractInlineErrorMessage(errorField: unknown): string {
  if (typeof errorField === "string" && errorField.trim().length > 0) {
    return errorField.trim();
  }
  if (isPlainRecord(errorField) && typeof errorField.message === "string") {
    return errorField.message.trim() || "Unknown SSE error.";
  }
  try {
    return JSON.stringify(errorField);
  } catch {
    return "Unknown SSE error.";
  }
}

class SseChatAccumulator {
  private responseId: string | undefined;
  private created: number | undefined;
  private model: string | undefined;
  private role = "assistant";
  private content = "";
  private reasoning = "";
  private finishReason: string | undefined;
  private usage: Record<string, unknown> | undefined;
  private timings: Record<string, unknown> | undefined;
  private readonly toolCallsByIndex = new Map<number, AccumulatedToolCall>();
  private done = false;

  constructor(private readonly options: LoopbackSseOptions) {}

  public isDone(): boolean {
    return this.done;
  }

  /**
   * Processes one complete SSE line (without trailing `\r`/`\n`).
   * Throws an Error if the server emits an inline JSON error payload.
   */
  public ingestLine(rawLine: string): void {
    if (this.done) {
      return;
    }
    const line = rawLine.trim();
    if (!line || line.startsWith(":")) {
      return;
    }
    if (!line.startsWith("data:")) {
      return;
    }

    const dataPayload = line.slice(5).trim();
    if (!dataPayload) {
      return;
    }
    if (dataPayload === "[DONE]") {
      this.done = true;
      return;
    }

    let frame: unknown;
    try {
      frame = JSON.parse(dataPayload);
    } catch {
      // Ignore malformed/non-JSON keepalive data lines rather than aborting a valid stream.
      return;
    }
    if (!isPlainRecord(frame)) {
      return;
    }

    if (frame.error !== undefined && frame.error !== null) {
      throw new Error(`llama-server SSE stream error: ${extractInlineErrorMessage(frame.error)}`);
    }

    if (typeof frame.id === "string" && frame.id.length > 0) {
      this.responseId = frame.id;
    }
    if (typeof frame.created === "number" && Number.isFinite(frame.created)) {
      this.created = frame.created;
    }
    if (typeof frame.model === "string" && frame.model.length > 0) {
      this.model = frame.model;
    }
    if (isPlainRecord(frame.usage)) {
      this.usage = frame.usage;
    }
    if (isPlainRecord(frame.timings)) {
      this.timings = frame.timings;
    }

    const choices = Array.isArray(frame.choices) ? frame.choices : [];
    const firstChoice = isPlainRecord(choices[0]) ? choices[0] : null;
    if (!firstChoice) {
      return;
    }

    if (typeof firstChoice.finish_reason === "string" && firstChoice.finish_reason.length > 0) {
      this.finishReason = firstChoice.finish_reason;
    }

    const delta = isPlainRecord(firstChoice.delta) ? firstChoice.delta : null;
    if (!delta) {
      return;
    }

    if (typeof delta.role === "string" && delta.role.length > 0) {
      this.role = delta.role;
    }

    const reasoningDelta =
      typeof delta.reasoning_content === "string"
        ? delta.reasoning_content
        : typeof delta.reasoning === "string"
          ? delta.reasoning
          : "";
    if (reasoningDelta.length > 0) {
      this.reasoning += reasoningDelta;
      this.options.onReasoningToken?.(reasoningDelta, this.reasoning);
    }

    if (typeof delta.content === "string" && delta.content.length > 0) {
      this.content += delta.content;
      this.options.onToken?.(delta.content, this.content);
    }

    if (Array.isArray(delta.tool_calls)) {
      this.ingestToolCallDeltas(delta.tool_calls);
    }
  }

  private ingestToolCallDeltas(toolCallDeltas: unknown[]): void {
    for (let fallbackIdx = 0; fallbackIdx < toolCallDeltas.length; fallbackIdx += 1) {
      const item = toolCallDeltas[fallbackIdx];
      if (!isPlainRecord(item)) {
        continue;
      }
      const slotIndex =
        typeof item.index === "number" && Number.isInteger(item.index) && item.index >= 0
          ? item.index
          : fallbackIdx;

      let acc = this.toolCallsByIndex.get(slotIndex);
      if (!acc) {
        acc = {
          index: slotIndex,
          id: "",
          type: "function",
          name: "",
          arguments: "",
        };
        this.toolCallsByIndex.set(slotIndex, acc);
      }

      if (typeof item.id === "string" && item.id.length > 0 && item.id !== acc.id) {
        acc.id += item.id;
      }
      if (typeof item.type === "string" && item.type.length > 0) {
        acc.type = item.type;
      }

      const fnObj = isPlainRecord(item.function) ? item.function : null;
      if (fnObj) {
        if (typeof fnObj.name === "string" && fnObj.name.length > 0) {
          acc.name += fnObj.name;
        }
        if (typeof fnObj.arguments === "string" && fnObj.arguments.length > 0) {
          acc.arguments += fnObj.arguments;
        }
      }
    }
  }

  public buildCompletion(): ReconstructedSseChatCompletion {
    const orderedToolCalls: ReconstructedOpenAiToolCall[] = Array.from(
      this.toolCallsByIndex.values(),
    )
      .sort((a, b) => a.index - b.index)
      .filter((tc) => tc.name.length > 0 || tc.arguments.length > 0)
      .map((tc, idx) => ({
        id: tc.id || `call_${idx + 1}`,
        type: "function",
        function: {
          name: tc.name,
          arguments: tc.arguments,
        },
      }));

    const message: ReconstructedSseChatCompletion["choices"][number]["message"] = {
      role: this.role,
      content: this.content,
    };
    if (this.reasoning.length > 0) {
      message.reasoning_content = this.reasoning;
    }
    if (orderedToolCalls.length > 0) {
      message.tool_calls = orderedToolCalls;
    }

    const result: ReconstructedSseChatCompletion = {
      object: "chat.completion",
      choices: [
        {
          index: 0,
          message,
          finish_reason:
            this.finishReason ?? (orderedToolCalls.length > 0 ? "tool_calls" : "stop"),
        },
      ],
    };

    if (this.responseId) {
      result.id = this.responseId;
    }
    if (this.created !== undefined) {
      result.created = this.created;
    }
    if (this.model) {
      result.model = this.model;
    }
    if (this.usage) {
      result.usage = this.usage;
    }
    if (this.timings) {
      result.timings = this.timings;
    }
    return result;
  }
}

/**
 * Posts JSON to a local loopback `llama-server` endpoint using `node:http` instead of
 * undici `fetch`, avoiding undici's hardcoded 300-second `UND_ERR_HEADERS_TIMEOUT`
 * during long CPU-only completions while still honoring `AbortSignal` cancellation.
 */
export function postLoopbackJson(
  urlString: string,
  payload: unknown,
  signal?: AbortSignal,
): Promise<LoopbackHttpResponse> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(toAbortError(signal));
      return;
    }

    const url = new URL(urlString);
    const body = Buffer.from(JSON.stringify(payload), "utf-8");
    let settled = false;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      fn();
    };

    const req = http.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": body.length,
          Connection: "close",
        },
        timeout: 0,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const status = res.statusCode ?? 0;
          finish(() =>
            resolve({
              ok: status >= 200 && status < 300,
              status,
              text: Buffer.concat(chunks).toString("utf-8"),
            }),
          );
        });
        res.on("error", (err) => finish(() => reject(err)));
      },
    );

    const onAbort = () => {
      const err = toAbortError(signal);
      req.destroy(err);
      finish(() => reject(err));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    req.on("error", (err) => finish(() => reject(err)));
    req.end(body);
  });
}

/**
 * Streams an OpenAI-compatible SSE `/v1/chat/completions` request against a local loopback
 * `llama-server` using native `node:http.request` (zero undici headers timeout).
 *
 * Properly decodes split multi-byte UTF-8 chunks, dispatches live `onToken` and
 * `onReasoningToken` callbacks, accumulates indexed incremental `delta.tool_calls`,
 * captures final `usage` and `llama.cpp` `timings`, and reconstructs a standard
 * OpenAI completion JSON object compatible with `adapter.normalizeCompletionResponse()`.
 */
export function postLoopbackSseChatCompletion(
  urlString: string,
  payload: unknown,
  options: LoopbackSseOptions = {},
): Promise<ReconstructedSseChatCompletion> {
  const { signal } = options;

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(toAbortError(signal));
      return;
    }

    const url = new URL(urlString);
    if (!LOOPBACK_HOSTS.has(url.hostname)) {
      reject(
        new Error(
          `Refusing SSE request to non-loopback host "${url.hostname}". Cocoon requires loopback-only inference.`,
        ),
      );
      return;
    }

    const outgoingPayload = isPlainRecord(payload)
      ? {
          ...payload,
          stream: true,
          stream_options: payload.stream_options ?? { include_usage: true },
        }
      : payload;

    const body = Buffer.from(JSON.stringify(outgoingPayload), "utf-8");
    let settled = false;
    let activeRes: http.IncomingMessage | null = null;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      fn();
    };

    const failAndDestroy = (err: Error) => {
      activeRes?.destroy();
      req.destroy();
      finish(() => reject(err));
    };

    const req = http.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          "Content-Length": body.length,
          Connection: "close",
        },
        timeout: 0,
      },
      (res) => {
        activeRes = res;
        const status = res.statusCode ?? 0;

        // Handle non-2xx HTTP error responses by collecting the full body.
        if (status < 200 || status >= 300) {
          const errorChunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => errorChunks.push(chunk));
          res.on("end", () => {
            const errorText = Buffer.concat(errorChunks).toString("utf-8").trim();
            finish(() =>
              reject(
                new Error(
                  `llama-server ${url.pathname} failed (HTTP ${status}): ${errorText.slice(0, 500)}`,
                ),
              ),
            );
          });
          res.on("error", (err) => finish(() => reject(err)));
          return;
        }

        // Fallback if server responds with plain non-streaming JSON despite stream: true.
        const contentType = String(res.headers["content-type"] ?? "").toLowerCase();
        if (contentType.includes("application/json")) {
          const jsonChunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => jsonChunks.push(chunk));
          res.on("end", () => {
            const rawText = Buffer.concat(jsonChunks).toString("utf-8");
            try {
              const parsed = JSON.parse(rawText) as ReconstructedSseChatCompletion;
              const firstMsg = parsed?.choices?.[0]?.message;
              if (firstMsg?.reasoning_content) {
                options.onReasoningToken?.(firstMsg.reasoning_content, firstMsg.reasoning_content);
              }
              if (firstMsg?.content) {
                options.onToken?.(firstMsg.content, firstMsg.content);
              }
              finish(() => resolve(parsed));
            } catch {
              finish(() =>
                reject(
                  new Error(`llama-server returned invalid JSON response: ${rawText.slice(0, 300)}`),
                ),
              );
            }
          });
          res.on("error", (err) => finish(() => reject(err)));
          return;
        }

        const decoder = new StringDecoder("utf8");
        const accumulator = new SseChatAccumulator(options);
        let lineBuffer = "";

        const drainBuffer = (flushFinal: boolean) => {
          let newlineIdx = lineBuffer.indexOf("\n");
          while (newlineIdx !== -1) {
            if (settled) return;
            const line = lineBuffer.slice(0, newlineIdx);
            lineBuffer = lineBuffer.slice(newlineIdx + 1);
            accumulator.ingestLine(line);
            if (settled) return;
            newlineIdx = lineBuffer.indexOf("\n");
          }
          if (flushFinal && !settled && lineBuffer.length > 0) {
            const tail = lineBuffer;
            lineBuffer = "";
            accumulator.ingestLine(tail);
          }
        };

        res.on("data", (chunk: Buffer) => {
          if (settled) return;
          try {
            lineBuffer += decoder.write(chunk);
            drainBuffer(false);
          } catch (err) {
            failAndDestroy(err instanceof Error ? err : new Error(String(err)));
          }
        });

        res.on("end", () => {
          if (settled) return;
          try {
            lineBuffer += decoder.end();
            drainBuffer(true);
            finish(() => resolve(accumulator.buildCompletion()));
          } catch (err) {
            failAndDestroy(err instanceof Error ? err : new Error(String(err)));
          }
        });

        res.on("close", () => {
          if (!settled && !res.complete && !accumulator.isDone()) {
            finish(() =>
              reject(
                signal?.aborted
                  ? toAbortError(signal)
                  : new Error("llama-server SSE connection closed prematurely."),
              ),
            );
          }
        });

        res.on("error", (err) => finish(() => reject(err)));
      },
    );

    const onAbort = () => {
      const err = toAbortError(signal);
      activeRes?.destroy(err);
      req.destroy(err);
      finish(() => reject(err));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    req.on("error", (err) => finish(() => reject(err)));
    req.end(body);
  });
}
