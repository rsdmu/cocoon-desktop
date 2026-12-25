#!/usr/bin/env python3
"""Checks the licence of everything Cocoon ships. Exits 0 when all is right, 1 otherwise.

1. docs/MANIFESTS.json and manifests/models.v1.json: permissive licences, whole SHA-256 sums, licence texts present.
2. The JavaScript that ships, and the development packages (MIT-0 and data licences pass for those only).
3. The Python that ships: every pin of the three bundlers, every requirement of pyproject.toml and every
   import of our Python code must be in the inventory (`pythonPackages`), at the same version.
4. OFL-1.1 passes for font files only. The fonts and PDF files the interface bundles are checked too.
5. LGPL parts must be named one by one in ALLOWED_WEAK_COPYLEFT below and in `weakCopyleft`, with their source.
6. NOTICE and docs/sbom.cdx.json must be exactly what packaging/generate_notices.py writes.

`--runtime DIR` also opens a built runtime (python_env, lib, bin) and checks what is really inside.
What this cannot see: libraries compiled inside a package that its own licence file does not name.
"""

from __future__ import annotations

import argparse
import ast
import email
import hashlib
import json
import re
import sys
import tomllib
from pathlib import Path
from typing import Any

SHA256_RE = re.compile(r"[0-9a-fA-F]{64}")
REQUIRED_PLATFORMS = ("macos-arm64", "macos-x64", "windows-x64", "windows-arm64", "linux-x64", "linux-arm64")
FORBIDDEN_RE = re.compile(r"(?<![A-Z0-9])(AGPL|GPL|LGPL|MPL|EPL|EUPL|CDDL|SSPL|BUSL|CC-BY-NC|CC-BY-SA|PROPRIETARY|UNLICENSED|COMMERCIAL)(?![A-Z0-9])")
MODEL_LICENSES = frozenset({"APACHE-2.0", "MIT", "ISC", "BSD-2-CLAUSE", "BSD-3-CLAUSE"})
SHIPPED_LICENSES = MODEL_LICENSES | {"0BSD", "ZLIB", "PSF-2.0", "MIT-CMU", "CC0-1.0", "IJG", "LIBPNG-2.0", "LIBTIFF"}
STRICT_MANIFEST_PERMISSIVE = MODEL_LICENSES
DEV_LICENSES = SHIPPED_LICENSES | {"MIT-0", "BLUEOAK-1.0.0", "CC-BY-4.0", "PYTHON-2.0", "UNLICENSE"}
FONT_LICENSES = frozenset({"OFL-1.1"})
FONT_SUFFIXES = (".woff2", ".woff", ".ttf", ".otf")
# LGPL allowed in these components only: replaceable, unchanged, source named in NOTICE.
ALLOWED_WEAK_COPYLEFT = {"ffmpeg (in Electron)": "LGPL-2.1-or-later", "lxml": "LGPL-2.1-or-later"}
VENDOR_LICENSES = frozenset({"LicenseRef-Microsoft-Visual-Cpp-Runtime"})
# Copied as source files into python_runtime/, not installed by pip.
SOURCE_COPIES = {"excel-mcp-server": "excel_mcp"}
IMPORT_NAMES = {"docx": "python-docx", "pptx": "python-pptx", "PIL": "pillow"}
# Used only when the person installed it: never in the bundle.
OPTIONAL_IMPORTS = frozenset({"fastembed"})
OUR_MODULES = frozenset({"cocoon_adapters", "cocoon_policy", "excel_mcp"})
PDF_VIEWER = "packages/desktop/src/renderer/app/canvas/source/pdf.ts"
EXCLUDED_ALTERNATIVE_KEYWORDS = ("lookatmyquant",)


def _strip_outer_parens(expr: str) -> str:
    s = expr.strip()
    while s.startswith("(") and s.endswith(")"):
        depth = 0
        balanced = True
        for idx, ch in enumerate(s):
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth == 0 and idx != len(s) - 1:
                    balanced = False
                    break
        if balanced and depth == 0:
            s = s[1:-1].strip()
        else:
            break
    return s


