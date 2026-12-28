"""Read a PDF with PDFium, one page at a time: words with their places, pictures without text, page images."""

from __future__ import annotations

import ctypes
import math
import unicodedata
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Iterator

try:
    import pypdfium2 as pdfium
    import pypdfium2.raw as pdfium_c
except Exception:  # pragma: no cover - the other adapters must load even where PDFium cannot
    pdfium = None  # type: ignore[assignment]

from cocoon_adapters.pdf_layout import Box, Line, Word, lines_in_reading_order
from cocoon_policy.paths import PolicyError

OCR_DPI = 300
# A0 at 300 dpi is 140 million pixels; past this a page is drawn smaller, so memory stays bounded.
MAX_RENDER_PIXELS = 36_000_000
MIN_PICTURE_SHARE = 0.08
MAX_WORDS_SHARE_OF_UNREAD_PICTURE = 0.03
MAX_UNREADABLE_GLYPHS = 0.3
SPACING_ACCENTS = {"`": "\u0300", "´": "\u0301", "ˆ": "\u0302", "¨": "\u0308", "¸": "\u0327"}


class PdfReadError(PolicyError):
    """The PDF is locked, damaged or empty: the message says which."""


@dataclass
class PdfPageText:
    number: int
    width: float
    height: float
    lines: list[Line]
    unread_pictures: list[Box]
    only_text: bool

    @property
    def characters(self) -> int:
        return sum(len(word.text) for line in self.lines for word in line.words)


@dataclass(slots=True)
class _Glyph:
    text: str
    left: float
    bottom: float
    right: float
    top: float
    angle: int


def is_available() -> bool:
    return pdfium is not None


def locked_message(name: str) -> str:
    return f"{name} is protected by a password. Remove the password, or save an open copy, then try again."


def damaged_message(name: str) -> str:
    return f"{name} is damaged or is not a PDF, so it cannot be read. Try to get a new copy of it."


@contextmanager
def open_pdf(path: Path) -> Iterator[Any]:
    try:
        document = pdfium.PdfDocument(str(path))
    except pdfium.PdfiumError as error:
        locked = error.err_code in (pdfium_c.FPDF_ERR_PASSWORD, pdfium_c.FPDF_ERR_SECURITY)
        raise PdfReadError((locked_message if locked else damaged_message)(path.name)) from error
    try:
        if len(document) == 0:
            raise PdfReadError(damaged_message(path.name))
        if document.get_formtype() != pdfium_c.FORMTYPE_NONE:
            document.init_forms()
        yield document
    finally:
        document.close()


@contextmanager
def open_page(document: Any, index: int) -> Iterator[Any]:
    page = document.get_page(index)
    try:
        # What was typed in a form lives in annotations: lay it on the page (in memory) to read it too.
        if pdfium_c.FPDFPage_GetAnnotCount(page) > 0:
            flat = pdfium_c.FPDFPage_Flatten(page, pdfium_c.FLAT_NORMALDISPLAY)
            if flat == pdfium_c.FLATTEN_SUCCESS:
                page.close()
                page = document.get_page(index)
        yield page
    finally:
        page.close()


class Frame:
    """From PDF points (origin at the bottom left, page not turned) to the page as displayed."""

    def __init__(self, page: Any) -> None:
        self.left, self.bottom, self.right, self.top = page.get_bbox()
        self.rotation = page.get_rotation() % 360
        self.width, self.height = page.get_size()

    def _point(self, x: float, y: float) -> tuple[float, float]:
        if self.rotation == 90:
            return y - self.bottom, x - self.left
        if self.rotation == 180:
            return self.right - x, y - self.bottom
        if self.rotation == 270:
            return self.top - y, self.right - x
        return x - self.left, self.top - y

    def box(self, left: float, bottom: float, right: float, top: float) -> Box:
        if self.rotation == 0 and left <= right and bottom <= top:
            return left - self.left, self.top - top, right - self.left, self.top - bottom
        (x0, y0), (x1, y1) = self._point(left, bottom), self._point(right, top)
        return (min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1))

    def holds(self, box: Box) -> bool:
        x, y = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
        return 0 <= x <= self.width and 0 <= y <= self.height


