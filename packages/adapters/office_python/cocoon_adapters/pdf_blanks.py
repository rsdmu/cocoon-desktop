"""The places to write in on a form that is only printed: typed lines, drawn lines, empty cells, and the room after « Name: »."""

from __future__ import annotations

import re
from dataclasses import dataclass, replace
from pathlib import Path
from statistics import median
from typing import Any

from cocoon_adapters.pdf_form import described, displayed
from cocoon_adapters.pdf_labels import Button, Field, name_fields
from cocoon_adapters.pdf_layout import Box, Fragment, Word, fragments_of
from cocoon_adapters.pdf_rules import Rules, read_rules
from cocoon_adapters.pdf_text import Frame, open_page, open_pdf, read_words
from cocoon_policy.paths import PathPolicy

TYPED = re.compile(r"_{3,}|\.{6,}|…{2,}")
"""« ______ » and « ........ »."""
TICK = re.compile(r"[\u2610-\u2612\u25a1\u25a0\u25fb\u25fc\u2751\u2752\u274f\u2750\uf06f\uf0a8\uf071]")
SHORTEST = 30.0
"""Of a line, and of the room after a label: less is a space between two words."""
LINE = 13.0
"""How far over a drawn line one writes."""
LOWEST, WIDEST_GAP = 8.0, 3.0
"""Of a cell; and between two pieces of one line."""
OPEN = 60.0
"""After « Name: », where nothing is drawn."""
BESIDE, ACROSS, ABOVE, UNDER = 40.0, 250.0, 16.0, 12.0
"""From a label to its free place: before a line, before a cell, over it and under it."""
MOST_WORDS = 8
"""Of a label: more is a sentence."""
MOST_BLANKS = 600
"""Of a page."""
MOST_PAGES = 30


@dataclass
class Place:
    box: Box
    kind: str
    """« line » and « cell » are empty; « after » follows its label."""


def _typed(words: list[Word]) -> tuple[list[Word], list[Box]]:
    """The words without their typed lines, and the place of those lines. « Name:______ » is one word of the file."""
    kept: list[Word] = []
    lines: list[Box] = []
    for word in words:
        left, top, right, bottom = word.box
        wide = (right - left) / max(1, len(word.text))
        at = 0
        for run in [*TYPED.finditer(word.text), None]:
            end = run.start() if run else len(word.text)
            if text := word.text[at:end].strip():
                x0, x1 = left + at * wide, left + end * wide
                kept.append(word if text == word.text else replace(word, text=text, box=(x0, top, x1, bottom), u0=x0, u1=x1))
            if run:
                here = (left + end * wide, top, left + run.end() * wide, bottom)
                last = lines[-1] if lines else None
                if last and abs(last[1] - top) < 2 and -WIDEST_GAP <= here[0] - last[2] <= WIDEST_GAP and not word.text[at:end].strip():
                    lines[-1] = (last[0], min(last[1], top), here[2], max(last[3], bottom))
                else:
                    lines.append(here)
                at = run.end()
    return kept, lines


def _joined(across: list[tuple[float, float, float]]) -> list[tuple[float, float, float]]:
    """A border drawn cell by cell is one line."""
    levels: list[list[tuple[float, float, float]]] = []
    for line in sorted(across):
        if levels and line[0] - levels[-1][0][0] <= 1.5:
            levels[-1].append(line)
        else:
            levels.append([line])
    out: list[tuple[float, float, float]] = []
    for level in levels:
        joined: list[tuple[float, float, float]] = []
        for at, left, right in sorted(level, key=lambda line: line[1]):
            if joined and left - joined[-1][2] <= WIDEST_GAP:
                joined[-1] = (joined[-1][0], joined[-1][1], max(joined[-1][2], right))
            else:
                joined.append((at, left, right))
        out += joined
    return out


def _within(words: list[Word], area: Box) -> list[Word]:
    left, top, right, bottom = area
    return [w for w in words if left - 1 <= (w.box[0] + w.box[2]) / 2 <= right + 1 and top - 1 <= (w.box[1] + w.box[3]) / 2 <= bottom + 1]


