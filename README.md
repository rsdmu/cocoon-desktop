# Cocoon

**Sovereign. Simple. Shared.**  
Free, open-source, offline-first local AI companion for Mac and Windows that turns user intent into completed work across files and everyday apps.

- **One application, three sizes, identical features**: Small (8 GB RAM target), Medium (16 GB), and Large (32 GB) — no paywalls, subscriptions, accounts, API keys, or terminal setup.
- **Offline-first & CPU-capable**: Powered by the released [Goose v1.63.0](https://github.com/aaif-goose/goose) runtime and its integrated `llama.cpp` engine running Apache-2.0 Qwen3.5 GGUF models locally on CPU (with optional automatic GPU acceleration).
- **Everyday work with safety built in**:
  - **Email**: draft, rewrite, summarize, prepare replies, export `.eml`; sending requires explicit approval through an optional connected account.
  - **Word**: create and edit editable `.docx` letters/reports with headings, lists, tables, pictures, templates, tracked-change edits, and version comparisons (via `@usejunior/docx-core` & `@usejunior/docx-compare` 0.27.0).
  - **Excel**: create/edit `.xlsx` tables, formatting, bar/line/pie charts, and evaluate declared formulas locally while flagging unsupported calculations (via `excel-mcp-server` 2.5.3).
  - **PowerPoint**: create/edit template-based `.pptx` decks with text, pictures, tables, and editable charts (via `python-pptx` 1.0.2).
  - **Documents & OCR**: read PDFs, run offline EN/FR Tesseract OCR (`tessdata_fast`), search approved folders locally with verifiable source/page/line citations.
  - **Optional connectors**: Google Workspace, Microsoft 365, and hardened Playwright browser automation — disconnected and read-only by default, with explicit approval before external actions.
- **Recoverable & private by default**: approved-folder sandboxing, one active writer lock per file, SHA-256 stale-edit detection, versioned pre-edit backups with one-click restore, AES-256-GCM encrypted local storage, OS keychain integration, zero telemetry (`GOOSE_TELEMETRY_OFF=1`), and accessible English/French UI.

## Repository Layout

| Path | Responsibility |
|---|---|
| `packages/shared/` | Shared TypeScript types, Small/Medium/Large tier manifests, typed tool registry, IPC contract |
| `packages/policy/` | Python security boundary: approved paths, single-writer locks, stale-edit checks, recoverable backups, AES-GCM/keychain store, approvals, audit log |
| `packages/inference/` | Released Goose v1.63.0 + `llama.cpp` runtime controller, isolated config generator, ACP client, and CPU/GPU model benchmark harness |
| `packages/adapters/docx/` | Word adapter wrapping `safe-docx` (`@usejunior/docx-core` & `@usejunior/docx-compare` 0.27.0) + MCP server |
| `packages/adapters/office_python/` | Python adapters & MCP server for Excel, PowerPoint, PDF/OCR/local search, Email, and optional connectors |
| `packages/desktop/` | Electron + React compact single-window desktop app (accessible EN/FR, no technical jargon in normal flow) |
| `packages/website/` | Simple, FreeCAD-inspired open public website (no registration/checkout) |
| `examples/` | Bundled EN/FR everyday example files + optional free Québec municipal workflow pack |
| `packaging/` | Reproducible macOS arm64 & Windows x64 offline installer pipelines, notice/SBOM generator, offline verifier |
| `docs/` | Architecture, spec alignment, provenance manifests (`MANIFESTS.json`, `sbom.cdx.json`), model benchmarks, progress & blockers |
| `tests/` | Full automated unit, adapter, security, inference, website, and end-to-end test suite |

## Quick Start (Development)

Prerequisites: Node.js 22+, Python 3.11+, Tesseract 5+.

```bash
# 1. Install JS dependencies and build all TypeScript packages
npm install
npm run build

# 2. Run all verification tests (line limits, TS build, Word, Website, Policy, Office, OCR, Inference, E2E)
npm run test:all

# 3. Preview the public website locally
npm run website:dev

# 4. Launch the Cocoon desktop app locally
npm start --workspace=packages/desktop
```

## Reproducible Offline Packaging

```bash
# macOS Apple Silicon (produces .app, .dmg, .sha256, and build metadata; unsigned unless APPLE_SIGNING_IDENTITY is set)
bash packaging/build_macos.sh small

# Verify the staged offline macOS bundle with network access blocked
python3 packaging/verify_offline_install.py packaging/dist/Cocoon-small-macos-arm64.app/Contents/Resources

# Windows x64 (run on Windows 11 x64 host; produces portable zip & NSIS setup.exe)
pwsh packaging/build_windows.ps1 -Tier small
```

## Licences & Provenance

Cocoon-authored code is licensed under **Apache-2.0** ([LICENSE](LICENSE)). Full third-party component provenance, pinned versions, model SHA-256 checksums, and excluded unresolved alternatives are recorded in [NOTICE](NOTICE), [docs/MANIFESTS.json](docs/MANIFESTS.json), and [docs/sbom.cdx.json](docs/sbom.cdx.json).
