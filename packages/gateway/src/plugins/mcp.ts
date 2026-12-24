import { spawn, type ChildProcess } from "node:child_process";
import { isRecord } from "./words.js";

/** A small client for the Model Context Protocol over stdio: one JSON-RPC object a line. */

const PROTOCOL = "2025-11-25";
const ACCEPTED = [PROTOCOL, "2025-06-18", "2025-03-26", "2024-11-05"];
const BUFFER_MAX = 10 * 1024 * 1024;
const STDERR_KEPT = 4 * 1024;
const RESULT_MAX = 100 * 1024;
const MAX_TOOLS = 128;
const TOOL_NAME = /^[A-Za-z0-9_./-]{1,128}$/;

export type McpFailure = "not_found" | "start_timeout" | "protocol" | "crashed" | "timeout" | "stopped" | "tampered";

export class McpError extends Error {
  constructor(
    readonly reason: McpFailure,
    readonly detail = "",
  ) {
    super(`${reason}${detail ? `: ${detail}` : ""}`);
    this.name = "McpError";
  }
}

/** The server understood and answered with an error. */
class RpcError extends Error {}

export interface McpTool {
  name: string;
  description: string;
  readOnly: boolean;
  inputSchema: Record<string, unknown>;
}

export interface McpTimings {
  startMs: number;
  callMs: number;
  killMs: number;
}

export interface McpClientOptions {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
  version: string;
  timings: McpTimings;
  /** The server fell after it had started. */
  onExit: (error: McpError) => void;
  onToolsChanged: () => void;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

export class McpClient {
  private child: ChildProcess | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private chunks: Buffer[] = [];
  private buffered = 0;
  private stderr = Buffer.alloc(0);
  private ended: McpError | null = null;
  private exited: Promise<void> = Promise.resolve();
  private closing = false;
  private hasTools = false;
  private started = false;

  constructor(private readonly options: McpClientOptions) {}

  /** The last words of the server's error output, for the person who wrote it. */
  errorOutput(): string {
    return this.stderr.toString("utf8").trim();
  }

  get alive(): boolean {
    return this.child !== null && this.ended === null && !this.closing;
  }

