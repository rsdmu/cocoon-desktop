import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { stringify as stringifyYaml } from "yaml";
import type { BoundedRuntimeSettings } from "./runtimeGuard.js";

/**
 * Goose v1.63.0 platform extensions that are default-enabled upstream and must
 * be explicitly disabled inside Cocoon so the model cannot execute shell
 * commands, self-enable extensions, or spawn unconstrained subagents.
 */
export const DISABLED_GOOSE_PLATFORM_EXTENSIONS = [
  "developer",
  "analyze",
  "apps",
  "extensionmanager",
  "scheduler",
  "summon",
  "tom",
] as const;

export interface StdioMcpAdapterSpec {
  id: "cocoon-docx" | "cocoon-office" | string;
  name?: string;
  description: string;
  cmd: string;
  args: string[];
  envs?: Record<string, string>;
  timeoutSeconds?: number;
  cwd?: string;
}

export interface GooseConfigOptions {
  goosePathRoot: string;
  modelPath: string;
  runtimeSettings: BoundedRuntimeSettings;
  mcpAdapters?: {
    cocoonDocx?: Omit<StdioMcpAdapterSpec, "id">;
    cocoonOffice?: Omit<StdioMcpAdapterSpec, "id">;
    additional?: StdioMcpAdapterSpec[];
  };
  serverSecretKey?: string;
}

export interface GooseSamplingSettings {
  type: "Temperature";
  temperature: number;
  top_k: number;
  top_p: number;
  min_p: number;
}

export interface GooseLocalModelSettingsEntry {
  context_size: number;
  max_output_tokens: number;
  n_gpu_layers: number;
  n_threads: number;
  enable_thinking: false;
  n_batch: number;
  sampling: GooseSamplingSettings;
}

export interface GoosePlatformExtensionEntry {
  enabled: false;
  type: "platform";
  name: string;
  display_name: string;
  description: string;
}

export interface GooseStdioExtensionEntry {
  enabled: true;
  type: "stdio";
  name: string;
  description: string;
  cmd: string;
  args: string[];
  envs: Record<string, string>;
  env_keys: string[];
  timeout: number;
  cwd?: string;
}

export type GooseExtensionConfigEntry =
  | GoosePlatformExtensionEntry
  | GooseStdioExtensionEntry;

export interface GooseConfigDocument {
  GOOSE_PROVIDER: "local";
  GOOSE_MODEL: string;
  GOOSE_TELEMETRY_ENABLED: false;
  GOOSE_DISABLE_KEYRING: true;
  GOOSE_MODE: "approve";
  GOOSE_LOCAL_MODEL_SETTINGS: Record<string, GooseLocalModelSettingsEntry>;
  extensions: Record<string, GooseExtensionConfigEntry>;
}

export interface MaterializedGooseEnvironment {
  goosePathRoot: string;
  configDir: string;
  configPath: string;
  permissionPath: string;
  dataDir: string;
  stateDir: string;
  modelPath: string;
  serverSecretKey: string;
  config: GooseConfigDocument;
  env: Record<string, string>;
}

export interface GooseLlamaServerConfigOptions {
  goosePathRoot: string;
  /** Local loopback llama-server base URL (e.g. `http://127.0.0.1:41234` or `http://127.0.0.1:41234/v1`). */
  llamaServerBaseUrl: string;
  /** Model identifier or filename served by llama-server. */
  modelName: string;
  mcpAdapters?: GooseConfigOptions["mcpAdapters"];
  serverSecretKey?: string;
  baseEnv?: NodeJS.ProcessEnv;
  extraEnv?: Record<string, string>;
}

export interface GooseLlamaServerConfigDocument {
  GOOSE_PROVIDER: "openai";
  GOOSE_MODEL: string;
  OPENAI_HOST: string;
  OPENAI_BASE_PATH: "v1/chat/completions";
  GOOSE_TELEMETRY_ENABLED: false;
  GOOSE_DISABLE_KEYRING: true;
  GOOSE_MODE: "approve";
  extensions: Record<string, GooseExtensionConfigEntry>;
}

export interface MaterializedGooseLlamaServerEnvironment {
  goosePathRoot: string;
  configDir: string;
  configPath: string;
  permissionPath: string;
  dataDir: string;
  stateDir: string;
  llamaServerBaseUrl: string;
  openAiBaseUrl: string;
  modelName: string;
  serverSecretKey: string;
  config: GooseLlamaServerConfigDocument;
  env: Record<string, string>;
}

