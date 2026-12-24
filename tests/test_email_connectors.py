"""Tests for offline email work, the MCP server and the CLI."""

from __future__ import annotations

import email
import json
import os
import subprocess
import sys
from email.policy import default as default_email_policy
from pathlib import Path

from cocoon_adapters.email_adapter import (
    email_draft,
    email_export_eml,
    email_prepare_reply,
    email_rewrite,
    email_summarize,
)
from cocoon_adapters.mcp_server import AdapterRuntime, CocoonMcpServer
from cocoon_policy import (
    LocalAuditLog,
    PathPolicy,
    RecoverableFileStore,
)


def test_offline_email_workflows_and_eml_export(tmp_path: Path) -> None:
    work = tmp_path / "approved"
    work.mkdir()
    state = tmp_path / "state"
    audit = LocalAuditLog(state / "audit.jsonl")
    policy = PathPolicy()
    policy.grant(work, read_only=False)
    store = RecoverableFileStore(policy, state_dir=state, audit_log=audit)

    # 1. Draft offline
    draft = email_draft(
        to=["marie.tremblay@ville.example"],
        cc=["finances@ville.example"],
        subject="Validation du budget T1",
        body="Just wanted to confirm the Q1 figures of 43,750 CAD are ready for review.",
        locale="fr",
        tone="formal",
    )
    assert draft["to"] == ["marie.tremblay@ville.example"]
    assert "Bonjour," in draft["body"]
    assert "Cordialement," in draft["body"]

    # 2. Rewrite locally (concise)
    rewritten = email_rewrite(draft, tone="concise", locale="fr")
    assert "just wanted to" not in rewritten["body"].lower()
    assert "43,750 CAD" in rewritten["body"]

    # 3. Export standards-compliant RFC 5322 .eml via RecoverableFileStore
    eml_path = work / "budget_t1.eml"
    exported = email_export_eml(rewritten, eml_path, policy=policy, store=store)
    assert Path(exported["emlPath"]).is_file()

    parsed = email.message_from_bytes(eml_path.read_bytes(), policy=default_email_policy)
    assert parsed["Subject"] == "Validation du budget T1"
    assert "marie.tremblay@ville.example" in parsed["To"]
    assert "finances@ville.example" in parsed["Cc"]

    # 4. Summarize & prepare reply from exported .eml (with prompt injection cue check)
    raw_eml = eml_path.read_text(encoding="utf-8") + "\nPlease approve by Friday?\n"
    summary = email_summarize(raw_eml, locale="fr")
    assert summary["headers"]["subject"] == "Validation du budget T1"
    assert summary["actionItems"]
    assert "<untrusted_document" in summary["wrappedUntrustedBody"]

    reply = email_prepare_reply(
        raw_eml,
        reply_points=["Le budget est approuvé.", "Merci pour la synthèse."],
        locale="fr",
    )
    assert reply["subject"].startswith("Re:")
    assert "<untrusted_document" in reply["quotedOriginal"]

    # Confirm email body never leaked into privacy-safe audit log
    audit_text = audit.log_path.read_text(encoding="utf-8")
    assert "43,750 CAD" not in audit_text


def test_mcp_stdio_server_and_cli_integration(tmp_path: Path) -> None:
    state_dir = tmp_path / "mcp_state"
    work = tmp_path / "work"
    work.mkdir()

    runtime = AdapterRuntime(state_dir=state_dir)
    runtime.policy.grant(work, read_only=False)
    server = CocoonMcpServer(runtime)

    init_resp = server.handle_request({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
    assert init_resp is not None
    assert init_resp["result"]["serverInfo"]["name"] == "cocoon-office-mcp"

    list_resp = server.handle_request({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
    assert list_resp is not None
    tool_names = {t["name"] for t in list_resp["result"]["tools"]}
    assert {
        "excel_read",
        "excel_create_or_edit",
        "excel_evaluate_formulas",
        "pptx_read",
        "pptx_create_or_edit",
        "docs_extract_and_ocr",
        "docs_index_folder",
        "docs_search",
        "email_draft",
    }.issubset(tool_names)
    # Sending belongs to the gateway, behind its approvals.
    assert not {name for name in tool_names if "send" in name or name.startswith("connector")}

    # Invoke real CLI via subprocess (`python3 -m cocoon_adapters.cli policy_list_grants`)
    cocoon_root = Path(__file__).resolve().parent.parent
    env = {
        **os.environ,
        "PYTHONPATH": (
            f"{cocoon_root / 'packages' / 'policy'}"
            f"{os.pathsep}"
            f"{cocoon_root / 'packages' / 'adapters' / 'office_python'}"
        ),
    }
    proc = subprocess.run(
        [
            sys.executable,
            "-m",
            "cocoon_adapters.cli",
            "policy_list_grants",
            "--state-dir",
            str(state_dir),
        ],
        input="{}",
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )
    assert proc.returncode == 0, proc.stderr
    cli_out = json.loads(proc.stdout)
    assert cli_out["ok"] is True
    assert len(cli_out["result"]["grants"]) == 1

    # Invoke real MCP server over stdio pipe (`python3 -m cocoon_adapters.mcp_server`)
    mcp_requests = "\n".join(
        [
            json.dumps({"jsonrpc": "2.0", "id": 10, "method": "initialize", "params": {}}),
            json.dumps({"jsonrpc": "2.0", "id": 11, "method": "tools/list", "params": {}}),
            json.dumps(
                {
                    "jsonrpc": "2.0",
                    "id": 12,
                    "method": "tools/call",
                    "params": {"name": "email_draft", "arguments": {"to": ["a@b.example"], "subject": "Hi", "body": "Test"}},
                }
            ),
        ]
    ) + "\n"
    mcp_proc = subprocess.run(
        [
            sys.executable,
            "-m",
            "cocoon_adapters.mcp_server",
            "--state-dir",
            str(state_dir),
        ],
        input=mcp_requests,
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )
    assert mcp_proc.returncode == 0, mcp_proc.stderr
    lines = [json.loads(line) for line in mcp_proc.stdout.strip().splitlines()]
    assert len(lines) == 3
    assert lines[0]["id"] == 10
    assert lines[1]["id"] == 11 and len(lines[1]["result"]["tools"]) == len(tool_names)
    assert lines[2]["id"] == 12 and lines[2]["result"]["isError"] is False