def _split_top_level(expr: str, keyword: str) -> list[str]:
    """Split an SPDX expression on top-level `OR` or `AND` operators."""
    parts: list[str] = []
    depth = 0
    buf: list[str] = []
    tokens = re.split(r"(\s+|\(|\))", expr)
    for tok in tokens:
        if tok == "(":
            depth += 1
            buf.append(tok)
        elif tok == ")":
            depth = max(0, depth - 1)
            buf.append(tok)
        elif depth == 0 and tok.upper() == keyword:
            part = "".join(buf).strip()
            if part:
                parts.append(part)
            buf = []
        else:
            buf.append(tok)
    tail = "".join(buf).strip()
    if tail:
        parts.append(tail)
    return parts


def evaluate_spdx_expression(
    expr: str, *, allowlist: frozenset[str], allow_or_election: bool = True
) -> tuple[bool, str]:
    """Whether an SPDX expression is allowed, and why. With OR, one allowed branch is enough and is chosen."""
    cleaned = _strip_outer_parens(expr)
    if not cleaned:
        return False, "no licence"
    either = _split_top_level(cleaned, "OR")
    if len(either) > 1:
        results = [evaluate_spdx_expression(e, allowlist=allowlist, allow_or_election=allow_or_election) for e in either]
        chosen = next((note for ok, note in results if ok), None)
        if chosen and (allow_or_election or all(ok for ok, _ in results)):
            return True, f"electing {chosen}"
        return False, f"no allowed branch in {expr!r}"
    every = _split_top_level(cleaned, "AND")
    if len(every) > 1:
        for part in every:
            ok, note = evaluate_spdx_expression(part, allowlist=allowlist, allow_or_election=allow_or_election)
            if not ok:
                return False, note
        return True, cleaned
    found = FORBIDDEN_RE.search(cleaned.upper())
    if found:
        return False, f"forbidden licence {cleaned!r}"
    if cleaned.upper() in allowlist:
        return True, cleaned
    return False, f"licence {cleaned!r} is not in the allowed list"


