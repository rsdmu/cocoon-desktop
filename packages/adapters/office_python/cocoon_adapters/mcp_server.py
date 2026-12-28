"""JSON-RPC 2.0 stdio MCP server exposing Cocoon's typed Python document and email tools."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, TextIO

from cocoon_adapters import on_use
from cocoon_policy.audit import LocalAuditLog
from cocoon_policy.paths import PathPolicy, PolicyError
from cocoon_policy.revisions import RecoverableFileStore

if TYPE_CHECKING:
    from cocoon_adapters.local_search import LocalSearchIndex

extract_document = on_use("docs_ocr", "extract_document")
email_draft = on_use("email_adapter", "email_draft")
email_export_eml = on_use("email_adapter", "email_export_eml")
email_prepare_reply = on_use("email_adapter", "email_prepare_reply")
email_rewrite = on_use("email_adapter", "email_rewrite")
email_summarize = on_use("email_adapter", "email_summarize")
excel_create_or_edit = on_use("excel_adapter", "excel_create_or_edit")
excel_evaluate_formulas = on_use("excel_adapter", "excel_evaluate_formulas")
excel_read = on_use("excel_adapter", "excel_read")
pptx_create_or_edit = on_use("pptx_adapter", "pptx_create_or_edit")
pptx_read = on_use("pptx_adapter", "pptx_read")

MCP_PROTOCOL_VERSION = "2024-11-05"
SERVER_INFO = {"name": "cocoon-office-mcp", "version": "0.1.0"}


def default_state_dir() -> Path:
    env_dir = os.environ.get("COCOON_STATE_DIR")
    if env_dir:
        return Path(env_dir).expanduser()
    return Path.home() / ".cocoon"


class AdapterRuntime:
    """Shared local runtime wiring PathPolicy, RecoverableFileStore and Search."""

    def __init__(
        self,
        state_dir: str | Path | None = None,
        *,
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

    def search_index(self, index_path: str | None = None) -> LocalSearchIndex:
        """The index at a granted path, or this runtime's own. Opened when asked for: it writes a file."""
        place = self.policy.resolve_and_check(index_path, write=True) if index_path else self.state_dir / "search_index.sqlite3"
        from cocoon_adapters.local_search import LocalSearchIndex

        return LocalSearchIndex(place, policy=self.policy, tessdata_dir=self.tessdata_dir)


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
            "docs_index_folder": lambda a: runtime.search_index(a.get("indexPath")).index_folder(
                a["folderPath"],
                lang=str(a.get("lang", "eng+fra")),
                max_ocr_pages=int(a.get("maxOcrPages", 10)),
                recursive=bool(a.get("recursive", True)),
                seconds=a.get("seconds"),
            ),
            "docs_search": lambda a: runtime.search_index(a.get("indexPath")).search(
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
        }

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
    args = parser.parse_args(argv)
    runtime = AdapterRuntime(
        state_dir=args.state_dir,
        tessdata_dir=args.tessdata_dir,
    )
    CocoonMcpServer(runtime).serve_stdio()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
