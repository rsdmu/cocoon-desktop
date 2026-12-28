#!/usr/bin/env python3
"""Builds what an installer carries beside Electron and the engine: a Python of its own, and Tesseract.

    python packaging/bundle_runtimes.py [--out FOLDER]

Each system builds its own and tries it with nothing else at hand. It takes git, uv, a C++ compiler and, away from
Windows, pkg-config; on Linux x64 also nasm.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import re
import shutil
import subprocess
import zipfile
from dataclasses import dataclass
from typing import Any

from fetch_runtimes import download_file, sha256_file
from lean_python import CHECK, PYTHON_VERSION, install_packages, make_lean
from verify_offline_install import host_platform
from what_ships import names_the_builder

HERE = pathlib.Path(__file__).resolve().parent
INVENTORY = json.loads((HERE.parent / "docs" / "MANIFESTS.json").read_text(encoding="utf-8"))
# The last 3.11 that python.org publishes ready to embed.
WINDOWS_PYTHON = "3.11.9"
# vcpkg 2026.10.16: how to build Tesseract and what it reads pictures with, each source with its sum.
VCPKG = ("https://github.com/microsoft/vcpkg", "9eec002df1cd109f8f104cd966a763daf9751489")
# Built on the way: the programs of libjpeg-turbo use it, and none of them ships.
ON_THE_WAY = {"libspng"}
# What each system has by itself. The engine asks for the same.
SYSTEM_LIBRARY = re.compile(r"/usr/lib/|/System/|(/lib\S*/)?(linux-vdso|ld-linux[\w.-]*|libc|libm|libdl|libpthread|librt|libstdc\+\+|libgcc_s)\.so")


@dataclass(frozen=True)
class System:
    """`python`: its name for uv. `embedded`: the sum of the archive of python.org."""

    python: str
    triplet: str
    embedded: str = ""


SYSTEMS = {
    "macos-arm64": System(f"cpython-{PYTHON_VERSION}-macos-aarch64-none", "arm64-osx-release"),
    "linux-x64": System(f"cpython-{PYTHON_VERSION}-linux-x86_64-gnu", "x64-linux-release"),
    "linux-arm64": System(f"cpython-{PYTHON_VERSION}-linux-aarch64-gnu", "arm64-linux-release"),
    "windows-x64": System("x86_64-pc-windows-msvc", "x64-windows-static-release", "009d6bf7e3b2ddca3d784fa09f90fe54336d5b60f0e0f305c37f400bf83cfd3b"),
    "windows-arm64": System("aarch64-pc-windows-msvc", "arm64-windows-static-release", "1a6dae49d15320270a7141f93b574ff7686a7a526efa65e63ddbebf9b409929a"),
}


def _run(*command: str | pathlib.Path, env: dict[str, str] | None = None) -> str:
    done = subprocess.run([str(part) for part in command], env=env, capture_output=True, text=True, errors="replace")
    if done.returncode:
        raise RuntimeError(f"{' '.join(map(str, command))} failed ({done.returncode}):\n{done.stdout[-6000:]}\n{done.stderr[-6000:]}")
    return done.stdout


def check_tools(platform: str) -> None:
    """Told at once, and not after some minutes in the words of vcpkg."""
    needed = ["git", "uv", *([] if platform.startswith("windows") else ["pkg-config"]), *(["nasm"] if platform == "linux-x64" else [])]
    lost = [tool for tool in needed if not shutil.which(tool)]
    if lost:
        raise FileNotFoundError(f"Building Python and Tesseract also takes {' and '.join(lost)}")


def find_packages(python_env: pathlib.Path) -> None:
    """An embedded Python looks only where its `._pth` says."""
    [paths] = python_env.glob("python*._pth")
    lines = [line for line in paths.read_text(encoding="utf-8").splitlines() if line.strip() and not line.startswith("#")]
    paths.write_text("\n".join([*lines, r"..\python_runtime", r"Lib\site-packages", "import site"]) + "\n", encoding="utf-8")


def python_for_windows(system: System, work: pathlib.Path, python_env: pathlib.Path) -> str:
    name = f"python-{WINDOWS_PYTHON}-embed-{'arm64' if 'aarch64' in system.python else 'amd64'}.zip"
    archive = work / name
    if not archive.is_file():
        download_file(f"https://www.python.org/ftp/python/{WINDOWS_PYTHON}/{name}", archive)
    if sha256_file(archive) != system.embedded:
        raise ValueError(f"{name} is not the file that was checked")
    with zipfile.ZipFile(archive) as packed:
        packed.extractall(python_env)
    find_packages(python_env)
    install_packages(["--target", str(python_env / "Lib" / "site-packages"), "--python-version", "3.11", "--python-platform", system.python])
    return WINDOWS_PYTHON


def python_for_others(system: System, work: pathlib.Path, python_env: pathlib.Path) -> str:
    _run("uv", "python", "install", "--no-bin", "--install-dir", work / "python", system.python)
    shutil.copytree(work / "python" / system.python, python_env, symlinks=True)
    for mark in python_env.rglob("EXTERNALLY-MANAGED"):
        mark.unlink()
    install_packages(["--python", str(python_env / "bin" / "python3"), "--system", "--break-system-packages"])
    return PYTHON_VERSION


def copy_microsoft_libraries(windows: pathlib.Path, *folders: pathlib.Path) -> None:
    """A new Windows has none of them, and both Python's packages and the engine ask for them."""
    [runtime] = INVENTORY["vendorRedistributables"]
    for folder in folders:
        folder.mkdir(parents=True, exist_ok=True)
        for name in runtime["files"]:
            shutil.copy2(windows / "System32" / name, folder / name)


