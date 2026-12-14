"""Document extraction & bounded offline EN/FR Tesseract OCR adapter."""

from __future__ import annotations

import csv
import io
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

import docx
try:
    import pymupdf as fitz  # PyMuPDF (preferred modern import name)
except Exception:  # pragma: no cover - e.g., Windows host missing Visual C++ Redistributable
    try:
        import fitz  # type: ignore[no-redef]
    except Exception:
        fitz = None  # type: ignore[assignment]
import openpyxl
from pptx import Presentation
from pypdf import PdfReader

from cocoon_adapters._upstream import locate_upstream_paths
from cocoon_policy.approvals import UntrustedDataGuard
from cocoon_policy.paths import PathPolicy, PolicyError
from cocoon_policy.revisions import sha256_file

MAX_OCR_PAGES_PER_BATCH = 10
MIN_NATIVE_PDF_CHARS = 20

IMAGE_EXTENSIONS = frozenset({".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".webp"})
TEXT_EXTENSIONS = frozenset({".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".eml", ".log"})
SUPPORTED_EXTENSIONS = (
    IMAGE_EXTENSIONS | TEXT_EXTENSIONS | {".pdf", ".docx", ".xlsx", ".pptx"}
)


class OcrExecutionError(PolicyError):
    """Raised when Tesseract OCR cannot run or bundled tessdata is missing."""


def resolve_tessdata_dir(explicit_dir: str | Path | None = None) -> Path:
    if explicit_dir is not None:
        candidate = Path(explicit_dir).expanduser().resolve()
        if candidate.is_dir():
            return candidate
        raise OcrExecutionError(f"Explicit tessdata directory not found: {candidate}")
    bundled = locate_upstream_paths().tessdata_dir
    if bundled.is_dir():
        return bundled
    raise OcrExecutionError(f"Bundled tessdata directory not found at {bundled}")


def _validate_tessdata_langs(tessdata_dir: Path, lang: str) -> list[str]:
    langs = [part.strip() for part in lang.split("+") if part.strip()]
    if not langs:
        raise OcrExecutionError("At least one OCR language (e.g. 'eng', 'fra', 'eng+fra') is required.")
    missing = [code for code in langs if not (tessdata_dir / f"{code}.traineddata").is_file()]
    if missing:
        raise OcrExecutionError(
            f"Missing traineddata model(s) in {tessdata_dir}: {', '.join(missing)}"
        )
    return langs


def resolve_tesseract_bin() -> str:
    """Prefer explicit or bundled Cocoon tesseract binary before system PATH."""
    env_bin = os.environ.get("COCOON_TESSERACT_BIN")
    if env_bin and Path(env_bin).is_file():
        return str(Path(env_bin).resolve())
    here = Path(__file__).resolve()
    if len(here.parents) > 2:
        exe_name = "tesseract.exe" if os.name == "nt" else "tesseract"
        bundled = here.parents[2] / "bin" / exe_name
        if bundled.is_file():
            return str(bundled)
    found = shutil.which("tesseract")
    if found:
        return found
    raise OcrExecutionError("Tesseract binary was not found (checked COCOON_TESSERACT_BIN, bundled bin/, and PATH).")


def run_tesseract_ocr(
    image_path: Path,
    *,
    lang: str = "eng+fra",
    tessdata_dir: str | Path | None = None,
    timeout_seconds: float = 45.0,
) -> str:
    """Run offline Tesseract OCR (`--oem 1`) against one image using bundled `tessdata_fast`."""
    tesseract_bin = resolve_tesseract_bin()
    resolved_tessdata = resolve_tessdata_dir(tessdata_dir)
    _validate_tessdata_langs(resolved_tessdata, lang)

    cmd = [
        tesseract_bin,
        str(image_path),
        "stdout",
        "--oem",
        "1",
        "--psm",
        "3",
        "--tessdata-dir",
        str(resolved_tessdata),
        "-l",
        lang,
    ]
    proc = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        timeout=timeout_seconds,
        check=False,
    )
    if proc.returncode != 0:
        raise OcrExecutionError(
            f"Tesseract OCR failed (exit {proc.returncode}): {proc.stderr.strip()}"
        )
    return proc.stdout


def _text_to_lines(text: str, *, page_number: int | None = None, prefix: str | None = None) -> list[dict[str, Any]]:
    lines: list[dict[str, Any]] = []
    for idx, raw_line in enumerate(text.splitlines(), start=1):
        cleaned = raw_line.strip()
        if not cleaned:
            continue
        if prefix is not None:
            location = f"{prefix}, line {idx}"
        elif page_number is not None:
            location = f"page {page_number}, line {idx}"
        else:
            location = f"line {idx}"
        lines.append({"lineNumber": idx, "text": cleaned, "location": location})
    return lines


def _extract_pdf(
    canonical: Path,
    *,
    lang: str,
    max_ocr_pages: int,
    start_page: int,
    tessdata_dir: Path | None,
) -> tuple[list[dict[str, Any]], int, int, bool, list[str]]:
    warnings: list[str] = []
    pages_out: list[dict[str, Any]] = []
    ocr_pages_done = 0
    truncated = False

    if fitz is None:
        reader = PdfReader(str(canonical))
        total_pages = len(reader.pages)
        first_idx = max(0, start_page - 1)
        scanned_skipped = 0
        for idx in range(first_idx, total_pages):
            page_num = idx + 1
            pypdf_text = reader.pages[idx].extract_text() or ""
            if len("".join(pypdf_text.split())) >= MIN_NATIVE_PDF_CHARS:
                lines = _text_to_lines(pypdf_text, page_number=page_num)
                pages_out.append(
                    {
                        "pageNumber": page_num,
                        "method": "pdf_text",
                        "lines": lines,
                        "text": "\n".join(line["text"] for line in lines),
                    }
                )
            else:
                scanned_skipped += 1
        if scanned_skipped:
            warnings.append(
                f"PyMuPDF native rasterizer unavailable ({scanned_skipped} scanned PDF page(s) skipped); "
                "install the Visual C++ Redistributable on Windows to enable scanned PDF OCR."
            )
        return pages_out, total_pages, 0, False, warnings

    doc = fitz.open(str(canonical))
    try:
        total_pages = len(doc)
        first_idx = max(0, start_page - 1)
        for idx in range(first_idx, total_pages):
            page_num = idx + 1
            page = doc.load_page(idx)
            native_text = page.get_text("text") or ""
            if len("".join(native_text.split())) >= MIN_NATIVE_PDF_CHARS:
                lines = _text_to_lines(native_text, page_number=page_num)
                pages_out.append(
                    {
                        "pageNumber": page_num,
                        "method": "pdf_text",
                        "lines": lines,
                        "text": "\n".join(line["text"] for line in lines),
                    }
                )
                continue

            # Fallback to pypdf check before invoking OCR
            if idx == 0 and total_pages <= 50:
                try:
                    reader = PdfReader(str(canonical))
                    pypdf_text = reader.pages[idx].extract_text() or ""
                    if len("".join(pypdf_text.split())) >= MIN_NATIVE_PDF_CHARS:
                        lines = _text_to_lines(pypdf_text, page_number=page_num)
                        pages_out.append(
                            {
                                "pageNumber": page_num,
                                "method": "pdf_text",
                                "lines": lines,
                                "text": "\n".join(line["text"] for line in lines),
                            }
                        )
                        continue
                except Exception:
                    pass

            if ocr_pages_done >= max_ocr_pages:
                truncated = True
                warnings.append(
                    f"OCR batch limit ({max_ocr_pages} pages) reached at page {page_num} of {total_pages}; "
                    f"call again with start_page={page_num} to process remaining scanned pages."
                )
                break

            pix = page.get_pixmap(matrix=fitz.Matrix(250 / 72, 250 / 72), alpha=False)
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp_img:
                tmp_path = Path(tmp_img.name)
            try:
                pix.save(str(tmp_path))
                ocr_text = run_tesseract_ocr(tmp_path, lang=lang, tessdata_dir=tessdata_dir)
            finally:
                if tmp_path.exists():
                    tmp_path.unlink()

            ocr_pages_done += 1
            lines = _text_to_lines(ocr_text, page_number=page_num)
            pages_out.append(
                {
                    "pageNumber": page_num,
                    "method": "ocr",
                    "lines": lines,
                    "text": "\n".join(line["text"] for line in lines),
                }
            )
    finally:
        doc.close()

    return pages_out, total_pages, ocr_pages_done, truncated, warnings


def _extract_docx(canonical: Path) -> list[dict[str, Any]]:
    document = docx.Document(str(canonical))
    lines: list[dict[str, Any]] = []
    line_idx = 0
    for p_idx, para in enumerate(document.paragraphs, start=1):
        text = para.text.strip()
        if not text:
            continue
        line_idx += 1
        lines.append({"lineNumber": line_idx, "text": text, "location": f"paragraph {p_idx}"})
    for t_idx, table in enumerate(document.tables, start=1):
        for r_idx, row in enumerate(table.rows, start=1):
            row_text = " | ".join(cell.text.strip() for cell in row.cells if cell.text.strip())
            if not row_text:
                continue
            line_idx += 1
            lines.append(
                {
                    "lineNumber": line_idx,
                    "text": row_text,
                    "location": f"table {t_idx}, row {r_idx}",
                }
            )
    return [
        {
            "pageNumber": 1,
            "method": "native",
            "lines": lines,
            "text": "\n".join(item["text"] for item in lines),
        }
    ]


def _extract_xlsx(canonical: Path) -> list[dict[str, Any]]:
    wb = openpyxl.load_workbook(canonical, data_only=False)
    pages: list[dict[str, Any]] = []
    for idx, ws in enumerate(wb.worksheets, start=1):
        lines: list[dict[str, Any]] = []
        for row_idx in range(1, ws.max_row + 1):
            vals = [ws.cell(row=row_idx, column=c).value for c in range(1, ws.max_column + 1)]
            non_empty = [str(v) for v in vals if v is not None and str(v).strip()]
            if not non_empty:
                continue
            lines.append(
                {
                    "lineNumber": row_idx,
                    "text": " | ".join(non_empty),
                    "location": f"{ws.title}, row {row_idx}",
                }
            )
        pages.append(
            {
                "pageNumber": idx,
                "method": "native",
                "lines": lines,
                "text": "\n".join(item["text"] for item in lines),
            }
        )
    return pages


def _extract_pptx(canonical: Path) -> list[dict[str, Any]]:
    prs = Presentation(str(canonical))
    pages: list[dict[str, Any]] = []
    for s_idx, slide in enumerate(prs.slides, start=1):
        lines: list[dict[str, Any]] = []
        line_num = 0
        for shape in slide.shapes:
            if shape.has_text_frame:
                for para in shape.text_frame.paragraphs:
                    text = para.text.strip()
                    if text:
                        line_num += 1
                        lines.append(
                            {
                                "lineNumber": line_num,
                                "text": text,
                                "location": f"slide {s_idx}, line {line_num}",
                            }
                        )
            if shape.has_table:
                for row in shape.table.rows:
                    row_text = " | ".join(c.text.strip() for c in row.cells if c.text.strip())
                    if row_text:
                        line_num += 1
                        lines.append(
                            {
                                "lineNumber": line_num,
                                "text": row_text,
                                "location": f"slide {s_idx}, line {line_num}",
                            }
                        )
        pages.append(
            {
                "pageNumber": s_idx,
                "method": "native",
                "lines": lines,
                "text": "\n".join(item["text"] for item in lines),
            }
        )
    return pages


def _extract_text_file(canonical: Path) -> list[dict[str, Any]]:
    raw = canonical.read_text(encoding="utf-8", errors="replace")
    if canonical.suffix.lower() == ".csv":
        reader = csv.reader(io.StringIO(raw))
        lines: list[dict[str, Any]] = []
        for idx, row in enumerate(reader, start=1):
            joined = " | ".join(col.strip() for col in row if col.strip())
            if joined:
                lines.append({"lineNumber": idx, "text": joined, "location": f"line {idx}"})
    else:
        lines = _text_to_lines(raw, page_number=None)
    return [
        {
            "pageNumber": 1,
            "method": "native",
            "lines": lines,
            "text": "\n".join(item["text"] for item in lines),
        }
    ]


def extract_document(
    path: str | Path,
    *,
    policy: PathPolicy,
    lang: str = "eng+fra",
    max_ocr_pages: int = MAX_OCR_PAGES_PER_BATCH,
    start_page: int = 1,
    tessdata_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Extract text with exact page/line citations and bounded offline EN/FR Tesseract OCR."""
    canonical = policy.resolve_and_check(path, write=False)
    if not canonical.is_file():
        raise FileNotFoundError(f"Document not found: {canonical}")

    warnings: list[str] = []
    clamped_batch = max(1, min(int(max_ocr_pages), MAX_OCR_PAGES_PER_BATCH))
    if int(max_ocr_pages) > MAX_OCR_PAGES_PER_BATCH:
        warnings.append(
            f"Requested max_ocr_pages={max_ocr_pages} exceeded bounded batch ceiling; "
            f"clamped to {MAX_OCR_PAGES_PER_BATCH}."
        )

    ext = canonical.suffix.lower()
    ocr_pages_processed = 0
    truncated = False
    total_pages = 1
    method = "native"
    resolved_tessdata = Path(tessdata_dir).expanduser() if tessdata_dir else None

    if ext == ".pdf":
        pages, total_pages, ocr_pages_processed, truncated, pdf_warnings = _extract_pdf(
            canonical,
            lang=lang,
            max_ocr_pages=clamped_batch,
            start_page=max(1, int(start_page)),
            tessdata_dir=resolved_tessdata,
        )
        warnings.extend(pdf_warnings)
        methods_used = {p["method"] for p in pages}
        if methods_used == {"ocr"}:
            method = "ocr"
        elif "ocr" in methods_used:
            method = "hybrid_pdf_ocr"
        else:
            method = "pdf_text"
    elif ext in IMAGE_EXTENSIONS:
        ocr_text = run_tesseract_ocr(canonical, lang=lang, tessdata_dir=resolved_tessdata)
        lines = _text_to_lines(ocr_text, page_number=1)
        pages = [
            {
                "pageNumber": 1,
                "method": "ocr",
                "lines": lines,
                "text": "\n".join(line["text"] for line in lines),
            }
        ]
        ocr_pages_processed = 1
        method = "ocr"
    elif ext == ".docx":
        pages = _extract_docx(canonical)
        total_pages = len(pages)
    elif ext == ".xlsx":
        pages = _extract_xlsx(canonical)
        total_pages = len(pages)
    elif ext == ".pptx":
        pages = _extract_pptx(canonical)
        total_pages = len(pages)
    elif ext in TEXT_EXTENSIONS:
        pages = _extract_text_file(canonical)
    else:
        warnings.append(f"Unsupported file extension {ext!r}; attempted UTF-8 text fallback.")
        pages = _extract_text_file(canonical)

    plain_text = "\n\n".join(p["text"] for p in pages if p["text"]).strip()
    injection_signals = UntrustedDataGuard.detect_injection_signals(plain_text)
    wrapped_text = UntrustedDataGuard.wrap_untrusted_document(
        plain_text,
        source_path=str(canonical),
        file_type=ext.lstrip(".") or "document",
        metadata={"method": method, "pages": total_pages},
    )

    return {
        "sourcePath": str(canonical),
        "fileName": canonical.name,
        "fileType": ext.lstrip(".") or "unknown",
        "sha256": sha256_file(canonical),
        "extractionMethod": method,
        "ocrLanguage": lang,
        "pageCount": total_pages,
        "ocrPagesProcessed": ocr_pages_processed,
        "truncated": truncated,
        "pages": pages,
        "plainText": plain_text,
        "wrappedText": wrapped_text,
        "injectionSignals": injection_signals,
        "unsupportedWarnings": warnings,
    }
