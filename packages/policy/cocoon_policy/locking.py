"""Cross-process single-writer file locking (`FileWriteLock`)."""

from __future__ import annotations

import hashlib
import os
import time
from pathlib import Path
from typing import TextIO

from cocoon_policy.paths import PolicyError

if os.name == "nt":
    import msvcrt  # type: ignore[import-not-found]
else:
    import fcntl


class FileLockTimeoutError(PolicyError):
    """Raised when a single-writer lock cannot be acquired within the bounded timeout."""


def _lock_path_for(target: Path, lock_dir: Path | None) -> Path:
    canonical = Path(os.path.realpath(os.path.abspath(os.fspath(target))))
    digest = hashlib.sha256(str(canonical).encode("utf-8")).hexdigest()[:32]
    base_dir = lock_dir if lock_dir is not None else (canonical.parent / ".cocoon-locks")
    base_dir.mkdir(parents=True, exist_ok=True)
    return base_dir / f"{digest}.lock"


def _try_lock_fd(fd: int) -> bool:
    if os.name == "nt":
        try:
            os.lseek(fd, 0, os.SEEK_SET)
            msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)  # type: ignore[attr-defined]
            return True
        except OSError:
            return False
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except BlockingIOError:
        return False


def _unlock_fd(fd: int) -> None:
    if os.name == "nt":
        try:
            os.lseek(fd, 0, os.SEEK_SET)
            msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)  # type: ignore[attr-defined]
        except OSError:
            pass
        return
    try:
        fcntl.flock(fd, fcntl.LOCK_UN)
    except OSError:
        pass


class FileWriteLock:
    """Advisory single-writer lock per destination file across threads and processes.

    Locks a deterministic sidecar lockfile keyed by the canonical target path so that
    atomic ``os.replace`` swaps of the destination file do not invalidate the lock.
    """

    def __init__(
        self,
        target_path: str | Path,
        *,
        timeout_seconds: float = 10.0,
        poll_interval_seconds: float = 0.02,
        lock_dir: str | Path | None = None,
    ) -> None:
        if timeout_seconds < 0:
            raise ValueError("timeout_seconds must be >= 0")
        if poll_interval_seconds <= 0:
            raise ValueError("poll_interval_seconds must be > 0")
        self.target_path = Path(os.path.realpath(os.path.abspath(os.fspath(target_path))))
        self.timeout_seconds = timeout_seconds
        self.poll_interval_seconds = poll_interval_seconds
        self._lock_dir = Path(lock_dir).expanduser() if lock_dir else None
        self._lock_file_path = _lock_path_for(self.target_path, self._lock_dir)
        self._handle: TextIO | None = None

    @property
    def lock_file_path(self) -> Path:
        return self._lock_file_path

    @property
    def acquired(self) -> bool:
        return self._handle is not None

    def acquire(self) -> FileWriteLock:
        if self._handle is not None:
            return self

        deadline = time.monotonic() + self.timeout_seconds
        handle = open(self._lock_file_path, "a+", encoding="utf-8")
        try:
            if os.name == "nt" and self._lock_file_path.stat().st_size == 0:
                handle.write(" ")
                handle.flush()
            while True:
                if _try_lock_fd(handle.fileno()):
                    handle.seek(0)
                    handle.truncate()
                    handle.write(f"pid={os.getpid()}\ntarget={self.target_path.name}\n")
                    handle.flush()
                    self._handle = handle
                    return self
                if time.monotonic() >= deadline:
                    raise FileLockTimeoutError(
                        f"Timed out after {self.timeout_seconds:.2f}s waiting for write lock on "
                        f"{self.target_path}"
                    )
                time.sleep(min(self.poll_interval_seconds, max(0.001, deadline - time.monotonic())))
        except Exception:
            handle.close()
            raise

    def release(self) -> None:
        if self._handle is None:
            return
        handle = self._handle
        self._handle = None
        try:
            _unlock_fd(handle.fileno())
        finally:
            handle.close()

    def __enter__(self) -> FileWriteLock:
        return self.acquire()

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        self.release()
