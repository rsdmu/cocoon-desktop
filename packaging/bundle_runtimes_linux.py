#!/usr/bin/env python3
"""Build self-contained, relocatable Linux (x64|arm64) Python 3.11 and Tesseract runtimes.

1. Copies relocatable `uv` / `python-build-standalone` CPython 3.11 (`x86_64-unknown-linux-gnu` /
   `aarch64-unknown-linux-gnu`) and installs pinned Cocoon runtime wheels into `python_env/`.
2. Bundles relocatable `tesseract` + recursive non-system `.so` dependency closure via `ldd` BFS
   into `lib/`, strictly excluding core glibc/system libraries (`libc.so`, `libm.so`,
   `libpthread.so`, `libdl.so`, `librt.so`, `ld-linux`, `linux-vdso`, `libresolv.so`).
3. Sets `$ORIGIN` RPATH via `patchelf` when available, or generates a POSIX relocatable
   `LD_LIBRARY_PATH` wrapper (`bin/tesseract` -> `bin/tesseract.bin`) when `patchelf` is absent.
4. Writes `runtime-bundle-manifest.json` and verifies execution under sterile `env -i`.
"""

from __future__ import annotations

import argparse
import collections
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
from typing import Any, Callable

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

LINUX_ARCH_SPECS: dict[str, dict[str, str]] = {
    "x64": {
        "triple": "x86_64-unknown-linux-gnu",
        "uvGlob": "cpython-3.11.*-linux-x86_64-gnu",
        "uvRequest": "cpython-3.11-linux-x86_64-gnu",
    },
    "arm64": {
        "triple": "aarch64-unknown-linux-gnu",
        "uvGlob": "cpython-3.11.*-linux-aarch64-gnu",
        "uvRequest": "cpython-3.11-linux-aarch64-gnu",
    },
}

CORE_SYSTEM_SO_EXACT_PREFIXES: tuple[str, ...] = (
    "libc.so",
    "libm.so",
    "libpthread.so",
    "libdl.so",
    "librt.so",
    "libresolv.so",
)

CORE_SYSTEM_DYNAMIC_PREFIXES: tuple[str, ...] = ("ld-linux", "linux-vdso")

_CLEANUP_JUNK = ("__pycache__", "test", "tests", "idlelib", "tkinter", "turtle.py", "turtledemo")
_LDD_ARROW_RE = re.compile(r"^\s*(\S+)\s+=>\s+(.+?)(?:\s+\(0x[0-9a-fA-F]+\))?\s*$")
_LDD_ABS_RE = re.compile(r"^\s*(/\S+)(?:\s+\(0x[0-9a-fA-F]+\))?\s*$")


def default_output_dir(arch: str) -> pathlib.Path:
    return pathlib.Path(__file__).resolve().parent.parent.parent / "data" / "runtime" / f"linux-{arch}-selfcontained"


def _run(cmd: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, check=True, text=True, capture_output=True, **kwargs)


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def is_excluded_system_lib(soname_or_path: str) -> bool:
    """Return True if a library is a core glibc/kernel/dynamic-loader system library."""
    base = pathlib.Path(soname_or_path.strip()).name
    if not base:
        return True
    if any(base.startswith(p) for p in CORE_SYSTEM_DYNAMIC_PREFIXES):
        return True
    return any(base == p or base.startswith(p + ".") for p in CORE_SYSTEM_SO_EXACT_PREFIXES)


def parse_ldd_output(ldd_stdout: str) -> list[tuple[str, pathlib.Path]]:
    """Parse GNU `ldd` stdout into non-system `(soname, resolved_path)` tuples."""
    deps: list[tuple[str, pathlib.Path]] = []
    seen_sonames: set[str] = set()

    for raw_line in ldd_stdout.splitlines():
        line = raw_line.strip()
        if not line or "=> not found" in line or "statically linked" in line:
            continue
        arrow = _LDD_ARROW_RE.match(raw_line)
        if arrow:
            soname, target_str = pathlib.Path(arrow.group(1)).name, arrow.group(2).strip()
        elif abs_match := _LDD_ABS_RE.match(raw_line):
            target_str = abs_match.group(1)
            soname = pathlib.Path(target_str).name
        else:
            continue

        target_path = pathlib.Path(target_str)
        if not (target_str.startswith("/") or target_path.is_absolute()):
            continue
        if is_excluded_system_lib(soname) or is_excluded_system_lib(target_path.name) or soname in seen_sonames:
            continue
        seen_sonames.add(soname)
        deps.append((soname, target_path))
    return deps