def _gaps(words: list[Word], left: float, right: float) -> list[tuple[Fragment | None, float, float]]:
    """The free lengths of a line, each with the words before it; the room before the first word is a margin."""
    pieces = sorted(fragments_of(words), key=lambda p: p.u0)
    if not pieces:
        return [(None, left, right)]
    ends = [*(p.u0 for p in pieces[1:]), right]
    return [(piece, piece.u1 + 3, end) for piece, end in zip(pieces, ends) if end - piece.u1 - 3 >= SHORTEST]


def _over_a_line(words: list[Word], at: float, left: float, right: float) -> list[Place]:
    here = _within(words, (left, at - LINE, right, at))
    # A line under a title goes on after its words, and nobody writes there.
    return [Place((x0, at - LINE, x1, at), "line" if piece is None else "after") for piece, x0, x1 in _gaps(here, left, right) if x1 - x0 >= SHORTEST and (piece is None or _asks(piece))]


def _asks(piece: Fragment) -> bool:
    return piece.text.rstrip().endswith(":") and len(piece.words) <= MOST_WORDS


def _in_a_cell(words: list[Word], cell: Box) -> list[Place]:
    left, top, right, bottom = cell
    here = _within(words, cell)
    if not here:
        return [Place((left + 2, top + 1, right - 2, bottom - 1), "cell")]
    if any(TICK.search(word.text) for word in here):
        return []
    lines: list[list[Word]] = []
    for word in sorted(here, key=lambda w: (w.box[1] + w.box[3], w.box[0])):
        middle = (word.box[1] + word.box[3]) / 2
        if lines and lines[-1][0].box[1] <= middle <= lines[-1][0].box[3]:
            lines[-1].append(word)
        else:
            lines.append([word])
    out: list[Place] = []
    for line in lines:
        out += [Place((x0, line[0].box[1], x1, line[0].box[3]), "after") for piece, x0, x1 in _gaps(line, left, right) if piece and _asks(piece)]
    # « Last name », in small letters at the top of its cell.
    low = max(word.box[3] for word in here)
    if not out and bottom - low >= LOWEST + 1 and len(here) <= 3 * MOST_WORDS:
        out.append(Place((left + 2, low, right - 2, bottom - 1), "after"))
    return out


def _drawn(words: list[Word], rules: Rules) -> list[Place]:
    out: list[Place] = []
    across, down = _joined(rules.across), [*rules.down, *rules.low]
    for at, left, right in across:
        if right - left < SHORTEST:
            continue
        sides = sorted(x for x, top, bottom in down if left - 2 <= x <= right + 2 and top <= at - LOWEST and bottom >= at - 2)
        sides = [x for i, x in enumerate(sides) if not i or x - sides[i - 1] > 2]
        if len(sides) < 2:
            # The top of a table is no line to write on.
            hang = [x for x, top, bottom in down if left - 2 <= x <= right + 2 and abs(top - at) <= 2 and bottom >= at + LOWEST]
            if len(hang) < 2 or max(hang) - min(hang) < 0.5 * (right - left):
                out += _over_a_line(words, at, left, right)
            continue
        for x0, x1 in zip(sides, sides[1:]):
            middle = (x0 + x1) / 2
            top = max((y for y, a, b in across if a - 1 <= middle <= b + 1 and y < at - 3), default=None)
            if x1 - x0 < SHORTEST or top is None or at - top < LOWEST:
                continue
            out += _in_a_cell(words, (x0, top, x1, at))
    return out


def _after_a_colon(words: list[Word], taken: list[Box], right: float) -> list[Box]:
    """« City:            Postal code: », with nothing drawn."""
    out: list[Box] = []
    pieces = fragments_of(words)
    for piece in pieces:
        if not _asks(piece):
            continue
        level = [p.u0 for p in pieces if p is not piece and p.u0 > piece.u1 and p.v0 < piece.middle < p.v1]
        end = min(level, default=right)
        box = (piece.u1 + 3, piece.v0, end, piece.v1)
        if end - piece.u1 >= OPEN and not any(b[0] < box[2] and b[2] > box[0] and b[1] < box[3] + 4 and b[3] > box[1] for b in taken):
            out.append(box)
    return out


