# Cocoon Plan, Progress & Release Blockers

**Last Updated**: 2026-12-13  
**Repository**: `cocoon/` (Apache-2.0)

## Execution Plan & Status

| Milestone | Status | Evidence |
|---|---|---|
| 1. Clean single repository, shared interfaces & `<1,000`-line guard | **Done** | `packages/shared/`, `scripts/check_line_limits.py` (81/81 files < 1,000 lines) |
| 2. Released Goose v1.63.0 + `llama.cpp` offline CPU & Auto-GPU runtime | **Done** | `packages/inference/`, `tests/test_inference_goose.py` (4/4 pass), live `goose serve` ACP auth verified |
| 3. Shared policy kernel & recoverability boundary | **Done** | `packages/policy/`, `tests/test_policy_security.py` (6/6 pass) |
| 4. Typed document, OCR, local search, email & optional connector adapters | **Done** | Word (`safe-docx` 0.27.0, 10/10 pass), Excel (`excel-mcp-server` 2.5.3, 2/2 pass), PowerPoint (`python-pptx` 1.0.2, 2/2 pass), PDF/OCR/Search (3/3 pass), Email & Connectors (3/3 pass) |
| 5. Compact EN/FR Electron desktop app & FreeCAD-inspired public website | **Done** | `packages/desktop/` (TS + Vite build green), `packages/website/` (`tests/test_website_journey.mjs` 7/7 pass) |
| 6. Complete install-to-task-to-saved-document offline E2E path | **Done** | `tests/test_e2e_install_to_doc.py` (1/1 pass covering Word + backup/restore, Excel, PowerPoint, Email approval gate, EN+FR OCR) |
| 7. CPU & Auto-GPU 3-tier model evaluation (`2B` / `4B` / `9B` `Q4_K_M`) | **Done** | `docs/MODEL_EVALUATION.md`, `docs/benchmarks/model_eval_results.json` (18/18 runs exit 0) |
| 8. Reproducible macOS arm64 offline installers (Small / Medium / Large) | **Done (unsigned)** | Built & `hdiutil verify` validated all 3 DMGs; network-blocked offline install verification passed on both Small and Large `.app` bundles |
| 9. Windows x64 offline staging & NSIS build pipeline | **Staged / Pending Win host** | `packaging/stage_bundle.py --platform windows-x64` verified with released `goose.exe` v1.63.0 + GGUF; `packaging/build_windows.ps1` + `electron-builder.nsis.yml` ready for Windows 11 x64 host |
| 10. Provenance, licences & CycloneDX SBOM | **Done** | `LICENSE`, `NOTICE`, `docs/MANIFESTS.json`, `docs/sbom.cdx.json` |

## Built Local Artifacts (`packaging/dist/`, gitignored)

| Artifact | Download Size | Installed Size | SHA-256 | Integrity | Signing Status |
|---|---:|---:|---|---|---|
| `Cocoon-small-macos-arm64.dmg` | 1.48 GB (`1,484,134,841` B) | 1.75 GB (`1,753,321,472` B) | `a52843b6a1544a688bd9cc3ade3afd316a6365ed9f1dc4efc8b9ca16e3685f28` | `hdiutil verify` VALID + offline E2E pass | `unsigned_adhoc` (NOT notarized) |
| `Cocoon-medium-macos-arm64.dmg` | 2.93 GB (`2,933,482,964` B) | 3.21 GB (`3,213,422,592` B) | `81549609cef11ebe61c8d44ccac721fdca8e3f272d0c27f7867d1accbe3cf879` | `hdiutil verify` VALID | `unsigned_adhoc` (NOT notarized) |
| `Cocoon-large-macos-arm64.dmg` | 5.86 GB (`5,860,750,720` B) | 6.15 GB (`6,153,007,104` B) | `588238654537b319dfea5ea4e91c0748833cad1da79c688cd1386229198e4ea5` | `hdiutil verify` VALID + offline E2E pass | `unsigned_adhoc` (NOT notarized) |

## Honest Remaining Release Blockers (Not Release-Ready Yet)

1. **Code Signing & Apple Notarization**: No `APPLE_SIGNING_IDENTITY` / `notarytool` credentials or Windows Authenticode / Azure Trusted Signing certificate were available in this environment. Local macOS DMGs use ad-hoc signing (`unsigned_adhoc`) and are **not release-signed or notarized**.
2. **Native Windows 11 x64 Build & Verification**: This build host is macOS arm64. While `goose-x86_64-pc-windows-msvc.zip` staging and PowerShell/NSIS packaging definitions are verified, `packaging/build_windows.ps1` must execute on a physical Windows 11 x64 host (with AVX2 CPU verification and clean-machine offline test) before publishing Windows installers.
3. **Bundled Self-Contained Python & Tesseract Binaries**: macOS offline verification uses system/Homebrew Python 3.11 + Tesseract 5.5.4 + bundled `tessdata_fast` EN/FR; production clean-machine installers must embed relocatable Python (`python-build-standalone` / `uv`) and relocatable `tesseract` + `libleptonica` binaries per OS so machines without Homebrew/Python work zero-dependency.
4. **Physical Low-RAM Hardware & Visual Round-Trip QA**: CPU-only benchmarks were measured on an Apple M2 Max 32 GB host (Small peaked at ~2.8 GiB RSS, Medium ~5.6 GiB, Large ~10.3 GiB). Dedicated physical 8 GB and 16 GB macOS/Windows hardware tests, interactive Electron GUI visual/a11y testing, LibreOffice/Word visual layout render diffing, and update/rollback staging tests remain required before public release.
5. **Small Tier (`2B`) Prompt-Injection Sensitivity**: `Qwen3.5-2B-Q4_K_M` passed French drafting and Excel JSON extraction but followed an embedded injection instruction in benchmark task 2 (Medium `4B` and Large `9B` scored 1.00). Cocoon mitigates this deterministically via `PathPolicy`, `ApprovalBoundary`, and disabled shell tools, and recommends Medium (`4B`) on 16 GB+ machines.
6. **Unresolved Companion Docs & Alternatives**: `SITE_AND_ACCESS.md`, `REPOSITORIES.md`, `MODEL_PLAN.md`, and `ACCEPTANCE.md` were absent from the input workspace (see `docs/SPEC_NOTES.md`). LookAtMyQuant custom builds and Inkling remain excluded from default assets.
