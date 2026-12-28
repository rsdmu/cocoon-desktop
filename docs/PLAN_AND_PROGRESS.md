# State of the release

Version `0.2.0`, last checked on 2026-12-28. Nothing is published yet.

## The installers

One for each system, without a model: Cocoon downloads the one that suits the computer. Each was built, installed and tried on a clean machine ([run 52343960865](https://github.com/rsdmu/cocoon-desktop/actions/runs/52343960865)), Windows also taken away again. None is kept or signed.

| Installer | Download | On the disk |
|---|---:|---:|
| `Cocoon-macos-arm64.dmg` | 132 MB | 408 MB |
| `Cocoon-win32-x64-setup.exe` | 168 MB | 515 MB |
| `Cocoon-linux-x64.tar.gz` | 192 MB | 469 MB |

## What a release still waits for

1. **Signing**: Apple Developer ID and notarisation, and a certificate for Windows. See [legal/INSTALLERS.md](legal/INSTALLERS.md).
2. **Real computers**: the installers were tried on rented machines only.
3. **Macs with Intel, and Windows or Linux on ARM**: the engine is there for each, and the tests run on a Mac with Intel. No installer was tried, and nothing makes the Python and the Tesseract of a Mac with Intel yet.
