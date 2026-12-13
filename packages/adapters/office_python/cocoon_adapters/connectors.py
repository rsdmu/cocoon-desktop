"""Optional external connector bridges (Google Workspace, Microsoft 365, Playwright Browser).

All connectors are strictly opt-in, disconnected by default, start in read-only mode,
persist credentials only via `EncryptedLocalStore`, disable risky upstream tools,
and require explicit single-use approval via `ApprovalBoundary` before any external write.
"""

from __future__ import annotations

import json
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Literal

from cocoon_adapters._upstream import locate_upstream_paths
from cocoon_policy.approvals import (
    EXTERNAL_ACTION_TYPES,
    ApprovalBoundary,
    ApprovalDecision,
    ExternalActionType,
    PendingApprovalRequest,
    UntrustedDataGuard,
)
from cocoon_policy.audit import LocalAuditLog
from cocoon_policy.crypto_store import EncryptedLocalStore
from cocoon_policy.paths import PolicyError

OptionalConnectorId = Literal["google_workspace", "microsoft_365", "browser"]

BLOCKED_CONNECTOR_TOOLS: dict[OptionalConnectorId, frozenset[str]] = {
    "google_workspace": frozenset(
        {
            "gappsscript",
            "appscript",
            "appsscript",
            "run_script_function",
            "create_script_project",
            "update_script_content",
            "deploy_script",
        }
    ),
    "microsoft_365": frozenset(
        {
            "run_powershell",
            "execute_graph_raw_admin",
            "grant_tenant_admin_consent",
        }
    ),
    "browser": frozenset(
        {
            "browser_run_code_unsafe",
            "browser_evaluate",
            "browser_install",
        }
    ),
}

PLAYWRIGHT_REQUIRED_FLAGS: tuple[str, ...] = (
    "--isolated",
    "--headless",
    "--no-webmcp",
)


class ConnectorError(PolicyError):
    """Base error for optional external connector policy violations."""


class ConnectorDisconnectedError(ConnectorError):
    """Raised when an operation targets a connector that is not explicitly connected."""


class ConnectorReadOnlyError(ConnectorError):
    """Raised when a write action is attempted while a connector is in read-only mode."""


class ConnectorPolicyError(ConnectorError):
    """Raised when a disabled or unsafe upstream connector tool/surface is requested."""


@dataclass(frozen=True)
class ConnectorMetadata:
    id: OptionalConnectorId
    name_en: str
    name_fr: str
    description_en: str
    description_fr: str
    upstream_repo: str
    upstream_version: str
    upstream_license: str


CONNECTOR_CATALOG: dict[OptionalConnectorId, ConnectorMetadata] = {
    "google_workspace": ConnectorMetadata(
        id="google_workspace",
        name_en="Google Workspace",
        name_fr="Google Workspace",
        description_en="Optional Gmail, Drive, Docs, Sheets, Slides, and Calendar access (read-only by default; Apps Script disabled).",
        description_fr="Accès optionnel à Gmail, Drive, Docs, Sheets, Slides et Agenda (lecture seule par défaut ; Apps Script désactivé).",
        upstream_repo="repos/google_workspace_mcp-main",
        upstream_version="2.10.1",
        upstream_license="MIT",
    ),
    "microsoft_365": ConnectorMetadata(
        id="microsoft_365",
        name_en="Microsoft 365",
        name_fr="Microsoft 365",
        description_en="Optional Outlook, OneDrive, and Calendar access via Microsoft Graph (read-only by default).",
        description_fr="Accès optionnel à Outlook, OneDrive et Calendrier via Microsoft Graph (lecture seule par défaut).",
        upstream_repo="repos/ms-365-mcp-server-main",
        upstream_version="0.0.0-development",
        upstream_license="MIT",
    ),
    "browser": ConnectorMetadata(
        id="browser",
        name_en="Isolated Browser (Playwright)",
        name_fr="Navigateur isolé (Playwright)",
        description_en="Optional isolated headless browser with WebMCP and unsafe JS execution disabled.",
        description_fr="Navigateur sans tête isolé optionnel avec WebMCP et exécution JS non sécurisée désactivés.",
        upstream_repo="repos/playwright-mcp-main",
        upstream_version="0.0.87",
        upstream_license="Apache-2.0",
    ),
}


