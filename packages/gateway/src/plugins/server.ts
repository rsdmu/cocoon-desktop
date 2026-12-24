import path from "node:path";
import type { PluginManifest } from "@cocoon/shared";
import { McpClient, McpError, type McpTimings, type McpTool } from "./mcp.js";

/** One server of a plugin: started when needed, stopped when idle, started again with patience. */

export interface ServerTimings extends McpTimings {
  idleMs: number;
  backoffMs: number;
}

export const TIMINGS: ServerTimings = { startMs: 20_000, callMs: 60_000, killMs: 2_000, idleMs: 5 * 60_000, backoffMs: 1_000 };
const MAX_RESTARTS = 3;

export type ServerSpec = NonNullable<PluginManifest["mcpServers"]>[string];

export interface ServerOptions {
  spec: ServerSpec;
  dir: string;
  version: string;
  timings: ServerTimings;
  /** Read at each start: a setting may have changed. */
  settings: () => Record<string, string | boolean>;
  /** Throws when the files are not the ones that were installed. */
  verify: () => void;
  onTools: (tools: McpTool[]) => void;
  onFailed: (error: McpError, output: string) => void;
}

export class PluginServer {
  private client: McpClient | null = null;
  private starting: Promise<McpClient> | null = null;
  private idle: NodeJS.Timeout | undefined;
  private leaving: Promise<void> = Promise.resolve();
  private wake: (() => void) | null = null;
  private busy = 0;
  private crashes = 0;
  private stopped = false;
  private failure: McpError | null = null;

  constructor(private readonly options: ServerOptions) {}

  async call(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<{ text: string; isError: boolean }> {
    this.busy++;
    clearTimeout(this.idle);
    try {
      const client = await abortable(this.ensure(), signal);
      const result = await client.call(name, args, signal);
      this.crashes = 0;
      return result;
    } finally {
      this.busy--;
      this.rest();
    }
  }

  ensure(): Promise<McpClient> {
    if (this.stopped) return Promise.reject(new McpError("stopped"));
    if (this.failure) return Promise.reject(this.failure);
    if (this.client?.alive) return Promise.resolve(this.client);
    this.starting ??= this.launch().finally(() => {
      this.starting = null;
      this.rest();
    });
    return this.starting;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.idle);
    this.wake?.();
    await Promise.all([this.client?.stop(), this.leaving]);
  }

  private async launch(): Promise<McpClient> {
    for (;;) {
      if (this.crashes > 0) await this.pause(this.options.timings.backoffMs * 2 ** (this.crashes - 1));
      if (this.stopped) throw new McpError("stopped");
      try {
        this.options.verify();
      } catch {
        throw this.giveUp(new McpError("tampered"), "");
      }
      const client = this.create();
      this.client = client;
      try {
        const tools = await client.start();
        if (this.stopped) {
          await client.stop();
          throw new McpError("stopped");
        }
        this.options.onTools(tools);
        return client;
      } catch (error) {
        const cause = error instanceof McpError ? error : new McpError("crashed");
        if (this.stopped) throw new McpError("stopped");
        // A missing program or a server that never answers will not do better the next second.
        if (cause.reason === "crashed" && ++this.crashes <= MAX_RESTARTS) continue;
        throw this.giveUp(cause, client.errorOutput());
      }
    }
  }

  private create(): McpClient {
    const { spec, dir, version, timings } = this.options;
    const fill = (text: string) => text.replaceAll("${pluginDir}", dir);
    const env = this.environment();
    let command = spec.command.startsWith("${pluginDir}/") ? path.join(dir, spec.command.slice("${pluginDir}/".length)) : spec.command;
    if (command === "node") {
      // Cocoon brings its own Node: nothing to install, in the window as on the command line.
      command = process.execPath;
      env.ELECTRON_RUN_AS_NODE = "1";
    }
    const client: McpClient = new McpClient({
      command,
      args: (spec.args ?? []).map(fill),
      env,
      cwd: dir,
      version,
      timings,
      onExit: (error) => {
        if (this.client !== client) return;
        // The next use starts it again. After too many falls, the person is told.
        if (++this.crashes > MAX_RESTARTS) this.giveUp(error, client.errorOutput());
      },
      onToolsChanged: () => {
        client.listTools().then(
          (tools) => {
            if (!this.stopped && this.client === client) this.options.onTools(tools);
          },
          () => undefined, // The list we have stays good.
        );
      },
    });
    return client;
  }

  private environment(): Record<string, string> {
    // Python would write its cache in the plugin's folder, which must stay as installed.
    const env: Record<string, string> = { PYTHONDONTWRITEBYTECODE: "1" };
    const kept = ["PATH", "HOME", "LANG"];
    // Windows programs do not start without these.
    if (process.platform === "win32") kept.push("SystemRoot", "PATHEXT", "TEMP", "TMP", "USERPROFILE");
    for (const name of kept) {
      const value = process.env[name];
      if (value !== undefined) env[name] = value;
    }
    const settings = this.options.settings();
    for (const [name, text] of Object.entries(this.options.spec.env ?? {})) {
      env[name] = text.replace(/\$\{(pluginDir|setting\.([^}]*))\}/g, (_all, what: string, key: string) =>
        what === "pluginDir" ? this.options.dir : Object.hasOwn(settings, key) ? String(settings[key]) : "",
      );
    }
    return env;
  }

  private giveUp(error: McpError, output: string): McpError {
    this.failure = error;
    this.options.onFailed(error, output);
    return error;
  }

  private rest(): void {
    clearTimeout(this.idle);
    if (this.busy > 0 || this.starting || !this.client?.alive) return;
    this.idle = setTimeout(() => {
      const client = this.client;
      this.client = null;
      this.leaving = client?.stop() ?? this.leaving;
    }, this.options.timings.idleMs);
    this.idle.unref();
  }

  private pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      this.wake = done;
      function done(): void {
        clearTimeout(timer);
        resolve();
      }
    });
  }
}

/** The person can stop waiting for a server that starts; the server goes on starting. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Stopped", "AbortError"));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}
