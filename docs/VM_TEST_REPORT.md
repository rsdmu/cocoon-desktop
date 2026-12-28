# Cocoon Cross-Platform & Multi-Tier Azure VM Verification Report (v0.2.0)

**Date**: 2026-12-14  
**Repository**: `https://github.com/rsdmu/cocoon-desktop`  
**Runtime**: `llama.cpp b13171` (`llama-server`, MIT)  
**Model Manifest**: [manifests/models.v1.json](../manifests/models.v1.json) (`2026.12.13-v1`, all tiers Apache-2.0)

> A report of December 14, 2026, kept as it was. Its Small (Nanbeige) is gone and its Large (Qwen4) was replaced since: see [ARCHITECTURE.md](ARCHITECTURE.md).

## 1. Test Machine Matrix

Cocoon v0.2.0 was verified end-to-end across **five real environments** spanning macOS Apple Silicon, Ubuntu 24.04 x64 (8 GB / 16 GB / 32 GB CPU-only), and Windows Server 2022 x64 (16 GB CPU-only), plus 4-OS GitHub Actions CI (`macos-15`, `macos-15-intel`, `windows-latest`, `ubuntu-latest`):

| Environment | Hardware & OS | Reported RAM | Tier Tested | Model / Shard | Result |
|---|---|---:|---|---|---|
| **Mac Reference** | Apple M2 Max (12 cores, Metal GPU + NVMe SSD), macOS `arm64` | 32.00 GB | Small / Medium / Large + UI/UX + `.dmg` | All 3 tiers + 21.76 GB PLE SSD | **PASS** |
| **Azure `vm-cocoon-linux-8g`** | `Standard_D2s_v3` (2 vCPU Intel Xeon 8171M AVX2/FMA, no GPU, 64 GB Premium SSD), Ubuntu 24.04 x64 | **7.75 GiB** | **Small (8 GB)** + Flaw Guards + `.tar.gz` | `Nanbeige4.3-3B-Q4_K_M.gguf` (`2.79 GB`) | **PASS** |
| **Azure `vm-cocoon-linux-16g`** | `Standard_D4s_v3` (4 vCPU Intel Xeon 8171M AVX2/FMA, no GPU, 64 GB Premium SSD), Ubuntu 24.04 x64 | **15.61 GiB** | **Medium (16 GB)** + OOM Guard | `Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf` (`9.79 GB`) | **PASS** |
| **Azure `vm-cocoon-linux-32g`** | `Standard_D8s_v3` (8 vCPU Intel Xeon 8171M AVX2/FMA, no GPU, 128 GB Premium SSD), Ubuntu 24.04 x64 | **31.33 GiB** | **Large (24 GB+)** + Lazy SSD PLE | `Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS` (`15.54 GB`) + `ngram-Q8_0` (`21.76 GB`) | **PASS** |
| **Azure `cocoon-win16g`** | `Standard_D4s_v3` (4 vCPU Intel Xeon 8171M AVX2/FMA, no GPU, 128 GB Premium SSD), Windows Server 2022 x64 | **15.99 GB** | **Windows x64** (`Small` live + `Medium` auto-select) + Offline Stage | `Nanbeige4.3-3B-Q4_K_M.gguf` (`2.79 GB`) + `llama-server.exe` | **PASS** |

## 2. Measured Live `llama.cpp b13171` Performance, Memory & Quality Results

Every benchmark executed strictly offline (`--offline`, loopback `127.0.0.1`, `--jinja`, `--cache-prompt`, `--cache-reuse 256`, `--fit on`) through `@cocoon/inference` (`LlamaServerRuntime` + `runRuntimeBenchmark`) and verified **French office email drafting** and **OpenAI structured JSON tool calling (`word_create`)**:

