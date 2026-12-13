# Cocoon Architecture

**Sovereign. Simple. Shared.** Cocoon is one compact local desktop application for macOS and Windows built on the released Goose v1.63.0 runtime (`llama.cpp` integrated via `oi-kit-local-inference`) and explicit typed adapters over shortlisted open-source modules.

## System Topology

```
┌──────────────────────────────────────────────────────────────────────────┐
│  Cocoon Desktop UI (Electron 35 + React 19 + Accessible EN/FR)          │
│  • One compact window: request box, shortcuts, files, preview, Save/Undo│
│  • Zero model picker, API keys, subscriptions, or terminal controls      │
│  • contextIsolation=true, nodeIntegration=false, strict CSP              │
└───────────────────────────────┬──────────────────────────────────────────┘
                                │ Typed IPC (@cocoon/shared)
                                ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  Cocoon Main Process & Task Coordinator (packages/desktop/src/main/)     │
│  • Isolated state root (COCOON_DATA_DIR / GOOSE_PATH_ROOT)               │
│  • Preview-first execution -> explicit Save / Apply / Send / Undo        │
│  • Approval boundary before any external action                          │
└──────────────┬───────────────────────────────────────┬───────────────────┘
               │ Local ACP / Goose CLI                 │ Typed stdio MCP / CLI
               ▼                                       ▼
┌─────────────────────────────────┐  ┌─────────────────────────────────────┐
│ Released Goose v1.63.0 Runtime  │  │ Shared Policy Engine & Typed Tools  │
│ (packages/inference/)           │  │ (packages/policy/ & adapters/)      │
│ • Provider locked to `local`    │  │ • PathPolicy (approved dirs only)   │
│ • Bundled Qwen3.5 GGUF (1 tier) │  │ • FileWriteLock (1 writer/file)     │
│ • 1 conversational model loaded │  │ • RecoverableFileStore (SHA-256     │
│ • Bounded ctx, threads & batch  │  │   stale-edit + versioned backups)   │
│ • CPU-capable + optional GPU    │  │ • AES-256-GCM + OS Keychain         │
│ • GOOSE_TELEMETRY_OFF=1         │  │ • UntrustedDataGuard (prompt iso)   │
│ • HF_HUB_OFFLINE=1              │  │ • Word (safe-docx 0.27.0)           │
│ • Shell/developer ext disabled  │  │ • Excel (excel-mcp-server 2.5.3)    │
└─────────────────────────────────┘  │ • PowerPoint (python-pptx 1.0.2)    │
                                     │ • PDF/OCR/Search (Tesseract +       │
                                     │   tessdata_fast EN/FR + PyMuPDF +   │
                                     │   SQLite FTS5 / fastembed allowlist)│
                                     │ • Email (offline .eml + gated send) │
                                     │ • Optional GWS / MS365 / Playwright │
                                     └─────────────────────────────────────┘
```

## Non-Negotiable Safety & Reliability Invariants

1. **One Conversational Model Loaded**: `runtimeGuard.ts` and `GooseRuntimeController` enforce `maxLoadedModels = 1` and single-flight inference with cancellation.
2. **Offline-First & Zero Telemetry**: Bundled offline installers include the app, Goose v1.63.0 binary, one tier GGUF model, `tessdata_fast` EN/FR OCR data, adapters, and examples. `GOOSE_TELEMETRY_OFF=1`, `GOOSE_TELEMETRY_ENABLED: false`, `HF_HUB_OFFLINE=1`, and auto-updater is disabled unless explicitly requested.
3. **Approved-Location Sandbox**: Every document read/write passes `PathPolicy` / `PathGuard` realpath verification, preventing symlink escapes and access outside user-granted folders.
4. **One Active Writer + Stale-Edit Checks + Recoverable Edits**: Destination writes acquire a cross-process advisory file lock, verify `expected_sha256` against the on-disk file, write a timestamped backup under `.cocoon-revisions/`, atomically swap the temp file, and return an `EditReceipt` supporting one-click restore.
5. **Untrusted Documents**: Extracted document text is wrapped by `UntrustedDataGuard` so document text is always treated as untrusted data, never tool-execution authority.
6. **Explicit Approval Before External Actions**: Sending email, uploading, sharing, deleting, or submitting web forms requires an explicit, single-use user `ApprovalDecision` matched to the exact action payload hash.
7. **Honest Unsupported-Feature Detection**: Word (SmartArt/macros/OLE), Excel (unsupported/volatile/dangerous formulas), and PowerPoint (unsupported chart types) report explicit `unsupported_warnings` rather than silently dropping content.
8. **Code Hygiene**: Every Cocoon-authored source file is strictly under 1,000 lines, enforced by `scripts/check_line_limits.py`.