def audit_models_catalog(repo_root: Path, violations: list[str], notes: list[str]) -> dict[str, int]:
    catalog_path = repo_root / "manifests" / "models.v1.json"
    if not catalog_path.is_file():
        violations.append(f"Missing required model catalog: {catalog_path}")
        return {"tiers": 0, "variants": 0, "files": 0, "pleShards": 0, "checkpoints": 0}

    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    catalog_blob = json.dumps(catalog).lower()
    for excluded_kw in EXCLUDED_ALTERNATIVE_KEYWORDS:
        if excluded_kw in catalog_blob:
            violations.append(
                f"Excluded alternative {excluded_kw!r} MUST NOT appear in manifests/models.v1.json."
            )

    compat = catalog.get("compatibility") or {}
    if compat.get("minLlamaCppBuild") != "b13171":
        violations.append(
            f"manifests/models.v1.json compatibility.minLlamaCppBuild must be 'b13171', "
            f"got {compat.get('minLlamaCppBuild')!r}."
        )
    supported_plats = set(compat.get("supportedPlatforms") or [])
    missing_plats = [p for p in REQUIRED_PLATFORMS if p not in supported_plats]
    if missing_plats:
        violations.append(
            f"manifests/models.v1.json compatibility.supportedPlatforms missing: {missing_plats}"
        )

    tiers = catalog.get("tiers") or {}
    variant_count = 0
    file_count = 0
    ple_count = 0

    for tier_id in ("small", "medium", "large"):
        tier = tiers.get(tier_id)
        if not isinstance(tier, dict):
            violations.append(f"manifests/models.v1.json missing required tier {tier_id!r}.")
            continue

        t_lic = str(tier.get("license", ""))
        ok, note = evaluate_spdx_expression(
            t_lic, allowlist=STRICT_MANIFEST_PERMISSIVE, allow_or_election=False
        )
        if not ok:
            violations.append(f"manifests/models.v1.json tier {tier_id!r} license violation: {note}")

        variants = tier.get("variants") or []
        if not variants:
            violations.append(f"manifests/models.v1.json tier {tier_id!r} has no variants.")
            continue

        default_vid = tier.get("defaultVariantId")
        variant_ids = [v.get("id") for v in variants if isinstance(v, dict)]
        if default_vid not in variant_ids:
            violations.append(
                f"manifests/models.v1.json tier {tier_id!r} defaultVariantId {default_vid!r} not in variants."
            )

        for variant in variants:
            variant_count += 1
            vid = str(variant.get("id") or "<unnamed>")
            v_lic = str(variant.get("license") or t_lic)
            ok, note = evaluate_spdx_expression(
                v_lic, allowlist=STRICT_MANIFEST_PERMISSIVE, allow_or_election=False
            )
            if not ok:
                violations.append(
                    f"manifests/models.v1.json variant {tier_id}/{vid} license violation: {note}"
                )

            files = variant.get("files") or []
            if not files:
                violations.append(f"manifests/models.v1.json variant {tier_id}/{vid} has empty files list.")
            for f_entry in files:
                file_count += 1
                fname = str(f_entry.get("filename") or "<unnamed>")
                role = str(f_entry.get("role") or "")
                if role == "ple_ssd":
                    ple_count += 1
                f_sha = str(f_entry.get("sha256", ""))
                if not SHA256_RE.fullmatch(f_sha):
                    violations.append(
                        f"manifests/models.v1.json {tier_id}/{vid}/{fname} invalid SHA-256: {f_sha!r}"
                    )
                size_b = f_entry.get("sizeBytes")
                if not isinstance(size_b, int) or size_b <= 0:
                    violations.append(
                        f"manifests/models.v1.json {tier_id}/{vid}/{fname} invalid sizeBytes: {size_b!r}"
                    )

    checkpoints = catalog.get("fineTunedCheckpoints") or []
    for cp in checkpoints:
        cp_id = str(cp.get("id") or "<unnamed>")
        cp_lic = str(cp.get("license", ""))
        ok, note = evaluate_spdx_expression(
            cp_lic, allowlist=STRICT_MANIFEST_PERMISSIVE, allow_or_election=False
        )
        if not ok:
            violations.append(f"manifests/models.v1.json checkpoint {cp_id!r} license violation: {note}")
        for f_entry in cp.get("files") or []:
            f_sha = str(f_entry.get("sha256", ""))
            if not SHA256_RE.fullmatch(f_sha):
                violations.append(
                    f"manifests/models.v1.json checkpoint {cp_id!r} file invalid SHA-256: {f_sha!r}"
                )

    # Cross-check defaults between docs/MANIFESTS.json and manifests/models.v1.json
    manifests_path = repo_root / "docs" / "MANIFESTS.json"
    if manifests_path.is_file():
        m_data = json.loads(manifests_path.read_text(encoding="utf-8"))
        doc_by_tier = {m["tier"]: m for m in (m_data.get("models") or []) if isinstance(m, dict) and "tier" in m}
        for tier_id in ("small", "medium", "large"):
            tier = tiers.get(tier_id) or {}
            doc_model = doc_by_tier.get(tier_id)
            if not doc_model or not tier:
                continue
            default_var = next(
                (v for v in (tier.get("variants") or []) if v.get("id") == tier.get("defaultVariantId")),
                None,
            )
            if default_var:
                primary = next((f for f in default_var.get("files") or [] if f.get("role") == "model"), None)
                if primary:
                    if doc_model.get("filename") != primary.get("filename") or str(doc_model.get("sha256", "")).lower() != str(primary.get("sha256", "")).lower():
                        violations.append(
                            f"Default model mismatch for tier {tier_id!r} between docs/MANIFESTS.json "
                            f"and manifests/models.v1.json."
                        )

    notes.append(
        f"manifests/models.v1.json: verified {len(tiers)} tiers, {variant_count} variants, "
        f"{file_count} files ({ple_count} lazy PLE SSD shards), {len(checkpoints)} fine-tuned checkpoints."
    )
    return {
        "tiers": len(tiers),
        "variants": variant_count,
        "files": file_count,
        "pleShards": ple_count,
        "checkpoints": len(checkpoints),
    }


