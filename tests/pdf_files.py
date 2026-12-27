"""Make small real PDFs for the tests, with the same PDFium that reads them."""

from __future__ import annotations

import ctypes
import math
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
        turn: int = 0,
    ) -> "PdfMaker":
        """`pictures`: (file, (left, top, right, bottom)). `rotation` turns the page as a viewer shows it, `turn` each text, against the clock."""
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
            self._write(page, left, height - baseline, text, size, turn)
        page.gen_content()
        page.set_rotation(rotation)
        page.close()
        return self

    def _write(self, page: Any, x: float, y: float, text: str, size: float, turn: int = 0) -> None:
        item = pdfium_c.FPDFPageObj_CreateTextObj(self.document, self.font, size)
        encoded = (text + "\0").encode("utf-16-le")
        units = (ctypes.c_ushort * (len(encoded) // 2)).from_buffer_copy(encoded)
        assert pdfium_c.FPDFText_SetText(item, units)
        cos, sin = round(math.cos(math.radians(turn))), round(math.sin(math.radians(turn)))
        pdfium_c.FPDFPageObj_Transform(item, cos, sin, -sin, cos, x, y)
        pdfium_c.FPDFPage_InsertObject(page, item)

    def save(self, path: Path) -> Path:
        self.document.save(str(path))
        pdfium_c.FPDFFont_Close(self.font)
        self.document.close()
        return path


def stacked(lines: Iterable[str], *, left: float = 72, top: float = 72, step: float = 18) -> list[Placed]:
    return [(left, top + index * step, line) for index, line in enumerate(lines)]


def write_in(path: Path, words: str, box: tuple[float, float, float, float]) -> None:
    """Adds a field of a form to the first page, already filled with `words`. `box`: left, bottom, right, top, in points."""
    from pypdf import PdfReader, PdfWriter
    from pypdf.generic import ArrayObject, DictionaryObject, FloatObject, NameObject, NumberObject, StreamObject, TextStringObject

    def names(**values: Any) -> DictionaryObject:
        return DictionaryObject({NameObject(f"/{key}"): value for key, value in values.items()})

    writer = PdfWriter(clone_from=PdfReader(path))
    font = writer._add_object(names(Type=NameObject("/Font"), Subtype=NameObject("/Type1"), BaseFont=NameObject("/Helvetica")))
    fonts = names(Font=names(Helv=font))
    look = StreamObject()
    look._data = f"/Tx BMC q BT /Helv 12 Tf 0 g 2 6 Td ({words}) Tj ET Q EMC".encode()
    size = ArrayObject([FloatObject(one) for one in (0, 0, box[2] - box[0], box[3] - box[1])])
    look.update(names(Type=NameObject("/XObject"), Subtype=NameObject("/Form"), BBox=size, Resources=fonts))
    field = writer._add_object(names(
        Type=NameObject("/Annot"), Subtype=NameObject("/Widget"), FT=NameObject("/Tx"), T=TextStringObject("Name"),
        V=TextStringObject(words), F=NumberObject(4), DA=TextStringObject("/Helv 12 Tf 0 g"),
        Rect=ArrayObject([FloatObject(one) for one in box]), AP=names(N=writer._add_object(look)),
    ))
    writer.pages[0][NameObject("/Annots")] = ArrayObject([field])
    writer.root_object[NameObject("/AcroForm")] = names(Fields=ArrayObject([field]), DR=fonts, DA=TextStringObject("/Helv 12 Tf 0 g"))
    writer.write(path)
