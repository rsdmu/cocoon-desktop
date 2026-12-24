"""Make small real PDFs for the tests, with the same PDFium that reads them."""

from __future__ import annotations

import ctypes
from pathlib import Path
from typing import Any, Iterable

import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c
from PIL import Image

Placed = tuple[float, float, str]


class PdfMaker:
    """Pages of text placed in points from the top left, and pictures."""

    def __init__(self, font_file: str | Path | None = None) -> None:
        self.document = pdfium.PdfDocument.new()
        if font_file is None:
            self.font = pdfium_c.FPDFText_LoadStandardFont(self.document, b"Helvetica")
        else:
            data = Path(font_file).read_bytes()
            buffer = (ctypes.c_uint8 * len(data)).from_buffer_copy(data)
            self.font = pdfium_c.FPDFText_LoadFont(
                self.document, buffer, len(data), pdfium_c.FPDF_FONT_TRUETYPE, True
            )
        assert self.font

    def page(
        self,
        texts: Iterable[Placed] = (),
        *,
        width: float = 612,
        height: float = 792,
        size: float = 12,
        pictures: Iterable[tuple[Path, tuple[float, float, float, float]]] = (),
        rotation: int = 0,
    ) -> "PdfMaker":
        """`pictures`: (file, (left, top, right, bottom)). `rotation` turns the page as a viewer shows it."""
        page = self.document.new_page(width, height)
        for file, (left, top, right, bottom) in pictures:
            with Image.open(file) as source:
                bitmap = pdfium.PdfBitmap.from_pil(source.convert("RGB"))
            picture = pdfium.PdfImage.new(self.document)
            picture.set_bitmap(bitmap)
            matrix = pdfium.PdfMatrix().scale(right - left, bottom - top).translate(left, height - bottom)
            picture.set_matrix(matrix)
            page.insert_obj(picture)
        for left, baseline, text in texts:
            self._write(page, left, height - baseline, text, size)
        page.gen_content()
        page.set_rotation(rotation)
        page.close()
        return self

    def _write(self, page: Any, x: float, y: float, text: str, size: float) -> None:
        item = pdfium_c.FPDFPageObj_CreateTextObj(self.document, self.font, size)
        encoded = (text + "\0").encode("utf-16-le")
        units = (ctypes.c_ushort * (len(encoded) // 2)).from_buffer_copy(encoded)
        assert pdfium_c.FPDFText_SetText(item, units)
        pdfium_c.FPDFPageObj_Transform(item, 1, 0, 0, 1, x, y)
        pdfium_c.FPDFPage_InsertObject(page, item)

    def save(self, path: Path) -> Path:
        self.document.save(str(path))
        pdfium_c.FPDFFont_Close(self.font)
        self.document.close()
        return path


def stacked(lines: Iterable[str], *, left: float = 72, top: float = 72, step: float = 18) -> list[Placed]:
    return [(left, top + index * step, line) for index, line in enumerate(lines)]
