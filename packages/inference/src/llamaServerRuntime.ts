import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { buildLlamaServerSpawnEnv } from "@cocoon/hardware";
import {
  defaultModelAdapterRegistry,
  type ModelAdapter,
  type ModelAdapterRegistry,
  type ModelLaunchContext,
} from "@cocoon/model-adapters";
import { extractTimings } from "./completionTimings.js";
import {
  askForCard,
  assertLoopbackHost,
  buildLlamaServerLaunchPlan,
  ensureSafeServerArgs,
  MemoryPreflightError,
  type LlamaServerLaunchPlan,
} from "./launchPlan.js";
import { postLoopbackJson } from "./loopbackHttp.js";
import { postLoopbackSseChatCompletion } from "./loopbackSse.js";
import { SingleModelGuard } from "./runtimeGuard.js";
import type {
  ChatCompletionRequest,
  ChatCompletionResult,
  InferenceRuntime,
  RuntimeExecutionMode,
  RuntimeHealth,
  RuntimeStartOptions,
  RuntimeStatus,
} from "./runtimeInterface.js";
import { LLAMA_CPP_RELEASE } from "./serverBinary.js";
import {
  findEphemeralLoopbackPort,
  PROCESS_STOP_GRACE_MS,
  readProcessRssMb,
  terminateProcess,
} from "./serverProcess.js";
import { endLeftServer, strikeOut, writeDown } from "./leftServer.js";

export const LLAMA_SERVER_ENGINE_NAME = "llama.cpp";
export const LLAMA_SERVER_ENGINE_VERSION = LLAMA_CPP_RELEASE;

const DEFAULT_STARTUP_TIMEOUT_MS = 300_000; // 12 GB on a slow disk takes minutes.
const DEFAULT_COMPLETION_TIMEOUT_MS = 120_000;
const HEALTH_POLL_INTERVAL_MS = 200;
/** Four old cores read 8 tokens a second, and the server says nothing until it has read them all. */
const readingMs = (messages: ReadonlyArray<{ content?: unknown }>): number => JSON.stringify(messages).length * 30;

export interface LlamaServerRuntimeOptions {
  /** Optional shared single-model guard enforcing maxLoadedModels = 1 across runtimes. */
  modelGuard?: SingleModelGuard;
  /** Optional custom adapter registry (defaults to Cocoon's built-in adapters). */
  adapterRegistry?: ModelAdapterRegistry;
  /** Default start options merged with per-call `start(options)`. */
  defaultStartOptions?: RuntimeStartOptions;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Cocoon's primary local inference runtime supervising `llama-server` (`llama.cpp b13755`)
 * strictly on loopback (`127.0.0.1:<ephemeral>`).
 *
 * Guarantees:
 * - Single loaded conversational model invariant via {@link SingleModelGuard}
 * - Automatic pre-flight RAM/VRAM/disk check via `@cocoon/hardware` before spawn
 * - Model-family CLI flags, prompts, and tool normalization via `@cocoon/model-adapters`
 * - Automatic GPU -> CPU fallback (`-ngl 0`) recorded in {@link RuntimeHealth}
 * - Clean `AbortController` request cancellation and `SIGTERM -> SIGKILL` teardown
 */
export class LlamaServerRuntime implements InferenceRuntime {
  public readonly engineName = LLAMA_SERVER_ENGINE_NAME;
  public readonly engineVersion = LLAMA_SERVER_ENGINE_VERSION;

  private readonly modelGuard: SingleModelGuard;
  private readonly adapterRegistry: ModelAdapterRegistry;
  private readonly defaultStartOptions: RuntimeStartOptions;

  private status: RuntimeStatus = "stopped";
  private childProcess: ChildProcess | null = null;
  private activeAdapter: ModelAdapter | null = null;
  private activePlan: LlamaServerLaunchPlan | null = null;
  private host: string | null = null;
  private port: number | null = null;
  private baseUrl: string | null = null;
  private executionMode: RuntimeExecutionMode = "cpu";
  private requestedExecutionMode: RuntimeExecutionMode = "cpu";
  private cpuFallbackTriggered = false;
  private cpuFallbackReason: string | undefined;
  /** After two of them, or a start that failed, the processor does the work until Cocoon is closed. A computer that slept can cause one. */
  private cardFalls = 0;
  private launchArgs: string[] = [];
  private startupLatencyMs: number | null = null;
  private warnings: string[] = [];
  private lastError: string | undefined;
  private activeRequestAbort: AbortController | null = null;
  /** Raised by stop() for every start that is still on its way. */
  private startsAbort = new AbortController();
  /** The last stop, which a new start waits for. */
  private ending: Promise<void> = Promise.resolve();
  private stderrTail: string[] = [];