| Machine & Mode | Model & Flags | Auto-Selected Tier / Variant | Cold Startup | Prompt Eval | Generation | Peak RSS | French Draft | Tool Call (`word_create`) |
|---|---|---|---:|---:|---:|---:|---|---|
| **Mac M2 Max — CPU (`-ngl 0`)** | `Nanbeige4.3-3B Q4_K_M` | `large/gsq_rco_iq3_s` | 2.84 s | 99.27 tok/s | **18.01 tok/s** | 5.45 GiB | PASS | PASS |
| **Mac M2 Max — Metal (`-ngl 99`)** | `Nanbeige4.3-3B Q4_K_M` | `large/gsq_rco_iq3_s` | 0.61 s | 508.68 tok/s | **52.20 tok/s** | 3.58 GiB | PASS | PASS |
| **Mac M2 Max — Metal (`-ngl 99`)** | `Inkling-2-Mini GSQ-RCO Q2_K_XL` | `large/gsq_rco_iq3_s` | 4.46 s | 219.69 tok/s | **21.95 tok/s** | 10.07 GiB | PASS | PASS |
| **Mac M2 Max — Metal + PLE SSD** | `Qwen4-35B-A3B IQ3_XXS` (`--ple --lazy-mode on`) | `large/gsq_rco_iq3_s` | 9.30 s | 457.71 tok/s | **50.67 tok/s** | **10.75 GiB** | PASS | PASS |
| **Linux 8 GB (2 vCPU Xeon — CPU)** | `Nanbeige4.3-3B Q4_K_M` (`-ngl 0`) | **`small/q4_k_m`** (`fitMed: false`) | 6.35 s | 6.40 tok/s | **1.41 tok/s** | **4.78 GiB** | PASS (10/10 markers) | PASS |
| **Linux 16 GB (4 vCPU Xeon — CPU)** | `Inkling-2-Mini GSQ-RCO Q2_K_XL` (`-ngl 0`) | **`medium/gsq_rco_q2_k_xl`** (`fitLarge: false`) | 9.97 s | 4.86 tok/s | **1.79 tok/s** | **11.52 GiB** | PASS (9/9 markers) | PASS |
| **Linux 32 GB (8 vCPU Xeon — CPU + PLE)** | `Qwen4-35B-A3B IQ3_XXS` (`-ngl 0 --ple --lazy-mode on`) | **`large/gsq_rco_iq3_s`** (upgraded precision) | 21.69 s | 17.12 tok/s | **5.14 tok/s** | **25.67 GiB** | PASS (10/10 markers) | PASS |
| **Windows 16 GB (4 vCPU Xeon — CPU)** | `Nanbeige4.3-3B Q4_K_M` (`llama-server.exe -ngl 0`) | **`medium/gsq_rco_q2_k_xl`** (`fitLarge: false`) | 7.80 s | 8.65 tok/s | **1.44 tok/s** | **4.40 GiB** | PASS (11/11 markers) | PASS |

### Lazy PLE SSD Verification (`Qwen4-35B-A3B`)
- Combined disk footprint of `Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS` (`15.54 GB`) + `Qwen4-35B-A3B-ngram-Q8_0.gguf` (`21.76 GB`) is **37.30 GB**.
- With Cocoon's `qwen4-35b-a3b` adapter flags (`--ple <shard> --lazy-mode on`, never emitting `--no-mmap`), peak process RSS measured **10.75 GiB** on macOS Apple Silicon and **25.67 GiB** on CPU-only Linux 32 GB (`11.63 GiB` below disk size), running cleanly at **5.14 tok/s CPU-only** without OOM.

## 3. Compatibility, Security, Flaw & Offline Packaging Verification

| Verification Category | Scope & Evidence | Status |
|---|---|---|
| **Linux 8 GB Full Test Suite** | 67/67 Node tests + 22/22 Python tests (policy, Word, Excel, PPTX, OCR, search, email, MCP E2E, round-trip visual) | **PASS** |
| **Windows 16 GB Full Test Suite** | 67/67 Node tests + 14/14 Python tests (policy, Word, Excel, PPTX, email, live stdio MCP E2E) | **PASS** |
| **Pre-flight OOM Protection** | Attempting `Qwen4-35B-A3B` (`24 GB+`) on 8 GB Linux, 16 GB Linux, and 16 GB Windows threw `MemoryPreflightError` before spawning `llama-server` | **PASS** |
| **SHA-256 Tamper Rejection** | `downloadVerifiedFile()` rejected corrupted bytes on `vm-cocoon-linux-8g` and left zero files at destination | **PASS** |
| **Linux x64 Offline Tarball** | Built `Cocoon-small-linux-x64.tar.gz` (`2.7 GB`, SHA-256 `1a80503c...`), extracted cleanly, passed `verify_offline_install.py` under blackholed network (inference, OCR, `.eml`, `.xlsx`, `.docx`) | **PASS** |
| **Windows x64 Offline Stage** | Staged `windows-x64/small` (`2.65 GiB`, `llama-server.exe` + `Nanbeige4.3-3B-Q4_K_M.gguf`), passed `verify_offline_install.py` under blackholed network (inference, `.eml`, `.xlsx`, `.docx`; OCR cleanly skipped without host `tesseract`) | **PASS** |
| **macOS arm64 Self-Contained DMG (v0.2.0)** | Built `Cocoon-small-macos-arm64.dmg` (`2.9 GB`, SHA-256 `9844707a...`, unsigned/ad-hoc) with bundled Python 3.11 + relocatable Tesseract 5.5.4 + `llama.cpp b13171`; passed `verify_offline_install.py` under sterile `env -i PATH=/usr/bin:/bin` | **PASS** |
| **Mac Electron GUI & Public Website Visual QA** | `tests/test_ui_and_website_visual.py` (2/2 PASS) — Playwright/CDP rendered Electron 35 app + 6-platform EN/FR static website with zero console/page errors | **PASS** |

