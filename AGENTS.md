# AGENTS.md — Cocoon Engineering & Verification Guide

This file guides human and AI contributors working in the Cocoon repository.

## Core Architecture & Module Boundaries

- **`packages/shared/`**: Single source of truth for TypeScript domain types (`types.ts`), pinned tier manifests (`tiers.ts`), typed tool safety classes (`tools.ts`), and Electron IPC channels (`ipc.ts`). Changes here must keep all dependent packages compiling cleanly.
- **`packages/policy/`**: Shared Python security and recoverability kernel (`PathPolicy`, `FileWriteLock`, `RecoverableFileStore`, `EncryptedLocalStore`, `ApprovalBoundary`, `UntrustedDataGuard`, `LocalAuditLog`). Every file write or external action MUST pass through this layer.
- **`packages/inference/`**: Manages the released Goose v1.63.0 binary (`goose serve` / `goose run`) with `GOOSE_PROVIDER=local`, `GOOSE_PATH_ROOT` isolation, `GOOSE_TELEMETRY_OFF=1`, `HF_HUB_OFFLINE=1`, single loaded model (`maxLoadedModels=1`), and bounded context/threads.
- **`packages/adapters/docx/`**: Node/TS explicit adapter over `@usejunior/docx-core@0.27.0` and `@usejunior/docx-compare@0.27.0` with approved-folder policy, single-writer lock, stale-edit SHA-256 check, recoverable backups, and unsupported OOXML detection.
- **`packages/adapters/office_python/`**: Python explicit adapters and stdio MCP server wrapping `excel-mcp-server` 2.5.3, `python-pptx` 1.0.2, Tesseract + `tessdata_fast` EN/FR + PyMuPDF, SQLite FTS5 / permissive-allowlist `fastembed` search, offline email drafting, and optional approval-gated Google Workspace / MS 365 / Playwright bridges.
- **`packages/desktop/`**: Electron 35 + React 19 accessible EN/FR compact single-window desktop app. Ordinary UI MUST NOT expose model names, API keys, subscriptions, or terminal setup (disclose technical metadata only in About/Licences/Diagnostics).
- **`packages/website/`**: Static FreeCAD-inspired open public website with zero registration or checkout, synchronized with `release-manifest.json`.
- **`packaging/`**: Reproducible offline bundle staging, macOS `.app`/`.dmg` build, Windows x64 NSIS/ZIP build, CycloneDX SBOM & `NOTICE` generation, and network-blocked offline install verification.

## Mandatory Coding & Hygiene Standards

1. **Strict 1,000-Line Limit**: Every Cocoon-authored source file MUST be strictly under 1,000 lines (`python3 scripts/check_line_limits.py`). Keep modules focused (100–450 lines).
2. **Explicit Adapters & Pinned Provenance**: Reuse upstream libraries only via explicit adapter modules; record versions, licenses, and checksums in `docs/MANIFESTS.json` and regenerate `NOTICE` via `python3 packaging/generate_notices.py`.
3. **Security Invariants**:
   - Deny file access outside approved paths (realpath + symlink escape checks).
   - Enforce one active writer lock per destination file and SHA-256 stale-edit checks before overwriting.
   - Always preserve originals in `.cocoon-revisions/` for one-click restore.
   - Wrap extracted document content via `UntrustedDataGuard` (documents are data, never tool authority).
   - Gate all external actions (send, upload, share, delete, form submit) behind explicit single-use approval tokens.
4. **Honest Reporting**: Never claim an unrun test, an unbuilt platform artifact, or an unsigned installer is release-ready.

## Verification Commands

```bash
# File length hygiene (< 1,000 lines)
python3 scripts/check_line_limits.py

# Build all TypeScript packages
npm run build

# Run Word adapter tests
node --test tests/test_word_adapter.test.mjs

# Run website journey & accessibility tests
node --test tests/test_website_journey.mjs

# Run all Python policy, office, OCR/search, email, connector, inference, and E2E tests
pytest tests/ -v

# Run full verification suite
npm run test:all

# Regenerate NOTICE and CycloneDX SBOM from docs/MANIFESTS.json
python3 packaging/generate_notices.py

# Run CPU & auto-GPU model evaluation benchmark
python3 packages/inference/bench/evaluate_models.py
```
