# Cocoon Plan, Progress & Release Blockers

**Last Updated**: 2026-12-13  
**Repository**: `cocoon/` (Apache-2.0)

## Execution Plan & Status

| Milestone | Status | Evidence |
|---|---|---|
| 1. Clean single repository, shared interfaces & `<1,000`-line guard | **Done** | `packages/shared/`, `scripts/check_line_limits.py` (89/89 files < 1,000 lines) |
| 2. License, provenance & CycloneDX 1.5 SBOM compliance gate | **Done** | `LICENSE`, `NOTICE`, `docs/MANIFESTS.json`, `docs/sbom.cdx.json`, `scripts/audit_licenses.py` (199 npm pkgs + 22 SBOM components clean) |
| 3. Released Goose v1.63.0 + `llama.cpp` offline CPU & Auto-GPU runtime | **Done** | `packages/inference/`, `tests/test_inference_goose.py` (4/4 pass), live `goose serve` ACP auth verified |
| 4. Shared policy kernel, least-privilege grants & recoverability boundary | **Done** | `packages/policy/`, `tests/test_policy_security.py` (6/6 pass) |
| 5. Typed document, OCR, local search, email, connector & MCP adapters | **Done** | Word (`safe-docx` 0.27.0, 10/10), Excel (`excel-mcp-server` 2.5.3, 2/2), PowerPoint (`python-pptx` 1.0.2, 2/2), PDF/OCR/Search (3/3), Email/Connectors (3/3), OOXML/Visual Round-Trip (4/4 incl. 100% EN/FR OCR recall), Live Stdio MCP E2E (1/1, 22 bounded tools) |
| 6. Compact EN/FR Electron desktop app & FreeCAD-inspired public website | **Done** | `packages/desktop/` (TS + Vite build), `packages/website/` (`tests/test_website_journey.mjs` 7/7), live Playwright Electron GUI & Website visual verification (`tests/test_ui_and_website_visual.py` 2/2, zero console/page errors, screenshots inspected) |
| 7. Staged update verification, atomic rollback & rich TaskCoordinator workflows | **Done** | `packages/desktop/src/main/{updater,taskCoordinator,workflowHelpers}.ts`, `tests/test_updater_rollback.mjs` (9/9 pass: Word compare, folder search, Excel/PPTX warnings, least-privilege grants, SHA-256 update staging & atomic rollback) |
| 8. Complete install-to-task-to-saved-document offline E2E path | **Done** | `tests/test_e2e_install_to_doc.py` (1/1 pass covering Word+restore, Excel, PowerPoint, Email approval gate, EN+FR OCR) |
| 9. CPU & Auto-GPU 3-tier model evaluation (`2B` / `4B` / `9B` `Q4_K_M`) | **Done** | `docs/MODEL_EVALUATION.md`, `docs/benchmarks/model_eval_results.json` (18/18 runs exit 0) |
| 10. Self-contained macOS arm64 offline installers (Small / Medium / Large) | **Done (unsigned)** | Bundled relocatable Python 3.11.15 (`179 MB`) + relocatable Tesseract 5.5.4 + 15 `@loader_path` dylibs (`8.4 MB`) + Electron Node + Goose v1.63.0 + GGUF + `tessdata_fast`; `hdiutil verify` VALID on all 3 DMGs; clean-`PATH=/usr/bin:/bin` network-blocked verification PASSED on Small & Large |
| 11. Windows x64 offline staging & CI pipelines | **Staged / Pending Win host** | `packaging/stage_bundle.py --platform windows-x64` verified with released `goose.exe` v1.63.0 + GGUF; `packaging/build_windows.ps1`, `electron-builder.nsis.yml`, and `.github/workflows/ci.yml` ready for Windows 11 x64 host |

## Built Self-Contained Local Artifacts (`packaging/dist/`, gitignored)

| Artifact | Download Size | Installed Size | SHA-256 | Integrity & Clean-PATH Verification | Signing Status |
|---|---:|---:|---|---|---|
| `Cocoon-small-macos-arm64.dmg` | 1.59 GB (`1,592,349,641` B) | 1.96 GB (`1,956,716,544` B) | `2793213acf8e0707f04d192e660360258a445aa89146e190cba25f2514d9862b` | `hdiutil verify` VALID + `PATH=/usr/bin:/bin` offline E2E PASS | `unsigned_adhoc` (NOT notarized) |
| `Cocoon-medium-macos-arm64.dmg` | 3.04 GB (`3,035,857,627` B) | 3.42 GB (`3,416,817,664` B) | `904885d2da532afd14a8de71717aeb6f3f42fd5e0f54e1de1db712537b388f26` | `hdiutil verify` VALID | `unsigned_adhoc` (NOT notarized) |
| `Cocoon-large-macos-arm64.dmg` | 5.94 GB (`5,943,202,850` B) | 6.36 GB (`6,356,402,176` B) | `861d2124931980c0c316dc34e5c459b82d57e30566a1f1d17f126fb3df8398dd` | `hdiutil verify` VALID + `PATH=/usr/bin:/bin` offline E2E PASS | `unsigned_adhoc` (NOT notarized) |

## Honest Remaining Release Blockers (Not Release-Ready Yet)

1. **Code Signing & Apple Notarization**: No `APPLE_SIGNING_IDENTITY` / `notarytool` credentials or Windows Authenticode / Azure Trusted Signing certificate were available in this environment. Local macOS DMGs use ad-hoc signing (`unsigned_adhoc`) and are **not release-signed or notarized**.
2. **Native Windows 11 x64 Host Build & Self-Contained Packaging**: This build host is macOS arm64. While `goose-x86_64-pc-windows-msvc.zip` staging, `packaging/build_windows.ps1`, `electron-builder.nsis.yml`, and `.github/workflows/ci.yml` are ready, native NSIS packaging, Windows embedded Python/Tesseract bundling, AVX2 CPU verification, and clean-machine Windows testing must run on a physical Windows 11 x64 host.
3. **Physical 8 GB / 16 GB Hardware Qualification**: CPU-only benchmarks were measured on an Apple M2 Max 32 GB host (Small peaked at ~2.8 GiB RSS, Medium ~5.6 GiB, Large ~10.3 GiB). Physical 8 GB and 16 GB macOS and Windows laptops must be tested before publishing minimum hardware guarantees.
4. **Small Tier (`2B`) Prompt-Injection Sensitivity**: `Qwen3.5-2B-Q4_K_M` passed French drafting and Excel JSON extraction but followed an embedded injection instruction in benchmark task 2 (Medium `4B` and Large `9B` scored 1.00). Cocoon mitigates this deterministically outside the LLM via `PathPolicy`, `ApprovalBoundary`, and disabled shell tools, and recommends Medium (`4B`) on 16 GB+ machines.
5. **Unresolved Companion Docs & Alternatives**: `SITE_AND_ACCESS.md`, `REPOSITORIES.md`, `MODEL_PLAN.md`, and `ACCEPTANCE.md` were absent from the input workspace (`docs/SPEC_NOTES.md`). LookAtMyQuant custom builds and Inkling remain excluded from default assets.