  constructor(options: LlamaServerRuntimeOptions = {}) {
    this.modelGuard = options.modelGuard ?? new SingleModelGuard();
    this.adapterRegistry = options.adapterRegistry ?? defaultModelAdapterRegistry;
    this.defaultStartOptions = options.defaultStartOptions ?? {};
  }

  public getModelGuard(): SingleModelGuard {
    return this.modelGuard;
  }

  public getActiveAdapter(): ModelAdapter | null {
    return this.activeAdapter;
  }

  /** Whether what the model learned in training is loaded beside it. */
  public isTuned(): boolean {
    return Boolean(this.activePlan?.launchContext.tuningPath);
  }

  public getStderrTail(): string {
    return this.stderrTail.join("");
  }

  /** The engine ended by itself, or answers nothing any more: the card that held the model may be why. */
  public fell(): void {
    const { device, executionMode } = this.activePlan?.launchContext ?? {};
    if (device && executionMode === "gpu") this.cardFalls++;
  }

  public isRunning(): boolean {
    return (
      this.status === "ready" &&
      this.childProcess !== null &&
      this.childProcess.exitCode === null &&
      this.childProcess.signalCode === null
    );
  }

  /**
   * Computes the launch plan and pre-flight memory check without starting `llama-server`.
   */
  public planLaunch(options: RuntimeStartOptions = {}): LlamaServerLaunchPlan {
    const merged: RuntimeStartOptions = { ...this.defaultStartOptions, ...options };
    return buildLlamaServerLaunchPlan(merged, this.adapterRegistry);
  }

  public cancelActiveRequest(): boolean {
    if (!this.activeRequestAbort) {
      return false;
    }
    this.activeRequestAbort.abort(new Error("Inference request cancelled by Cocoon."));
    return true;
  }

