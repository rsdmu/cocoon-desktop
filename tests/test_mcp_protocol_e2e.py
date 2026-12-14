"""End-to-end stdio JSON-RPC 2.0 MCP protocol tests over live subprocess pipes.

Exercises BOTH Cocoon MCP servers over live stdin/stdout pipes:
1. Node/TypeScript Word server: `node packages/adapters/docx/dist/mcpServer.js --roots <approved>`
2. Python Office/OCR/Email/Connector server:
   `python3 -m cocoon_adapters.mcp_server --state-dir <state> --tessdata-dir <tessdata> --disable-os-keyring`

Verifies:
- Full MCP handshake: `initialize` -> `notifications/initialized` -> `ping` -> `tools/list` -> `tools/call`
- Bounded tool description budget (`<= BOUNDED_RUNTIME_LIMITS.maxToolDescriptionChars == 12,000`)
- Real live tool calls: `word_create`, `word_read`, `policy_grant` + `excel_create_or_edit` +
  `excel_evaluate_formulas`, `docs_extract_and_ocr` (real offline EN/FR Tesseract OCR),
  `email_draft` + unapproved `email_send` rejection with `approval_required`
- Strict approved-folder rejection for paths outside `--roots` / `policy_grant` on both servers
"""

from __future__ import annotations

import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

import pytest
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent
DOCX_MCP_SERVER = REPO_ROOT / "packages" / "adapters" / "docx" / "dist" / "mcpServer.js"
BUNDLED_TESSDATA = REPO_ROOT / "packages" / "desktop" / "assets" / "tessdata"
SHARED_TIERS_JS = REPO_ROOT / "packages" / "shared" / "dist" / "tiers.js"


def _read_bounded_tool_description_limit() -> int:
    """Read `maxToolDescriptionChars` directly from `@cocoon/shared` compiled tiers module."""
    text = SHARED_TIERS_JS.read_text(encoding="utf-8")
    match = re.search(r"maxToolDescriptionChars\s*:\s*([0-9_]+)", text)
    assert match is not None, f"Could not find maxToolDescriptionChars in {SHARED_TIERS_JS}"
    return int(match.group(1).replace("_", ""))


def _python_subprocess_env() -> dict[str, str]:
    python_paths = [
        str(REPO_ROOT / "packages" / "policy"),
        str(REPO_ROOT / "packages" / "adapters" / "office_python"),
    ]
    existing = os.environ.get("PYTHONPATH")
    if existing:
        python_paths.append(existing)
    return {
        **os.environ,
        "PYTHONPATH": os.pathsep.join(python_paths),
        "PYTHONUNBUFFERED": "1",
    }


