#!/usr/bin/env python3
"""Stage a complete offline Cocoon bundle for a target platform and tier (small|medium|large)."""

from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import shutil
import sys
import zipfile


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def dir_size_bytes(path: pathlib.Path) -> int:
    total = 0
    for item in path.rglob("*"):
        if item.is_file() and not item.is_symlink():
            total += item.stat().st_size
    return total


def stage_bundle(
    repo_root: pathlib.Path,
    data_root: pathlib.Path,
    platform: str,
    tier: str,
    out_dir: pathlib.Path,
    skip_model_if_missing: bool = False,
) -> dict:
    manifest = json.loads((repo_root / "docs" / "MANIFESTS.json").read_text(encoding="utf-8"))
    model_entry = next((m for m in manifest["models"] if m["tier"] == tier), None)
    if not model_entry:
        raise ValueError(f"Unknown tier: {tier}")

    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. Stage released Goose v1.63.0 binary + self-contained macOS Python/Tesseract when present
    bin_dir = out_dir / "bin"
    bin_dir.mkdir()
    self_contained_python = False
    self_contained_tesseract = False
    if platform == "macos-arm64":
        goose_src = data_root / "runtime" / "darwin-arm64" / "goose"
        if not goose_src.exists():
            raise FileNotFoundError(f"Missing macOS Goose binary: {goose_src}")
        shutil.copy2(goose_src, bin_dir / "goose")
        (bin_dir / "goose").chmod(0o755)
        sc_root = data_root / "runtime" / "macos-arm64-selfcontained"
        if (sc_root / "bin" / "tesseract").is_file() and (sc_root / "lib").is_dir():
            shutil.copy2(sc_root / "bin" / "tesseract", bin_dir / "tesseract")
            (bin_dir / "tesseract").chmod(0o755)
            shutil.copytree(sc_root / "lib", out_dir / "lib")
            self_contained_tesseract = True
        if (sc_root / "python_env" / "bin" / "python3").is_file():
            shutil.copytree(sc_root / "python_env", out_dir / "python_env", symlinks=True)
            self_contained_python = True
    elif platform == "windows-x64":
        win_zip = data_root / "runtime" / "goose-v1.63.0-win32-x64.zip"
        if not win_zip.exists():
            raise FileNotFoundError(f"Missing Windows Goose archive: {win_zip}")
        with zipfile.ZipFile(win_zip, "r") as zf:
            for member in zf.namelist():
                if member.lower().endswith("goose.exe"):
                    with zf.open(member) as src, (bin_dir / "goose.exe").open("wb") as dst:
                        shutil.copyfileobj(src, dst)
                    break
        if not (bin_dir / "goose.exe").exists():
            raise FileNotFoundError("goose.exe not found inside Windows release zip")
    else:
        raise ValueError(f"Unsupported platform: {platform}")

    # 2. Stage pinned GGUF model with SHA-256 verification
    models_dir = out_dir / "models"
    models_dir.mkdir()
    model_src = data_root / "models" / model_entry["filename"]
    model_staged = False
    if model_src.exists():
        actual_sha = sha256_file(model_src)
        if actual_sha != model_entry["sha256"]:
            raise ValueError(
                f"Model SHA-256 mismatch for {model_src.name}: expected {model_entry['sha256']}, got {actual_sha}"
            )
        # Hardlink if on same filesystem for fast zero-waste staging; fallback to copy
        dst = models_dir / model_entry["filename"]
        try:
            dst.hardlink_to(model_src)
        except OSError:
            shutil.copy2(model_src, dst)
        model_staged = True
    elif not skip_model_if_missing:
        raise FileNotFoundError(f"Missing pinned GGUF model: {model_src}")

    # 3. Stage tessdata_fast EN/FR assets
    tess_src = repo_root / "packages" / "desktop" / "assets" / "tessdata"
    if tess_src.exists():
        shutil.copytree(tess_src, out_dir / "tessdata")

    # 4. Stage Python policy + adapters + excel-mcp-server upstream module
    py_dir = out_dir / "python_runtime"
    shutil.copytree(repo_root / "packages" / "policy" / "cocoon_policy", py_dir / "cocoon_policy")
    shutil.copytree(
        repo_root / "packages" / "adapters" / "office_python" / "cocoon_adapters",
        py_dir / "cocoon_adapters",
    )
    excel_upstream = repo_root.parent / "repos" / "excel-mcp-server-main" / "src" / "excel_mcp"
    if excel_upstream.exists():
        shutil.copytree(excel_upstream, py_dir / "excel_mcp")

    # 5. Stage compiled Node/TS packages (shared, inference, docx adapter, desktop renderer & main)
    app_dir = out_dir / "app"
    app_dir.mkdir()
    for rel in [
        "packages/shared/dist",
        "packages/inference/dist",
        "packages/adapters/docx/dist",
        "packages/desktop/dist",
    ]:
        src_p = repo_root / rel
        if src_p.exists():
            shutil.copytree(src_p, app_dir / rel)
    preload = repo_root / "packages" / "desktop" / "src" / "main" / "preload.cjs"
    if preload.exists():
        dst_preload = app_dir / "packages" / "desktop" / "dist" / "main" / "preload.cjs"
        dst_preload.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(preload, dst_preload)

    # 6. Stage bundled EN/FR examples and legal notices
    shutil.copytree(repo_root / "examples" / "en", out_dir / "examples" / "en")
    shutil.copytree(repo_root / "examples" / "fr", out_dir / "examples" / "fr")
    shutil.copytree(
        repo_root / "examples" / "packs" / "municipal-quebec",
        out_dir / "examples" / "packs" / "municipal-quebec",
    )
    shutil.copy2(repo_root / "LICENSE", out_dir / "LICENSE")
    shutil.copy2(repo_root / "NOTICE", out_dir / "NOTICE")
    shutil.copy2(repo_root / "docs" / "MANIFESTS.json", out_dir / "MANIFESTS.json")
    if (repo_root / "docs" / "sbom.cdx.json").exists():
        shutil.copy2(repo_root / "docs" / "sbom.cdx.json", out_dir / "sbom.cdx.json")

    bundle_meta = {
        "cocoonVersion": manifest["version"],
        "platform": platform,
        "tier": tier,
        "targetRamGb": model_entry["targetRamGb"],
        "modelFilename": model_entry["filename"],
        "modelSha256": model_entry["sha256"],
        "modelStaged": model_staged,
        "gooseVersion": manifest["foundation"]["version"],
        "selfContainedPython": self_contained_python,
        "selfContainedTesseract": self_contained_tesseract,
        "signed": False,
        "installedSizeBytes": dir_size_bytes(out_dir),
    }
    (out_dir / "bundle-manifest.json").write_text(
        json.dumps(bundle_meta, indent=2) + "\n", encoding="utf-8"
    )
    return bundle_meta


def main() -> int:
    parser = argparse.ArgumentParser(description="Stage Cocoon offline resources")
    parser.add_argument("--platform", required=True, choices=["macos-arm64", "windows-x64"])
    parser.add_argument("--tier", required=True, choices=["small", "medium", "large"])
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument(
        "--data-root",
        type=pathlib.Path,
        default=pathlib.Path(__file__).resolve().parent.parent.parent / "data",
    )
    parser.add_argument("--skip-model-if-missing", action="store_true")
    args = parser.parse_args()

    repo_root = pathlib.Path(__file__).resolve().parent.parent
    meta = stage_bundle(
        repo_root=repo_root,
        data_root=args.data_root,
        platform=args.platform,
        tier=args.tier,
        out_dir=args.out,
        skip_model_if_missing=args.skip_model_if_missing,
    )
    print(json.dumps(meta, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