def _check(label: str, licence: str, allowed: frozenset[str], violations: list[str]) -> None:
    ok, note = evaluate_spdx_expression(licence, allowlist=allowed)
    if not ok:
        violations.append(f"{label}: {note}")


def _check_sha(label: str, value: Any, violations: list[str]) -> None:
    if not SHA256_RE.fullmatch(str(value or "")):
        violations.append(f"{label}: SHA-256 is not valid")


def _check_component(name: str, licence: str, violations: list[str]) -> None:
    """A shipped component. Its one declared LGPL part, if any, is set aside; the rest must be permissive."""
    weak = ALLOWED_WEAK_COPYLEFT.get(name)
    parts = [part for part in _split_top_level(licence, "AND") if part != weak]
    if parts or not weak:
        _check(name, " AND ".join(parts), SHIPPED_LICENSES, violations)


def audit_manifest(root: Path, manifest: dict[str, Any], violations: list[str], notes: list[str]) -> None:
    _check("Cocoon", manifest.get("license", ""), MODEL_LICENSES, violations)
    llama = manifest["llamaCppRuntime"]
    _check("llama.cpp", llama["license"], SHIPPED_LICENSES, violations)
    for platform in REQUIRED_PLATFORMS:
        _check_sha(f"llama.cpp {platform}", (llama["platforms"].get(platform) or {}).get("sha256"), violations)
    for model in manifest["models"]:
        for item in (model, *(model.get("auxiliaryShards") or [])):
            _check(item["filename"], item.get("license", ""), MODEL_LICENSES, violations)
            _check_sha(item["filename"], item.get("sha256"), violations)
    listed = [*manifest["upstreamModules"], *manifest["pythonPackages"], *manifest["nativeLibraries"]]
    for item in listed:
        name = str(item.get("package") or item["name"])
        _check_component(name, item["license"], violations)
        text = item.get("text")
        if text and not (root / "packaging" / "licenses" / text).is_file():
            violations.append(f"{name}: licence text {text} is missing")
        if not text and item["license"] != "Apache-2.0" and "sharpyuv" not in name:
            violations.append(f"{name}: no licence text")
    declared = {item["component"]: item for item in manifest["weakCopyleft"]}
    if {name: item["license"] for name, item in declared.items()} != ALLOWED_WEAK_COPYLEFT:
        violations.append("weakCopyleft in docs/MANIFESTS.json and ALLOWED_WEAK_COPYLEFT differ")
    violations.extend(f"{name}: no source address" for name, item in declared.items() if "https://" not in item.get("source", ""))
    violations.extend(
        f"{item['name']}: vendor licence not known" for item in manifest["vendorRedistributables"] if item["license"] not in VENDOR_LICENSES
    )
    unresolved = json.dumps(manifest["unresolvedAlternatives"]).lower()
    shipped = json.dumps({key: value for key, value in manifest.items() if key != "unresolvedAlternatives"}).lower()
    for word in EXCLUDED_ALTERNATIVE_KEYWORDS:
        if word in shipped or word not in unresolved:
            violations.append(f"{word} must appear under unresolvedAlternatives only")
    notes.append(f"docs/MANIFESTS.json: {len(manifest['models'])} models, {len(listed)} components, {len(declared)} LGPL parts named with their source")


