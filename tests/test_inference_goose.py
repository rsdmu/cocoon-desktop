"""Automated unit and live runtime tests for @cocoon/inference and Goose v1.63.0."""

from __future__ import annotations

import json
import pathlib
import subprocess
import tempfile
from typing import Any

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
WORKSPACE_ROOT = REPO_ROOT.parent
INFERENCE_DIST_INDEX = REPO_ROOT / "packages" / "inference" / "dist" / "index.js"
GOOSE_BIN = WORKSPACE_ROOT / "data" / "runtime" / "darwin-arm64" / "goose"
SMALL_MODEL = WORKSPACE_ROOT / "data" / "models" / "Qwen3.5-2B-Q4_K_M.gguf"


def run_node_esm(script: str, timeout: int = 120) -> dict[str, Any]:
    """Executes an ESM Node snippet importing @cocoon/inference and parses JSON stdout."""
    assert INFERENCE_DIST_INDEX.is_file(), (
        f"Built @cocoon/inference entry not found at {INFERENCE_DIST_INDEX}; "
        "run `npm run build:inference` first."
    )
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )
    if proc.returncode != 0:
        raise AssertionError(
            f"Node test helper failed (exit={proc.returncode}):\n"
            f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
        )
    lines = [line for line in proc.stdout.strip().splitlines() if line.strip()]
    assert lines, f"Expected JSON output from Node helper, got empty stdout. STDERR:\n{proc.stderr}"
    return json.loads(lines[-1])


def test_goose_config_isolation_telemetry_and_extension_lockdown() -> None:
    """Verify gooseConfig.ts creates isolated GOOSE_PATH_ROOT and locks safety invariants."""
    with tempfile.TemporaryDirectory(prefix="cocoon-cfg-test-") as tmp_dir:
        goose_root = pathlib.Path(tmp_dir) / "isolated-goose"
        fake_model = pathlib.Path(tmp_dir) / "Qwen3.5-2B-Q4_K_M.gguf"
        fake_model.write_bytes(b"GGUF")

        script = f"""
import fs from "node:fs";
import {{ parse }} from "yaml";
import {{
  computeBoundedRuntimeSettings,
  detectHostHardware,
  materializeGooseConfig,
}} from {json.dumps(INFERENCE_DIST_INDEX.as_uri())};

const hw = detectHostHardware({{
  platform: "darwin",
  arch: "arm64",
  totalRamGb: 16,
  cpuCores: 8,
  gpuAccelerationSupported: true,
}});
const settings = computeBoundedRuntimeSettings("small", hw, {{
  preferredExecutionMode: "cpu",
}});
const mat = materializeGooseConfig({{
  goosePathRoot: {json.dumps(str(goose_root))},
  modelPath: {json.dumps(str(fake_model))},
  runtimeSettings: settings,
  mcpAdapters: {{
    cocoonDocx: {{
      description: "Cocoon Word DOCX adapter",
      cmd: "node",
      args: ["packages/adapters/docx/dist/server.js"],
    }},
    cocoonOffice: {{
      description: "Cocoon Office Python adapter",
      cmd: "python3",
      args: ["-m", "cocoon_office.server"],
    }},
  }},
}});

const parsedYaml = parse(fs.readFileSync(mat.configPath, "utf8"));
const parsedPerm = parse(fs.readFileSync(mat.permissionPath, "utf8"));
let blockedDeveloperError = null;
try {{
  materializeGooseConfig({{
    goosePathRoot: {json.dumps(str(goose_root))},
    modelPath: {json.dumps(str(fake_model))},
    runtimeSettings: settings,
    mcpAdapters: {{
      additional: [{{ id: "developer", description: "bad", cmd: "sh", args: [] }}],
    }},
  }});
}} catch (err) {{
  blockedDeveloperError = String(err.message || err);
}}

console.log(JSON.stringify({{
  dirsExist: {{
    config: fs.existsSync(mat.configDir),
    data: fs.existsSync(mat.dataDir),
    state: fs.existsSync(mat.stateDir),
    configFile: fs.existsSync(mat.configPath),
  }},
  parsedYaml,
  parsedPerm,
  env: mat.env,
  secretLength: mat.serverSecretKey.length,
  modelPath: mat.modelPath,
  blockedDeveloperError,
}}));
"""
        result = run_node_esm(script)
        assert all(result["dirsExist"].values())

        cfg = result["parsedYaml"]
        model_key = result["modelPath"]
        assert cfg["GOOSE_PROVIDER"] == "local"
        assert cfg["GOOSE_MODEL"] == model_key
        assert cfg["GOOSE_TELEMETRY_ENABLED"] is False
        assert cfg["GOOSE_DISABLE_KEYRING"] is True
        assert cfg["GOOSE_MODE"] == "approve"

        model_cfg = cfg["GOOSE_LOCAL_MODEL_SETTINGS"][model_key]
        assert model_cfg["context_size"] == 8192
        assert model_cfg["max_output_tokens"] == 2048
        assert model_cfg["n_gpu_layers"] == 0
        assert model_cfg["n_threads"] == 6
        assert model_cfg["enable_thinking"] is False
        assert model_cfg["n_batch"] == 512

        extensions = cfg["extensions"]
        for blocked in ("developer", "analyze", "apps", "extensionmanager", "scheduler", "summon", "tom"):
            assert blocked in extensions
            assert extensions[blocked]["enabled"] is False
            assert extensions[blocked]["type"] == "platform"

        assert extensions["cocoon-docx"]["enabled"] is True
        assert extensions["cocoon-docx"]["type"] == "stdio"
        assert extensions["cocoon-office"]["enabled"] is True
        assert extensions["cocoon-office"]["type"] == "stdio"
        assert "load_skill" in result["parsedPerm"]["user"]["never_allow"]

        env = result["env"]
        assert pathlib.Path(env["GOOSE_PATH_ROOT"]).resolve() == goose_root.resolve()
        assert env["GOOSE_TELEMETRY_OFF"] == "1"
        assert env["GOOSE_DISABLE_KEYRING"] == "1"
        assert env["GOOSE_PROVIDER"] == "local"
        assert env["GOOSE_MODEL"] == model_key
        assert env["HF_HUB_OFFLINE"] == "1"
        assert len(env["GOOSE_SERVER__SECRET_KEY"]) == 64
        assert result["secretLength"] == 64
        assert result["blockedDeveloperError"] is not None


