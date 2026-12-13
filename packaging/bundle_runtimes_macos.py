#!/usr/bin/env python3
"""Build self-contained, relocatable macOS arm64 Python 3.11 and Tesseract runtimes.

Eliminates host Homebrew / Conda / system Python requirements in packaged Cocoon.app:
1. Relocatable Python 3.11 (`uv` python-build-standalone + pinned Cocoon runtime wheels).
2. Relocatable `tesseract` CLI with recursive `/opt/homebrew` `.dylib` closure rewritten
   to `@loader_path/../lib/<name>` via `install_name_tool` and ad-hoc signed.
"""

from __future__ import annotations

import argparse
import os
import pathlib
import re
import shutil
import subprocess
import sys

REQUIRED_PYTHON_PACKAGES = [
    "cryptography==41.0.7",
    "olefile==0.47",
    "openpyxl==3.1.5",
    "pillow==11.1.0",
    "pydantic==2.10.6",
    "pypdf==6.14.2",
    "PyMuPDF==1.24.14",
    "python-docx==1.1.2",
    "python-pptx==1.0.0",
]


def _run(cmd: list[str], **kwargs) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, check=True, text=True, capture_output=True, **kwargs)


def _otool_deps(binary: pathlib.Path) -> list[str]:
    out = _run(["otool", "-L", str(binary)]).stdout
    deps: list[str] = []
    for line in out.splitlines()[1:]:
        match = re.match(r"^\s*(\S+)\s+\(", line)
        if not match:
            continue
        dep = match.group(1)
        if (
            dep.startswith("/opt/homebrew/")
            or dep.startswith("/usr/local/")
            or dep.startswith("@rpath/")
            or dep.startswith("@loader_path/")
        ):
            deps.append(dep)
    return deps


def _resolve_dep_path(dep_ref: str, parent_binary: pathlib.Path) -> pathlib.Path | None:
    if dep_ref.startswith("/"):
        p = pathlib.Path(dep_ref)
        return p.resolve() if p.exists() else None
    name = pathlib.Path(dep_ref).name
    candidates = [
        parent_binary.resolve().parent / name,
        pathlib.Path("/opt/homebrew/lib") / name,
        pathlib.Path("/usr/local/lib") / name,
    ]
    for cand in candidates:
        if cand.exists():
            return cand.resolve()
    return None


def bundle_relocatable_tesseract(out_root: pathlib.Path) -> dict:
    """Copy tesseract + all non-system dylibs into out_root/{bin,lib} with @loader_path."""
    tess_src = shutil.which("tesseract")
    if not tess_src:
        raise FileNotFoundError("tesseract binary not found on host PATH")
    tess_src_path = pathlib.Path(tess_src).resolve()

    bin_dir = out_root / "bin"
    lib_dir = out_root / "lib"
    bin_dir.mkdir(parents=True, exist_ok=True)
    lib_dir.mkdir(parents=True, exist_ok=True)

    tess_dst = bin_dir / "tesseract"
    shutil.copy2(tess_src_path, tess_dst)
    tess_dst.chmod(0o755)

    # BFS over all transitive Homebrew/local dylib dependencies
    copied_libs: dict[str, pathlib.Path] = {}
    queue: list[tuple[pathlib.Path, bool]] = [(tess_src_path, True)]
    seen_targets: set[pathlib.Path] = set()

    while queue:
        src_path, is_exe = queue.pop(0)
        real_src = src_path.resolve()
        if real_src in seen_targets:
            continue
        seen_targets.add(real_src)

        for dep_ref in _otool_deps(real_src):
            dep_real = _resolve_dep_path(dep_ref, real_src)
            if dep_real is None:
                continue
            dep_name = pathlib.Path(dep_ref).name
            if dep_name not in copied_libs:
                dst_lib = lib_dir / dep_name
                shutil.copy2(dep_real, dst_lib)
                dst_lib.chmod(0o755)
                copied_libs[dep_name] = dst_lib
                queue.append((dep_real, False))

    # Rewrite install names on every copied dylib + tesseract executable
    for lib_name, lib_path in copied_libs.items():
        _run(["install_name_tool", "-id", f"@loader_path/{lib_name}", str(lib_path)])
        for dep_ref in _otool_deps(lib_path):
            dep_name = pathlib.Path(dep_ref).name
            if dep_name in copied_libs:
                _run(
                    [
                        "install_name_tool",
                        "-change",
                        dep_ref,
                        f"@loader_path/{dep_name}",
                        str(lib_path),
                    ]
                )
        _run(["codesign", "--force", "--sign", "-", str(lib_path)])

    for dep_ref in _otool_deps(tess_dst):
        dep_name = pathlib.Path(dep_ref).name
        if dep_name in copied_libs:
            _run(
                [
                    "install_name_tool",
                    "-change",
                    dep_ref,
                    f"@loader_path/../lib/{dep_name}",
                    str(tess_dst),
                ]
            )
    _run(["codesign", "--force", "--sign", "-", str(tess_dst)])

    # Verify with completely stripped PATH=/usr/bin:/bin (zero Homebrew!)
    verify_env = {"PATH": "/usr/bin:/bin", "HOME": "/tmp"}
    ver = _run([str(tess_dst), "--version"], env=verify_env).stdout.splitlines()[0]
    remaining = [
        d for d in _otool_deps(tess_dst) if d.startswith("/opt/homebrew/") or d.startswith("/usr/local/")
    ]
    if remaining:
        raise RuntimeError(f"tesseract still links host dylibs: {remaining}")

    return {
        "binary": str(tess_dst),
        "version": ver,
        "bundledDylibCount": len(copied_libs),
    }


