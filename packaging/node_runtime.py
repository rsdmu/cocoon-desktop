#!/usr/bin/env python3
"""The JavaScript that ships in the app: what package-lock.json says it needs at run time, and nothing else.

The interface is bundled by Vite, so React and pdf.js are already inside dist/renderer. Everything the
main process imports (our compiled packages, then their own dependencies) is laid out in app/node_modules.
Test tools and the other development packages therefore never reach the bundle.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import shutil
from dataclasses import dataclass
from typing import Any

APP = "packages/desktop"
# Bundled into dist/renderer by Vite: credited, never copied as modules.
BUNDLED_IN_RENDERER = frozenset({"react", "react-dom", "pdfjs-dist"})
# ONNX Runtime comes with every way to run in a browser, 145 MB. Node takes these files, and none of its other packages.
_ONNX = "dist/ort-wasm-simd-threaded"
ONLY_FILES = {"onnxruntime-web": ("package.json", "dist/ort.node.min.mjs", f"{_ONNX}.mjs", f"{_ONNX}.wasm"), "onnxruntime-common": ("package.json", "dist/esm")}
_UNUSED = {"onnxruntime-web": {"flatbuffers", "guid-typescript", "long", "platform", "protobufjs"}}
_SKIPPED_FILES = shutil.ignore_patterns("node_modules", "*.map", "*.d.ts", "*.d.mts", "*.d.cts", "*.tsbuildinfo", "test", "experiment")


@dataclass(frozen=True)
class RuntimePackage:
    name: str
    version: str
    license: str
    lock_path: str
    in_renderer: bool

    @property
    def ours(self) -> bool:
        return self.name.startswith("@cocoon/")


def read_lock(repo_root: pathlib.Path) -> dict[str, Any]:
    return json.loads((repo_root / "package-lock.json").read_text(encoding="utf-8"))["packages"]


def name_and_version(package_json: pathlib.Path) -> tuple[str, str]:
    package = json.loads(package_json.read_text(encoding="utf-8"))
    return str(package.get("name", "")), str(package.get("version", ""))


def resolve(lock: dict[str, Any], importer: str, name: str) -> str | None:
    """The way Node looks for a package: beside the importer, then in each folder above."""
    folder = importer
    while True:
        candidate = f"{folder}/node_modules/{name}" if folder else f"node_modules/{name}"
        entry = lock.get(candidate)
        if entry:
            return str(entry["resolved"]) if entry.get("link") else candidate
        if not folder:
            return None
        folder = folder.rpartition("/")[0]


def runtime_packages(lock: dict[str, Any]) -> list[RuntimePackage]:
    """Everything the app needs at run time, from its `dependencies` down. Optional natives are left out."""
    found: dict[str, RuntimePackage] = {}
    waiting = [(APP, name, False) for name in lock[APP].get("dependencies", {})]
    while waiting:
        importer, name, in_renderer = waiting.pop()
        at = resolve(lock, importer, name)
        if at is None:
            raise ValueError(f"{name}, needed by {importer}, is not in package-lock.json. Run npm install.")
        in_renderer = in_renderer or name in BUNDLED_IN_RENDERER
        known = found.get(at)
        if known and (in_renderer or not known.in_renderer):
            continue
        entry = lock[at]
        found[at] = RuntimePackage(name, str(entry.get("version", "")), str(entry.get("license", "")), at, in_renderer)
        waiting.extend((at, child, in_renderer) for child in entry.get("dependencies", {}) if child not in _UNUSED.get(name, ()))
    return sorted(found.values(), key=lambda package: package.lock_path)


def _target(package: RuntimePackage, packages: list[RuntimePackage]) -> str:
    """Where it goes under app/: a workspace folder becomes node_modules/@cocoon/<name>."""
    if package.ours:
        return f"node_modules/{package.name}"
    if package.lock_path.startswith(f"{APP}/"):
        return package.lock_path[len(APP) + 1 :]
    for owner in packages:
        if owner.ours and package.lock_path.startswith(f"{owner.lock_path}/"):
            return f"node_modules/{owner.name}{package.lock_path[len(owner.lock_path):]}"
    return package.lock_path


def _copy(source: pathlib.Path, target: pathlib.Path) -> None:
    if source.is_dir():
        shutil.copytree(source, target, ignore=_SKIPPED_FILES, dirs_exist_ok=True)
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, target)


def stage_node_modules(repo_root: pathlib.Path, app_dir: pathlib.Path, *, skip_missing: bool = False) -> list[str]:
    """Copies the packages under app_dir/node_modules and returns their names."""
    packages = [package for package in runtime_packages(read_lock(repo_root)) if not package.in_renderer]
    staged: list[str] = []
    for package in packages:
        source = repo_root / package.lock_path
        needed = source / "dist" if package.ours else source
        if not needed.is_dir():
            if skip_missing:
                continue
            raise FileNotFoundError(f"{needed} is missing. Run npm ci, then npm run build.")
        target = app_dir / _target(package, packages)
        if package.ours:
            shutil.copytree(needed, target / "dist", ignore=_SKIPPED_FILES, dirs_exist_ok=True)
            shutil.copy2(source / "package.json", target / "package.json")
        else:
            for part in ONLY_FILES.get(package.name, (".",)):
                _copy(source / part, target / part)
        staged.append(package.name)
    return staged


def main() -> int:
    parser = argparse.ArgumentParser(description="List the JavaScript packages that ship in the app")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    packages = runtime_packages(read_lock(pathlib.Path(__file__).resolve().parent.parent))
    if args.json:
        print(json.dumps([package.__dict__ for package in packages], indent=2))
    else:
        for package in packages:
            print(f"{package.name}@{package.version}  {package.license or 'Apache-2.0'}  {'renderer' if package.in_renderer else 'main'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