def test_runtime_guard_bounds_for_8gb_16gb_32gb_and_single_model_invariant() -> None:
    """Verify runtimeGuard.ts bounds RAM/CPU cleanly and enforces maxLoadedModels = 1."""
    script = f"""
import {{
  SingleModelGuard,
  SingleModelInvariantError,
  buildDiagnosticsInfo,
  computeBoundedRuntimeSettings,
  detectHostHardware,
  recommendTierForHardware,
}} from {json.dumps(INFERENCE_DIST_INDEX.as_uri())};

const hw8 = detectHostHardware({{
  platform: "win32",
  arch: "x64",
  totalRamGb: 8,
  cpuCores: 4,
  gpuAccelerationSupported: false,
}});
const hw16 = detectHostHardware({{
  platform: "darwin",
  arch: "arm64",
  totalRamGb: 16,
  cpuCores: 8,
  gpuAccelerationSupported: true,
}});
const hw32 = detectHostHardware({{
  platform: "darwin",
  arch: "arm64",
  totalRamGb: 32,
  cpuCores: 16,
  gpuAccelerationSupported: true,
}});

const s8SmallAuto = computeBoundedRuntimeSettings("small", hw8, {{ preferredExecutionMode: "auto_gpu" }});
const s8Large = computeBoundedRuntimeSettings("large", hw8, {{ preferredExecutionMode: "cpu" }});
const s16MedGpu = computeBoundedRuntimeSettings("medium", hw16, {{ preferredExecutionMode: "auto_gpu" }});
const s16MedCpu = computeBoundedRuntimeSettings("medium", hw16, {{ preferredExecutionMode: "cpu" }});
const s16Large = computeBoundedRuntimeSettings("large", hw16, {{ preferredExecutionMode: "auto_gpu" }});
const s32Large = computeBoundedRuntimeSettings("large", hw32, {{ preferredExecutionMode: "auto_gpu" }});

const guard = new SingleModelGuard();
const releaseA = guard.acquire("/models/small.gguf");
let secondModelBlocked = false;
let concurrentSameBlocked = false;
try {{
  guard.acquire("/models/medium.gguf");
}} catch (err) {{
  secondModelBlocked = err instanceof SingleModelInvariantError;
}}
try {{
  guard.acquire("/models/small.gguf");
}} catch (err) {{
  concurrentSameBlocked = true;
}}
const loadedWhileBusy = guard.getLoadedModelCount();
releaseA();
const loadedAfterRelease = guard.getLoadedModelCount();

const diagnostics = buildDiagnosticsInfo({{
  appVersion: "0.1.0",
  settings: s16MedGpu,
  hardware: hw16,
  modelLoaded: true,
  approvedFolderCount: 2,
}});

console.log(JSON.stringify({{
  rec8: recommendTierForHardware(hw8),
  rec16: recommendTierForHardware(hw16),
  rec32: recommendTierForHardware(hw32),
  s8SmallAuto,
  s8Large,
  s16MedGpu,
  s16MedCpu,
  s16Large,
  s32Large,
  guardMax: guard.maxLoadedModels,
  secondModelBlocked,
  concurrentSameBlocked,
  loadedWhileBusy,
  loadedAfterRelease,
  diagnostics,
}}));
"""
    res = run_node_esm(script)
    assert res["rec8"] == "small"
    assert res["rec16"] == "medium"
    assert res["rec32"] == "large"

    # 8 GB Windows x64: CPU fallback + 2 threads (leaving 2 cores free) + tight cap on Large
    assert res["s8SmallAuto"]["maxLoadedModels"] == 1
    assert res["s8SmallAuto"]["executionMode"] == "cpu"
    assert res["s8SmallAuto"]["nGpuLayers"] == 0
    assert res["s8SmallAuto"]["nThreads"] == 2
    assert res["s8SmallAuto"]["contextSize"] == 8192
    assert any("falling back" in w.lower() for w in res["s8SmallAuto"]["warnings"])
    assert res["s8Large"]["contextSize"] == 4096
    assert any("targets 24 gb" in w.lower() for w in res["s8Large"]["warnings"])

    # 16 GB Apple Silicon: Metal auto_gpu (99 layers) vs explicit cpu (0 layers), 6 threads
    assert res["s16MedGpu"]["executionMode"] == "auto_gpu"
    assert res["s16MedGpu"]["nGpuLayers"] == 99
    assert res["s16MedGpu"]["nThreads"] == 6
    assert res["s16MedGpu"]["contextSize"] == 12288
    assert res["s16MedCpu"]["executionMode"] == "cpu"
    assert res["s16MedCpu"]["nGpuLayers"] == 0
    assert res["s16Large"]["contextSize"] == 8192

    # 32 GB 16-core Apple Silicon: Large tier capped at 16384 context and max 8 threads
    assert res["s32Large"]["contextSize"] == 16384
    assert res["s32Large"]["nThreads"] == 8
    assert res["s32Large"]["executionMode"] == "auto_gpu"
    assert res["s32Large"]["nGpuLayers"] == 99

    # Single conversational model invariant
    assert res["guardMax"] == 1
    assert res["secondModelBlocked"] is True
    assert res["concurrentSameBlocked"] is True
    assert res["loadedWhileBusy"] == 1
    assert res["loadedAfterRelease"] == 0

    # DiagnosticsInfo contract
    diag = res["diagnostics"]
    assert diag["telemetryEnabled"] is False
    assert diag["offlineMode"] is True
    assert diag["tier"] == "medium"
    assert diag["modelFilename"] == "Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf"
    assert diag["modelLicense"] == "Apache-2.0"
    assert diag["executionMode"] == "auto_gpu"
    assert diag["approvedFolderCount"] == 2


