#!/usr/bin/env python3
"""Stage a complete offline Cocoon bundle for all 6 platform targets and tiers (small|medium|large).

Platforms: macos-arm64, macos-x64, windows-x64, windows-arm64, linux-x64, linux-arm64.
Stages:
  - Verified llama.cpp b13171 server binary + co-located shared libraries
  - Optional Goose v1.63.0 binary (preserved when present) + self-contained Python/Tesseract runtimes for all 6 platforms
  - Versioned manifests/models.v1.json
  - Verified tier GGUF model & lazy PLE SSD shard (when present, or skipped via --skip-model-if-missing)
  - All 7 compiled @cocoon/* workspace packages
  - Python policy/adapters/excel_mcp, tessdata_fast EN/FR, examples, LICENSE, NOTICE, SBOM
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import shutil
import tarfile
import tempfile
import zipfile
from typing import Any

ALL_PLATFORMS = (
    "macos-arm64",
    "macos-x64",
    "windows-x64",
    "windows-arm64",
    "linux-x64",
    "linux-arm64",
)

EXCLUDED_LLAMA_LIB_FRAGMENTS = (
    "-bench-impl",
    "-batched-bench-impl",
    "-cli-impl",
    "-completion-impl",
    "-fit-params-impl",
    "-perplexity-impl",
    "-quantize-impl",
)

WORKSPACE_DIST_PATHS = (
    "packages/shared/dist",
    "packages/hardware/dist",
    "packages/model-manager/dist",
    "packages/model-adapters/dist",
    "packages/inference/dist",
    "packages/adapters/docx/dist",
    "packages/desktop/dist",
)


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


def _is_required_llama_lib(name: str, platform: str) -> bool:
    if any(frag in name for frag in EXCLUDED_LLAMA_LIB_FRAGMENTS):
        return False
    if platform.startswith("macos-"):
        return name.endswith(".dylib")
    if platform.startswith("linux-"):
        return ".so" in name and (name.endswith(".so") or ".so." in name)
    if platform.startswith("windows-"):
        return name.lower().endswith(".dll")
    return False


def _stage_llama_runtime(
    *,
    platform: str,
    llama_meta: dict[str, Any],
    data_root: pathlib.Path,
    bin_dir: pathlib.Path,
    skip_runtime_if_missing: bool,
) -> dict[str, Any]:
    release = str(llama_meta.get("release", "b13171"))
    plat_spec = (llama_meta.get("platforms") or {}).get(platform)
    if not plat_spec:
        raise ValueError(f"Platform '{platform}' missing from docs/MANIFESTS.json llamaCppRuntime.")

    archive_name = plat_spec["archive"]
    expected_sha = str(plat_spec["sha256"]).lower()
    server_bin_name = plat_spec["serverBin"]
    archive_path = data_root / "runtime" / f"llama-{release}" / "archives" / archive_name

    if not archive_path.is_file():
        if skip_runtime_if_missing:
            return {
                "release": release,
                "archive": archive_name,
                "archiveSha256": expected_sha,
                "serverBin": server_bin_name,
                "staged": False,
                "sharedLibCount": 0,
            }
        raise FileNotFoundError(
            f"Missing pinned llama.cpp {release} archive for {platform}: {archive_path}. "
            f"Run: python3 packaging/fetch_runtimes.py --platforms {platform}"
        )

    actual_sha = sha256_file(archive_path).lower()
    if actual_sha != expected_sha:
        raise ValueError(
            f"llama.cpp archive SHA-256 mismatch for {archive_name}: "
            f"expected {expected_sha}, got {actual_sha}"
        )

    copied_libs = 0
    with tempfile.TemporaryDirectory(prefix=f"cocoon-llama-stage-{platform}-") as tmp:
        tmp_dir = pathlib.Path(tmp)
        if archive_name.endswith(".zip"):
            with zipfile.ZipFile(archive_path, "r") as zf:
                zf.extractall(tmp_dir)
        else:
            with tarfile.open(archive_path, "r:gz") as tf:
                tf.extractall(tmp_dir, filter="data")

        server_src = next((p for p in tmp_dir.rglob(server_bin_name) if p.is_file()), None)
        if server_src is None:
            raise FileNotFoundError(f"Could not locate {server_bin_name} inside {archive_name}")

        payload_dir = server_src.parent
        dst_server = bin_dir / server_bin_name
        shutil.copy2(server_src, dst_server)
        if not platform.startswith("windows-"):
            dst_server.chmod(0o755)

        for entry in sorted(payload_dir.iterdir()):
            if entry.name == server_bin_name:
                continue
            if not _is_required_llama_lib(entry.name, platform):
                continue
            dst_entry = bin_dir / entry.name
            if dst_entry.exists() or dst_entry.is_symlink():
                dst_entry.unlink()
            if entry.is_symlink():
                os.symlink(os.readlink(entry), dst_entry)
            elif entry.is_file():
                shutil.copy2(entry, dst_entry)
                if not platform.startswith("windows-"):
                    dst_entry.chmod(0o755)
            copied_libs += 1

    return {
        "release": release,
        "archive": archive_name,
        "archiveSha256": actual_sha,
        "serverBin": server_bin_name,
        "staged": True,
        "sharedLibCount": copied_libs,
    }


def _stage_optional_goose_and_selfcontained(
    *,
    platform: str,
    data_root: pathlib.Path,
    bin_dir: pathlib.Path,
    out_dir: pathlib.Path,
) -> tuple[bool, bool, bool]:
    goose_staged = False
    self_contained_python = False
    self_contained_tesseract = False

    if platform == "macos-arm64":
        goose_src = data_root / "runtime" / "darwin-arm64" / "goose"
        if goose_src.is_file():
            shutil.copy2(goose_src, bin_dir / "goose")
            (bin_dir / "goose").chmod(0o755)
            goose_staged = True
    elif platform == "windows-x64":
        win_zip = data_root / "runtime" / "goose-v1.63.0-win32-x64.zip"
        if win_zip.is_file():
            with zipfile.ZipFile(win_zip, "r") as zf:
                for member in zf.namelist():
                    if member.lower().endswith("goose.exe"):
                        with zf.open(member) as src, (bin_dir / "goose.exe").open("wb") as dst:
                            shutil.copyfileobj(src, dst)
                        goose_staged = True
                        break

    # Auto-stage self-contained Python, Tesseract, and shared-lib runtimes for all 6 platforms
    sc_root = data_root / "runtime" / f"{platform}-selfcontained"
    if not sc_root.is_dir():
        return goose_staged, self_contained_python, self_contained_tesseract

    is_windows = platform.startswith("windows-")
    sc_bin = sc_root / "bin"
    sc_lib = sc_root / "lib"
    sc_py = sc_root / "python_env"

    if sc_lib.is_dir():
        shutil.copytree(sc_lib, out_dir / "lib", symlinks=True, dirs_exist_ok=True)

    if is_windows:
        if sc_bin.is_dir():
            tess_exe = sc_bin / "tesseract.exe"
            if tess_exe.is_file():
                shutil.copy2(tess_exe, bin_dir / "tesseract.exe")
                self_contained_tesseract = True
            for entry in sorted(sc_bin.iterdir(), key=lambda p: p.name.lower()):
                if entry.is_file() and entry.suffix.lower() == ".dll":
                    shutil.copy2(entry, bin_dir / entry.name)
        if (sc_py / "python.exe").is_file():
            shutil.copytree(sc_py, out_dir / "python_env", symlinks=True)
            self_contained_python = True
    else:
        if sc_bin.is_dir():
            tess_src = sc_bin / "tesseract"
            if tess_src.is_file():
                shutil.copy2(tess_src, bin_dir / "tesseract")
                (bin_dir / "tesseract").chmod(0o755)
                tess_bin_src = sc_bin / "tesseract.bin"
                if tess_bin_src.is_file():
                    shutil.copy2(tess_bin_src, bin_dir / "tesseract.bin")
                    (bin_dir / "tesseract.bin").chmod(0o755)
                self_contained_tesseract = True
        if (sc_py / "bin" / "python3").is_file():
            shutil.copytree(sc_py, out_dir / "python_env", symlinks=True)
            self_contained_python = True

    return goose_staged, self_contained_python, self_contained_tesseract


def stage_bundle(
    repo_root: pathlib.Path,
    data_root: pathlib.Path,
    platform: str,
    tier: str,
    out_dir: pathlib.Path,
    *,
    variant_id: str | None = None,
    skip_model_if_missing: bool = False,
    skip_runtime_if_missing: bool = False,
) -> dict[str, Any]:
    if platform not in ALL_PLATFORMS:
        raise ValueError(f"Unsupported platform: {platform}. Supported: {ALL_PLATFORMS}")

    manifest = json.loads((repo_root / "docs" / "MANIFESTS.json").read_text(encoding="utf-8"))
    models_catalog_path = repo_root / "manifests" / "models.v1.json"
    models_catalog = json.loads(models_catalog_path.read_text(encoding="utf-8"))

    tier_spec = (models_catalog.get("tiers") or {}).get(tier)
    if not tier_spec:
        raise ValueError(f"Unknown tier: {tier}")

    chosen_vid = variant_id or tier_spec["defaultVariantId"]
    variant_spec = next((v for v in tier_spec["variants"] if v["id"] == chosen_vid), None)
    if not variant_spec:
        raise ValueError(f"Variant '{chosen_vid}' not found for tier '{tier}'")

    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. Stage llama.cpp b13171 runtime + optional Goose v1.63.0 & self-contained runtimes
    bin_dir = out_dir / "bin"
    bin_dir.mkdir()
    llama_info = _stage_llama_runtime(
        platform=platform,
        llama_meta=manifest["llamaCppRuntime"],
        data_root=data_root,
        bin_dir=bin_dir,
        skip_runtime_if_missing=skip_runtime_if_missing,
    )
    goose_staged, self_contained_python, self_contained_tesseract = _stage_optional_goose_and_selfcontained(
        platform=platform,
        data_root=data_root,
        bin_dir=bin_dir,
        out_dir=out_dir,
    )

    # 2. Stage manifests/models.v1.json
    manifests_out = out_dir / "manifests"
    manifests_out.mkdir()
    shutil.copy2(models_catalog_path, manifests_out / "models.v1.json")

    # 3. Stage pinned tier GGUF model & any lazy PLE SSD shard with SHA-256 verification
    models_dir = out_dir / "models"
    models_dir.mkdir()
    staged_files_meta: list[dict[str, Any]] = []
    primary_file = next((f for f in variant_spec["files"] if f["role"] == "model"), variant_spec["files"][0])
    primary_staged = False

    for file_entry in variant_spec["files"]:
        fname = file_entry["filename"]
        expected_sha = str(file_entry["sha256"]).lower()
        model_src = data_root / "models" / fname
        file_staged = False
        if model_src.is_file():
            actual_sha = sha256_file(model_src).lower()
            if actual_sha != expected_sha:
                raise ValueError(
                    f"Model SHA-256 mismatch for {fname}: expected {expected_sha}, got {actual_sha}"
                )
            dst = models_dir / fname
            try:
                dst.hardlink_to(model_src)
            except OSError:
                shutil.copy2(model_src, dst)
            file_staged = True
        elif not skip_model_if_missing:
            raise FileNotFoundError(
                f"Missing pinned GGUF file ({file_entry['role']}): {model_src}. "
                f"Download with: python3 packaging/install_or_update.py --action install --tier {tier} --variant {chosen_vid}"
            )
        if fname == primary_file["filename"]:
            primary_staged = file_staged
        staged_files_meta.append(
            {
                "role": file_entry["role"],
                "filename": fname,
                "sha256": expected_sha,
                "sizeBytes": int(file_entry["sizeBytes"]),
                "lazyMmapSsd": bool(file_entry.get("lazyMmapSsd", False)),
                "staged": file_staged,
            }
        )

    # 4. Stage tessdata_fast EN/FR assets
    tess_src = repo_root / "packages" / "desktop" / "assets" / "tessdata"
    if tess_src.exists():
        shutil.copytree(tess_src, out_dir / "tessdata")

    # 5. Stage Python policy + adapters + excel-mcp-server upstream module
    py_dir = out_dir / "python_runtime"
    shutil.copytree(repo_root / "packages" / "policy" / "cocoon_policy", py_dir / "cocoon_policy")
    shutil.copytree(
        repo_root / "packages" / "adapters" / "office_python" / "cocoon_adapters",
        py_dir / "cocoon_adapters",
    )
    excel_upstream = repo_root.parent / "repos" / "excel-mcp-server-main" / "src" / "excel_mcp"
    if excel_upstream.exists():
        shutil.copytree(excel_upstream, py_dir / "excel_mcp")

    # 6. Stage all 7 compiled @cocoon/* Node/TS packages
    app_dir = out_dir / "app"
    app_dir.mkdir()
    staged_packages: list[str] = []
    for rel in WORKSPACE_DIST_PATHS:
        src_p = repo_root / rel
        if src_p.exists():
            shutil.copytree(src_p, app_dir / rel)
            staged_packages.append(rel)
    preload = repo_root / "packages" / "desktop" / "src" / "main" / "preload.cjs"
    if preload.exists():
        dst_preload = app_dir / "packages" / "desktop" / "dist" / "main" / "preload.cjs"
        dst_preload.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(preload, dst_preload)

    # 7. Stage bundled EN/FR examples and legal notices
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

    bundle_meta: dict[str, Any] = {
        "cocoonVersion": manifest["version"],
        "modelManifestVersion": models_catalog["manifestVersion"],
        "platform": platform,
        "tier": tier,
        "variantId": chosen_vid,
        "quantization": variant_spec["quantization"],
        "modelFamily": tier_spec["modelFamily"],
        "adapterId": tier_spec["adapterId"],
        "targetRamGb": int(tier_spec["minSystemRamGb"]),
        "modelFilename": primary_file["filename"],
        "modelSha256": str(primary_file["sha256"]).lower(),
        "modelStaged": primary_staged,
        "allModelShardsStaged": all(item["staged"] for item in staged_files_meta),
        "modelFiles": staged_files_meta,
        "llamaCppRelease": llama_info["release"],
        "llamaServerBin": llama_info["serverBin"],
        "llamaRuntimeStaged": llama_info["staged"],
        "llamaArchiveSha256": llama_info["archiveSha256"],
        "llamaSharedLibCount": llama_info["sharedLibCount"],
        "gooseVersion": manifest["foundation"]["version"],
        "gooseStaged": goose_staged,
        "stagedWorkspaceDists": staged_packages,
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
    parser = argparse.ArgumentParser(description="Stage Cocoon offline resources for any supported platform")
    parser.add_argument("--platform", required=True, choices=list(ALL_PLATFORMS))
    parser.add_argument("--tier", required=True, choices=["small", "medium", "large"])
    parser.add_argument("--variant", default=None, help="Optional variant id from manifests/models.v1.json")
    parser.add_argument("--out", required=True, type=pathlib.Path)
    parser.add_argument(
        "--data-root",
        type=pathlib.Path,
        default=pathlib.Path(__file__).resolve().parent.parent.parent / "data",
    )
    parser.add_argument("--skip-model-if-missing", action="store_true")
    parser.add_argument("--skip-runtime-if-missing", action="store_true")
    args = parser.parse_args()

    repo_root = pathlib.Path(__file__).resolve().parent.parent
    meta = stage_bundle(
        repo_root=repo_root,
        data_root=args.data_root,
        platform=args.platform,
        tier=args.tier,
        out_dir=args.out,
        variant_id=args.variant,
        skip_model_if_missing=args.skip_model_if_missing,
        skip_runtime_if_missing=args.skip_runtime_if_missing,
    )
    print(json.dumps(meta, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
