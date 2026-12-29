#!/usr/bin/env bash
set -euo pipefail

# Reproducible macOS (Apple Silicon) offline installer builder for Cocoon.
# Usage:
#   bash packaging/build_macos.sh
# Produces:
#   packaging/dist/Cocoon-macos-<arch>.app
#   packaging/dist/Cocoon-macos-<arch>.dmg (and .sha256)
#   packaging/dist/build-macos-<arch>.json
# Signing/notarization runs only when APPLE_SIGNING_IDENTITY is configured;
# otherwise outputs are explicitly recorded as unsigned/ad-hoc.

ARCH="${1:-arm64}"

if [[ "$ARCH" != "arm64" ]]; then
  echo "ERROR: Cocoon is built for Apple Silicon only (got: $ARCH)" >&2
  exit 1
fi

PLATFORM="macos-${ARCH}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DATA_ROOT="${COCOON_DATA_ROOT:-$(cd "$REPO_ROOT/.." && pwd)/data}"
STAGE_DIR="$REPO_ROOT/packaging/staging/${PLATFORM}"
DIST_DIR="$REPO_ROOT/packaging/dist"
APP_NAME="Cocoon-${PLATFORM}.app"
APP_PATH="$DIST_DIR/$APP_NAME"
DMG_PATH="$DIST_DIR/Cocoon-${PLATFORM}.dmg"
APP_VERSION="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$REPO_ROOT/package.json")"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "ERROR: build_macos.sh must run on macOS." >&2
  exit 1
fi

if [[ "${COCOON_SKIP_BUILD:-0}" != "1" ]]; then
  echo "==> Building the Cocoon workspace..."
  (cd "$REPO_ROOT" && npm run build)
fi
# npm installs Electron without its program: this fetches it, checked, unless it is there.
node "$REPO_ROOT/node_modules/electron/install.js"

echo "==> Generating provenance NOTICE & CycloneDX SBOM..."
python3 "$REPO_ROOT/packaging/generate_notices.py"

echo "==> Staging offline bundle for ${PLATFORM}..."
python3 "$REPO_ROOT/packaging/stage_bundle.py" \
  --platform "$PLATFORM" \
  --data-root "$DATA_ROOT" \
  --out "$STAGE_DIR"

echo "==> Assembling macOS .app bundle (${PLATFORM})..."
mkdir -p "$DIST_DIR"
rm -rf "$APP_PATH" "$DMG_PATH"

ELECTRON_APP="$REPO_ROOT/node_modules/electron/dist/Electron.app"
cp -RP "$ELECTRON_APP" "$APP_PATH"
RESOURCES="$APP_PATH/Contents/Resources"
rm -rf "$RESOURCES/default_app.asar" "$RESOURCES/app"
# The staged folder is the resources folder: app, plugins, word, runtimes, notices.
cp -RP "$STAGE_DIR/." "$RESOURCES/"
# Electron.app does not hold the licences of Chromium: they stand beside it.
cp "$REPO_ROOT/node_modules/electron/dist/LICENSES.chromium.html" "$RESOURCES/"

# The icon, under the name Info.plist already gives.
cp "$REPO_ROOT/packages/desktop/assets/icon/cocoon.icns" "$RESOURCES/electron.icns"

# Update Info.plist branding & Cocoon bundle identifier
PLIST="$APP_PATH/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleName Cocoon" "$PLIST" || true
/usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName Cocoon" "$PLIST" || true
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier org.cocoonlab.cocoon" "$PLIST" || true
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString ${APP_VERSION}" "$PLIST" || true
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion ${APP_VERSION}" "$PLIST" || true

