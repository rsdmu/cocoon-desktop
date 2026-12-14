"""Automated unit and live runtime tests for LlamaServerRuntime (llama.cpp b13171),
runtimeResolver, benchmarkRunner, Qwen4 lazy SSD PLE loading, and AdapterBridge integration."""

from __future__ import annotations

import json
import os
import pathlib
import subprocess
import tempfile
from typing import Any

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
WORKSPACE_ROOT = REPO_ROOT.parent
INFERENCE_DIST_INDEX = REPO_ROOT / "packages" / "inference" / "dist" / "index.js"
ADAPTER_BRIDGE_DIST = (
    REPO_ROOT / "packages" / "desktop" / "dist" / "main" / "adapterBridge.js"
)
MANIFEST_PATH = REPO_ROOT / "manifests" / "models.v1.json"
MODELS_DIR = WORKSPACE_ROOT / "data" / "models"

NANBEIGE_MODEL = MODELS_DIR / "Nanbeige4.3-3B-Q4_K_M.gguf"
INKLING_MODEL = MODELS_DIR / "Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf"
QWEN4_MODEL = MODELS_DIR / "Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf"
QWEN4_PLE_SHARD = MODELS_DIR / "Qwen4-35B-A3B-ngram-Q8_0.gguf"

QWEN4_MODEL_EXPECTED_BYTES = 15_537_914_144
QWEN4_PLE_EXPECTED_BYTES = 21_760_487_616