  public async start(options: RuntimeStartOptions = {}): Promise<RuntimeHealth> {
    const { signal } = this.startsAbort;
    await this.ending.catch(() => undefined);
    const merged: RuntimeStartOptions = { ...this.defaultStartOptions, ...options, ...(this.cardFalls > 1 ? { forceCpu: true } : {}) };
    // Before the memory is counted: a server left behind holds a good part of it.
    if (!this.childProcess) await endLeftServer(merged.stateDir);
    const host = assertLoopbackHost(merged.host ?? "127.0.0.1");
    const initialPort = merged.port ?? (await findEphemeralLoopbackPort(host));
    signal.throwIfAborted();
    await askForCard(merged);
    signal.throwIfAborted();
    const plan = buildLlamaServerLaunchPlan(merged, this.adapterRegistry, initialPort);

    // If already running the exact same model and mode, return live health idempotently.
    if (
      this.isRunning() &&
      this.activePlan?.model.modelPath === plan.model.modelPath &&
      this.requestedExecutionMode === plan.launchContext.executionMode
    ) {
      return this.health();
    }

    // If restarting the same model with a different execution mode, stop cleanly first.
    if (this.isRunning() && this.activePlan?.model.modelPath === plan.model.modelPath) {
      this.ending = this.endServer();
      await this.ending;
      signal.throwIfAborted();
    }

    // Enforce automatic pre-flight memory & storage check BEFORE binding or spawning.
    if (!plan.memoryCheck.fits && !merged.allowMemoryFitOverride) {
      // A server that is already there goes on: the refusal is not its error.
      if (!this.childProcess) {
        this.status = "error";
        this.lastError = plan.memoryCheck.blockingReason;
      }
      throw new MemoryPreflightError(plan.model.modelPath, plan.hardware, plan.memoryCheck);
    }

    // Enforce Cocoon's single loaded conversational model invariant (maxLoadedModels = 1).
    this.modelGuard.bindPersistentModel(plan.model.modelPath);

    this.status = "starting";
    this.activePlan = plan;
    this.activeAdapter = plan.adapter;
    this.requestedExecutionMode = plan.launchContext.executionMode;
    this.executionMode = plan.launchContext.executionMode;
    this.cpuFallbackTriggered = false;
    this.cpuFallbackReason = undefined;
    this.warnings = [...plan.warnings];
    this.lastError = undefined;
    this.startupLatencyMs = null;

    const startupTimeoutMs = merged.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
    const spawnEnv = buildLlamaServerSpawnEnv(plan.binary.path, merged.env);

    try {
      await this.spawnAndAwaitHealthy({
        binaryPath: plan.binary.path,
        launchContext: plan.launchContext,
        args: plan.args,
        spawnEnv,
        startupTimeoutMs,
        stateDir: merged.stateDir,
        signal,
      });
      const health = await this.health();
      signal.throwIfAborted();
      return health;
    } catch (gpuErr) {
      // stop() puts everything back itself, and a new start may already be using it.
      signal.throwIfAborted();
      const failureReason =
        gpuErr instanceof Error ? gpuErr.message : String(gpuErr);

      // Automatic CPU fallback when GPU/Metal launch fails or OOMs.
      if (plan.launchContext.executionMode === "gpu" && merged.forceCpu !== true) {
        const cpuPort = await findEphemeralLoopbackPort(host);
        signal.throwIfAborted();
        const cpuContext: ModelLaunchContext = { ...plan.launchContext, executionMode: "cpu", gpuLayers: 0, port: cpuPort };
        const cpuArgs = ensureSafeServerArgs(plan.adapter.buildServerArgs(cpuContext), cpuContext);

        this.cpuFallbackTriggered = true;
        if (plan.launchContext.device) this.cardFalls = 2;
        this.cpuFallbackReason = failureReason;
        this.executionMode = "cpu";
        this.warnings.push(
          `GPU launch failed (${failureReason}); automatically retried in CPU fallback mode (-ngl 0).`,
        );

        try {
          await this.spawnAndAwaitHealthy({
            binaryPath: plan.binary.path,
            launchContext: cpuContext,
            args: cpuArgs,
            spawnEnv,
            startupTimeoutMs,
            stateDir: merged.stateDir,
            signal,
          });
          this.activePlan = {
            ...plan,
            launchContext: cpuContext,
            args: cpuArgs,
          };
          const health = await this.health();
          signal.throwIfAborted();
          return health;
        } catch (cpuErr) {
          signal.throwIfAborted();
          const cpuMsg = cpuErr instanceof Error ? cpuErr.message : String(cpuErr);
          this.status = "error";
          this.lastError = `GPU launch failed (${failureReason}); CPU fallback also failed (${cpuMsg})`;
          this.modelGuard.releasePersistentModel(plan.model.modelPath);
          throw new Error(this.lastError);
        }
      }

      this.status = "error";
      this.lastError = failureReason;
      this.modelGuard.releasePersistentModel(plan.model.modelPath);
      throw gpuErr;
    }
  }

