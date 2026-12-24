#!/usr/bin/env python3
"""Enforce the Cocoon repository rule: every Cocoon-authored source file must be < 1,000 lines."""

from __future__ import annotations

import pathlib
import sys

MAX_LINES = 999  # Strictly lower than 1,000 lines of code

EXCLUDED_DIRS = {
    ".git",
    ".venv",
    "node_modules",
    "dist",
    "out",
    "build",
    ".vite",
    "__pycache__",
    ".pytest_cache",
    "staging",
    "vendor",
    "upstream",
}

SOURCE_EXTS = {
    ".ts",
    ".tsx",
    ".js",
    ".mjs",
    ".cjs",
    ".py",
    ".sh",
    ".ps1",
    ".css",
    ".html",
    ".rs",
    ".yml",
    ".yaml",
}


def iter_source_files(root: pathlib.Path):
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        if any(part in EXCLUDED_DIRS for part in path.parts):
            continue
        if path.name in {"package-lock.json", "pnpm-lock.yaml", "MANIFESTS.json"}:
            continue
        if path.suffix.lower() in SOURCE_EXTS:
            yield path


def main() -> int:
    repo_root = pathlib.Path(__file__).resolve().parent.parent
    violations: list[tuple[pathlib.Path, int]] = []
    checked = 0

    for file_path in sorted(iter_source_files(repo_root)):
        checked += 1
        with file_path.open("r", encoding="utf-8", errors="replace") as fh:
            line_count = sum(1 for _ in fh)
        if line_count >= 1000:
            violations.append((file_path.relative_to(repo_root), line_count))

    if violations:
        print(f"FAIL: {len(violations)} file(s) reach or exceed 1,000 lines:", file=sys.stderr)
        for rel, count in violations:
            print(f"  - {rel}: {count} lines", file=sys.stderr)
        return 1

    print(f"OK: Checked {checked} Cocoon source files; all are strictly under 1,000 lines.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
