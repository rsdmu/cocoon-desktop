#!/usr/bin/env python3
"""Build self-contained, relocatable Windows (x64|arm64) Python 3.11.9, Tesseract, and VC++ runtimes.

1. Downloads & SHA-256 verifies official Python 3.11.9 Windows Embeddable ZIP (truststore TLS),
   patches `python311._pth`, and installs pinned Cocoon wheels into `python_env/Lib/site-packages`.
2. Stages relocatable Windows `tesseract.exe` + all companion `.dll` files into `bin/`.
3. Copies Microsoft Visual C++ Runtime DLLs into BOTH `python_env/` and `bin/` so PyMuPDF,
   `tesseract.exe`, and `llama-server.exe` run on vanilla Windows 10/11 without preinstalled VC++.
4. Emits `runtime-bundle-manifest.json` with SHA-256 digests and verifies execution under minimal PATH.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import shutil
import ssl
import subprocess
import sys
import urllib.request
import zipfile
from typing import Any

PYTHON_VERSION = "3.11.9"

REQUIRED_PYTHON_PACKAGES: tuple[str, ...] = (
    "cryptography==41.0.7",
    "excel-mcp-server==2.5.3",
    "olefile==0.47",
    "openpyxl==3.1.5",
    "pillow==11.1.0",
    "pydantic==2.10.6",
    "pypdf==6.14.2",
    "PyMuPDF==1.24.14",
    "python-docx==1.1.2",
    "python-pptx==1.0.0",
    "truststore==0.10.5",
)

PYTHON_EMBED_ASSETS: dict[str, dict[str, str]] = {
    "x64": {
        "filename": "python-3.11.9-embed-amd64.zip",
        "url": "https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip",
        "sha256": "009d6bf7e3b2ddca3d784fa09f90fe54336d5b60f0e0f305c37f400bf83cfd3b",
        "wheelPlatform": "win_amd64",
        "uvPlatform": "x86_64-pc-windows-msvc",
    },
    "arm64": {
        "filename": "python-3.11.9-embed-arm64.zip",
        "url": "https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-arm64.zip",
        "sha256": "1a6dae49d15320270a7141f93b574ff7686a7a526efa65e63ddbebf9b409929a",
        "wheelPlatform": "win_arm64",
        "uvPlatform": "aarch64-pc-windows-msvc",
    },
}

VC_REDIST_DLLS: tuple[str, ...] = (
    "vcruntime140.dll",
    "vcruntime140_1.dll",
    "msvcp140.dll",
    "concrt140.dll",
    "vcomp140.dll",
)

_CLEANUP_JUNK = ("__pycache__", "test", "tests", "idlelib", "tkinter", "turtle.py", "turtledemo")


def default_output_dir(arch: str) -> pathlib.Path:
    return pathlib.Path(__file__).resolve().parent.parent.parent / "data" / "runtime" / f"windows-{arch}-selfcontained"


def _run(cmd: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, check=True, text=True, capture_output=True, **kwargs)


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_sha256(path: pathlib.Path, expected_sha256: str) -> str:
    actual = sha256_file(path).lower()
    if actual != expected_sha256.lower():
        raise ValueError(f"SHA-256 mismatch for {path.name}: expected {expected_sha256.lower()}, got {actual}")
    return actual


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
    req = urllib.request.Request(url, headers={"User-Agent": "CocoonRuntimeBundler/1.0"})
    with urllib.request.urlopen(req, timeout=180, context=_build_ssl_context()) as resp, tmp.open("wb") as out:
        for chunk in iter(lambda: resp.read(1024 * 1024), b""):
            out.write(chunk)
    tmp.replace(dest)


def _safe_extract_zip(archive: pathlib.Path, dest_dir: pathlib.Path) -> None:
    dest_resolved = dest_dir.resolve()
    dest_resolved.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive, "r") as zf:
        for info in zf.infolist():
            target = (dest_resolved / info.filename).resolve()
            if target != dest_resolved and dest_resolved not in target.parents:
                raise ValueError(f"Unsafe zip member path detected: {info.filename}")
        zf.extractall(dest_resolved)


def patch_embeddable_pth(py_env: pathlib.Path) -> pathlib.Path:
    """Enable `import site` and add `..\\python_runtime` + `Lib\\site-packages` in `python311._pth`."""
    pth_path = py_env / "python311._pth"
    if not pth_path.is_file():
        candidates = sorted(py_env.glob("python*._pth"))
        if not candidates:
            raise FileNotFoundError(f"No embeddable ._pth file found in {py_env}")
        pth_path = candidates[0]

    required_paths = (r"..\python_runtime", r"Lib\site-packages")
    preserved: list[str] = []
    for line in pth_path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if stripped in ("import site", "#import site", "# import site") or stripped in required_paths:
            continue
        preserved.append(line)
    while preserved and not preserved[-1].strip():
        preserved.pop()

    pth_path.write_text("\n".join([*preserved, *required_paths, "import site"]) + "\n", encoding="utf-8")
    return pth_path


def install_pinned_wheels(
    py_env: pathlib.Path,
    arch: str,
    wheelhouse: pathlib.Path | None = None,
) -> dict[str, Any]:
    """Install pinned Cocoon wheels into `python_env/Lib/site-packages` (online or offline wheelhouse)."""
    spec = PYTHON_EMBED_ASSETS[arch]
    site_packages = py_env / "Lib" / "site-packages"
    site_packages.mkdir(parents=True, exist_ok=True)
    if wheelhouse is not None and not wheelhouse.is_dir():
        raise FileNotFoundError(f"Wheelhouse directory does not exist: {wheelhouse}")

    uv_bin = shutil.which("uv")
    if uv_bin:
        cmd = [
            uv_bin, "pip", "install", "--target", str(site_packages),
            "--python-version", "3.11", "--python-platform", spec["uvPlatform"],
            "--only-binary", ":all:",
        ]
        installer = "uv"
    else:
        cmd = [
            sys.executable, "-m", "pip", "install", "--target", str(site_packages),
            "--no-cache-dir", "--only-binary=:all:", "--platform", spec["wheelPlatform"],
            "--python-version", "3.11", "--implementation", "cp", "--abi", "cp311",
        ]
        installer = "pip"

    if wheelhouse is not None:
        cmd.extend(["--no-index", "--find-links", str(wheelhouse)])
    cmd.extend(REQUIRED_PYTHON_PACKAGES)
    _run(cmd)

    for junk in _CLEANUP_JUNK:
        for found in py_env.rglob(junk):
            if found.is_dir():
                shutil.rmtree(found, ignore_errors=True)
            elif found.is_file() and junk.endswith(".py"):
                found.unlink(missing_ok=True)

    return {
        "installer": installer,
        "sitePackages": str(site_packages),
        "wheelhouse": str(wheelhouse) if wheelhouse else None,
        "packageCount": len(REQUIRED_PYTHON_PACKAGES),
    }


def bundle_relocatable_python(
    out_root: pathlib.Path,
    arch: str,
    wheelhouse: pathlib.Path | None = None,
    cache_dir: pathlib.Path | None = None,
) -> dict[str, Any]:
    """Download, SHA-256 verify, extract, patch, and populate Windows Embeddable Python 3.11.9."""
    spec = PYTHON_EMBED_ASSETS[arch]
    archive_path = (cache_dir if cache_dir is not None else out_root.parent / ".cache") / spec["filename"]
    if not archive_path.is_file():
        download_file(spec["url"], archive_path)
    verified_sha = verify_sha256(archive_path, spec["sha256"])

    py_env = out_root / "python_env"
    if py_env.exists():
        shutil.rmtree(py_env)
    _safe_extract_zip(archive_path, py_env)

    py_exe = py_env / "python.exe"
    if not py_exe.is_file():
        raise FileNotFoundError(f"Expected python.exe missing after extraction at {py_exe}")

    pth_path = patch_embeddable_pth(py_env)
    wheel_info = install_pinned_wheels(py_env, arch=arch, wheelhouse=wheelhouse)
    return {
        "pythonBin": str(py_exe),
        "pythonVersion": PYTHON_VERSION,
        "archive": spec["filename"],
        "archiveSha256": verified_sha,
        "pthFile": str(pth_path),
        **wheel_info,
    }


def _default_windows_tesseract_dirs() -> list[pathlib.Path]:
    candidates: list[pathlib.Path] = []
    for exe_name in ("tesseract.exe", "tesseract"):
        found = shutil.which(exe_name)
        if found:
            candidates.append(pathlib.Path(found).resolve().parent)
    program_data = os.environ.get("ProgramData", r"C:\ProgramData")
    candidates.extend([
        pathlib.Path(r"C:\Program Files\Tesseract-OCR"),
        pathlib.Path(r"C:\Program Files (x86)\Tesseract-OCR"),
        pathlib.Path(program_data) / "chocolatey" / "lib" / "tesseract" / "tools",
        pathlib.Path(r"C:\tools\tesseract"),
    ])
    if local_app_data := os.environ.get("LOCALAPPDATA", ""):
        candidates.append(pathlib.Path(local_app_data) / "Programs" / "Tesseract-OCR")
    if user_profile := os.environ.get("USERPROFILE", ""):
        candidates.append(pathlib.Path(user_profile) / "scoop" / "apps" / "tesseract" / "current")
    return candidates


def find_windows_tesseract_dir(explicit_dir: pathlib.Path | None = None) -> pathlib.Path:
    if explicit_dir is not None:
        if not (explicit_dir / "tesseract.exe").is_file():
            raise FileNotFoundError(f"tesseract.exe not found in --tesseract-dir: {explicit_dir}")
        return explicit_dir.resolve()
    for cand in _default_windows_tesseract_dirs():
        if (cand / "tesseract.exe").is_file():
            return cand.resolve()
    raise FileNotFoundError("Windows tesseract.exe not found. Pass --tesseract-dir or install Tesseract-OCR.")


def bundle_windows_tesseract(
    out_root: pathlib.Path,
    tesseract_dir: pathlib.Path | None = None,
) -> dict[str, Any]:
    """Copy tesseract.exe and all companion `.dll` files into `<out>/bin/`."""
    src_dir = find_windows_tesseract_dir(tesseract_dir)
    bin_dir = out_root / "bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    tess_dst = bin_dir / "tesseract.exe"
    shutil.copy2(src_dir / "tesseract.exe", tess_dst)

    bundled_dlls: list[str] = []
    for entry in sorted(src_dir.iterdir(), key=lambda p: p.name.lower()):
        if entry.is_file() and entry.suffix.lower() == ".dll":
            shutil.copy2(entry, bin_dir / entry.name)
            bundled_dlls.append(entry.name)

    return {"binary": str(tess_dst), "sourceDir": str(src_dir), "bundledDlls": bundled_dlls, "dllCount": len(bundled_dlls)}


def find_vc_redist_dir(explicit_dir: pathlib.Path | None = None) -> pathlib.Path:
    if explicit_dir is not None:
        if not explicit_dir.is_dir():
            raise FileNotFoundError(f"VC++ redistributable directory not found: {explicit_dir}")
        return explicit_dir.resolve()
    cand = pathlib.Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32"
    if not cand.is_dir():
        raise FileNotFoundError(f"Default Windows System32 directory not found: {cand}")
    return cand.resolve()


def bundle_vc_redist_dlls(
    out_root: pathlib.Path,
    vc_redist_dir: pathlib.Path | None = None,
) -> dict[str, Any]:
    """Copy VC++ Runtime DLLs into BOTH `<out>/python_env/` and `<out>/bin/`."""
    src_dir = find_vc_redist_dir(vc_redist_dir)
    by_lower = {p.name.lower(): p for p in src_dir.iterdir() if p.is_file()}
    missing = [dll for dll in VC_REDIST_DLLS if dll.lower() not in by_lower]
    if missing:
        raise FileNotFoundError(f"Missing VC++ Runtime DLL(s) in {src_dir}: {', '.join(missing)}")

    py_env = out_root / "python_env"
    bin_dir = out_root / "bin"
    py_env.mkdir(parents=True, exist_ok=True)
    bin_dir.mkdir(parents=True, exist_ok=True)

    for dll_name in VC_REDIST_DLLS:
        src_file = by_lower[dll_name.lower()]
        shutil.copy2(src_file, py_env / dll_name)
        shutil.copy2(src_file, bin_dir / dll_name)

    return {"sourceDir": str(src_dir), "dlls": list(VC_REDIST_DLLS), "targets": [str(py_env), str(bin_dir)]}


def verify_windows_runtime(out_root: pathlib.Path, skip_tesseract: bool = False) -> dict[str, Any]:
    """Verify bundled Python and Tesseract under minimal Windows PATH."""
    if sys.platform != "win32":
        return {"verified": False, "skipped": True, "reason": "non-windows host"}

    sys_root = os.environ.get("SystemRoot", r"C:\Windows")
    verify_env = {
        "PATH": f"{sys_root}\\System32;{sys_root}",
        "SYSTEMROOT": sys_root,
        "TEMP": os.environ.get("TEMP", str(out_root)),
        "TMP": os.environ.get("TMP", str(out_root)),
        "PYTHONNOUSERSITE": "1",
    }
    py_check = _run(
        [
            str(out_root / "python_env" / "python.exe"),
            "-c",
            "import sys, openpyxl, olefile, pydantic, docx, pptx, fitz, pypdf, PIL, cryptography, truststore; "
            "print(sys.executable, openpyxl.__version__, pptx.__version__, fitz.__doc__[:20])",
        ],
        env=verify_env,
    )
    result: dict[str, Any] = {"verified": True, "skipped": False, "pythonImports": py_check.stdout.strip()}
    if not skip_tesseract:
        tess_check = _run([str(out_root / "bin" / "tesseract.exe"), "--version"], env=verify_env)
        result["tesseractVersion"] = tess_check.stdout.splitlines()[0].strip()
    return result


def write_runtime_manifest(
    out_root: pathlib.Path,
    arch: str,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Write `<out>/runtime-bundle-manifest.json` with SHA-256 digests of bundled binaries/DLLs."""
    hashed_files: list[dict[str, Any]] = []
    for subdir_name in ("bin", "python_env"):
        subdir = out_root / subdir_name
        if not subdir.is_dir():
            continue
        for item in sorted(subdir.rglob("*"), key=lambda p: p.as_posix().lower()):
            if item.is_file() and not item.is_symlink() and item.suffix.lower() in (".exe", ".dll"):
                hashed_files.append({
                    "path": item.relative_to(out_root).as_posix(),
                    "sizeBytes": item.stat().st_size,
                    "sha256": sha256_file(item),
                })

    hashed_files.sort(key=lambda entry: entry["path"])
    manifest: dict[str, Any] = {
        "schemaVersion": "1.0.0",
        "platform": f"windows-{arch}",
        "arch": arch,
        "pythonVersion": PYTHON_VERSION,
        "requiredPythonPackages": list(REQUIRED_PYTHON_PACKAGES),
        "vcRedistDlls": list(VC_REDIST_DLLS),
        "fileCount": len(hashed_files),
        "files": hashed_files,
    }
    if details:
        manifest.update(details)

    (out_root / "runtime-bundle-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def build_dry_run_plan(args: argparse.Namespace, out_root: pathlib.Path) -> dict[str, Any]:
    return {
        "dryRun": True,
        "platform": f"windows-{args.arch}",
        "arch": args.arch,
        "outDir": str(out_root),
        "pythonEmbedAsset": PYTHON_EMBED_ASSETS[args.arch],
        "requiredPythonPackages": list(REQUIRED_PYTHON_PACKAGES),
        "wheelhouse": str(args.wheelhouse) if args.wheelhouse else None,
        "skipTesseract": args.skip_tesseract,
        "tesseractDir": str(args.tesseract_dir) if args.tesseract_dir else None,
        "skipVcDlls": args.skip_vc_dlls,
        "vcRedistDir": str(args.vc_redist_dir) if args.vc_redist_dir else None,
        "vcRedistDlls": list(VC_REDIST_DLLS),
        "manifestPath": str(out_root / "runtime-bundle-manifest.json"),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build self-contained Windows Cocoon runtimes")
    parser.add_argument("--arch", choices=["x64", "arm64"], default="x64")
    parser.add_argument("--out", type=pathlib.Path, default=None)
    parser.add_argument("--tesseract-dir", type=pathlib.Path, default=None)
    parser.add_argument("--vc-redist-dir", type=pathlib.Path, default=None)
    parser.add_argument("--wheelhouse", type=pathlib.Path, default=None)
    parser.add_argument("--skip-tesseract", action="store_true")
    parser.add_argument("--skip-vc-dlls", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    out_root = (args.out if args.out is not None else default_output_dir(args.arch)).resolve()
    if args.dry_run:
        print(json.dumps(build_dry_run_plan(args, out_root), indent=2))
        return 0

    out_root.mkdir(parents=True, exist_ok=True)
    details: dict[str, Any] = {
        "python": bundle_relocatable_python(out_root, arch=args.arch, wheelhouse=args.wheelhouse),
        "tesseract": (
            {"skipped": True}
            if args.skip_tesseract
            else bundle_windows_tesseract(out_root, tesseract_dir=args.tesseract_dir)
        ),
        "vcRedist": (
            {"skipped": True}
            if args.skip_vc_dlls
            else bundle_vc_redist_dlls(out_root, vc_redist_dir=args.vc_redist_dir)
        ),
    }
    details["verification"] = verify_windows_runtime(out_root, skip_tesseract=args.skip_tesseract)
    manifest = write_runtime_manifest(out_root, arch=args.arch, details=details)
    print(json.dumps(manifest, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