def check_parts(info: pathlib.Path, triplet: str) -> None:
    """What was built must be what the inventory credits: each part, at its version."""
    built = dict(found.groups() for path in info.iterdir() if (found := re.fullmatch(rf"([^_]+)_(.+)_{triplet}\.list", path.name)))
    credited = {item["port"]: item["version"] for item in INVENTORY["nativeLibraries"] if "port" in item}
    built = {port: version for port, version in built.items() if port not in ON_THE_WAY}
    if built != credited:
        raise RuntimeError(f"Tesseract was built with {built}, and docs/MANIFESTS.json names {credited}")


def build_tesseract(system: System, work: pathlib.Path, out: pathlib.Path) -> pathlib.Path:
    """One program, with all it needs inside. Those that one finds ready made bring up to fifty libraries, some for a network."""
    url, commit = VCPKG
    vcpkg, installed = work / "vcpkg", work / "installed"
    vcpkg.mkdir(parents=True, exist_ok=True)
    _run("git", "-C", vcpkg, "init", "--quiet")
    _run("git", "-C", vcpkg, "fetch", "--quiet", "--depth", "1", url, commit)
    _run("git", "-C", vcpkg, "checkout", "--quiet", "--force", commit)
    windows = os.name == "nt"
    env = {**os.environ, "VCPKG_ROOT": str(vcpkg), "VCPKG_DISABLE_METRICS": "1", "VCPKG_BINARY_SOURCES": "clear"}
    _run(vcpkg / f"bootstrap-vcpkg.{'bat' if windows else 'sh'}", "-disableMetrics", env=env)
    shutil.rmtree(installed, ignore_errors=True)
    recipes = HERE / "tesseract"
    _run(
        vcpkg / f"vcpkg{'.exe' if windows else ''}", "install", "tesseract", "tiff[core,jpeg,zip]", "--triplet", system.triplet, "--x-install-root", installed,
        f"--overlay-ports={recipes / 'ports'}", f"--overlay-triplets={recipes / 'triplets'}", "--clean-after-build", env=env,
    )
    check_parts(installed / "vcpkg" / "info", system.triplet)
    program = out / "bin" / f"tesseract{'.exe' if windows else ''}"
    program.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(installed / system.triplet / "tools" / "tesseract" / program.name, program)
    return program


def check_alone(program: pathlib.Path) -> None:
    """It holds no name of the person who built it, and asks for nothing that a new computer does not have."""
    if names_the_builder(program.read_bytes()):
        raise RuntimeError(f"{program.name} holds the folder of the person who built it")
    if host_platform().startswith("windows"):
        return
    listed = _run(*(["otool", "-L"] if host_platform().startswith("macos") else ["ldd"]), program).splitlines()
    asked = [line.strip() for line in listed if line.startswith(("\t", " "))]
    foreign = [line for line in asked if not SYSTEM_LIBRARY.match(line)]
    if foreign:
        raise RuntimeError(f"{program.name} asks for {', '.join(foreign)}")


def bundle(out: pathlib.Path, work: pathlib.Path) -> dict[str, Any]:
    platform = host_platform()
    if platform not in SYSTEMS:
        raise ValueError(f"No Python is published for {platform}, ready to be carried")
    check_tools(platform)
    system, python_env, windows = SYSTEMS[platform], out / "python_env", pathlib.Path(os.environ.get("SystemRoot", r"C:\Windows"))
    work.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    version = (python_for_windows if system.embedded else python_for_others)(system, work, python_env)
    make_lean(python_env)
    program = build_tesseract(system, work, out)
    check_alone(program)
    alone = {"PATH": "/usr/bin:/bin", "HOME": str(work), "PYTHONNOUSERSITE": "1"}
    if system.embedded:
        copy_microsoft_libraries(windows, python_env, out / "bin")
        alone = {"PATH": str(windows / "System32"), "SYSTEMROOT": str(windows), "PYTHONNOUSERSITE": "1"}
    built = {
        "platform": platform,
        "python": version,
        "imports": _run(python_env / ("python.exe" if system.embedded else "bin/python3"), "-B", "-c", CHECK, env=alone).strip(),
        "tesseract": _run(program, "--version", env=alone).strip().splitlines(),
    }
    (out / "runtime-bundle-manifest.json").write_text(json.dumps(built, indent=2) + "\n", encoding="utf-8")
    return built


def main() -> int:
    parser = argparse.ArgumentParser(description="Builds the Python and the Tesseract that an installer carries, for this system")
    parser.add_argument("--out", type=pathlib.Path, default=HERE.parent.parent / "data" / "runtime" / f"{host_platform()}-selfcontained")
    out = parser.parse_args().out.resolve()
    print(json.dumps(bundle(out, out.with_name(f"{out.name}-build")), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