  private async spawnAndAwaitHealthy(params: {
    binaryPath: string;
    launchContext: ModelLaunchContext;
    args: string[];
    spawnEnv: Record<string, string>;
    startupTimeoutMs: number;
    stateDir: string | undefined;
    signal: AbortSignal;
  }): Promise<void> {
    const { binaryPath, launchContext, args, spawnEnv, startupTimeoutMs, stateDir, signal } = params;
    const startedAt = Date.now();
    this.stderrTail = [];

    const child = spawn(binaryPath, args, {
      cwd: path.dirname(binaryPath),
      env: spawnEnv,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    let spawnError: Error | null = null;
    child.once("error", (err) => {
      spawnError = err;
    });

    const appendTail = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      this.stderrTail.push(text);
      if (this.stderrTail.length > 60) {
        this.stderrTail.shift();
      }
    };
    child.stderr?.on("data", appendTail);
    child.stdout?.on("data", appendTail);

    this.childProcess = child;
    this.host = launchContext.host;
    this.port = launchContext.port;
    this.baseUrl = `http://${launchContext.host}:${launchContext.port}`;
    this.launchArgs = [...args];

    if (child.pid) writeDown(stateDir, { pid: child.pid, port: launchContext.port, model: launchContext.modelPath });
    child.once("exit", () => {
      strikeOut(stateDir, child.pid);
      if (this.childProcess === child) {
        this.childProcess = null;
        // While starting, the place stays taken: start() may try again on the CPU, and frees it if it gives up.
        if (this.status === "ready") {
          this.status = "stopped";
          this.fell();
          this.modelGuard.releasePersistentModel(launchContext.modelPath);
        }
      }
    });

    const deadline = Date.now() + startupTimeoutMs;
    const healthUrl = `${this.baseUrl}/health`;

    while (Date.now() < deadline) {
      if (signal.aborted) {
        await terminateProcess(child);
        throw signal.reason;
      }
      if (spawnError) {
        await terminateProcess(child);
        this.childProcess = null;
        throw new Error(`Failed to spawn llama-server: ${(spawnError as Error).message}`);
      }
      if (child.exitCode !== null || child.signalCode !== null) {
        this.childProcess = null;
        const snippet = this.stderrTail.join("").trim().slice(-800);
        throw new Error(
          `llama-server exited prematurely (code=${child.exitCode}, signal=${child.signalCode}): ${snippet}`,
        );
      }

      try {
        const resp = await fetch(healthUrl, {
          method: "GET",
          signal: AbortSignal.timeout(1_500),
        });
        if (resp.status === 200 && !signal.aborted) {
          this.status = "ready";
          this.startupLatencyMs = Date.now() - startedAt;
          return;
        }
      } catch {
        // Still starting up or binding socket.
      }

      await delay(HEALTH_POLL_INTERVAL_MS);
    }

    await terminateProcess(child);
    signal.throwIfAborted();
    this.childProcess = null;
    const snippet = this.stderrTail.join("").trim().slice(-800);
    throw new Error(
      `Timed out after ${startupTimeoutMs}ms waiting for llama-server /health at ${healthUrl}. ${snippet}`,
    );
  }

  public stop(): Promise<void> {
    this.startsAbort.abort(new Error("llama-server start cancelled."));
    this.startsAbort = new AbortController();
    // One stop that fails must not refuse every start and stop after it.
    this.ending = this.ending.catch(() => undefined).then(() => this.endServer());
    return this.ending;
  }

  private async endServer(): Promise<void> {
    this.cancelActiveRequest();
    const proc = this.childProcess;
    const modelPath = this.activePlan?.model.modelPath;
    this.childProcess = null;
    this.status = "stopped";

    if (proc) {
      await terminateProcess(proc, PROCESS_STOP_GRACE_MS);
    }

    this.host = null;
    this.port = null;
    this.baseUrl = null;
    this.modelGuard.releasePersistentModel(modelPath);
  }

  public async health(): Promise<RuntimeHealth> {
    const plan = this.activePlan;
    let liveStatus = this.status;

    if (
      liveStatus === "ready" &&
      (!this.childProcess ||
        this.childProcess.exitCode !== null ||
        this.childProcess.signalCode !== null)
    ) {
      liveStatus = "stopped";
      this.status = "stopped";
    } else if (liveStatus === "ready" && this.baseUrl) {
      try {
        const resp = await fetch(`${this.baseUrl}/health`, {
          method: "GET",
          signal: AbortSignal.timeout(1_500),
        });
        if (resp.status !== 200) {
          liveStatus = "starting";
        }
      } catch {
        liveStatus = "error";
      }
    }

    const pid =
      this.childProcess && this.childProcess.exitCode === null
        ? (this.childProcess.pid ?? null)
        : null;

    return {
      status: liveStatus,
      engine: this.engineName,
      engineVersion: this.engineVersion,
      pid,
      host: this.host,
      port: this.port,
      baseUrl: this.baseUrl,
      tier: plan?.model.tier ?? null,
      variantId: plan?.model.variantId ?? null,
      modelPath: plan?.model.modelPath ?? null,
      modelFilename: plan?.model.modelFilename ?? null,
      adapterId: plan?.adapter.id ?? null,
      executionMode: this.executionMode,
      requestedExecutionMode: this.requestedExecutionMode,
      cpuFallbackTriggered: this.cpuFallbackTriggered,
      cpuFallbackReason: this.cpuFallbackReason,
      contextTokens: plan?.launchContext.contextTokens ?? 0,
      maxOutputTokens: plan?.launchContext.maxOutputTokens ?? 0,
      threads: plan?.launchContext.threads ?? 0,
      gpuLayers:
        this.executionMode === "cpu" ? 0 : (plan?.launchContext.gpuLayers ?? 0),
      startupLatencyMs: this.startupLatencyMs,
      rssMemoryMb: readProcessRssMb(pid),
      hardware: plan?.hardware,
      memoryCheck: plan?.memoryCheck,
      launchArgs: [...this.launchArgs],
      warnings: [...this.warnings],
      lastError: this.lastError,
    };
  }

  public streamChatCompletion(request: ChatCompletionRequest): Promise<ChatCompletionResult> {
    return this.chatCompletion({ ...request, stream: true });
  }

  public async chatCompletion(
    request: ChatCompletionRequest,
  ): Promise<ChatCompletionResult> {
    if (!this.isRunning() || !this.baseUrl || !this.activeAdapter || !this.activePlan) {
      throw new Error("LlamaServerRuntime is not running. Call start() first.");
    }

    const releaseSlot = this.modelGuard.acquire(this.activePlan.model.modelPath, false);
    const abortController = new AbortController();
    this.activeRequestAbort = abortController;

    const onExternalAbort = () => abortController.abort(request.signal?.reason);
    if (request.signal) {
      if (request.signal.aborted) {
        this.activeRequestAbort = null;
        releaseSlot();
        throw new Error("Chat completion cancelled before dispatch.");
      }
      request.signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const timeoutMs = request.timeoutMs ?? DEFAULT_COMPLETION_TIMEOUT_MS;
    let timedOut = false;
    const giveUp = () => {
      timedOut = true;
      abortController.abort(new Error(`Chat completion timed out after ${timeoutMs}ms.`));
    };
    // Starts again at each word, without the time to read: a slow computer that still writes is not stopped, one that hangs is.
    let timer = setTimeout(giveUp, timeoutMs + readingMs(request.messages)).unref();

    const startedAt = Date.now();
    try {
      const useStreaming = Boolean(request.stream || request.onToken || request.onReasoningToken);
      const payload = this.activeAdapter.buildChatPayload({
        model: this.activePlan.model.modelFilename,
        messages: request.messages,
        tools: request.tools,
        toolChoice: request.toolChoice,
        maxTokens: request.maxTokens ?? this.activePlan.launchContext.maxOutputTokens,
        temperature: request.temperature,
        topP: request.topP,
        topK: request.topK,
        minP: request.minP,
        repeatPenalty: request.repeatPenalty,
        presencePenalty: request.presencePenalty,
        frequencyPenalty: request.frequencyPenalty,
        stop: request.stop,
        stream: useStreaming,
        seed: request.seed,
        reasoningEffort: request.reasoningEffort,
        chatTemplateKwargs: request.chatTemplateKwargs,
      });

      let rawJson: unknown;
      if (useStreaming) {
        payload.stream_options = { include_usage: true };
        rawJson = await postLoopbackSseChatCompletion(
          `${this.baseUrl}/v1/chat/completions`,
          payload,
          { signal: abortController.signal, onToken: request.onToken, onReasoningToken: request.onReasoningToken, onFrame: () => { clearTimeout(timer); timer = setTimeout(giveUp, timeoutMs).unref(); } },
        );
      } else {
        const response = await postLoopbackJson(
          `${this.baseUrl}/v1/chat/completions`,
          payload,
          abortController.signal,
        );
        if (!response.ok) {
          throw new Error(
            `llama-server /v1/chat/completions failed (HTTP ${response.status}): ${response.text.slice(0, 500)}`,
          );
        }
        try {
          rawJson = JSON.parse(response.text);
        } catch {
          throw new Error(`llama-server returned invalid JSON: ${response.text.slice(0, 300)}`);
        }
      }

      const totalDurationMs = Date.now() - startedAt;
      const normalized = this.activeAdapter.normalizeCompletionResponse(rawJson);
      const timings = extractTimings(
        rawJson,
        totalDurationMs,
        normalized.usage?.promptTokens,
        normalized.usage?.completionTokens,
      );

      return {
        content: normalized.content,
        reasoningContent: normalized.reasoningContent,
        toolCalls: normalized.toolCalls,
        finishReason: normalized.finishReason,
        usage: normalized.usage,
        timings,
        model: this.activePlan.model.modelFilename,
        adapterId: this.activeAdapter.id,
        executionMode: this.executionMode,
        rawResponse: rawJson,
      };
    } catch (error) {
      if (timedOut) {
        throw new Error(`llama-server chat completion timed out after ${timeoutMs}ms.`);
      }
      if (abortController.signal.aborted) {
        throw new Error("llama-server chat completion cancelled.");
      }
      throw error;
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener("abort", onExternalAbort);
      this.activeRequestAbort = null;
      releaseSlot();
    }
  }
}
