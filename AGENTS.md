# AGENTS.md — Cocoon Engineering & Verification Guide

This guide defines Cocoon's strict modular boundaries, coding rules, and verification commands for human and AI contributors.

## Separated Modules & Stable Interfaces

- **`manifests/models.v1.json`**: Versioned, app-independent catalog of GGUF tiers (`8 GB` Nanbeige4.3-3B, `16 GB` Inkling-2-Mini GSQ-RCO, `24 GB+` Qwen4-35B-A3B GSQ-RCO + lazy SSD PLE), higher-precision ladders, and fine-tuned checkpoints.
- **`packages/shared/`**: Cross-package domain types, 6-platform IDs, typed tool safety registry, and Electron IPC channel contracts.
- **`packages/hardware/`**: Cross-platform hardware detection (`detectHardware`) + automatic tier/precision & memory-fit checking (`checkMemoryFit`, `selectTierAndVariant`).
- **`packages/model-manager/`**: Versioned manifest validation, resumable SHA-256 verified downloads, multi-shard (`model` + `ple_ssd`) staging, custom fine-tuned checkpoints, and atomic model rollback.
- **`packages/model-adapters/`**: `ModelAdapter` interface + `nanbeige-4.3`, `inkling-2-mini`, `qwen4-35b-a3b` (`--ple` + `--lazy-mode on`), `generic-gguf`, and `ModelAdapterRegistry`.
- **`packages/inference/`**: `InferenceRuntime` (`LlamaServerRuntime` for `llama.cpp b13171` across 6 platforms with automatic CPU fallback `-ngl 0`, lazy PLE SSD, single-model guard, and built-in `runRuntimeBenchmark`) + Goose `v1.63.0` loopback integration.
- **`packages/policy/` & `packages/adapters/`**: Shared security boundary (approved folders, single-writer locks, stale-edit SHA-256 checks, recoverable backups, AES-256-GCM/keychain, approval gates, untrusted-data framing) and typed office/OCR/search/email/connector adapters.
- **`packages/desktop/` & `packages/website/`**: Accessible EN/FR UI (model names & technical settings hidden from everyday workflows, disclosed in About/Licences/Diagnostics) and direct-access static website.
- **`packaging/`**: Cross-platform `fetch_runtimes.py`, `install_or_update.py`, `stage_bundle.py`, `build_macos.sh`, `build_windows.ps1`, `build_linux.sh`, `verify_offline_install.py`, and `generate_notices.py`.

## Mandatory Engineering Rules

1. **Strict `< 1,000`-Line Limit**: Every Cocoon-authored source file must stay strictly under 1,000 lines (`python3 scripts/check_line_limits.py`).
2. **License & Provenance Discipline**: All default models and dependencies must be permissive open source (Apache-2.0 / MIT / BSD / ISC) with 64-char SHA-256 pins verified by `python3 scripts/audit_licenses.py`.
3. **Security Invariants**: Offline-first, `GOOSE_TELEMETRY_OFF=1`, `--offline`, least-privilege file grants, single-writer locks, stale-edit rejection, recoverable backups, untrusted document quarantine, and explicit human approval before external actions.
4. **Honest Reporting**: Never claim an unrun test, unverified platform build, or unsigned artifact is release-ready.

## Verification Commands

```bash
python3 scripts/check_line_limits.py
python3 scripts/audit_licenses.py
npm run build
npm run test:all
python3 packaging/install_or_update.py --action status
```

See also [docs/SETUP.md](docs/SETUP.md), [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md), and [docs/EXTENDING.md](docs/EXTENDING.md).
