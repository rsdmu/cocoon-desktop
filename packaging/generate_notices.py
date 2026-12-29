#!/usr/bin/env python3
"""Writes NOTICE (credits, then every licence text) and docs/sbom.cdx.json (CycloneDX 1.5), for all systems.
An installer carries its own, made from what is in it: `for_installer`, called by stage_bundle.py.

Sources: docs/MANIFESTS.json, manifests/*.json, package-lock.json, packaging/licenses/*.
The same sources always give the same files, so scripts/audit_licenses.py can tell when one is stale.
"""

from __future__ import annotations

import base64
import hashlib
import json
import pathlib
import re
import sys
import uuid
from typing import Any

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import node_runtime  # noqa: E402
from what_ships import Shipped  # noqa: E402

RULE = "=" * 72
_SIMPLE_ID = re.compile(r"[A-Za-z0-9.+-]+")


def licenses_dir(repo_root: pathlib.Path) -> pathlib.Path:
    return repo_root / "packaging" / "licenses"


def npm_packages(repo_root: pathlib.Path) -> list[dict[str, Any]]:
    """The JavaScript that ships, from package-lock.json."""
    lock = node_runtime.read_lock(repo_root)
    found = []
    for package in node_runtime.runtime_packages(lock):
        if package.ours:
            continue
        slug = re.sub(r"[^a-z0-9.]+", "-", package.name.lower()).strip("-")
        text = f"npm-{slug}.txt"
        found.append(
            {
                "name": package.name,
                "version": package.version,
                "license": package.license,
                "integrity": str(lock[package.lock_path].get("integrity", "")),
                "text": text if (licenses_dir(repo_root) / text).is_file() else None,
            }
        )
    return found


def engine_parts(repo_root: pathlib.Path, manifest: dict[str, Any]) -> list[dict[str, Any]]:
    """What others wrote inside llama.cpp on these systems, by licence text. engine_parts.py writes this list."""
    here = manifest["llamaCppRuntime"]["platforms"].keys()
    groups = json.loads((licenses_dir(repo_root) / "llama.cpp-parts.json").read_text(encoding="utf-8"))["groups"]
    return [{**group, "parts": [part for part in group["parts"] if here & set(part.get("platforms", here))]} for group in groups]


def _section(title: str) -> list[str]:
    return [RULE, title, RULE]


def _model_lines(manifest: dict[str, Any], catalog: dict[str, Any]) -> list[str]:
    terms = {m["baseModel"]: m["additionalTerms"] for m in manifest["models"] if m.get("additionalTerms")}
    lines = _section("MODELS")
    for tier in catalog["tiers"].values():
        lines.append(f"- {tier['baseModel']} — {tier['license']}")
        lines.append(f"  Source: https://huggingface.co/{tier['baseModel']}")
        repos = dict.fromkeys(f"{v['repo']} @ {v['revision']}" for v in tier["variants"])
        lines.extend(f"  Converted files, unchanged by Cocoon: https://huggingface.co/{repo}" for repo in repos)
        if tier.get("credit"):
            lines.append(f"  {tier['credit']}")
        extra = terms.get(tier["baseModel"])
        if extra:
            lines.append(f"  Also under: {extra['name']} ({extra['dated']}), {extra['url']}")
            lines.append(f"  {extra['note']}")
        lines.append("")
    return lines


def _component_lines(manifest: dict[str, Any]) -> list[str]:
    llama = manifest["llamaCppRuntime"]
    lines = _section("PROGRAMS AND FILES")
    lines += [
        f"- {llama['name']} {llama['release']} — {llama['license']}",
        f"  {llama['copyright']}",
        f"  Source: {llama['upstreamRepo']}/releases/tag/{llama['release']}",
        "",
    ]
    for item in manifest["upstreamModules"]:
        lines += [f"- {item['id']}: {item['package']} {item['version']} — {item['license']}", f"  {item['copyright']}"]
        lines += [f"  {item['role']} ({item['integration']})", ""]
    lines += _section("FONTS (SIL OPEN FONT LICENSE 1.1, FULL TEXT ALSO BESIDE EACH FONT)")
    for font in manifest["fonts"]:
        lines += [f"- {font['name']} ({font['file']}) — {font['license']}, no reserved font name", f"  {font['copyright']}", ""]
    return lines


