import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import path from "node:path";
import {
  checkMemoryFit,
  detectHardware,
  type HardwareProfile,
  type MemoryCheckResult,
} from "@cocoon/hardware";
import {
  DEFAULT_GPU_LAYERS,
  defaultModelAdapterRegistry,
  type ModelAdapter,
  type ModelAdapterRegistry,
  type ModelLaunchContext,
} from "@cocoon/model-adapters";
import {
  computeBoundedThreads,
  computeRamSafeContextCap,
  MIN_CONTEXT_TOKENS,
  SingleModelGuard,
} from "./runtimeGuard.js";
import { postLoopbackJson, postLoopbackSseChatCompletion } from "./loopbackHttp.js";
import type {
  ChatCompletionRequest,
  ChatCompletionResult,
  ChatCompletionTimings,
  InferenceRuntime,
  RuntimeExecutionMode,
  RuntimeHealth,
  RuntimeStartOptions,
  RuntimeStatus,
} from "./runtimeInterface.js";
import {
  LLAMA_CPP_RELEASE,
  resolveLlamaServerBinary,
  resolveRuntimeModel,
  type ResolvedLlamaServerBinary,
  type ResolvedModelSelection,
} from "./runtimeResolver.js";

export const LLAMA_SERVER_ENGINE_NAME = "llama.cpp";
export const LLAMA_SERVER_ENGINE_VERSION = LLAMA_CPP_RELEASE;

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const DEFAULT_STARTUP_TIMEOUT_MS = 180_000;
const DEFAULT_COMPLETION_TIMEOUT_MS = 120_000;
const HEALTH_POLL_INTERVAL_MS = 200;
const PROCESS_STOP_GRACE_MS = 4_000;

/**
 * Thrown before launching `llama-server` when `@cocoon/hardware`'s pre-flight
 * RAM/storage check reports that the requested model variant cannot fit safely.
 */
export class MemoryPreflightError extends Error {
  public readonly hardware: HardwareProfile;
  public readonly memoryCheck: MemoryCheckResult;
  public readonly modelPath: string;

  constructor(
    modelPath: string,
    hardware: HardwareProfile,
    memoryCheck: MemoryCheckResult,
  ) {
    super(
      `Pre-flight memory/storage check failed for "${path.basename(modelPath)}": ` +
        (memoryCheck.blockingReason ?? "Insufficient memory or disk headroom."),
    );
    this.name = "MemoryPreflightError";
    this.modelPath = modelPath;
    this.hardware = hardware;
    this.memoryCheck = memoryCheck;
  }
}

export interface LlamaServerLaunchPlan {
  binary: ResolvedLlamaServerBinary;
  model: ResolvedModelSelection;
  adapter: ModelAdapter;
  hardware: HardwareProfile;
  memoryCheck: MemoryCheckResult;
  launchContext: ModelLaunchContext;
  args: string[];
  warnings: string[];
}

export interface LlamaServerRuntimeOptions {
  /** Optional shared single-model guard enforcing maxLoadedModels = 1 across runtimes. */
  modelGuard?: SingleModelGuard;
  /** Optional custom adapter registry (defaults to Cocoon's built-in adapters). */
  adapterRegistry?: ModelAdapterRegistry;
  /** Default start options merged with per-call `start(options)`. */
  defaultStartOptions?: RuntimeStartOptions;
}

function assertLoopbackHost(host: string): string {
  const trimmed = host.trim();
  if (!LOOPBACK_HOSTS.has(trimmed)) {
    throw new Error(
      `Refusing to bind llama-server to non-loopback host "${trimmed}". ` +
        `Cocoon requires loopback-only binding (${Array.from(LOOPBACK_HOSTS).join(", ")}).`,
    );
  }
  return trimmed;
}