/**
 * Generates a cryptographically strong 32-byte (64-hex-char) secret key for
 * authenticating loopback requests to `goose serve` via `X-Secret-Key`.
 */
export function generateServerSecretKey(): string {
  return crypto.randomBytes(32).toString("hex");
}

function formatDisplayName(extensionName: string): string {
  return extensionName.charAt(0).toUpperCase() + extensionName.slice(1);
}

function buildStdioExtensionEntry(
  spec: StdioMcpAdapterSpec,
): GooseStdioExtensionEntry {
  const entry: GooseStdioExtensionEntry = {
    enabled: true,
    type: "stdio",
    name: spec.name ?? spec.id,
    description: spec.description,
    cmd: spec.cmd,
    args: [...spec.args],
    envs: { ...(spec.envs ?? {}) },
    env_keys: [],
    timeout: spec.timeoutSeconds ?? 120,
  };
  if (spec.cwd) {
    entry.cwd = path.resolve(spec.cwd);
  }
  return entry;
}

/**
 * Builds the strict Goose `config.yaml` object locking local-only inference,
 * zero telemetry, disabled OS keyring inside Goose, approval mode, bounded
 * local model parameters, disabled developer/shell extensions, and optional
 * Cocoon stdio MCP adapters (`cocoon-docx`, `cocoon-office`).
 */
export function buildGooseConfigDocument(
  options: Omit<GooseConfigOptions, "goosePathRoot" | "serverSecretKey">,
): GooseConfigDocument {
  const absoluteModelPath = path.resolve(options.modelPath);
  const { runtimeSettings } = options;

  const extensions: Record<string, GooseExtensionConfigEntry> = {};
  for (const name of DISABLED_GOOSE_PLATFORM_EXTENSIONS) {
    extensions[name] = {
      enabled: false,
      type: "platform",
      name,
      display_name: formatDisplayName(name),
      description: `Disabled by Cocoon safety boundary (${name})`,
    };
  }

  if (options.mcpAdapters?.cocoonDocx) {
    extensions["cocoon-docx"] = buildStdioExtensionEntry({
      id: "cocoon-docx",
      ...options.mcpAdapters.cocoonDocx,
    });
  }

  if (options.mcpAdapters?.cocoonOffice) {
    extensions["cocoon-office"] = buildStdioExtensionEntry({
      id: "cocoon-office",
      ...options.mcpAdapters.cocoonOffice,
    });
  }

  if (options.mcpAdapters?.additional) {
    for (const adapter of options.mcpAdapters.additional) {
      if (
        (DISABLED_GOOSE_PLATFORM_EXTENSIONS as readonly string[]).includes(
          adapter.id.toLowerCase(),
        )
      ) {
        throw new Error(
          `Refusing to register blocked Goose extension "${adapter.id}".`,
        );
      }
      extensions[adapter.id] = buildStdioExtensionEntry(adapter);
    }
  }

  return {
    GOOSE_PROVIDER: "local",
    GOOSE_MODEL: absoluteModelPath,
    GOOSE_TELEMETRY_ENABLED: false,
    GOOSE_DISABLE_KEYRING: true,
    GOOSE_MODE: "approve",
    GOOSE_LOCAL_MODEL_SETTINGS: {
      [absoluteModelPath]: {
        context_size: runtimeSettings.contextSize,
        max_output_tokens: runtimeSettings.maxOutputTokens,
        n_gpu_layers: runtimeSettings.nGpuLayers,
        n_threads: runtimeSettings.nThreads,
        enable_thinking: false,
        n_batch: runtimeSettings.nBatch,
        sampling: {
          type: "Temperature",
          temperature: 0.2,
          top_k: 40,
          top_p: 0.9,
          min_p: 0.05,
        },
      },
    },
    extensions,
  };
}

/**
 * Constructs a sanitized spawn environment for Goose subprocesses, locking
 * offline mode, isolated GOOSE_PATH_ROOT, disabled telemetry/keyring, local
 * provider/model, and loopback server secret key.
 */
