# Cocoon Plan, Progress & Release Blockers

**Last Updated**: 2026-12-14  
**Version**: `0.2.0` (`Apache-2.0`)  
**GitHub Repository**: `https://github.com/rsdmu/cocoon-desktop`

## Execution Plan & Status

| Milestone | Status | Evidence |
|---|---|---|
| 1. Clean modular monorepo, stable interfaces & `<1,000`-line guard | **Done** | 7 `@cocoon/*` TS packages (`shared`, `hardware`, `model-manager`, `model-adapters`, `inference`, `adapter-docx`, `desktop`) + Python `cocoon_policy`/`cocoon_adapters`; `scripts/check_line_limits.py` (117/117 files `< 1,000` lines) |
| 2. License, provenance, versioned model manifest & CycloneDX 1.5 SBOM | **Done** | `LICENSE`, `NOTICE`, `manifests/models.v1.json` (3 tiers, 11 variants, 15 files, all Apache-2.0), `docs/MANIFESTS.json`, `docs/sbom.cdx.json`, `scripts/audit_licenses.py` |
| 3. Hardware detection, firmware-RAM tolerance & higher-precision ladders | **Done** | `packages/hardware/` (`tests/test_hardware_detection.mjs` 20/20 pass), verified on real 7.75 GiB, 15.61 GiB, 15.99 GB, and 31.33 GiB hosts |
| 4. Verified downloads, fine-tuned checkpoints & atomic rollback | **Done** | `packages/model-manager/` (`tests/test_model_manager.mjs` 9/9 pass), `packaging/install_or_update.py` (SHA-256 tamper rejection + MIT `truststore` OS-native TLS + rollback) |
| 5. Model adapters & `llama.cpp b13171` runtime with CPU fallback & Qwen4 lazy PLE SSD | **Done** | `packages/model-adapters/` (12/12 pass), `packages/inference/` (`LlamaServerRuntime`, `loopbackHttp.ts`, `runRuntimeBenchmark`, `tests/test_llama_server_live.py` 6/6 pass) |
| 6. Policy kernel, least-privilege grants, recoverability & typed office/OCR/MCP adapters | **Done** | `packages/policy/` & `packages/adapters/` — Word (`safe-docx` 0.27.0, 10/10), Excel (`excel-mcp-server` 2.5.3+, 2/2), PowerPoint (2/2), PDF/OCR/Search (3/3), Email/Connectors (3/3), Round-Trip Visual (4/4), Live Stdio MCP E2E (1/1) |
| 7. Compact EN/FR Electron desktop app & 6-platform public website | **Done** | `packages/desktop/` + `packages/website/` (`tests/test_website_journey.mjs` 7/7, `tests/test_updater_rollback.mjs` 9/9, live Playwright visual QA `tests/test_ui_and_website_visual.py` 2/2) |
| 8. Multi-capacity Azure VM qualification (Linux 8/16/32 GB + Windows 16 GB) | **Done** | [docs/VM_TEST_REPORT.md](VM_TEST_REPORT.md) & [docs/MODEL_EVALUATION.md](MODEL_EVALUATION.md) — all 3 requested tiers + lazy SSD PLE + flaw guards + offline bundles verified on real VMs; 8 real cross-platform bugs caught and fixed; Azure VMs deleted |
| 9. Cross-platform GitHub Actions CI & offline bundle builders | **Done** | `.github/workflows/ci.yml` (`macos-15`, `macos-15-intel`, `windows-latest`, `ubuntu-latest`), `packaging/{build_macos.sh,build_linux.sh,build_windows.ps1,stage_bundle.py,verify_offline_install.py}` |

## Verified v0.2.0 Offline Artifacts

| Artifact | Size | SHA-256 | Offline & Clean-Env Verification | Signing Status |
|---|---:|---|---|---|
| `Cocoon-small-macos-arm64.dmg` (local `packaging/dist/`) | 2.9 GB (`3,105,967,333` B) | `9844707aa84b983ca07a4d897cfc3a06183413bed3746a953b588063e3826ed8` | `verify_offline_install.py` PASS under sterile `env -i PATH=/usr/bin:/bin` (bundled Python 3.11 + Tesseract 5.5.4 + `llama.cpp b13171` + `Nanbeige4.3-3B Q4_K_M`) | `unsigned_adhoc` (NOT notarized) |
| `Cocoon-small-linux-x64.tar.gz` (verified on Azure Ubuntu 24.04) | 2.7 GB | `1a80503ce879723ad105f03c94a2f4f43b5c9a3aa15a92f3748e3ff0a7a53eac` | Extracted & passed `verify_offline_install.py` with network blackholed (inference, OCR, `.eml`, `.xlsx`, `.docx`) | Unsigned tarball |
| `windows-x64/small` offline stage (verified on Azure Windows Server 2022) | 2.65 GiB (`2,850,690,000` B) | Staged manifest verified | Passed `verify_offline_install.py` with network blackholed (`llama-server.exe` inference, `.eml`, `.xlsx`, `.docx`) | Unsigned (`selfContainedPython/Tesseract: false`) |

## Honest Remaining Release Blockers (Not Public-Release Signed Yet)

1. **Code Signing & Apple Notarization**: No `APPLE_SIGNING_IDENTITY` / `notarytool` credentials or Windows Authenticode / Azure Trusted Signing certificate were configured in this environment. Built macOS DMGs use ad-hoc signing (`unsigned_adhoc`) and are **not Apple-notarized or Authenticode-signed**.
2. **Self-Contained Windows Embedded Runtime & NSIS Packaging**: Native Windows x64 runtime execution, tests, and offline bundle staging were verified on Azure Windows Server 2022 (`cocoon-win16g`), which confirmed that clean Windows hosts require Microsoft Visual C++ 2015–2022 Redistributable (`vc_redist.x64.exe`) for `PyMuPDF` scanned-PDF rasterization (native PDF text falls back cleanly to `pypdf`). Shipping zero-dependency Windows end-user NSIS installers requires bundling embedded Python, Tesseract Windows binaries, and VC++ runtime DLLs during release packaging.
3. **Physical Intel macOS & ARM64 Linux/Windows Build Hosts**: Cross-platform `llama.cpp b13171` binaries and staging scripts are verified for all 6 platforms (`macos-arm64`, `macos-x64`, `windows-x64`, `windows-arm64`, `linux-x64`, `linux-arm64`), and `macos-15-intel` runs in GitHub Actions CI, but final signed `.dmg`/`.exe`/`.tar.gz` binaries for `macos-x64`, `windows-arm64`, and `linux-arm64` should be assembled on matching native runners.
4. **Unresolved Companion Docs & Excluded Alternatives**: `SITE_AND_ACCESS.md`, `REPOSITORIES.md`, `MODEL_PLAN.md`, and `ACCEPTANCE.md` were absent from the original workspace (`docs/SPEC_NOTES.md`). `LookAtMyQuant` builds remain excluded under `unresolvedAlternatives`.
