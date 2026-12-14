#!/usr/bin/env bash
set -euo pipefail

# Reproducible Linux (x64 or arm64) offline bundle builder for Cocoon.
# Usage:
#   bash packaging/build_linux.sh [small|medium|large] [x64|arm64]
# Produces:
#   packaging/dist/Cocoon-<tier>-linux-<arch>.tar.gz
#   packaging/dist/Cocoon-<tier>-linux-<arch>.tar.gz.sha256
#   packaging/dist/Cocoon-<tier>-linux-<arch>.AppImage (optional, when appimagetool is in PATH)
#   packaging/dist/build-linux-<arch>-<tier>.json

TIER="${1:-small}"
ARCH="${2:-x64}"

if [[ "$TIER" != "small" && "$TIER" != "medium" && "$TIER" != "large" ]]; then
  echo "ERROR: TIER must be small, medium, or large (got: $TIER)" >&2
  exit 1
fi
if [[ "$ARCH" != "x64" && "$ARCH" != "arm64" ]]; then
  echo "ERROR: ARCH must be x64 or arm64 (got: $ARCH)" >&2
  exit 1
fi

PLATFORM="linux-${ARCH}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA_ROOT="${COCOON_DATA_ROOT:-$(cd "$REPO_ROOT/.." && pwd)/data}"
STAGE_DIR="$REPO_ROOT/packaging/staging/${PLATFORM}-${TIER}"
DIST_DIR="$REPO_ROOT/packaging/dist"
BUNDLE_NAME="Cocoon-${TIER}-${PLATFORM}"
BUNDLE_DIR="$REPO_ROOT/packaging/staging/assemble-${BUNDLE_NAME}"
TARBALL_PATH="$DIST_DIR/${BUNDLE_NAME}.tar.gz"
APP_VERSION="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$REPO_ROOT/package.json")"

if [[ "${COCOON_SKIP_BUILD:-0}" != "1" ]]; then
  echo "==> Building all 7 Cocoon workspace packages..."
  (cd "$REPO_ROOT" && npm run build)
fi

echo "==> Generating provenance NOTICE & CycloneDX SBOM..."
python3 "$REPO_ROOT/packaging/generate_notices.py"

STAGE_FLAGS=()
if [[ "${COCOON_SKIP_MODEL_IF_MISSING:-0}" == "1" ]]; then
  STAGE_FLAGS+=(--skip-model-if-missing)
fi
if [[ "${COCOON_SKIP_RUNTIME_IF_MISSING:-0}" == "1" ]]; then
  STAGE_FLAGS+=(--skip-runtime-if-missing)
fi
if [[ -n "${COCOON_VARIANT:-}" ]]; then
  STAGE_FLAGS+=(--variant "$COCOON_VARIANT")
fi

echo "==> Staging offline bundle for ${PLATFORM} (${TIER})..."
python3 "$REPO_ROOT/packaging/stage_bundle.py" \
  --platform "$PLATFORM" \
  --tier "$TIER" \
  --data-root "$DATA_ROOT" \
  --out "$STAGE_DIR" \
  "${STAGE_FLAGS[@]}"

echo "==> Assembling Linux ${ARCH} offline bundle..."
mkdir -p "$DIST_DIR"
rm -rf "$BUNDLE_DIR" "$TARBALL_PATH"
mkdir -p "$BUNDLE_DIR/$BUNDLE_NAME/resources/app/node_modules/@cocoon"

TARGET_ROOT="$BUNDLE_DIR/$BUNDLE_NAME"
RES_DIR="$TARGET_ROOT/resources"
APP_RES="$RES_DIR/app"

# Include native Electron runtime if building on matching Linux host
ELECTRON_BUNDLED="false"
HOST_ARCH="$(uname -m)"
if [[ "$(uname -s)" == "Linux" ]]; then
  if { [[ "$ARCH" == "x64" && "$HOST_ARCH" == "x86_64" ]] || [[ "$ARCH" == "arm64" && ( "$HOST_ARCH" == "aarch64" || "$HOST_ARCH" == "arm64" ) ]]; } && [[ -d "$REPO_ROOT/node_modules/electron/dist" ]]; then
    cp -RP "$REPO_ROOT/node_modules/electron/dist" "$TARGET_ROOT/electron"
    ELECTRON_BUNDLED="true"
  fi
fi

