import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { LlamaServerRuntime, RuntimeStartOptions } from "@cocoon/inference";
import { BOUNDED_RUNTIME_LIMITS, type DiagnosticsInfo, type TierId } from "@cocoon/shared";
import { parsePreferredTierEnv, readDiagnostics, readLicenseNotices } from "./diagnostics.js";
import type { RuntimePaths } from "./runtimePaths.js";

export interface SubprocessOutput {
  ok: boolean;
  code: number | null;
  stdout: string;
  stderr: string;
  cancelled?: boolean;
  json?: Record<string, unknown>;
}

export interface WarmLlamaSession {
  runtime: LlamaServerRuntime;
  maxOutputTokens: number;
  signal: AbortSignal;
  release: () => void;
}

/** The model that was asked for last: on its way while `loading`. */
interface WarmModel {
  key: string;
  loading: boolean;
  ready: Promise<unknown>;
}

interface DynamicInferenceModule {
  LlamaServerRuntime?: new (opts?: Record<string, unknown>) => LlamaServerRuntime;
  resolveLlamaServerBinary?: (opts?: Record<string, unknown>) => {
    path: string;
    release: string;
  };
  resolveRuntimeModel?: (opts?: Record<string, unknown>) => {
    tier: TierId;
    variantId: string;
    adapterId: string;
    modelPath: string;
    maxOutputTokens: number;
  };
}

/**
 * Runs the document tools (docx CLI, Python adapters) and keeps the local model warm
 * (`LlamaServerRuntime`, llama.cpp b13755). Everything it starts can be cancelled by its request.
 */
export class AdapterBridge {
  readonly paths: RuntimePaths;
  private readonly activeProcesses = new Map<string, ChildProcess>();
  private readonly activeAbortControllers = new Map<string, AbortController>();
  private readonly cancelledRequests = new Set<string>();
  /** The only one of this bridge: it holds one model, and a start waits for the stop before it. */
  private runtime: LlamaServerRuntime | null = null;
  private warm: WarmModel | null = null;
  /** It gave its memory to a meeting, and is not back yet. */
  isAway = false;
  /** Why the model did not start the last time. */
  startError: unknown = null;

  constructor(paths: RuntimePaths) {
    this.paths = paths;
  }

  get isLoaded(): boolean {
    return this.warm !== null;
  }

  /** Lets the model go, even while it loads. A request that waits for it asks again, unless it was cancelled. */
  async dispose(): Promise<void> {
    this.warm = null;
    await this.runtime?.stop().catch(() => undefined);
  }

  /** Gives back the memory of the model, unless it is at work: the next request starts it again. */
  async rest(): Promise<void> {
    if (this.activeAbortControllers.size > 0) return;
    this.isAway ||= this.warm !== null;
    await this.dispose();
  }

  /** Cocoon quits: no reader goes on without it. */
  async close(): Promise<void> {
    for (const requestId of [...this.activeProcesses.keys()]) this.cancel(requestId);
    await this.dispose();
  }

  isCancelled(requestId: string): boolean {
    return this.cancelledRequests.has(requestId);
  }

  cancel(requestId: string): void {
    this.cancelledRequests.add(requestId);
    const controller = this.activeAbortControllers.get(requestId);
    if (controller) {
      this.activeAbortControllers.delete(requestId);
      controller.abort();
    }
    const child = this.activeProcesses.get(requestId);
    if (!child) {
      return;
    }
    this.activeProcesses.delete(requestId);
    try {
      child.kill("SIGTERM");
      setTimeout(() => {
        if (child.exitCode === null && !child.killed) {
          try {
            child.kill("SIGKILL");
          } catch {
            // Process already exited
          }
        }
      }, 1500).unref();
    } catch {
      // Ignore already exited child
    }
  }

  clearCancellation(requestId: string): void {
    this.cancelledRequests.delete(requestId);
  }

  async runDocxCli(
    requestId: string,
    action: string,
    approvedRoots: string[],
    payload: Record<string, unknown>,
  ): Promise<SubprocessOutput> {
    if (!fs.existsSync(this.paths.docxCliPath)) {
      return {
        ok: false,
        code: null,
        stdout: "",
        stderr: "Word adapter CLI is not built yet.",
      };
    }

    const roots = Array.from(new Set(approvedRoots.filter(Boolean)));
    const args = [this.paths.docxCliPath, "--cli", action];
    if (roots.length > 0) {
      args.push("--roots", roots.join(","));
    }

    const out = await this.spawnProcess(
      requestId,
      process.execPath,
      args,
      {
        ELECTRON_RUN_AS_NODE: "1",
        COCOON_DATA_DIR: this.paths.dataDir,
      },
      JSON.stringify(payload),
    );
    if (out.json && out.json.ok === false) {
      return {
        ...out,
        ok: false,
        stderr:
          typeof (out.json.error as { message?: string } | undefined)?.message === "string"
            ? (out.json.error as { message: string }).message
            : out.stderr,
      };
    }
    return out;
  }

