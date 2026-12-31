import path from "node:path";

/** What the engine is started with, and asked with: its own libraries first, no address outside. */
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
