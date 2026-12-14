#!/usr/bin/env bash
set -euo pipefail

# Reproducible macOS (Apple Silicon arm64 or Intel x64) offline installer builder for Cocoon.
# Usage:
#   bash packaging/build_macos.sh [small|medium|large] [arm64|x64]
# Produces:
#   packaging/dist/Cocoon-<tier>-macos-<arch>.app
#   packaging/dist/Cocoon-<tier>-macos-<arch>.dmg (and .sha256)
#   packaging/dist/build-macos-<arch>-<tier>.json
# Signing/notarization runs only when APPLE_SIGNING_IDENTITY is configured;
# otherwise outputs are explicitly recorded as unsigned/ad-hoc.

TIER="${1:-small}"
ARCH="${2:-arm64}"

if [[ "$TIER" != "small" && "$TIER" != "medium" && "$TIER" != "large" ]]; then
  echo "ERROR: TIER must be small, medium, or large (got: $TIER)" >&2
  exit 1
fi
if [[ "$ARCH" != "arm64" && "$ARCH" != "x64" ]]; then
  echo "ERROR: ARCH must be arm64 or x64 (got: $ARCH)" >&2
  exit 1
fi

PLATFORM="macos-${ARCH}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA_ROOT="${COCOON_DATA_ROOT:-$(cd "$REPO_ROOT/.." && pwd)/data}"
STAGE_DIR="$REPO_ROOT/packaging/staging/${PLATFORM}-${TIER}"
DIST_DIR="$REPO_ROOT/packaging/dist"
APP_NAME="Cocoon-${TIER}-${PLATFORM}.app"
APP_PATH="$DIST_DIR/$APP_NAME"
DMG_PATH="$DIST_DIR/Cocoon-${TIER}-${PLATFORM}.dmg"
APP_VERSION="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$REPO_ROOT/package.json")"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "ERROR: build_macos.sh must run on macOS." >&2
  exit 1
fi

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

echo "==> Assembling macOS .app bundle (${PLATFORM})..."
mkdir -p "$DIST_DIR"
rm -rf "$APP_PATH" "$DMG_PATH"

ELECTRON_APP="$REPO_ROOT/node_modules/electron/dist/Electron.app"
if [[ ! -d "$ELECTRON_APP" ]]; then
  echo "ERROR: Electron.app not found at $ELECTRON_APP. Run 'npm install' first." >&2
  exit 1
fi

cp -RP "$ELECTRON_APP" "$APP_PATH"
RESOURCES="$APP_PATH/Contents/Resources"
APP_RES="$RESOURCES/app"
rm -rf "$RESOURCES/default_app.asar" "$APP_RES"
mkdir -p "$APP_RES"

# Wire Electron app payload + runtime binaries (llama-server b13171 + dylibs + optional goose)
cp "$REPO_ROOT/packages/desktop/package.json" "$APP_RES/package.json"
cp -RP "$STAGE_DIR/app/packages/desktop/dist" "$APP_RES/dist"
cp -RP "$STAGE_DIR/bin" "$RESOURCES/bin"
if [[ -d "$STAGE_DIR/lib" ]]; then cp -RP "$STAGE_DIR/lib" "$RESOURCES/lib"; fi
if [[ -d "$STAGE_DIR/python_env" ]]; then cp -RP "$STAGE_DIR/python_env" "$RESOURCES/python_env"; fi
cp -RP "$STAGE_DIR/manifests" "$RESOURCES/manifests"
cp -RP "$STAGE_DIR/models" "$RESOURCES/models"
cp -RP "$STAGE_DIR/tessdata" "$RESOURCES/tessdata"
cp -RP "$STAGE_DIR/python_runtime" "$RESOURCES/python_runtime"
cp -RP "$STAGE_DIR/examples" "$RESOURCES/examples"
cp "$STAGE_DIR/LICENSE" "$STAGE_DIR/NOTICE" "$STAGE_DIR/MANIFESTS.json" "$STAGE_DIR/bundle-manifest.json" "$RESOURCES/"
if [[ -f "$STAGE_DIR/sbom.cdx.json" ]]; then cp "$STAGE_DIR/sbom.cdx.json" "$RESOURCES/"; fi

