"""Approved-location path sandbox (`PathPolicy`) with symlink-escape protection."""

from __future__ import annotations

import json
import os
import tempfile
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

GrantKind = Literal["file", "directory"]


class PolicyError(Exception):
    """Base error raised when a Cocoon privacy or safety invariant is violated."""


class PathAccessDeniedError(PolicyError):
    """Raised when a path lies outside all approved locations or escapes via symlink."""


class ReadOnlyGrantError(PathAccessDeniedError):
    """Raised when a write is attempted under a read-only grant."""


@dataclass(frozen=True)
class FileGrant:
    """Explicit user grant to a canonical local file or directory."""

    id: str
    path: str
    kind: GrantKind
    granted_at: str
    read_only: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "path": self.path,
            "kind": self.kind,
            "grantedAt": self.granted_at,
            "readOnly": self.read_only,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> FileGrant:
        kind = data.get("kind", "directory")
        if kind not in ("file", "directory"):
            raise PolicyError(f"Unsupported grant kind: {kind!r}")
        return cls(
            id=str(data["id"]),
            path=str(data["path"]),
            kind=kind,
            granted_at=str(data["grantedAt"]),
            read_only=bool(data.get("readOnly", False)),
        )


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _canonicalize_path(raw: str | Path) -> Path:
    raw_str = os.fspath(raw)
    if not raw_str or "\x00" in raw_str:
        raise PathAccessDeniedError("Path is empty or contains null bytes.")
    expanded = os.path.expanduser(raw_str)
    absolute = os.path.abspath(expanded)
    return Path(os.path.realpath(absolute))


def _path_within_root(candidate: Path, root: Path, kind: GrantKind) -> bool:
    cand_norm = Path(os.path.normcase(str(candidate)))
    root_norm = Path(os.path.normcase(str(root)))
    if kind == "file":
        return cand_norm == root_norm
    try:
        cand_norm.relative_to(root_norm)
        return True
    except ValueError:
        return False


class PathPolicy:
    """Strict deny-by-default filesystem policy enforcing explicit user grants."""

    def __init__(
        self,
        grants: list[FileGrant] | None = None,
        *,
        registry_path: str | Path | None = None,
    ) -> None:
        self._registry_path = Path(registry_path).expanduser() if registry_path else None
        self._grants: dict[str, FileGrant] = {}
        if self._registry_path and self._registry_path.exists():
            self._load_registry()
        for grant in grants or []:
            canonical = _canonicalize_path(grant.path)
            normalized = FileGrant(
                id=grant.id,
                path=str(canonical),
                kind=grant.kind,
                granted_at=grant.granted_at,
                read_only=grant.read_only,
            )
            self._grants[normalized.id] = normalized

    @property
    def registry_path(self) -> Path | None:
        return self._registry_path

    def grant(
        self,
        target: str | Path,
        *,
        read_only: bool = False,
        kind: GrantKind | None = None,
        grant_id: str | None = None,
    ) -> FileGrant:
        """Approve a file or directory for local read or read-write access."""
        canonical = _canonicalize_path(target)
        resolved_kind: GrantKind
        if kind is not None:
            resolved_kind = kind
        elif canonical.exists():
            resolved_kind = "directory" if canonical.is_dir() else "file"
        else:
            raise PolicyError(f"Cannot grant non-existent path without explicit kind: {target}")

        if resolved_kind == "directory" and canonical.exists() and not canonical.is_dir():
            raise PolicyError(f"Expected directory for grant: {canonical}")
        if resolved_kind == "file" and canonical.exists() and canonical.is_dir():
            raise PolicyError(f"Expected file for grant: {canonical}")

        for existing in list(self._grants.values()):
            if existing.path == str(canonical) and existing.kind == resolved_kind:
                updated = FileGrant(
                    id=existing.id,
                    path=str(canonical),
                    kind=resolved_kind,
                    granted_at=_utc_now_iso(),
                    read_only=read_only,
                )
                self._grants[updated.id] = updated
                self._persist_registry()
                return updated

        new_grant = FileGrant(
            id=grant_id or f"grant-{uuid.uuid4().hex[:12]}",
            path=str(canonical),
            kind=resolved_kind,
            granted_at=_utc_now_iso(),
            read_only=read_only,
        )
        self._grants[new_grant.id] = new_grant
        self._persist_registry()
        return new_grant

    def revoke(self, grant_id: str) -> bool:
        """Revoke a previously approved grant."""
        removed = self._grants.pop(grant_id, None) is not None
        if removed:
            self._persist_registry()
        return removed

    def list_grants(self) -> list[FileGrant]:
        """Return all active grants ordered by grant time."""
        return sorted(self._grants.values(), key=lambda g: (g.granted_at, g.id))

    def resolve_and_check(self, target: str | Path, *, write: bool = False) -> Path:
        """Canonicalize `target`, prevent symlink escapes, and enforce read/write grants."""
        raw_str = os.fspath(target)
        if not raw_str or "\x00" in raw_str:
            raise PathAccessDeniedError("Path is empty or contains null bytes.")

        expanded = Path(os.path.abspath(os.path.expanduser(raw_str)))
        canonical = _canonicalize_path(expanded)

        # Also validate every existing ancestor so an intermediate symlink cannot
        # bounce through an unapproved location before resolving elsewhere.
        if expanded.is_symlink():
            link_target = _canonicalize_path(expanded)
            if link_target != canonical:
                raise PathAccessDeniedError(f"Symlink target could not be verified: {target}")

        matched_grants = [
            grant
            for grant in self._grants.values()
            if _path_within_root(canonical, Path(grant.path), grant.kind)
        ]
        if not matched_grants:
            raise PathAccessDeniedError(
                f"Access denied outside approved folders/files: {target}"
            )

        if write:
            writable = [g for g in matched_grants if not g.read_only]
            if not writable:
                raise ReadOnlyGrantError(
                    f"Write denied; path is covered only by read-only grant(s): {target}"
                )

        return canonical

    def is_allowed(self, target: str | Path, *, write: bool = False) -> bool:
        try:
            self.resolve_and_check(target, write=write)
            return True
        except PathAccessDeniedError:
            return False

    def _load_registry(self) -> None:
        assert self._registry_path is not None
        raw = json.loads(self._registry_path.read_text(encoding="utf-8"))
        entries = raw.get("grants", []) if isinstance(raw, dict) else []
        for item in entries:
            grant = FileGrant.from_dict(item)
            self._grants[grant.id] = grant

    def _persist_registry(self) -> None:
        if not self._registry_path:
            return
        self._registry_path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "version": 1,
            "updatedAt": _utc_now_iso(),
            "grants": [g.to_dict() for g in self.list_grants()],
        }
        data = (json.dumps(payload, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
        fd, tmp_name = tempfile.mkstemp(
            dir=str(self._registry_path.parent),
            prefix=".cocoon-grants-",
            suffix=".tmp",
        )
        try:
            os.chmod(tmp_name, 0o600)
            with os.fdopen(fd, "wb") as handle:
                handle.write(data)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_name, self._registry_path)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise
