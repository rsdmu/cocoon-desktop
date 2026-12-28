#!/usr/bin/env python3
"""Installs a built installer as a person would, tries what it put on the disk, and takes it away again.

    python packaging/try_installer.py

For a machine that is thrown away afterwards: on Windows it installs for this account and removes what Cocoon keeps there.
No model is run. On Linux it needs a screen (xvfb-run).
"""

from __future__ import annotations

import os
import pathlib
import subprocess
import sys
import tarfile
import tempfile
import time

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = REPO_ROOT / "packaging" / "dist"
TASK = "Cocoon content"


def _run(command: list[str | pathlib.Path] | str, **more: object) -> None:
    print("+", command if isinstance(command, str) else " ".join(map(str, command)), flush=True)
    subprocess.run(command, check=True, **more)  # type: ignore[call-overload]


def _built(kind: str) -> pathlib.Path:
    [installer] = DIST.glob(kind)
    return installer


def _on_macos(folder: pathlib.Path) -> tuple[pathlib.Path, pathlib.Path, pathlib.Path]:
    installer, disk = _built("Cocoon-*.dmg"), folder.with_name("disk")
    _run(["hdiutil", "attach", "-nobrowse", "-readonly", "-mountpoint", disk, installer], stdout=subprocess.DEVNULL)
    try:
        _run(["cp", "-R", disk / "Cocoon.app", folder])
    finally:
        _run(["hdiutil", "detach", disk], stdout=subprocess.DEVNULL)
    inside = folder / "Cocoon.app" / "Contents"
    return installer, inside / "MacOS" / "Electron", inside / "Resources"


def _on_linux(folder: pathlib.Path) -> tuple[pathlib.Path, pathlib.Path, pathlib.Path]:
    installer = _built("Cocoon-*.tar.gz")
    with tarfile.open(installer) as packed:
        packed.extractall(folder, filter="tar")
    [inside] = folder.iterdir()
    return installer, inside / "cocoon", inside / "resources"


def _on_windows(folder: pathlib.Path) -> tuple[pathlib.Path, pathlib.Path, pathlib.Path]:
    installer, inside = _built("Cocoon-*-setup.exe"), folder / "Cocoon"
    # The folder comes last and without quotation marks, whatever is in its name: so NSIS reads it.
    _run(f'"{installer}" /S /currentuser /D={inside}')
    return installer, inside / "Cocoon.exe", inside / "resources"


def _uninstall_on_windows(program: pathlib.Path) -> None:
    """The three answers to « what about what I made? », as the window gives them."""
    kept = pathlib.Path(os.environ["APPDATA"]) / "@cocoon" / "desktop"
    note = kept / "cocoon-state" / "removed"
    for answer in ("keep", "days90", "delete"):
        if not program.is_file():
            _on_windows(program.parents[1])
        made = kept / "cocoon-state" / "made.txt"
        made.parent.mkdir(parents=True, exist_ok=True)
        made.write_text("a letter", encoding="utf-8")
        # Told where it is, it does the work itself: otherwise a copy of it goes on after it has ended.
        _run(f'"{program.parent / "Uninstall Cocoon.exe"}" /S --content={answer} _?={program.parent}')
        left = [path.name for path in program.parent.iterdir() if path.name != "Uninstall Cocoon.exe"]
        planned = subprocess.run(["schtasks", "/query", "/tn", TASK], capture_output=True).returncode == 0
        found = (left, kept.exists() and made.is_file(), note.is_file(), planned)
        wanted = ([], answer != "delete", answer == "days90", answer == "days90")
        print(f"  {answer}: files of Cocoon, what was made, the note, the task: {found}", flush=True)
        if found != wanted:
            raise SystemExit(f"Uninstalling with « {answer} » left {found}, not {wanted}")
        if planned:
            _run(["schtasks", "/delete", "/f", "/tn", TASK])


def _size(path: pathlib.Path) -> int:
    return path.stat().st_size if path.is_file() else sum(file.stat().st_size for file in path.rglob("*") if file.is_file() and not file.is_symlink())


def main() -> int:
    install = {"darwin": _on_macos, "win32": _on_windows}.get(sys.platform, _on_linux)
    with tempfile.TemporaryDirectory(prefix="cocoon installer ", ignore_cleanup_errors=True) as tmp:
        folder = pathlib.Path(tmp).resolve() / "Été, my apps"
        folder.mkdir()
        start = time.monotonic()
        installer, program, resources = install(folder)
        print(f"{installer.name}: {_size(installer) / 1e6:.1f} MB, installed in {time.monotonic() - start:.0f} s, {_size(folder) / 1e6:.0f} MB on the disk", flush=True)
        _run([sys.executable, REPO_ROOT / "scripts" / "audit_licenses.py", "--runtime", resources])
        _run([sys.executable, REPO_ROOT / "packaging" / "verify_offline_install.py", resources, "--no-live-inference"])
        window = [sys.executable, "-m", "pytest", "-q", "-s", REPO_ROOT / "tests" / "test_ui_and_website_visual.py", "-k", "electron"]
        _run(window, env={**os.environ, "COCOON_APP": str(program)}, cwd=REPO_ROOT)
        if sys.platform == "darwin":
            _run(["codesign", "--verify", "--deep", "--strict", resources.parents[1]])
        if sys.platform == "win32":
            _uninstall_on_windows(program)
    print("Installed, opened, tried" + (" and taken away three times" if sys.platform == "win32" else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
