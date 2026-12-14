"""JSON stdin/stdout CLI entry point (`python3 -m cocoon_adapters.cli <command>`)."""

from __future__ import annotations

import argparse
import json
import sys
from typing import Any, Callable

from cocoon_adapters.docs_ocr import extract_document
from cocoon_adapters.email_adapter import (
    email_draft,
    email_execute_approved_send,
    email_export_eml,
    email_prepare_reply,
    email_rewrite,
    email_send_request,
    email_summarize,
)
from cocoon_adapters.excel_adapter import (
    excel_create_or_edit,
    excel_evaluate_formulas,
    excel_read,
)
from cocoon_adapters.mcp_server import AdapterRuntime
from cocoon_adapters.pptx_adapter import pptx_create_or_edit, pptx_read
from cocoon_policy.approvals import ApprovalDecision, ApprovalRequiredError
from cocoon_policy.paths import PolicyError


def _build_handlers(rt: AdapterRuntime) -> dict[str, Callable[[dict[str, Any]], Any]]:
    def _parse_decision(raw: Any) -> ApprovalDecision | None:
        return ApprovalDecision.from_dict(raw) if isinstance(raw, dict) else None

    return {
        # Policy & revisions
        "policy_list_grants": lambda _a: {"grants": [g.to_dict() for g in rt.policy.list_grants()]},
        "policy_grant": lambda a: rt.policy.grant(
            a["path"],
            read_only=bool(a.get("readOnly", False)),
            kind=a.get("kind"),
        ).to_dict(),
        "policy_revoke": lambda a: {"revoked": rt.policy.revoke(str(a["grantId"]))},
        "revisions_list": lambda a: {
            "revisions": [r.to_dict() for r in rt.store.list_revisions(a.get("targetPath"))]
        },
        "revisions_restore": lambda a: rt.store.restore_revision(str(a["revisionId"])).to_dict(),
        "approval_decide": lambda a: rt.approvals.decide(
            str(a["requestId"]),
            approved=bool(a["approved"]),
            reason=a.get("reason"),
        ).to_dict(),
        # Excel
        "excel_read": lambda a: excel_read(a["path"], policy=rt.policy),
        "excel_create_or_edit": lambda a: excel_create_or_edit(
            a["path"],
            a["spec"],
            policy=rt.policy,
            store=rt.store,
            expected_sha256=a.get("expectedSha256"),
        ),
        "excel_evaluate_formulas": lambda a: excel_evaluate_formulas(a["path"], policy=rt.policy),
        # PowerPoint
        "pptx_read": lambda a: pptx_read(a["path"], policy=rt.policy),
        "pptx_create_or_edit": lambda a: pptx_create_or_edit(
            a["path"],
            a["spec"],
            policy=rt.policy,
            store=rt.store,
            template_path=a.get("templatePath"),
            expected_sha256=a.get("expectedSha256"),
        ),
        # Docs, OCR & Search
        "docs_extract_and_ocr": lambda a: extract_document(
            a["path"],
            policy=rt.policy,
            lang=str(a.get("lang", "eng+fra")),
            max_ocr_pages=int(a.get("maxOcrPages", 10)),
            start_page=int(a.get("startPage", 1)),
            tessdata_dir=rt.tessdata_dir,
        ),
        "docs_index_folder": lambda a: rt.search_index.index_folder(
            a["folderPath"],
            lang=str(a.get("lang", "eng+fra")),
            max_ocr_pages=int(a.get("maxOcrPages", 10)),
            recursive=bool(a.get("recursive", True)),
        ),
        "docs_search": lambda a: rt.search_index.search(
            str(a["query"]),
            limit=int(a.get("limit", 8)),
        ),
        # Email
        "email_draft": lambda a: email_draft(
            to=a["to"],
            subject=str(a["subject"]),
            body=str(a["body"]),
            cc=a.get("cc"),
            bcc=a.get("bcc"),
            sender=str(a.get("from", "user@local.cocoon")),
            locale=str(a.get("locale", "en")),
            tone=str(a.get("tone", "professional")),
            attachments=a.get("attachments"),
        ),
        "email_rewrite": lambda a: email_rewrite(
            a["draft"],
            tone=str(a.get("tone", "concise")),
            locale=str(a.get("locale", "en")),
            instructions=str(a.get("instructions", "")),
        ),
        "email_summarize": lambda a: email_summarize(
            str(a["rawEmail"]),
            locale=str(a.get("locale", "en")),
            source_path=str(a.get("sourcePath", "email_input")),
        ),
        "email_prepare_reply": lambda a: email_prepare_reply(
            str(a["originalEmail"]),
            reply_points=a["replyPoints"],
            locale=str(a.get("locale", "en")),
            tone=str(a.get("tone", "professional")),
        ),
        "email_export_eml": lambda a: email_export_eml(
            a["draft"],
            a["outputPath"],
            policy=rt.policy,
            store=rt.store,
            expected_sha256=a.get("expectedSha256"),
        ),
        "email_send_request": lambda a: email_send_request(
            a["draft"],
            approval_boundary=rt.approvals,
            connector_id=a.get("connectorId", "local"),
        ).to_dict(),
        "email_send": lambda a: email_execute_approved_send(
            a["draft"],
            decision=_parse_decision(a.get("decision")),
            approval_boundary=rt.approvals,
            connector_id=a.get("connectorId", "local"),
            audit_log=rt.audit_log,
        ),
        # Connectors
        "connector_list": lambda _a: {"connectors": rt.connectors.list_statuses()},
        "connector_connect": lambda a: rt.connectors.connect(
            str(a["connectorId"]),
            credentials=a.get("credentials"),
            account_hint=a.get("accountHint"),
            read_only=bool(a.get("readOnly", True)),
        ),
        "connector_disconnect": lambda a: rt.connectors.disconnect(
            str(a["connectorId"]),
            purge_credentials=bool(a.get("purgeCredentials", True)),
        ),
        "connector_set_read_only": lambda a: rt.connectors.set_read_only(
            str(a["connectorId"]),
            bool(a["readOnly"]),
        ),
        "connector_launch_spec": lambda a: rt.connectors.build_launch_spec(str(a["connectorId"])),
        "connector_read": lambda a: rt.connectors.execute_read(
            str(a["connectorId"]),
            tool_name=str(a["toolName"]),
            params=a.get("params"),
        ),
        "connector_external_action": lambda a: rt.connectors.execute_external_action(
            str(a["connectorId"]),
            action_type=a["actionType"],
            tool_name=str(a["toolName"]),
            target_description=str(a["targetDescription"]),
            payload=dict(a.get("payload") or {}),
            decision=_parse_decision(a.get("decision")),
        ),
    }


