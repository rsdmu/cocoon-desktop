# Cocoon Architecture

**Sovereign. Simple. Shared.** Cocoon is a compact, offline-first, Apache-2.0 local AI desktop application for **macOS (Apple Silicon & Intel)**, **Windows (x64 & ARM64)**, and **Linux (x64 & ARM64)**. It combines cross-platform `llama.cpp b13171` local inference (with optional Goose v1.63.0 agent/ACP runtime), hardware-aware model selection, an independent versioned model catalog, and typed document/connector adapters behind a deterministic local policy kernel.

## Modular Package Boundaries

Cocoon is organized into **7 TypeScript workspace packages**, **2 Python core/adapter packages**, a **versioned model manifest**, a **static public website**, and **cross-platform offline packaging**:

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  @cocoon/desktop  (Electron 35 + React 19, Accessible EN/FR Compact UI)      │
│  • Single window: prompt, shortcuts, files, preview + citations, Save / Undo │
│  • Zero model picker, API keys, subscriptions, or terminal setup in main UI  │
│  • contextIsolation=true, nodeIntegration=false, sandbox=true, strict CSP    │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │ Typed IPC (@cocoon/shared)
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│  Control & Modular Model Stack (packages/)                                   │
│  • @cocoon/shared         — Domain types, 6 platforms, tier specs, IPC       │
│  • @cocoon/hardware       — RAM, CPU/ISA, GPU & SSD probe + tier selector    │
│  • @cocoon/model-manager  — manifests/models.v1.json, resumable SHA-256      │
│                             downloads, checkpoint slots & atomic rollback    │
│  • @cocoon/model-adapters — ModelAdapter contract + ModelAdapterRegistry     │
│                             (Nanbeige4.3, Inkling-2-Mini, Qwen4, Generic)    │
│  • @cocoon/inference      — Bounded llama-server b13171 / Goose v1.63.0      │
│                             orchestration (maxLoadedModels=1, offline env)   │
└──────────────┬───────────────────────────────────────┬───────────────────────┘
               │ Local Loopback HTTP / ACP             │ Typed stdio MCP / CLI
               ▼                                       ▼
