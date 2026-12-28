# Cocoon Developer Setup & Local Packaging Guide

This guide covers setting up Cocoon locally on **macOS (Apple Silicon & Intel)**, **Windows (x64 & ARM64)**, and **Linux (x64 & ARM64)**, fetching pinned `llama.cpp b13171` runtimes, installing verified Apache-2.0 models, and running offline verification.

## 1. Prerequisites

- **Node.js 22+** (`node --version`)
- **Python 3.11+** (`python3 --version`)
- **Tesseract 5+** for offline EN/FR OCR tests (`eng` and `fra` `tessdata_fast` language files are already bundled under `packages/desktop/assets/tessdata/`):
  - **macOS**: `brew install tesseract`
  - **Ubuntu / Debian**: `sudo apt-get install tesseract-ocr libgomp1 libssl3` (`llama.cpp` takes OpenMP and OpenSSL 3 from the system, on a person's computer too)
  - **Windows**: install Tesseract 5 (or point `COCOON_TESSERACT_BIN` to `tesseract.exe`) and the **Microsoft Visual C++ 2015–2022 Redistributable (x64)** for Tesseract and `llama-server.exe`. PDF files are read and drawn by `pypdfium2`, installed with the Python packages

## 2. Install Dependencies & Build the Workspace

```bash
cd cocoon

# Install JS workspace dependencies and compile the @cocoon/* packages
npm install
npm run build

# Python policy, office adapters and test dependencies, in an environment of this folder
python3.11 -m venv .venv
.venv/bin/pip install -e ".[dev]"        # Windows: .venv\Scripts\pip install -e ".[dev]"
```

Cocoon started from this folder uses `.venv` by itself. For the Python tests and the `python3` commands below, run `source .venv/bin/activate` first (Windows: `.venv\Scripts\activate`). To use another Python, set `COCOON_PYTHON_BIN`.


## 3. Fetch Pinned Cross-Platform `llama.cpp b13171` Runtimes

Cocoon ships pinned `llama.cpp b13171` (MIT) server binaries for all 6 platform targets. Their exact SHA-256 checksums are recorded in `docs/MANIFESTS.json`.

```bash
# Download all 6 platform archives and extract the host platform into ../data/runtime/llama-b13171/
python3 packaging/fetch_runtimes.py

# Or fetch only a single platform (e.g. linux-x64, windows-x64, macos-x64, macos-arm64)
python3 packaging/fetch_runtimes.py --platforms linux-x64 --extract linux-x64
```

## 4. Probe Hardware & Install Models via `install_or_update.py`

Models and fine-tuned checkpoints update independently of desktop app releases using `manifests/models.v1.json`.

```bash
# 1. Probe local RAM, CPU cores, free disk, SSD status, and recommended tier/precision
python3 packaging/install_or_update.py --action status

# 2. Preview what will be installed without downloading anything
python3 packaging/install_or_update.py --action install --dry-run

# 3. Download & SHA-256 verify runtime + recommended tier (resumable, atomic commit)
python3 packaging/install_or_update.py --action install

# 4. Explicitly install a specific tier or precision variant (including Qwen4 lazy PLE SSD shard)
python3 packaging/install_or_update.py --action install --tier small --variant q4_k_m
python3 packaging/install_or_update.py --action install --tier large --variant gsq_rco_iq3_xxs

# 5. Update the model catalog independently of an app release, then roll back if needed
python3 packaging/install_or_update.py --action update-manifest --manifest-source /path/to/models.v2.json
python3 packaging/install_or_update.py --action rollback
```

Key flags:
- `--state-dir <dir>` (or `COCOON_DATA_DIR`): isolate state away from `~/.cocoon`.
- `--offline`: refuse all network requests; verify only against local cache (`--local-cache-dir` or `../data/models/`).
- `--json`: emit machine-readable JSON output for automation and CI.

## 5. Run Verification Suites

```bash
# Fast compliance checks (line limits, notices/SBOM, license audit, website)
python3 scripts/check_line_limits.py
python3 packaging/generate_notices.py
python3 scripts/audit_licenses.py
node --test tests/test_website_journey.mjs

# All Node/TypeScript module tests
node --test tests/test_hardware_detection.mjs
node --test tests/test_model_manager.mjs
node --test tests/test_model_adapters.mjs
node --test tests/test_word_adapter.test.mjs

# All Python policy, office, OCR, MCP, and round-trip tests
pytest tests/ -v
```

## 6. Reproducible Offline Bundles & Offline Verification

```bash
# Stage an offline bundle for any of the 6 platforms (verifying runtime & model SHA-256)
python3 packaging/stage_bundle.py \
  --platform macos-arm64 \
  --tier small \
  --out packaging/staging/macos-arm64-small

# Verify staged bundle end-to-end with network access blocked (live CPU inference + .eml/.xlsx/.docx/OCR)
python3 packaging/verify_offline_install.py packaging/staging/macos-arm64-small

# The Python and the Tesseract of an installer, made on the system it is for. They need uv; on Linux and Windows also --out <data>/runtime/<platform>-selfcontained
python3 packaging/bundle_runtimes_macos.py --out ../data/runtime/macos-arm64-selfcontained

# Build platform installers / portable bundles. A part that is missing, or that docs/MANIFESTS.json does not name, stops them:
bash packaging/build_macos.sh small arm64      # macOS Apple Silicon (.app + .dmg)
bash packaging/build_macos.sh small x64        # macOS Intel (.app + .dmg): stops for now, nothing makes its Python and Tesseract yet
pwsh packaging/build_windows.ps1 -Tier small -Arch x64    # Windows x64 (zip / NSIS)
pwsh packaging/build_windows.ps1 -Tier small -Arch arm64  # Windows ARM64 (zip / NSIS)
bash packaging/build_linux.sh small x64        # Linux x64 (.tar.gz + .sha256)
bash packaging/build_linux.sh small arm64      # Linux ARM64 (.tar.gz + .sha256)
```

## 7. Launching Desktop & Website Locally

```bash
# Launch desktop app (offline defaults enforced)
npm start --workspace=packages/desktop

# Preview public static website at http://127.0.0.1:4173
npm run website:dev
```

## 8. Troubleshooting

- **Large tier (`24 GB+ RAM`) on spinning HDD**: `Qwen4-35B-A3B` streams its `ple_ssd` auxiliary lookup shard lazily via mmap. If your storage is a mechanical HDD, `install_or_update.py` automatically recommends **Medium (`16 GB RAM`)** unless `--tier large` is explicitly passed.
- **Tesseract not found**: Set `COCOON_TESSERACT_BIN` and `COCOON_TESSDATA_DIR=packages/desktop/assets/tessdata`.
- **Unsigned local macOS builds**: Local `.dmg` builds without `APPLE_SIGNING_IDENTITY` are ad-hoc signed and explicitly marked `unsigned_adhoc` in build metadata; never distribute unsigned builds as notarized releases.
- **Interrupted model downloads**: Re-run `packaging/install_or_update.py --action install`; partial `.part` files under `<models_dir>/.staging/` resume automatically via HTTP `Range` and are committed atomically only after full streaming SHA-256 verification.