def audit_fonts(root: Path, manifest: dict[str, Any], violations: list[str], notes: list[str]) -> None:
    known = {font["file"]: font for font in manifest["fonts"]}
    seen = 0
    for folder in ("packages/website/fonts", "packages/desktop/src/renderer/public/fonts"):
        for path in sorted((root / folder).iterdir()):
            if path.suffix not in FONT_SUFFIXES:
                continue
            seen += 1
            font = known.get(path.name)
            if font is None:
                violations.append(f"{folder}/{path.name}: font not in docs/MANIFESTS.json")
                continue
            _check(path.name, font["license"], FONT_LICENSES, violations)
            if hashlib.sha256(path.read_bytes()).hexdigest() != font["sha256"]:
                violations.append(f"{folder}/{path.name}: SHA-256 differs from docs/MANIFESTS.json")
            text = path.with_name(font["licenseFile"])
            if not text.is_file() or "SIL OPEN FONT LICENSE Version 1.1" not in text.read_text(encoding="utf-8"):
                violations.append(f"{folder}/{path.name}: its OFL text is not beside it")
    viewer = root / PDF_VIEWER
    if viewer.is_file() and re.search(r"standard_fonts/(\*(?!\.pfb\")|[^\"']*(ttf|Liberation))", viewer.read_text(encoding="utf-8")):
        violations.append(f"{PDF_VIEWER}: bundles LiberationSans*.ttf from pdfjs-dist, which is under GPL-2.0 with exceptions")
    notes.append(f"Fonts: {seen} files checked")


def audit_package_lock(root: Path, violations: list[str], notes: list[str]) -> None:
    sys.path.insert(0, str(root / "packaging"))
    import node_runtime

    lock = node_runtime.read_lock(root)
    shipped = {p.lock_path: p for p in node_runtime.runtime_packages(lock) if not p.ours}
    for path, package in shipped.items():
        _check(f"npm {package.name}", package.license, SHIPPED_LICENSES, violations)
    others = 0
    for path, meta in lock.items():
        if not path or meta.get("link") or path.startswith("packages/") and "node_modules" not in path or path in shipped:
            continue
        others += 1
        _check(f"npm {path} (development)", str(meta.get("license") or ""), DEV_LICENSES, violations)
    notes.append(f"package-lock.json: {len(shipped)} packages ship, {others} are for development")