function findEphemeralLoopbackPort(host = "127.0.0.1"): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, host, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Unable to allocate ephemeral loopback port.")));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function terminateProcess(
  proc: ChildProcess,
  graceMs = PROCESS_STOP_GRACE_MS,
): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null) {
    return;
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        clearTimeout(killTimer);
        resolve();
      }
    };
    proc.once("exit", finish);
    const killTimer = setTimeout(() => {
      if (proc.exitCode === null && proc.signalCode === null) {
        try {
          proc.kill("SIGKILL");
        } catch {
          // Process already terminated
        }
      }
      finish();
    }, graceMs);
    killTimer.unref();
    try {
      proc.kill("SIGTERM");
    } catch {
      finish();
    }
  });
}

/**
 * Reads live resident set size (RSS) in MiB for a running process PID, offline and cross-platform.
 */
export function readProcessRssMb(pid: number | null): number | null {
  if (pid === null || !Number.isInteger(pid) || pid <= 0) {
    return null;
  }
  try {
    if (process.platform === "win32") {
      const out = execFileSync(
        "powershell",
        [
          "-NoProfile",
          "-Command",
          `(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).WorkingSet64`,
        ],
        { encoding: "utf8", timeout: 1500, stdio: ["ignore", "pipe", "ignore"] },
      ).trim();
      const bytes = Number(out);
      if (Number.isFinite(bytes) && bytes > 0) {
        return Math.round((bytes / (1024 * 1024)) * 10) / 10;
      }
      return null;
    }

    const out = execFileSync("ps", ["-o", "rss=", "-p", String(pid)], {
      encoding: "utf8",
      timeout: 1500,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const kb = Number(out.split(/\s+/)[0]);
    if (Number.isFinite(kb) && kb > 0) {
      return Math.round((kb / 1024) * 10) / 10;
    }
    return null;
  } catch {
    return null;
  }
}

function buildLlamaServerSpawnEnv(
  binaryPath: string,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const cleanEnv: Record<string, string> = {};
  const passthroughKeys = [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "TEMP",
    "TMP",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "SystemRoot",
    "COMSPEC",
    "PATHEXT",
    "USERPROFILE",
    "LOCALAPPDATA",
    "APPDATA",
    "CUDA_VISIBLE_DEVICES",
    "VK_ICD_FILENAMES",
    "LD_LIBRARY_PATH",
    "DYLD_LIBRARY_PATH",
  ];

  for (const key of passthroughKeys) {
    const val = baseEnv[key];
    if (typeof val === "string" && val.length > 0) {
      cleanEnv[key] = val;
    }
  }

  const binDir = path.dirname(binaryPath);
  if (process.platform === "linux") {
    cleanEnv.LD_LIBRARY_PATH = cleanEnv.LD_LIBRARY_PATH
      ? `${binDir}:${cleanEnv.LD_LIBRARY_PATH}`
      : binDir;
  } else if (process.platform === "win32") {
    cleanEnv.PATH = cleanEnv.PATH ? `${binDir};${cleanEnv.PATH}` : binDir;
  }

  // Enforce strict offline + loopback invariants last so callers cannot disable them.
  cleanEnv.HF_HUB_OFFLINE = "1";
  cleanEnv.LLAMA_OFFLINE = "1";
  cleanEnv.NO_PROXY = "127.0.0.1,localhost";
  cleanEnv.no_proxy = "127.0.0.1,localhost";
  return cleanEnv;
}

function ensureSafeServerArgs(args: string[], ctx: ModelLaunchContext): string[] {
  const finalArgs = [...args];

  // Guarantee lazy PLE SSD flags when a PLE shard is present and never emit --no-mmap.
  if (ctx.pleShardPath) {
    const hasPleFlag = finalArgs.includes("--ple") || finalArgs.includes("--shard");
    if (!hasPleFlag) {
      finalArgs.push("--ple", ctx.pleShardPath);
    }
    if (ctx.useLazyPleSsd && !finalArgs.includes("--lazy-mode")) {
      finalArgs.push("--lazy-mode", "on");
    }
    if (ctx.useLazyPleSsd && finalArgs.includes("--no-mmap")) {
      throw new Error(
        "Safety invariant violated: --no-mmap must never be enabled alongside lazy PLE SSD streaming.",
      );
    }
  }

  if (!finalArgs.includes("--offline")) {
    finalArgs.push("--offline");
  }
  if (!finalArgs.includes("--no-webui")) {
    finalArgs.push("--no-webui");
  }

  return finalArgs;
}

/**
 * Resolves binary, model, adapter, hardware pre-flight check, and exact `llama-server` CLI args
 * without spawning a process. Useful for dry-run inspection, diagnostics, and unit tests.
 */
export function buildLlamaServerLaunchPlan(
  options: RuntimeStartOptions = {},
  adapterRegistry: ModelAdapterRegistry = defaultModelAdapterRegistry,
  portOverride?: number,
): LlamaServerLaunchPlan {
  const env = options.env ?? process.env;
  const host = assertLoopbackHost(options.host ?? "127.0.0.1");
  const port = portOverride ?? options.port ?? 8080;

  const binary = resolveLlamaServerBinary({
    explicitPath: options.binaryPath,
    resourcesPath: options.resourcesPath,
    env,
  });

  // Initial hardware probe for model selection if needed.
  const initialHardware = detectHardware({
    targetDir: options.modelsDir ?? options.resourcesPath ?? process.cwd(),
    overrides: options.hardwareOverrides,
    skipHostProbes: options.skipHardwareHostProbes,
  });

  const model = resolveRuntimeModel({
    tier: options.tier,
    variantId: options.variantId,
    modelPath: options.modelPath,
    pleShardPath: options.pleShardPath,
    draftModelPath: options.draftModelPath,
    adapterId: options.adapterId,
    modelFamily: options.modelFamily,
    manifestPath: options.manifestPath,
    resourcesPath: options.resourcesPath,
    modelsDir: options.modelsDir,
    stateDir: options.stateDir,
    hardware: initialHardware,
    hardwareOverrides: options.hardwareOverrides,
    skipHardwareHostProbes: options.skipHardwareHostProbes,
    env,
  });

  // Re-probe storage specifically on the actual directory containing the resolved model file.
  const hardware = detectHardware({
    targetDir: path.dirname(model.modelPath),
    overrides: options.hardwareOverrides,
    skipHostProbes: options.skipHardwareHostProbes,
  });

  const memoryCheck = checkMemoryFit(hardware, model.variant, {
    alreadyInstalledOnDisk: true,
    strictSsdForLazyPle: options.strictSsdForLazyPle,
  });

  const adapter =
    (options.adapterId ? adapterRegistry.get(options.adapterId) : undefined) ??
    adapterRegistry.get(model.adapterId) ??
    adapterRegistry.resolveForFamily(model.modelFamily);

  const ramContextCap = computeRamSafeContextCap(model.tier, hardware.totalRamGb);
  let contextTokens = Math.min(model.defaultContextTokens, ramContextCap);
  if (typeof options.contextTokens === "number" && Number.isFinite(options.contextTokens)) {
    contextTokens = Math.min(contextTokens, Math.floor(options.contextTokens));
  }
  contextTokens = Math.max(MIN_CONTEXT_TOKENS, contextTokens);

  const halfContext = Math.max(256, Math.floor(contextTokens / 2));
  let maxOutputTokens = Math.min(model.maxOutputTokens, halfContext);
  if (
    typeof options.maxOutputTokens === "number" &&
    Number.isFinite(options.maxOutputTokens)
  ) {
    maxOutputTokens = Math.min(
      maxOutputTokens,
      Math.max(64, Math.floor(options.maxOutputTokens)),
    );
  }

  const boundedThreads = computeBoundedThreads(hardware.cpuCores);
  const threads =
    typeof options.threads === "number" && Number.isFinite(options.threads)
      ? Math.max(1, Math.min(boundedThreads, Math.floor(options.threads)))
      : boundedThreads;

  const executionMode: RuntimeExecutionMode =
    options.forceCpu === true
      ? "cpu"
      : memoryCheck.recommendedExecutionMode === "gpu"
        ? "gpu"
        : "cpu";

  const gpuLayers =
    executionMode === "cpu"
      ? 0
      : typeof options.gpuLayers === "number" && Number.isFinite(options.gpuLayers)
        ? Math.max(0, Math.floor(options.gpuLayers))
        : DEFAULT_GPU_LAYERS;

  const useLazyPleSsd = Boolean(
    model.pleShardPath &&
      (options.useLazyPleSsd ?? (model.useLazyPleSsd || adapter.supportsLazyPleSsd)),
  );

  const launchContext: ModelLaunchContext = {
    modelPath: model.modelPath,
    pleShardPath: model.pleShardPath,
    draftModelPath: model.draftModelPath,
    contextTokens,
    maxOutputTokens,
    threads,
    executionMode,
    gpuLayers,
    useLazyPleSsd,
    reasoningEffort: options.reasoningEffort,
    host,
    port,
    cachePrompt: options.cachePrompt ?? true,
  };

  const args = ensureSafeServerArgs(adapter.buildServerArgs(launchContext), launchContext);
  const warnings = [...model.warnings, ...memoryCheck.warnings];

  return {
    binary,
    model,
    adapter,
    hardware,
    memoryCheck,
    launchContext,
    args,
    warnings,
  };
}

function extractTimings(
  rawResponse: unknown,
  totalDurationMs: number,
  usagePromptTokens?: number,
  usageCompletionTokens?: number,
): ChatCompletionTimings {
  const safeDurationMs = Math.max(1, totalDurationMs);
  const record =
    rawResponse && typeof rawResponse === "object"
      ? (rawResponse as Record<string, unknown>)
      : {};
  const timings =
    record.timings && typeof record.timings === "object"
      ? (record.timings as Record<string, unknown>)
      : null;

  const promptTokens =
    typeof timings?.prompt_n === "number"
      ? timings.prompt_n
      : (usagePromptTokens ?? 0);
  const completionTokens =
    typeof timings?.predicted_n === "number"
      ? timings.predicted_n
      : (usageCompletionTokens ?? 0);

  const promptMs =
    typeof timings?.prompt_ms === "number" && timings.prompt_ms > 0
      ? Math.round(timings.prompt_ms * 100) / 100
      : Math.round(Math.min(safeDurationMs * 0.25, safeDurationMs) * 100) / 100;
  const predictedMs =
    typeof timings?.predicted_ms === "number" && timings.predicted_ms > 0
      ? Math.round(timings.predicted_ms * 100) / 100
      : Math.round(Math.max(1, safeDurationMs - promptMs) * 100) / 100;

  const predictedPerTokenMs =
    typeof timings?.predicted_per_token_ms === "number" && timings.predicted_per_token_ms > 0
      ? timings.predicted_per_token_ms
      : completionTokens > 0
        ? predictedMs / completionTokens
        : 0;

  const promptTokensPerSecond =
    typeof timings?.prompt_per_second === "number" && timings.prompt_per_second > 0
      ? Math.round(timings.prompt_per_second * 100) / 100
      : promptTokens > 0 && promptMs > 0
        ? Math.round((promptTokens / (promptMs / 1000)) * 100) / 100
        : 0;

  const tokensPerSecond =
    typeof timings?.predicted_per_second === "number" && timings.predicted_per_second > 0
      ? Math.round(timings.predicted_per_second * 100) / 100
      : completionTokens > 0 && predictedMs > 0
        ? Math.round((completionTokens / (predictedMs / 1000)) * 100) / 100
        : 0;

  const ttftMs = Math.round((promptMs + predictedPerTokenMs) * 100) / 100;

  return {
    promptTokens,
    completionTokens,
    promptMs,
    predictedMs,
    promptTokensPerSecond,
    tokensPerSecond,
    ttftMs,
    totalDurationMs: Math.round(totalDurationMs * 100) / 100,
  };
}

/**
 * Cocoon's primary local inference runtime supervising `llama-server` (`llama.cpp b13171`)
 * strictly on loopback (`127.0.0.1:<ephemeral>`).
 *
 * Guarantees:
 * - Single loaded conversational model invariant via {@link SingleModelGuard}
 * - Automatic pre-flight RAM/VRAM/SSD check via `@cocoon/hardware` before spawn
 * - Model-family CLI flags, prompts, and tool normalization via `@cocoon/model-adapters`
 * - Qwen4 lazy SSD PLE streaming (`--ple <shard> --lazy-mode on`, never `--no-mmap`)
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
  private launchArgs: string[] = [];
  private startupLatencyMs: number | null = null;
  private warnings: string[] = [];
  private lastError: string | undefined;
  private activeRequestAbort: AbortController | null = null;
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

  public getStderrTail(): string {
    return this.stderrTail.join("");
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
    const merged: RuntimeStartOptions = { ...this.defaultStartOptions, ...options };
    const host = assertLoopbackHost(merged.host ?? "127.0.0.1");
    const initialPort = merged.port ?? (await findEphemeralLoopbackPort(host));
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
      await this.stop();
    }

    // Enforce automatic pre-flight memory & storage check BEFORE binding or spawning.
    if (!plan.memoryCheck.fits && !merged.allowMemoryFitOverride) {
      this.status = "error";
      this.lastError = plan.memoryCheck.blockingReason;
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
      });
      return this.health();
    } catch (gpuErr) {
      const failureReason =
        gpuErr instanceof Error ? gpuErr.message : String(gpuErr);

      // Automatic CPU fallback when GPU/Metal launch fails or OOMs.
      if (plan.launchContext.executionMode === "gpu" && merged.forceCpu !== true) {
        const cpuPort = await findEphemeralLoopbackPort(host);
        const cpuContext: ModelLaunchContext = {
          ...plan.launchContext,
          executionMode: "cpu",
          gpuLayers: 0,
          port: cpuPort,
        };
        const cpuArgs = ensureSafeServerArgs(
          plan.adapter.buildServerArgs(cpuContext),
          cpuContext,
        );

        this.cpuFallbackTriggered = true;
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
          });
          this.activePlan = {
            ...plan,
            launchContext: cpuContext,
            args: cpuArgs,
          };
          return this.health();
        } catch (cpuErr) {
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
  }): Promise<void> {
    const { binaryPath, launchContext, args, spawnEnv, startupTimeoutMs } = params;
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

    child.once("exit", () => {
      if (this.childProcess === child) {
        this.childProcess = null;
        if (this.status === "ready") {
          this.status = "stopped";
        }
        this.modelGuard.releasePersistentModel(launchContext.modelPath);
      }
    });

    const deadline = Date.now() + startupTimeoutMs;
    const healthUrl = `${this.baseUrl}/health`;

    while (Date.now() < deadline) {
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
        if (resp.status === 200) {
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
    this.childProcess = null;
    const snippet = this.stderrTail.join("").trim().slice(-800);
    throw new Error(
      `Timed out after ${startupTimeoutMs}ms waiting for llama-server /health at ${healthUrl}. ${snippet}`,
    );
  }

  public async stop(): Promise<void> {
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
      pleShardPath: plan?.model.pleShardPath ?? null,
      adapterId: plan?.adapter.id ?? null,
      executionMode: this.executionMode,
      requestedExecutionMode: this.requestedExecutionMode,
      cpuFallbackTriggered: this.cpuFallbackTriggered,
      cpuFallbackReason: this.cpuFallbackReason,
      useLazyPleSsd: plan?.launchContext.useLazyPleSsd ?? false,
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
    const timer = setTimeout(() => {
      timedOut = true;
      abortController.abort(new Error(`Chat completion timed out after ${timeoutMs}ms.`));
    }, timeoutMs);
    timer.unref();

    const startedAt = Date.now();
    try {
      const mergedTemplateKwargs =
        this.activeAdapter.id === "nanbeige-4.3" &&
        request.structuredToolCall === true &&
        request.chatTemplateKwargs?.enable_thinking === undefined
          ? { ...(request.chatTemplateKwargs ?? {}), enable_thinking: false }
          : request.chatTemplateKwargs;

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
        structuredToolCall: request.structuredToolCall,
        chatTemplateKwargs: mergedTemplateKwargs,
      });

      let rawJson: unknown;
      if (useStreaming) {
        payload.stream_options = { include_usage: true };
        rawJson = await postLoopbackSseChatCompletion(
          `${this.baseUrl}/v1/chat/completions`,
          payload,
          { signal: abortController.signal, onToken: request.onToken, onReasoningToken: request.onReasoningToken },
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
