# State of the release

Version `0.2.0`, last checked on 2026-12-14. The artifacts below were built from that version, before the new workspace: build and verify them again before a release.

## Verified v0.2.0 Offline Artifacts

| Artifact | Size | SHA-256 | Offline & Clean-Env Verification | Signing Status |
|---|---:|---|---|---|
| `Cocoon-small-macos-arm64.dmg` (local `packaging/dist/`) | 2.9 GB (`3,105,967,333` B) | `9844707aa84b983ca07a4d897cfc3a06183413bed3746a953b588063e3826ed8` | `verify_offline_install.py` PASS under sterile `env -i PATH=/usr/bin:/bin` (bundled Python 3.11 + Tesseract 5.5.4 + `llama.cpp b13171` + `Nanbeige4.3-3B Q4_K_M`) | `unsigned_adhoc` (NOT notarized) |
| `Cocoon-small-linux-x64.tar.gz` (verified on Azure Ubuntu 24.04) | 2.7 GB | `1a80503ce879723ad105f03c94a2f4f43b5c9a3aa15a92f3748e3ff0a7a53eac` | Extracted & passed `verify_offline_install.py` with network blackholed (inference, OCR, `.eml`, `.xlsx`, `.docx`) | Unsigned tarball |
| `windows-x64/small` offline stage (verified on Azure Windows Server 2022) | 2.65 GiB (`2,850,690,000` B) | Staged manifest verified | Passed `verify_offline_install.py` with network blackholed (`llama-server.exe` inference, `.eml`, `.xlsx`, `.docx`) | Unsigned (`selfContainedPython/Tesseract: false`) |

## Honest Remaining Release Blockers (Not Public-Release Signed Yet)

1. **Code Signing & Apple Notarization**: No `APPLE_SIGNING_IDENTITY` / `notarytool` credentials or Windows Authenticode / Azure Trusted Signing certificate were configured in this environment. Built macOS DMGs use ad-hoc signing (`unsigned_adhoc`) and are **not Apple-notarized or Authenticode-signed**.
2. **Native Windows/Linux Clean-Machine Installer Assembly**: `packaging/bundle_runtimes_windows.py` (embeddable Python 3.11 + wheels + Tesseract + VC++ DLLs) and `packaging/bundle_runtimes_linux.py` (relocatable CPython + Tesseract `.so` closure + AppImage support) are implemented and unit-tested (`10/10` pass), and need a final clean-machine NSIS `.exe` / `.AppImage` assembly pass on native Windows 11 and Linux release runners alongside signing certificates.
3. **Physical Intel macOS & ARM64 Linux/Windows Build Hosts**: Cross-platform `llama.cpp b13171` binaries and staging scripts are verified for all 6 platforms (`macos-arm64`, `macos-x64`, `windows-x64`, `windows-arm64`, `linux-x64`, `linux-arm64`), and `macos-15-intel` runs in GitHub Actions CI, but final signed `.dmg`/`.exe`/`.tar.gz` binaries for `macos-x64`, `windows-arm64`, and `linux-arm64` should be assembled on matching native runners.
