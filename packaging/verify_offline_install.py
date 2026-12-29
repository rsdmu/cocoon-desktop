#!/usr/bin/env python3
"""Verify a staged or installed Cocoon offline bundle end-to-end with network access disabled.

Checks:
  1. Required offline assets: LICENSE, NOTICE, MANIFESTS.json, manifests/models.v1.json,
     tessdata_fast EN/FR, bundled examples, Python adapters/policy, the app with its two pages and the
     node_modules it runs on, the bundled plugins and the Word manifest with its icons.
  2. Bundled llama-server b13755 binary presence and `--version` execution (on matching host OS/arch).
  3. The browser entry (serve.js) starts from the bundle alone and gives its two pages.
  4. Offline OCR + saved .eml, .xlsx (formula eval), and .docx through bundled Python & Node adapters.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import platform as py_platform
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.parse
import urllib.request
from typing import Any


def host_platform() -> str:
    machine = py_platform.machine().lower()
    is_arm = machine in ("arm64", "aarch64", "arm64e")
    if sys.platform == "darwin":
        return "macos-arm64" if is_arm else "macos-x64"
    if sys.platform == "win32":
        return "windows-arm64" if is_arm else "windows-x64"
    return "linux-arm64" if is_arm else "linux-x64"


def _check_browser_entry(app_dir: pathlib.Path, node_cmd: list[str], env: dict[str, str], data_dir: pathlib.Path) -> None:
    """Starts serve.js on a free port, with no model, and reads the two pages it gives."""
    proc = subprocess.Popen(
        [*node_cmd, str(app_dir / "dist" / "main" / "serve.js"), "--port", "0", "--data", str(data_dir), "--model", "scripted", "--no-open"],
        env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
    )
    watchdog = threading.Timer(60, proc.kill)
    watchdog.start()
    try:
        line = proc.stdout.readline() if proc.stdout else ""
        if not line:
            raise RuntimeError(f"serve.js did not start: {proc.stderr.read()[:600] if proc.stderr else ''}")
        origin = "http://{0.netloc}".format(urllib.parse.urlsplit(json.loads(line)["url"]))
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for page in ("/", "/word.html"):
            with opener.open(origin + page, timeout=10) as response:
                assert b'id="root"' in response.read(), f"{page} is not the interface"
    finally:
        watchdog.cancel()
        proc.terminate()
        proc.communicate(timeout=15)


def verify_bundle(bundle_resources: pathlib.Path) -> dict[str, Any]:
    manifest_path = bundle_resources / "bundle-manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(f"Missing bundle-manifest.json in {bundle_resources}")
    meta = json.loads(manifest_path.read_text(encoding="utf-8"))
    platform = str(meta["platform"])
    is_win_target = platform.startswith("windows-")

    # 1. Verify required offline assets & manifests/models.v1.json
    required = [
        "LICENSE",
        "NOTICE",
        "MANIFESTS.json",
        "manifests/models.v1.json",
        "manifests/voice.v1.json",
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
        "app/package.json",
        "app/dist/main/main.js",
        "app/dist/main/serve.js",
        "app/dist/main/preload.cjs",
        "app/dist/renderer/index.html",
        "app/dist/renderer/word.html",
        "app/node_modules/@cocoon/adapter-docx/dist/mcpServer.js",
        "app/node_modules/@cocoon/gateway/dist/index.js",
        "app/node_modules/fflate/package.json",
        "app/node_modules/qrcode-generator/package.json",
        "plugins",
        "word/manifest.xml",
        *(f"word/icon-{size}.png" for size in (16, 32, 64, 80)),
    ]
    llama_bin_rel = f"bin/{meta.get('llamaServerBin', 'llama-server.exe' if is_win_target else 'llama-server')}"
    if meta.get("llamaRuntimeStaged", True):
        required.append(llama_bin_rel)

    missing = [rel for rel in required if not (bundle_resources / rel).exists()]
    if missing:
        raise AssertionError(f"Missing staged offline assets: {missing}")

    models_catalog = json.loads((bundle_resources / "manifests" / "models.v1.json").read_text(encoding="utf-8"))
    assert models_catalog.get("compatibility", {}).get("minLlamaCppBuild") == "b13755", (
        "manifests/models.v1.json must declare minLlamaCppBuild=b13755"
    )

    host_plat = host_platform()
    same_host = platform == host_plat
    results: dict[str, Any] = {
        "platform": platform,
        "hostPlatform": host_plat,
        "assetsVerified": True,
        "modelsManifestVerified": True,
        "llamaServerVersionVerified": False,
        "llamaServerVersion": None,
        "browserEntryVerified": False,
        "offlineOcrVerified": False,
        "scannedPdfVerified": False,
        "savedEmlVerified": False,
        "savedXlsxVerified": False,
        "savedDocxVerified": False,
        "savedDocumentVerified": False,
    }

    # 2. Verify bundled llama-server b13755 `--version` & saved docs on matching host
    if same_host:
        with tempfile.TemporaryDirectory(prefix="cocoon-offline-verify-") as tmp:
            tmp_root = pathlib.Path(tmp)
            work_dir = tmp_root / "user-docs"
            work_dir.mkdir(parents=True)

            bundled_python = (
                bundle_resources / "python_env" / ("python.exe" if sys.platform == "win32" else "bin/python3")
            )
            bundled_tesseract = bundle_resources / "bin" / ("tesseract.exe" if sys.platform == "win32" else "tesseract")
            # The program that the person opens also runs our Node parts.
            opened = {"darwin": "MacOS/Electron", "win32": "Cocoon.exe"}.get(sys.platform, "electron/cocoon")
            electron_bin = bundle_resources.parent / opened
            py_exec = str(bundled_python) if bundled_python.is_file() else sys.executable

            clean_path = (
                "/usr/bin:/bin"
                if (sys.platform != "win32" and bundled_python.is_file() and bundled_tesseract.is_file())
                else os.environ.get("PATH", "/usr/bin:/bin")
            )
            offline_env = {
                **({"SYSTEMROOT": os.environ.get("SYSTEMROOT", r"C:\Windows")} if sys.platform == "win32" else {}),
                "PATH": clean_path,
                "HOME": str(tmp_root),
                "TMPDIR": str(tmp_root),
                "PYTHONNOUSERSITE": "1",
                "PYTHONDONTWRITEBYTECODE": "1",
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

            llama_bin = bundle_resources / llama_bin_rel
            if llama_bin.is_file():
                ver_env = dict(offline_env)
                if sys.platform.startswith("linux"):
                    ver_env["LD_LIBRARY_PATH"] = f"{llama_bin.parent}:{ver_env.get('LD_LIBRARY_PATH', '')}".rstrip(":")
                ver_proc = subprocess.run(
                    [str(llama_bin), "--version"],
                    env=ver_env,
                    capture_output=True,
                    text=True,
                    timeout=30,
                    check=True,
                )
                ver_out = (ver_proc.stdout + "\n" + ver_proc.stderr).strip()
                assert "13755" in ver_out, f"Expected llama-server build 13755, got: {ver_out}"
                results["llamaServerVersionVerified"] = True
                results["llamaServerVersion"] = ver_out.splitlines()[0]

            said = "The library reopens on March 18."
            node_cmd = [str(electron_bin)] if electron_bin.is_file() else [shutil.which("node") or "node"]
            node_env = {**offline_env, "ELECTRON_RUN_AS_NODE": "1"} if electron_bin.is_file() else offline_env
            app_dir = bundle_resources / "app"
            _check_browser_entry(app_dir, node_cmd, node_env, tmp_root / "browser-data")
            results["browserEntryVerified"] = True

            # Verify bundled Python adapters: OCR + saved .eml + saved .xlsx (formula eval)
            cli_base = [
                py_exec,
                "-m",
                "cocoon_adapters.cli",
                "--state-dir",
                str(tmp_root / "cocoon-data"),
                "--tessdata-dir",
                str(bundle_resources / "tessdata"),
            ]

            def run_py_cli(cmd: str, payload: dict[str, Any]) -> dict[str, Any]:
                p = subprocess.run(
                    [cli_base[0], cli_base[1], cli_base[2], cmd, *cli_base[3:]],
                    input=json.dumps(payload),
                    env=offline_env,
                    capture_output=True,
                    text=True,
                    timeout=60,
                    check=True,
                )
                parsed = json.loads(p.stdout)
                assert parsed.get("ok") is True, f"{cmd} failed: {parsed}"
                return parsed["result"]

            run_py_cli("policy_grant", {"path": str(work_dir), "readOnly": False})
            run_py_cli("policy_grant", {"path": str(bundle_resources / "examples"), "readOnly": True})

            has_tesseract = bool(
                (bundle_resources / "bin" / ("tesseract.exe" if sys.platform == "win32" else "tesseract")).is_file()
                or shutil.which("tesseract")
            )
            if has_tesseract:
                ocr_res = run_py_cli(
                    "docs_extract_and_ocr",
                    {"path": str(bundle_resources / "examples" / "en" / "scanned-invoice.png"), "lang": "eng+fra"},
                )
                ocr_text = ocr_res.get("plainText") or ocr_res.get("fullText") or ""
                assert "INV-2026-089" in ocr_text and "Maple" in ocr_text, f"Unexpected OCR: {ocr_res}"
                results["offlineOcrVerified"] = True
                # The same page as a scan inside a PDF: no text in it, only a picture.
                scan = work_dir / "scan.pdf"
                make_scan = "import sys; from PIL import Image; Image.open(sys.argv[1]).convert('RGB').save(sys.argv[2], resolution=150)"
                subprocess.run(
                    [py_exec, "-c", make_scan, str(bundle_resources / "examples" / "en" / "scanned-invoice.png"), str(scan)],
                    env=offline_env, check=True, timeout=60,
                )
                scan_res = run_py_cli("docs_extract_and_ocr", {"path": str(scan), "lang": "eng+fra"})
                scan_text = scan_res.get("plainText") or scan_res.get("fullText") or ""
                assert "INV-2026-089" in scan_text and "Maple" in scan_text, f"Unexpected OCR of a scanned PDF: {scan_res}"
                results["scannedPdfVerified"] = True
            else:
                results["offlineOcrVerified"] = False
                results["offlineOcrSkipped"] = "tesseract_not_installed_on_host"

            draft = run_py_cli(
                "email_draft",
                {
                    "to": ["residents@example.org"],
                    "subject": "Library Reopening Notice",
                    "body": said,
                },
            )
            out_eml = work_dir / "reopening-notice.eml"
            run_py_cli("email_export_eml", {"draft": draft, "outputPath": str(out_eml)})
            assert out_eml.exists() and out_eml.stat().st_size > 40, f"Missing saved .eml at {out_eml}"
            results["savedEmlVerified"] = True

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
            results["savedXlsxVerified"] = True

            # Verify the bundled Word adapter
            out_docx = work_dir / "reopening-letter.docx"
            docx_cli = app_dir / "node_modules" / "@cocoon" / "adapter-docx" / "dist" / "mcpServer.js"
            docx_spec = {
                "title": "Library Reopening Notice",
                "blocks": [
                    {"type": "heading", "level": 1, "text": "Library Reopening Notice"},
                    {"type": "paragraph", "text": said},
                ],
            }
            docx_proc = subprocess.run(
                [*node_cmd, str(docx_cli), "--cli", "word_create", "--roots", str(work_dir)],
                input=json.dumps({"targetPath": str(out_docx), "spec": docx_spec}),
                env=node_env,
                capture_output=True,
                text=True,
                timeout=30,
                check=True,
            )
            docx_res = json.loads(docx_proc.stdout)
            assert docx_res.get("ok") is True and out_docx.exists(), f"word_create failed: {docx_res}"
            results["savedDocxVerified"] = True

            results["savedDocumentVerified"] = bool(
                results["savedEmlVerified"] and results["savedXlsxVerified"]
            )

    return results


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify staged Cocoon offline bundle")
    parser.add_argument("bundle_resources", type=pathlib.Path)
    args = parser.parse_args()

    report = verify_bundle(args.bundle_resources)
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
