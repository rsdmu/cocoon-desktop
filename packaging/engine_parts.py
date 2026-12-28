#!/usr/bin/env python3
"""Writes packaging/licenses/llama.cpp-parts.json: what others wrote inside the engine, with the licence texts.

To run when the release of llama.cpp changes: python packaging/engine_parts.py. It reads the sources of that release
and the packages that its own page is made with. Cocoon never opens this page (--no-webui), and it ships all the same.
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import pathlib
import re
import tarfile
import urllib.request
from typing import Any

import node_runtime
from fetch_runtimes import LLAMA_RELEASE

SOURCES = f"https://raw.githubusercontent.com/ggml-org/llama.cpp/{LLAMA_RELEASE}/"
PAGE = "ui/apps/chat/"
OUTPUT = pathlib.Path(__file__).resolve().parent / "licenses" / "llama.cpp-parts.json"
# Compiled in. Without a file: nothing is asked of who passes them on.
COMPILED = [
    ("BoringSSL", "Apache-2.0", None),
    ("cpp-httplib", "MIT", "vendor/cpp-httplib/LICENSE"),
    ("JSON for Modern C++", "MIT", "licenses/LICENSE-jsonhpp"),
    ("xxHash", "BSD-2-Clause", "vendor/hash/xxhash/LICENSE"),
    ("rotate-bits", "MIT", "vendor/hash/rotate-bits/LICENSE.md"),
    ("llamafile (sgemm)", "MIT", "ggml/src/ggml-cpu/llamafile/sgemm.cpp"),
    ("SHA-1 by Steve Reid", "LicenseRef-public-domain", None),
    ("SHA-256 by Igor Pavlov", "LicenseRef-public-domain", None),
    ("miniaudio", "Unlicense OR MIT-0", None),
    ("Wuffs", "MIT OR Apache-2.0", "vendor/wuffs/LICENSE"),
    ("subprocess.h", "Unlicense", None),
    ("decimal.js", "MIT", f"{PAGE}src/lib/vendors/decimal.js/LICENCE.md"),
    ("nerdamer-prime", "MIT", f"{PAGE}src/lib/vendors/nerdamer-prime/LICENSE"),
    ("big-integer", "Unlicense", None),
]
# On Linux the engine takes OpenSSL from the system.
_ELSEWHERE = {"BoringSSL": ["macos-arm64", "windows-arm64", "windows-x64"]}
# What builds, tests or serves the page is not in it.
_TOOLS = re.compile(r"storybook|chromatic|eslint|playwright|vitest|vite|prettier|typescript|sass|tailwindcss$|@tailwindcss|http-server|mdsvex|svelte-check|@types|globals|load-config|adapter-static|protocol/(node|server)$")
_TERMS = re.compile(r"[^/]+/(licen[sc]e(\.\w+)?|notice(\.\w+)?|fonts/OFL\.txt|BRAND-USAGE\.md)", re.IGNORECASE)
_CREDIT = re.compile(r"^\W*(Copyright( ?\([cC]\)| ?©)?,? +(by )?(?!Holder)[\dA-Z]|\([cC]\) +\d).*$", re.MULTILINE)


def _get(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=60) as answer:
        return answer.read()


def _in_page(lock: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """The packages of the page, by their place in its package-lock.json."""
    found: dict[str, dict[str, Any]] = {}
    waiting = [("", name) for name in lock[""]["devDependencies"]]
    while waiting:
        importer, name = waiting.pop()
        at = None if _TOOLS.search(name) else node_runtime.resolve(lock, importer, name)
        if at is None or at in found or not lock[at].get("resolved"):
            continue
        found[at] = lock[at]
        waiting += [(at, child) for key in ("dependencies", "peerDependencies") for child in lock[at].get(key, {})]
    return found


def _package(at: str, entry: dict[str, Any]) -> tuple[dict[str, str], str]:
    data = _get(entry["resolved"])
    if entry["integrity"] != "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode():
        raise ValueError(f"{at}: this is not the file that package-lock.json names")
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        texts = [archive.extractfile(one).read().decode("utf-8", "replace") for one in archive if one.isfile() and _TERMS.fullmatch(one.name)]
        about = json.load(archive.extractfile(next(one for one in archive if re.fullmatch(r"[^/]+/package\.json", one.name))))
    author = about.get("author") or ""
    author = author if isinstance(author, str) else author.get("name", "")
    text = "\n\n".join(texts) or f"Copyright (c) {author}\n{about['license']}"
    return {"name": at.rpartition("node_modules/")[2], "version": entry["version"], "license": entry.get("license") or "MIT"}, text


def _split(text: str) -> tuple[list[str], str]:
    """Who is to be named, and the terms. The Apache License 2.0 is left out: it is Cocoon's own, in LICENSE."""
    text = re.sub(r"^// ?", "", text.replace("\r", "").split("\n\n//")[0], flags=re.MULTILINE)
    text = re.sub(r"\s*Apache License\s+Version 2\.0, January 2004.*?END OF TERMS AND CONDITIONS(\s*APPENDIX: .*?limitations under the License\.)?", "", text, flags=re.DOTALL)
    credits = [re.sub(r"\s+", " ", line.group(0)).strip(" *#") for line in _CREDIT.finditer(text) if "yyyy" not in line.group(0)]
    return credits, _CREDIT.sub("", text).strip()


def _same(text: str) -> str:
    """Two texts that differ by their title, their lines or their marks are one."""
    words = re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()
    return re.sub(r"^(the )?(mit|isc) licen[sc]e( mit)? |all rights reserved ", "", words)


def main() -> int:
    parts = [({"name": name, "version": LLAMA_RELEASE, "license": licence}, _get(SOURCES + file).decode() if file else "") for name, licence, file in COMPILED]
    lock = json.loads(_get(f"{SOURCES}{PAGE}package-lock.json"))["packages"]
    # A package that stands in several places of the page, at one version, is one part.
    page = {(at.rpartition("node_modules/")[2], entry["version"]): (at, entry) for at, entry in sorted(_in_page(lock).items())}
    parts += [_package(at, entry) for at, entry in page.values()]
    groups: dict[str, dict[str, Any]] = {}
    for part, text in parts:
        credits, terms = _split(text)
        # A package that brings no text of its own names its licence: the first text of this licence is meant.
        named = next((one for one in groups.values() if terms == part["license"] == one["parts"][0]["license"]), None)
        group = named or groups.setdefault(_same(terms), {"text": terms, "parts": []})
        only = {"platforms": _ELSEWHERE[part["name"]]} if part["name"] in _ELSEWHERE else {}
        group["parts"].append({**part, "copyright": "; ".join(dict.fromkeys(credits)), **only})
    OUTPUT.write_text(json.dumps({"release": LLAMA_RELEASE, "groups": list(groups.values())}, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(parts)} parts, {len(groups)} texts")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