def dispatch_cli_command(
    command: str,
    payload: dict[str, Any],
    *,
    runtime: AdapterRuntime,
) -> tuple[int, dict[str, Any]]:
    handlers = _build_handlers(runtime)
    handler = handlers.get(command)
    if handler is None:
        return 2, {
            "ok": False,
            "error": {"code": "UnknownCommand", "message": f"Unknown CLI command: {command}"},
        }
    try:
        result = handler(payload)
        return 0, {"ok": True, "result": result}
    except ApprovalRequiredError as exc:
        err: dict[str, Any] = {"code": "ApprovalRequiredError", "message": str(exc)}
        if exc.pending_request is not None:
            err["pendingApproval"] = exc.pending_request.to_dict()
        return 3, {"ok": False, "error": err}
    except (PolicyError, ValueError, FileNotFoundError, IndexError, KeyError) as exc:
        return 1, {"ok": False, "error": {"code": type(exc).__name__, "message": str(exc)}}


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            try:
                reconfigure(encoding="utf-8")
            except Exception:
                pass
    parser = argparse.ArgumentParser(description="Cocoon JSON stdin/stdout adapter CLI")
    parser.add_argument("command", help="Adapter or policy command name")
    parser.add_argument("--state-dir", default=None, help="Private Cocoon state directory")
    parser.add_argument("--tessdata-dir", default=None, help="Override bundled tessdata directory")
    parser.add_argument("--input-json", default=None, help="Inline JSON payload (otherwise read stdin)")
    parser.add_argument(
        "--disable-os-keyring",
        action="store_true",
        help="Use 0o600 local key fallback instead of OS keychain",
    )
    args = parser.parse_args(argv)

    raw_input = args.input_json
    if raw_input is None:
        raw_input = sys.stdin.read().strip() if not sys.stdin.isatty() else "{}"
    try:
        payload = json.loads(raw_input or "{}")
        if not isinstance(payload, dict):
            raise ValueError("JSON input must be an object.")
    except Exception as exc:
        sys.stdout.write(
            json.dumps(
                {"ok": False, "error": {"code": "InvalidJsonInput", "message": str(exc)}},
                ensure_ascii=False,
            )
            + "\n"
        )
        return 2

    runtime = AdapterRuntime(
        state_dir=args.state_dir,
        use_os_keyring=not args.disable_os_keyring,
        tessdata_dir=args.tessdata_dir,
    )
    exit_code, response = dispatch_cli_command(args.command, payload, runtime=runtime)
    sys.stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
    sys.stdout.flush()
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
