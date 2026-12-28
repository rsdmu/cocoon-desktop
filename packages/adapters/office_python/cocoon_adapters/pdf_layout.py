"""Put the words of a PDF page in the order a person reads them: lines, columns, joined hyphens.

Geometry only, no PDF library here. Every word carries two boxes: `box`, in points from the top left
of the page as displayed, for callers; and `u0, v0, u1, v1`, in the frame where its own text runs
left to right and down, so that turned text is ordered with the same rules.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from itertools import groupby
from typing import Iterable

Box = tuple[float, float, float, float]

LINE_HYPHENS = ("-", "\u2010")
# A hyphen that closes a line is part of the word before these endings (« peut-être », « donnez-moi »)…
KEPT_ENDINGS = frozenset(
    "être moi toi lui elle elles il ils on nous vous leur les la le en y ce ci là même mêmes je tu t dire".split()
)
# … and after these beginnings (« sous-sol », « self-service »).
KEPT_BEGINNINGS = frozenset(
    "sous demi semi non vice ex mi quasi avant après contre week self well co e peut celui celle ceux celles".split()
)
MIN_COLUMN_LINES = 3
CELL_SEPARATOR = " | "


@dataclass
class Word:
    text: str
    box: Box
    u0: float
    v0: float
    u1: float
    v1: float
    turn: int = 0

    @property
    def size(self) -> float:
        return max(self.v1 - self.v0, 1.0)


@dataclass
class Line:
    text: str
    box: Box
    words: list[Word] = field(default_factory=list)


@dataclass
class Fragment:
    """Words that follow each other on one baseline, without a wide gap."""

    words: list[Word]
    u0: float
    v0: float
    u1: float
    v1: float

    @property
    def middle(self) -> float:
        return (self.v0 + self.v1) / 2

    @property
    def size(self) -> float:
        return max(self.v1 - self.v0, 1.0)

    @property
    def text(self) -> str:
        return " ".join(word.text for word in self.words)

    def add(self, other: "Fragment") -> None:
        self.words.extend(other.words)
        self.u0, self.u1 = min(self.u0, other.u0), max(self.u1, other.u1)
        self.v0, self.v1 = min(self.v0, other.v0), max(self.v1, other.v1)


def union(boxes: Iterable[Box]) -> Box:
    lefts, tops, rights, bottoms = zip(*boxes)
    return (min(lefts), min(tops), max(rights), max(bottoms))


def _same_baseline(a: Fragment, b: Fragment) -> bool:
    overlap = min(a.v1, b.v1) - max(a.v0, b.v0)
    return overlap >= 0.55 * min(a.size, b.size)


def fragments_of(words: list[Word]) -> list[Fragment]:
    """Each word meets every line of the page: hundreds of thousands of times in a book, so nothing is called here."""
    done: list[Fragment] = []
    still_open: list[Fragment] = []
    for word in sorted(words, key=lambda w: (w.u0, w.v0)):
        u0, v0, v1, size = word.u0, word.v0, word.v1, word.size
        home: Fragment | None = None
        passed: list[Fragment] = []
        for f in still_open:
            top, bottom = f.v0, f.v1
            tall = bottom - top if bottom - top > 1.0 else 1.0
            if f.u1 < u0 - tall:
                passed.append(f)
            elif home is None and top < v1 and bottom > v0:
                overlap = (bottom if bottom < v1 else v1) - (top if top > v0 else v0)
                if overlap >= 0.55 * (tall if tall < size else size) and u0 - f.u1 >= -0.5 * size:
                    home = f
        if passed:
            done += passed
            gone = {id(f) for f in passed}
            still_open = [f for f in still_open if id(f) not in gone]
        piece = Fragment([word], u0, v0, word.u1, v1)
        if home is None:
            still_open.append(piece)
        else:
            home.add(piece)
    return done + still_open


def _rows(fragments: list[Fragment]) -> list[list[Fragment]]:
    rows: list[list[Fragment]] = []
    for piece in sorted(fragments, key=lambda f: (f.middle, f.u0)):
        if rows and _same_baseline(rows[-1][0], piece):
            rows[-1].append(piece)
        else:
            rows.append([piece])
    for row in rows:
        row.sort(key=lambda f: f.u0)
    return rows


def _reads_as_column(side: list[Fragment], depth: int) -> bool:
    """Prose fills its column; the cells of a table are short, and are better read along the row."""
    if len(side) < MIN_COLUMN_LINES:
        return False
    width = max(f.u1 for f in side) - min(f.u0 for f in side)
    full = sum(1 for f in side if f.u1 - f.u0 >= 0.6 * width)
    words = sum(len(f.words) for f in side)
    if full >= 0.4 * len(side) and words >= 2.5 * len(side):
        return True
    return depth < 3 and _find_gutter(side, depth + 1) is not None


def _is_table(rows: list[list[Fragment]]) -> bool:
    pieces = [piece for row in rows for piece in row]
    words = sum(len(piece.words) for piece in pieces)
    return len(rows) >= 2 and all(len(row) >= 2 for row in rows) and words < 3 * len(pieces)


def _cut_at_white(band: list[Fragment]) -> list[list[Fragment]]:
    """A table, a page number or a heading beside columns crosses no gutter: the white around it sets it apart."""
    blocks: list[list[list[Fragment]]] = []
    bottom = -math.inf
    for row in _rows(band):
        if not blocks or min(f.v0 for f in row) - bottom > 1.2 * row[0].size:
            blocks.append([])
        blocks[-1].append(row)
        bottom = max(bottom, *(f.v1 for f in row))
    parts: list[list[Fragment]] = []
    after_other = True
    for block in blocks:
        other = len(block) == 1 or _is_table(block)
        if other or after_other:
            parts.append([])
        parts[-1].extend(piece for row in block for piece in row)
        after_other = other
    return parts


def _bands(fragments: list[Fragment], gutter: float) -> list[tuple[Fragment | None, list[Fragment]]]:
    """Cut the page at each line that crosses the gutter (a title, a footer): [(crossing line, what follows)]."""
    crossing = sorted((f for f in fragments if f.u0 < gutter < f.u1), key=lambda f: f.middle)
    rest = sorted((f for f in fragments if not f.u0 < gutter < f.u1), key=lambda f: f.middle)
    bands: list[tuple[Fragment | None, list[Fragment]]] = [(None, [])]
    for piece in crossing:
        while rest and rest[0].middle < piece.middle:
            bands[-1][1].append(rest.pop(0))
        bands.append((piece, []))
    bands[-1][1].extend(rest)
    cut: list[tuple[Fragment | None, list[Fragment]]] = []
    for piece, band in bands:
        parts = _cut_at_white(band) or [[]]
        cut.append((piece, parts[0]))
        cut.extend((None, part) for part in parts[1:])
    return cut


def _split(band: list[Fragment], gutter: float, depth: int) -> tuple[list[Fragment], list[Fragment]] | None:
    left = [f for f in band if f.u1 <= gutter]
    right = [f for f in band if f.u0 >= gutter]
    if len(left) < MIN_COLUMN_LINES or len(right) < MIN_COLUMN_LINES:
        return None
    if _reads_as_column(left, depth) and _reads_as_column(right, depth):
        return left, right
    return None


def _find_gutter(fragments: list[Fragment], depth: int = 0) -> float | None:
    """The vertical white band with the most prose on both sides, or None for a page of one column."""
    if len(fragments) < 2 * MIN_COLUMN_LINES:
        return None
    edges: dict[int, list[float]] = {}
    for piece in fragments:
        edges.setdefault(round(piece.u0 / 4), []).append(piece.u0)
    first_edge = min(f.u0 for f in fragments)
    candidates = sorted(edges.values(), key=len, reverse=True)[:10]
    best: tuple[int, float] | None = None
    for starts in candidates:
        gutter = min(starts) - 0.5
        if len(starts) < 2 or gutter <= first_edge:
            continue
        score = sum(len(band) for _, band in _bands(fragments, gutter) if _split(band, gutter, depth))
        if score and (best is None or score > best[0]):
            best = (score, gutter)
    return best[1] if best else None


def _reading_order(fragments: list[Fragment], depth: int = 0) -> list[list[Fragment]]:
    gutter = _find_gutter(fragments) if depth < 6 else None
    if gutter is None:
        return _rows(fragments)
    ordered: list[list[Fragment]] = []
    plain: list[Fragment] = []
    for crossing, band in _bands(fragments, gutter):
        if crossing is not None:
            plain.append(crossing)
        sides = _split(band, gutter, 0)
        if sides is None:
            plain.extend(band)
            continue
        ordered.extend(_reading_order(plain, depth + 1))
        plain = []
        for side in sides:
            ordered.extend(_reading_order(side, depth + 1))
    ordered.extend(_reading_order(plain, depth + 1))
    return ordered


def _keeps_hyphen(before: str, after: str, page_text: str) -> bool:
    start = re.split(r"[^\w-]", before)[-1].lower()
    end = re.split(r"[^\w-]", after)[0].lower()
    if "-" in start or "-" in end or start in KEPT_BEGINNINGS or end in KEPT_ENDINGS:
        return True
    return re.search(rf"\b{re.escape(start)}-{re.escape(end)}\b", page_text) is not None


def _join_hyphens(rows: list[list[list[Word]]]) -> None:
    """Give the end of a cut word back to the line where the word begins."""
    page_text = " ".join(w.text for row in rows for cell in row for w in cell).lower()
    for row, following in zip(rows, rows[1:]):
        if not row or not following or not row[-1] or not following[0]:
            continue
        last, first = row[-1][-1], following[0][0]
        if last.turn != first.turn or not last.text.endswith(LINE_HYPHENS):
            continue
        before = last.text[:-1]
        if not before or not before[-1].isalpha() or not first.text[0].islower():
            continue
        hyphen = "-" if _keeps_hyphen(before, first.text, page_text) else ""
        last.text = before + hyphen + first.text
        following[0].pop(0)
        following[:] = [cell for cell in following if cell]


def _line(cells: list[list[Word]]) -> Line:
    parts: list[str] = []
    previous: Word | None = None
    for cell in cells:
        text = " ".join(word.text for word in cell)
        if previous is not None:
            wide = cell[0].u0 - previous.u1 > 2.0 * previous.size
            parts.append(CELL_SEPARATOR if wide else " ")
        parts.append(text)
        previous = cell[-1]
    words = [word for cell in cells for word in cell]
    return Line("".join(parts), union(word.box for word in words), words)


def lines_in_reading_order(words: list[Word]) -> list[Line]:
    """Lines of one page. Text turned another way (a stamp, a margin note) comes after the main text."""
    by_turn = {turn: list(group) for turn, group in groupby(sorted(words, key=lambda w: w.turn), lambda w: w.turn)}
    lines: list[Line] = []
    for group in sorted(by_turn.values(), key=len, reverse=True):
        rows = [
            [sorted(piece.words, key=lambda w: w.u0) for piece in row]
            for row in _reading_order(fragments_of(group))
        ]
        _join_hyphens(rows)
        lines.extend(_line(cells) for cells in rows if cells)
    return lines
