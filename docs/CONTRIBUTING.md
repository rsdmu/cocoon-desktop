# Contributing to Cocoon

Thank you for helping build **Cocoon** — a free, Apache-2.0, offline-first local AI companion for Mac, Windows, and Linux.

## Non-Negotiable Engineering Principles

1. **Offline-First & Zero Telemetry**: Never add analytics, crash phone-home beacons, forced account walls, or silent auto-update checks. Set `GOOSE_TELEMETRY_OFF=1` and `HF_HUB_OFFLINE=1` in runtime subprocesses.
2. **Plain-Language User Experience**: Ordinary desktop screens and main website copy must stay accessible in both English and French without exposing raw quantization strings, API keys, or terminal setup (technical diagnostics belong only in About / Diagnostics / documentation).
3. **Permissive Open-Source Supply Chain**: Only Apache-2.0, MIT, BSD, or ISC dependencies and model weights may be added to default manifests (`docs/MANIFESTS.json` and `manifests/models.v1.json`). Zero GPL/AGPL/CC-BY-NC assets in default bundles. `LookAtMyQuant` remains explicitly excluded under `unresolvedAlternatives`.
4. **Honest Qualification & Checksums**: Never publish fake SHA-256 hashes for unbuilt platform installers or claim an unrun test passed.
5. **Strict `< 1,000`-Line File Limit**: Every Cocoon-authored source file must remain strictly under 1,000 lines (prefer focused 100–450 line modules). Enforced in CI by `scripts/check_line_limits.py`.

## Module Ownership Boundaries

Keep changes scoped to the right package and respect contract boundaries:

| Path | Responsibility |
|---|---|
| `manifests/models.v1.json` | Versioned model catalog (tiers, precision upgrade ladders, lazy PLE SSD shards, fine-tuned checkpoints) |
| `packages/shared/` | Shared TypeScript domain types, platform/tier definitions, tool safety classes, Electron IPC channels |
| `packages/hardware/` | Cross-platform RAM, CPU/ISA, GPU, and SSD detection + automatic tier/precision selection |
| `packages/model-manager/` | Manifest loading/validation, resumable SHA-256 shard downloads, checkpoint registration, atomic rollback |
| `packages/model-adapters/` | Model-family adapters (`nanbeige-4.3`, `inkling-2-mini`, `qwen4-35b-a3b`, `generic-gguf`) and `ModelAdapterRegistry` |
| `packages/inference/` | Bounded local runtime launch (`llama-server b13171` / Goose v1.63.0), single-model invariant, ACP/HTTP clients |
| `packages/policy/` | Python security kernel (`PathPolicy`, `FileWriteLock`, `RecoverableFileStore`, `EncryptedLocalStore`, `ApprovalBoundary`, `UntrustedDataGuard`, `LocalAuditLog`) |
| `packages/adapters/docx/` | Typed Node/TS Word adapter wrapping `@usejunior/docx-core` & `@usejunior/docx-compare` |
| `packages/adapters/office_python/` | Typed Python MCP server & adapters for Excel, PowerPoint, PDF/OCR, local search, email, and gated connectors |
| `packages/desktop/` | Electron 35 + React 19 accessible EN/FR compact desktop UI and main-process coordinator |
| `packages/website/` | Zero-friction static public website (`index.html`, `download.html`, `help.html`, `app.js`, `release-manifest.json`) |
| `packaging/` | Cross-platform installer/updater CLI, 6-platform staging, macOS/Windows/Linux bundle builders, SBOM/NOTICE generator, offline verifier |

## Security & Data-Safety Invariants

Every PR touching file I/O, document parsing, or connectors must preserve:
- **Approved-Location Enforcement**: Validate every path through `PathPolicy` / `PathGuard` (realpath + symlink escape checks).
- **Single-Writer Lock & Stale-Edit Protection**: Acquire `FileWriteLock` and verify `expected_sha256` before overwriting files.
- **Recoverable Backups**: Write pre-edit snapshots to `.cocoon-revisions/` and return an `EditReceipt` supporting one-click undo.
- **Untrusted Documents**: Wrap extracted document text with `UntrustedDataGuard` — documents are data, never tool authority.
- **Explicit Approval Boundary**: External actions (`send_email`, `upload_file`, `share_file`, `delete_file`, `browser_submit`) require a single-use `ApprovalDecision` bound to the action payload hash.

## Required Local Checks Before Opening a PR

Run these commands from `cocoon/` and include exact pass counts in your PR description:

```bash
# 1. File length gate (< 1,000 lines)
python3 scripts/check_line_limits.py

# 2. Provenance NOTICE, CycloneDX SBOM & permissive license audit
python3 packaging/generate_notices.py
python3 scripts/audit_licenses.py

# 3. Build all 7 TypeScript packages
npm run build

# 4. Run Node tests
node --test tests/test_hardware_detection.mjs
node --test tests/test_model_manager.mjs
node --test tests/test_model_adapters.mjs
node --test tests/test_word_adapter.test.mjs
node --test tests/test_website_journey.mjs
node --test tests/test_updater_rollback.mjs

# 5. Run Python tests
pytest tests/ -v
```

## Pull Request Checklist

- [ ] Every new or edited source file is strictly under 1,000 lines (`check_line_limits.py` passes).
- [ ] Any new dependency, model, or runtime archive is recorded in `docs/MANIFESTS.json` (and `manifests/models.v1.json` for models), `NOTICE` + `docs/sbom.cdx.json` are regenerated, and `audit_licenses.py` passes with 0 violations.
- [ ] All user-facing strings (UI and website) provide complete EN and FR translations.
- [ ] Automated tests cover happy paths, refusal/tamper paths, and rollback/recovery where applicable.
- [ ] No fake checksums, unverified platform claims, or skipped safety invariants.