cp "$REPO_ROOT/packages/desktop/package.json" "$APP_RES/package.json"
if [[ -d "$STAGE_DIR/app/packages/desktop/dist" ]]; then
  cp -RP "$STAGE_DIR/app/packages/desktop/dist" "$APP_RES/dist"
fi

# Bundle all 7 @cocoon/* workspace packages + production Node deps
cp -RP "$REPO_ROOT/packages/shared" "$APP_RES/node_modules/@cocoon/shared"
cp -RP "$REPO_ROOT/packages/hardware" "$APP_RES/node_modules/@cocoon/hardware"
cp -RP "$REPO_ROOT/packages/model-manager" "$APP_RES/node_modules/@cocoon/model-manager"
cp -RP "$REPO_ROOT/packages/model-adapters" "$APP_RES/node_modules/@cocoon/model-adapters"
cp -RP "$REPO_ROOT/packages/inference" "$APP_RES/node_modules/@cocoon/inference"
cp -RP "$REPO_ROOT/packages/adapters/docx" "$APP_RES/node_modules/@cocoon/adapter-docx"

if [[ -d "$REPO_ROOT/node_modules" ]]; then
  python3 - "$REPO_ROOT/node_modules" "$APP_RES/node_modules" <<'PY'
import pathlib, shutil, sys
src_nm, dst_nm = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
exclude = {
    "@cocoon", "electron", "typescript", "vite", "@vitejs", "esbuild", "@esbuild",
    "rollup", "@rollup", "@types", "react", "react-dom", "postcss", "lightningcss",
    "@babel", "scheduler", "csstype", ".bin", ".package-lock.json",
}
for entry in src_nm.iterdir():
    if entry.name in exclude or entry.name.startswith("."):
        continue
    target = dst_nm / entry.name
    if target.exists():
        continue
    if entry.is_dir():
        shutil.copytree(entry, target, symlinks=True)
    else:
        shutil.copy2(entry, target)
PY
fi

# Copy runtime binaries (llama-server b13171 + .so* shared libs, self-contained python_env & lib), manifests, models, tessdata, adapters, legal notices
for item in bin lib python_env manifests models tessdata python_runtime examples; do
  if [[ -d "$STAGE_DIR/$item" ]]; then
    cp -RP "$STAGE_DIR/$item" "$RES_DIR/$item"
  fi
done
for file_item in LICENSE NOTICE MANIFESTS.json bundle-manifest.json sbom.cdx.json; do
  if [[ -f "$STAGE_DIR/$file_item" ]]; then
    cp "$STAGE_DIR/$file_item" "$RES_DIR/$file_item"
    cp "$STAGE_DIR/$file_item" "$TARGET_ROOT/$file_item"
  fi
done

# Emit clean POSIX launcher script (preserves offline-first defaults & LD_LIBRARY_PATH for resources/lib:resources/bin)
cat > "$TARGET_ROOT/cocoon-launcher.sh" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
export LD_LIBRARY_PATH="${ROOT_DIR}/resources/lib:${ROOT_DIR}/resources/bin${LD_LIBRARY_PATH:+:${LD_LIBRARY_PATH}}"
export COCOON_RESOURCES_DIR="${ROOT_DIR}/resources"
export COCOON_TESSDATA_DIR="${ROOT_DIR}/resources/tessdata"
if [[ -x "${ROOT_DIR}/resources/bin/tesseract" ]]; then
  export COCOON_TESSERACT_BIN="${ROOT_DIR}/resources/bin/tesseract"
fi
export GOOSE_TELEMETRY_OFF=1
export HF_HUB_OFFLINE=1
if [[ -x "${ROOT_DIR}/electron/electron" ]]; then
  exec "${ROOT_DIR}/electron/electron" "${ROOT_DIR}/resources/app" "$@"
elif command -v electron >/dev/null 2>&1; then
  exec electron "${ROOT_DIR}/resources/app" "$@"
else
  echo "Cocoon resources staged at ${ROOT_DIR}/resources (install Electron or run on matching Linux host build)." >&2
  exit 1
fi
SH
chmod 0755 "$TARGET_ROOT/cocoon-launcher.sh"

cat > "$TARGET_ROOT/cocoon" <<'SH'
#!/usr/bin/env bash
exec "$(cd "$(dirname "$0")" && pwd)/cocoon-launcher.sh" "$@"
SH
chmod 0755 "$TARGET_ROOT/cocoon"