def _headings(words: list[Word], rules: Rules) -> list[Fragment]:
    """What stands on a strip, or in larger letters, or in capitals where the rest is not: a title, unless it asks with a « : »."""
    usual = median([w.box[3] - w.box[1] for w in words] or [0.0])
    loud = sum(w.text.isupper() and len(w.text) > 2 for w in words) > len(words) / 3

    def is_heading(piece: Fragment) -> bool:
        x, y = piece.words[0].box[0] + 1, piece.middle
        on_strip = any(left <= x <= right and top <= y <= bottom for left, top, right, bottom in rules.bands)
        capitals = not loud and piece.text.isupper() and sum(c.isalpha() for c in piece.text) > 3
        return (on_strip or piece.size >= 1.15 * usual or capitals) and not piece.text.rstrip().endswith((":", "?"))

    return [piece for piece in fragments_of(words) if is_heading(piece)]


def _is_asked(place: Place, pieces: list[Fragment], titles: set[int]) -> bool:
    """Does a label stand beside a free place, over it or under it? An empty row and a line between two parts ask nothing."""
    if place.kind == "after":
        return True
    left, top, right, bottom = place.box
    labels = [p for p in pieces if id(p.words[0]) not in titles and len(p.words) <= MOST_WORDS]
    if any(p.v0 < bottom and p.v1 > top and -4 <= left - p.u1 <= (ACROSS if place.kind == "cell" else BESIDE) for p in labels):
        return True
    near = [p for p in labels if left - 12 <= p.u0 < right]
    # Under a line stands its label; under an empty row, that of the next one.
    return any(-3 <= top - p.v1 <= ABOVE or (place.kind == "line" and -3 <= p.v0 - bottom <= UNDER) for p in near)


def _ticks(words: list[Word], rules: Rules) -> tuple[list[Word], list[Box]]:
    """The boxes to tick, typed or drawn: their words are no title."""
    out: list[Box] = []
    for box in [*(w.box for w in words if TICK.search(w.text) and len(w.text) == 1), *rules.ticks]:
        if not any(abs(b[0] - box[0]) < 5 and abs(b[1] - box[1]) < 5 for b in out):
            out.append(box)
    return [w for w in words if not (TICK.search(w.text) and len(w.text) == 1)], out


def blanks_on(page: int, words: list[Word], rules: Rules, size: tuple[float, float]) -> tuple[list[Field], list[Word]]:
    """The places to write in on a page, as fields without a name, and the words of the page without its typed lines."""
    kept, typed = _typed(words)
    pieces = fragments_of(kept)
    titles = {id(piece.words[0]) for piece in _headings(kept, rules)}
    boxes = [box for box in typed if box[2] - box[0] >= SHORTEST / 2 and _is_asked(Place(box, "line"), pieces, titles)]
    for place in _drawn(kept, rules):
        box = place.box
        if _is_asked(place, pieces, titles) and not any(b[0] < box[2] and b[2] > box[0] and b[1] < box[3] - 1 and b[3] > box[1] + 1 for b in boxes):
            boxes.append(box)
    edge = max((w.box[2] for w in kept), default=0.0)
    boxes += _after_a_colon(kept, boxes, max(edge, size[0] - 60))
    boxes.sort(key=lambda b: (b[1], b[0]))
    kept, ticks = _ticks(kept, rules)
    fields = [Field(f"{page + 1}:{i}", page, "text", 0, "", box, size) for i, box in enumerate(boxes[:MOST_BLANKS])]
    for i, box in enumerate(ticks[:MOST_BLANKS]):
        fields.append(Field(f"{page + 1}:t{i}", page, "check", 0, "", box, size, buttons=[Button(None, page, box, "on")]))
    return fields, kept


def pdf_blanks_read(path: str | Path, *, policy: PathPolicy) -> dict[str, Any]:
    """The places to write in, named as the fields of a form are. A page that is only a picture has no words to name them."""
    fields: list[Field] = []
    words: dict[int, list[Word]] = {}
    rules: dict[int, Rules] = {}
    with open_pdf(policy.resolve_and_check(path, write=False)) as document:
        for index in range(min(len(document), MOST_PAGES)):
            with open_page(document, index) as page:
                frame = Frame(page)
                here = [displayed(word) for word in read_words(page, frame) if word.turn == frame.rotation]
                rules[index] = read_rules(page, frame)
            found, words[index] = blanks_on(index, here, rules[index], (frame.width, frame.height))
            fields += found
    return {"fields": [described(one) for one in name_fields(fields, words, rules)]}
