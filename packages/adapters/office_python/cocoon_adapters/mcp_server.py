"""JSON-RPC 2.0 stdio MCP server exposing Cocoon's typed Python document, email, and connector tools."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any, Callable, TextIO

from cocoon_adapters.connectors import ConnectorRegistry
from cocoon_adapters.docs_ocr import extract_document
from cocoon_adapters.email_adapter import (
    email_draft,
    email_execute_approved_send,
    email_export_eml,
    email_prepare_reply,
    email_rewrite,
    email_summarize,
)
from cocoon_adapters.excel_adapter import (
    excel_create_or_edit,
    excel_evaluate_formulas,
    excel_read,
)
from cocoon_adapters.local_search import LocalSearchIndex
from cocoon_adapters.pptx_adapter import pptx_create_or_edit, pptx_read
from cocoon_policy.approvals import ApprovalBoundary, ApprovalDecision, ApprovalRequiredError
from cocoon_policy.audit import LocalAuditLog
from cocoon_policy.crypto_store import EncryptedLocalStore
from cocoon_policy.paths import PathPolicy, PolicyError
from cocoon_policy.revisions import RecoverableFileStore

MCP_PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {"name": "cocoon-office-mcp", "version": "0.1.0"}


def default_state_dir() -> Path:
    env_dir = os.environ.get("COCOON_STATE_DIR")
    if env_dir:
        return Path(env_dir).expanduser()
    return Path.home() / ".cocoon"


class AdapterRuntime:
    """Shared local runtime wiring PathPolicy, RecoverableFileStore, Search, Approvals, and Connectors."""

    def __init__(
        self,
        state_dir: str | Path | None = None,
        *,
        use_os_keyring: bool = True,
        tessdata_dir: str | Path | None = None,
    ) -> None:
        self.state_dir = Path(state_dir).expanduser() if state_dir else default_state_dir()
        self.state_dir.mkdir(parents=True, exist_ok=True)
        self.tessdata_dir = Path(tessdata_dir).expanduser() if tessdata_dir else None

        self.audit_log = LocalAuditLog(self.state_dir / "audit.jsonl")
        self.policy = PathPolicy(registry_path=self.state_dir / "grants.json")
        self.store = RecoverableFileStore(
            self.policy,
            state_dir=self.state_dir,
            audit_log=self.audit_log,
        )
        self.approvals = ApprovalBoundary(
            state_path=self.state_dir / "approvals.json",
            audit_log=self.audit_log,
        )
        self.crypto = EncryptedLocalStore(
            self.state_dir / "secrets.enc.json",
            use_os_keyring=use_os_keyring,
            allow_local_fallback=True,
        )
        self.search_index = LocalSearchIndex(
            self.state_dir / "search_index.sqlite3",
            policy=self.policy,
            tessdata_dir=self.tessdata_dir,
        )
        self.connectors = ConnectorRegistry(
            state_path=self.state_dir / "connectors.json",
            crypto_store=self.crypto,
            approval_boundary=self.approvals,
            audit_log=self.audit_log,
        )


TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "name": "excel_read",
        "description": "Read sheets, cells, formulas, calculated values, tables, and charts from an XLSX workbook.",
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["path"],
            "properties": {"path": {"type": "string"}},
        },
    },
    {
        "name": "excel_create_or_edit",
        "description": "Create or edit an XLSX workbook with tables, formatting, bar/line/pie charts, and formulas.",
        "annotations": {"readOnlyHint": False, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["path", "spec"],
            "properties": {
                "path": {"type": "string"},
                "spec": {"type": "object"},
                "expectedSha256": {"type": "string"},
            },
        },
    },
    {
        "name": "excel_evaluate_formulas",
        "description": "Evaluate declared Excel formulas locally and report unsupported or blocked formulas.",
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["path"],
            "properties": {"path": {"type": "string"}},
        },
    },
    {
        "name": "pptx_read",
        "description": "Inspect slides, layouts, text boxes, tables, pictures, and charts in a PPTX deck.",
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["path"],
            "properties": {"path": {"type": "string"}},
        },
    },
    {
        "name": "pptx_create_or_edit",
        "description": "Create or update template-based PPTX slides with text, images, tables, and editable charts.",
        "annotations": {"readOnlyHint": False, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["path", "spec"],
            "properties": {
                "path": {"type": "string"},
                "spec": {"type": "object"},
                "templatePath": {"type": "string"},
                "expectedSha256": {"type": "string"},
            },
        },
    },
    {
        "name": "docs_extract_and_ocr",
        "description": "Extract text from PDF/Office/text files or run bounded offline EN/FR Tesseract OCR with citations.",
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["path"],
            "properties": {
                "path": {"type": "string"},
                "lang": {"type": "string", "default": "eng+fra"},
                "maxOcrPages": {"type": "integer", "default": 10},
                "startPage": {"type": "integer", "default": 1},
            },
        },
    },
    {
        "name": "docs_index_folder",
        "description": "Index an approved local folder into Cocoon's private hybrid SQLite FTS5 search index.",
        "annotations": {"readOnlyHint": False, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["folderPath"],
            "properties": {
                "folderPath": {"type": "string"},
                "lang": {"type": "string", "default": "eng+fra"},
                "maxOcrPages": {"type": "integer", "default": 10},
                "recursive": {"type": "boolean", "default": True},
            },
        },
    },
    {
        "name": "docs_search",
        "description": "Search indexed approved folders and return verifiable source paths and page/line citations.",
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["query"],
            "properties": {
                "query": {"type": "string"},
                "limit": {"type": "integer", "default": 8},
            },
        },
    },
    {
        "name": "email_draft",
        "description": "Compose an offline email draft locally.",
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["to", "subject", "body"],
            "properties": {
                "to": {"type": ["array", "string"]},
                "cc": {"type": ["array", "string"]},
                "subject": {"type": "string"},
                "body": {"type": "string"},
                "locale": {"type": "string", "default": "en"},
                "tone": {"type": "string", "default": "professional"},
            },
        },
    },
    {
        "name": "email_rewrite",
        "description": "Rewrite or condense an email draft locally offline.",
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["draft"],
            "properties": {
                "draft": {"type": ["object", "string"]},
                "tone": {"type": "string", "default": "concise"},
                "locale": {"type": "string", "default": "en"},
                "instructions": {"type": "string"},
            },
        },
    },
    {
        "name": "email_summarize",
        "description": "Summarize an email or thread offline and quarantine untrusted text.",
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["rawEmail"],
            "properties": {
                "rawEmail": {"type": "string"},
                "locale": {"type": "string", "default": "en"},
            },
        },
    },
    {
        "name": "email_prepare_reply",
        "description": "Prepare a local reply draft from an original email.",
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["originalEmail", "replyPoints"],
            "properties": {
                "originalEmail": {"type": "string"},
                "replyPoints": {"type": ["array", "string"]},
                "locale": {"type": "string", "default": "en"},
                "tone": {"type": "string", "default": "professional"},
            },
        },
    },
    {
        "name": "email_export_eml",
        "description": "Export a standard RFC 5322 .eml file through RecoverableFileStore.",
        "annotations": {"readOnlyHint": False, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {
            "type": "object",
            "required": ["draft", "outputPath"],
            "properties": {
                "draft": {"type": "object"},
                "outputPath": {"type": "string"},
                "expectedSha256": {"type": "string"},
            },
        },
    },
    {
        "name": "email_send",
        "description": "Send an email; strictly blocked unless presented with an explicit user approval decision.",
        "annotations": {"readOnlyHint": False, "destructiveHint": True, "openWorldHint": True},
        "inputSchema": {
            "type": "object",
            "required": ["draft"],
            "properties": {
                "draft": {"type": "object"},
                "connectorId": {"type": "string", "default": "local"},
                "decision": {"type": "object"},
            },
        },
    },
    {
        "name": "connector_status",
        "description": "List optional connector statuses (disconnected and read-only by default).",
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": False},
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "connector_read",
        "description": "Read items from an explicitly connected optional connector.",
        "annotations": {"readOnlyHint": True, "destructiveHint": False, "openWorldHint": True},
        "inputSchema": {
            "type": "object",
            "required": ["connectorId", "toolName"],
            "properties": {
                "connectorId": {"type": "string"},
                "toolName": {"type": "string"},
                "params": {"type": "object"},
            },
        },
    },
    {
        "name": "connector_external_action",
        "description": "Execute an external connector write/upload/share/delete/submit; strictly approval-gated.",
        "annotations": {"readOnlyHint": False, "destructiveHint": True, "openWorldHint": True},
        "inputSchema": {
            "type": "object",
            "required": ["connectorId", "actionType", "toolName", "targetDescription", "payload"],
            "properties": {
                "connectorId": {"type": "string"},
                "actionType": {"type": "string"},
                "toolName": {"type": "string"},
                "targetDescription": {"type": "string"},
                "payload": {"type": "object"},
                "decision": {"type": "object"},
            },
        },
    },
]


class CocoonMcpServer:
    """Minimal, deterministic JSON-RPC 2.0 stdio MCP server for Cocoon tools."""

    def __init__(self, runtime: AdapterRuntime) -> None:
        self.runtime = runtime
        self._dispatch: dict[str, Callable[[dict[str, Any]], Any]] = {
            "excel_read": lambda a: excel_read(a["path"], policy=runtime.policy),
            "excel_create_or_edit": lambda a: excel_create_or_edit(
                a["path"],
                a["spec"],
                policy=runtime.policy,
                store=runtime.store,
                expected_sha256=a.get("expectedSha256"),
            ),
            "excel_evaluate_formulas": lambda a: excel_evaluate_formulas(
                a["path"], policy=runtime.policy
            ),
            "pptx_read": lambda a: pptx_read(a["path"], policy=runtime.policy),
            "pptx_create_or_edit": lambda a: pptx_create_or_edit(
                a["path"],
                a["spec"],
                policy=runtime.policy,
                store=runtime.store,
                template_path=a.get("templatePath"),
                expected_sha256=a.get("expectedSha256"),
            ),
            "docs_extract_and_ocr": lambda a: extract_document(
                a["path"],
                policy=runtime.policy,
                lang=str(a.get("lang", "eng+fra")),
                max_ocr_pages=int(a.get("maxOcrPages", 10)),
                start_page=int(a.get("startPage", 1)),
                tessdata_dir=runtime.tessdata_dir,
            ),
            "docs_index_folder": lambda a: runtime.search_index.index_folder(
                a["folderPath"],
                lang=str(a.get("lang", "eng+fra")),
                max_ocr_pages=int(a.get("maxOcrPages", 10)),
                recursive=bool(a.get("recursive", True)),
            ),
            "docs_search": lambda a: runtime.search_index.search(
                str(a["query"]),
                limit=int(a.get("limit", 8)),
            ),
            "email_draft": lambda a: email_draft(
                to=a["to"],
                subject=str(a["subject"]),
                body=str(a["body"]),
                cc=a.get("cc"),
                bcc=a.get("bcc"),
                locale=str(a.get("locale", "en")),
                tone=str(a.get("tone", "professional")),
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
                policy=runtime.policy,
                store=runtime.store,
                expected_sha256=a.get("expectedSha256"),
            ),
            "email_send": self._call_email_send,
            "connector_status": lambda _a: {"connectors": runtime.connectors.list_statuses()},
            "connector_read": lambda a: runtime.connectors.execute_read(
                str(a["connectorId"]),
                tool_name=str(a["toolName"]),
                params=a.get("params"),
            ),
            "connector_external_action": self._call_connector_external,
        }

    def _call_email_send(self, args: dict[str, Any]) -> Any:
        raw_decision = args.get("decision")
        decision = ApprovalDecision.from_dict(raw_decision) if isinstance(raw_decision, dict) else None
        return email_execute_approved_send(
            args["draft"],
            decision=decision,
            approval_boundary=self.runtime.approvals,
            connector_id=args.get("connectorId", "local"),
            audit_log=self.runtime.audit_log,
        )

    def _call_connector_external(self, args: dict[str, Any]) -> Any:
        raw_decision = args.get("decision")
        decision = ApprovalDecision.from_dict(raw_decision) if isinstance(raw_decision, dict) else None
        return self.runtime.connectors.execute_external_action(
            str(args["connectorId"]),
            action_type=args["actionType"],
            tool_name=str(args["toolName"]),
            target_description=str(args["targetDescription"]),
            payload=dict(args.get("payload") or {}),
            decision=decision,
        )

    def handle_request(self, message: dict[str, Any]) -> dict[str, Any] | None:
        req_id = message.get("id")
        method = str(message.get("method", ""))
        params = message.get("params") or {}

        if method == "notifications/initialized":
            return None
        if method == "ping":
            return {"jsonrpc": "2.0", "id": req_id, "result": {}}
        if method == "initialize":
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": MCP_PROTOCOL_VERSION,
                    "capabilities": {"tools": {}},
                    "serverInfo": SERVER_INFO,
                },
            }
        if method == "tools/list":
            return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOL_DEFINITIONS}}
        if method == "tools/call":
            tool_name = str(params.get("name", ""))
            arguments = dict(params.get("arguments") or {})
            handler = self._dispatch.get(tool_name)
            if handler is None:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32601, "message": f"Unknown tool: {tool_name}"},
                }
            try:
                output = handler(arguments)
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": json.dumps(output, ensure_ascii=False)}],
                        "isError": False,
                    },
                }
            except ApprovalRequiredError as exc:
                err_payload: dict[str, Any] = {
                    "error": "approval_required",
                    "message": str(exc),
                }
                if exc.pending_request is not None:
                    err_payload["pendingApproval"] = exc.pending_request.to_dict()
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": json.dumps(err_payload, ensure_ascii=False)}],
                        "isError": True,
                    },
                }
            except (PolicyError, ValueError, FileNotFoundError, IndexError, KeyError) as exc:
                err_payload = {"error": type(exc).__name__, "message": str(exc)}
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": json.dumps(err_payload, ensure_ascii=False)}],
                        "isError": True,
                    },
                }

        return {
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {"code": -32601, "message": f"Method not found: {method}"},
        }

    def serve_stdio(self, stdin: TextIO = sys.stdin, stdout: TextIO = sys.stdout) -> None:
        """Serve newline-delimited JSON-RPC 2.0 messages over stdio."""
        for raw_line in stdin:
            line = raw_line.strip()
            if not line:
                continue
            try:
                message = json.loads(line)
            except json.JSONDecodeError as exc:
                response = {
                    "jsonrpc": "2.0",
                    "id": None,
                    "error": {"code": -32700, "message": f"Parse error: {exc}"},
                }
            else:
                response = self.handle_request(message)
            if response is not None:
                stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
                stdout.flush()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Cocoon JSON-RPC 2.0 stdio MCP server")
    parser.add_argument("--state-dir", default=None, help="Private Cocoon state directory")
    parser.add_argument("--tessdata-dir", default=None, help="Override bundled tessdata directory")
    parser.add_argument(
        "--disable-os-keyring",
        action="store_true",
        help="Use 0o600 local key fallback instead of OS keychain (headless/testing)",
    )
    args = parser.parse_args(argv)
    runtime = AdapterRuntime(
        state_dir=args.state_dir,
        use_os_keyring=not args.disable_os_keyring,
        tessdata_dir=args.tessdata_dir,
    )
    CocoonMcpServer(runtime).serve_stdio()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
