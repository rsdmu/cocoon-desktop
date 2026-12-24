"""Local hybrid folder search backed by SQLite FTS5 + optional license-gated FastEmbed."""

from __future__ import annotations

import array
import json
import math
import os
import re
import sqlite3
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from cocoon_adapters.docs_ocr import (
    MAX_OCR_PAGES_PER_BATCH,
    SUPPORTED_EXTENSIONS,
    extract_document,
)
from cocoon_policy.paths import PathPolicy, PolicyError
from cocoon_policy.revisions import sha256_file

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

PERMISSIVE_EMBEDDING_LICENSES = frozenset(
    {
        "mit",
        "apache-2.0",
        "bsd-3-clause",
        "bsd-2-clause",
        "isc",
    }
)

# Explicit curated allowlist of permissive multilingual/English embedding models.
# Non-commercial or custom-term models (e.g. CC-BY-NC-4.0 Jina v3, Gemma) are blocked.
PERMISSIVE_EMBEDDING_MODELS: dict[str, str] = {
    "BAAI/bge-small-en-v1.5": "mit",
    "BAAI/bge-base-en-v1.5": "mit",
    "BAAI/bge-m3": "mit",
    "intfloat/multilingual-e5-large": "mit",
    "sentence-transformers/all-MiniLM-L6-v2": "apache-2.0",
    "sentence-transformers/paraphrase-multilingual-mpnet-base-v2": "apache-2.0",
    "Qdrant/all-MiniLM-L6-v2-fast": "apache-2.0",
}

BLOCKED_MODEL_SUBSTRINGS = (
    "jina-embeddings-v3",
    "jinaai/jina-embeddings-v3",
    "embeddinggemma",
    "google/embeddinggemma",
    "gemma",
)


class EmbeddingLicenseError(PolicyError):
    """Raised when an embedding model is non-permissive (e.g. CC-BY-NC-4.0 or Gemma)."""


def validate_embedding_model(model_name: str, *, license_id: str | None = None) -> str:
    """Enforce Cocoon's permissive license allowlist before loading any embedding model."""
    normalized_name = model_name.strip()
    lower_name = normalized_name.lower()

    if any(pattern in lower_name for pattern in BLOCKED_MODEL_SUBSTRINGS):
        raise EmbeddingLicenseError(
            f"Blocked embedding model {model_name!r}: non-permissive license (CC-BY-NC-4.0 / Gemma)."
        )

    effective_license = (license_id or "").strip().lower()
    if not effective_license:
        for allowed_name, allowed_lic in PERMISSIVE_EMBEDDING_MODELS.items():
            if allowed_name.lower() == lower_name:
                effective_license = allowed_lic
                break

    if not effective_license:
        raise EmbeddingLicenseError(
            f"Embedding model {model_name!r} is not on Cocoon's permissive license allowlist."
        )
    if effective_license not in PERMISSIVE_EMBEDDING_LICENSES:
        raise EmbeddingLicenseError(
            f"Blocked embedding model {model_name!r} with disallowed license {effective_license!r}."
        )
    return effective_license


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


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


def _cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    if not vec_a or len(vec_a) != len(vec_b):
        return 0.0
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