# Bundle all 7 compiled @cocoon/* workspace packages + production Node dependencies
mkdir -p "$APP_RES/node_modules/@cocoon"
cp -RP "$REPO_ROOT/packages/shared" "$APP_RES/node_modules/@cocoon/shared"
cp -RP "$REPO_ROOT/packages/hardware" "$APP_RES/node_modules/@cocoon/hardware"
cp -RP "$REPO_ROOT/packages/model-manager" "$APP_RES/node_modules/@cocoon/model-manager"
cp -RP "$REPO_ROOT/packages/model-adapters" "$APP_RES/node_modules/@cocoon/model-adapters"
cp -RP "$REPO_ROOT/packages/inference" "$APP_RES/node_modules/@cocoon/inference"
cp -RP "$REPO_ROOT/packages/adapters/docx" "$APP_RES/node_modules/@cocoon/adapter-docx"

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

# Update Info.plist branding & Cocoon bundle identifier
PLIST="$APP_PATH/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleName Cocoon" "$PLIST" || true
/usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName Cocoon" "$PLIST" || true
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier org.cocoonlab.cocoon" "$PLIST" || true
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString ${APP_VERSION}" "$PLIST" || true
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion ${APP_VERSION}" "$PLIST" || true

SIGNED_STATUS="unsigned_adhoc"
if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  echo "==> Signing macOS bundle with Developer ID..."
  codesign --deep --force --options runtime --sign "$APPLE_SIGNING_IDENTITY" "$APP_PATH"
  SIGNED_STATUS="signed_developer_id"
else
  echo "==> No APPLE_SIGNING_IDENTITY set; applying ad-hoc local signature (NOT release-signed/notarized)."
  codesign --force --deep --sign - "$APP_PATH" || true
fi

echo "==> Creating offline DMG installer..."
DMG_STAGE="$REPO_ROOT/packaging/staging/dmg-${PLATFORM}-${TIER}"
rm -rf "$DMG_STAGE"
mkdir -p "$DMG_STAGE"
cp -RP "$APP_PATH" "$DMG_STAGE/Cocoon.app"
ln -s /Applications "$DMG_STAGE/Applications"

hdiutil create \
  -volname "Cocoon ($TIER, $ARCH)" \
  -srcfolder "$DMG_STAGE" \
  -ov \
  -format UDZO \
  "$DMG_PATH"

rm -rf "$DMG_STAGE" "$STAGE_DIR"

DMG_SHA=$(shasum -a 256 "$DMG_PATH" | awk '{print $1}')
DMG_BYTES=$(stat -f%z "$DMG_PATH")
APP_BYTES=$(du -sk "$APP_PATH" | awk '{print $1 * 1024}')
echo "$DMG_SHA  $(basename "$DMG_PATH")" > "${DMG_PATH}.sha256"

python3 - "$DIST_DIR/build-macos-${ARCH}-${TIER}.json" "$PLATFORM" "$TIER" "$APP_VERSION" "$DMG_PATH" "$DMG_BYTES" "$APP_BYTES" "$DMG_SHA" "$SIGNED_STATUS" <<'PY'
import json, sys, pathlib
out, platform, tier, version, dmg, dmg_b, app_b, sha, signed = sys.argv[1:]
data = {
    "version": version,
    "platform": platform,
    "tier": tier,
    "llamaCppRelease": "b13171",
    "artifact": pathlib.Path(dmg).name,
    "downloadBytes": int(dmg_b),
    "installedBytes": int(app_b),
    "sha256": sha,
    "signingStatus": signed,
    "notarized": False,
}
pathlib.Path(out).write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
print(json.dumps(data, indent=2))
PY