def _canonical(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def _pins(path: Path) -> list[str]:
    for node in ast.parse(path.read_text(encoding="utf-8")).body:
        targets = node.targets if isinstance(node, ast.Assign) else [node.target] if isinstance(node, ast.AnnAssign) else []
        if any(isinstance(t, ast.Name) and t.id == "REQUIRED_PYTHON_PACKAGES" for t in targets):
            return list(ast.literal_eval(node.value))
    return []


def _imports(root: Path) -> set[str]:
    names: set[str] = set()
    for folder in ("packages/adapters/office_python", "packages/policy"):
        for path in (root / folder).rglob("*.py"):
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
                if isinstance(node, ast.Import):
                    names.update(alias.name.split(".")[0] for alias in node.names)
                elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
                    names.add(node.module.split(".")[0])
    return names - set(sys.stdlib_module_names) - OUR_MODULES - OPTIONAL_IMPORTS


def audit_python(root: Path, manifest: dict[str, Any], violations: list[str], notes: list[str]) -> None:
    known = {_canonical(p["name"]): p["version"] for p in manifest["pythonPackages"]}
    pins = 0
    for system in ("macos", "linux", "windows"):
        source = f"packaging/bundle_runtimes_{system}.py"
        found = _pins(root / source)
        if not found:
            violations.append(f"{source}: REQUIRED_PYTHON_PACKAGES was not found")
        for pin in found:
            pins += 1
            name, _, version = pin.partition("==")
            if known.get(_canonical(name)) != version:
                why = "is copied as source, pip would add packages nobody listed" if _canonical(name) in SOURCE_COPIES else "is not in pythonPackages at this version"
                violations.append(f"{source}: {pin} {why}")
    project = tomllib.loads((root / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    for requirement in project["dependencies"]:
        name = _canonical(re.match(r"[A-Za-z0-9._-]+", requirement).group())
        if name not in known and name not in SOURCE_COPIES:
            violations.append(f"pyproject.toml: {name} is not in pythonPackages")
    imports = _imports(root)
    for module in sorted(imports):
        if _canonical(IMPORT_NAMES.get(module, module)) not in known:
            violations.append(f"Our Python code imports {module}, which is not in pythonPackages")
    notes.append(f"Python: {pins} pins and {len(imports)} imported packages match an inventory of {len(known)}")


def _declared_licence(meta: Any) -> str:
    classifiers = [c for c in meta.get_all("Classifier", []) if c.startswith("License ::")]
    return " ".join([meta["License-Expression"] or "", (meta["License"] or "")[:200], *classifiers])


def audit_runtime(folder: Path, manifest: dict[str, Any], violations: list[str], notes: list[str]) -> None:
    """What a built runtime really holds: installed Python packages, vendored ones, shared libraries."""
    known = {_canonical(p["name"]): p["version"] for p in manifest["pythonPackages"]}
    packages = sorted(folder.rglob("*.dist-info/METADATA"))
    for path in packages:
        meta = email.message_from_string(path.read_text(encoding="utf-8", errors="replace"))
        name = _canonical(meta["Name"])
        if known.get(name) != meta["Version"]:
            violations.append(f"Runtime: {name} {meta['Version']} is not in pythonPackages")
        licence = _declared_licence(meta).upper()
        if FORBIDDEN_RE.search(licence) or "GENERAL PUBLIC LICENSE" in licence or "AFFERO" in licence:
            violations.append(f"Runtime: {name} declares {licence.strip()[:100]!r}")
    violations.extend(f"Runtime: {path.relative_to(folder)} is under MPL-2.0" for path in folder.rglob("certifi") if path.is_dir())
    allowed = [lib["file"] for lib in manifest["nativeLibraries"]] + manifest["llamaCppRuntime"]["libraries"]
    allowed += [file.lower() for item in manifest["vendorRedistributables"] for file in item["files"]]
    libraries = [p for name in ("lib", "bin") for p in sorted((folder / name).glob("*")) if re.search(r"\.(dylib|dll|so)(\.|$)", p.name)]
    for path in libraries:
        if not path.name.lower().startswith(tuple(allowed)):
            violations.append(f"Runtime: library {path.name} is not in nativeLibraries")
    if not packages and not libraries:
        violations.append(f"Runtime: nothing to check in {folder}")
    notes.append(f"Runtime {folder}: {len(packages)} Python packages and {len(libraries)} libraries opened")


def audit_generated(root: Path, violations: list[str], notes: list[str]) -> None:
    import generate_notices

    licence = (root / "LICENSE").read_text(encoding="utf-8")
    if "Apache License" not in licence or "END OF TERMS AND CONDITIONS" not in licence:
        violations.append("LICENSE is not the whole Apache License 2.0")
    if "Block, Inc." in licence:
        violations.append("LICENSE names another project's owner")
    for name, text in generate_notices.build_all(root).items():
        path = root / name
        if not path.is_file() or path.read_text(encoding="utf-8") != text:
            violations.append(f"{name} is out of date: run npm run notices:generate")
    notes.append("LICENSE is whole; NOTICE and docs/sbom.cdx.json match their sources")


def run_audit(root: Path, runtime: Path | None = None) -> dict[str, Any]:
    violations: list[str] = []
    notes: list[str] = []
    manifest = json.loads((root / "docs" / "MANIFESTS.json").read_text(encoding="utf-8"))
    audit_manifest(root, manifest, violations, notes)
    audit_models_catalog(root, violations, notes)
    audit_fonts(root, manifest, violations, notes)
    audit_package_lock(root, violations, notes)
    audit_python(root, manifest, violations, notes)
    if runtime:
        audit_runtime(runtime, manifest, violations, notes)
    audit_generated(root, violations, notes)
    return {"notes": notes, "violations": violations, "ok": not violations}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Checks the licence of everything Cocoon ships")
    parser.add_argument("--repo-root", type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument("--runtime", type=Path, help="A built runtime folder to open (python_env, lib, bin)")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    report = run_audit(args.repo_root.resolve(), args.runtime)
    if args.json:
        print(json.dumps(report, indent=2))
        return 0 if report["ok"] else 1
    for note in report["notes"]:
        print(f"  [checked] {note}")
    for violation in report["violations"]:
        print(f"  [VIOLATION] {violation}", file=sys.stderr)
    print("PASS" if report["ok"] else f"FAIL: {len(report['violations'])} violation(s)")
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