export function buildGooseSpawnEnv(params: {
  goosePathRoot: string;
  modelPath: string;
  serverSecretKey: string;
  baseEnv?: NodeJS.ProcessEnv;
  extraEnv?: Record<string, string>;
}): Record<string, string> {
  const absoluteRoot = path.resolve(params.goosePathRoot);
  const absoluteModelPath = path.resolve(params.modelPath);
  const sourceEnv = params.baseEnv ?? process.env;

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
  ];

  for (const key of passthroughKeys) {
    const value = sourceEnv[key];
    if (typeof value === "string" && value.length > 0) {
      cleanEnv[key] = value;
    }
  }

  if (params.extraEnv) {
    for (const [key, value] of Object.entries(params.extraEnv)) {
      cleanEnv[key] = value;
    }
  }

  // Enforce Cocoon non-negotiable runtime invariants last so callers cannot bypass them.
  cleanEnv.GOOSE_PATH_ROOT = absoluteRoot;
  cleanEnv.GOOSE_TELEMETRY_OFF = "1";
  cleanEnv.GOOSE_DISABLE_KEYRING = "1";
  cleanEnv.GOOSE_PROVIDER = "local";
  cleanEnv.GOOSE_MODEL = absoluteModelPath;
  cleanEnv.GOOSE_SERVER__SECRET_KEY = params.serverSecretKey;
  cleanEnv.HF_HUB_OFFLINE = "1";

  return cleanEnv;
}

/**
 * Materializes the isolated `GOOSE_PATH_ROOT` directory tree (`config/config.yaml`,
 * `data/`, `state/`) and returns the resulting config and spawn environment.
 */
export function materializeGooseConfig(
  options: GooseConfigOptions,
): MaterializedGooseEnvironment {
  const goosePathRoot = path.resolve(options.goosePathRoot);
  const configDir = path.join(goosePathRoot, "config");
  const dataDir = path.join(goosePathRoot, "data");
  const stateDir = path.join(goosePathRoot, "state");
  const configPath = path.join(configDir, "config.yaml");

  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });

  const modelPath = path.resolve(options.modelPath);
  const serverSecretKey = options.serverSecretKey ?? generateServerSecretKey();
  const config = buildGooseConfigDocument({
    modelPath,
    runtimeSettings: options.runtimeSettings,
    mcpAdapters: options.mcpAdapters,
  });

  const yamlText = stringifyYaml(config, {
    lineWidth: 0,
    simpleKeys: false,
  });
  fs.writeFileSync(configPath, yamlText, { encoding: "utf8", mode: 0o600 });

  // Block Goose's built-in `load_skill` tool (which ships online goose-docs instructions).
  const permissionPath = path.join(configDir, "permission.yaml");
  const permissionYaml = stringifyYaml(
    {
      user: {
        always_allow: [],
        ask_before: [],
        never_allow: ["load_skill"],
      },
    },
    { lineWidth: 0 },
  );
  fs.writeFileSync(permissionPath, permissionYaml, { encoding: "utf8", mode: 0o600 });

  const env = buildGooseSpawnEnv({
    goosePathRoot,
    modelPath,
    serverSecretKey,
  });

  return {
    goosePathRoot,
    configDir,
    configPath,
    permissionPath,
    dataDir,
    stateDir,
    modelPath,
    serverSecretKey,
    config,
    env,
  };
}

const ALLOWED_LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function normalizeLoopbackLlamaServerUrl(rawUrl: string): {
  originUrl: string;
  openAiBaseUrl: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid llama-server URL: "${rawUrl}"`);
  }
  if (parsed.protocol !== "http:") {
    throw new Error(
      `Refusing non-HTTP llama-server URL "${rawUrl}". Cocoon requires local http:// loopback transport.`,
    );
  }
  if (!ALLOWED_LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase())) {
    throw new Error(
      `Refusing non-loopback llama-server host "${parsed.hostname}". ` +
        "Cocoon only permits Goose to connect to local loopback 127.0.0.1 / localhost endpoints.",
    );
  }
  const originUrl = `${parsed.protocol}//${parsed.host}`;
  return {
    originUrl,
    openAiBaseUrl: `${originUrl}/v1`,
  };
}