def _validate_connector_id(connector_id: str) -> OptionalConnectorId:
    if connector_id not in CONNECTOR_CATALOG:
        raise ConnectorPolicyError(f"Unknown connector ID: {connector_id!r}")
    return connector_id  # type: ignore[return-value]


def _check_tool_allowed(connector_id: OptionalConnectorId, tool_name: str) -> None:
    norm = tool_name.strip().lower()
    blocked = BLOCKED_CONNECTOR_TOOLS[connector_id]
    if norm in blocked or any(
        norm.startswith(prefix) for prefix in ("gappsscript", "appscript", "appsscript")
    ):
        raise ConnectorPolicyError(
            f"Tool {tool_name!r} is explicitly disabled by Cocoon security policy for {connector_id}."
        )


class ConnectorRegistry:
    """Manages optional connectors with secure defaults, encrypted tokens, and approval gates."""

    def __init__(
        self,
        *,
        state_path: str | Path,
        crypto_store: EncryptedLocalStore,
        approval_boundary: ApprovalBoundary,
        audit_log: LocalAuditLog | None = None,
    ) -> None:
        self._state_path = Path(state_path).expanduser()
        self._state_path.parent.mkdir(parents=True, exist_ok=True)
        self._crypto = crypto_store
        self._approvals = approval_boundary
        self._audit = audit_log
        self._state: dict[OptionalConnectorId, dict[str, Any]] = self._default_state()
        if self._state_path.exists():
            self._load_state()

    @staticmethod
    def _default_state() -> dict[OptionalConnectorId, dict[str, Any]]:
        return {
            cid: {
                "connected": False,
                "readOnly": True,
                "accountHint": None,
            }
            for cid in CONNECTOR_CATALOG
        }

    def list_statuses(self) -> list[dict[str, Any]]:
        """Return status list matching `ConnectorStatus` in `packages/shared/src/types.ts`."""
        statuses: list[dict[str, Any]] = []
        for cid, meta in CONNECTOR_CATALOG.items():
            st = self._state[cid]
            entry: dict[str, Any] = {
                "id": cid,
                "nameEn": meta.name_en,
                "nameFr": meta.name_fr,
                "connected": bool(st["connected"]),
                "readOnly": bool(st["readOnly"]),
                "optional": True,
                "descriptionEn": meta.description_en,
                "descriptionFr": meta.description_fr,
                "upstream": {
                    "repo": meta.upstream_repo,
                    "version": meta.upstream_version,
                    "license": meta.upstream_license,
                },
                "disabledTools": sorted(BLOCKED_CONNECTOR_TOOLS[cid]),
            }
            if st.get("accountHint"):
                entry["accountHint"] = str(st["accountHint"])
            statuses.append(entry)
        return statuses

    def get_status(self, connector_id: str) -> dict[str, Any]:
        cid = _validate_connector_id(connector_id)
        for item in self.list_statuses():
            if item["id"] == cid:
                return item
        raise ConnectorPolicyError(f"Connector status unavailable: {cid}")

    def connect(
        self,
        connector_id: str,
        *,
        credentials: dict[str, Any] | None = None,
        account_hint: str | None = None,
        read_only: bool = True,
    ) -> dict[str, Any]:
        """Connect an optional connector, storing credentials exclusively in `EncryptedLocalStore`."""
        cid = _validate_connector_id(connector_id)
        if credentials is not None:
            self._crypto.set_secret(f"connector:{cid}:credentials", credentials)
        self._state[cid] = {
            "connected": True,
            "readOnly": bool(read_only),
            "accountHint": account_hint,
        }
        self._save_state()
        if self._audit:
            self._audit.record(
                action="connector_connect",
                safety_class="external_action",
                decision="allowed",
                outcome="connected",
                connector_id=cid,
                reason=f"Connected {cid} (readOnly={bool(read_only)})",
            )
        return self.get_status(cid)

    def disconnect(self, connector_id: str, *, purge_credentials: bool = True) -> dict[str, Any]:
        cid = _validate_connector_id(connector_id)
        if purge_credentials:
            self._crypto.delete_secret(f"connector:{cid}:credentials")
        self._state[cid] = {
            "connected": False,
            "readOnly": True,
            "accountHint": None,
        }
        self._save_state()
        if self._audit:
            self._audit.record(
                action="connector_disconnect",
                safety_class="local_write_recoverable",
                decision="allowed",
                outcome="disconnected",
                connector_id=cid,
                reason=f"Disconnected {cid}",
            )
        return self.get_status(cid)

    def set_read_only(self, connector_id: str, read_only: bool) -> dict[str, Any]:
        cid = _validate_connector_id(connector_id)
        self._state[cid]["readOnly"] = bool(read_only)
        self._save_state()
        return self.get_status(cid)

    def has_stored_credentials(self, connector_id: str) -> bool:
        cid = _validate_connector_id(connector_id)
        return self._crypto.get_secret(f"connector:{cid}:credentials") is not None

    def build_launch_spec(self, connector_id: str) -> dict[str, Any]:
        """Return hardened stdio MCP launch spec for upstream connector supervision."""
        cid = _validate_connector_id(connector_id)
        st = self._state[cid]
        upstream = locate_upstream_paths()
        read_only = bool(st["readOnly"])
        disabled_tools = sorted(BLOCKED_CONNECTOR_TOOLS[cid])

        if cid == "google_workspace":
            enabled_services = ["gmail", "drive", "docs", "sheets", "slides", "calendar"]
            disabled_script_tools = [
                "create_script_project",
                "deploy_script",
                "run_script_function",
                "update_script_content",
            ]
            args = [
                str(upstream.google_workspace_mcp / "main.py"),
                "--transport",
                "stdio",
                "--tool-tier",
                "core",
                "--tools",
                *enabled_services,
                "--disabled-tools",
                *disabled_script_tools,
            ]
            if read_only:
                args.append("--read-only")
            return {
                "connectorId": cid,
                "command": "python3",
                "args": args,
                "cwd": str(upstream.google_workspace_mcp),
                "readOnly": read_only,
                "enabledServices": enabled_services,
                "disabledTools": disabled_tools,
                "excludedServices": ["appscript", "gappsscript"],
            }

        if cid == "microsoft_365":
            entry = upstream.ms_365_mcp / "dist" / "index.js"
            args = [
                str(entry),
                "--preset",
                "mail,files,calendar",
            ]
            if read_only:
                args.append("--read-only")
            return {
                "connectorId": cid,
                "command": "node",
                "args": args,
                "cwd": str(upstream.ms_365_mcp),
                "readOnly": read_only,
                "disabledTools": disabled_tools,
            }

        # Playwright Browser: ALWAYS enforces --isolated --headless --no-webmcp
        # and disables browser_run_code_unsafe & browser_evaluate.
        args = [
            str(upstream.playwright_mcp / "cli.js"),
            *PLAYWRIGHT_REQUIRED_FLAGS,
        ]
        return {
            "connectorId": cid,
            "command": "node",
            "args": args,
            "cwd": str(upstream.playwright_mcp),
            "readOnly": read_only,
            "env": {
                "PLAYWRIGHT_MCP_ISOLATED": "true",
                "PLAYWRIGHT_MCP_HEADLESS": "true",
                "PLAYWRIGHT_MCP_WEBMCP": "false",
            },
            "disabledTools": disabled_tools,
        }

    def execute_read(
        self,
        connector_id: str,
        *,
        tool_name: str,
        params: dict[str, Any] | None = None,
        executor: Callable[[str, dict[str, Any]], dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Run a read-only connector tool after enforcing connection and disabled-tool checks."""
        cid = _validate_connector_id(connector_id)
        _check_tool_allowed(cid, tool_name)
        if not self._state[cid]["connected"]:
            raise ConnectorDisconnectedError(
                f"Connector {cid!r} is disconnected. Connect it explicitly before reading."
            )
        call_params = dict(params or {})
        raw_result = (
            executor(tool_name, call_params)
            if executor is not None
            else {
                "connectorId": cid,
                "tool": tool_name,
                "readOnly": bool(self._state[cid]["readOnly"]),
                "items": [],
            }
        )
        wrapped_preview = UntrustedDataGuard.wrap_untrusted_document(
            json.dumps(raw_result, ensure_ascii=False),
            source_path=f"connector://{cid}/{tool_name}",
            file_type="connector_read",
        )
        if self._audit:
            self._audit.record(
                action="connector_read",
                safety_class="read_only",
                decision="allowed",
                outcome="succeeded",
                connector_id=cid,
                metadata={"tool_name": tool_name},
            )
        return {
            "connectorId": cid,
            "tool": tool_name,
            "result": raw_result,
            "wrappedUntrustedResult": wrapped_preview,
        }

    def request_external_action(
        self,
        connector_id: str,
        *,
        action_type: ExternalActionType,
        tool_name: str,
        target_description: str,
        payload: dict[str, Any],
        title: str | None = None,
        summary: str | None = None,
    ) -> PendingApprovalRequest:
        """Create an approval request for a connector write/send/upload/share/delete/submit."""
        cid = _validate_connector_id(connector_id)
        _check_tool_allowed(cid, tool_name)
        if action_type not in EXTERNAL_ACTION_TYPES:
            raise ConnectorPolicyError(f"Unsupported external action type: {action_type!r}")
        return self._approvals.create_request(
            action_type=action_type,
            connector_id=cid,
            title=title or f"{cid}: {action_type}",
            summary=summary or f"Execute {tool_name} on {target_description}",
            target_description=target_description,
            payload={"tool": tool_name, "params": payload},
            payload_preview=f"Connector: {cid}\nTool: {tool_name}\nTarget: {target_description}",
        )

    def execute_external_action(
        self,
        connector_id: str,
        *,
        action_type: ExternalActionType,
        tool_name: str,
        target_description: str,
        payload: dict[str, Any],
        decision: ApprovalDecision | None,
        executor: Callable[[str, dict[str, Any]], dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Execute a connector side effect ONLY if connected, writable, allowed, and approved."""
        cid = _validate_connector_id(connector_id)
        _check_tool_allowed(cid, tool_name)
        if not self._state[cid]["connected"]:
            raise ConnectorDisconnectedError(
                f"Connector {cid!r} is disconnected. Connect it explicitly first."
            )
        if self._state[cid]["readOnly"]:
            raise ConnectorReadOnlyError(
                f"Connector {cid!r} is in read-only mode; write action {action_type!r} is blocked."
            )

        bound_payload = {"tool": tool_name, "params": payload}
        self._approvals.require_approval(
            action_type=action_type,
            connector_id=cid,
            payload=bound_payload,
            decision=decision,
            title=f"{cid}: {action_type}",
            summary=f"Execute {tool_name} on {target_description}",
            target_description=target_description,
            payload_preview=f"Connector: {cid}\nTool: {tool_name}\nTarget: {target_description}",
        )

        outcome = (
            executor(tool_name, payload)
            if executor is not None
            else {"status": "executed", "connectorId": cid, "tool": tool_name}
        )
        return {
            "executed": True,
            "connectorId": cid,
            "actionType": action_type,
            "tool": tool_name,
            "requestId": decision.request_id if decision else None,
            "result": outcome,
        }

    def _load_state(self) -> None:
        raw = json.loads(self._state_path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return
        connectors = raw.get("connectors", {})
        for cid in CONNECTOR_CATALOG:
            if isinstance(connectors.get(cid), dict):
                entry = connectors[cid]
                self._state[cid] = {
                    "connected": bool(entry.get("connected", False)),
                    "readOnly": bool(entry.get("readOnly", True)),
                    "accountHint": entry.get("accountHint"),
                }

    def _save_state(self) -> None:
        data = json.dumps({"version": 1, "connectors": self._state}, indent=2).encode("utf-8")
        fd, tmp_name = tempfile.mkstemp(dir=str(self._state_path.parent), prefix=".cocoon-conn-")
        try:
            os.chmod(tmp_name, 0o600)
            with os.fdopen(fd, "wb") as handle:
                handle.write(data)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_name, self._state_path)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise
