/**
 * HTTP / JSON-RPC + SSE client for Goose v1.63.0 `goose serve` (`/status`, `/health`, `/acp`).
 * Authenticates all ACP requests with the loopback `X-Secret-Key` header.
 */

export interface AcpClientOptions {
  baseUrl: string;
  secretKey: string;
  clientName?: string;
  clientVersion?: string;
  requestTimeoutMs?: number;
}

export interface HealthCheckResult {
  ok: boolean;
  status: number;
  endpoint: "/status" | "/health";
  body: string;
}

export interface AcpInitializeResult {
  connectionId: string | null;
  protocolVersion: number;
  agentCapabilities: Record<string, unknown>;
  raw: Record<string, unknown>;
}

export interface AcpCreateSessionOptions {
  cwd: string;
  mcpServers?: Array<Record<string, unknown>>;
  meta?: Record<string, unknown>;
  timeoutMs?: number;
}

export interface AcpCreateSessionResult {
  sessionId: string;
  modes?: Record<string, unknown>;
  configOptions?: Array<Record<string, unknown>>;
  raw: Record<string, unknown>;
}

export interface AcpSendPromptOptions {
  sessionId: string;
  text: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onChunk?: (chunk: string) => void;
}

export interface AcpSendPromptResult {
  sessionId: string;
  text: string;
  stopReason: string;
  raw: Record<string, unknown>;
}

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string; data?: unknown };
}

interface PendingRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class AcpHttpError extends Error {
  public readonly status: number;
  public readonly body: string;

  constructor(message: string, status: number, body = "") {
    super(message);
    this.name = "AcpHttpError";
    this.status = status;
    this.body = body;
  }
}

export class GooseAcpClient {
  private readonly baseUrl: string;
  private readonly secretKey: string;
  private readonly clientName: string;
  private readonly clientVersion: string;
  private readonly defaultTimeoutMs: number;

  private connectionId: string | null = null;
  private nextRequestId = 1;
  private sseAbort: AbortController | null = null;
  private sseTask: Promise<void> | null = null;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly chunkListeners = new Map<string, (chunk: string) => void>();

  constructor(options: AcpClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.secretKey = options.secretKey;
    this.clientName = options.clientName ?? "cocoon";
    this.clientVersion = options.clientVersion ?? "0.1.0";
    this.defaultTimeoutMs = options.requestTimeoutMs ?? 60_000;
  }

  public getConnectionId(): string | null {
    return this.connectionId;
  }

