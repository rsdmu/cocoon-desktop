#!/usr/bin/env python3
"""Generate Cocoon NOTICE file and CycloneDX 1.5 SBOM from docs/MANIFESTS.json and manifests/models.v1.json."""

from __future__ import annotations

import datetime as dt
import json
import pathlib
import uuid
from typing import Any


def build_notice(manifest: dict[str, Any], models_catalog: dict[str, Any] | None = None) -> str:
    llama_rt = manifest.get("llamaCppRuntime") or {}
    lines = [
        "Cocoon",
        "Copyright 2026 Cocoon Contributors",
        "",
        "Licensed under the Apache License, Version 2.0 (the 'License');",
        "you may not use this file except in compliance with the License.",
        "See LICENSE for the full text of the Apache License 2.0.",
        "",
        "========================================================================",
        "FOUNDATION RUNTIME & CROSS-PLATFORM LOCAL INFERENCE",
        "========================================================================",
        f"- {manifest['foundation']['name']} v{manifest['foundation']['version']} "
        f"({manifest['foundation']['license']})",
        f"  {manifest['foundation']['copyright']}",
        f"  Source: {manifest['foundation']['upstreamRepo']}",
        f"  Local inference integration: {manifest['foundation']['localInferenceCrate']}",
        "",
    ]

    if llama_rt:
        lines.extend(
            [
                f"- {llama_rt['name']} {llama_rt['release']} ({llama_rt['license']})",
                f"  {llama_rt['copyright']}",
                f"  Source: {llama_rt['upstreamRepo']}/releases/tag/{llama_rt['release']}",
                "  Pinned cross-platform runtime archives:",
            ]
        )
        for plat_id, plat_info in (llama_rt.get("platforms") or {}).items():
            lines.append(
                f"    * {plat_id}: {plat_info['archive']} "
                f"({plat_info['sizeBytes']} bytes) SHA-256: {plat_info['sha256']}"
            )
        lines.append("")

    lines.extend(
        [
            "========================================================================",
            "DEFAULT LOCAL MODELS (SMALL / MEDIUM / LARGE TIERS — ALL APACHE-2.0)",
            "========================================================================",
        ]
    )
    for model in manifest["models"]:
        lines.extend(
            [
                f"- Tier '{model['tier']}' ({model['targetRamGb']} GB RAM target): "
                f"{model['baseModel']} ({model.get('quantization', 'GGUF')}) — {model['filename']}",
                f"  Repository: https://huggingface.co/{model['repo']} @ {model['revision']}",
                f"  Base model: {model['baseModel']} | License: {model['license']}",
                f"  Size: {model['sizeBytes']} bytes | SHA-256: {model['sha256']}",
            ]
        )
        for shard in model.get("auxiliaryShards") or []:
            lines.append(
                f"  Auxiliary shard ({shard['role']}, lazy SSD mmap={shard.get('lazyMmapSsd', False)}): "
                f"{shard['filename']} ({shard['sizeBytes']} bytes, {shard.get('license', model['license'])}) "
                f"SHA-256: {shard['sha256']}"
            )
        lines.append("")

    if models_catalog:
        lines.extend(
            [
                "========================================================================",
                f"PRECISION UPGRADE VARIANTS (manifests/models.v1.json v{models_catalog.get('manifestVersion', 'unknown')})",
                "========================================================================",
            ]
        )
        for tier_id, tier_spec in (models_catalog.get("tiers") or {}).items():
            lines.append(
                f"- Tier '{tier_id}' ({tier_spec['baseModel']}, {tier_spec['license']}):"
            )
            for variant in tier_spec.get("variants") or []:
                file_summaries = ", ".join(
                    f"{f['filename']} [{f['role']}, sha256:{f['sha256'][:12]}...]"
                    for f in (variant.get("files") or [])
                )
                lines.append(
                    f"    * {variant['id']} ({variant['quantization']}, >= {variant['minSystemRamGb']} GB RAM): "
                    f"{file_summaries}"
                )
        lines.append("")

    lines.extend(
        [
            "========================================================================",
            "UPSTREAM OPEN-SOURCE COMPONENTS & PROVENANCE",
            "========================================================================",
        ]
    )
    for mod in manifest["upstreamModules"]:
        lines.extend(
            [
                f"- {mod['id']} ({mod['package']} @ {mod['version']}) — {mod['license']}",
                f"  {mod['copyright']}",
                f"  Role: {mod['role']}",
                f"  Integration: {mod['integration']}",
                "",
            ]
        )

    lines.extend(
        [
            "========================================================================",
            "EXCLUDED / UNRESOLVED ALTERNATIVES (NOT SHIPPED BY DEFAULT)",
            "========================================================================",
        ]
    )
    for item in manifest["unresolvedAlternatives"]:
        lines.append(f"- {item['name']} [{item['status']}]: {item['reason']}")
    lines.append("")
    return "\n".join(lines)