  async start(): Promise<McpTool[]> {
    const { command, args, env, cwd, timings } = this.options;
    const child = spawn(command, args, { cwd, env, shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    this.child = child;
    this.exited = new Promise((resolve) => {
      child.once("close", (code, signal) => {
        this.end(new McpError("crashed", signal ?? `code ${code}`));
        resolve();
      });
      child.once("error", (error: NodeJS.ErrnoException) => {
        this.end(new McpError(error.code === "ENOENT" || error.code === "EACCES" ? "not_found" : "crashed", error.code ?? ""));
        if (child.pid === undefined) resolve();
      });
    });
    // A server that stops reading must not take Cocoon with it.
    child.stdin?.on("error", () => undefined);
    child.stdout?.on("data", (chunk: Buffer) => this.receive(chunk));
    child.stderr?.on("data", (chunk: Buffer) => {
      this.stderr = Buffer.concat([this.stderr, chunk]).subarray(-STDERR_KEPT);
    });

    const deadline = Date.now() + timings.startMs;
    const left = () => Math.max(1, deadline - Date.now());
    try {
      const hello = await this.request(
        "initialize",
        { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "cocoon", title: "Cocoon", version: this.options.version } },
        left(),
      );
      if (!isRecord(hello) || !ACCEPTED.includes(hello.protocolVersion as string)) throw new McpError("protocol", "version");
      this.hasTools = isRecord(hello.capabilities) && isRecord(hello.capabilities.tools);
      this.write({ jsonrpc: "2.0", method: "notifications/initialized" });
      const tools = await this.listTools(left());
      this.started = true;
      return tools;
    } catch (error) {
      const cause =
        error instanceof McpError ? (error.reason === "timeout" ? new McpError("start_timeout") : error) : new McpError("protocol", (error as Error).message.slice(0, 200));
      await this.stop();
      throw cause;
    }
  }

  async listTools(timeoutMs = this.options.timings.startMs): Promise<McpTool[]> {
    if (!this.hasTools) return [];
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    const deadline = Date.now() + timeoutMs;
    for (let page = 0; page < 50; page++) {
      const answer = await this.request("tools/list", cursor === undefined ? {} : { cursor }, Math.max(1, deadline - Date.now()));
      if (!isRecord(answer) || !Array.isArray(answer.tools)) throw new McpError("protocol", "tools/list");
      for (const raw of answer.tools) {
        const tool = readTool(raw);
        if (tool && tools.length < MAX_TOOLS && !tools.some((t) => t.name === tool.name)) tools.push(tool);
      }
      if (typeof answer.nextCursor !== "string" || tools.length >= MAX_TOOLS) return tools;
      cursor = answer.nextCursor;
    }
    return tools;
  }

  async call(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<{ text: string; isError: boolean }> {
    try {
      const result = await this.request("tools/call", { name, arguments: args }, this.options.timings.callMs, signal);
      if (!isRecord(result)) throw new McpError("protocol", "tools/call");
      return { text: resultText(result), isError: result.isError === true };
    } catch (error) {
      if (error instanceof RpcError) return { text: cut(error.message), isError: true };
      throw error;
    }
  }

  /** Closes its input, then asks, then forces. Never waits longer than three times `killMs`. */
  async stop(): Promise<void> {
    const child = this.child;
    this.closing = true;
    if (!child) return;
    this.rejectAll(new McpError("stopped"));
    const gone = async () => {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), this.options.timings.killMs);
      });
      const done = await Promise.race([this.exited.then(() => true), late]);
      clearTimeout(timer);
      return done;
    };
    child.stdin?.end();
    if (await gone()) return;
    child.kill("SIGTERM");
    if (await gone()) return;
    child.kill("SIGKILL");
    if (await gone()) return;
    // A grandchild can keep the pipes open after the server itself is gone.
    child.stdout?.destroy();
    child.stderr?.destroy();
  }

  private request(method: string, params: Record<string, unknown>, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    if (!this.alive) return Promise.reject(this.ended ?? new McpError("stopped"));
    if (signal?.aborted) return Promise.reject(abortError());
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const settle = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        this.pending.delete(id);
      };
      const giveUp = (error: Error, reason: string) => {
        settle();
        // The protocol forbids cancelling `initialize`.
        if (method !== "initialize") this.write({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: id, reason } });
        reject(error);
      };
      const onAbort = () => giveUp(abortError(), "The person stopped it");
      const timer = setTimeout(() => giveUp(new McpError("timeout"), "Timeout"), timeoutMs);
      signal?.addEventListener("abort", onAbort, { once: true });
      this.pending.set(id, {
        resolve: (value) => (settle(), resolve(value)),
        reject: (error) => (settle(), reject(error)),
      });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  private write(message: Record<string, unknown>): void {
    const stdin = this.child?.stdin;
    if (stdin?.writable) stdin.write(`${JSON.stringify(message)}\n`);
  }

  private receive(chunk: Buffer): void {
    if (this.ended) return;
    let rest = chunk;
    for (let at = rest.indexOf(0x0a); at >= 0; at = rest.indexOf(0x0a)) {
      const line = Buffer.concat([...this.chunks, rest.subarray(0, at)]);
      this.chunks = [];
      this.buffered = 0;
      rest = rest.subarray(at + 1);
      if (line.length > BUFFER_MAX) return this.overflow();
      this.handle(line.toString("utf8"));
    }
    if (!rest.length) return;
    this.chunks.push(rest);
    this.buffered += rest.length;
    if (this.buffered > BUFFER_MAX) this.overflow();
  }

  private overflow(): void {
    this.chunks = [];
    this.child?.kill("SIGKILL");
    this.end(new McpError("protocol", "a line is larger than 10 MB"));
  }

  private handle(line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return; // Some servers print words on their output. They are not for us.
    }
    if (!isRecord(message) || message.jsonrpc !== "2.0") return;
    const { id, method } = message;
    if (typeof method === "string") {
      if (id === undefined || id === null) {
        if (method === "notifications/tools/list_changed") this.options.onToolsChanged();
      } else if (method === "ping") this.write({ jsonrpc: "2.0", id, result: {} });
      else this.write({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
      return;
    }
    const waiting = typeof id === "number" ? this.pending.get(id) : undefined;
    if (!waiting) return;
    if (isRecord(message.error)) waiting.reject(new RpcError(String(message.error.message ?? "Error")));
    else waiting.resolve(message.result);
  }

  private end(error: McpError): void {
    if (this.ended) return;
    this.ended = error;
    this.rejectAll(error);
    if (this.started && !this.closing) this.options.onExit(error);
  }

  private rejectAll(error: Error): void {
    for (const waiting of [...this.pending.values()]) waiting.reject(error);
  }
}

function abortError(): Error {
  return new DOMException("Stopped", "AbortError");
}

function readTool(raw: unknown): McpTool | null {
  if (!isRecord(raw) || typeof raw.name !== "string" || !TOOL_NAME.test(raw.name)) return null;
  const inputSchema = isRecord(raw.inputSchema) ? raw.inputSchema : { type: "object" };
  if (JSON.stringify(inputSchema).length > 64 * 1024) return null;
  return {
    name: raw.name,
    description: typeof raw.description === "string" ? raw.description.slice(0, 2000) : "",
    // Only a clear yes counts. Anything else waits for the person.
    readOnly: isRecord(raw.annotations) && raw.annotations.readOnlyHint === true,
    inputSchema,
  };
}

function resultText(result: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const part of Array.isArray(result.content) ? result.content : []) {
    if (!isRecord(part)) continue;
    if (part.type === "text" && typeof part.text === "string") parts.push(part.text);
    else if (part.type === "resource" && isRecord(part.resource) && typeof part.resource.text === "string") parts.push(part.resource.text);
  }
  if (!parts.length && isRecord(result.structuredContent)) parts.push(JSON.stringify(result.structuredContent));
  return cut(parts.join("\n"));
}

function cut(text: string): string {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= RESULT_MAX) return text;
  const note = "\n[…]";
  let end = RESULT_MAX - Buffer.byteLength(note);
  while ((bytes[end] & 0xc0) === 0x80) end--; // Not in the middle of a letter.
  return bytes.toString("utf8", 0, end) + note;
}
