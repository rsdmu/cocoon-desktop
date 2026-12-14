#!/usr/bin/env python3
"""Cocoon open-source license, provenance, SHA-256, and attribution audit script.

Verifies:
1. docs/MANIFESTS.json, manifests/models.v1.json, and docs/sbom.cdx.json use exclusively
   permissive open-source licenses (Apache-2.0, MIT, BSD, ISC) for default models,
   precision variants, PLE SSD shards, runtimes, and upstream modules, with ZERO
   GPL/AGPL/LGPL/CC-BY-NC/Proprietary entries.
2. All default models, variants, PLE shards, Goose release binaries, and all 6 pinned
   llama.cpp b13171 runtime archives carry valid 64-char SHA-256 hashes, and
   LookAtMyQuant appears ONLY under unresolvedAlternatives (never in defaults or SBOM).
3. package-lock.json runtime (and dev) dependencies contain zero copyleft (GPL/AGPL)
   or non-commercial (CC-BY-NC) obligations (properly resolving SPDX OR dual licenses).
4. LICENSE and NOTICE exist and attribute Nanbeige4.3-3B, Inkling-2-Mini, Qwen4-35B-A3B,
   Goose, llama.cpp b13171, safe-docx, excel-mcp-server, python-pptx, tesseract, and
   tessdata_fast.

Exits 0 on clean pass, 1 on any policy violation.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

SHA256_RE = re.compile(r"^[0-9a-fA-F]{64}$")

REQUIRED_PLATFORMS = (
    "macos-arm64",
    "macos-x64",
    "windows-x64",
    "windows-arm64",
    "linux-x64",
    "linux-arm64",
)

FORBIDDEN_LICENSE_TOKENS = (
    "AGPL",
    "GPL",
    "LGPL",
    "CC-BY-NC",
    "PROPRIETARY",
    "UNLICENSED",
    "COMMERCIAL",
)

PERMISSIVE_SPDX_BASE = frozenset(
    {
        "APACHE-2.0",
        "MIT",
        "ISC",
        "BSD",
        "BSD-2-CLAUSE",
        "BSD-3-CLAUSE",
        "0BSD",
        "ZLIB",
        "CC0-1.0",
        "BLUEOAK-1.0.0",
        "CC-BY-4.0",
        "UNLICENSE",
        "PYTHON-2.0",
        "PSF-2.0",
    }
)

STRICT_MANIFEST_PERMISSIVE = frozenset(
    {
        "APACHE-2.0",
        "MIT",
        "ISC",
        "BSD",
        "BSD-2-CLAUSE",
        "BSD-3-CLAUSE",
    }
)

EXCLUDED_ALTERNATIVE_KEYWORDS = ("lookatmyquant",)

REQUIRED_NOTICE_TERMS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("Nanbeige4.3-3B (Apache-2.0)", re.compile(r"Nanbeige4\.3-3B[^\n]*[\s\S]{0,240}Apache-2\.0", re.IGNORECASE)),
    ("Inkling-2-Mini (Apache-2.0)", re.compile(r"Inkling-2-Mini[^\n]*[\s\S]{0,240}Apache-2\.0", re.IGNORECASE)),
    ("Qwen4-35B-A3B (Apache-2.0)", re.compile(r"Qwen4-35B-A3B[^\n]*[\s\S]{0,240}Apache-2\.0", re.IGNORECASE)),
    ("Goose", re.compile(r"\bGoose\b", re.IGNORECASE)),
    ("llama.cpp b13171", re.compile(r"llama\.cpp[^\n]*b13171", re.IGNORECASE)),
    ("safe-docx", re.compile(r"safe-docx", re.IGNORECASE)),
    ("excel-mcp-server", re.compile(r"excel-mcp-server", re.IGNORECASE)),
    ("python-pptx", re.compile(r"python-pptx", re.IGNORECASE)),
    ("tesseract", re.compile(r"\btesseract\b", re.IGNORECASE)),
    ("tessdata_fast", re.compile(r"tessdata_fast", re.IGNORECASE)),
)


def _has_forbidden_token(text: str) -> str | None:
    upper = text.upper()
    for token in FORBIDDEN_LICENSE_TOKENS:
        if re.search(rf"(?<![A-Z0-9]){re.escape(token)}(?![A-Z0-9])", upper):
            return token
    return None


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
    expr: str,
    *,
    allowlist: frozenset[str],
    allow_or_election: bool = True,
) -> tuple[bool, str]:
    """Evaluate an SPDX license expression against an allowlist."""
    cleaned = _strip_outer_parens(expr)
    if not cleaned:
        return False, "empty license expression"

    if not allow_or_election:
        bad = _has_forbidden_token(cleaned)
        if bad:
            return False, f"forbidden license token {bad!r} in {expr!r}"

    or_parts = _split_top_level(cleaned, "OR")
    if len(or_parts) > 1:
        elected: list[str] = []
        for branch in or_parts:
            ok, note = evaluate_spdx_expression(
                branch, allowlist=allowlist, allow_or_election=allow_or_election
            )
            if ok:
                elected.append(note)
        if elected and allow_or_election:
            return True, f"electing {elected[0]}"
        return False, f"no permissive branch in OR expression {expr!r}"

    and_parts = _split_top_level(cleaned, "AND")
    if len(and_parts) > 1:
        notes: list[str] = []
        for branch in and_parts:
            ok, note = evaluate_spdx_expression(
                branch, allowlist=allowlist, allow_or_election=allow_or_election
            )
            if not ok:
                return False, f"non-permissive AND clause {branch!r} ({note})"
            notes.append(note)
        return True, " AND ".join(notes)

    if "/" in cleaned:
        slash_parts = [p.strip() for p in cleaned.split("/") if p.strip()]
        if len(slash_parts) > 1:
            results = [
                evaluate_spdx_expression(p, allowlist=allowlist, allow_or_election=allow_or_election)
                for p in slash_parts
            ]
            if not allow_or_election and all(ok for ok, _ in results):
                return True, " / ".join(n for _, n in results)
            if allow_or_election and any(ok for ok, _ in results):
                first = next(n for ok, n in results if ok)
                return True, f"electing {first}"
            return False, f"non-permissive dual license {expr!r}"

    bad = _has_forbidden_token(cleaned)
    if bad:
        return False, f"forbidden license {bad!r} ({cleaned})"
    normalized = cleaned.upper()
    if normalized in allowlist:
        return True, cleaned
    return False, f"license {cleaned!r} is not in permissive allowlist"


def audit_manifests(repo_root: Path, violations: list[str], notes: list[str]) -> dict[str, int]:
    manifests_path = repo_root / "docs" / "MANIFESTS.json"
    if not manifests_path.is_file():
        violations.append(f"Missing required manifest file: {manifests_path}")
        return {
            "models": 0,
            "auxiliaryShards": 0,
            "releaseBinaries": 0,
            "llamaRuntimes": 0,
            "upstreamModules": 0,
            "unresolvedAlternatives": 0,
        }

    data = json.loads(manifests_path.read_text(encoding="utf-8"))

    # Project root license
    root_lic = str(data.get("license", ""))
    ok, note = evaluate_spdx_expression(
        root_lic, allowlist=STRICT_MANIFEST_PERMISSIVE, allow_or_election=False
    )
    if not ok:
        violations.append(f"MANIFESTS.json project license violation: {note}")

    # Foundation + Goose release binaries
    foundation = data.get("foundation") or {}
    foundation_blob = json.dumps(foundation).lower()
    for excluded_kw in EXCLUDED_ALTERNATIVE_KEYWORDS:
        if excluded_kw in foundation_blob:
            violations.append(
                f"Excluded alternative {excluded_kw!r} MUST NOT appear in MANIFESTS.json foundation."
            )
    f_lic = str(foundation.get("license", ""))
    ok, note = evaluate_spdx_expression(
        f_lic, allowlist=STRICT_MANIFEST_PERMISSIVE, allow_or_election=False
    )
    if not ok:
        violations.append(f"MANIFESTS.json foundation license violation: {note}")

    release_binaries = foundation.get("releaseBinaries") or {}
    if not release_binaries:
        violations.append("MANIFESTS.json foundation.releaseBinaries is empty.")
    for platform_key, info in release_binaries.items():
        sha = str((info or {}).get("sha256", ""))
        if not SHA256_RE.fullmatch(sha):
            violations.append(
                f"MANIFESTS.json foundation.releaseBinaries[{platform_key!r}] invalid SHA-256: {sha!r}"
            )

    # Pinned llama.cpp b13171 runtimes (all 6 platforms)
    llama_rt = data.get("llamaCppRuntime") or {}
    llama_platforms = llama_rt.get("platforms") or {}
    if llama_rt.get("release") != "b13171":
        violations.append(
            f"MANIFESTS.json llamaCppRuntime.release must be 'b13171', got {llama_rt.get('release')!r}"
        )
    ok, note = evaluate_spdx_expression(
        str(llama_rt.get("license", "")), allowlist=STRICT_MANIFEST_PERMISSIVE, allow_or_election=False
    )
    if not ok:
        violations.append(f"MANIFESTS.json llamaCppRuntime license violation: {note}")
    for plat in REQUIRED_PLATFORMS:
        p_info = llama_platforms.get(plat)
        if not isinstance(p_info, dict):
            violations.append(f"MANIFESTS.json llamaCppRuntime missing required platform {plat!r}")
            continue
        p_sha = str(p_info.get("sha256", ""))
        if not SHA256_RE.fullmatch(p_sha):
            violations.append(
                f"MANIFESTS.json llamaCppRuntime.platforms[{plat!r}] invalid SHA-256: {p_sha!r}"
            )

    # Default models + auxiliary shards
    models = data.get("models") or []
    aux_count = 0
    if not models:
        violations.append("MANIFESTS.json models list is empty.")
    for model in models:
        m_name = str(model.get("filename") or model.get("repo") or "<unnamed>")
        m_blob = json.dumps(model).lower()
        for excluded_kw in EXCLUDED_ALTERNATIVE_KEYWORDS:
            if excluded_kw in m_blob:
                violations.append(
                    f"Excluded alternative {excluded_kw!r} MUST NOT appear in MANIFESTS.json default models ({m_name})."
                )
        m_lic = str(model.get("license", ""))
        ok, note = evaluate_spdx_expression(
            m_lic, allowlist=STRICT_MANIFEST_PERMISSIVE, allow_or_election=False
        )
        if not ok:
            violations.append(f"MANIFESTS.json model {m_name!r} license violation: {note}")
        sha = str(model.get("sha256", ""))
        if not SHA256_RE.fullmatch(sha):
            violations.append(f"MANIFESTS.json model {m_name!r} invalid SHA-256: {sha!r}")

        for shard in model.get("auxiliaryShards") or []:
            aux_count += 1
            s_name = str(shard.get("filename") or "<unnamed-shard>")
            s_lic = str(shard.get("license") or m_lic)
            ok, note = evaluate_spdx_expression(
                s_lic, allowlist=STRICT_MANIFEST_PERMISSIVE, allow_or_election=False
            )
            if not ok:
                violations.append(f"MANIFESTS.json auxiliary shard {s_name!r} license violation: {note}")
            s_sha = str(shard.get("sha256", ""))
            if not SHA256_RE.fullmatch(s_sha):
                violations.append(f"MANIFESTS.json auxiliary shard {s_name!r} invalid SHA-256: {s_sha!r}")

    # Upstream modules
    modules = data.get("upstreamModules") or []
    if not modules:
        violations.append("MANIFESTS.json upstreamModules list is empty.")
    for mod in modules:
        mod_id = str(mod.get("id") or mod.get("package") or "<unnamed>")
        mod_blob = json.dumps(mod).lower()
        for excluded_kw in EXCLUDED_ALTERNATIVE_KEYWORDS:
            if excluded_kw in mod_blob:
                violations.append(
                    f"Excluded alternative {excluded_kw!r} MUST NOT appear in MANIFESTS.json upstreamModules ({mod_id})."
                )
        mod_lic = str(mod.get("license", ""))
        ok, note = evaluate_spdx_expression(
            mod_lic, allowlist=STRICT_MANIFEST_PERMISSIVE, allow_or_election=False
        )
        if not ok:
            violations.append(f"MANIFESTS.json upstreamModule {mod_id!r} license violation: {note}")

    # Excluded / unresolvedAlternatives must still exclude LookAtMyQuant
    unresolved = data.get("unresolvedAlternatives") or []
    unresolved_text = json.dumps(unresolved).lower()
    for required_excluded in EXCLUDED_ALTERNATIVE_KEYWORDS:
        if required_excluded not in unresolved_text:
            violations.append(
                f"MANIFESTS.json unresolvedAlternatives must explicitly document excluded alternative {required_excluded!r}."
            )
    for entry in unresolved:
        name = str(entry.get("name", ""))
        status = str(entry.get("status", "")).lower()
        if any(kw in name.lower() for kw in EXCLUDED_ALTERNATIVE_KEYWORDS):
            if "excluded" not in status and "blocked" not in status:
                violations.append(
                    f"MANIFESTS.json unresolvedAlternatives entry {name!r} must have excluded/blocked status (got {status!r})."
                )

    notes.append(
        f"MANIFESTS.json: verified {len(models)} default models (+{aux_count} PLE shard), "
        f"{len(llama_platforms)} llama.cpp b13171 runtimes, {len(release_binaries)} Goose binaries, "
        f"{len(modules)} upstream modules, {len(unresolved)} unresolvedAlternatives."
    )
    return {
        "models": len(models),
        "auxiliaryShards": aux_count,
        "releaseBinaries": len(release_binaries),
        "llamaRuntimes": len(llama_platforms),
        "upstreamModules": len(modules),
        "unresolvedAlternatives": len(unresolved),
    }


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


def _extract_cdx_licenses(component: dict[str, Any]) -> list[str]:
    found: list[str] = []
    for entry in component.get("licenses") or []:
        if not isinstance(entry, dict):
            continue
        if "expression" in entry and entry["expression"]:
            found.append(str(entry["expression"]))
        lic_obj = entry.get("license")
        if isinstance(lic_obj, dict):
            lic_val = lic_obj.get("id") or lic_obj.get("name")
            if lic_val:
                found.append(str(lic_val))
    return found


def audit_sbom(repo_root: Path, violations: list[str], notes: list[str]) -> dict[str, int]:
    sbom_path = repo_root / "docs" / "sbom.cdx.json"
    manifests_path = repo_root / "docs" / "MANIFESTS.json"
    if not sbom_path.is_file():
        violations.append(f"Missing required CycloneDX SBOM: {sbom_path}")
        return {"components": 0, "models": 0}

    sbom = json.loads(sbom_path.read_text(encoding="utf-8"))
    if sbom.get("bomFormat") != "CycloneDX":
        violations.append(f"sbom.cdx.json bomFormat must be 'CycloneDX', got {sbom.get('bomFormat')!r}.")

    meta_comp = (sbom.get("metadata") or {}).get("component") or {}
    meta_lics = _extract_cdx_licenses(meta_comp)
    if not meta_lics:
        violations.append("sbom.cdx.json metadata.component is missing a license.")
    for lic in meta_lics:
        ok, note = evaluate_spdx_expression(
            lic, allowlist=STRICT_MANIFEST_PERMISSIVE, allow_or_election=False
        )
        if not ok:
            violations.append(f"sbom.cdx.json metadata.component license violation: {note}")

    components = sbom.get("components") or []
    if not components:
        violations.append("sbom.cdx.json components list is empty.")

    sbom_model_hashes: dict[str, set[str]] = {}
    for comp in components:
        name = str(comp.get("name") or "<unnamed>")
        ctype = str(comp.get("type") or "")
        comp_blob = json.dumps(comp).lower()
        for excluded_kw in EXCLUDED_ALTERNATIVE_KEYWORDS:
            if excluded_kw in comp_blob:
                violations.append(
                    f"Excluded alternative {excluded_kw!r} MUST NOT appear in sbom.cdx.json component {name!r}."
                )
        lics = _extract_cdx_licenses(comp)
        if not lics:
            violations.append(f"sbom.cdx.json component {name!r} has no declared license.")
        for lic in lics:
            ok, note = evaluate_spdx_expression(
                lic, allowlist=STRICT_MANIFEST_PERMISSIVE, allow_or_election=False
            )
            if not ok:
                violations.append(f"sbom.cdx.json component {name!r} license violation: {note}")

        if ctype == "machine-learning-model":
            sha_entries = [
                str(h.get("content", ""))
                for h in (comp.get("hashes") or [])
                if str(h.get("alg", "")).upper() == "SHA-256"
            ]
            if not sha_entries or not SHA256_RE.fullmatch(sha_entries[0]):
                violations.append(
                    f"sbom.cdx.json model {name!r} missing valid 64-char SHA-256 hash: {sha_entries!r}"
                )
            else:
                sbom_model_hashes.setdefault(name, set()).add(sha_entries[0].lower())

    if manifests_path.is_file():
        manifests = json.loads(manifests_path.read_text(encoding="utf-8"))
        for model in manifests.get("models") or []:
            fname = str(model.get("filename", ""))
            m_sha = str(model.get("sha256", "")).lower()
            if fname not in sbom_model_hashes:
                violations.append(f"MANIFESTS.json model {fname!r} is missing from sbom.cdx.json.")
            elif m_sha not in sbom_model_hashes[fname]:
                violations.append(
                    f"SHA-256 mismatch for {fname!r}: MANIFESTS={m_sha} vs SBOM={sbom_model_hashes[fname]}"
                )
            for shard in model.get("auxiliaryShards") or []:
                s_name = str(shard.get("filename", ""))
                s_sha = str(shard.get("sha256", "")).lower()
                if s_name not in sbom_model_hashes or s_sha not in sbom_model_hashes[s_name]:
                    violations.append(
                        f"MANIFESTS.json auxiliary shard {s_name!r} missing or mismatched in sbom.cdx.json."
                    )

    total_model_entries = sum(len(v) for v in sbom_model_hashes.values())
    notes.append(
        f"sbom.cdx.json: verified {len(components)} components ({total_model_entries} ML model/shard artifacts with SHA-256)."
    )
    return {"components": len(components), "models": total_model_entries}


def audit_package_lock(repo_root: Path, violations: list[str], notes: list[str]) -> dict[str, int]:
    lock_path = repo_root / "package-lock.json"
    if not lock_path.is_file():
        violations.append(f"Missing package-lock.json at {lock_path}")
        return {"totalScanned": 0, "runtimeScanned": 0, "devScanned": 0, "dualLicenseElections": 0}

    data = json.loads(lock_path.read_text(encoding="utf-8"))
    packages = data.get("packages") or {}

    runtime_scanned = 0
    dev_scanned = 0
    dual_elections = 0

    for pkg_path, meta in packages.items():
        if not pkg_path or not isinstance(meta, dict):
            continue
        if meta.get("link") or pkg_path.startswith("packages/") or pkg_path.startswith("node_modules/@cocoon/"):
            continue

        is_dev = bool(meta.get("dev", False))
        if is_dev:
            dev_scanned += 1
        else:
            runtime_scanned += 1

        raw_license = meta.get("license")
        if raw_license is None and isinstance(meta.get("licenses"), list):
            parts = [
                str(item.get("type") if isinstance(item, dict) else item)
                for item in meta["licenses"]
                if item
            ]
            raw_license = " AND ".join(parts) if parts else None

        scope = "dev" if is_dev else "runtime"
        if not raw_license:
            if not is_dev:
                violations.append(
                    f"package-lock.json {scope} dependency {pkg_path!r} has missing license metadata."
                )
            continue

        lic_str = str(raw_license).strip()
        ok, resolution = evaluate_spdx_expression(
            lic_str, allowlist=PERMISSIVE_SPDX_BASE, allow_or_election=True
        )
        if not ok:
            violations.append(
                f"package-lock.json {scope} dependency {pkg_path!r} disallowed license {lic_str!r}: {resolution}"
            )
        elif "electing" in resolution and _has_forbidden_token(lic_str):
            dual_elections += 1
            notes.append(
                f"package-lock.json dual-licensed {scope} dep {pkg_path}: {lic_str} -> {resolution}"
            )

    total = runtime_scanned + dev_scanned
    notes.append(
        f"package-lock.json: scanned {total} third-party packages "
        f"({runtime_scanned} runtime, {dev_scanned} dev, {dual_elections} permissive dual-license elections)."
    )
    return {
        "totalScanned": total,
        "runtimeScanned": runtime_scanned,
        "devScanned": dev_scanned,
        "dualLicenseElections": dual_elections,
    }


def audit_notice_and_license(repo_root: Path, violations: list[str], notes: list[str]) -> dict[str, int]:
    license_path = repo_root / "LICENSE"
    notice_path = repo_root / "NOTICE"

    if not license_path.is_file():
        violations.append(f"Missing LICENSE file at {license_path}")
    else:
        lic_text = license_path.read_text(encoding="utf-8", errors="replace")
        if "Apache License" not in lic_text or "Version 2.0" not in lic_text:
            violations.append("LICENSE file does not contain the Apache License Version 2.0 text.")

    matched = 0
    if not notice_path.is_file():
        violations.append(f"Missing NOTICE file at {notice_path}")
    else:
        notice_text = notice_path.read_text(encoding="utf-8", errors="replace")
        for label, pattern in REQUIRED_NOTICE_TERMS:
            if pattern.search(notice_text):
                matched += 1
            else:
                violations.append(f"NOTICE file is missing required attribution for: {label}")

    notes.append(
        f"LICENSE & NOTICE: verified Apache-2.0 LICENSE and {matched}/{len(REQUIRED_NOTICE_TERMS)} required NOTICE attributions."
    )
    return {"noticeTermsMatched": matched, "noticeTermsRequired": len(REQUIRED_NOTICE_TERMS)}


def run_audit(repo_root: Path) -> dict[str, Any]:
    violations: list[str] = []
    notes: list[str] = []
    return {
        "repoRoot": str(repo_root),
        "manifests": audit_manifests(repo_root, violations, notes),
        "modelsCatalog": audit_models_catalog(repo_root, violations, notes),
        "sbom": audit_sbom(repo_root, violations, notes),
        "packageLock": audit_package_lock(repo_root, violations, notes),
        "noticeAndLicense": audit_notice_and_license(repo_root, violations, notes),
        "notes": notes,
        "violations": violations,
        "ok": len(violations) == 0,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Cocoon license, SBOM, SHA-256, and NOTICE auditor")
    parser.add_argument(
        "--repo-root",
        default=str(Path(__file__).resolve().parent.parent),
        help="Path to Cocoon repository root (defaults to parent of scripts/)",
    )
    parser.add_argument("--json", action="store_true", help="Emit JSON audit report")
    args = parser.parse_args(argv)

    report = run_audit(Path(args.repo_root).resolve())
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print("=== Cocoon License, Provenance & Attribution Audit ===")
        for note in report["notes"]:
            print(f"  [OK] {note}")
        if report["violations"]:
            print(f"\nFAIL: {len(report['violations'])} policy violation(s) found:", file=sys.stderr)
            for item in report["violations"]:
                print(f"  [VIOLATION] {item}", file=sys.stderr)
        else:
            print(
                "PASS: All license, SHA-256, exclusion, models.v1.json, SBOM, package-lock, "
                "LICENSE, and NOTICE checks passed."
            )
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