function buildExtensionsMap(
  mcpAdapters?: GooseConfigOptions["mcpAdapters"],
): Record<string, GooseExtensionConfigEntry> {
  const extensions: Record<string, GooseExtensionConfigEntry> = {};
  for (const name of DISABLED_GOOSE_PLATFORM_EXTENSIONS) {
    extensions[name] = {
      enabled: false,
      type: "platform",
      name,
      display_name: formatDisplayName(name),
      description: `Disabled by Cocoon safety boundary (${name})`,
    };
  }

  if (mcpAdapters?.cocoonDocx) {
    extensions["cocoon-docx"] = buildStdioExtensionEntry({
      id: "cocoon-docx",
      ...mcpAdapters.cocoonDocx,
    });
  }

  if (mcpAdapters?.cocoonOffice) {
    extensions["cocoon-office"] = buildStdioExtensionEntry({
      id: "cocoon-office",
      ...mcpAdapters.cocoonOffice,
    });
  }

  if (mcpAdapters?.additional) {
    for (const adapter of mcpAdapters.additional) {
      if (
        (DISABLED_GOOSE_PLATFORM_EXTENSIONS as readonly string[]).includes(
          adapter.id.toLowerCase(),
        )
      ) {
        throw new Error(
          `Refusing to register blocked Goose extension "${adapter.id}".`,
        );
      }
      extensions[adapter.id] = buildStdioExtensionEntry(adapter);
    }
  }
  return extensions;
}

/**
 * Materializes an isolated `GOOSE_PATH_ROOT` configuring Goose v1.63.0 to connect
 * exclusively to Cocoon's local loopback `llama-server` (`http://127.0.0.1:<port>/v1`),
 * with zero telemetry (`GOOSE_TELEMETRY_OFF=1`), strict offline mode (`HF_HUB_OFFLINE=1`),
 * disabled shell/developer extensions, and approval-gated tool execution.
 */
export function materializeGooseWithLlamaServerConfig(
  options: GooseLlamaServerConfigOptions,
): MaterializedGooseLlamaServerEnvironment {
  const goosePathRoot = path.resolve(options.goosePathRoot);
  const configDir = path.join(goosePathRoot, "config");
  const dataDir = path.join(goosePathRoot, "data");
  const stateDir = path.join(goosePathRoot, "state");
  const configPath = path.join(configDir, "config.yaml");
  const permissionPath = path.join(configDir, "permission.yaml");

  const { originUrl, openAiBaseUrl } = normalizeLoopbackLlamaServerUrl(
    options.llamaServerBaseUrl,
  );
  const modelName = options.modelName.trim();
  if (!modelName) {
    throw new Error("modelName must be a non-empty string.");
  }

  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });

  const serverSecretKey = options.serverSecretKey ?? generateServerSecretKey();
  const config: GooseLlamaServerConfigDocument = {
    GOOSE_PROVIDER: "openai",
    GOOSE_MODEL: modelName,
    OPENAI_HOST: originUrl,
    OPENAI_BASE_PATH: "v1/chat/completions",
    GOOSE_TELEMETRY_ENABLED: false,
    GOOSE_DISABLE_KEYRING: true,
    GOOSE_MODE: "approve",
    extensions: buildExtensionsMap(options.mcpAdapters),
  };

  fs.writeFileSync(
    configPath,
    stringifyYaml(config, { lineWidth: 0, simpleKeys: false }),
    { encoding: "utf8", mode: 0o600 },
  );

  fs.writeFileSync(
    permissionPath,
    stringifyYaml(
      {
        user: {
          always_allow: [],
          ask_before: [],
          never_allow: ["load_skill"],
        },
      },
      { lineWidth: 0 },
    ),
    { encoding: "utf8", mode: 0o600 },
  );

  const env = buildGooseSpawnEnv({
    goosePathRoot,
    modelPath: modelName,
    serverSecretKey,
    baseEnv: options.baseEnv,
    extraEnv: options.extraEnv,
  });
  env.GOOSE_PROVIDER = "openai";
  env.GOOSE_MODEL = modelName;
  env.OPENAI_HOST = originUrl;
  env.OPENAI_BASE_PATH = "v1/chat/completions";
  env.OPENAI_API_BASE = openAiBaseUrl;
  env.OPENAI_API_KEY = "cocoon-local-offline";
  env.GOOSE_TELEMETRY_OFF = "1";
  env.GOOSE_DISABLE_KEYRING = "1";
  env.HF_HUB_OFFLINE = "1";
  env.NO_PROXY = "127.0.0.1,localhost";

  return {
    goosePathRoot,
    configDir,
    configPath,
    permissionPath,
    dataDir,
    stateDir,
    llamaServerBaseUrl: originUrl,
    openAiBaseUrl,
    modelName,
    serverSecretKey,
    config,
    env,
  };
}