  async runPythonAdapter(
    requestId: string,
    command: string,
    payload: Record<string, unknown>,
  ): Promise<SubprocessOutput> {
    const envPythonOverride = process.env.COCOON_PYTHON_BIN?.trim();
    const pythonCmd =
      envPythonOverride ||
      this.paths.pythonBin ||
      (process.platform === "win32" ? "python" : "python3");

    const existingPathKey =
      process.platform === "win32"
        ? Object.keys(process.env).find((key) => key.toLowerCase() === "path") ?? "Path"
        : "PATH";
    const existingPathEntries = (process.env[existingPathKey] ?? process.env.PATH ?? "")
      .split(path.delimiter)
      .filter(Boolean);
    const prependedDirs = [
      this.paths.binDir,
      ...(path.isAbsolute(pythonCmd) ? [path.dirname(pythonCmd)] : []),
    ].filter(Boolean);
    const childPath = Array.from(
      new Set([...prependedDirs, ...existingPathEntries]),
    ).join(path.delimiter);

    const extraEnv: Record<string, string> = {
      PYTHONPATH: this.paths.pythonPath,
      COCOON_DATA_DIR: this.paths.dataDir,
      COCOON_TESSDATA_DIR: this.paths.tessdataDir,
      PYTHONUTF8: "1",
      PYTHONIOENCODING: "utf-8",
      [existingPathKey]: childPath,
    };

    const envTesseractOverride = process.env.COCOON_TESSERACT_BIN?.trim();
    if (envTesseractOverride) {
      extraEnv.COCOON_TESSERACT_BIN = envTesseractOverride;
    } else if (this.paths.tesseractBin && fs.existsSync(this.paths.tesseractBin)) {
      extraEnv.COCOON_TESSERACT_BIN = this.paths.tesseractBin;
    }

    if (process.platform === "linux") {
      const bundledLibDir = path.join(this.paths.cocoonRoot, "lib");
      const libDirs = [bundledLibDir, this.paths.binDir].filter((d) => d && fs.existsSync(d));
      if (libDirs.length > 0) {
        extraEnv.LD_LIBRARY_PATH = [
          ...libDirs,
          ...(process.env.LD_LIBRARY_PATH ? [process.env.LD_LIBRARY_PATH] : []),
        ].join(":");
      }
    }

    if (!envPythonOverride && path.isAbsolute(this.paths.pythonBin)) {
      extraEnv.PYTHONNOUSERSITE = "1";
      // What Python has compiled, or it does it again each time: in the app it would change what was signed.
      extraEnv.PYTHONPYCACHEPREFIX = path.join(this.paths.dataDir, "cache", "python");
    }

    const args = [
      "-m",
      "cocoon_adapters.cli",
      command,
      "--state-dir",
      this.paths.dataDir,
      "--tessdata-dir",
      this.paths.tessdataDir,
    ];

    const out = await this.spawnProcess(
      requestId,
      pythonCmd,
      args,
      extraEnv,
      JSON.stringify(payload),
    );
    if (out.json && out.json.ok === false) {
      return {
        ...out,
        ok: false,
        stderr:
          typeof (out.json.error as { message?: string } | undefined)?.message === "string"
            ? (out.json.error as { message: string }).message
            : out.stderr,
      };
    }
    return out;
  }

