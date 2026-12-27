"""Document extraction & bounded offline EN/FR Tesseract OCR adapter."""

from __future__ import annotations

import csv
import io
import itertools
import os
import shutil
import subprocess
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

import docx
import openpyxl
from pptx import Presentation
from pypdf import PdfReader
from pypdf.errors import PyPdfError

from cocoon_adapters import pdf_text
from cocoon_adapters._upstream import locate_upstream_paths
from cocoon_adapters.excel_adapter import cells_in
from cocoon_adapters.pdf_layout import Box, Line, Word, union
from cocoon_policy.paths import PathPolicy, PolicyError
from cocoon_policy.revisions import sha256_file
from cocoon_policy.untrusted import UntrustedDataGuard

MAX_OCR_PAGES_PER_BATCH = 10
MIN_NATIVE_PDF_CHARS = 20
MIN_PICTURE_CONFIDENCE = 60.0
OCR_TIMEOUT_SECONDS = 90.0
# The same limits as `formats.ts`: past them, reading a file takes the memory of a small computer.
MAX_BYTES = 100 * 1024 * 1024
MAX_XML_BYTES = 40 * 1024 * 1024
MAX_LINES = 200_000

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


def _run_tesseract(
    image_path: Path,
    *,
    lang: str,
    tessdata_dir: str | Path | None,
    timeout_seconds: float,
    options: tuple[str, ...] = (),
) -> str:
    tesseract_bin = resolve_tesseract_bin()
    resolved_tessdata = resolve_tessdata_dir(tessdata_dir)
    _validate_tessdata_langs(resolved_tessdata, lang)
    cmd = [tesseract_bin, str(image_path), "stdout", "--oem", "1", "--psm", "3"]
    cmd += ["--tessdata-dir", str(resolved_tessdata), "-l", lang, *options]
    try:
        proc = subprocess.run(
            cmd, capture_output=True, encoding="utf-8", errors="replace", timeout=timeout_seconds, check=False
        )
    except subprocess.TimeoutExpired as error:
        raise OcrExecutionError(f"Tesseract OCR took more than {timeout_seconds:.0f} seconds on one page.") from error
    if proc.returncode != 0:
        raise OcrExecutionError(f"Tesseract OCR failed (exit {proc.returncode}): {proc.stderr.strip()}")
    return proc.stdout


def run_tesseract_ocr(
    image_path: Path,
    *,
    lang: str = "eng+fra",
    tessdata_dir: str | Path | None = None,
    timeout_seconds: float = 45.0,
) -> str:
    """Run offline Tesseract OCR (`--oem 1`) against one image using bundled `tessdata_fast`."""
    return _run_tesseract(image_path, lang=lang, tessdata_dir=tessdata_dir, timeout_seconds=timeout_seconds)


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


@dataclass
class _OcrLine:
    number: int
    line: Line


def _ocr_lines(
    image_path: Path, scale: float, *, lang: str, tessdata_dir: Path | None, wanted: Callable[[Box, float], bool]
) -> list[_OcrLine]:
    """Tesseract's words with their boxes in points. Numbers count the blank line it leaves between paragraphs."""
    table = _run_tesseract(
        image_path,
        lang=lang,
        tessdata_dir=tessdata_dir,
        timeout_seconds=OCR_TIMEOUT_SECONDS,
        options=("-c", "tessedit_create_tsv=1"),
    )
    lines: list[_OcrLine] = []
    number, paragraph, words = 0, None, []

    def close() -> None:
        if words:
            text = " ".join(word.text for word in words)
            lines.append(_OcrLine(number, Line(text, union(word.box for word in words), list(words))))
            words.clear()

    for row in csv.DictReader(io.StringIO(table), delimiter="\t", quoting=csv.QUOTE_NONE):
        if row["level"] == "4":
            close()
            here = (row["block_num"], row["par_num"])
            number += 1 if paragraph in (None, here) else 2
            paragraph = here
        elif row["level"] == "5" and (row["text"] or "").strip():
            left, top = int(row["left"]) / scale, int(row["top"]) / scale
            box = (left, top, left + int(row["width"]) / scale, top + int(row["height"]) / scale)
            if wanted(box, float(row["conf"])):
                words.append(Word(row["text"].strip(), box, *box))
    close()
    return lines


