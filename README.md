# Cocoon

**Sovereign. Simple. Shared.**  
Free, open-source, offline-first local AI companion for **macOS (Apple Silicon & Intel)**, **Windows (x64 & ARM64)**, and **Linux (x64 & ARM64)** that turns user intent into completed work across files and everyday apps.

## Local GGUF Tiers (Versioned & App-Independent)

All three sizes ship identical features with zero paywalls, accounts, subscriptions, or API keys. Cocoon automatically checks hardware RAM/VRAM/SSD capacity and upgrades to higher precision when memory permits ([manifests/models.v1.json](manifests/models.v1.json)):

| Memory Tier | Default Local Model (Apache-2.0) | Higher-Precision Auto-Upgrades | Notes |
|---|---|---|---|
| **Small (8 GB RAM)** | `Nanbeige4.3-3B` `Q4_K_M` | `Q6_K` (12 GB+), `Q8_0` (14 GB+) | Fast CPU & GPU everyday drafting + tool calling |
| **Medium (16 GB RAM)** | `Inkling-2-Mini` `GSQ-RCO Q2_K_XL` | `IQ3_XXS` (20 GB+), `IQ3_S` (22 GB+), `UD-Q4_K_M` (28 GB+) | 26.4B looped MoE reasoning & multi-file analysis |
| **Large (24 GB+ RAM)** | `Qwen4-35B-A3B` `GSQ-RCO IQ3_XXS` | `IQ3_S` (32 GB+), `UD-IQ4_XS` (40 GB+), `UD-Q4_K_M` (48 GB+) | Lazy SSD PLE loading (`--ple`, `--lazy-mode on`) |

## Modular Architecture

| Module | Responsibility |
|---|---|
| `manifests/models.v1.json` | Versioned model manifest (models, precision ladders, PLE shards, SHA-256s, fine-tuned checkpoint slots) |
| `packages/shared/` | Shared TypeScript types, IPC channels, typed tool safety classes |
| `packages/hardware/` | Cross-platform OS/arch/RAM/VRAM/ISA/SSD detector + automatic tier/precision & memory-fit selector |
| `packages/model-manager/` | Manifest loader/validator, resumable SHA-256 verified downloader, fine-tuned checkpoint registry & atomic rollback |
| `packages/model-adapters/` | Stable `ModelAdapter` interface (`nanbeige-4.3`, `inkling-2-mini`, `qwen4-35b-a3b`, `generic-gguf`) |
| `packages/inference/` | Stable `InferenceRuntime` (`llama-server b13171` with CPU fallback, lazy PLE SSD, auto-benchmarking, + Goose v1.63.0 bridge) |
| `packages/policy/` | Python security kernel (approved paths, single-writer locks, stale-edit checks, `.cocoon-revisions/` backups, AES-GCM/keychain, approvals) |
| `packages/adapters/` | Explicit typed adapters for Word (`safe-docx` 0.27.0), Excel (`excel-mcp-server` 2.5.3), PowerPoint (`python-pptx` 1.0.2), PDF/OCR/Search (`tesseract` + `tessdata_fast` EN/FR + `PyMuPDF` + FTS5), Email & optional connectors |
| `packages/desktop/` | Compact Electron 35 + React 19 accessible EN/FR UI (zero technical jargon in ordinary workflows) |
| `packages/website/` | FreeCAD-inspired open static website (no registration/checkout) |
| `packaging/` | Reproducible macOS/Windows/Linux bundle builders, `fetch_runtimes.py`, `install_or_update.py`, offline verifier, SBOM/NOTICE generator |

## Quick Start

```bash
npm install
npm run build
npm run test:all
```

See detailed developer documentation:
- **Setup & Offline Installation**: [docs/SETUP.md](docs/SETUP.md)
- **Architecture & Stable Interfaces**: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Contributing & Hygiene Gates**: [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)
- **Adding Models, Adapters, Tools & Packs**: [docs/EXTENDING.md](docs/EXTENDING.md)
- **Measured CPU/GPU/PLE Benchmarks**: [docs/MODEL_EVALUATION.md](docs/MODEL_EVALUATION.md)
- **Cross-Platform Azure VM Qualification Report**: [docs/VM_TEST_REPORT.md](docs/VM_TEST_REPORT.md)
- **Plan, Progress & Release Blockers**: [docs/PLAN_AND_PROGRESS.md](docs/PLAN_AND_PROGRESS.md)
- **Licences, Provenance & SBOM**: [LICENSE](LICENSE), [NOTICE](NOTICE), [docs/MANIFESTS.json](docs/MANIFESTS.json), [docs/sbom.cdx.json](docs/sbom.cdx.json)