def run_node_esm(
    script: str,
    timeout: int = 240,
    extra_env: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Executes an ESM Node snippet importing built Cocoon modules and parses the last JSON line."""
    assert INFERENCE_DIST_INDEX.is_file(), (
        f"Built @cocoon/inference entry not found at {INFERENCE_DIST_INDEX}; "
        "run `npm run build:inference` first."
    )
    env = {**os.environ, "HF_HUB_OFFLINE": "1", "LLAMA_OFFLINE": "1"}
    if extra_env:
        env.update(extra_env)
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=str(REPO_ROOT),
        env=env,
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
    assert lines, (
        f"Expected JSON output from Node helper, got empty stdout. STDERR:\n{proc.stderr}"
    )
    return json.loads(lines[-1])


def test_runtime_resolver_all_6_platforms_goose_bridge_and_desktop_diagnostics() -> None:
    """Verify 6-platform llama-server resolution, Goose+llama-server loopback config, and AdapterBridge diagnostics."""
    with tempfile.TemporaryDirectory(prefix="cocoon-resolver-test-") as tmp_dir:
        tmp = pathlib.Path(tmp_dir)
        ws = tmp / "workspace"
        res_dir = tmp / "packaged-resources"
        path_dir = tmp / "sys-path"
        goose_root = tmp / "goose-llama"
        desktop_data = tmp / "desktop-data"

        platforms = [
            ("macos-arm64", "llama-server"),
            ("macos-x64", "llama-server"),
            ("windows-x64", "llama-server.exe"),
            ("windows-arm64", "llama-server.exe"),
            ("linux-x64", "llama-server"),
            ("linux-arm64", "llama-server"),
        ]
        for plat, bin_name in platforms:
            nested = ws / "data" / "runtime" / "llama-b13171" / plat / "llama-b13171"
            nested.mkdir(parents=True, exist_ok=True)
            (nested / bin_name).write_text("stub-bin", encoding="utf-8")

        (res_dir / "bin").mkdir(parents=True, exist_ok=True)
        (res_dir / "bin" / "llama-server").write_text("res-bin", encoding="utf-8")
        path_dir.mkdir(parents=True, exist_ok=True)
        (path_dir / "llama-server").write_text("path-bin", encoding="utf-8")
        explicit_bin = tmp / "explicit-llama-server"
        explicit_bin.write_text("explicit-bin", encoding="utf-8")

        script = f"""
import fs from "node:fs";
import {{ parse }} from "yaml";
import {{
  SUPPORTED_RUNTIME_PLATFORMS,
  getLlamaServerBinaryName,
  materializeGooseWithLlamaServerConfig,
  resolveLlamaServerBinary,
}} from {json.dumps(INFERENCE_DIST_INDEX.as_uri())};
import {{
  AdapterBridge,
  resolveRuntimePaths,
}} from {json.dumps(ADAPTER_BRIDGE_DIST.as_uri())};

// 1. Recursive dev workspace resolution across all 6 platforms
const workspaceResolved = {{}};
for (const platformId of SUPPORTED_RUNTIME_PLATFORMS) {{
  workspaceResolved[platformId] = resolveLlamaServerBinary({{
    platformId,
    workspaceRoots: [{json.dumps(str(ws))}],
    searchPath: false,
    env: {{}},
  }});
}}

// 2. Precedence: explicit > env > resources > workspace > PATH
const fromExplicit = resolveLlamaServerBinary({{
  explicitPath: {json.dumps(str(explicit_bin))},
  resourcesPath: {json.dumps(str(res_dir))},
  workspaceRoots: [{json.dumps(str(ws))}],
  env: {{ COCOON_LLAMA_SERVER_BIN: {json.dumps(str(path_dir / "llama-server"))} }},
}});
const fromEnv = resolveLlamaServerBinary({{
  resourcesPath: {json.dumps(str(res_dir))},
  workspaceRoots: [{json.dumps(str(ws))}],
  env: {{ COCOON_LLAMA_SERVER_BIN: {json.dumps(str(explicit_bin))} }},
}});
const fromResources = resolveLlamaServerBinary({{
  platformId: "macos-arm64",
  resourcesPath: {json.dumps(str(res_dir))},
  workspaceRoots: [{json.dumps(str(ws))}],
  env: {{}},
}});
const fromPath = resolveLlamaServerBinary({{
  platformId: "linux-x64",
  workspaceRoots: [{json.dumps(str(tmp / "empty-ws"))}],
  env: {{ PATH: {json.dumps(str(path_dir))} }},
}});
const hostStaged = resolveLlamaServerBinary();

// 3. Goose + local loopback llama-server config materialization + non-loopback rejection
const gooseLlama = materializeGooseWithLlamaServerConfig({{
  goosePathRoot: {json.dumps(str(goose_root))},
  llamaServerBaseUrl: "http://127.0.0.1:41999",
  modelName: "Nanbeige4.3-3B-Q4_K_M.gguf",
}});
const parsedGooseYaml = parse(fs.readFileSync(gooseLlama.configPath, "utf8"));
let remoteBlocked = false;
try {{
  materializeGooseWithLlamaServerConfig({{
    goosePathRoot: {json.dumps(str(goose_root))},
    llamaServerBaseUrl: "https://api.example.com",
    modelName: "Nanbeige4.3-3B-Q4_K_M.gguf",
  }});
}} catch {{
  remoteBlocked = true;
}}

// 4. Desktop resolveRuntimePaths manifestPath + AdapterBridge.getDiagnostics
const runtimePaths = resolveRuntimePaths({json.dumps(str(desktop_data))});
const bridge = new AdapterBridge(runtimePaths);
const diag = bridge.getDiagnostics("0.2.0", 3, true);

console.log(JSON.stringify({{
  supportedCount: SUPPORTED_RUNTIME_PLATFORMS.length,
  winName: getLlamaServerBinaryName("windows-arm64"),
  macName: getLlamaServerBinaryName("macos-arm64"),
  workspaceResolved,
  fromExplicit,
  fromEnv,
  fromResources,
  fromPath,
  hostStaged,
  gooseLlamaEnv: gooseLlama.env,
  gooseOpenAiBaseUrl: gooseLlama.openAiBaseUrl,
  parsedGooseYaml,
  remoteBlocked,
  manifestPath: runtimePaths.manifestPath,
  manifestExists: fs.existsSync(runtimePaths.manifestPath),
  diag,
}}));
"""
        res = run_node_esm(script, timeout=60)
        assert res["supportedCount"] == 6
        assert res["winName"] == "llama-server.exe"
        assert res["macName"] == "llama-server"

        for plat, bin_name in platforms:
            entry = res["workspaceResolved"][plat]
            assert entry["source"] == "workspace"
            assert entry["binaryName"] == bin_name
            assert entry["path"].endswith(f"llama-b13171/{bin_name}")

        assert res["fromExplicit"]["source"] == "explicit"
        assert res["fromEnv"]["source"] == "env"
        assert res["fromResources"]["source"] == "resources"
        assert res["fromPath"]["source"] == "path"
        assert pathlib.Path(res["hostStaged"]["path"]).is_file()

        assert res["gooseOpenAiBaseUrl"] == "http://127.0.0.1:41999/v1"
        assert res["gooseLlamaEnv"]["GOOSE_TELEMETRY_OFF"] == "1"
        assert res["gooseLlamaEnv"]["HF_HUB_OFFLINE"] == "1"
        assert res["gooseLlamaEnv"]["OPENAI_API_BASE"] == "http://127.0.0.1:41999/v1"
        assert res["parsedGooseYaml"]["GOOSE_TELEMETRY_ENABLED"] is False
        assert res["parsedGooseYaml"]["extensions"]["developer"]["enabled"] is False
        assert res["remoteBlocked"] is True

        assert res["manifestExists"] is True
        assert res["manifestPath"].endswith("manifests/models.v1.json")
        assert res["diag"]["telemetryEnabled"] is False
        assert res["diag"]["offlineMode"] is True
        assert res["diag"]["tier"] in {"small", "medium", "large"}
        assert res["diag"]["executionMode"] in {"cpu", "auto_gpu"}
        assert res["diag"]["approvedFolderCount"] == 3


def test_qwen4_lazy_ple_args_preflight_guard_and_single_model_invariant() -> None:
    """Assert Qwen4 --ple + --lazy-mode on (never --no-mmap), pre-flight memory block, and single-model guard."""
    with tempfile.TemporaryDirectory(prefix="cocoon-qwen4-plan-") as tmp_dir:
        tmp = pathlib.Path(tmp_dir)
        fake_qwen_model = tmp / "Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf"
        fake_qwen_ple = tmp / "Qwen4-35B-A3B-ngram-Q8_0.gguf"
        fake_qwen_model.write_bytes(b"GGUF")
        fake_qwen_ple.write_bytes(b"GGUF-PLE")

        script = f"""
import {{
  LlamaServerRuntime,
  MemoryPreflightError,
  SingleModelGuard,
  SingleModelInvariantError,
  buildLlamaServerLaunchPlan,
}} from {json.dumps(INFERENCE_DIST_INDEX.as_uri())};

const qwenPlan = buildLlamaServerLaunchPlan({{
  tier: "large",
  modelPath: {json.dumps(str(fake_qwen_model))},
  pleShardPath: {json.dumps(str(fake_qwen_ple))},
  manifestPath: {json.dumps(str(MANIFEST_PATH))},
  hardwareOverrides: {{
    platformId: "macos-arm64",
    totalRamGb: 32,
    freeRamGb: 24,
    cpuCores: 12,
    gpu: {{ available: true, backend: "metal", name: "Apple M2 Max", vramGb: 24, unifiedMemory: true }},
    storage: {{ targetDir: {json.dumps(str(tmp))}, freeDiskGb: 100, isSsd: true, detectionMethod: "test" }},
  }},
  skipHardwareHostProbes: true,
}});

// Low-RAM host (4 GB) must fail pre-flight check BEFORE launching llama-server
const runtime = new LlamaServerRuntime();
let preflightBlocked = false;
let preflightReason = "";
try {{
  await runtime.start({{
    tier: "large",
    modelPath: {json.dumps(str(fake_qwen_model))},
    pleShardPath: {json.dumps(str(fake_qwen_ple))},
    manifestPath: {json.dumps(str(MANIFEST_PATH))},
    hardwareOverrides: {{
      platformId: "windows-x64",
      totalRamGb: 4,
      freeRamGb: 2,
      cpuCores: 4,
      gpu: {{ available: false, backend: "none", name: "none", vramGb: 0, unifiedMemory: false }},
      storage: {{ targetDir: {json.dumps(str(tmp))}, freeDiskGb: 50, isSsd: true, detectionMethod: "test" }},
    }},
    skipHardwareHostProbes: true,
  }});
}} catch (err) {{
  preflightBlocked = err instanceof MemoryPreflightError;
  preflightReason = String(err.message || err);
}}

// SingleModelGuard enforces one loaded conversational model at a time
const guard = new SingleModelGuard();
guard.bindPersistentModel("/models/Nanbeige4.3-3B-Q4_K_M.gguf");
let secondModelBlocked = false;
try {{
  guard.bindPersistentModel("/models/Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf");
}} catch (err) {{
  secondModelBlocked = err instanceof SingleModelInvariantError;
}}
guard.releasePersistentModel();

console.log(JSON.stringify({{
  adapterId: qwenPlan.adapter.id,
  useLazyPleSsd: qwenPlan.launchContext.useLazyPleSsd,
  memoryFits: qwenPlan.memoryCheck.fits,
  args: qwenPlan.args,
  preflightBlocked,
  preflightReason,
  secondModelBlocked,
}}));
"""
        res = run_node_esm(script, timeout=60)
        args: list[str] = res["args"]
        assert res["adapterId"] == "qwen4-35b-a3b"
        assert res["useLazyPleSsd"] is True
        assert res["memoryFits"] is True

        # Required Qwen4 lazy PLE SSD flags & strict non-usage of --no-mmap
        assert "--ple" in args
        assert pathlib.Path(args[args.index("--ple") + 1]).resolve() == fake_qwen_ple.resolve()
        assert "--lazy-mode" in args
        assert args[args.index("--lazy-mode") + 1] == "on"
        assert "--no-mmap" not in args

        # Required Cocoon offline + caching + UI-lockdown flags
        assert "--offline" in args
        assert "--jinja" in args
        assert "--cache-prompt" in args
        assert "--cache-reuse" in args
        assert args[args.index("--cache-reuse") + 1] == "256"
        assert "--fit" in args
        assert args[args.index("--fit") + 1] == "on"
        assert "--no-webui" in args

        # Pre-flight memory guard & single-model invariant
        assert res["preflightBlocked"] is True
        assert "ram" in res["preflightReason"].lower()
        assert res["secondModelBlocked"] is True


@pytest.mark.skipif(
    not NANBEIGE_MODEL.is_file(),
    reason=f"Requires {NANBEIGE_MODEL} on disk",
)
def test_automatic_gpu_to_cpu_fallback_recorded_in_health() -> None:
    """Simulate Metal GPU OOM on initial launch and verify clean automatic retry with -ngl 0."""
    with tempfile.TemporaryDirectory(prefix="cocoon-fallback-test-") as tmp_dir:
        tmp = pathlib.Path(tmp_dir)
        wrapper_path = tmp / "fake-oom-llama-server.sh"
        script = f"""
import fs from "node:fs";
import {{
  LlamaServerRuntime,
  resolveLlamaServerBinaryPath,
}} from {json.dumps(INFERENCE_DIST_INDEX.as_uri())};

const realBin = resolveLlamaServerBinaryPath();
const wrapper = {json.dumps(str(wrapper_path))};
const sh = [
  "#!/bin/sh",
  'prev=""',
  'for arg in "$@"; do',
  '  if [ "$prev" = "-ngl" ] && [ "$arg" != "0" ]; then',
  '    echo "ggml_metal_buffer_init: simulated GPU OOM" >&2',
  "    exit 1",
  "  fi",
  '  prev="$arg"',
  "done",
  'exec "' + realBin + '" "$@"',
].join("\\n") + "\\n";
fs.writeFileSync(wrapper, sh, {{ mode: 0o755 }});

const runtime = new LlamaServerRuntime();
try {{
  const health = await runtime.start({{
    tier: "small",
    modelPath: {json.dumps(str(NANBEIGE_MODEL))},
    binaryPath: wrapper,
    manifestPath: {json.dumps(str(MANIFEST_PATH))},
    contextTokens: 2048,
    maxOutputTokens: 128,
    forceCpu: false,
    startupTimeoutMs: 90_000,
  }});
  const reply = await runtime.chatCompletion({{
    messages: [{{ role: "user", content: "Reply with exactly one word: OK" }}],
    maxTokens: 64,
    temperature: 0.0,
    seed: 42,
  }});
  console.log(JSON.stringify({{
    health,
    replyContent: reply.content,
    replyMode: reply.executionMode,
  }}));
}} finally {{
  await runtime.stop();
}}
"""
        res = run_node_esm(script, timeout=150)
        health = res["health"]
        assert health["status"] == "ready"
        assert health["requestedExecutionMode"] == "gpu"
        assert health["executionMode"] == "cpu"
        assert health["cpuFallbackTriggered"] is True
        assert "simulated gpu oom" in (health.get("cpuFallbackReason") or "").lower()
        assert health["gpuLayers"] == 0
        assert "-ngl" in health["launchArgs"]
        assert health["launchArgs"][health["launchArgs"].index("-ngl") + 1] == "0"
        assert res["replyMode"] == "cpu"


@pytest.mark.skipif(
    not NANBEIGE_MODEL.is_file(),
    reason=f"Requires {NANBEIGE_MODEL} on disk",
)
def test_live_nanbeige_cpu_and_metal_french_tool_call_and_benchmark() -> None:
    """Run real LlamaServerRuntime + Nanbeige4.3-3B in BOTH CPU (-ngl 0) and Metal (-ngl 99) modes."""
    script = f"""
import {{
  LlamaServerRuntime,
  runRuntimeBenchmark,
}} from {json.dumps(INFERENCE_DIST_INDEX.as_uri())};

async function runMode(forceCpu) {{
  const runtime = new LlamaServerRuntime();
  try {{
    const health = await runtime.start({{
      tier: "small",
      modelPath: {json.dumps(str(NANBEIGE_MODEL))},
      manifestPath: {json.dumps(str(MANIFEST_PATH))},
      forceCpu,
      contextTokens: 4096,
      maxOutputTokens: 1024,
      startupTimeoutMs: 120_000,
    }});
    const report = await runRuntimeBenchmark(runtime, {{
      maxTokens: 1024,
      timeoutMs: 180_000,
      seed: 42,
    }});
    return {{ health, report }};
  }} finally {{
    await runtime.stop();
  }}
}}

const cpuRun = await runMode(true);
const metalRun = await runMode(false);
console.log(JSON.stringify({{ cpuRun, metalRun }}));
"""
    res = run_node_esm(script, timeout=360)

    for label, run, expected_mode, expected_ngl in [
        ("Nanbeige4.3-3B CPU", res["cpuRun"], "cpu", "0"),
        ("Nanbeige4.3-3B Metal", res["metalRun"], "gpu", "99"),
    ]:
        health = run["health"]
        report = run["report"]
        args: list[str] = health["launchArgs"]

        assert health["status"] == "ready", f"{label}: runtime not ready"
        assert health["executionMode"] == expected_mode
        assert args[args.index("-ngl") + 1] == expected_ngl
        assert "--offline" in args
        assert "--jinja" in args
        assert "--cache-prompt" in args
        assert "--no-webui" in args

        assert report["memoryCheck"]["fits"] is True
        assert report["executionMode"] == expected_mode
        assert report["adapterId"] == "nanbeige-4.3"
        assert report["coldStartupMs"] > 0
        assert report["ttftMs"] > 0
        assert report["promptTokensPerSecond"] > 0
        assert report["tokensPerSecond"] > 0
        assert report["peakRssMb"] is not None and report["peakRssMb"] > 0

        fr = report["checks"]["frenchDrafting"]
        tc = report["checks"]["structuredToolCalling"]
        assert fr["passed"] is True, f"{label} French check failed: {fr}"
        assert tc["passed"] is True, f"{label} Tool-call check failed: {tc}"
        assert report["overallPassed"] is True

        print(
            f"\n[BENCH {label}] mode={report['executionMode']} "
            f"cold={report['coldStartupMs']}ms ttft={report['ttftMs']}ms "
            f"pp={report['promptTokensPerSecond']} tok/s "
            f"tg={report['tokensPerSecond']} tok/s "
            f"peakRSS={report['peakRssMb']} MiB "
            f"french=PASS toolCall={tc['details']['toolName']}({tc['details']['source']})"
        )


@pytest.mark.skipif(
    not INKLING_MODEL.is_file(),
    reason=f"Requires {INKLING_MODEL} on disk",
)
def test_live_inkling_2_mini_french_tool_call_and_benchmark() -> None:
    """Run real LlamaServerRuntime + Inkling-2-Mini (16 GB tier) with French & tool-calling benchmark."""
    script = f"""
import {{
  LlamaServerRuntime,
  runRuntimeBenchmark,
}} from {json.dumps(INFERENCE_DIST_INDEX.as_uri())};

const runtime = new LlamaServerRuntime();
try {{
  const health = await runtime.start({{
    tier: "medium",
    modelPath: {json.dumps(str(INKLING_MODEL))},
    manifestPath: {json.dumps(str(MANIFEST_PATH))},
    contextTokens: 4096,
    maxOutputTokens: 768,
    startupTimeoutMs: 180_000,
  }});
  const report = await runRuntimeBenchmark(runtime, {{
    maxTokens: 768,
    timeoutMs: 180_000,
    seed: 42,
  }});
  console.log(JSON.stringify({{ health, report }}));
}} finally {{
  await runtime.stop();
}}
"""
    res = run_node_esm(script, timeout=360)
    health = res["health"]
    report = res["report"]

    assert health["status"] == "ready"
    assert report["adapterId"] == "inkling-2-mini"
    assert report["memoryCheck"]["fits"] is True
    assert report["coldStartupMs"] > 0
    assert report["ttftMs"] > 0
    assert report["promptTokensPerSecond"] > 0
    assert report["tokensPerSecond"] > 0
    assert report["peakRssMb"] is not None and report["peakRssMb"] > 0

    fr = report["checks"]["frenchDrafting"]
    tc = report["checks"]["structuredToolCalling"]
    assert fr["passed"] is True, f"Inkling-2-Mini French check failed: {fr}"
    assert tc["passed"] is True, f"Inkling-2-Mini Tool-call check failed: {tc}"
    assert report["overallPassed"] is True

    print(
        f"\n[BENCH Inkling-2-Mini] mode={report['executionMode']} "
        f"cold={report['coldStartupMs']}ms ttft={report['ttftMs']}ms "
        f"pp={report['promptTokensPerSecond']} tok/s "
        f"tg={report['tokensPerSecond']} tok/s "
        f"peakRSS={report['peakRssMb']} MiB "
        f"french=PASS toolCall={tc['details']['toolName']}({tc['details']['source']})"
    )


def _qwen4_download_skip_reason() -> str | None:
    if not QWEN4_MODEL.is_file():
        return f"Qwen4 primary GGUF not yet present at {QWEN4_MODEL}"
    if not QWEN4_PLE_SHARD.is_file():
        return f"Qwen4 lazy PLE shard not yet present at {QWEN4_PLE_SHARD}"
    model_size = QWEN4_MODEL.stat().st_size
    ple_size = QWEN4_PLE_SHARD.stat().st_size
    if model_size < QWEN4_MODEL_EXPECTED_BYTES:
        return (
            f"Qwen4 primary GGUF still downloading ({model_size}/{QWEN4_MODEL_EXPECTED_BYTES} bytes)"
        )
    if ple_size < QWEN4_PLE_EXPECTED_BYTES:
        return (
            f"Qwen4 lazy PLE shard still downloading ({ple_size}/{QWEN4_PLE_EXPECTED_BYTES} bytes)"
        )
    return None


def test_live_qwen4_35b_a3b_lazy_ple_ssd_benchmark() -> None:
    """Run real LlamaServerRuntime + Qwen4-35B-A3B with lazy SSD PLE shard (--ple + --lazy-mode on)."""
    skip_reason = _qwen4_download_skip_reason()
    if skip_reason is not None:
        pytest.skip(skip_reason)

    script = f"""
import {{
  LlamaServerRuntime,
  runRuntimeBenchmark,
}} from {json.dumps(INFERENCE_DIST_INDEX.as_uri())};

const runtime = new LlamaServerRuntime();
try {{
  const health = await runtime.start({{
    tier: "large",
    modelPath: {json.dumps(str(QWEN4_MODEL))},
    pleShardPath: {json.dumps(str(QWEN4_PLE_SHARD))},
    manifestPath: {json.dumps(str(MANIFEST_PATH))},
    contextTokens: 4096,
    maxOutputTokens: 768,
    reasoningEffort: "low",
    startupTimeoutMs: 240_000,
  }});
  const report = await runRuntimeBenchmark(runtime, {{
    maxTokens: 768,
    timeoutMs: 240_000,
    seed: 42,
  }});
  console.log(JSON.stringify({{ health, report }}));
}} finally {{
  await runtime.stop();
}}
"""
    res = run_node_esm(script, timeout=420)
    health = res["health"]
    report = res["report"]
    args: list[str] = health["launchArgs"]

    assert health["status"] == "ready"
    assert health["useLazyPleSsd"] is True
    assert "--ple" in args
    assert pathlib.Path(args[args.index("--ple") + 1]).resolve() == QWEN4_PLE_SHARD.resolve()
    assert "--lazy-mode" in args
    assert args[args.index("--lazy-mode") + 1] == "on"
    assert "--no-mmap" not in args

    assert report["adapterId"] == "qwen4-35b-a3b"
    assert report["useLazyPleSsd"] is True
    assert report["memoryCheck"]["fits"] is True
    assert report["coldStartupMs"] > 0
    assert report["ttftMs"] > 0
    assert report["promptTokensPerSecond"] > 0
    assert report["tokensPerSecond"] > 0
    assert report["peakRssMb"] is not None and report["peakRssMb"] > 0

    fr = report["checks"]["frenchDrafting"]
    tc = report["checks"]["structuredToolCalling"]
    assert fr["passed"] is True, f"Qwen4-35B-A3B French check failed: {fr}"
    assert tc["passed"] is True, f"Qwen4-35B-A3B Tool-call check failed: {tc}"
    assert report["overallPassed"] is True

    print(
        f"\n[BENCH Qwen4-35B-A3B Lazy PLE SSD] mode={report['executionMode']} "
        f"cold={report['coldStartupMs']}ms ttft={report['ttftMs']}ms "
        f"pp={report['promptTokensPerSecond']} tok/s "
        f"tg={report['tokensPerSecond']} tok/s "
        f"peakRSS={report['peakRssMb']} MiB "
        f"french=PASS toolCall={tc['details']['toolName']}({tc['details']['source']})"
    )
