"""Tests for offline email workflows, optional connectors, MCP server, and CLI."""

from __future__ import annotations

import email
import json
import os
import subprocess
import sys
from email.policy import default as default_email_policy
from pathlib import Path

import pytest

from cocoon_adapters.connectors import (
    PLAYWRIGHT_REQUIRED_FLAGS,
    ConnectorDisconnectedError,
    ConnectorPolicyError,
    ConnectorReadOnlyError,
    ConnectorRegistry,
)
from cocoon_adapters.email_adapter import (
    email_draft,
    email_execute_approved_send,
    email_export_eml,
    email_prepare_reply,
    email_rewrite,
    email_send_request,
    email_summarize,
)
from cocoon_adapters.mcp_server import AdapterRuntime, CocoonMcpServer
from cocoon_policy import (
    ApprovalBoundary,
    ApprovalRequiredError,
    EncryptedLocalStore,
    LocalAuditLog,
    PathPolicy,
    RecoverableFileStore,
)


def test_offline_email_workflows_eml_export_and_approval_gated_send(tmp_path: Path) -> None:
    work = tmp_path / "approved"
    work.mkdir()
    state = tmp_path / "state"
    audit = LocalAuditLog(state / "audit.jsonl")
    policy = PathPolicy()
    policy.grant(work, read_only=False)
    store = RecoverableFileStore(policy, state_dir=state, audit_log=audit)
    boundary = ApprovalBoundary(state_path=state / "approvals.json", audit_log=audit)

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

    # 5. Sending MUST be blocked without explicit approval
    with pytest.raises(ApprovalRequiredError) as exc_info:
        email_execute_approved_send(
            rewritten,
            decision=None,
            approval_boundary=boundary,
            audit_log=audit,
        )
    assert exc_info.value.pending_request is not None

    # Create approval request, approve, and execute through mock transport callback
    req = email_send_request(rewritten, approval_boundary=boundary)
    decision = boundary.decide(req.id, approved=True, reason="Reviewed by user")

    # Mutated draft after approval MUST be blocked
    mutated = {**rewritten, "to": ["intruder@evil.example"]}
    with pytest.raises(ApprovalRequiredError):
        email_execute_approved_send(
            mutated,
            decision=decision,
            approval_boundary=boundary,
            audit_log=audit,
        )

    sent_payloads: list[dict[str, object]] = []
    send_result = email_execute_approved_send(
        rewritten,
        decision=decision,
        approval_boundary=boundary,
        transport=lambda payload: (sent_payloads.append(payload), {"messageId": "local-1"})[1],
        audit_log=audit,
    )
    assert send_result["sent"] is True
    assert len(sent_payloads) == 1

    # Single-use token replay MUST fail
    with pytest.raises(ApprovalRequiredError):
        email_execute_approved_send(
            rewritten,
            decision=decision,
            approval_boundary=boundary,
            audit_log=audit,
        )

    # Confirm email body never leaked into privacy-safe audit log
    audit_text = audit.log_path.read_text(encoding="utf-8")
    assert "43,750 CAD" not in audit_text


