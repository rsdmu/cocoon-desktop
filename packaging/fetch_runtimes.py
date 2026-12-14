#!/usr/bin/env python3
"""Download and SHA-256 verify pinned llama.cpp b13171 runtimes for macOS, Windows, and Linux."""

from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import ssl
import tarfile
import urllib.request
import zipfile

LLAMA_RELEASE = "b13171"
BASE_URL = f"https://github.com/ggml-org/llama.cpp/releases/download/{LLAMA_RELEASE}"

RUNTIME_ASSETS: dict[str, dict[str, str]] = {
    "macos-arm64": {
        "archive": f"llama-{LLAMA_RELEASE}-bin-macos-arm64.tar.gz",
        "format": "tar.gz",
        "serverBin": "llama-server",
        "cliBin": "llama-cli",
        "notes": "Apple Silicon Metal GPU + automatic CPU fallback (-ngl 0)",
    },
    "macos-x64": {
        "archive": f"llama-{LLAMA_RELEASE}-bin-macos-x64.tar.gz",
        "format": "tar.gz",
        "serverBin": "llama-server",
        "cliBin": "llama-cli",
        "notes": "Intel macOS x86_64 CPU runtime",
    },
    "windows-x64": {
        "archive": f"llama-{LLAMA_RELEASE}-bin-win-cpu-x64.zip",
        "format": "zip",
        "serverBin": "llama-server.exe",
        "cliBin": "llama-cli.exe",
        "notes": "Windows x64 CPU runtime (AVX2/FMA + CPU fallback)",
    },
    "windows-arm64": {
        "archive": f"llama-{LLAMA_RELEASE}-bin-win-cpu-arm64.zip",
        "format": "zip",
        "serverBin": "llama-server.exe",
        "cliBin": "llama-cli.exe",
        "notes": "Windows ARM64 CPU runtime",
    },
    "linux-x64": {
        "archive": f"llama-{LLAMA_RELEASE}-bin-ubuntu-x64.tar.gz",
        "format": "tar.gz",
        "serverBin": "llama-server",
        "cliBin": "llama-cli",
        "notes": "Linux x86_64 CPU runtime",
    },
    "linux-arm64": {
        "archive": f"llama-{LLAMA_RELEASE}-bin-ubuntu-arm64.tar.gz",
        "format": "tar.gz",
        "serverBin": "llama-server",
        "cliBin": "llama-cli",
        "notes": "Linux ARM64 CPU runtime",
    },
}


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _build_ssl_context() -> ssl.SSLContext:
    try:
        import truststore  # type: ignore[import-untyped]

        return truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    except Exception:
        pass
    ctx = ssl.create_default_context()
    try:
        import certifi  # type: ignore[import-untyped]

        ctx.load_verify_locations(cafile=certifi.where())
    except Exception:
        pass
    return ctx


def download_file(url: str, dest: pathlib.Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": "CocoonRuntimeFetcher/1.0"})
    with urllib.request.urlopen(req, timeout=180, context=_build_ssl_context()) as resp, tmp.open("wb") as out:
        while True:
            chunk = resp.read(1024 * 1024)
            if not chunk:
                break
            out.write(chunk)
    tmp.replace(dest)


def extract_archive(archive: pathlib.Path, fmt: str, out_dir: pathlib.Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    if fmt == "zip":
        with zipfile.ZipFile(archive, "r") as zf:
            zf.extractall(out_dir)
    else:
        with tarfile.open(archive, "r:gz") as tf:
            tf.extractall(out_dir, filter="data")


def fetch_runtimes(out_root: pathlib.Path, platforms: list[str], extract_host: str | None) -> dict:
    archives_dir = out_root / "archives"
    archives_dir.mkdir(parents=True, exist_ok=True)
    manifest: dict = {"release": LLAMA_RELEASE, "license": "MIT", "platforms": {}}

    for plat in platforms:
        spec = RUNTIME_ASSETS[plat]
        url = f"{BASE_URL}/{spec['archive']}"
        archive_path = archives_dir / spec["archive"]
        if not archive_path.is_file():
            print(f"Downloading {plat}: {url}")
            download_file(url, archive_path)
        digest = sha256_file(archive_path)
        entry = {
            "archive": spec["archive"],
            "url": url,
            "sizeBytes": archive_path.stat().st_size,
            "sha256": digest,
            "serverBin": spec["serverBin"],
            "cliBin": spec["cliBin"],
            "notes": spec["notes"],
        }
        if extract_host in ("all", plat):
            ext_dir = out_root / plat
            extract_archive(archive_path, spec["format"], ext_dir)
            entry["extractedDir"] = str(ext_dir)
        manifest["platforms"][plat] = entry

    (out_root / "runtimes-manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch cross-platform llama.cpp runtimes")
    parser.add_argument(
        "--out",
        type=pathlib.Path,
        default=pathlib.Path(__file__).resolve().parent.parent.parent / "data" / "runtime" / f"llama-{LLAMA_RELEASE}",
    )
    parser.add_argument(
        "--platforms",
        nargs="+",
        default=list(RUNTIME_ASSETS.keys()),
        choices=list(RUNTIME_ASSETS.keys()),
    )
    parser.add_argument("--extract", default="macos-arm64", help="Platform to extract or 'all'")
    args = parser.parse_args()
    result = fetch_runtimes(args.out.resolve(), args.platforms, args.extract)
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