## 4. Real Cross-Platform Flaws Discovered & Fixed Before Release

Testing on clean GitHub Actions runners and clean Azure VMs exposed **8 real cross-platform flaws**, every one of which was fixed, regression-tested, and re-verified:

1. **Standalone Clone Excel Formula Engine (`4950e4f`)**: Standalone clones lacked sibling `../repos/excel-mcp-server-main`. Added `excel-mcp-server>=2.5.3,<3` (MIT) to `pyproject.toml` and updated `cocoon_adapters/_upstream.py` to import from bundled source, repo checkout, or site-packages.
2. **Linux Subprocess `write EPIPE` (`4950e4f`)**: Fast-exiting child processes on Linux triggered unhandled `EPIPE` on `child.stdin.write()`. Attached an `error` listener to `child.stdin` in `packages/desktop/src/main/adapterBridge.ts`.
3. **Windows 8.3 Short-Path Canonicalization Mismatch (`4950e4f`)**: On Windows (`C:\Users\RUNNER~1\...`), Node's `fs.realpathSync()` preserved 8.3 short names while Python's `os.path.realpath()` expanded them, causing `PermissionStore` to drop valid local search citations. Standardized on `fs.realpathSync.native`, case-insensitive Windows path comparisons (`permissions.ts`, `workflowHelpers.ts`, `cocoon_policy/paths.py`), case-preserving `Path`/`PATH` env merging, and UTF-8 stdio reconfiguration.
4. **Windows `select.select` Pipe Crash in Live MCP E2E (`cdb9992`)**: Windows `select.select()` raises `WinError 10038` on non-socket pipes. Replaced with a cross-platform daemon `threading.Thread` + `queue.Queue` reader in `tests/test_mcp_protocol_e2e.py`.
5. **Firmware-Reserved RAM Threshold Misclassification (`cdb9992`)**: Real 8/16/32 GB machines lose 2–6% of reported RAM to BIOS/kernel/iGPU reservations (Azure 8 GB reported `7.75 GiB`, 16 GB reported `15.61 GiB` / `15.99 GB`, 32 GB reported `31.33 GiB`), falsely blocking Small on 8 GB and downgrading 16 GB hosts to Small. Added bounded `effectiveMinSystemRamGb()` tolerance in `@cocoon/hardware` and `packaging/install_or_update.py` while keeping strict real OS headroom enforcement (`availableHeadroomGb >= 1.5 GB`).
6. **Clean Windows Missing VC++ Redistributable Breaking Unrelated Python Adapters (`2888528`)**: Fresh Windows Server 2022 lacked `vcruntime140_1.dll`, so the PDF library used at the time failed to load inside `docs_ocr.py` and took the Excel/PPTX/Email adapters down with it. Added a graceful `pypdf` fallback in `docs_ocr.py` and verified full suite with `vc_redist.x64.exe`. That library was PyMuPDF; it left the product on 2026-12-24 because its AGPL-3.0 licence is not permissive, and `pypdfium2` (Apache-2.0/BSD-3-Clause) took its place.
7. **Clean Windows Root CA Store Gap for HuggingFace Downloads (`5c64bec`)**: Fresh Windows Python `urllib` lacked HuggingFace's root CA until Schannel auto-update ran. Added MIT-licensed `truststore>=0.10.0` (OS-native Windows Schannel / macOS Security.framework TLS verification) to `pyproject.toml`, `packaging/install_or_update.py`, and `packaging/fetch_runtimes.py`.
8. **Node 22 Undici 300-Second `UND_ERR_HEADERS_TIMEOUT` on CPU Inference (`d7fe336`)**: Long CPU-only reasoning completions (`Inkling-2-Mini`, >5 min) tripped Node undici's hardcoded 300s headers timeout despite a 600s request timeout. Added `packages/inference/src/loopbackHttp.ts` using native `node:http` with `AbortSignal` support, enabling `Inkling-2-Mini` to complete 727 tokens cleanly on 4-vCPU CPU.

## 5. Cloud Resource Hygiene

All temporary Azure test VMs (`vm-cocoon-linux-8g`, `vm-cocoon-linux-16g`, `vm-cocoon-linux-32g`, `cocoon-win16g`), disks, NICs, and public IPs in `rg-cocoon-verify-cus` (`centralus`) were deleted immediately after verification (`az group delete --name rg-cocoon-verify-cus --yes`), and temporary SSH keys were removed.
