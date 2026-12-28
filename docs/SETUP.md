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

## 4. Install a Model

The settings of Cocoon do it. Without a window, once the packages are built:

```bash
npm run model -- status    # what this computer can hold, and what is there
npm run model -- install   # download the model for this computer, check its hash, use it
npm run model -- better    # a finer version, when this computer can hold one
npm run model -- back      # the version before
```

`--data <folder>` names another folder than the one of `npm run serve`. A download that stops goes on where it was.

**Without a network:** on another computer, download the file that `manifests/models.v1.json` names for this size, and check its `sha256`. Put it in this folder, under the same name. Cocoon finds it by itself.

| | Cocoon in its window | Cocoon in a browser (`npm run serve`) |
|---|---|---|
| macOS | `~/Library/Application Support/@cocoon/desktop/cocoon-state/models` | `~/Library/Application Support/Cocoon Browser/models` |
| Windows | `%APPDATA%\@cocoon\desktop\cocoon-state\models` | `%LOCALAPPDATA%\Cocoon Browser\models` |
| Linux | `~/.config/@cocoon/desktop/cocoon-state/models` | `~/.local/share/Cocoon Browser/models` |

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
# Stage an offline bundle for any of the 6 platforms (no model is in it)
python3 packaging/stage_bundle.py \
  --platform macos-arm64 \
  --out packaging/staging/macos-arm64

# Verify staged bundle end-to-end with network access blocked (.eml/.xlsx/.docx/OCR)
python3 packaging/verify_offline_install.py packaging/staging/macos-arm64

# The Python and the Tesseract of an installer, made on the system it is for. Tesseract is built from its sources, a few minutes.
# They need git, uv and a C++ compiler; on macOS and Linux also pkg-config, on x64 also nasm
python3 packaging/bundle_runtimes.py

# Build platform installers / portable bundles. A part that is missing, or that docs/MANIFESTS.json does not name, stops them:
bash packaging/build_macos.sh arm64      # macOS Apple Silicon (.app + .dmg)
bash packaging/build_macos.sh x64        # macOS Intel (.app + .dmg): stops for now, nothing makes its Python and Tesseract yet
pwsh packaging/build_windows.ps1 -Arch x64    # Windows x64 (NSIS)
pwsh packaging/build_windows.ps1 -Arch arm64  # Windows ARM64 (NSIS)
bash packaging/build_linux.sh x64        # Linux x64 (.tar.gz + .sha256)
bash packaging/build_linux.sh arm64      # Linux ARM64 (.tar.gz + .sha256)
```

## 7. Launching Desktop & Website Locally

```bash
# Launch desktop app (offline defaults enforced)
npm start --workspace=packages/desktop

# Preview public static website at http://127.0.0.1:4173
npm run website:dev
```

## 8. Troubleshooting

- **Tesseract not found**: Set `COCOON_TESSERACT_BIN` and `COCOON_TESSDATA_DIR=packages/desktop/assets/tessdata`.
- **Unsigned local macOS builds**: Local `.dmg` builds without `APPLE_SIGNING_IDENTITY` are ad-hoc signed and explicitly marked `unsigned_adhoc` in build metadata; never distribute unsigned builds as notarized releases.
- **Interrupted model downloads**: run `npm run model -- install` again. Partial `.part` files go on where they were, and are used only once their hash is right.