def _chunk_pages(pages: list[dict[str, Any]], max_chars: int = MAX_CHUNK_CHARS) -> list[dict[str, Any]]:
    """Group extracted page/line records into bounded chunks (`<= max_chars`) retaining citations."""
    chunks: list[dict[str, Any]] = []
    for page in pages:
        page_num = int(page.get("pageNumber", 1))
        lines = list(page.get("lines") or [])
        if not lines:
            continue

        buf_lines: list[dict[str, Any]] = []
        buf_len = 0

        def _flush() -> None:
            nonlocal buf_lines, buf_len
            if not buf_lines:
                return
            first = buf_lines[0]
            last = buf_lines[-1]
            if len(buf_lines) == 1:
                location = str(first["location"])
            else:
                location = f"{first['location']} - {last['location']}"
            chunks.append(
                {
                    "pageNumber": page_num,
                    "startLine": int(first["lineNumber"]),
                    "endLine": int(last["lineNumber"]),
                    "location": location,
                    "lines": list(buf_lines),
                    "text": "\n".join(item["text"] for item in buf_lines),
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
    """Private SQLite FTS5 (+ optional local-only permissive FastEmbed) search index."""

    def __init__(
        self,
        db_path: str | Path,
        *,
        policy: PathPolicy,
        embedding_model: str | None = None,
        embedding_cache_dir: str | Path | None = None,
        tessdata_dir: str | Path | None = None,
    ) -> None:
        self._db_path = Path(db_path).expanduser()
        self._db_path.parent.mkdir(parents=True, exist_ok=True)
        self._policy = policy
        self._tessdata_dir = Path(tessdata_dir).expanduser() if tessdata_dir else None
        self._embedding_model_name: str | None = None
        self._embedder: Any = None

        if embedding_model is not None:
            validate_embedding_model(embedding_model)
            self._embedding_model_name = embedding_model
            self._embedder = self._try_load_local_embedder(
                embedding_model,
                cache_dir=Path(embedding_cache_dir) if embedding_cache_dir else None,
            )

        self._init_db()

    @property
    def db_path(self) -> Path:
        return self._db_path

    @property
    def hybrid_embeddings_active(self) -> bool:
        return self._embedder is not None

    def _try_load_local_embedder(self, model_name: str, *, cache_dir: Path | None) -> Any:
        """Load FastEmbed strictly offline (`local_files_only=True`); never downloads silently."""
        try:
            from fastembed import TextEmbedding  # type: ignore[import-not-found]
        except ImportError:
            return None
        kwargs: dict[str, Any] = {"model_name": model_name, "local_files_only": True}
        if cache_dir is not None:
            kwargs["cache_dir"] = str(cache_dir)
        try:
            return TextEmbedding(**kwargs)
        except Exception:
            return None

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self._db_path))
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS documents (
                    source_path TEXT PRIMARY KEY,
                    file_name TEXT NOT NULL,
                    file_type TEXT NOT NULL,
                    sha256 TEXT NOT NULL,
                    mtime_ns INTEGER NOT NULL,
                    indexed_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS chunks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    source_path TEXT NOT NULL,
                    file_name TEXT NOT NULL,
                    page_number INTEGER NOT NULL,
                    start_line INTEGER NOT NULL,
                    end_line INTEGER NOT NULL,
                    location TEXT NOT NULL,
                    chunk_text TEXT NOT NULL,
                    lines_json TEXT NOT NULL,
                    embedding_blob BLOB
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
        if self._db_path.exists():
            try:
                os.chmod(self._db_path, 0o600)
            except OSError:
                pass

    def _embed_texts(self, texts: list[str]) -> list[bytes | None]:
        if self._embedder is None or not texts:
            return [None for _ in texts]
        vectors = list(self._embedder.embed(texts))
        blobs: list[bytes | None] = []
        for vec in vectors:
            arr = array.array("f", [float(x) for x in vec])
            blobs.append(arr.tobytes())
        return blobs

    def index_folder(
        self,
        folder_path: str | Path,
        *,
        lang: str = "eng+fra",
        max_ocr_pages: int = MAX_OCR_PAGES_PER_BATCH,
        recursive: bool = True,
    ) -> dict[str, Any]:
        """Index an approved folder into SQLite FTS5 (+ optional local-only vectors)."""
        canonical_root = self._policy.resolve_and_check(folder_path, write=False)
        if not canonical_root.is_dir():
            raise NotADirectoryError(f"Expected directory to index: {canonical_root}")

        discovered_files: list[Path] = []
        iterator = canonical_root.rglob("*") if recursive else canonical_root.glob("*")
        for item in sorted(iterator):
            if any(part in SKIP_DIR_NAMES or part.startswith(".") for part in item.relative_to(canonical_root).parts):
                continue
            if not item.is_file():
                continue
            if item.suffix.lower() not in SUPPORTED_EXTENSIONS:
                continue
            if not self._policy.is_allowed(item, write=False):
                continue
            discovered_files.append(item)

        indexed_count = 0
        skipped_unchanged = 0
        chunk_count = 0
        warnings: list[str] = []
        unreadable: list[str] = []

        with self._connect() as conn:
            for file_path in discovered_files:
                canonical_file = self._policy.resolve_and_check(file_path, write=False)
                try:
                    file_sha = sha256_file(canonical_file)
                    mtime_ns = canonical_file.stat().st_mtime_ns
                except OSError:  # moved, or not to be read, since the folder was listed
                    unreadable.append(canonical_file.name)
                    continue
                row = conn.execute(
                    "SELECT sha256, mtime_ns FROM documents WHERE source_path = ?",
                    (str(canonical_file),),
                ).fetchone()
                if row is not None and row["sha256"] == file_sha and row["mtime_ns"] == mtime_ns:
                    skipped_unchanged += 1
                    continue

                try:
                    extracted = extract_document(
                        canonical_file,
                        policy=self._policy,
                        lang=lang,
                        max_ocr_pages=max_ocr_pages,
                        tessdata_dir=self._tessdata_dir,
                    )
                except Exception as error:  # each format has its own errors; one bad file must not hide the others
                    unreadable.append(canonical_file.name)
                    warnings.append(f"{canonical_file.name} was not read: {error}")
                    # What an older version of the file said is no longer true.
                    conn.execute("DELETE FROM chunks WHERE source_path = ?", (str(canonical_file),))
                    conn.execute("DELETE FROM documents WHERE source_path = ?", (str(canonical_file),))
                    conn.commit()
                    continue
                warnings.extend(extracted["unsupportedWarnings"])
                chunks = _chunk_pages(extracted["pages"], max_chars=MAX_CHUNK_CHARS)
                embeddings = self._embed_texts([c["text"] for c in chunks])

                conn.execute("DELETE FROM chunks WHERE source_path = ?", (str(canonical_file),))
                conn.execute(
                    """
                    INSERT OR REPLACE INTO documents
                    (source_path, file_name, file_type, sha256, mtime_ns, indexed_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        str(canonical_file),
                        canonical_file.name,
                        extracted["fileType"],
                        file_sha,
                        mtime_ns,
                        _utc_now_iso(),
                    ),
                )
                for chunk, emb in zip(chunks, embeddings):
                    conn.execute(
                        """
                        INSERT INTO chunks
                        (source_path, file_name, page_number, start_line, end_line,
                         location, chunk_text, lines_json, embedding_blob)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            str(canonical_file),
                            canonical_file.name,
                            chunk["pageNumber"],
                            chunk["startLine"],
                            chunk["endLine"],
                            chunk["location"],
                            chunk["text"],
                            json.dumps(chunk["lines"], ensure_ascii=False),
                            emb,
                        ),
                    )
                    chunk_count += 1
                indexed_count += 1
                # Kept file by file: a large folder that is stopped goes on from here the next time.
                conn.commit()

            # Prune removed files under this root
            prefix = str(canonical_root) + os.sep
            existing_rows = conn.execute(
                "SELECT source_path FROM documents WHERE substr(source_path, 1, ?) = ?",
                (len(prefix), prefix),
            ).fetchall()
            present_set = {str(self._policy.resolve_and_check(p, write=False)) for p in discovered_files}
            for row in existing_rows:
                sp = row["source_path"]
                if sp not in present_set:
                    conn.execute("DELETE FROM chunks WHERE source_path = ?", (sp,))
                    conn.execute("DELETE FROM documents WHERE source_path = ?", (sp,))

        return {
            "folderPath": str(canonical_root),
            "indexedFiles": indexed_count,
            "skippedUnchanged": skipped_unchanged,
            "chunksWritten": chunk_count,
            "hybridEmbeddingsActive": self.hybrid_embeddings_active,
            "unreadableFiles": unreadable,
            "unsupportedWarnings": warnings,
        }

    def search(self, query: str, *, limit: int = 8) -> dict[str, Any]:
        """Search indexed approved folders and return verifiable source paths & page/line citations."""
        fts_query = _build_fts_query(query)
        if not fts_query:
            return {"query": query, "results": [], "citations": []}

        terms = _query_terms(query)
        query_vec: list[float] | None = None
        if self._embedder is not None:
            query_vec = [float(x) for x in next(iter(self._embedder.embed([query])))]

        candidates: list[dict[str, Any]] = []
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT c.id, c.source_path, c.file_name, c.page_number,
                       c.start_line, c.end_line, c.location, c.chunk_text,
                       c.lines_json, c.embedding_blob,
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

            lines = json.loads(row["lines_json"])
            best_location, best_excerpt, term_hits = self._best_line_citation(
                lines, terms, fallback_location=row["location"], fallback_text=row["chunk_text"]
            )
            bm25_score = 1.0 / (1.0 + max(0.0, abs(float(row["bm25_rank"]))))
            coverage = (term_hits / len(terms)) if terms else 0.5
            score = 0.65 * coverage + 0.35 * bm25_score

            if query_vec is not None and row["embedding_blob"]:
                vec = array.array("f")
                vec.frombytes(row["embedding_blob"])
                cos = max(0.0, _cosine_similarity(query_vec, list(vec)))
                score = 0.6 * score + 0.4 * cos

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
            "hybridEmbeddingsActive": self.hybrid_embeddings_active,
            "results": top,
            "citations": top,
        }

    @staticmethod
    def _best_line_citation(
        lines: list[dict[str, Any]],
        terms: list[str],
        *,
        fallback_location: str,
        fallback_text: str,
    ) -> tuple[str, str, int]:
        if not lines:
            return fallback_location, fallback_text[:300], 0
        best_line = lines[0]
        best_hits = -1
        for line in lines:
            folded = _strip_accents(str(line["text"]).lower())
            hits = sum(1 for t in terms if t in folded)
            if hits > best_hits:
                best_hits = hits
                best_line = line
        return str(best_line["location"]), str(best_line["text"]), max(0, best_hits)