def _find_standalone_python() -> pathlib.Path:
    uv_py_root = pathlib.Path.home() / ".local" / "share" / "uv" / "python"
    candidates = sorted(uv_py_root.glob("cpython-3.11.*-macos-aarch64-none"))
    if not candidates:
        raise FileNotFoundError(f"No uv standalone Python 3.11 found under {uv_py_root}")
    return candidates[-1].resolve()


def bundle_relocatable_python(out_root: pathlib.Path) -> dict:
    """Copy uv standalone Python 3.11 and install pinned Cocoon runtime packages into it."""
    src_py = _find_standalone_python()
    py_env = out_root / "python_env"
    if py_env.exists():
        shutil.rmtree(py_env)

    shutil.copytree(src_py, py_env, symlinks=True)
    py_bin = py_env / "bin" / "python3"
    if not py_bin.exists():
        raise FileNotFoundError(f"Bundled python3 missing at {py_bin}")

    # Our copied standalone Python is dedicated to Cocoon's offline bundle
    for marker in py_env.rglob("EXTERNALLY-MANAGED"):
        marker.unlink(missing_ok=True)

    uv_bin = shutil.which("uv")
    if uv_bin:
        _run(
            [
                uv_bin,
                "pip",
                "install",
                "--python",
                str(py_bin),
                "--system",
                "--break-system-packages",
                *REQUIRED_PYTHON_PACKAGES,
            ]
        )
    else:
        _run(
            [
                str(py_bin),
                "-m",
                "pip",
                "install",
                "--break-system-packages",
                "--no-cache-dir",
                *REQUIRED_PYTHON_PACKAGES,
            ]
        )

    # Remove bytecode caches & pip/test bloat to keep offline bundle lean
    for junk in ["__pycache__", "test", "tests", "idlelib", "tkinter", "turtle.py", "turtledemo"]:
        for found in py_env.rglob(junk):
            if found.is_dir():
                shutil.rmtree(found, ignore_errors=True)

    # Verify with completely stripped PATH=/usr/bin:/bin (zero Conda/Homebrew!)
    verify_env = {"PATH": "/usr/bin:/bin", "HOME": "/tmp", "PYTHONNOUSERSITE": "1"}
    check = _run(
        [
            str(py_bin),
            "-c",
            "import sys, openpyxl, olefile, pydantic, docx, pptx, fitz, pypdf, PIL, cryptography; "
            "print(sys.executable, openpyxl.__version__, pptx.__version__, fitz.__doc__[:20])",
        ],
        env=verify_env,
    )
    return {
        "pythonBin": str(py_bin),
        "verifiedImports": check.stdout.strip(),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Build self-contained macOS arm64 runtimes")
    parser.add_argument("--out", required=True, type=pathlib.Path)
    args = parser.parse_args()

    out_root = args.out.resolve()
    out_root.mkdir(parents=True, exist_ok=True)
    tess_info = bundle_relocatable_tesseract(out_root)
    py_info = bundle_relocatable_python(out_root)
    import json

    print(json.dumps({"tesseract": tess_info, "python": py_info}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