def test_connectors_defaults_hardening_encrypted_creds_and_approval_gates(tmp_path: Path) -> None:
    state = tmp_path / "state"
    audit = LocalAuditLog(state / "audit.jsonl")
    crypto = EncryptedLocalStore(state / "secrets.enc.json", use_os_keyring=False)
    approvals = ApprovalBoundary(state_path=state / "approvals.json", audit_log=audit)
    registry = ConnectorRegistry(
        state_path=state / "connectors.json",
        crypto_store=crypto,
        approval_boundary=approvals,
        audit_log=audit,
    )

    # 1. All 3 connectors default to disconnected, read-only, optional=True
    statuses = {s["id"]: s for s in registry.list_statuses()}
    assert set(statuses.keys()) == {"google_workspace", "microsoft_365", "browser"}
    for status in statuses.values():
        assert status["connected"] is False
        assert status["readOnly"] is True
        assert status["optional"] is True

    # 2. Hardened launch specifications
    gw_spec = registry.build_launch_spec("google_workspace")
    assert "--read-only" in gw_spec["args"]
    assert "gappsscript" in gw_spec["disabledTools"]
    assert "appscript" not in gw_spec["enabledServices"]
    assert "gappsscript" not in gw_spec["enabledServices"]
    assert "appsscript" not in gw_spec["args"]
    assert "gappsscript" not in gw_spec["args"]

    m365_spec = registry.build_launch_spec("microsoft_365")
    assert "--read-only" in m365_spec["args"]

    pw_spec = registry.build_launch_spec("browser")
    for flag in PLAYWRIGHT_REQUIRED_FLAGS:
        assert flag in pw_spec["args"]
    assert "browser_run_code_unsafe" in pw_spec["disabledTools"]
    assert "browser_evaluate" in pw_spec["disabledTools"]
    assert pw_spec["env"]["PLAYWRIGHT_MCP_WEBMCP"] == "false"

    # 3. Disconnected reads and risky tools are strictly blocked
    with pytest.raises(ConnectorDisconnectedError):
        registry.execute_read("google_workspace", tool_name="search_gmail_messages")

    with pytest.raises(ConnectorPolicyError):
        registry.execute_read("browser", tool_name="browser_run_code_unsafe")
    with pytest.raises(ConnectorPolicyError):
        registry.execute_read("browser", tool_name="browser_evaluate")
    with pytest.raises(ConnectorPolicyError):
        registry.execute_read("google_workspace", tool_name="gappsscript")

    # 4. Connect Google Workspace with OAuth token stored encrypted (never plaintext on disk)
    secret_refresh = "gw-refresh-token-confidential-xyz"
    registry.connect(
        "google_workspace",
        credentials={"refresh_token": secret_refresh},
        account_hint="user@municipality.example",
        read_only=True,
    )
    assert registry.has_stored_credentials("google_workspace")
    assert secret_refresh not in (state / "secrets.enc.json").read_text(encoding="utf-8")
    assert secret_refresh not in (state / "connectors.json").read_text(encoding="utf-8")

    read_res = registry.execute_read(
        "google_workspace",
        tool_name="search_gmail_messages",
        params={"query": "budget"},
        executor=lambda tool, params: {"messages": [{"id": "m1", "subject": "Budget"}]},
    )
    assert read_res["result"]["messages"][0]["id"] == "m1"
    assert "<untrusted_document" in read_res["wrappedUntrustedResult"]

    # 5. Write action blocked while connector is read-only
    with pytest.raises(ConnectorReadOnlyError):
        registry.execute_external_action(
            "google_workspace",
            action_type="upload_file",
            tool_name="create_drive_file",
            target_description="Drive/Reports/q1.xlsx",
            payload={"name": "q1.xlsx"},
            decision=None,
        )

    # 6. Enable write mode -> still blocked without explicit ApprovalDecision!
    registry.set_read_only("google_workspace", False)
    with pytest.raises(ApprovalRequiredError):
        registry.execute_external_action(
            "google_workspace",
            action_type="upload_file",
            tool_name="create_drive_file",
            target_description="Drive/Reports/q1.xlsx",
            payload={"name": "q1.xlsx"},
            decision=None,
        )

    # Approve and execute successfully
    req = registry.request_external_action(
        "google_workspace",
        action_type="upload_file",
        tool_name="create_drive_file",
        target_description="Drive/Reports/q1.xlsx",
        payload={"name": "q1.xlsx"},
    )
    approved = approvals.decide(req.id, approved=True)
    exec_res = registry.execute_external_action(
        "google_workspace",
        action_type="upload_file",
        tool_name="create_drive_file",
        target_description="Drive/Reports/q1.xlsx",
        payload={"name": "q1.xlsx"},
        decision=approved,
        executor=lambda tool, params: {"fileId": "drv-123"},
    )
    assert exec_res["executed"] is True
    assert exec_res["result"]["fileId"] == "drv-123"

    # Playwright browser_submit also requires connected + writable + approval + never allows unsafe tools
    registry.connect("browser", read_only=False)
    with pytest.raises(ConnectorPolicyError):
        registry.execute_external_action(
            "browser",
            action_type="browser_submit",
            tool_name="browser_evaluate",
            target_description="https://portal.example",
            payload={"script": "alert(1)"},
            decision=None,
        )
    with pytest.raises(ApprovalRequiredError):
        registry.execute_external_action(
            "browser",
            action_type="browser_submit",
            tool_name="browser_click",
            target_description="Submit form on portal",
            payload={"selector": "#submit"},
            decision=None,
        )


def test_mcp_stdio_server_and_cli_integration(tmp_path: Path) -> None:
    state_dir = tmp_path / "mcp_state"
    work = tmp_path / "work"
    work.mkdir()

    runtime = AdapterRuntime(state_dir=state_dir, use_os_keyring=False)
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
        "email_send",
        "connector_status",
        "connector_read",
        "connector_external_action",
    }.issubset(tool_names)

    # Calling email_send via MCP without approval returns isError=True with pendingApproval
    send_resp = server.handle_request(
        {
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": "email_send",
                "arguments": {
                    "draft": {"to": ["a@b.example"], "subject": "Hi", "body": "Test"},
                },
            },
        }
    )
    assert send_resp is not None
    assert send_resp["result"]["isError"] is True
    err_json = json.loads(send_resp["result"]["content"][0]["text"])
    assert err_json["error"] == "approval_required"
    assert "pendingApproval" in err_json

    # Invoke real CLI via subprocess (`python3 -m cocoon_adapters.cli connector_list`)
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
            "connector_list",
            "--state-dir",
            str(state_dir),
            "--disable-os-keyring",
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
    assert len(cli_out["result"]["connectors"]) == 3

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
                    "params": {"name": "connector_status", "arguments": {}},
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
            "--disable-os-keyring",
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
    assert lines[1]["id"] == 11 and len(lines[1]["result"]["tools"]) >= 17
    assert lines[2]["id"] == 12 and lines[2]["result"]["isError"] is False
