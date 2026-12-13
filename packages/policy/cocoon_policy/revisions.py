"""Recoverable local file store with stale-edit detection, backups, and atomic writes."""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from cocoon_policy.audit import LocalAuditLog
from cocoon_policy.locking import FileWriteLock
from cocoon_policy.paths import PathPolicy, PolicyError


class StaleFileError(PolicyError):
    """Raised when the on-disk file changed since it was last read (SHA-256 or mtime mismatch)."""


class RevisionNotFoundError(PolicyError):
    """Raised when a requested revision ID or backup snapshot cannot be found."""


@dataclass(frozen=True)
class FileState:
    """Snapshot of a file's existence, digest, mtime, and size."""

    path: str
    exists: bool
    sha256: str | None
    mtime_ns: int | None
    size_bytes: int


@dataclass(frozen=True)
class EditReceipt:
    """Recoverable edit receipt matching `packages/shared/src/types.ts` (`EditReceipt`)."""

    target_path: str
    backup_path: str | None
    revision_id: str
    previous_sha256: str | None
    new_sha256: str
    created_at: str
    summary: str
    unsupported_warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "targetPath": self.target_path,
            "backupPath": self.backup_path,
            "revisionId": self.revision_id,
            "previousSha256": self.previous_sha256,
            "newSha256": self.new_sha256,
            "createdAt": self.created_at,
            "summary": self.summary,
            "unsupportedWarnings": list(self.unsupported_warnings),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> EditReceipt:
        return cls(
            target_path=str(data["targetPath"]),
            backup_path=str(data["backupPath"]) if data.get("backupPath") else None,
            revision_id=str(data["revisionId"]),
            previous_sha256=str(data["previousSha256"]) if data.get("previousSha256") else None,
            new_sha256=str(data["newSha256"]),
            created_at=str(data["createdAt"]),
            summary=str(data.get("summary", "")),
            unsupported_warnings=[str(w) for w in data.get("unsupportedWarnings", [])],
        )


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _atomic_write_bytes(destination: Path, data: bytes, *, mode: int | None = None) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        dir=str(destination.parent),
        prefix=f".cocoon-tmp-{destination.name[:24]}-",
        suffix=".tmp",
    )
    try:
        if mode is not None:
            os.chmod(tmp_name, mode)
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, destination)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