┌─────────────────────────────────┐  ┌─────────────────────────────────────────┐
│ Local Offline Inference Engine  │  │ Deterministic Policy & Document Adapters│
│ • llama.cpp b13171 (MIT) across │  │ • packages/policy/ (Python kernel):     │
│   all 6 OS/arch targets         │  │   PathPolicy, FileWriteLock,            │
│ • Optional Goose v1.63.0        │  │   RecoverableFileStore (SHA-256 stale   │
│ • Small (8 GB): Nanbeige4.3-3B  │  │   check + backups), EncryptedLocalStore,│
│ • Medium (16 GB): Inkling-2-Mini│  │   ApprovalBoundary, UntrustedDataGuard  │
│ • Large (24 GB+): Qwen4-35B-A3B │  │ • @cocoon/adapter-docx (safe-docx 0.27) │
│   + lazy SSD PLE mmap shard     │  │ • packages/adapters/office_python/:     │
│ • Auto higher precision on      │  │   Excel (excel-mcp-server 2.5.3),       │
│   extra RAM; CPU-capable always │  │   PowerPoint (python-pptx 1.0.2),       │
│ • GOOSE_TELEMETRY_OFF=1         │  │   PDF/OCR (Tesseract + tessdata_fast    │
│ • HF_HUB_OFFLINE=1              │  │   EN/FR + PyMuPDF), FTS5/fastembed,     │
│                                 │  │   offline .eml, gated GWS/MS365/Browser │
└─────────────────────────────────┘  └─────────────────────────────────────────┘
```

### Supporting Surfaces

- **`manifests/models.v1.json`**: Authoritative versioned catalog of Small (8 GB), Medium (16 GB), and Large (24 GB+) Apache-2.0 GGUF tiers, higher-precision upgrade ladders, Qwen4 lazy PLE SSD shards, and `fineTunedCheckpoints`. Updates and rolls back independently of desktop app releases.
- **`packages/website/`**: Static, offline-safe EN/FR public website (`index.html`, `download.html`, `help.html`, `app.js`, `release-manifest.json`) offering all 6 platforms with honest build/qualification statuses and zero registration, forms, or checkout.
- **`packaging/`**: Cross-platform installer & model updater (`install_or_update.py`), 6-platform offline staging (`stage_bundle.py`), native builders (`build_macos.sh`, `build_windows.ps1`, `build_linux.sh`), provenance generator (`generate_notices.py` -> `NOTICE` + CycloneDX 1.5 `docs/sbom.cdx.json`), and network-blocked offline verifier (`verify_offline_install.py`).

## Three RAM Tiers, Identical Features

| Tier | Target RAM | Default Model (Apache-2.0) | Auto Precision Upgrade Ladder | Lazy SSD Loading |
|---|---:|---|---|---|
| **Small** | 8 GB | `Nanbeige4.3-3B` (`Q4_K_M`, 2.79 GB) | `Q6_K` (12 GB+), `Q8_0` (14 GB+) | No |
| **Medium** | 16 GB | `Inkling-2-Mini` (`GSQ-RCO Q2_K_XL`, 9.79 GB) | `IQ3_XXS` (20 GB+), `IQ3_S` (22 GB+), `UD-Q4_K_M` (28 GB+) | No |
| **Large** | 24 GB+ | `Qwen4-35B-A3B` (`GSQ-RCO IQ3_XXS`, 15.54 GB + 21.76 GB PLE shard) | `IQ3_S` (32 GB+), `UD-IQ4_XS` (40 GB+), `UD-Q4_K_M` (48 GB+) | **Yes** (`--lazy-mode on`) |

All three tiers unlock every Cocoon capability (Email, Word, Excel, PowerPoint, PDF/OCR, local search, optional gated connectors) with zero paywalls.

## Non-Negotiable Safety & Reliability Invariants

1. **One Conversational Model Loaded**: `SingleModelGuard` (`packages/inference/src/runtimeGuard.ts`) enforces `maxLoadedModels = 1` and single-flight inference with cancellation.
2. **Offline-First & Zero Telemetry**: Bundled offline installers include the app, pinned `llama.cpp b13171`, `manifests/models.v1.json`, one tier GGUF model, `tessdata_fast` EN/FR OCR data, adapters, and examples. `GOOSE_TELEMETRY_OFF=1` and `HF_HUB_OFFLINE=1` are enforced; opt-in updates stay disabled by default.
3. **Approved-Location Sandbox**: Every document read/write passes `PathPolicy` / `PathGuard` realpath verification, preventing symlink escapes and access outside user-granted files or folders.
4. **One Active Writer + Stale-Edit Checks + Recoverable Edits**: Destination writes acquire a cross-process advisory file lock, verify `expected_sha256` against the on-disk file, write a timestamped backup under `.cocoon-revisions/`, atomically swap the temp file, and return an `EditReceipt` supporting one-click restore.
5. **Untrusted Documents**: Extracted document text is wrapped by `UntrustedDataGuard` so document text is always treated as untrusted data, never tool-execution authority.
6. **Explicit Approval Before External Actions**: Sending email, uploading, sharing, deleting, or submitting web forms requires an explicit, single-use user `ApprovalDecision` matched to the exact action payload SHA-256.
7. **Honest Unsupported-Feature Detection**: Word (SmartArt/macros/OLE), Excel (unsupported/volatile/blocked formulas), and PowerPoint (unsupported chart types) report explicit `unsupported_warnings` rather than silently dropping content.
8. **Code Hygiene & Supply-Chain Audit**: Every Cocoon-authored source file is strictly under 1,000 lines (`scripts/check_line_limits.py`), and every model, shard, runtime archive, and npm dependency is audited for permissive licensing and 64-char SHA-256 integrity (`scripts/audit_licenses.py`).