# What the Mac tells the person the first time one speaks to Cocoon, in the language of the Mac.
/usr/libexec/PlistBuddy -c "Set :NSMicrophoneUsageDescription Cocoon writes what you say, on this computer. The sound goes nowhere." "$PLIST"
echo 'NSMicrophoneUsageDescription = "Cocoon écrit ce que vous dites, sur cet ordinateur. Le son ne va nulle part.";' > "$RESOURCES/fr.lproj/InfoPlist.strings"
# Electron names these too. Cocoon asks for none of them.
for unused in NSCameraUsageDescription NSAudioCaptureUsageDescription NSBluetoothAlwaysUsageDescription NSBluetoothPeripheralUsageDescription; do
  /usr/libexec/PlistBuddy -c "Delete :$unused" "$PLIST"
done

# The engine asks for macOS 13.3. A program that asks for a newer one would not start on the computers we name.
OLDEST_MACOS="13.3"
/usr/libexec/PlistBuddy -c "Set :LSMinimumSystemVersion $OLDEST_MACOS" "$PLIST"
# otool ends with an error at the first script among them, and reads the rest.
NEWER="$(find "$APP_PATH" -type f \( -perm +111 -o -name '*.dylib' -o -name '*.so' \) -print0 | { xargs -0 otool -l 2>/dev/null || true; } | awk -v oldest="$OLDEST_MACOS" '
  BEGIN { split(oldest, us, ".") }
  /:$/ { file = $0 }
  $1 == "minos" { read++; split($2, it, "."); if (it[1] + 0 > us[1] + 0 || (it[1] + 0 == us[1] + 0 && it[2] + 0 > us[2] + 0)) print file, $2 }
  END { if (read < 50) print "only " read + 0 " programs were read" }')"
if [[ -n "$NEWER" ]]; then
  echo "ERROR: these ask for a newer macOS than $OLDEST_MACOS:" >&2
  echo "$NEWER" >&2
  exit 1
fi

SIGNED_STATUS="unsigned_adhoc"
if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  echo "==> Signing macOS bundle with Developer ID..."
  codesign --deep --force --options runtime --entitlements "$REPO_ROOT/packaging/macos.entitlements" --sign "$APPLE_SIGNING_IDENTITY" "$APP_PATH"
  SIGNED_STATUS="signed_developer_id"
else
  echo "==> No APPLE_SIGNING_IDENTITY set; applying ad-hoc local signature (NOT release-signed/notarized)."
  codesign --force --deep --sign - "$APP_PATH" || true
fi

echo "==> Creating offline DMG installer..."
DMG_STAGE="$REPO_ROOT/packaging/staging/dmg-${PLATFORM}"
rm -rf "$DMG_STAGE"
mkdir -p "$DMG_STAGE"
cp -RP "$APP_PATH" "$DMG_STAGE/Cocoon.app"
ln -s /Applications "$DMG_STAGE/Applications"

# Two steps: packed while it is made, the image is a fifth larger than packed afterwards.
RAW_DMG="$DMG_STAGE-raw.dmg"
hdiutil create -volname "Cocoon" -srcfolder "$DMG_STAGE" -ov -format UDRO "$RAW_DMG"
hdiutil convert "$RAW_DMG" -ov -format ULMO -o "$DMG_PATH"

rm -rf "$DMG_STAGE" "$RAW_DMG" "$STAGE_DIR"

DMG_SHA=$(shasum -a 256 "$DMG_PATH" | awk '{print $1}')
DMG_BYTES=$(stat -f%z "$DMG_PATH")
APP_BYTES=$(du -sk "$APP_PATH" | awk '{print $1 * 1024}')
echo "$DMG_SHA  $(basename "$DMG_PATH")" > "${DMG_PATH}.sha256"

python3 - "$DIST_DIR/build-macos-${ARCH}.json" "$PLATFORM" "$APP_VERSION" "$DMG_PATH" "$DMG_BYTES" "$APP_BYTES" "$DMG_SHA" "$SIGNED_STATUS" <<'PY'
import json, sys, pathlib
out, platform, version, dmg, dmg_b, app_b, sha, signed = sys.argv[1:]
data = {
    "version": version,
    "platform": platform,
    "llamaCppRelease": "b13755",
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