def _run_ldd(binary: pathlib.Path) -> str:
    return _run(["ldd", str(binary)]).stdout


def collect_ldd_closure(
    root_binary: pathlib.Path,
    ldd_runner: Callable[[pathlib.Path], str] = _run_ldd,
) -> dict[str, pathlib.Path]:
    """BFS over transitive non-system `.so` dependencies of `root_binary`."""
    discovered: dict[str, pathlib.Path] = {}
    queue: collections.deque[pathlib.Path] = collections.deque([root_binary.resolve()])
    visited: set[pathlib.Path] = set()

    while queue:
        real_cur = queue.popleft().resolve()
        if real_cur in visited:
            continue
        visited.add(real_cur)
        for soname, dep_path in parse_ldd_output(ldd_runner(real_cur)):
            if not dep_path.exists():
                continue
            real_dep = dep_path.resolve()
            if is_excluded_system_lib(soname) or is_excluded_system_lib(real_dep.name):
                continue
            if soname not in discovered:
                discovered[soname] = real_dep
                queue.append(real_dep)
    return discovered


def write_tesseract_wrapper(bin_dir: pathlib.Path, target_name: str = "tesseract.bin") -> pathlib.Path:
    """Emit a POSIX relocatable launcher script setting `LD_LIBRARY_PATH` to `../lib`."""
    bin_dir.mkdir(parents=True, exist_ok=True)
    wrapper_path = bin_dir / "tesseract"
    wrapper_script = (
        "#!/bin/sh\n"
        "set -eu\n"
        'SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"\n'
        'ROOT_DIR="$(CDPATH= cd -- "${SCRIPT_DIR}/.." && pwd)"\n'
        'LIB_DIR="${ROOT_DIR}/lib"\n'
        'export LD_LIBRARY_PATH="${LIB_DIR}${LD_LIBRARY_PATH:+:${LD_LIBRARY_PATH}}"\n'
        f'exec "${{SCRIPT_DIR}}/{target_name}" "$@"\n'
    )
    wrapper_path.write_text(wrapper_script, encoding="utf-8", newline="\n")
    wrapper_path.chmod(0o755)
    return wrapper_path


def bundle_relocatable_tesseract(
    out_root: pathlib.Path,
    tesseract_bin: pathlib.Path | None = None,
    ldd_runner: Callable[[pathlib.Path], str] = _run_ldd,
    patchelf_bin: str | None = None,
) -> dict[str, Any]:
    """Copy `tesseract` + transitive non-system `.so` closure and relocate via patchelf or wrapper."""
    if tesseract_bin is not None:
        tess_src = tesseract_bin.resolve()
        if not tess_src.is_file():
            raise FileNotFoundError(f"Tesseract binary not found: {tesseract_bin}")
    else:
        found = shutil.which("tesseract")
        if not found:
            raise FileNotFoundError("tesseract binary not found on host PATH")
        tess_src = pathlib.Path(found).resolve()

    bin_dir, lib_dir = out_root / "bin", out_root / "lib"
    bin_dir.mkdir(parents=True, exist_ok=True)
    lib_dir.mkdir(parents=True, exist_ok=True)

    closure = collect_ldd_closure(tess_src, ldd_runner=ldd_runner)
    copied_libs: dict[str, pathlib.Path] = {}
    for soname, src_lib in sorted(closure.items()):
        dst_lib = lib_dir / soname
        shutil.copy2(src_lib, dst_lib)
        dst_lib.chmod(0o755)
        copied_libs[soname] = dst_lib

    resolved_patchelf = patchelf_bin if patchelf_bin is not None else shutil.which("patchelf")
    if resolved_patchelf:
        tess_dst = bin_dir / "tesseract"
        shutil.copy2(tess_src, tess_dst)
        tess_dst.chmod(0o755)
        for dst_lib in copied_libs.values():
            _run([resolved_patchelf, "--set-rpath", "$ORIGIN", str(dst_lib)])
        _run([resolved_patchelf, "--set-rpath", "$ORIGIN/../lib", str(tess_dst)])
        relocation_mode, binary_payload = "patchelf", str(tess_dst)
    else:
        real_dst = bin_dir / "tesseract.bin"
        shutil.copy2(tess_src, real_dst)
        real_dst.chmod(0o755)
        tess_dst = write_tesseract_wrapper(bin_dir, target_name="tesseract.bin")
        relocation_mode, binary_payload = "wrapper", str(real_dst)

    return {
        "binary": str(tess_dst),
        "binaryPayload": binary_payload,
        "relocationMode": relocation_mode,
        "bundledSharedLibCount": len(copied_libs),
        "bundledSharedLibs": sorted(copied_libs.keys()),
    }


