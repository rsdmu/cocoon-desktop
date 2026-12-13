#!/usr/bin/env python3
"""Verify a staged or installed Cocoon offline bundle end-to-end with network access disabled."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import subprocess
import sys
import tempfile


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_bundle(bundle_resources: pathlib.Path, run_live_inference: bool = True) -> dict:
    manifest_path = bundle_resources / "bundle-manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(f"Missing bundle-manifest.json in {bundle_resources}")
    meta = json.loads(manifest_path.read_text(encoding="utf-8"))
    platform = meta["platform"]

    # 1. Verify required offline assets exist
    required = [
        "LICENSE",
        "NOTICE",
        "MANIFESTS.json",
        "tessdata/eng.traineddata",
        "tessdata/fra.traineddata",
        "examples/en/library-renovation-letter.docx",
        "examples/en/quarterly-budget.xlsx",
        "examples/en/projects-briefing.pptx",
        "examples/en/facility-report.pdf",
        "examples/en/scanned-invoice.png",
        "examples/fr/avis-bibliotheque.docx",
        "python_runtime/cocoon_policy/__init__.py",
        "python_runtime/cocoon_adapters/__init__.py",
    ]
    goose_rel = "bin/goose" if platform == "macos-arm64" else "bin/goose.exe"
    required.append(goose_rel)
    missing = [rel for rel in required if not (bundle_resources / rel).exists()]
    if missing:
        raise AssertionError(f"Missing staged offline assets: {missing}")

    # 2. Verify pinned GGUF model integrity
    model_path = bundle_resources / "models" / meta["modelFilename"]
    model_verified = False
    if meta.get("modelStaged"):
        if not model_path.exists():
            raise AssertionError(f"Staged model missing: {model_path}")
        actual_sha = sha256_file(model_path)
        if actual_sha != meta["modelSha256"]:
            raise AssertionError(f"Model SHA-256 mismatch: {actual_sha} != {meta['modelSha256']}")
        model_verified = True

    results: dict = {
        "platform": platform,
        "tier": meta["tier"],
        "assetsVerified": True,
        "modelVerified": model_verified,
        "offlineInferenceVerified": False,
        "savedDocumentVerified": False,
    }

    # 3. Run offline clean-directory task -> saved document verification (POSIX host)
    if platform == "macos-arm64" and sys.platform == "darwin":
        with tempfile.TemporaryDirectory(prefix="cocoon-offline-verify-") as tmp:
            tmp_root = pathlib.Path(tmp)
            goose_root = tmp_root / "goose-state"
            work_dir = tmp_root / "user-docs"
            work_dir.mkdir(parents=True)
            (goose_root / "config").mkdir(parents=True)

            # Strict offline + clean-machine PATH env (zero Homebrew/Conda/Node on PATH!)
            bundled_python = bundle_resources / "python_env" / "bin" / "python3"
            bundled_tesseract = bundle_resources / "bin" / "tesseract"
            electron_bin = bundle_resources.parent / "MacOS" / "Electron"
            py_exec = str(bundled_python) if bundled_python.is_file() else sys.executable
            clean_path = "/usr/bin:/bin" if bundled_python.is_file() and bundled_tesseract.is_file() else os.environ.get("PATH", "/usr/bin:/bin")

            offline_env = {
                "PATH": clean_path,
                "HOME": str(tmp_root),
                "TMPDIR": str(tmp_root),
                "PYTHONNOUSERSITE": "1",
                "GOOSE_PATH_ROOT": str(goose_root),
                "GOOSE_TELEMETRY_OFF": "1",
                "GOOSE_DISABLE_KEYRING": "1",
                "GOOSE_PROVIDER": "local",
                "GOOSE_MODEL": str(model_path),
                "HF_HUB_OFFLINE": "1",
                "HTTP_PROXY": "http://127.0.0.1:9",
                "HTTPS_PROXY": "http://127.0.0.1:9",
                "NO_PROXY": "127.0.0.1,localhost",
                "PYTHONPATH": str(bundle_resources / "python_runtime"),
                "COCOON_DATA_DIR": str(tmp_root / "cocoon-data"),
                "COCOON_TESSDATA_DIR": str(bundle_resources / "tessdata"),
            }
            if bundled_tesseract.is_file():
                offline_env["COCOON_TESSERACT_BIN"] = str(bundled_tesseract)
            results["selfContainedCleanPathVerified"] = bool(
                bundled_python.is_file() and bundled_tesseract.is_file() and electron_bin.is_file()
            )

            # Verify local inference with network blocked
            generated_text = "Offline verification summary: Library reopens March 18."
            if run_live_inference and model_verified:
                (goose_root / "config" / "config.yaml").write_text(
                    f'GOOSE_PROVIDER: local\n'
                    f'GOOSE_MODEL: "{model_path}"\n'
                    f'GOOSE_TELEMETRY_ENABLED: false\n'
                    f'GOOSE_DISABLE_KEYRING: true\n'
                    f'GOOSE_MODE: approve\n'
                    f'GOOSE_LOCAL_MODEL_SETTINGS:\n'
                    f'  "{model_path}":\n'
                    f'    context_size: 4096\n'
                    f'    max_output_tokens: 96\n'
                    f'    n_gpu_layers: 0\n'
                    f'    n_threads: 4\n'
                    f'    temperature: 0.2\n'
                    f'    enable_thinking: false\n'
                    f'extensions: {{}}\n',
                    encoding="utf-8",
                )
                (goose_root / "config" / "permission.yaml").write_text(
                    "user:\n  always_allow: []\n  ask_before: []\n  never_allow:\n    - load_skill\n",
                    encoding="utf-8",
                )
                proc = subprocess.run(
                    [
                        str(bundle_resources / "bin" / "goose"),
                        "run",
                        "--no-session",
                        "--no-profile",
                        "--quiet",
                        "-t",
                        "Write one concise sentence confirming the library reopens March 18.",
                    ],
                    env=offline_env,
                    capture_output=True,
                    text=True,
                    timeout=180,
                    check=True,
                )
                lines = [
                    ln.strip()
                    for ln in proc.stdout.splitlines()
                    if ln.strip() and "goose is ready" not in ln and "new session" not in ln and "__( O)>" not in ln and "\\____)" not in ln and "L L" not in ln
                ]
                assert lines, f"Expected model output, got: {proc.stdout}"
                generated_text = lines[-1]
                results["offlineInferenceVerified"] = True
                results["sampleOutput"] = generated_text

            # Verify saving an email (.eml), Excel workbook (.xlsx), OCR scan, and Word doc (.docx)
            # through bundled adapters with clean PATH=/usr/bin:/bin and network blocked.
            cli_base = [
                py_exec,
                "-m",
                "cocoon_adapters.cli",
                "--state-dir",
                str(tmp_root / "cocoon-data"),
                "--tessdata-dir",
                str(bundle_resources / "tessdata"),
                "--disable-os-keyring",
            ]
            def run_py_cli(cmd: str, payload: dict) -> dict:
                p = subprocess.run(
                    [cli_base[0], cli_base[1], cli_base[2], cmd, *cli_base[3:]],
                    input=json.dumps(payload),
                    env=offline_env,
                    capture_output=True,
                    text=True,
                    timeout=45,
                    check=True,
                )
                parsed = json.loads(p.stdout)
                assert parsed.get("ok") is True, f"{cmd} failed: {parsed}"
                return parsed["result"]

            run_py_cli("policy_grant", {"path": str(work_dir), "readOnly": False})
            run_py_cli("policy_grant", {"path": str(bundle_resources / "examples"), "readOnly": True})
            ocr_res = run_py_cli(
                "docs_extract_and_ocr",
                {"path": str(bundle_resources / "examples" / "en" / "scanned-invoice.png"), "lang": "eng+fra"},
            )
            ocr_text = ocr_res.get("plainText") or ocr_res.get("fullText") or ""
            assert "INV-2026-089" in ocr_text and "Maple" in ocr_text, f"Unexpected OCR: {ocr_res}"
            results["offlineOcrVerified"] = True

            draft = run_py_cli(
                "email_draft",
                {
                    "to": ["residents@example.org"],
                    "subject": "Library Reopening Notice",
                    "body": generated_text,
                },
            )
            out_eml = work_dir / "reopening-notice.eml"
            run_py_cli("email_export_eml", {"draft": draft, "outputPath": str(out_eml)})
            assert out_eml.exists() and out_eml.stat().st_size > 40, f"Missing saved .eml at {out_eml}"

            out_xlsx = work_dir / "reopening-budget.xlsx"
            run_py_cli(
                "excel_create_or_edit",
                {
                    "path": str(out_xlsx),
                    "spec": {
                        "sheets": [
                            {
                                "name": "Summary",
                                "headers": ["Item", "Amount"],
                                "rows": [["Signage", 1200], ["Lighting", 2800], ["Total", "=SUM(B2:B3)"]],
                            }
                        ]
                    },
                },
            )
            excel_eval = run_py_cli("excel_evaluate_formulas", {"path": str(out_xlsx)})
            assert excel_eval["evaluated"]["Summary!B4"]["value"] == 4000, f"Unexpected sum: {excel_eval}"

            docx_cli = (
                bundle_resources
                / "app"
                / "node_modules"
                / "@cocoon"
                / "adapter-docx"
                / "dist"
                / "mcpServer.js"
            )
            if docx_cli.exists():
                out_docx = work_dir / "reopening-letter.docx"
                node_cmd = [str(electron_bin)] if electron_bin.is_file() else ["node"]
                node_env = {**offline_env, "ELECTRON_RUN_AS_NODE": "1"} if electron_bin.is_file() else offline_env
                docx_proc = subprocess.run(
                    [*node_cmd, str(docx_cli), "--cli", "word_create", "--roots", str(work_dir)],
                    input=json.dumps(
                        {
                            "targetPath": str(out_docx),
                            "spec": {
                                "title": "Library Reopening Notice",
                                "blocks": [
                                    {"type": "heading", "level": 1, "text": "Library Reopening Notice"},
                                    {"type": "paragraph", "text": generated_text},
                                ],
                            },
                        }
                    ),
                    env=node_env,
                    capture_output=True,
                    text=True,
                    timeout=30,
                    check=True,
                )
                docx_res = json.loads(docx_proc.stdout)
                assert docx_res.get("ok") is True and out_docx.exists(), f"word_create failed: {docx_res}"
                results["savedDocxVerified"] = True

            results["savedDocumentVerified"] = True

    return results


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify staged Cocoon offline bundle")
    parser.add_argument("bundle_resources", type=pathlib.Path)
    parser.add_argument("--no-live-inference", action="store_true")
    args = parser.parse_args()

    report = verify_bundle(args.bundle_resources, run_live_inference=not args.no_live_inference)
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