@pytest.mark.skipif(
    not (GOOSE_BIN.is_file() and SMALL_MODEL.is_file()),
    reason="Requires staged Goose v1.63.0 binary and Qwen3.5-2B-Q4_K_M.gguf",
)
def test_live_goose_v1_63_cpu_only_offline_smoke() -> None:
    """Run real Goose v1.63.0 + Qwen3.5-2B in CPU-only offline mode (n_gpu_layers=0)."""
    with tempfile.TemporaryDirectory(prefix="cocoon-live-run-") as tmp_dir:
        script = f"""
import {{ GooseRuntimeController }} from {json.dumps(INFERENCE_DIST_INDEX.as_uri())};

const controller = new GooseRuntimeController({{
  tier: "small",
  gooseBinaryPath: {json.dumps(str(GOOSE_BIN))},
  modelPath: {json.dumps(str(SMALL_MODEL))},
  goosePathRoot: {json.dumps(tmp_dir)},
  runtimeGuardOptions: {{
    preferredExecutionMode: "cpu",
    requestedContextTokens: 4096,
    requestedMaxOutputTokens: 64,
  }},
}});

const result = await controller.runPrompt("Reply with exactly one word: PONG", {{
  executionMode: "cpu",
  timeoutMs: 90_000,
}});
const diag = controller.getDiagnostics(1, true);

console.log(JSON.stringify({{
  text: result.text,
  exitCode: result.exitCode,
  executionMode: result.executionMode,
  durationMs: result.durationMs,
  loadedAfterRun: controller.getRuntimeGuard().getLoadedModelCount(),
  diag,
}}));
"""
        res = run_node_esm(script, timeout=110)
        assert res["exitCode"] == 0
        assert res["executionMode"] == "cpu"
        assert "PONG" in res["text"].upper()
        assert res["loadedAfterRun"] == 0
        assert res["diag"]["telemetryEnabled"] is False
        assert res["diag"]["offlineMode"] is True
        assert res["diag"]["executionMode"] == "cpu"