def build_cyclonedx_sbom(
    manifest: dict[str, Any],
    models_catalog: dict[str, Any] | None = None,
) -> dict[str, Any]:
    components: list[dict[str, Any]] = []
    for mod in manifest["upstreamModules"]:
        components.append(
            {
                "type": "library",
                "name": mod["package"],
                "version": mod["version"],
                "licenses": [{"license": {"name": mod["license"]}}],
                "copyright": mod["copyright"],
                "properties": [
                    {"name": "cocoon:integration", "value": mod["integration"]},
                    {"name": "cocoon:role", "value": mod["role"]},
                ],
            }
        )

    llama_rt = manifest.get("llamaCppRuntime") or {}
    for plat_id, plat_info in (llama_rt.get("platforms") or {}).items():
        components.append(
            {
                "type": "application",
                "name": plat_info["archive"],
                "version": str(llama_rt.get("release", "b13171")),
                "licenses": [{"license": {"id": str(llama_rt.get("license", "MIT"))}}],
                "hashes": [{"alg": "SHA-256", "content": plat_info["sha256"]}],
                "properties": [
                    {"name": "cocoon:component", "value": "llama.cpp-runtime"},
                    {"name": "cocoon:platform", "value": plat_id},
                    {"name": "cocoon:size_bytes", "value": str(plat_info["sizeBytes"])},
                ],
            }
        )

    seen_model_files: set[str] = set()

    def _add_model_component(
        *,
        filename: str,
        version: str,
        license_id: str,
        sha256: str,
        tier: str,
        repo: str,
        size_bytes: int,
        role: str,
        variant_id: str,
    ) -> None:
        key = f"{filename}:{sha256.lower()}"
        if key in seen_model_files:
            return
        seen_model_files.add(key)
        components.append(
            {
                "type": "machine-learning-model",
                "name": filename,
                "version": version[:12],
                "licenses": [{"license": {"id": license_id}}],
                "hashes": [{"alg": "SHA-256", "content": sha256}],
                "properties": [
                    {"name": "cocoon:tier", "value": tier},
                    {"name": "cocoon:variant", "value": variant_id},
                    {"name": "cocoon:role", "value": role},
                    {"name": "cocoon:repo", "value": repo},
                    {"name": "cocoon:size_bytes", "value": str(size_bytes)},
                ],
            }
        )

    for model in manifest["models"]:
        _add_model_component(
            filename=model["filename"],
            version=model["revision"],
            license_id=model["license"],
            sha256=model["sha256"],
            tier=model["tier"],
            repo=model["repo"],
            size_bytes=int(model["sizeBytes"]),
            role="model",
            variant_id=str(model.get("variantId", "default")),
        )
        for shard in model.get("auxiliaryShards") or []:
            _add_model_component(
                filename=shard["filename"],
                version=model["revision"],
                license_id=str(shard.get("license", model["license"])),
                sha256=shard["sha256"],
                tier=model["tier"],
                repo=model["repo"],
                size_bytes=int(shard["sizeBytes"]),
                role=str(shard.get("role", "ple_ssd")),
                variant_id=str(model.get("variantId", "default")),
            )

    if models_catalog:
        for tier_id, tier_spec in (models_catalog.get("tiers") or {}).items():
            tier_license = str(tier_spec.get("license", "Apache-2.0"))
            for variant in tier_spec.get("variants") or []:
                for file_entry in variant.get("files") or []:
                    _add_model_component(
                        filename=file_entry["filename"],
                        version=str(variant.get("revision", "unknown")),
                        license_id=tier_license,
                        sha256=file_entry["sha256"],
                        tier=tier_id,
                        repo=str(variant.get("repo", "")),
                        size_bytes=int(file_entry["sizeBytes"]),
                        role=str(file_entry.get("role", "model")),
                        variant_id=str(variant.get("id", "default")),
                    )

    return {
        "bomFormat": "CycloneDX",
        "specVersion": "1.5",
        "serialNumber": f"urn:uuid:{uuid.uuid4()}",
        "version": 1,
        "metadata": {
            "timestamp": dt.datetime.now(dt.timezone.utc).isoformat(),
            "component": {
                "type": "application",
                "name": manifest["project"],
                "version": manifest["version"],
                "licenses": [{"license": {"id": manifest["license"]}}],
            },
        },
        "components": components,
    }


def main() -> int:
    repo_root = pathlib.Path(__file__).resolve().parent.parent
    manifest_path = repo_root / "docs" / "MANIFESTS.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    models_catalog_path = repo_root / "manifests" / "models.v1.json"
    models_catalog = (
        json.loads(models_catalog_path.read_text(encoding="utf-8"))
        if models_catalog_path.is_file()
        else None
    )

    notice_path = repo_root / "NOTICE"
    notice_path.write_text(build_notice(manifest, models_catalog), encoding="utf-8")

    sbom_path = repo_root / "docs" / "sbom.cdx.json"
    sbom_path.write_text(
        json.dumps(build_cyclonedx_sbom(manifest, models_catalog), indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Generated {notice_path.relative_to(repo_root)} and {sbom_path.relative_to(repo_root)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
