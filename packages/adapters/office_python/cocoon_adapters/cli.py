"""JSON stdin/stdout CLI entry point (`python3 -m cocoon_adapters.cli <command>`)."""

from __future__ import annotations

import argparse
import json
import sys
from typing import Any, Callable

from cocoon_adapters import on_use
from cocoon_adapters.mcp_server import AdapterRuntime
from cocoon_policy.paths import PolicyError

extract_document = on_use("docs_ocr", "extract_document")
email_draft = on_use("email_adapter", "email_draft")
email_export_eml = on_use("email_adapter", "email_export_eml")
email_prepare_reply = on_use("email_adapter", "email_prepare_reply")
email_rewrite = on_use("email_adapter", "email_rewrite")
email_summarize = on_use("email_adapter", "email_summarize")
excel_create_or_edit = on_use("excel_adapter", "excel_create_or_edit")
excel_evaluate_formulas = on_use("excel_adapter", "excel_evaluate_formulas")
excel_read = on_use("excel_adapter", "excel_read")
excel_read_model = on_use("excel_model", "excel_read_model")
excel_write_model = on_use("excel_model", "excel_write_model")
pdf_blanks_read = on_use("pdf_blanks", "pdf_blanks_read")
pdf_form_read = on_use("pdf_form", "pdf_form_read")
pdf_form_write = on_use("pdf_form", "pdf_form_write")
pptx_create_or_edit = on_use("pptx_adapter", "pptx_create_or_edit")
pptx_read = on_use("pptx_adapter", "pptx_read")
pptx_read_model = on_use("pptx_model", "pptx_read_model")
pptx_write_model = on_use("pptx_model", "pptx_write_model")


def _read_document(rt: AdapterRuntime, a: dict[str, Any]) -> dict[str, Any]:
    out = extract_document(
        a["path"],
        policy=rt.policy,
        lang=str(a.get("lang", "eng+fra")),
        max_ocr_pages=int(a.get("maxOcrPages", 10)),
        start_page=int(a.get("startPage", 1)),
        tessdata_dir=rt.tessdata_dir,
    )
    if a.get("form"):
        try:
            out["form"] = pdf_form_read(a["path"], policy=rt.policy)
        except Exception:  # The pages were read: a form that cannot be is no reason to refuse them.
            out["form"] = {"fields": [], "why": "unread"}
    return out


def _build_handlers(rt: AdapterRuntime) -> dict[str, Callable[[dict[str, Any]], Any]]:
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
        "excel_read_model": lambda a: excel_read_model(a["path"], policy=rt.policy),
        "excel_write_model": lambda a: excel_write_model(a["path"], a["spec"], policy=rt.policy),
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
        "pptx_read_model": lambda a: pptx_read_model(a["path"], policy=rt.policy),
        "pptx_write_model": lambda a: pptx_write_model(a["path"], a["spec"], policy=rt.policy),
        # Docs, OCR & Search
        "docs_extract_and_ocr": lambda a: _read_document(rt, a),
        "pdf_blanks_read": lambda a: pdf_blanks_read(a["path"], policy=rt.policy),
        "pdf_form_write": lambda a: pdf_form_write(a["path"], a["source"], a["values"], policy=rt.policy),
        "docs_index_folder": lambda a: rt.search_index(a.get("indexPath")).index_folder(
            a["folderPath"],
            lang=str(a.get("lang", "eng+fra")),
            max_ocr_pages=int(a.get("maxOcrPages", 10)),
            recursive=bool(a.get("recursive", True)),
            seconds=a.get("seconds"),
        ),
        "docs_search": lambda a: rt.search_index(a.get("indexPath")).search(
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
        tessdata_dir=args.tessdata_dir,
    )
    exit_code, response = dispatch_cli_command(args.command, payload, runtime=runtime)
    sys.stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
    sys.stdout.flush()
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