class RecoverableFileStore:
    """Policy-enforced recoverable file writer with backups, locking, and one-click restore."""

    def __init__(
        self,
        path_policy: PathPolicy,
        *,
        state_dir: str | Path | None = None,
        audit_log: LocalAuditLog | None = None,
        lock_timeout_seconds: float = 10.0,
    ) -> None:
        self._policy = path_policy
        self._state_dir = Path(state_dir).expanduser() if state_dir else None
        self._audit_log = audit_log
        self._lock_timeout = lock_timeout_seconds
        self._lock_dir = (self._state_dir / "locks") if self._state_dir else None
        self._global_index_path = (
            (self._state_dir / "revisions_index.jsonl") if self._state_dir else None
        )
        if self._state_dir:
            self._state_dir.mkdir(parents=True, exist_ok=True)

    @property
    def policy(self) -> PathPolicy:
        return self._policy

    def stat_file(self, target: str | Path) -> FileState:
        """Return canonical existence, SHA-256, and mtime_ns for an approved path."""
        canonical = self._policy.resolve_and_check(target, write=False)
        if not canonical.exists():
            return FileState(
                path=str(canonical),
                exists=False,
                sha256=None,
                mtime_ns=None,
                size_bytes=0,
            )
        st = canonical.stat()
        return FileState(
            path=str(canonical),
            exists=True,
            sha256=sha256_file(canonical),
            mtime_ns=st.st_mtime_ns,
            size_bytes=st.st_size,
        )

    def write_bytes(
        self,
        target: str | Path,
        data: bytes,
        *,
        summary: str,
        expected_sha256: str | None = None,
        expected_mtime_ns: int | None = None,
        allow_create: bool = True,
        unsupported_warnings: list[str] | None = None,
    ) -> EditReceipt:
        """Atomically write bytes with policy, lock, stale-edit check, and backup snapshot."""
        canonical = self._policy.resolve_and_check(target, write=True)
        warnings = list(unsupported_warnings or [])

        with FileWriteLock(
            canonical,
            timeout_seconds=self._lock_timeout,
            lock_dir=self._lock_dir,
        ):
            return self._write_locked(
                canonical=canonical,
                data=data,
                summary=summary,
                expected_sha256=expected_sha256,
                expected_mtime_ns=expected_mtime_ns,
                allow_create=allow_create,
                unsupported_warnings=warnings,
            )

    def write_text(
        self,
        target: str | Path,
        content: str,
        *,
        summary: str,
        encoding: str = "utf-8",
        expected_sha256: str | None = None,
        expected_mtime_ns: int | None = None,
        allow_create: bool = True,
        unsupported_warnings: list[str] | None = None,
    ) -> EditReceipt:
        return self.write_bytes(
            target,
            content.encode(encoding),
            summary=summary,
            expected_sha256=expected_sha256,
            expected_mtime_ns=expected_mtime_ns,
            allow_create=allow_create,
            unsupported_warnings=unsupported_warnings,
        )

    def write_with_builder(
        self,
        target: str | Path,
        builder: Callable[[Path], bytes],
        *,
        summary: str,
        expected_sha256: str | None = None,
        expected_mtime_ns: int | None = None,
        allow_create: bool = True,
        unsupported_warnings: list[str] | None = None,
    ) -> EditReceipt:
        """Execute a builder under the destination's single-writer lock and commit atomically."""
        canonical = self._policy.resolve_and_check(target, write=True)
        warnings = list(unsupported_warnings or [])
        with FileWriteLock(
            canonical,
            timeout_seconds=self._lock_timeout,
            lock_dir=self._lock_dir,
        ):
            self._verify_expected_state(
                canonical,
                expected_sha256=expected_sha256,
                expected_mtime_ns=expected_mtime_ns,
                allow_create=allow_create,
            )
            data = builder(canonical)
            return self._write_locked(
                canonical=canonical,
                data=data,
                summary=summary,
                expected_sha256=expected_sha256,
                expected_mtime_ns=expected_mtime_ns,
                allow_create=allow_create,
                unsupported_warnings=warnings,
            )

    def list_revisions(self, target_path: str | Path | None = None) -> list[EditReceipt]:
        """List recorded edit receipts newest-first (optionally filtered to one target file)."""
        canonical_filter: str | None = None
        if target_path is not None:
            canonical_filter = str(self._policy.resolve_and_check(target_path, write=False))

        receipts_by_id: dict[str, EditReceipt] = {}
        for index_path in self._discover_index_paths(target_path):
            if not index_path.exists():
                continue
            with index_path.open("r", encoding="utf-8") as handle:
                for line in handle:
                    stripped = line.strip()
                    if not stripped:
                        continue
                    receipt = EditReceipt.from_dict(json.loads(stripped))
                    if canonical_filter is None or receipt.target_path == canonical_filter:
                        receipts_by_id[receipt.revision_id] = receipt

        return sorted(receipts_by_id.values(), key=lambda r: r.created_at, reverse=True)

    def restore_revision(self, revision_id: str) -> EditReceipt:
        """Restore the pre-edit backup snapshot for `revision_id` and return a new receipt."""
        target_receipt = self._find_revision(revision_id)
        if target_receipt is None:
            raise RevisionNotFoundError(f"Unknown revision ID: {revision_id}")
        if not target_receipt.backup_path:
            raise RevisionNotFoundError(
                f"Revision {revision_id} was an initial file creation and has no prior backup."
            )

        backup_path = Path(target_receipt.backup_path)
        if not backup_path.exists():
            raise RevisionNotFoundError(f"Backup snapshot missing on disk: {backup_path}")

        backup_bytes = backup_path.read_bytes()
        if target_receipt.previous_sha256 and sha256_bytes(backup_bytes) != target_receipt.previous_sha256:
            raise PolicyError(
                f"Backup snapshot integrity check failed for revision {revision_id}."
            )

        return self.write_bytes(
            target_receipt.target_path,
            backup_bytes,
            summary=f"Restored revision {revision_id}",
            allow_create=True,
        )

    def _verify_expected_state(
        self,
        canonical: Path,
        *,
        expected_sha256: str | None,
        expected_mtime_ns: int | None,
        allow_create: bool,
    ) -> tuple[bytes | None, str | None]:
        if not canonical.exists():
            if not allow_create:
                raise FileNotFoundError(f"Target file does not exist: {canonical}")
            if expected_sha256 is not None and expected_sha256 != "":
                raise StaleFileError(
                    f"Expected existing file with sha256={expected_sha256}, but file is absent."
                )
            if expected_mtime_ns is not None:
                raise StaleFileError("Expected existing file mtime, but file is absent.")
            return None, None

        st = canonical.stat()
        current_bytes = canonical.read_bytes()
        current_sha = sha256_bytes(current_bytes)

        if expected_sha256 is not None and current_sha != expected_sha256:
            raise StaleFileError(
                f"Stale edit rejected for {canonical.name}: expected sha256={expected_sha256}, "
                f"found {current_sha}."
            )
        if expected_mtime_ns is not None and st.st_mtime_ns != expected_mtime_ns:
            raise StaleFileError(
                f"Stale edit rejected for {canonical.name}: expected mtime_ns={expected_mtime_ns}, "
                f"found {st.st_mtime_ns}."
            )
        return current_bytes, current_sha

    def _write_locked(
        self,
        *,
        canonical: Path,
        data: bytes,
        summary: str,
        expected_sha256: str | None,
        expected_mtime_ns: int | None,
        allow_create: bool,
        unsupported_warnings: list[str],
    ) -> EditReceipt:
        previous_bytes, previous_sha = self._verify_expected_state(
            canonical,
            expected_sha256=expected_sha256,
            expected_mtime_ns=expected_mtime_ns,
            allow_create=allow_create,
        )

        revision_id = f"rev-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}-{uuid.uuid4().hex[:8]}"
        revisions_dir = canonical.parent / ".cocoon-revisions"
        revisions_dir.mkdir(parents=True, exist_ok=True)

        backup_path: Path | None = None
        if previous_bytes is not None and previous_sha is not None:
            suffix = canonical.suffix or ".bin"
            safe_stem = canonical.stem[:48]
            backup_path = revisions_dir / f"{safe_stem}.{revision_id}.bak{suffix}"
            _atomic_write_bytes(backup_path, previous_bytes)

        _atomic_write_bytes(canonical, data)
        new_sha = sha256_bytes(data)

        receipt = EditReceipt(
            target_path=str(canonical),
            backup_path=str(backup_path) if backup_path else None,
            revision_id=revision_id,
            previous_sha256=previous_sha,
            new_sha256=new_sha,
            created_at=_utc_now_iso(),
            summary=summary,
            unsupported_warnings=unsupported_warnings,
        )
        self._append_receipt(revisions_dir / "index.jsonl", receipt)
        if self._global_index_path is not None:
            self._append_receipt(self._global_index_path, receipt)

        if self._audit_log is not None:
            self._audit_log.record(
                action="local_file_write",
                safety_class="local_write_recoverable",
                decision="allowed",
                outcome="succeeded",
                target_path=str(canonical),
                target_sha256=new_sha,
                revision_id=revision_id,
                reason=summary,
                metadata={
                    "byte_count": len(data),
                    "warning_count": len(unsupported_warnings),
                },
            )
        return receipt

    def _append_receipt(self, index_path: Path, receipt: EditReceipt) -> None:
        index_path.parent.mkdir(parents=True, exist_ok=True)
        line = json.dumps(receipt.to_dict(), ensure_ascii=False) + "\n"
        flags = os.O_WRONLY | os.O_CREAT | os.O_APPEND
        fd = os.open(str(index_path), flags, 0o600)
        try:
            os.write(fd, line.encode("utf-8"))
        finally:
            os.close(fd)

    def _discover_index_paths(self, target_path: str | Path | None) -> list[Path]:
        paths: list[Path] = []
        if self._global_index_path is not None:
            paths.append(self._global_index_path)
        if target_path is not None:
            canonical = self._policy.resolve_and_check(target_path, write=False)
            paths.append(canonical.parent / ".cocoon-revisions" / "index.jsonl")
        else:
            for grant in self._policy.list_grants():
                grant_path = Path(grant.path)
                base_dir = grant_path if grant.kind == "directory" else grant_path.parent
                candidate = base_dir / ".cocoon-revisions" / "index.jsonl"
                if candidate not in paths:
                    paths.append(candidate)
                if grant.kind == "directory" and base_dir.exists():
                    for rev_dir in base_dir.rglob(".cocoon-revisions"):
                        idx = rev_dir / "index.jsonl"
                        if idx not in paths:
                            paths.append(idx)
        return paths

    def _find_revision(self, revision_id: str) -> EditReceipt | None:
        for receipt in self.list_revisions():
            if receipt.revision_id == revision_id:
                return receipt
        return None