  private buildHeaders(
    extra: Record<string, string> = {},
    includeSecret = true,
  ): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    if (includeSecret) {
      headers["X-Secret-Key"] = this.secretKey;
    }
    if (this.connectionId) {
      headers["Acp-Connection-Id"] = this.connectionId;
    }
    return headers;
  }

  /**
   * Checks Goose `goose serve` readiness via `GET /status` (or `GET /health`).
   */
  public async checkHealth(
    endpoint: "/status" | "/health" = "/status",
    timeoutMs = 5_000,
  ): Promise<HealthCheckResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        method: "GET",
        headers: this.buildHeaders(),
        signal: controller.signal,
      });
      const body = await response.text();
      return {
        ok: response.ok,
        status: response.status,
        endpoint,
        body: body.trim(),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Performs ACP JSON-RPC `initialize`, captures `Acp-Connection-Id`, and opens
   * the server-sent events stream on `GET /acp` for asynchronous responses and
   * streaming `session/update` notifications.
   */
  public async initialize(timeoutMs = 15_000): Promise<AcpInitializeResult> {
    const id = this.nextRequestId++;
    const payload = {
      jsonrpc: "2.0",
      id,
      method: "initialize",
      params: {
        protocolVersion: 1,
        clientCapabilities: {},
        clientInfo: {
          name: this.clientName,
          version: this.clientVersion,
        },
      },
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${this.baseUrl}/acp`, {
        method: "POST",
        headers: this.buildHeaders({
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        }),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      const rawText = await response.text();
      if (!response.ok) {
        throw new AcpHttpError(
          `ACP initialize failed with HTTP ${response.status}`,
          response.status,
          rawText,
        );
      }

      const headerConnId = response.headers.get("acp-connection-id");
      if (headerConnId) {
        this.connectionId = headerConnId;
      }

      const parsed = JSON.parse(rawText) as JsonRpcMessage;
      if (parsed.error) {
        throw new Error(
          `ACP initialize error (${parsed.error.code ?? "unknown"}): ${parsed.error.message ?? "failed"}`,
        );
      }
      const result = parsed.result ?? {};

      if (this.connectionId) {
        await this.openEventStream();
      }

      return {
        connectionId: this.connectionId,
        protocolVersion:
          typeof result.protocolVersion === "number" ? result.protocolVersion : 1,
        agentCapabilities:
          (result.agentCapabilities as Record<string, unknown> | undefined) ?? {},
        raw: result,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Creates a new Goose ACP session via `session/new`.
   */
  public async createSession(
    options: AcpCreateSessionOptions,
  ): Promise<AcpCreateSessionResult> {
    if (!this.connectionId) {
      await this.initialize();
    }

    const params: Record<string, unknown> = {
      cwd: options.cwd,
      mcpServers: options.mcpServers ?? [],
    };
    if (options.meta) {
      params._meta = options.meta;
    }

    const result = await this.sendJsonRpcRequest(
      "session/new",
      params,
      options.timeoutMs ?? this.defaultTimeoutMs,
    );

    const sessionId =
      typeof result.sessionId === "string" ? result.sessionId : "";
    if (!sessionId) {
      throw new Error("ACP session/new returned no sessionId");
    }

    return {
      sessionId,
      modes: result.modes as Record<string, unknown> | undefined,
      configOptions: result.configOptions as
        | Array<Record<string, unknown>>
        | undefined,
      raw: result,
    };
  }

  /**
   * Sends a user text prompt to an active ACP session via `session/prompt`
   * and collects streamed `agent_message_chunk` output until completion.
   */
  public async sendPrompt(
    options: AcpSendPromptOptions,
  ): Promise<AcpSendPromptResult> {
    if (!this.connectionId) {
      throw new Error("ACP client is not initialized; call initialize() first.");
    }

    const chunks: string[] = [];
    this.chunkListeners.set(options.sessionId, (chunk: string) => {
      chunks.push(chunk);
      options.onChunk?.(chunk);
    });

    const onAbort = () => {
      void this.cancelSession(options.sessionId).catch(() => undefined);
    };
    if (options.signal) {
      if (options.signal.aborted) {
        this.chunkListeners.delete(options.sessionId);
        throw new Error("ACP prompt aborted before dispatch.");
      }
      options.signal.addEventListener("abort", onAbort, { once: true });
    }

    try {
      const result = await this.sendJsonRpcRequest(
        "session/prompt",
        {
          sessionId: options.sessionId,
          prompt: [{ type: "text", text: options.text }],
        },
        options.timeoutMs ?? this.defaultTimeoutMs,
        options.sessionId,
        options.signal,
      );

      const stopReason =
        typeof result.stopReason === "string" ? result.stopReason : "end_turn";
      return {
        sessionId: options.sessionId,
        text: chunks.join("").trim(),
        stopReason,
        raw: result,
      };
    } finally {
      this.chunkListeners.delete(options.sessionId);
      options.signal?.removeEventListener("abort", onAbort);
    }
  }

  /**
   * Cancels an active session turn via JSON-RPC notification `session/cancel`.
   */
  public async cancelSession(sessionId: string): Promise<void> {
    const payload = {
      jsonrpc: "2.0",
      method: "session/cancel",
      params: { sessionId },
    };
    const response = await fetch(`${this.baseUrl}/acp`, {
      method: "POST",
      headers: this.buildHeaders({
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "Acp-Session-Id": sessionId,
      }),
      body: JSON.stringify(payload),
    });
    if (!response.ok && response.status !== 202 && response.status !== 204) {
      const body = await response.text();
      throw new AcpHttpError(
        `ACP session/cancel failed with HTTP ${response.status}`,
        response.status,
        body,
      );
    }
  }

  /**
   * Closes the SSE listener and terminates the server-side ACP connection.
   */
  public async close(): Promise<void> {
    if (this.sseAbort) {
      this.sseAbort.abort();
      this.sseAbort = null;
    }
    for (const [id, pending] of this.pending.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("ACP client closed while request was pending."));
      this.pending.delete(id);
    }
    this.chunkListeners.clear();

    const connId = this.connectionId;
    this.connectionId = null;
    if (connId) {
      try {
        await fetch(`${this.baseUrl}/acp`, {
          method: "DELETE",
          headers: {
            "X-Secret-Key": this.secretKey,
            "Acp-Connection-Id": connId,
          },
        });
      } catch {
        // Server may already be shutting down; ignore disconnect errors.
      }
    }
    if (this.sseTask) {
      await this.sseTask.catch(() => undefined);
      this.sseTask = null;
    }
  }

  private async sendJsonRpcRequest(
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number,
    sessionId?: string,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const id = this.nextRequestId++;
    const payload = { jsonrpc: "2.0", id, method, params };

    let resolvePending!: (value: Record<string, unknown>) => void;
    let rejectPending!: (error: Error) => void;
    const responsePromise = new Promise<Record<string, unknown>>((resolve, reject) => {
      resolvePending = resolve;
      rejectPending = reject;
    });

    const timer = setTimeout(() => {
      this.pending.delete(id);
      rejectPending(new Error(`ACP request "${method}" timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    this.pending.set(id, {
      resolve: resolvePending,
      reject: rejectPending,
      timer,
    });

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (sessionId) {
      headers["Acp-Session-Id"] = sessionId;
    }

    try {
      const response = await fetch(`${this.baseUrl}/acp`, {
        method: "POST",
        headers: this.buildHeaders(headers),
        body: JSON.stringify(payload),
        signal,
      });

      if (response.status === 202) {
        return await responsePromise;
      }

      const body = await response.text();
      if (!response.ok) {
        this.clearPending(id);
        throw new AcpHttpError(
          `ACP "${method}" failed with HTTP ${response.status}`,
          response.status,
          body,
        );
      }

      this.clearPending(id);
      const parsed = JSON.parse(body) as JsonRpcMessage;
      if (parsed.error) {
        throw new Error(
          `ACP "${method}" error (${parsed.error.code ?? "unknown"}): ${parsed.error.message ?? "failed"}`,
        );
      }
      return parsed.result ?? {};
    } catch (error) {
      this.clearPending(id);
      throw error;
    }
  }

  private clearPending(id: number): void {
    const entry = this.pending.get(id);
    if (entry) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
    }
  }

  private async openEventStream(): Promise<void> {
    if (this.sseAbort) {
      this.sseAbort.abort();
    }
    const abortController = new AbortController();
    this.sseAbort = abortController;

    const response = await fetch(`${this.baseUrl}/acp`, {
      method: "GET",
      headers: this.buildHeaders({ Accept: "text/event-stream" }),
      signal: abortController.signal,
    });

    if (!response.ok || !response.body) {
      const body = await response.text().catch(() => "");
      throw new AcpHttpError(
        `Failed to open ACP SSE stream: HTTP ${response.status}`,
        response.status,
        body,
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    this.sseTask = (async () => {
      let buffer = "";
      try {
        while (!abortController.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? "";
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith("data:")) {
              continue;
            }
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) {
              continue;
            }
            this.handleIncomingMessage(jsonStr);
          }
        }
      } catch {
        // Expected on abort/close.
      } finally {
        reader.releaseLock();
      }
    })();
  }

  private handleIncomingMessage(rawJson: string): void {
    let msg: JsonRpcMessage;
    try {
      msg = JSON.parse(rawJson) as JsonRpcMessage;
    } catch {
      return;
    }

    if (typeof msg.id === "number" && this.pending.has(msg.id)) {
      const entry = this.pending.get(msg.id)!;
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        entry.reject(
          new Error(
            `ACP RPC error (${msg.error.code ?? "unknown"}): ${msg.error.message ?? "failed"}`,
          ),
        );
      } else {
        entry.resolve(msg.result ?? {});
      }
      return;
    }

    if (msg.method === "session/update" && msg.params) {
      const sessionId =
        typeof msg.params.sessionId === "string" ? msg.params.sessionId : "";
      const update = msg.params.update as Record<string, unknown> | undefined;
      if (
        sessionId &&
        update &&
        update.sessionUpdate === "agent_message_chunk"
      ) {
        const content = update.content as Record<string, unknown> | undefined;
        if (content && content.type === "text" && typeof content.text === "string") {
          this.chunkListeners.get(sessionId)?.(content.text);
        }
      }
    }
  }
}
