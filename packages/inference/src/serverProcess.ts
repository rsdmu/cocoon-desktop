import { execFileSync, type ChildProcess } from "node:child_process";
import net from "node:net";
import path from "node:path";

export const PROCESS_STOP_GRACE_MS = 4_000;

export function findEphemeralLoopbackPort(host = "127.0.0.1"): Promise<number> {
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

export async function terminateProcess(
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

export function buildLlamaServerSpawnEnv(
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
  // The engine would add sentences of its own to what the model is told. By its environment: one that does not know it goes on.
  cleanEnv.LLAMA_ARG_PROMPT_HINTS = "off";
  cleanEnv.NO_PROXY = "127.0.0.1,localhost";
  cleanEnv.no_proxy = "127.0.0.1,localhost";
  return cleanEnv;
}