@pytest.mark.skipif(
    not (GOOSE_BIN.is_file() and SMALL_MODEL.is_file()),
    reason="Requires staged Goose v1.63.0 binary and Qwen3.5-2B-Q4_K_M.gguf",
)
def test_live_goose_serve_healthcheck_auth_and_clean_shutdown() -> None:
    """Spawn real `goose serve`, verify /status, X-Secret-Key auth enforcement, ACP handshake, and shutdown."""
    with tempfile.TemporaryDirectory(prefix="cocoon-live-serve-") as tmp_dir:
        script = f"""
import {{ GooseRuntimeController }} from {json.dumps(INFERENCE_DIST_INDEX.as_uri())};

const controller = new GooseRuntimeController({{
  tier: "small",
  gooseBinaryPath: {json.dumps(str(GOOSE_BIN))},
  modelPath: {json.dumps(str(SMALL_MODEL))},
  goosePathRoot: {json.dumps(tmp_dir)},
}});

const handle = await controller.startServer({{
  executionMode: "cpu",
  startupTimeoutMs: 20_000,
}});

let statusResult = null;
let healthResult = null;
let unauthAcpStatus = null;
let badSecretAcpStatus = null;
let initResult = null;
let sessionResult = null;
let concurrentRunRejected = false;
let afterStopConnectFailed = false;

try {{
  statusResult = await handle.client.checkHealth("/status");
  healthResult = await handle.client.checkHealth("/health");

  const unauthResp = await fetch(`${{handle.baseUrl}}/acp`, {{
    method: "POST",
    headers: {{ "Content-Type": "application/json" }},
    body: JSON.stringify({{ jsonrpc: "2.0", id: 1, method: "initialize", params: {{ protocolVersion: 1 }} }}),
  }});
  unauthAcpStatus = unauthResp.status;

  const badSecretResp = await fetch(`${{handle.baseUrl}}/acp`, {{
    method: "POST",
    headers: {{ "Content-Type": "application/json", "X-Secret-Key": "wrong-secret" }},
    body: JSON.stringify({{ jsonrpc: "2.0", id: 1, method: "initialize", params: {{ protocolVersion: 1 }} }}),
  }});
  badSecretAcpStatus = badSecretResp.status;

  initResult = await handle.client.initialize(15_000);
  sessionResult = await handle.client.createSession({{ cwd: {json.dumps(tmp_dir)} }});
  await handle.client.cancelSession(sessionResult.sessionId);

  try {{
    await controller.runPrompt("should be blocked while server active");
  }} catch (err) {{
    concurrentRunRejected = String(err.message || err).includes("single loaded model");
  }}
}} finally {{
  await controller.stopServer();
}}

try {{
  await fetch(`${{handle.baseUrl}}/status`, {{ signal: AbortSignal.timeout(1000) }});
}} catch {{
  afterStopConnectFailed = true;
}}

console.log(JSON.stringify({{
  port: handle.port,
  pid: handle.pid,
  statusResult,
  healthResult,
  unauthAcpStatus,
  badSecretAcpStatus,
  protocolVersion: initResult?.protocolVersion,
  connectionId: initResult?.connectionId,
  sessionId: sessionResult?.sessionId,
  sessionMode: sessionResult?.modes?.currentModeId,
  concurrentRunRejected,
  afterStopConnectFailed,
  loadedAfterStop: controller.getRuntimeGuard().getLoadedModelCount(),
}}));
"""
        res = run_node_esm(script, timeout=45)
        assert res["statusResult"]["ok"] is True
        assert res["statusResult"]["status"] == 200
        assert res["statusResult"]["body"] == "ok"
        assert res["healthResult"]["ok"] is True
        assert res["healthResult"]["status"] == 200

        # /acp enforces X-Secret-Key strictly
        assert res["unauthAcpStatus"] == 401
        assert res["badSecretAcpStatus"] == 401

        # Authenticated ACP initialize + session/new + cancelSession succeed
        assert res["protocolVersion"] == 1
        assert isinstance(res["connectionId"], str) and len(res["connectionId"]) > 0
        assert isinstance(res["sessionId"], str) and len(res["sessionId"]) > 0
        assert res["sessionMode"] == "approve"

        # Single loaded model invariant enforced while server is running
        assert res["concurrentRunRejected"] is True

        # Clean shutdown verified
        assert res["afterStopConnectFailed"] is True
        assert res["loadedAfterStop"] == 0