def _glyphs(textpage: Any) -> Iterator[_Glyph | None]:
    """Characters in the order of the file; None between two words."""
    raw = textpage.raw
    code_at, box_at, angle_at = pdfium_c.FPDFText_GetUnicode, pdfium_c.FPDFText_GetLooseCharBox, pdfium_c.FPDFText_GetCharAngle
    rect = pdfium_c.FS_RECTF()
    here = ctypes.byref(rect)
    left, right, bottom, top = (ctypes.c_double() for _ in range(4))
    for index in range(textpage.count_chars()):
        code = code_at(raw, index)
        char = chr(code)
        if not char.isalnum():
            # A soft hyphen that is drawn is a hyphen; some fonts name theirs so.
            if code in (2, 0xAD) or pdfium_c.FPDFText_IsHyphen(raw, index) == 1:
                char = "-"
            if char.isspace():
                yield None
                continue
            if code and unicodedata.category(char) in ("Cc", "Cf"):
                continue
        if not box_at(raw, index, here) or rect.top - rect.bottom < 0.5:
            pdfium_c.FPDFText_GetCharBox(raw, index, left, right, bottom, top)
            rect.left, rect.right, rect.bottom, rect.top = left.value, right.value, bottom.value, top.value
        angle = 0
        turned = angle_at(raw, index)
        if turned:
            # PDFium turns with the clock, the places of a PDF against it.
            degrees = round(-math.degrees(turned)) % 360
            nearest = round(degrees / 90) * 90
            angle = nearest % 360 if abs(degrees - nearest) <= 10 else degrees
        yield _Glyph(char, rect.left, rect.bottom, rect.right, rect.top, angle)


def _readable(glyph: _Glyph) -> bool:
    return glyph.text.isalnum() or glyph.text not in ("\0", "\ufffd") and unicodedata.category(glyph.text) not in ("Co", "Cn", "Cs")


def _clean(text: str) -> str:
    """Ligatures become letters and accents join their letter; other signs (², ½, …) stay as written."""
    letters = "".join(
        unicodedata.normalize("NFKC", char) if "\ufb00" <= char <= "\ufb06" else char for char in text
    )
    return unicodedata.normalize("NFC", letters)


class _WordBuilder:
    def __init__(self, frame: Frame) -> None:
        self.frame = frame
        self.words: list[Word] = []
        self.text = ""
        self.boxes: list[tuple[float, float, float, float]] = []
        self.places: list[Box] = []
        self.angle = 0

    def add(self, glyph: _Glyph) -> None:
        if glyph.angle == 0 and glyph.left <= glyph.right and glyph.bottom <= glyph.top:
            here = (glyph.left, -glyph.top, glyph.right, -glyph.bottom)
        else:
            turn = math.radians(glyph.angle)
            cos, sin = math.cos(turn), math.sin(turn)
            corners = [(x, y) for x in (glyph.left, glyph.right) for y in (glyph.bottom, glyph.top)]
            us = [x * cos + y * sin for x, y in corners]
            vs = [x * sin - y * cos for x, y in corners]
            here = (min(us), min(vs), max(us), max(vs))
        if self.boxes and self._starts_a_word(glyph, here):
            self.close()
        self.angle = glyph.angle
        self.text = self._with_accent(glyph.text, here)
        self.boxes.append(here)
        self.places.append(self.frame.box(glyph.left, glyph.bottom, glyph.right, glyph.top))

    def _starts_a_word(self, glyph: _Glyph, here: tuple[float, float, float, float]) -> bool:
        last = self.boxes[-1]
        size = max(here[3] - here[1], last[3] - last[1], 1.0)
        overlap = min(here[3], last[3]) - max(here[1], last[1])
        gap = here[0] - last[2]
        smallest = min(here[3] - here[1], last[3] - last[1])
        return glyph.angle != self.angle or overlap < 0.3 * smallest or gap > 0.5 * size or gap < -1.5 * size

    def _with_accent(self, char: str, here: tuple[float, float, float, float]) -> str:
        """Some files (LaTeX) draw « é » as a letter and an accent over it: make it one letter again."""
        if self.boxes:
            last = self.boxes[-1]
            shared = min(here[2], last[2]) - max(here[0], last[0])
            if shared > 0.5 * min(here[2] - here[0], last[2] - last[0]):
                if char in SPACING_ACCENTS and self.text[-1].isalpha():
                    return self.text + SPACING_ACCENTS[char]
                if self.text[-1] in SPACING_ACCENTS and char.isalpha():
                    letter = {"ı": "i", "ȷ": "j"}.get(char, char)
                    return self.text[:-1] + letter + SPACING_ACCENTS[self.text[-1]]
        return self.text + char

    def close(self) -> None:
        if self.boxes:
            lefts, tops, rights, bottoms = zip(*self.places)
            box = (min(lefts), min(tops), max(rights), max(bottoms))
            if self.frame.holds(box):
                u0, v0, u1, v1 = zip(*self.boxes)
                word = Word(_clean(self.text), box, min(u0), min(v0), max(u1), max(v1), self.angle)
                self.words.append(word)
        self.text, self.boxes, self.places = "", [], []