  /**
   * The model of this computer, started if it is not running yet and kept for the next request.
   * Null when the engine or the model files are not there, or when it could not start.
   */
  async acquireWarmLlamaSession(requestId: string): Promise<WarmLlamaSession | null> {
    if (this.isCancelled(requestId) || !fs.existsSync(this.paths.inferenceEntryPath)) {
      return null;
    }
    let mod: DynamicInferenceModule;
    try {
      mod = (await import(pathToFileURL(this.paths.inferenceEntryPath).href)) as DynamicInferenceModule;
    } catch {
      return null;
    }
    if (this.isCancelled(requestId) || !mod.LlamaServerRuntime || !mod.resolveLlamaServerBinary || !mod.resolveRuntimeModel) {
      return null;
    }
    const manifestPath = fs.existsSync(this.paths.manifestPath) ? this.paths.manifestPath : undefined;
    let binary: { path: string; release: string };
    let resolvedModel: { tier: TierId; variantId: string; adapterId: string; modelPath: string; tuningPath?: string; maxOutputTokens: number };
    try {
      binary = mod.resolveLlamaServerBinary({ resourcesPath: this.paths.cocoonRoot });
      resolvedModel = mod.resolveRuntimeModel({
        tier: parsePreferredTierEnv(),
        manifestPath,
        resourcesPath: this.paths.cocoonRoot,
        modelsDir: this.paths.modelsDir,
        stateDir: this.paths.dataDir,
      });
    } catch {
      return null;
    }

    const runtime = (this.runtime ??= new mod.LlamaServerRuntime());
    const key = `${binary.path}|${resolvedModel.modelPath}`;
    let warm = this.warm;
    if (warm?.key !== key || !(warm.loading || runtime.isRunning())) {
      warm = this.warm = load(runtime, key, {
        tier: resolvedModel.tier,
        variantId: resolvedModel.variantId,
        modelPath: resolvedModel.modelPath,
        tuningPath: process.env.COCOON_TUNING_PATH ?? resolvedModel.tuningPath,
        adapterId: resolvedModel.adapterId,
        binaryPath: binary.path,
        manifestPath,
        resourcesPath: this.paths.cocoonRoot,
        modelsDir: this.paths.modelsDir,
        stateDir: this.paths.dataDir,
      });
    }
    const abortController = new AbortController();
    this.activeAbortControllers.set(requestId, abortController);
    const onAbort = () => { runtime.cancelActiveRequest(); };
    abortController.signal.addEventListener("abort", onAbort, { once: true });
    const release = () => {
      abortController.signal.removeEventListener("abort", onAbort);
      this.activeAbortControllers.delete(requestId);
    };

    try {
      await warm.ready;
      this.startError = null;
      this.isAway = false;
      return { runtime, maxOutputTokens: resolvedModel.maxOutputTokens, signal: abortController.signal, release };
    } catch (error) {
      release();
      this.startError = error;
      // Let go while it loaded, for other files: this request takes the model that is there now.
      return this.warm === warm ? null : this.acquireWarmLlamaSession(requestId);
    }
  }

  getDiagnostics(appVersion: string, approvedFolderCount: number, offlineMode: boolean): DiagnosticsInfo {
    return readDiagnostics(this.paths, appVersion, approvedFolderCount, offlineMode);
  }

  readLicenseNotices(): string {
    return readLicenseNotices(this.paths);
  }

  private spawnProcess(
    requestId: string,
    command: string,
    args: string[],
    extraEnv: Record<string, string>,
    stdinText?: string,
  ): Promise<SubprocessOutput> {
    if (this.isCancelled(requestId)) {
      return Promise.resolve({
        ok: false,
        code: null,
        stdout: "",
        stderr: "Task cancelled by user.",
        cancelled: true,
      });
    }

    return new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      let finished = false;

      const child = spawn(command, args, {
        env: { ...process.env, ...extraEnv },
        stdio: ["pipe", "pipe", "pipe"],
      });

      this.activeProcesses.set(requestId, child);

      const timer = setTimeout(() => {
        if (!finished) {
          this.cancel(requestId);
        }
      }, BOUNDED_RUNTIME_LIMITS.defaultToolTimeoutMs);
      timer.unref();

      // A letter with an accent takes two bytes, and they may come in two pieces.
      child.stdout?.setEncoding("utf8").on("data", (piece: string) => {
        stdout += piece;
      });
      child.stderr?.setEncoding("utf8").on("data", (piece: string) => {
        stderr += piece;
      });

      const finalize = (code: number | null, errText?: string) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        this.activeProcesses.delete(requestId);
        const cancelled = this.isCancelled(requestId);
        const combinedErr = errText ? `${stderr}\n${errText}`.trim() : stderr.trim();
        let parsedJson: Record<string, unknown> | undefined;
        try {
          const trimmed = stdout.trim();
          if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            const parsed = JSON.parse(trimmed);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              parsedJson = parsed as Record<string, unknown>;
            }
          }
        } catch {
          // Non-JSON stdout is fine
        }
        resolve({
          ok: !cancelled && code === 0,
          code,
          stdout: stdout.trim(),
          stderr: combinedErr,
          cancelled,
          json: parsedJson,
        });
      };

      child.on("error", (err) => finalize(null, err.message));
      child.on("close", (code) => finalize(code));
      child.stdin?.on("error", () => {
        // Ignore EPIPE when a fast subprocess exits before consuming stdin.
      });

      if (stdinText !== undefined) {
        child.stdin?.write(stdinText);
      }
      child.stdin?.end();
    });
  }
}

function load(runtime: LlamaServerRuntime, key: string, options: RuntimeStartOptions): WarmModel {
  void runtime.stop();
  const warm = { key, loading: true, ready: runtime.start(options) };
  const settled = () => { warm.loading = false; };
  warm.ready.then(settled, settled);
  return warm;
}