def _library_lines(repo_root: pathlib.Path, manifest: dict[str, Any], npm: list[dict[str, Any]]) -> list[str]:
    lines = _section("INSIDE LLAMA.CPP AND THE PAGE THAT COMES WITH IT (COCOON NEVER OPENS THIS PAGE)")
    inside = [part for group in engine_parts(repo_root, manifest) for part in group["parts"]]
    lines += [f"- {p['name']} {p['version']} — {p['license']}{'. ' if p['copyright'] else ''}{p['copyright']}" for p in inside]
    lines += ["", *_section("JAVASCRIPT PACKAGES")]
    lines += [f"- {p['name']} {p['version']} — {p['license']}" for p in npm]
    lines += ["", *_section("PYTHON PACKAGES")]
    lines += [f"- {p['name']} {p['version']} — {p['license']}" for p in manifest["pythonPackages"]]
    lines += ["", *_section("LIBRARIES INSIDE PYTHON AND ITS PACKAGES")]
    lines += [f"- {lib['name']} — {lib['license']}" for lib in manifest["pythonLibraries"]]
    lines += [f"- {', '.join(p['libraries'])}: inside {p['name']}, whose text below holds their licences" for p in manifest["pythonPackages"] if p.get("libraries")]
    lines += ["", *_section("LIBRARIES INSIDE TESSERACT, OR BESIDE THE ENGINE")]
    lines += [f"- {lib['name']} — {lib['license']}" for lib in manifest["nativeLibraries"]]
    if manifest["installerParts"]:
        lines += ["", *_section("INSIDE THE WINDOWS INSTALLER AND UNINSTALLER")]
        lines += [f"- {p['name']} {p['version']} — {p['license']}. {p['copyright']}. {p['source']}" for p in manifest["installerParts"]]
    lines += ["", *_section("LGPL AND MPL PARTS: THEIR SOURCE CODE")]
    for item in manifest["weakCopyleft"]:
        lines += [f"- {item['component']} — {item['license']}", f"  Source: {item['source']}", f"  {item['why']}", ""]
    lines += _section("FROM MICROSOFT")
    for item in manifest["vendorRedistributables"]:
        lines += [f"- {item['name']} (Windows only: {', '.join(item['files'])})", f"  {item['copyright']}. Terms: {item['terms']}", ""]
    for item in manifest["loadedFromVendor"]:
        lines += [f"- {item['name']}, loaded by {item['loadedBy']}: {item['url']}", f"  {item['copyright']}. {item['reason']}", ""]
    return lines


def _text_lines(repo_root: pathlib.Path, manifest: dict[str, Any], npm: list[dict[str, Any]]) -> list[str]:
    """Each licence text once, under the names of everything it covers. Apache-2.0 itself is in LICENSE."""
    covered: dict[str, list[str]] = {}

    def cover(name: str, path: pathlib.Path) -> None:
        covered.setdefault(path.read_text(encoding="utf-8").strip(), []).append(name)

    folder = licenses_dir(repo_root)
    cover("llama.cpp", folder / "llama.cpp.txt")
    for group in engine_parts(repo_root, manifest):
        if group["text"]:
            covered[group["text"]] = [part["name"] for part in group["parts"]]
    for item in [*manifest["upstreamModules"], *manifest["nativeLibraries"], *manifest["pythonLibraries"], *manifest["installerParts"], *npm]:
        if item.get("text"):
            cover(str(item.get("package") or item["name"]), folder / item["text"])
    for item in manifest["pythonPackages"]:
        cover(item["name"], folder / item["text"])
    cover("libiconv (in lxml)", folder / "LGPL-2.1.txt")
    for font in manifest["fonts"]:
        cover(font["name"], repo_root / "packages/desktop/src/renderer/public/fonts" / font["licenseFile"])
    lines = _section("LICENCE TEXTS (THE APACHE LICENSE 2.0 IS IN THE FILE LICENSE)")
    for text, names in covered.items():
        lines += ["", f"--- {', '.join(dict.fromkeys(names))} ---", "", text]
    return lines


def build_notice(repo_root: pathlib.Path, manifest: dict[str, Any], catalog: dict[str, Any]) -> str:
    npm = npm_packages(repo_root)
    lines = [
        "Cocoon",
        "Copyright 2026 Cocoon Contributors",
        "",
        "Licensed under the Apache License, Version 2.0. The full text is in the file LICENSE.",
        "Cocoon contains or downloads the works below. Each stays under its own licence.",
        "",
        *_model_lines(manifest, catalog),
        *_component_lines(manifest),
        *_library_lines(repo_root, manifest, npm),
        *_text_lines(repo_root, manifest, npm),
    ]
    return "\n".join(lines) + "\n"


