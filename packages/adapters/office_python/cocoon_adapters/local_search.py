"""Local folder search over approved folders: SQLite FTS5, with the file and the line of each answer."""

from __future__ import annotations

import json
import os
import re
import sqlite3
import time
import unicodedata
from contextlib import closing
from itertools import accumulate
from pathlib import Path
from typing import Any

from cocoon_adapters.docs_ocr import (
    IMAGE_EXTENSIONS,
    MAX_OCR_PAGES_PER_BATCH,
    SUPPORTED_EXTENSIONS,
    extract_document,
)
from cocoon_policy.paths import PathPolicy, PolicyError

MAX_CHUNK_CHARS = 1200

SKIP_DIR_NAMES = frozenset(
    {
        ".git",
        ".cocoon-revisions",
        ".cocoon-locks",
        "node_modules",
        "__pycache__",
        ".pytest_cache",
    }
)

# Another number makes the index again.
VERSION = 2
# A picture takes seconds, a document hundredths of one: it waits, and has this part of the time.
PICTURES_SHARE = 0.25
# A file that failed is tried again, unchanged, once so many times what it took have passed, it and the quicker ones:
# a locked one opens later, and those that never will do not cost their time to each question.
PATIENCE = 100
# Between the lines of one piece of text: no word holds it.
LINE = "\x1f"