def read_words(page: Any, frame: Frame) -> list[Word]:
    textpage = page.get_textpage()
    try:
        builder = _WordBuilder(frame)
        total = unreadable = 0
        for glyph in _glyphs(textpage):
            if glyph is None:
                builder.close()
                continue
            total += 1
            if _readable(glyph):
                builder.add(glyph)
            else:
                unreadable += 1
        builder.close()
    finally:
        textpage.close()
    # A font without its table of letters gives nonsense: say « no text », and the page goes to OCR.
    return [] if total and unreadable > MAX_UNREADABLE_GLYPHS * total else builder.words


def _area(box: Box) -> float:
    return max(0.0, box[2] - box[0]) * max(0.0, box[3] - box[1])


def _picture_box(picture: Any, frame: Frame) -> Box:
    bounds = picture.get_bounds()
    form = picture.container
    while form is not None:
        bounds = form.get_matrix().on_rect(*bounds)
        form = form.container
    x0, y0, x1, y1 = frame.box(*bounds)
    return (max(0.0, x0), max(0.0, y0), min(frame.width, x1), min(frame.height, y1))


def inside(box: Box, area: Box, margin: float = 0.0) -> bool:
    x, y = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    return area[0] - margin <= x <= area[2] + margin and area[1] - margin <= y <= area[3] + margin


def _survey(page: Any, frame: Frame, words: list[Word]) -> tuple[list[Box], bool]:
    """Pictures large enough to hold text that no word covers, and whether the page has nothing but text."""
    only_text = True
    pictures: list[Box] = []
    for item in page.get_objects(max_depth=5):
        if item.type not in (pdfium_c.FPDF_PAGEOBJ_TEXT, pdfium_c.FPDF_PAGEOBJ_FORM):
            only_text = False
        if item.type == pdfium_c.FPDF_PAGEOBJ_IMAGE:
            pictures.append(_picture_box(item, frame))
    unread = []
    for picture in pictures:
        if _area(picture) < MIN_PICTURE_SHARE * frame.width * frame.height:
            continue
        covered = sum(_area(word.box) for word in words if inside(word.box, picture))
        if covered < MAX_WORDS_SHARE_OF_UNREAD_PICTURE * _area(picture):
            unread.append(picture)
    return unread, only_text


def read_page(document: Any, index: int) -> PdfPageText:
    with open_page(document, index) as page:
        frame = Frame(page)
        words = read_words(page, frame)
        unread, only_text = _survey(page, frame, words)
    lines = lines_in_reading_order(words)
    return PdfPageText(index + 1, frame.width, frame.height, lines, unread, only_text)


def draw_page(document: Any, index: int, target: Path) -> float | None:
    """Save the page as a grey PNG for OCR. Gives the pixels per point, or None when the page is blank."""
    with open_page(document, index) as page:
        width, height = page.get_size()
        scale = min(OCR_DPI / 72, math.sqrt(MAX_RENDER_PIXELS / max(width * height, 1.0)))
        bitmap = page.render(scale=scale, grayscale=True)
        try:
            image = bitmap.to_pil()
            darkest, lightest = image.getextrema()
            if lightest - darkest < 8:
                return None
            image.save(target, format="PNG", dpi=(scale * 72, scale * 72))
        finally:
            bitmap.close()
    return scale
