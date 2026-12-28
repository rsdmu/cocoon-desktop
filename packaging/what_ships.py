"""What a built installer really holds. Nothing ships that docs/MANIFESTS.json and package-lock.json do not name.

Used by stage_bundle.py before anything is packed, and by scripts/audit_licenses.py --runtime on what was built.
"""

from __future__ import annotations

import email
import pathlib
import re
from dataclasses import dataclass, field
from typing import Any

import node_runtime

# Copyleft, or a tool that Cocoon no longer uses, or one that installs packages: under any name in any folder.
NEVER = re.compile(r"goose.*|_?(py)?mupdf.*|fitz.*|pypdf([-.].*)?|certifi.*|pip([-.].*)?|setuptools.*|pkg_resources|_dbm.*", re.IGNORECASE)
PROGRAMS = frozenset({"llama-server", "llama-server.exe", "tesseract", "tesseract.bin", "tesseract.exe", "python.exe", "pythonw.exe"})
_LIBRARY = re.compile(r"\.(dylib|dll|node|so(\.[\d.]+)?)$", re.IGNORECASE)
# The modules of Python and of its packages, which come with them.
_MODULE = re.compile(r"\.(cpython-3\d+[^.]*|abi3)\.so$")


@dataclass
class Shipped:
    """`libraries`: the files of each component, by its name in the inventory."""

    packages: dict[str, str] = field(default_factory=dict)
    npm: set[tuple[str, str]] = field(default_factory=set)
    libraries: dict[str, list[pathlib.Path]] = field(default_factory=dict)
    faults: list[str] = field(default_factory=list)


def canonical(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def _starts(file: str, name: str) -> bool:
    """« libz.1.dylib » is libz, « libzstd.dylib » is not. Windows leaves « lib » out of some names."""
    plain = [one.lower().removeprefix("lib") for one in (file, name)]
    return plain[0].startswith(plain[1]) and not plain[0][len(plain[1]) :][:1].isalpha()


def _named_in(where: tuple[str, ...], inventory: dict[str, Any]) -> list[tuple[str, str]]:
    """The names that a library may have in this folder, each with the component it belongs to."""
    vendor = [(file, item["name"]) for item in inventory["vendorRedistributables"] for file in item["files"]]
    if "site-packages" in where:
        return [(file, item["name"]) for item in inventory["pythonPackages"] for file in item.get("libraries", [])]
    if where[0] == "python_env":
        inside = [(item["file"], item["name"]) for item in inventory["pythonLibraries"] if item.get("file")]
        return [*inside, *vendor, ("python3", "CPython"), ("python311", "CPython")]
    if where[0] in ("bin", "lib"):
        engine = [(name, inventory["llamaCppRuntime"]["name"]) for name in inventory["llamaCppRuntime"]["libraries"]]
        return [*engine, *((item["file"], item["name"]) for item in inventory["nativeLibraries"]), *vendor]
    return []


def look(folder: pathlib.Path, inventory: dict[str, Any], repo_root: pathlib.Path) -> Shipped:
    """Opens the resources of an installer, or a bundled runtime alone (python_env, lib, bin)."""
    found = Shipped()
    known = {canonical(item["name"]): item["version"] for item in inventory["pythonPackages"]}
    npm = {(p.name, p.version) for p in node_runtime.runtime_packages(node_runtime.read_lock(repo_root))}
    for path in sorted(folder.rglob("*")):
        where = path.relative_to(folder).parts
        shown = "/".join(where)
        if NEVER.fullmatch(path.name) and not (len(where) > 1 and NEVER.fullmatch(where[-2])):
            found.faults.append(f"{shown} must not ship")
        if not path.is_file():
            continue
        if path.name == "METADATA" and where[-2].endswith(".dist-info"):
            meta = email.message_from_string(path.read_text(encoding="utf-8", errors="replace"))
            name = canonical(meta["Name"])
            found.packages[name] = meta["Version"]
            if known.get(name) != meta["Version"]:
                found.faults.append(f"{name} {meta['Version']} is not in pythonPackages")
        elif _LIBRARY.search(path.name) and not _MODULE.search(path.name):
            owner = next((owner for name, owner in _named_in(where, inventory) if _starts(path.name, name)), None)
            if owner:
                found.libraries.setdefault(owner, []).append(path)
            else:
                found.faults.append(f"{shown}: library that docs/MANIFESTS.json does not name")
        elif (where[0] == "bin" or path.suffix.lower() == ".exe") and path.name.lower() not in PROGRAMS:
            found.faults.append(f"{shown}: program that nobody named")
        elif path.name == "package.json" and re.search(r"(^|/)node_modules/(@[^/]+/)?[^/]+/package\.json$", shown):
            package = node_runtime.name_and_version(path)
            found.npm.add(package)
            if package not in npm:
                found.faults.append(f"{shown}: {package[0]} {package[1]} is not among the packages that ship in package-lock.json")
    return found


def missing(folder: pathlib.Path, platform: str, inventory: dict[str, Any], found: Shipped) -> list[str]:
    """The parts that an installer needs to work alone."""
    windows = platform.startswith("windows-")
    parts = ["bin/llama-server.exe", "bin/tesseract.exe", "python_env/python.exe"] if windows else ["bin/llama-server", "bin/tesseract", "python_env/bin/python3"]
    lost = [part for part in parts if not (folder / part).is_file()]
    return lost + [item["name"] for item in inventory["pythonPackages"] if canonical(item["name"]) not in found.packages]
