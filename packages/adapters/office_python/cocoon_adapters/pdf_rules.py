"""The straight lines drawn on a page of a form, and the cell that they make around a field."""

from __future__ import annotations

import ctypes
from dataclasses import dataclass, field
from typing import Any

try:
    import pypdfium2.raw as pdfium_c
except Exception:  # pragma: no cover - the other adapters must load even where PDFium cannot
    pdfium_c = None  # type: ignore[assignment]

from cocoon_adapters.pdf_layout import Box, Fragment, Word, union
from cocoon_adapters.pdf_text import Frame

THIN = 2.5
SHORTEST = 9.0
SMALL = 14.0
"""A box to tick is no cell."""
SMALLEST = 5.0
"""Under this, a dot or a bullet."""
WIDE, TALLEST = 100.0, 60.0
"""Of a strip behind a heading."""
MOST_POINTS = 400
"""A drawing of many strokes is a logo or a map."""
MOST_LINES = 6000
SLACK = 3.0


@dataclass
class Rules:
    across: list[tuple[float, float, float]] = field(default_factory=list)
    """Height, left end, right end."""
    down: list[tuple[float, float, float]] = field(default_factory=list)
    """Place from the left, top, bottom."""
    bands: list[Box] = field(default_factory=list)
    """The dark or grey strips that a form puts behind its headings."""
    low: list[tuple[float, float, float]] = field(default_factory=list)
    """The sides of a low row, when each is drawn alone: `cell` and `parted` do without them."""
    ticks: list[Box] = field(default_factory=list)
    """Small squares: a box to tick, when it is no field."""

    def add(self, x0: float, y0: float, x1: float, y1: float) -> None:
        left, right, top, bottom = min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1)
        if len(self.across) + len(self.down) >= MOST_LINES:
            return
        if bottom - top <= THIN and right - left >= SHORTEST:
            self.across.append(((top + bottom) / 2, left, right))
        elif right - left <= THIN and bottom - top >= SHORTEST:
            self.down.append(((left + right) / 2, top, bottom))

    def cell(self, box: Box) -> tuple[Box, int]:
        """The space around a field up to the closest line on each side, and how many sides have one."""
        x, y = min(box[0] + 8, (box[0] + box[2]) / 2), (box[1] + box[3]) / 2
        up = [at for at, left, right in self.across if left - 1 <= x <= right + 1 and at <= box[1] + SLACK]
        under = [at for at, left, right in self.across if left - 1 <= x <= right + 1 and at >= box[3] - SLACK]
        before = [at for at, top, bottom in self.down if top - 1 <= y <= bottom + 1 and at <= box[0] + SLACK]
        after = [at for at, top, bottom in self.down if top - 1 <= y <= bottom + 1 and at >= box[2] - SLACK]
        sides = [max(before, default=None), max(up, default=None), min(after, default=None), min(under, default=None)]
        far = (0.0, 0.0, 1e6, 1e6)
        around = tuple(far[i] if side is None else side for i, side in enumerate(sides))
        return around, sum(side is not None for side in sides)  # type: ignore[return-value]

    def parted(self, piece: Fragment) -> list[Fragment]:
        """Words that touch each other over a line are in two cells."""
        walls = [at for at, top, bottom in self.down if top <= piece.middle <= bottom and piece.u0 < at < piece.u1]
        groups: list[list[Word]] = [[]]
        for word in piece.words:
            if groups[-1] and any(groups[-1][-1].box[2] - 1 <= at <= word.box[0] + 1 for at in walls):
                groups.append([])
            groups[-1].append(word)
        return [Fragment(words, *union([w.box for w in words])) for words in groups if words] if len(groups) > 1 else [piece]


def _is_white(item: Any) -> bool:
    red, green, blue, alpha = (ctypes.c_uint() for _ in range(4))
    return bool(pdfium_c.FPDFPageObj_GetFillColor(item, red, green, blue, alpha)) and (alpha.value == 0 or min(red.value, green.value, blue.value) > 250)


def _corners(item: Any, frame: Frame) -> list[list[tuple[float, float]]]:
    """The points of each stroke of a drawing, on the page as displayed; those of a curve are left out."""
    x, y = ctypes.c_float(), ctypes.c_float()
    matrices = [item.get_matrix()]
    around = item.container
    while around is not None:
        matrices.append(around.get_matrix())
        around = around.container
    strokes: list[list[tuple[float, float]]] = []
    for index in range(min(MOST_POINTS, pdfium_c.FPDFPath_CountSegments(item))):
        segment = pdfium_c.FPDFPath_GetPathSegment(item, index)
        pdfium_c.FPDFPathSegment_GetPoint(segment, x, y)
        point = (x.value, y.value)
        for matrix in matrices:
            point = matrix.on_point(*point)
        kind = pdfium_c.FPDFPathSegment_GetType(segment)
        if kind != pdfium_c.FPDF_SEGMENT_LINETO or not strokes:
            strokes.append([])
        strokes[-1].append(frame.box(*point, *point)[:2])
        if pdfium_c.FPDFPathSegment_GetClose(segment):
            strokes[-1].append(strokes[-1][0])
    return strokes


def read_rules(page: Any, frame: Frame) -> Rules:
    rules = Rules()
    fill, stroke = ctypes.c_int(), ctypes.c_int()
    for item in page.get_objects(filter=[pdfium_c.FPDF_PAGEOBJ_PATH], max_depth=5):
        pdfium_c.FPDFPath_GetDrawMode(item, fill, stroke)
        # What cuts out a picture, and what covers something in white, is not seen.
        if not stroke.value and (not fill.value or _is_white(item)):
            continue
        strokes = _corners(item, frame)
        places = [point for points in strokes for point in points]
        if not places:
            continue
        left, top, right, bottom = union([(*at, *at) for at in places])
        if max(right - left, bottom - top) <= SMALL:
            if right - left <= THIN and bottom - top >= SHORTEST and len(rules.low) < MOST_LINES:
                rules.low.append(((left + right) / 2, top, bottom))
            if min(right - left, bottom - top) >= SMALLEST and abs((right - left) - (bottom - top)) <= 2 and len(places) >= 4 and len(rules.ticks) < MOST_LINES:
                rules.ticks.append((left, top, right, bottom))
            continue
        if fill.value and right - left >= WIDE and SHORTEST <= bottom - top <= TALLEST and not _is_white(item):
            rules.bands.append((left, top, right, bottom))
        for points in strokes:
            xs, ys = [point[0] for point in points], [point[1] for point in points]
            if min(max(xs) - min(xs), max(ys) - min(ys)) <= THIN:
                rules.add(min(xs), min(ys), max(xs), max(ys))
            else:
                for (x0, y0), (x1, y1) in zip(points, points[1:]):
                    rules.add(x0, y0, x1, y1)
    return rules