echo "==> Creating reproducible .tar.gz archive..."
tar -czf "$TARBALL_PATH" -C "$BUNDLE_DIR" "$BUNDLE_NAME"

INSTALLED_BYTES="$(python3 -c 'import pathlib,sys; p=pathlib.Path(sys.argv[1]); print(sum(f.stat().st_size for f in p.rglob("*") if f.is_file() and not f.is_symlink()))' "$TARGET_ROOT")"

APPIMAGE_PATH="$DIST_DIR/${BUNDLE_NAME}.AppImage"
APPIMAGE_ARTIFACT=""
APPIMAGE_SHA=""
rm -f "$APPIMAGE_PATH" "${APPIMAGE_PATH}.sha256"
if command -v appimagetool >/dev/null 2>&1; then
  echo "==> Assembling optional Linux .AppImage via appimagetool..."
  APPDIR="$BUNDLE_DIR/${BUNDLE_NAME}.AppDir"
  rm -rf "$APPDIR"
  mkdir -p "$APPDIR"
  cp -RP "$TARGET_ROOT/." "$APPDIR/"
  cat > "$APPDIR/AppRun" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
exec "${HERE}/cocoon-launcher.sh" "$@"
SH
  chmod 0755 "$APPDIR/AppRun"
  cat > "$APPDIR/cocoon.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=Cocoon
Comment=Offline Local AI Document Assistant
Exec=cocoon-launcher.sh
Icon=cocoon
Categories=Office;Utility;
Terminal=false
DESKTOP
  cat > "$APPDIR/cocoon.svg" <<'SVG'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1f3a5f"/><circle cx="32" cy="32" r="18" fill="#f4efe6"/></svg>
SVG
  APPIMAGE_ARCH="x86_64"
  if [[ "$ARCH" == "arm64" ]]; then
    APPIMAGE_ARCH="aarch64"
  fi
  ARCH="$APPIMAGE_ARCH" appimagetool --no-appstream "$APPDIR" "$APPIMAGE_PATH"
  APPIMAGE_SHA="$(python3 -c 'import hashlib,sys; h=hashlib.sha256(); fh=open(sys.argv[1],"rb"); [h.update(c) for c in iter(lambda: fh.read(1048576), b"")]; print(h.hexdigest())' "$APPIMAGE_PATH")"
  echo "${APPIMAGE_SHA}  $(basename "$APPIMAGE_PATH")" > "${APPIMAGE_PATH}.sha256"
  APPIMAGE_ARTIFACT="$(basename "$APPIMAGE_PATH")"
else
  echo "==> appimagetool not found in PATH; skipping optional .AppImage (producing .tar.gz + .sha256)."
fi

rm -rf "$BUNDLE_DIR" "$STAGE_DIR"

TAR_SHA="$(python3 -c 'import hashlib,pathlib,sys; h=hashlib.sha256(); fh=open(sys.argv[1],"rb"); [h.update(c) for c in iter(lambda: fh.read(1048576), b"")]; print(h.hexdigest())' "$TARBALL_PATH")"
TAR_BYTES="$(python3 -c 'import pathlib,sys; print(pathlib.Path(sys.argv[1]).stat().st_size)' "$TARBALL_PATH")"
echo "${TAR_SHA}  $(basename "$TARBALL_PATH")" > "${TARBALL_PATH}.sha256"

python3 - "$DIST_DIR/build-linux-${ARCH}-${TIER}.json" "$PLATFORM" "$TIER" "$APP_VERSION" "$TARBALL_PATH" "$TAR_BYTES" "$INSTALLED_BYTES" "$TAR_SHA" "$ELECTRON_BUNDLED" "$APPIMAGE_ARTIFACT" "$APPIMAGE_SHA" <<'PY'
import json, sys, pathlib
out, platform, tier, version, tar_path, tar_b, inst_b, sha, electron_bundled, appimage_art, appimage_sha = sys.argv[1:]
data = {
    "version": version,
    "platform": platform,
    "tier": tier,
    "llamaCppRelease": "b13171",
    "artifact": pathlib.Path(tar_path).name,
    "downloadBytes": int(tar_b),
    "installedBytes": int(inst_b),
    "sha256": sha,
    "appImageArtifact": appimage_art or None,
    "appImageSha256": appimage_sha or None,
    "electronBundled": electron_bundled == "true",
    "signingStatus": "unsigned",
}
pathlib.Path(out).write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
print(json.dumps(data, indent=2))
PY