def _find_or_install_standalone_python(arch: str) -> pathlib.Path:
    spec = LINUX_ARCH_SPECS[arch]
    env_dir = os.environ.get("UV_PYTHON_INSTALL_DIR")
    uv_py_root = pathlib.Path(env_dir) if env_dir else pathlib.Path.home() / ".local" / "share" / "uv" / "python"

    candidates = sorted(uv_py_root.glob(spec["uvGlob"]))
    if not candidates and (uv_bin := shutil.which("uv")):
        _run([uv_bin, "python", "install", spec["uvRequest"]])
        candidates = sorted(uv_py_root.glob(spec["uvGlob"]))
    if not candidates:
        raise FileNotFoundError(
            f"No uv python-build-standalone CPython 3.11 ({spec['triple']}) found under {uv_py_root}"
        )
    return candidates[-1].resolve()


def bundle_relocatable_python(
    out_root: pathlib.Path,
    arch: str,
    wheelhouse: pathlib.Path | None = None,
) -> dict[str, Any]:
    """Copy `uv` python-build-standalone CPython 3.11 and install pinned Cocoon wheels."""
    if wheelhouse is not None and not wheelhouse.is_dir():
        raise FileNotFoundError(f"Wheelhouse directory does not exist: {wheelhouse}")

    src_py = _find_or_install_standalone_python(arch)
    py_env = out_root / "python_env"
    if py_env.exists():
        shutil.rmtree(py_env)

    shutil.copytree(src_py, py_env, symlinks=True)
    py_bin = py_env / "bin" / "python3"
    if not py_bin.exists():
        raise FileNotFoundError(f"Bundled python3 missing at {py_bin}")

    for marker in py_env.rglob("EXTERNALLY-MANAGED"):
        marker.unlink(missing_ok=True)

    uv_bin = shutil.which("uv")
    if uv_bin:
        cmd = [uv_bin, "pip", "install", "--python", str(py_bin), "--system", "--break-system-packages"]
        installer = "uv"
    else:
        cmd = [str(py_bin), "-m", "pip", "install", "--break-system-packages", "--no-cache-dir"]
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
        "pythonBin": str(py_bin),
        "targetTriple": LINUX_ARCH_SPECS[arch]["triple"],
        "installer": installer,
        "wheelhouse": str(wheelhouse) if wheelhouse else None,
        "packageCount": len(REQUIRED_PYTHON_PACKAGES),
    }


def verify_linux_runtime(out_root: pathlib.Path, skip_tesseract: bool = False) -> dict[str, Any]:
    """Verify bundled Python and Tesseract under sterile `env -i PATH=/usr/bin:/bin` on Linux."""
    if not sys.platform.startswith("linux"):
        return {"verified": False, "skipped": True, "reason": "non-linux host"}

    sterile_prefix = ["env", "-i", "PATH=/usr/bin:/bin", "HOME=/tmp", "PYTHONNOUSERSITE=1"]
    py_check = _run([
        *sterile_prefix,
        str(out_root / "python_env" / "bin" / "python3"),
        "-c",
        "import sys, openpyxl, olefile, pydantic, docx, pptx, fitz, pypdf, PIL, cryptography, truststore; "
        "print(sys.executable, openpyxl.__version__, pptx.__version__, fitz.__doc__[:20])",
    ])
    result: dict[str, Any] = {"verified": True, "skipped": False, "pythonImports": py_check.stdout.strip()}
    if not skip_tesseract:
        tess_check = _run([*sterile_prefix, str(out_root / "bin" / "tesseract"), "--version"])
        result["tesseractVersion"] = tess_check.stdout.splitlines()[0].strip()
    return result


