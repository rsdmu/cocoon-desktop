#!/usr/bin/env python3
"""Generate Cocoon NOTICE file and CycloneDX 1.5 SBOM from docs/MANIFESTS.json."""

from __future__ import annotations

import datetime as dt
import json
import pathlib
import uuid


def build_notice(manifest: dict) -> str:
    lines = [
        "Cocoon",
        "Copyright 2026 Cocoon Contributors",
        "",
        "Licensed under the Apache License, Version 2.0 (the 'License');",
        "you may not use this file except in compliance with the License.",
        "See LICENSE for the full text of the Apache License 2.0.",
        "",
        "========================================================================",
        "FOUNDATION RUNTIME & LOCAL INFERENCE",
        "========================================================================",
        f"- {manifest['foundation']['name']} v{manifest['foundation']['version']} "
        f"({manifest['foundation']['license']})",
        f"  {manifest['foundation']['copyright']}",
        f"  Source: {manifest['foundation']['upstreamRepo']}",
        f"  Local inference: {manifest['foundation']['localInferenceCrate']}",
        "",
        "========================================================================",
        "BUNDLED LOCAL MODELS (SMALL / MEDIUM / LARGE TIERS)",
        "========================================================================",
    ]
    for model in manifest["models"]:
        lines.extend(
            [
                f"- Tier '{model['tier']}' ({model['targetRamGb']} GB RAM target): {model['filename']}",
                f"  Repository: https://huggingface.co/{model['repo']} @ {model['revision']}",
                f"  Base model: {model['baseModel']} | License: {model['license']}",
                f"  Size: {model['sizeBytes']} bytes | SHA-256: {model['sha256']}",
                "",
            ]
        )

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


def build_cyclonedx_sbom(manifest: dict) -> dict:
    components = []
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
    for model in manifest["models"]:
        components.append(
            {
                "type": "machine-learning-model",
                "name": model["filename"],
                "version": model["revision"][:12],
                "licenses": [{"license": {"id": model["license"]}}],
                "hashes": [{"alg": "SHA-256", "content": model["sha256"]}],
                "properties": [
                    {"name": "cocoon:tier", "value": model["tier"]},
                    {"name": "cocoon:repo", "value": model["repo"]},
                    {"name": "cocoon:size_bytes", "value": str(model["sizeBytes"])},
                ],
            }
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

    notice_path = repo_root / "NOTICE"
    notice_path.write_text(build_notice(manifest), encoding="utf-8")

    sbom_path = repo_root / "docs" / "sbom.cdx.json"
    sbom_path.write_text(
        json.dumps(build_cyclonedx_sbom(manifest), indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Generated {notice_path.relative_to(repo_root)} and {sbom_path.relative_to(repo_root)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
