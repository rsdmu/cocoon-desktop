#!/usr/bin/env bash
set -euo pipefail

# Reproducible macOS Apple Silicon (arm64) offline installer builder for Cocoon.
# Produces:
#   packaging/dist/Cocoon-<tier>-macos-arm64.app
#   packaging/dist/Cocoon-<tier>-macos-arm64.dmg (and .sha256)
# Signing/notarization runs only when APPLE_SIGNING_IDENTITY is configured;
# otherwise outputs are explicitly recorded as unsigned/ad-hoc.

TIER="${1:-small}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA_ROOT="${COCOON_DATA_ROOT:-$(cd "$REPO_ROOT/.." && pwd)/data}"
STAGE_DIR="$REPO_ROOT/packaging/staging/macos-arm64-$TIER"
DIST_DIR="$REPO_ROOT/packaging/dist"
APP_NAME="Cocoon-${TIER}-macos-arm64.app"
APP_PATH="$DIST_DIR/$APP_NAME"
DMG_PATH="$DIST_DIR/Cocoon-${TIER}-macos-arm64.dmg"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "ERROR: build_macos.sh must run on macOS." >&2
  exit 1
fi

echo "==> Building Cocoon workspace packages..."
(cd "$REPO_ROOT" && npm run build)

echo "==> Generating provenance NOTICE & CycloneDX SBOM..."
python3 "$REPO_ROOT/packaging/generate_notices.py"

echo "==> Staging offline bundle for macos-arm64 ($TIER)..."
python3 "$REPO_ROOT/packaging/stage_bundle.py" \
  --platform macos-arm64 \
  --tier "$TIER" \
  --data-root "$DATA_ROOT" \
  --out "$STAGE_DIR"

echo "==> Assembling macOS .app bundle..."
mkdir -p "$DIST_DIR"
rm -rf "$APP_PATH" "$DMG_PATH"

ELECTRON_APP="$REPO_ROOT/node_modules/electron/dist/Electron.app"
if [[ ! -d "$ELECTRON_APP" ]]; then
  echo "ERROR: Electron.app not found at $ELECTRON_APP. Run 'npm install' first." >&2
  exit 1
fi

cp -R "$ELECTRON_APP" "$APP_PATH"
RESOURCES="$APP_PATH/Contents/Resources"
APP_RES="$RESOURCES/app"
rm -rf "$RESOURCES/default_app.asar" "$APP_RES"
mkdir -p "$APP_RES"

# Wire Electron app payload + node_modules required by main/adapters
cp "$REPO_ROOT/packages/desktop/package.json" "$APP_RES/package.json"
cp -R "$STAGE_DIR/app/packages/desktop/dist" "$APP_RES/dist"
cp -R "$STAGE_DIR/bin" "$RESOURCES/bin"
if [[ -d "$STAGE_DIR/lib" ]]; then cp -R "$STAGE_DIR/lib" "$RESOURCES/lib"; fi
if [[ -d "$STAGE_DIR/python_env" ]]; then cp -R "$STAGE_DIR/python_env" "$RESOURCES/python_env"; fi
cp -R "$STAGE_DIR/models" "$RESOURCES/models"
cp -R "$STAGE_DIR/tessdata" "$RESOURCES/tessdata"
cp -R "$STAGE_DIR/python_runtime" "$RESOURCES/python_runtime"
cp -R "$STAGE_DIR/examples" "$RESOURCES/examples"
cp "$STAGE_DIR/LICENSE" "$STAGE_DIR/NOTICE" "$STAGE_DIR/MANIFESTS.json" "$STAGE_DIR/bundle-manifest.json" "$RESOURCES/"

# Bundle compiled workspace modules and production Node dependencies (excluding dev/build tools)
mkdir -p "$APP_RES/node_modules/@cocoon"
cp -R "$REPO_ROOT/packages/shared" "$APP_RES/node_modules/@cocoon/shared"
cp -R "$REPO_ROOT/packages/inference" "$APP_RES/node_modules/@cocoon/inference"
cp -R "$REPO_ROOT/packages/adapters/docx" "$APP_RES/node_modules/@cocoon/adapter-docx"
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
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString 0.1.0" "$PLIST" || true
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion 0.1.0" "$PLIST" || true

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
DMG_STAGE="$REPO_ROOT/packaging/staging/dmg-$TIER"
rm -rf "$DMG_STAGE"
mkdir -p "$DMG_STAGE"
cp -R "$APP_PATH" "$DMG_STAGE/Cocoon.app"
ln -s /Applications "$DMG_STAGE/Applications"

hdiutil create \
  -volname "Cocoon ($TIER)" \
  -srcfolder "$DMG_STAGE" \
  -ov \
  -format UDZO \
  "$DMG_PATH"

rm -rf "$DMG_STAGE" "$STAGE_DIR"

DMG_SHA=$(shasum -a 256 "$DMG_PATH" | awk '{print $1}')
DMG_BYTES=$(stat -f%z "$DMG_PATH")
APP_BYTES=$(du -sk "$APP_PATH" | awk '{print $1 * 1024}')
echo "$DMG_SHA  $(basename "$DMG_PATH")" > "${DMG_PATH}.sha256"

python3 - "$DIST_DIR/build-macos-${TIER}.json" "$TIER" "$DMG_PATH" "$DMG_BYTES" "$APP_BYTES" "$DMG_SHA" "$SIGNED_STATUS" <<'PY'
import json, sys, pathlib
out, tier, dmg, dmg_b, app_b, sha, signed = sys.argv[1:]
data = {
    "platform": "macos-arm64",
    "tier": tier,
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