def _licences(expression: str) -> list[dict[str, Any]]:
    if expression.startswith("LicenseRef-"):
        return [{"license": {"name": expression}}]
    if _SIMPLE_ID.fullmatch(expression):
        return [{"license": {"id": expression}}]
    return [{"expression": expression}]


def _component(kind: str, name: str, version: str, licence: str, **more: Any) -> dict[str, Any]:
    entry = {"type": kind, "name": name, "version": version, "licenses": _licences(licence)}
    properties = more.pop("properties", {})
    entry.update({key: value for key, value in more.items() if value})
    if properties:
        entry["properties"] = [{"name": f"cocoon:{key}", "value": str(value)} for key, value in properties.items()]
    return entry


def _sha256(value: str) -> list[dict[str, str]]:
    return [{"alg": "SHA-256", "content": value.lower()}]


def _npm_component(package: dict[str, Any]) -> dict[str, Any]:
    algorithm, _, digest = package["integrity"].partition("-")
    hashes = [{"alg": "SHA-512", "content": base64.b64decode(digest).hex()}] if algorithm == "sha512" else []
    purl = f"pkg:npm/{package['name'].replace('@', '%40')}@{package['version']}"
    return _component("library", package["name"], package["version"], package["license"], purl=purl, hashes=hashes)


def _model_components(catalog: dict[str, Any]) -> list[dict[str, Any]]:
    found: dict[str, dict[str, Any]] = {}
    for tier_id, tier in catalog["tiers"].items():
        for variant in tier["variants"]:
            for item in variant["files"]:
                found.setdefault(
                    f"{item['filename']}:{item['sha256'].lower()}",
                    _component(
                        "machine-learning-model", item["filename"], variant["revision"][:12], tier["license"],
                        hashes=_sha256(item["sha256"]),
                        properties={"tier": tier_id, "variant": variant["id"], "role": item["role"],
                                    "repo": variant["repo"], "size_bytes": item["sizeBytes"]},
                    ),
                )
    return list(found.values())


def _listed_components(manifest: dict[str, Any], sums: dict[str, dict[str, str]]) -> list[dict[str, Any]]:
    def files(item: dict[str, Any]) -> dict[str, str]:
        return {f"sha256 of {file}": value for file, value in sums.get(item["name"], {}).items()}

    llama = manifest["llamaCppRuntime"]
    components = [
        _component("application", spec["archive"], llama["release"], llama["license"], copyright=llama["copyright"],
                   hashes=_sha256(spec["sha256"]), properties={"component": "llama.cpp", "platform": platform, **files(llama)})
        for platform, spec in llama["platforms"].items()
    ]
    components += [
        _component("library", item["package"], item["version"], item["license"], copyright=item["copyright"],
                   properties={"role": item["role"], "integration": item["integration"]})
        for item in manifest["upstreamModules"]
    ]
    components += [
        _component("library", p["name"], p["version"], p["license"], purl=f"pkg:pypi/{p['name']}@{p['version']}",
                   properties={**({"contains": ", ".join(p["libraries"])} if p.get("libraries") else {}), **files(p)})
        for p in manifest["pythonPackages"]
    ]
    components += [
        _component("library", lib["name"], lib.get("version", "as built"), lib["license"], properties={"component": place, **files(lib)})
        for place, key in (("inside Tesseract, or beside the engine", "nativeLibraries"), ("inside Python", "pythonLibraries"))
        for lib in manifest[key]
    ]
    components += [
        _component("library", item["name"], item["version"], item["license"], copyright=item["copyright"],
                   properties={"component": "inside the Windows installer and uninstaller", "source": item["source"]})
        for item in manifest["installerParts"]
    ]
    components += [
        _component("library", item["name"], "as shipped by Microsoft", item["license"], copyright=item["copyright"],
                   properties={"component": "vendor redistributable", **files(item)})
        for item in manifest["vendorRedistributables"]
    ]
    components += [
        _component("file", font["file"], "variable", font["license"], copyright=font["copyright"],
                   hashes=_sha256(font["sha256"]), properties={"component": "font"})
        for font in manifest["fonts"]
    ]
    return components