def _strip_accents(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


def _query_terms(query: str) -> list[str]:
    normalized = _strip_accents(query.lower())
    return [tok for tok in re.findall(r"[a-z0-9]{2,}", normalized) if tok]


def _build_fts_query(query: str) -> str:
    terms = _query_terms(query)
    if not terms:
        cleaned = re.sub(r'["\'\(\)\*\:]', " ", query).strip()
        return f'"{cleaned}"' if cleaned else ""
    if len(terms) == 1:
        return f'"{terms[0]}"*'
    return " OR ".join(f'"{t}"*' for t in terms)


def _slowness(path: Path) -> int:
    kind = path.suffix.lower()
    return 2 if kind in IMAGE_EXTENSIONS else 1 if kind == ".pdf" else 0


def _chunk_pages(pages: list[dict[str, Any]], max_chars: int = MAX_CHUNK_CHARS) -> list[dict[str, Any]]:
    """Group extracted page/line records into bounded chunks (`<= max_chars`) retaining citations."""
    chunks: list[dict[str, Any]] = []
    for page in pages:
        lines = list(page.get("lines") or [])
        if not lines:
            continue

        buf_lines: list[dict[str, Any]] = []
        buf_len = 0

        def _flush() -> None:
            nonlocal buf_lines, buf_len
            if not buf_lines:
                return
            chunks.append(
                {
                    "places": [item["location"] for item in buf_lines],
                    "text": LINE.join(str(item["text"]).replace(LINE, " ") for item in buf_lines),
                }
            )
            buf_lines = []
            buf_len = 0

        for line in lines:
            text = str(line["text"])
            if len(text) > max_chars:
                _flush()
                for offset in range(0, len(text), max_chars):
                    slice_text = text[offset : offset + max_chars]
                    part = {
                        "lineNumber": line["lineNumber"],
                        "text": slice_text,
                        "location": line["location"],
                    }
                    buf_lines = [part]
                    buf_len = len(slice_text)
                    _flush()
                continue

            projected = buf_len + len(text) + (1 if buf_lines else 0)
            if projected > max_chars and buf_lines:
                _flush()
            buf_lines.append(line)
            buf_len += len(text) + (1 if len(buf_lines) > 1 else 0)
        _flush()
    return chunks


class LocalSearchIndex:
    """A private SQLite FTS5 index."""

    def __init__(self, db_path: str | Path, *, policy: PathPolicy, tessdata_dir: str | Path | None = None) -> None:
        self._db_path = Path(db_path).expanduser()
        self._db_path.parent.mkdir(parents=True, exist_ok=True)
        self._policy = policy
        self._tessdata_dir = Path(tessdata_dir).expanduser() if tessdata_dir else None
        self._init_db()

    def _connect(self) -> closing[sqlite3.Connection]:
        conn = sqlite3.connect(str(self._db_path))
        conn.row_factory = sqlite3.Row
        return closing(conn)

    def _init_db(self) -> None:
        with self._connect() as conn:
            if conn.execute("PRAGMA user_version").fetchone()[0] != VERSION:
                conn.close()
                self._db_path.unlink(missing_ok=True)
        with self._connect() as conn:
            conn.executescript(
                f"""
                PRAGMA user_version = {VERSION};
                CREATE TABLE IF NOT EXISTS documents (
                    source_path TEXT PRIMARY KEY,
                    size INTEGER NOT NULL,
                    mtime_ns INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS failures (
                    source_path TEXT PRIMARY KEY,
                    size INTEGER NOT NULL,
                    mtime_ns INTEGER NOT NULL,
                    seconds REAL NOT NULL,
                    tried_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS chunks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    source_path TEXT NOT NULL,
                    file_name TEXT NOT NULL,
                    chunk_text TEXT NOT NULL,
                    places TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_chunks_source ON chunks(source_path);
                CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
                    chunk_text,
                    file_name,
                    content='chunks',
                    content_rowid='id',
                    tokenize='unicode61 remove_diacritics 2'
                );
                CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON chunks BEGIN
                    INSERT INTO chunks_fts(rowid, chunk_text, file_name)
                    VALUES (new.id, new.chunk_text, new.file_name);
                END;
                CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON chunks BEGIN
                    INSERT INTO chunks_fts(chunks_fts, rowid, chunk_text, file_name)
                    VALUES ('delete', old.id, old.chunk_text, old.file_name);
                END;
                """
            )
        try:
            os.chmod(self._db_path, 0o600)
        except OSError:
            pass

    def _files_in(self, root: Path, recursive: bool) -> dict[Path, os.stat_result]:
        """What can be read in a folder. The folders that hold no work of the person are not entered."""
        found: dict[Path, os.stat_result] = {}
        for folder, inner, names in os.walk(root):
            inner[:] = [name for name in inner if recursive and name not in SKIP_DIR_NAMES and not name.startswith(".")]
            for name in names:
                if name.startswith(".") or os.path.splitext(name)[1].lower() not in SUPPORTED_EXTENSIONS:
                    continue
                try:
                    real = self._policy.resolve_and_check(os.path.join(folder, name), write=False)
                    if real.is_file():
                        found[real] = real.stat()
                except (OSError, PolicyError):  # moved since the folder was listed, or a link to a place that is not allowed
                    continue
        return found

    def index_folder(
        self,
        folder_path: str | Path,
        *,
        lang: str = "eng+fra",
        max_ocr_pages: int = MAX_OCR_PAGES_PER_BATCH,
        recursive: bool = True,
        seconds: float | None = None,
    ) -> dict[str, Any]:
        """
        Reads what is new in an approved folder: what is read at once, then PDF, then pictures; the newest first,
        and those that failed before after all others.
        Past `seconds` it stops between two files, and goes on from there the next time.
        """
        root = self._policy.resolve_and_check(folder_path, write=False)
        if not root.is_dir():
            raise NotADirectoryError(f"Expected directory to index: {root}")

        began = saved = time.monotonic()
        read = indexed = chunk_count = 0
        warnings: list[str] = []
        with self._connect() as conn:
            files = self._files_in(root, recursive)
            prefix = str(root) + os.sep
            known, failed = (
                {Path(row["source_path"]): row for row in conn.execute(f"SELECT * FROM {table} WHERE substr(source_path, 1, ?) = ?", (len(prefix), prefix))}
                for table in ("documents", "failures")
            )
            # What a file that is gone said, or an older version of one, is no longer true.
            gone = [
                path
                for path, was in [*known.items(), *failed.items()]
                if path not in files or (was["size"], was["mtime_ns"]) != (files[path].st_size, files[path].st_mtime_ns)
            ]
            for path in gone:
                for table in ("chunks", "documents", "failures"):
                    conn.execute(f"DELETE FROM {table} WHERE source_path = ?", (str(path),))
                known.pop(path, None)
                failed.pop(path, None)
            conn.commit()
            changed = bool(gone)
            unreadable = set(failed)
            new = [path for path in files if path not in known and path not in failed]
            new.sort(key=lambda path: (_slowness(path), -files[path].st_mtime_ns, path))
            slower = sorted(failed, key=lambda path: failed[path]["seconds"])
            took_until = accumulate(failed[path]["seconds"] for path in slower)
            again = [path for path, spent in zip(slower, took_until) if not 0 <= time.time() - failed[path]["tried_at"] < PATIENCE * spent]

            pictures = None  # when the first of them began
            for path in new + again:
                now = time.monotonic()
                if pictures is None and path.suffix.lower() in IMAGE_EXTENSIONS:
                    pictures = now
                if seconds is not None and read and (now - began > seconds or now - (pictures or now) > seconds * PICTURES_SHARE):
                    break
                read += 1
                try:
                    extracted = extract_document(
                        path, policy=self._policy, lang=lang, max_ocr_pages=max_ocr_pages, tessdata_dir=self._tessdata_dir
                    )
                except Exception as error:  # each format has its own errors; one bad file must not hide the others
                    unreadable.add(path)
                    warnings.append(f"{path.name} was not read: {error}")
                    took = time.monotonic() - now
                    conn.execute(
                        "INSERT OR REPLACE INTO failures VALUES (?, ?, ?, ?, ?)",
                        (str(path), files[path].st_size, files[path].st_mtime_ns, took, time.time()),
                    )
                    # The same failure, told at once, is not worth writing the index again.
                    changed = changed or path not in failed or took > 1
                    continue
                changed = True
                if path in failed:
                    unreadable.remove(path)
                    conn.execute("DELETE FROM failures WHERE source_path = ?", (str(path),))
                warnings.extend(extracted["unsupportedWarnings"])
                chunks = _chunk_pages(extracted["pages"], max_chars=MAX_CHUNK_CHARS)
                conn.execute("INSERT INTO documents VALUES (?, ?, ?)", (str(path), files[path].st_size, files[path].st_mtime_ns))
                conn.executemany(
                    "INSERT INTO chunks (source_path, file_name, chunk_text, places) VALUES (?, ?, ?, ?)",
                    [(str(path), path.name, one["text"], json.dumps(one["places"], ensure_ascii=False)) for one in chunks],
                )
                chunk_count += len(chunks)
                indexed += 1
                # A folder that is stopped loses a second of work, and not one write of the disk for each file.
                if time.monotonic() - saved > 1:
                    conn.commit()
                    saved = time.monotonic()
            conn.commit()

        return {
            "folderPath": str(root),
            "indexedFiles": indexed,
            "skippedUnchanged": len(known),
            "chunksWritten": chunk_count,
            "changed": changed,
            "unreadableFiles": sorted(path.name for path in unreadable),
            "leftFiles": [path.name for path in new[read:]],
            "unsupportedWarnings": warnings,
        }

    def search(self, query: str, *, limit: int = 8) -> dict[str, Any]:
        """Search indexed approved folders and return verifiable source paths & page/line citations."""
        fts_query = _build_fts_query(query)
        if not fts_query:
            return {"query": query, "results": [], "citations": []}

        terms = _query_terms(query)

        candidates: list[dict[str, Any]] = []
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT c.source_path, c.file_name, c.chunk_text, c.places,
                       bm25(chunks_fts) AS bm25_rank
                FROM chunks_fts
                JOIN chunks c ON c.id = chunks_fts.rowid
                WHERE chunks_fts MATCH ?
                ORDER BY bm25_rank ASC
                LIMIT ?
                """,
                (fts_query, max(limit * 4, 24)),
            ).fetchall()

        for row in rows:
            source_path = str(row["source_path"])
            if not self._policy.is_allowed(source_path, write=False):
                continue

            lines = [{"text": text, "location": place} for text, place in zip(row["chunk_text"].split(LINE), json.loads(row["places"]))]
            best_location, best_excerpt, term_hits = self._best_line_citation(lines, terms)
            bm25_score = 1.0 / (1.0 + max(0.0, abs(float(row["bm25_rank"]))))
            coverage = (term_hits / len(terms)) if terms else 0.5
            score = 0.65 * coverage + 0.35 * bm25_score

            candidates.append(
                {
                    "sourcePath": source_path,
                    "fileName": str(row["file_name"]),
                    "location": best_location,
                    "excerpt": best_excerpt[:360],
                    "confidence": round(min(0.99, max(0.05, score)), 3),
                }
            )

        candidates.sort(key=lambda item: item["confidence"], reverse=True)
        top = candidates[: max(1, int(limit))]
        return {
            "query": query,
            "results": top,
            "citations": top,
        }

    @staticmethod
    def _best_line_citation(lines: list[dict[str, str]], terms: list[str]) -> tuple[str, str, int]:
        """The first of the lines that hold the most of the words."""
        hits = [sum(term in folded for term in terms) for folded in (_strip_accents(line["text"].lower()) for line in lines)]
        best = hits.index(max(hits))
        return lines[best]["location"], lines[best]["text"], hits[best]
