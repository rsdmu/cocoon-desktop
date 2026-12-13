"""Privacy-safe local JSONL audit trail (`LocalAuditLog`)."""

from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Fields that must NEVER be written to audit logs to guarantee raw document text,
# email bodies, prompts, and credentials never leak into local log files.
FORBIDDEN_METADATA_KEYS = frozenset(
    {
        "body",
        "email_body",
        "emailbody",
        "content",
        "content_text",
        "contenttext",
        "text",
        "raw_text",
        "rawtext",
        "excerpt",
        "prompt",
        "payload",
        "payload_preview",
        "payloadpreview",
        "token",
        "access_token",
        "refresh_token",
        "secret",
        "password",
        "credentials",
        "authorization",
    }
)

SAFE_METADATA_KEYS = frozenset(
    {
        "byte_count",
        "page_count",
        "sheet_count",
        "slide_count",
        "chart_count",
        "recipient_count",
        "attachment_count",
        "match_count",
        "warning_count",
        "tool_name",
        "operation",
        "engine",
        "lang",
    }
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _sanitize_reason(reason: str | None) -> str | None:
    if not reason:
        return None
    cleaned = " ".join(str(reason).splitlines()).strip()
    if len(cleaned) > 240:
        cleaned = cleaned[:237] + "..."
    return cleaned


def _filter_metadata(metadata: dict[str, Any] | None) -> dict[str, Any]:
    if not metadata:
        return {}
    safe: dict[str, Any] = {}
    for key, value in metadata.items():
        norm = key.lower().strip()
        if norm in FORBIDDEN_METADATA_KEYS:
            continue
        if norm not in SAFE_METADATA_KEYS:
            continue
        if isinstance(value, (int, float, bool)):
            safe[norm] = value
        elif isinstance(value, str) and len(value) <= 80 and "\n" not in value:
            safe[norm] = value
    return safe


class LocalAuditLog:
    """Append-only local JSONL audit log recording decisions without sensitive content."""

    def __init__(self, log_path: str | Path) -> None:
        self._log_path = Path(log_path).expanduser()
        self._log_path.parent.mkdir(parents=True, exist_ok=True)

    @property
    def log_path(self) -> Path:
        return self._log_path

    def record(
        self,
        *,
        action: str,
        decision: str,
        outcome: str,
        safety_class: str = "read_only",
        actor: str = "cocoon",
        target_path: str | Path | None = None,
        target_sha256: str | None = None,
        connector_id: str | None = None,
        revision_id: str | None = None,
        request_id: str | None = None,
        reason: str | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Append one privacy-safe audit record to disk."""
        entry: dict[str, Any] = {
            "eventId": f"evt-{uuid.uuid4().hex[:12]}",
            "timestamp": _utc_now_iso(),
            "action": str(action)[:80],
            "actor": str(actor)[:60],
            "safetyClass": str(safety_class)[:40],
            "decision": str(decision)[:40],
            "outcome": str(outcome)[:40],
            "targetPath": str(target_path) if target_path is not None else None,
            "targetSha256": target_sha256,
            "connectorId": connector_id,
            "revisionId": revision_id,
            "requestId": request_id,
            "reason": _sanitize_reason(reason),
            "metadata": _filter_metadata(metadata),
        }
        line = json.dumps(entry, ensure_ascii=False) + "\n"
        flags = os.O_WRONLY | os.O_CREAT | os.O_APPEND
        fd = os.open(str(self._log_path), flags, 0o600)
        try:
            os.write(fd, line.encode("utf-8"))
        finally:
            os.close(fd)
        return entry

    def read_entries(self, *, limit: int | None = None) -> list[dict[str, Any]]:
        if not self._log_path.exists():
            return []
        entries: list[dict[str, Any]] = []
        with self._log_path.open("r", encoding="utf-8") as handle:
            for line in handle:
                stripped = line.strip()
                if not stripped:
                    continue
                entries.append(json.loads(stripped))
        if limit is not None and limit >= 0:
            return entries[-limit:]
        return entries