def build_cyclonedx_sbom(
    repo_root: pathlib.Path, manifest: dict[str, Any], catalog: dict[str, Any], sums: dict[str, dict[str, str]] | None = None
) -> dict[str, Any]:
    """`sums`: the files that were found of each component, with their SHA-256."""
    components = _listed_components(manifest, sums or {})
    components += [
        _component("library", part["name"], part["version"], part["license"], copyright=part["copyright"],
                   properties={"component": "inside llama.cpp or its own page, which Cocoon never opens"})
        for group in engine_parts(repo_root, manifest) for part in group["parts"]
    ]
    components += [_npm_component(package) for package in npm_packages(repo_root)]
    components += _model_components(catalog)
    body = json.dumps(components, sort_keys=True)
    root = _component("application", manifest["project"], manifest["version"], manifest["license"])
    return {
        "bomFormat": "CycloneDX",
        "specVersion": "1.5",
        "serialNumber": f"urn:uuid:{uuid.uuid5(uuid.NAMESPACE_URL, body)}",
        "version": 1,
        "metadata": {"timestamp": f"{manifest['generatedDate']}T00:00:00Z", "component": root},
        "components": components,
    }


def read_catalog(repo_root: pathlib.Path) -> dict[str, Any]:
    """Every model that Cocoon downloads: those of the assistant, and beside them the one of the voice and the one that tells voices apart."""
    catalog, voice = (json.loads((repo_root / "manifests" / name).read_text(encoding="utf-8")) for name in ("models.v1.json", "voice.v1.json"))
    speakers = voice.pop("speakers")
    for tier_id, model in (("voice", voice), ("speakers", speakers)):
        catalog["tiers"][tier_id] = {**model, "defaultVariantId": model["id"], "variants": [model]}
    return catalog


def build_all(repo_root: pathlib.Path) -> dict[str, str]:
    """The two files, by path in the repository."""
    manifest = json.loads((repo_root / "docs" / "MANIFESTS.json").read_text(encoding="utf-8"))
    catalog = read_catalog(repo_root)
    sbom = build_cyclonedx_sbom(repo_root, manifest, catalog)
    return {
        "NOTICE": build_notice(repo_root, manifest, catalog),
        "docs/sbom.cdx.json": json.dumps(sbom, indent=2, ensure_ascii=False) + "\n",
    }


def for_installer(
    repo_root: pathlib.Path, folder: pathlib.Path, platform: str, shipped: Shipped, python: str | None = None
) -> dict[str, str]:
    """NOTICE, the list of parts and the inventory of one installer: its system, and the files that are in it. `python`: the version it carries."""
    manifest = json.loads((repo_root / "docs" / "MANIFESTS.json").read_text(encoding="utf-8"))
    catalog = read_catalog(repo_root)
    engine = manifest["llamaCppRuntime"]
    engine["platforms"] = {platform: engine["platforms"][platform]}
    # Tesseract has its parts inside: no file of theirs is to be seen.
    reads = any((folder / "bin" / name).is_file() for name in ("tesseract", "tesseract.exe"))
    for key in ("nativeLibraries", "pythonLibraries", "vendorRedistributables", "installerParts", "weakCopyleft"):
        manifest[key] = [item for item in manifest[key] if platform in item.get("platforms", [platform])]
    for key in ("nativeLibraries", "vendorRedistributables"):
        manifest[key] = [item for item in manifest[key] if item["name"] in shipped.libraries or (reads and "port" in item)]
    for item in manifest["upstreamModules"]:
        if python and item["id"] == "python":
            item["version"] = python
    sums = {
        name: {path.relative_to(folder).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest() for path in paths}
        for name, paths in shipped.libraries.items()
    }
    # No model is in it: NOTICE credits those that Cocoon downloads later.
    sbom = build_cyclonedx_sbom(repo_root, manifest, {"tiers": {}}, sums)
    return {
        "NOTICE": build_notice(repo_root, manifest, catalog),
        "MANIFESTS.json": json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
        "sbom.cdx.json": json.dumps(sbom, indent=2, ensure_ascii=False) + "\n",
    }


def main() -> int:
    repo_root = pathlib.Path(__file__).resolve().parent.parent
    for name, text in build_all(repo_root).items():
        (repo_root / name).write_text(text, encoding="utf-8")
        print(f"Generated {name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