def _make_ocr_scan_png(path: Path) -> Path:
    img = Image.new("RGB", (1300, 420), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    font_candidates = [
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    font_path = next((p for p in font_candidates if Path(p).is_file()), None)
    font = ImageFont.truetype(font_path, size=40) if font_path else ImageFont.load_default(size=40)
    lines = [
        "INVOICE MCP-2026-991",
        "Municipal Solar Maintenance",
        "Facture municipale de Québec",
    ]
    y = 55
    for line in lines:
        draw.text((55, y), line, fill=(0, 0, 0), font=font)
        y += 95
    img.save(path, format="PNG")
    return path


class LiveStdioMcpClient:
    """Interactive JSON-RPC 2.0 line-delimited MCP client over live subprocess pipes."""

    def __init__(self, cmd: list[str], *, cwd: Path, env: dict[str, str] | None = None) -> None:
        self._proc = subprocess.Popen(
            cmd,
            cwd=str(cwd),
            env=env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        )
        self._next_id = 1
        self._lines: queue.Queue[str | None] = queue.Queue()
        self._reader = threading.Thread(target=self._read_stdout_loop, daemon=True)
        self._reader.start()

    def _read_stdout_loop(self) -> None:
        assert self._proc.stdout is not None
        try:
            for line in self._proc.stdout:
                self._lines.put(line)
        finally:
            self._lines.put(None)

    def __enter__(self) -> LiveStdioMcpClient:
        return self

    def __exit__(self, *_exc: Any) -> None:
        self.close()

    def send_notification(self, method: str, params: dict[str, Any] | None = None) -> None:
        assert self._proc.stdin is not None
        msg: dict[str, Any] = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            msg["params"] = params
        self._proc.stdin.write(json.dumps(msg) + "\n")
        self._proc.stdin.flush()

    def request(self, method: str, params: dict[str, Any] | None = None, timeout: float = 30.0) -> dict[str, Any]:
        assert self._proc.stdin is not None and self._proc.stdout is not None
        req_id = self._next_id
        self._next_id += 1
        msg: dict[str, Any] = {"jsonrpc": "2.0", "id": req_id, "method": method}
        if params is not None:
            msg["params"] = params
        self._proc.stdin.write(json.dumps(msg) + "\n")
        self._proc.stdin.flush()

        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            remaining = max(0.05, deadline - time.monotonic())
            try:
                raw_line = self._lines.get(timeout=remaining)
            except queue.Empty:
                continue
            if raw_line is None:
                stderr = self._proc.stderr.read() if self._proc.stderr else ""
                raise AssertionError(f"MCP server closed stdout unexpectedly during {method}. stderr={stderr!r}")
            trimmed = raw_line.strip()
            if not trimmed:
                continue
            resp = json.loads(trimmed)
            assert resp.get("jsonrpc") == "2.0"
            assert resp.get("id") == req_id, f"Expected id={req_id}, got {resp}"
            return resp
        stderr = ""
        if self._proc.poll() is not None and self._proc.stderr:
            stderr = self._proc.stderr.read()
        raise TimeoutError(f"Timed out waiting for JSON-RPC response to {method} (id={req_id}). stderr={stderr!r}")

    def handshake_and_list_tools(self) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        init_resp = self.request(
            "initialize",
            {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "cocoon-e2e-test", "version": "0.1.0"},
            },
        )
        assert "result" in init_resp, f"Initialize failed: {init_resp}"
        init_result = init_resp["result"]
        assert init_result["protocolVersion"] == "2024-11-05"
        assert "tools" in init_result["capabilities"]

        # Send notification (must produce zero response), then immediately ping to verify ordering
        self.send_notification("notifications/initialized", {})
        ping_resp = self.request("ping", {})
        assert ping_resp.get("result") == {}

        list_resp = self.request("tools/list", {})
        assert "result" in list_resp and isinstance(list_resp["result"].get("tools"), list)
        return init_result, list_resp["result"]["tools"]

    def call_tool(self, name: str, arguments: dict[str, Any], timeout: float = 45.0) -> dict[str, Any]:
        resp = self.request("tools/call", {"name": name, "arguments": arguments}, timeout=timeout)
        assert "result" in resp, f"Expected result object for tools/call {name}, got {resp}"
        return resp["result"]

    def close(self) -> None:
        if self._proc.stdin and not self._proc.stdin.closed:
            try:
                self._proc.stdin.close()
            except OSError:
                pass
        try:
            self._proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self._proc.terminate()
            self._proc.wait(timeout=5)
        for stream in (self._proc.stdout, self._proc.stderr):
            if stream and not stream.closed:
                stream.close()


def _parse_tool_json(call_result: dict[str, Any]) -> dict[str, Any]:
    if isinstance(call_result.get("structuredContent"), dict):
        return call_result["structuredContent"]
    content = call_result.get("content") or []
    assert content and content[0].get("type") == "text", f"Unexpected MCP content payload: {call_result}"
    return json.loads(content[0]["text"])


def _run_policy_grant_cli(state_dir: Path, target_dir: Path) -> dict[str, Any]:
    proc = subprocess.run(
        [
            sys.executable,
            "-m",
            "cocoon_adapters.cli",
            "policy_grant",
            "--state-dir",
            str(state_dir),
            "--disable-os-keyring",
            "--input-json",
            json.dumps({"path": str(target_dir), "readOnly": False}),
        ],
        cwd=str(REPO_ROOT),
        env=_python_subprocess_env(),
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert proc.returncode == 0, f"policy_grant failed:\nSTDOUT: {proc.stdout}\nSTDERR: {proc.stderr}"
    parsed = json.loads(proc.stdout.strip())
    assert parsed.get("ok") is True
    return parsed["result"]


def test_mcp_protocol_both_servers_live_stdio_e2e(tmp_path: Path) -> None:
    approved_dir = tmp_path / "approved"
    outside_dir = tmp_path / "outside"
    state_dir = tmp_path / "state"
    approved_dir.mkdir()
    outside_dir.mkdir()
    state_dir.mkdir()

    outside_docx = outside_dir / "forbidden.docx"
    outside_docx.write_bytes(b"not-allowed")
    outside_txt = outside_dir / "secret_notes.txt"
    outside_txt.write_text("Top secret outside approved root", encoding="utf-8")

    # Grant approved_dir in Cocoon's Python policy store via policy_grant CLI before starting Python MCP
    grant_result = _run_policy_grant_cli(state_dir, approved_dir)
    assert grant_result["kind"] == "directory"
    assert grant_result["readOnly"] is False

    max_tool_desc_chars = _read_bounded_tool_description_limit()
    assert max_tool_desc_chars == 12_000

    # --- 1. Live Node/TypeScript DOCX MCP server ---
    with LiveStdioMcpClient(
        ["node", str(DOCX_MCP_SERVER), "--roots", str(approved_dir)],
        cwd=REPO_ROOT,
    ) as docx_client:
        docx_init, docx_tools = docx_client.handshake_and_list_tools()
        assert docx_init["serverInfo"]["name"] == "cocoon-adapter-docx"
        docx_tool_names = [t["name"] for t in docx_tools]
        assert docx_tool_names == [
            "word_read",
            "word_create",
            "word_edit",
            "word_compare",
            "word_restore_revision",
        ]

        # word_create + word_read over live stdio JSON-RPC
        created_docx = approved_dir / "mcp_live_memo.docx"
        create_res = docx_client.call_tool(
            "word_create",
            {
                "targetPath": str(created_docx),
                "spec": {
                    "title": "MCP Protocol Memo",
                    "author": "Cocoon MCP Test",
                    "blocks": [
                        {"kind": "heading", "level": 1, "text": "Offline Briefing"},
                        {"kind": "paragraph", "text": "Verified over live stdio JSON-RPC 2.0."},
                    ],
                },
            },
        )
        assert not create_res.get("isError"), f"word_create failed: {create_res}"
        create_data = _parse_tool_json(create_res)
        assert len(create_data["receipt"]["newSha256"]) == 64
        assert created_docx.is_file()

        read_res = docx_client.call_tool("word_read", {"path": str(created_docx)})
        assert not read_res.get("isError"), f"word_read failed: {read_res}"
        read_data = _parse_tool_json(read_res)
        assert read_data["metadata"]["title"] == "MCP Protocol Memo"
        assert read_data["headings"][0]["text"] == "Offline Briefing"
        assert "live stdio JSON-RPC 2.0" in read_data["plainText"]
        assert read_data["sha256"] == create_data["receipt"]["newSha256"]

        # Unapproved path outside --roots MUST be rejected over MCP
        denied_read = docx_client.call_tool("word_read", {"path": str(outside_docx)})
        assert denied_read.get("isError") is True
        denied_read_payload = _parse_tool_json(denied_read)
        assert denied_read_payload["error"]["code"] == "PATH_POLICY_DENIED"

        denied_write = docx_client.call_tool(
            "word_create",
            {
                "targetPath": str(outside_dir / "escape.docx"),
                "spec": {"blocks": [{"kind": "paragraph", "text": "Should be blocked"}]},
            },
        )
        assert denied_write.get("isError") is True
        assert _parse_tool_json(denied_write)["error"]["code"] == "PATH_POLICY_DENIED"

    # --- 2. Live Python Office/OCR/Email/Connector MCP server ---
    scan_png = _make_ocr_scan_png(approved_dir / "mcp_ocr_invoice.png")
    with LiveStdioMcpClient(
        [
            sys.executable,
            "-m",
            "cocoon_adapters.mcp_server",
            "--state-dir",
            str(state_dir),
            "--tessdata-dir",
            str(BUNDLED_TESSDATA),
            "--disable-os-keyring",
        ],
        cwd=REPO_ROOT,
        env=_python_subprocess_env(),
    ) as py_client:
        py_init, py_tools = py_client.handshake_and_list_tools()
        assert py_init["serverInfo"]["name"] == "cocoon-office-mcp"
        py_tool_names = {t["name"] for t in py_tools}
        for required_tool in (
            "excel_read",
            "excel_create_or_edit",
            "excel_evaluate_formulas",
            "pptx_read",
            "pptx_create_or_edit",
            "docs_extract_and_ocr",
            "docs_index_folder",
            "docs_search",
            "email_draft",
            "email_send",
            "connector_status",
        ):
            assert required_tool in py_tool_names, f"Missing expected Python MCP tool: {required_tool}"

        # Assert bounded total tool description length across BOTH MCP servers
        docx_desc_chars = sum(len(t.get("description", "")) for t in docx_tools)
        py_desc_chars = sum(len(t.get("description", "")) for t in py_tools)
        combined_desc_chars = docx_desc_chars + py_desc_chars
        combined_schema_chars = len(json.dumps(docx_tools)) + len(json.dumps(py_tools))
        assert combined_desc_chars <= max_tool_desc_chars, (
            f"Combined tool descriptions ({combined_desc_chars}) exceed limit ({max_tool_desc_chars})"
        )
        assert combined_schema_chars <= max_tool_desc_chars, (
            f"Combined full tool schema JSON ({combined_schema_chars}) exceeds limit ({max_tool_desc_chars})"
        )

        # excel_create_or_edit + excel_evaluate_formulas over live MCP
        xlsx_path = approved_dir / "mcp_budget.xlsx"
        xlsx_create = py_client.call_tool(
            "excel_create_or_edit",
            {
                "path": str(xlsx_path),
                "spec": {
                    "summary": "Create MCP test budget",
                    "sheets": [
                        {
                            "name": "Summary",
                            "headers": ["Category", "Planned", "Actual"],
                            "rows": [
                                ["Parks", 10000, 9500],
                                ["Transit", 20000, 19200],
                                ["Total", "=SUM(B2:B3)", "=SUM(C2:C3)"],
                            ],
                            "cells": {
                                "A5": "Check",
                                "B5": '=IF(C4<=B4, "OK", "OVER")',
                            },
                        }
                    ],
                },
            },
        )
        assert xlsx_create.get("isError") is False, f"excel_create_or_edit failed: {xlsx_create}"
        xlsx_create_data = _parse_tool_json(xlsx_create)
        assert len(xlsx_create_data["receipt"]["newSha256"]) == 64

        xlsx_eval = py_client.call_tool("excel_evaluate_formulas", {"path": str(xlsx_path)})
        assert xlsx_eval.get("isError") is False
        xlsx_eval_data = _parse_tool_json(xlsx_eval)
        assert xlsx_eval_data["supportedFunctionCount"] >= 479
        assert xlsx_eval_data["evaluated"]["Summary!B4"]["value"] == pytest.approx(30000.0)
        assert xlsx_eval_data["evaluated"]["Summary!C4"]["value"] == pytest.approx(28700.0)
        assert xlsx_eval_data["evaluated"]["Summary!B5"]["value"] == "OK"

        # docs_extract_and_ocr over live MCP (real offline EN/FR Tesseract OCR when tesseract is present)
        if shutil.which("tesseract"):
            ocr_call = py_client.call_tool(
                "docs_extract_and_ocr",
                {"path": str(scan_png), "lang": "eng+fra", "maxOcrPages": 2},
            )
            assert ocr_call.get("isError") is False, f"docs_extract_and_ocr failed: {ocr_call}"
            ocr_data = _parse_tool_json(ocr_call)
            assert ocr_data["extractionMethod"] == "ocr"
            assert ocr_data["ocrPagesProcessed"] == 1
            assert "MCP-2026-991" in ocr_data["plainText"]
            assert "municipale" in ocr_data["plainText"].lower()
            assert ocr_data["pages"][0]["lines"][0]["location"].startswith("page 1, line ")
        else:
            note_txt = approved_dir / "mcp_note_fr.txt"
            note_txt.write_text("Facture MCP-2026-991\nRéunion municipale confirmée.\n", encoding="utf-8")
            txt_call = py_client.call_tool("docs_extract_and_ocr", {"path": str(note_txt)})
            assert txt_call.get("isError") is False, f"docs_extract_and_ocr failed: {txt_call}"
            txt_data = _parse_tool_json(txt_call)
            assert "MCP-2026-991" in txt_data["plainText"]
            assert txt_data["pages"][0]["lines"][0]["location"].startswith("line ")

        # email_draft + unapproved email_send (MUST reject with approval_required)
        draft_call = py_client.call_tool(
            "email_draft",
            {
                "to": ["council@municipality.local"],
                "subject": "Q1 Offline Status",
                "body": "All reports were generated locally without cloud access.",
                "locale": "en",
            },
        )
        assert draft_call.get("isError") is False
        draft_data = _parse_tool_json(draft_call)
        assert draft_data["to"] == ["council@municipality.local"]
        assert draft_data["subject"] == "Q1 Offline Status"

        unapproved_send = py_client.call_tool("email_send", {"draft": draft_data})
        assert unapproved_send.get("isError") is True
        send_err = _parse_tool_json(unapproved_send)
        assert send_err["error"] == "approval_required"
        assert send_err["pendingApproval"]["actionType"] == "send_email"

        # Unapproved path access outside granted folder MUST be rejected over Python MCP too
        denied_ocr = py_client.call_tool("docs_extract_and_ocr", {"path": str(outside_txt)})
        assert denied_ocr.get("isError") is True
        denied_ocr_err = _parse_tool_json(denied_ocr)
        assert denied_ocr_err["error"] == "PathAccessDeniedError"

        denied_excel = py_client.call_tool(
            "excel_create_or_edit",
            {
                "path": str(outside_dir / "escape.xlsx"),
                "spec": {"sheets": [{"name": "S1", "cells": {"A1": 1}}]},
            },
        )
        assert denied_excel.get("isError") is True
        assert _parse_tool_json(denied_excel)["error"] == "PathAccessDeniedError"

        # Unknown method returns standard JSON-RPC -32601 without crashing the live server
        unknown_resp = py_client.request("nonexistent/method", {})
        assert unknown_resp["error"]["code"] == -32601
        assert py_client.request("ping", {}).get("result") == {}