def _insert_by_place(lines: list[Line], block: list[Line]) -> None:
    """Put a block before the first line that is lower on the page and shares its width."""
    if not block:
        return
    left, top, right, _ = union(line.box for line in block)
    at = next(
        (i for i, ln in enumerate(lines) if ln.box[1] >= top and ln.box[0] < right and ln.box[2] > left), len(lines)
    )
    lines[at:at] = block


def _page_result(number: int, method: str, lines: list[tuple[int, Line]], include_words: bool) -> dict[str, Any]:
    out: list[dict[str, Any]] = []
    for index, line in lines:
        item: dict[str, Any] = {
            "lineNumber": index,
            "text": line.text,
            "location": f"page {number}, line {index}",
            "box": [round(value, 1) for value in line.box],
        }
        if include_words:
            item["words"] = [{"text": w.text, "box": [round(v, 1) for v in w.box]} for w in line.words]
        out.append(item)
    return {
        "pageNumber": number,
        "method": method,
        "lines": out,
        "text": "\n".join(item["text"] for item in out),
    }


def _ocr_page(
    document: Any, page: pdf_text.PdfPageText, *, lang: str, tessdata_dir: Path | None, include_words: bool
) -> dict[str, Any] | None:
    """Read the picture of a page and keep the text the page already has. None when the page is blank."""
    native = [word.box for line in page.lines for word in line.words]
    whole_page = page.characters < MIN_NATIVE_PDF_CHARS

    def wanted(box: Box, confidence: float) -> bool:
        if any(pdf_text.inside(box, own, margin=1.0) for own in native):
            return False
        # In a photo beside text, Tesseract sees letters that are not there: ask it to be sure.
        return whole_page or (
            confidence >= MIN_PICTURE_CONFIDENCE and any(pdf_text.inside(box, p) for p in page.unread_pictures)
        )

    with tempfile.TemporaryDirectory(prefix="cocoon-ocr-") as folder:
        image = Path(folder) / "page.png"
        scale = pdf_text.draw_page(document, page.number - 1, image)
        if scale is None:
            return None
        found = _ocr_lines(image, scale, lang=lang, tessdata_dir=tessdata_dir, wanted=wanted)

    if not page.lines:
        return _page_result(page.number, "ocr", [(item.number, item.line) for item in found], include_words)
    if whole_page:
        merged = [item.line for item in found]
        for line in page.lines:
            _insert_by_place(merged, [line])
    else:
        merged = list(page.lines)
        rest = [item.line for item in found if any(len(w.text) > 2 and w.text.isalnum() for w in item.line.words)]
        for picture in page.unread_pictures:
            _insert_by_place(merged, [line for line in rest if pdf_text.inside(line.box, picture)])
            rest = [line for line in rest if not pdf_text.inside(line.box, picture)]
    method = "hybrid_pdf_ocr" if len(merged) > len(page.lines) else "pdf_text"
    return _page_result(page.number, method, list(enumerate(merged, start=1)), include_words)


def _extract_pdf_text_only(canonical: Path, *, start_page: int) -> tuple[list[dict[str, Any]], int, int, bool, list[str]]:
    """Without PDFium: the text pypdf finds, no boxes and no scanned pages."""
    try:
        reader = PdfReader(str(canonical))
        if reader.is_encrypted and not reader.decrypt(""):
            raise pdf_text.PdfReadError(pdf_text.locked_message(canonical.name))
        total_pages = len(reader.pages)
        texts = [reader.pages[idx].extract_text() or "" for idx in range(start_page - 1, total_pages)]
    except PyPdfError as error:
        raise pdf_text.PdfReadError(pdf_text.damaged_message(canonical.name)) from error
    pages_out: list[dict[str, Any]] = []
    for page_num, text in enumerate(texts, start=start_page):
        if len("".join(text.split())) < MIN_NATIVE_PDF_CHARS:
            continue
        lines = _text_to_lines(text, page_number=page_num)
        joined = "\n".join(line["text"] for line in lines)
        pages_out.append({"pageNumber": page_num, "method": "pdf_text", "lines": lines, "text": joined})
    warnings = [
        f"pypdfium2 is not installed: columns are not sorted and {len(texts) - len(pages_out)} page(s) "
        'with little or no text were skipped. Install it with: pip install -e ".[dev]"'
    ]
    return pages_out, total_pages, 0, False, warnings


