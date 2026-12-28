"""What a built installer really holds. Nothing ships that docs/MANIFESTS.json and package-lock.json do not name.

Used by stage_bundle.py before anything is packed, and by scripts/audit_licenses.py --runtime on what was built.
It does not see a script or a text added to the folders of Python itself, of our code, or of a listed JavaScript package.
"""

from __future__ import annotations

import csv
import email
import pathlib
import re
from dataclasses import dataclass, field
from typing import Any

import node_runtime

# Copyleft, or a tool that Cocoon no longer uses, or one that installs packages, or what Python writes beside its files with
# the folder they are in: under any name in any folder.
NEVER = re.compile(r"__pycache__|.*\.pyc|goose.*|_?(py)?mupdf.*|fitz.*|pypdf([-.].*)?|certifi.*|pip([-.].*)?|setuptools.*|pkg_resources|_dbm.*", re.IGNORECASE)
PROGRAMS = re.compile(r"bin/(llama-server|tesseract(\.bin)?)(\.exe)?|python_env/(bin/python(3(\.\d+)?)?|pythonw?\.exe)")
_LIBRARY = re.compile(r"\.(dylib|dll|node|so(\.[\d.]+)?)$", re.IGNORECASE)
# The modules of Python and of its packages, which come with them.
_MODULE = re.compile(r"\.(cpython-3\d+[^.]*|abi3)\.so$|\.pyd$")

# The accounts of build machines: they name no one, and the parts that others built on such a machine hold them too.
_NO_ONE = ("", "root", "runner", "runneradmin")


def names_the_builder(content: bytes) -> bool:
    """Whether it holds the home folder, and so the name, of the person who builds."""
    home = pathlib.Path.home()
    written = {str(home), home.as_posix(), str(home).replace("\\", "\\\\")}
    return home.name not in _NO_ONE and any(one.encode() in content for one in written)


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


def _is_program(path: pathlib.Path, start: bytes) -> bool:
    """For Windows, macOS or Linux by its first bytes, or a script that does not say in its name what it is."""
    compiled = start[:2] == b"MZ" or start[:4] in (b"\x7fELF", b"\xcf\xfa\xed\xfe", b"\xca\xfe\xba\xbe")
    return compiled or path.suffix.lower() == ".exe" or (start[:2] == b"#!" and path.suffix not in (".py", ".js", ".mjs"))


def _of_packages(folder: pathlib.Path, known: dict[str, str]) -> set[pathlib.Path]:
    """Every file that the listed Python packages say they installed."""
    files = {site / "README.txt" for site in folder.rglob("site-packages")}  # Python's own.
    for record in folder.rglob("*.dist-info/RECORD"):
        if canonical(record.parent.name.removesuffix(".dist-info").rpartition("-")[0]) in known:
            files.update(record.parents[1] / row[0] for row in csv.reader(record.read_text(encoding="utf-8").splitlines()) if row)
    return files


def look(folder: pathlib.Path, inventory: dict[str, Any], repo_root: pathlib.Path) -> Shipped:
    """Opens the resources of an installer, or a bundled runtime alone (python_env, lib, bin)."""
    found = Shipped()
    known = {canonical(item["name"]): item["version"] for item in inventory["pythonPackages"]}
    of_packages = _of_packages(folder, known)
    npm = {(p.name, p.version) for p in node_runtime.runtime_packages(node_runtime.read_lock(repo_root))}
    for path in sorted(folder.rglob("*")):
        where = path.relative_to(folder).parts
        shown = "/".join(where)
        if NEVER.fullmatch(path.name) and not (len(where) > 1 and NEVER.fullmatch(where[-2])):
            found.faults.append(f"{shown} must not ship")
        if not path.is_file():
            continue
        with path.open("rb") as file:
            # A model is checked by its sum, and too large to be read here.
            content = file.read(4 if where[0] == "models" else -1)
        if names_the_builder(content):
            found.faults.append(f"{shown} holds the home folder of the person who builds")
        if "site-packages" in where and path not in of_packages:
            found.faults.append(f"{shown}: in no package that docs/MANIFESTS.json names")
        module = where[0] == "python_env" and _MODULE.search(path.name)
        if path.name == "METADATA" and where[-2].endswith(".dist-info"):
            meta = email.message_from_string(path.read_text(encoding="utf-8", errors="replace"))
            name = canonical(meta["Name"])
            found.packages[name] = meta["Version"]
            if known.get(name) != meta["Version"]:
                found.faults.append(f"{name} {meta['Version']} is not in pythonPackages")
        elif _LIBRARY.search(path.name) and not module:
            owner = next((owner for name, owner in _named_in(where, inventory) if _starts(path.name, name)), None)
            if owner:
                found.libraries.setdefault(owner, []).append(path)
            else:
                found.faults.append(f"{shown}: library that docs/MANIFESTS.json does not name")
        elif not module and (where[0] == "bin" or _is_program(path, content)) and not PROGRAMS.fullmatch(shown.lower()):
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
