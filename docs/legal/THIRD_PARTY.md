# Third-party licences

Cocoon's own code is under Apache-2.0 (`LICENSE`). What it ships or downloads stays under its own licence.

| Part | Licence | What it asks of us | Where we do it |
|---|---|---|---|
| Inkling-2-Mini and its converted files | Apache-2.0, plus the [Model Acceptable Use Policy](https://thinkingmachines.ai/model-acceptable-use-policy/) of Thinking Machines | Use within the policy. Whoever passes the model on answers for the use others make of it | `NOTICE`; the terms of use must repeat the limits |
| Muse Glimmer 1.5 and its converted files | Apache-2.0, and the [Muse Glimmer Usage Policy](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B/blob/main/USAGE_POLICY.md) of Meta | Pass on the licence. Use within the policy, tell people the known dangers, never pass its text off as written by a person. Not meant for people under 18 | `LICENSE`, `NOTICE`, the terms of use |
| llama.cpp, React, fflate, qrcode-generator, Electron | MIT | Keep the copyright line and the text | `NOTICE` |
| cpp-httplib, xxHash, BoringSSL and others inside llama.cpp, and the packages of its own page, which Cocoon never opens | MIT, BSD, ISC, Apache-2.0, public domain | Keep the copyright lines and the texts | `NOTICE`, from `packaging/licenses/llama.cpp-parts.json` |
| Shaderc, glslang, SPIRV-Tools and SPIRV-Headers, in the part of llama.cpp for graphics cards (Windows and Linux, x64) | Apache-2.0, BSD, MIT, terms of NVIDIA that ask for the notice, and a parser made with Bison, whose exception lets it have any licence | Keep the copyright lines and the texts | `NOTICE` |
| The logo of llama.cpp, inside that page | CC-BY-NC-4.0, with a [written permission](https://github.com/ggml-org/llama-brand) to pass it on with the program, also in what is sold | Name where it comes from | `NOTICE` |
| Chromium, inside Electron | Many licences | Ship `LICENSES.chromium.html` | Comes with Electron. The macOS build copies it into the resources folder |
| FFmpeg, inside Electron | LGPL-2.1-or-later | Text, source address, a library anyone can replace | `NOTICE` |
| pdf.js, @usejunior/docx-core and docx-compare, Tesseract, tessdata_fast | Apache-2.0 | Pass on the licence and their notices | `LICENSE`, `NOTICE` |
| Python and its packages | PSF-2.0, MIT, BSD, MIT-CMU | Keep the copyright lines and the texts | `NOTICE` |
| ONNX Runtime, which tells voices apart, and what is compiled in it (ONNX, Abseil, Protocol Buffers, RE2 and others) | MIT, Apache-2.0, BSD, BSL-1.0 | Keep the copyright lines and the texts | `NOTICE`, from `packaging/licenses/npm-onnxruntime-web.txt` |
| community-1 of pyannote, which tells the voices of a meeting apart, and its converted files | CC-BY-4.0 | Name its makers, the licence and what was changed | `NOTICE`, from `credit` in `manifests/voice.v1.json` |
| pyannote.audio, VBx and Kaldi, which our own grouping of voices follows | MIT, Apache-2.0 | Keep the copyright lines and the text | `NOTICE` |
| Eigen, inside ONNX Runtime | MPL-2.0 | Text, source address, unchanged. It covers its own files, not what is built with them | `NOTICE` |
| GNU libiconv, inside the lxml package | LGPL-2.1-or-later | Text, source address, a module anyone can rebuild | `NOTICE` |
| NSIS and electron-builder, which make the Windows installer, and two of its plug-ins (UAC, WinShell) | Zlib, MIT, « freeware » | Keep the notices | `NOTICE` |
| StdUtils and Nsis7z, plug-ins inside the Windows installer | LGPL-2.1-or-later | Text, source address, unchanged copies. The author of StdUtils says that an installer which only loads it is a work that uses the library | `NOTICE` |
| Geist, Outfit | OFL-1.1 | Text beside each font, never sold alone. Neither reserves a name. Bundling with Apache-2.0 software is allowed | `*.OFL.txt` beside the fonts, `NOTICE` |
| Microsoft Visual C++ runtime, Windows only | Microsoft terms | Only a licensed Visual Studio user may redistribute it | The person who builds for Windows |
| Office.js | Microsoft terms | Loaded from Microsoft, never copied | `packages/desktop/src/renderer/word.html` |

Every name, version and licence is in `docs/MANIFESTS.json` and `docs/sbom.cdx.json` (CycloneDX 1.5). Every text is in `NOTICE`, which the app shows under Settings, About.

jszip is offered under MIT or GPL-3.0: Cocoon uses it under MIT.

## Rules

- **Shipped:** permissive licences only. An LGPL or MPL part must be named, with its source, in `weakCopyleft` and in the audit. There are five. No GPL, AGPL or non-commercial licence; the logo inside llama.cpp is the one exception, named in the audit. The parser that Bison wrote for glslang is not under the GPL: its exception says so.
- **One model only:** CC-BY-4.0, for the one that tells voices apart. It is downloaded, never changed, and its makers are named.
- **Fonts only:** OFL-1.1. **Development only:** MIT-0 and data licences such as CC-BY-4.0.
- **Fine-tuned models** keep the licence and terms of the model they come from.
- **Source files:** a new file may start with `SPDX-License-Identifier: Apache-2.0`. Existing files are not edited for it: `LICENSE` covers them. A file copied from elsewhere keeps its own header and says it was changed.

## Adding a part

1. Read its licence at the source, and what is compiled inside it.
2. Add it to `docs/MANIFESTS.json` and its text to `packaging/licenses/`. npm packages are listed by themselves; they need only their text, `npm-<name>.txt`. A Python package also goes in `packaging/requirements.in`, and `requirements.txt` is made again by the command at its top. For a new release of llama.cpp, run `python3 packaging/engine_parts.py`.
3. Run `npm run notices:generate`, then `npm run test:licenses`.
4. After building a runtime, run `python3 scripts/audit_licenses.py --runtime <folder>`. It opens what is really inside. The folder may also be the resources folder of an installed app.

## Still open before a release

- Rebuild every bundled Python: those built before 28 December 2026 may contain `pip` with certifi, under MPL-2.0, or PyMuPDF, under AGPL-3.0. The bundlers leave them out, and an installer with a part that nobody named is not made. Built and opened for macOS arm64 only.
- The libraries around Tesseract were read on macOS only. On Linux and Windows the build stops at the first library that is not in the list: usual Windows packages of Tesseract can contain other LGPL libraries.
- The audit reads declared licences. It is not legal advice, and it cannot see a library that a package contains without saying so.