def _extract_pdf(
    canonical: Path,
    *,
    lang: str,
    max_ocr_pages: int,
    start_page: int,
    tessdata_dir: Path | None,
    include_words: bool,
) -> tuple[list[dict[str, Any]], int, int, bool, list[str]]:
    if not pdf_text.is_available():
        return _extract_pdf_text_only(canonical, start_page=start_page)

    warnings: list[str] = []
    pages_out: list[dict[str, Any]] = []
    unread_pictures: list[int] = []
    ocr_pages_done = 0
    truncated = False

    with pdf_text.open_pdf(canonical) as document:
        total_pages = len(document)
        for idx in range(start_page - 1, total_pages):
            page_num = idx + 1
            try:
                page = pdf_text.read_page(document, idx)
            except RuntimeError:  # PDFium's own error: one bad page must not hide the others
                warnings.append(f"Page {page_num} of {total_pages} is damaged and was skipped.")
                continue
            has_text = page.characters >= MIN_NATIVE_PDF_CHARS or (page.only_text and bool(page.lines))
            result = None
            if not has_text and ocr_pages_done >= max_ocr_pages:
                truncated = True
                warnings.append(
                    f"OCR batch limit ({max_ocr_pages} pages) reached at page {page_num} of {total_pages}; "
                    f"call again with start_page={page_num} to process remaining scanned pages."
                )
                break
            if not has_text or (page.unread_pictures and ocr_pages_done < max_ocr_pages):
                try:
                    result = _ocr_page(
                        document, page, lang=lang, tessdata_dir=tessdata_dir, include_words=include_words
                    )
                    ocr_pages_done += result is not None
                except OcrExecutionError:
                    if not has_text:
                        raise
                    unread_pictures.append(page_num)
            elif page.unread_pictures:
                unread_pictures.append(page_num)
            if result is None:
                numbered = list(enumerate(page.lines, start=1))
                result = _page_result(page_num, "pdf_text", numbered, include_words)
            pages_out.append(result)

    if unread_pictures:
        shown = ", ".join(str(number) for number in unread_pictures[:12])
        more = f" and {len(unread_pictures) - 12} more" if len(unread_pictures) > 12 else ""
        warnings.append(
            f"The text of page(s) {shown}{more} was read, but not the pictures on them; "
            f"call again with start_page={unread_pictures[0]} to read these."
        )
    return pages_out, total_pages, ocr_pages_done, truncated, warnings


def _refuse_heavy(canonical: Path, ext: str) -> None:
    """A small archive can hold far more than any office file, and a text can be millions of lines."""
    heavy = canonical.stat().st_size > MAX_BYTES
    if not heavy and ext in {".docx", ".xlsx", ".pptx"}:
        with zipfile.ZipFile(canonical) as archive:
            parts = [one.file_size for one in archive.infolist() if one.filename.lower().endswith((".xml", ".rels", ".vml"))]
        heavy = sum(parts) > MAX_XML_BYTES
    elif not heavy and ext in TEXT_EXTENSIONS - {".eml"}:
        heavy = canonical.read_bytes().count(b"\n") > MAX_LINES
    if heavy:
        raise ValueError(f"{canonical.name} is too large to read.")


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
        for row_idx, cells in itertools.groupby(cells_in(ws), key=lambda cell: cell.row):
            non_empty = [str(c.value) for c in cells if c.value is not None and str(c.value).strip()]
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
    include_words: bool = False,
) -> dict[str, Any]:
    """Extract text with exact page/line citations and bounded offline EN/FR Tesseract OCR.

    Lines of a PDF carry `box` ([left, top, right, bottom] in points on the page as displayed);
    `include_words` adds each word with its own box.
    """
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
    _refuse_heavy(canonical, ext)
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
            include_words=include_words,
        )
        warnings.extend(pdf_warnings)
        methods_used = {p["method"] for p in pages if p["lines"]}
        if methods_used == {"ocr"}:
            method = "ocr"
        elif methods_used & {"ocr", "hybrid_pdf_ocr"}:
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