def write_runtime_manifest(
    out_root: pathlib.Path,
    arch: str,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Write `<out>/runtime-bundle-manifest.json` with SHA-256 digests of bundled binaries & libs."""
    targets: list[pathlib.Path] = []
    for subdir_name in ("bin", "lib"):
        subdir = out_root / subdir_name
        if subdir.is_dir():
            targets.extend(p for p in subdir.rglob("*") if p.is_file() and not p.is_symlink())
    py_bin_dir = out_root / "python_env" / "bin"
    if py_bin_dir.is_dir():
        targets.extend(p for p in py_bin_dir.iterdir() if p.is_file() and not p.is_symlink() and p.name.startswith("python3"))

    hashed_files = [
        {"path": item.relative_to(out_root).as_posix(), "sizeBytes": item.stat().st_size, "sha256": sha256_file(item)}
        for item in sorted(set(targets), key=lambda p: p.as_posix())
    ]
    manifest: dict[str, Any] = {
        "schemaVersion": "1.0.0",
        "platform": f"linux-{arch}",
        "arch": arch,
        "targetTriple": LINUX_ARCH_SPECS[arch]["triple"],
        "pythonVersion": "3.11",
        "requiredPythonPackages": list(REQUIRED_PYTHON_PACKAGES),
        "excludedSystemLibPrefixes": list(CORE_SYSTEM_SO_EXACT_PREFIXES + CORE_SYSTEM_DYNAMIC_PREFIXES),
        "fileCount": len(hashed_files),
        "files": hashed_files,
    }
    if details:
        manifest.update(details)

    (out_root / "runtime-bundle-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def build_dry_run_plan(args: argparse.Namespace, out_root: pathlib.Path) -> dict[str, Any]:
    patchelf_avail = bool(shutil.which("patchelf"))
    return {
        "dryRun": True,
        "platform": f"linux-{args.arch}",
        "arch": args.arch,
        "targetTriple": LINUX_ARCH_SPECS[args.arch]["triple"],
        "uvPythonRequest": LINUX_ARCH_SPECS[args.arch]["uvRequest"],
        "outDir": str(out_root),
        "requiredPythonPackages": list(REQUIRED_PYTHON_PACKAGES),
        "wheelhouse": str(args.wheelhouse) if args.wheelhouse else None,
        "skipTesseract": args.skip_tesseract,
        "tesseractBin": str(args.tesseract_bin) if args.tesseract_bin else None,
        "patchelfAvailable": patchelf_avail,
        "relocationStrategy": "patchelf" if patchelf_avail else "wrapper",
        "excludedSystemLibPrefixes": list(CORE_SYSTEM_SO_EXACT_PREFIXES + CORE_SYSTEM_DYNAMIC_PREFIXES),
        "manifestPath": str(out_root / "runtime-bundle-manifest.json"),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build self-contained Linux Cocoon runtimes")
    parser.add_argument("--arch", choices=["x64", "arm64"], default="x64")
    parser.add_argument("--out", type=pathlib.Path, default=None)
    parser.add_argument("--wheelhouse", type=pathlib.Path, default=None)
    parser.add_argument("--tesseract-bin", type=pathlib.Path, default=None)
    parser.add_argument("--skip-tesseract", action="store_true")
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
            else bundle_relocatable_tesseract(out_root, tesseract_bin=args.tesseract_bin)
        ),
    }
    details["verification"] = verify_linux_runtime(out_root, skip_tesseract=args.skip_tesseract)
    manifest = write_runtime_manifest(out_root, arch=args.arch, details=details)
    print(json.dumps(manifest, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
