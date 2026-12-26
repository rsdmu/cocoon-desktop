"""What a PDF form asks in each field: the words printed beside it, over it or under it, and the title it stands under."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from statistics import median
from typing import Any

from cocoon_adapters.pdf_layout import Box, Fragment, Word, fragments_of

MAX_TITLE = 80
MAX_TIP = 100
MOST_LINES = 6
CLOSE, FAR = 60, 300
"""From a label to its field: in a form set in columns the two can stand far apart."""
"""Names that a program gave: they say nothing of what is asked."""
NO_NAME = re.compile(
    r"^(?:text|champ|field|textfield|texte|zone de texte|case|check ?box|button|bouton|radio|untitled|undefined"
    r"|sans titre|fill|group|groupe|combo ?box|list ?box|dropdown|liste|page|form|topmostsubform|[a-z]{0,2})[\s\d]*$",
    re.I,
)


@dataclass
class Button:
    annot: Any
    page: int
    box: Box
    export: str
    label: str = ""


@dataclass
class Field:
    id: str
    page: int
    kind: str
    flags: int
    tip: str
    box: Box
    size: tuple[float, float]
    value: str = ""
    label: str = ""
    title: str = ""
    """The heading it stands under."""
    near: list[str] = field(default_factory=list)
    """The lines between that heading and the field that belong to no field, the closest first."""
    most: int = 0
    options: list[str] = field(default_factory=list)
    buttons: list[Button] = field(default_factory=list)
    annot: Any = None

    def boxes(self, page: int) -> list[Box]:
        own = [button.box for button in self.buttons if button.page == page]
        return own or ([self.box] if self.page == page else [])


def one_line(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _follow(words: list[Word], edge: float, first_gap: float, leftwards: bool, walls: list[Box]) -> list[Word]:
    """Words that touch each other from an edge on, until a wide gap or another field."""
    out: list[Word] = []
    for word in sorted(words, key=lambda w: -w.box[2] if leftwards else w.box[0]):
        gap = edge - word.box[2] if leftwards else word.box[0] - edge
        if gap < -3:
            continue
        height = word.box[3] - word.box[1]
        if gap > (first_gap if not out else max(6.0, 0.9 * height)):
            break
        low, high = (word.box[2], edge) if leftwards else (edge, word.box[0])
        if any(low - 1 <= (wall[0] + wall[2]) / 2 <= high + 1 for wall in walls):
            break
        out.append(word)
        edge = word.box[0] if leftwards else word.box[2]
    return out[::-1] if leftwards else out


def _on_line(words: list[Word], top: float, bottom: float) -> list[Word]:
    return [w for w in words if top <= (w.box[1] + w.box[3]) / 2 <= bottom]


def _said(words: list[Word]) -> str:
    text = one_line(" ".join(w.text for w in words))
    return re.sub(r"[\s_.…]*[:_.…]$", "", text) if len(text) > 1 else ""


def _beside(box: Box, words: list[Word], walls: list[Box], reach: float = CLOSE) -> list[Word]:
    first_line = min(box[3], box[1] + 24)
    level = [wall for wall in walls if wall[1] < first_line and wall[3] > box[1]]
    return _follow(_on_line(words, box[1] - 1, first_line + 1), box[0], reach, True, level)


def _over(box: Box, words: list[Word], walls: list[Box], under: bool = False) -> list[Word]:
    """The line just above the field, or just under it, from where the field starts."""
    near = [
        w
        for w in words
        if w.box[2] > box[0] and w.box[0] < box[2] and (0 <= w.box[1] - box[3] + 3 <= 12 if under else 0 <= box[1] - w.box[3] + 3 <= 16)
    ]
    if not near:
        return []
    closest = min(near, key=lambda w: w.box[1] if under else -w.box[3])
    middle = (closest.box[1] + closest.box[3]) / 2
    line = [w for w in near if w.box[1] <= middle <= w.box[3]]
    # Another field stands between: the words are about that one.
    low, high = min(box[3], closest.box[3]) - 1, max(box[1], closest.box[1]) + 1
    if any(wall[0] < box[2] and wall[2] > box[0] and low <= (wall[1] + wall[3]) / 2 <= high for wall in walls):
        return []
    return _follow(line, min(w.box[0] for w in line), 1, False, [])


def _first(*choices: list[Word]) -> list[Word]:
    return next((words for words in choices if _said(words)), [])


def _from_name(name: str) -> str:
    last = re.sub(r"\[\d+\]", "", name).split(".")[-1]
    words = one_line(re.sub(r"(?<=[a-zà-ÿ])(?=[A-Z])|[_\-/]+", " ", last))
    return "" if NO_NAME.match(words) or not re.search(r"[^\W\d_]{3}", words) else words


def _name(one: Field, fields: list[Field], words: dict[int, list[Word]]) -> list[Word]:
    """Give a field its label, and its buttons theirs; the words that were taken for it."""
    taken: list[Word] = []

    def walls(page: int, but: Any) -> list[Box]:
        others = [box for other in fields if other is not one for box in other.boxes(page)]
        return others + [b.box for b in one.buttons if b is not but and b.page == page]

    for button in one.buttons:
        here = words[button.page]
        line = _on_line(here, button.box[1] - 3, button.box[3] + 3)
        level = [wall for wall in walls(button.page, button) if wall[1] < button.box[3] and wall[3] > button.box[1]]
        after, before = _follow(line, button.box[2], 14, False, level), _follow(line, button.box[0], CLOSE, True, level)
        beside = _first(after, before)
        button.label = _said(beside)
        taken += beside
    printed = one.buttons[0].label if one.kind == "check" else ""
    if one.kind != "check":
        here, others = words[one.page], [box for other in fields if other is not one for box in other.boxes(one.page)]
        asked = _first(_beside(one.box, here, others), _over(one.box, here, others), _over(one.box, here, others, under=True), _beside(one.box, here, others, FAR))
        printed = _said(asked)
        taken += asked
    tip = "" if NO_NAME.match(one.tip) or (len(one.tip) > MAX_TIP and printed) else one.tip
    one.label = tip or printed or _from_name(one.id)
    if one.kind == "choice" and one.buttons:
        labels = [button.label for button in one.buttons]
        clear = all(labels) and len(set(labels)) == len(labels)
        one.options = labels if clear else [button.export for button in one.buttons]
    return taken


def _over_it(box: Box, rows: list[list[Fragment]]) -> list[Fragment]:
    """The lines over a field, the closest first: of each row, the piece that starts over the field or before it."""
    out = []
    for row in reversed(rows):
        if row[0].v1 > box[1] + 3:
            continue
        starts = [piece for piece in row if piece.u0 <= box[0] + 12]
        out.append(starts[-1] if starts else row[0])
    return out


def _strong(pieces: list[Fragment], labels: list[Word]) -> set[int]:
    """The headings: larger than the labels, or in capitals where the labels are not."""
    usual = median([w.box[3] - w.box[1] for w in labels] or [0.0])
    loud = bool(labels) and sum(w.text.isupper() for w in labels) > len(labels) / 2
    return {
        id(piece)
        for piece in pieces
        if (usual and piece.size >= 1.15 * usual) or (not loud and piece.text.isupper() and sum(c.isalpha() for c in piece.text) > 3)
    }


def _place(fields: list[Field], words: list[Word], taken: list[Word]) -> list[Field]:
    """Give the fields of a page their titles, and put them in the order one fills them: title by title, line by line."""
    used = {id(word) for word in taken}
    pieces = [piece for piece in fragments_of(words) if len(piece.text) <= MAX_TITLE and not any(id(w) in used for w in piece.words)]
    pieces = [piece for piece in pieces if re.search(r"[^\W\d_]{2}", piece.text) and not piece.text.endswith((".", ",", ";"))]
    strong = _strong(pieces, taken)
    rows: list[list[Fragment]] = []
    for piece in sorted(pieces, key=lambda p: (p.middle, p.u0)):
        if rows and abs(rows[-1][0].middle - piece.middle) < 0.5 * piece.size:
            rows[-1].append(piece)
            rows[-1].sort(key=lambda p: p.u0)
        else:
            rows.append([piece])
    places: dict[int, tuple[float, float]] = {}
    for one in fields:
        over = _over_it(one.box, rows)
        at = next((i for i, piece in enumerate(over) if id(piece) in strong), len(over))
        if at < len(over) and over[at].u1 < one.box[0] - 40:
            # Two parts side by side: the title over this column, and not one that stands lower in the other column.
            left = over[at].u1
            mine = [piece for piece in over if piece.u0 > left]
            column = next((i for i, p in enumerate(mine) if id(p) in strong and abs(p.u0 - one.box[0]) < 60), None)
            if column is not None:
                over, at = mine, column
        one.near = [_said(piece.words) for piece in over[: min(at, MOST_LINES)]]
        if at < len(over):
            one.title = _said(over[at].words)
            places[id(one)] = (over[at].middle, over[at].u0)
    ordered = sorted(fields, key=lambda f: (places.get(id(f), (0.0, 0.0)), f.box[1]))
    lines: list[list[Field]] = []
    for one in ordered:
        last = lines[-1][0] if lines else None
        if last and places.get(id(last)) == places.get(id(one)) and one.box[1] < (last.box[1] + min(last.box[3], last.box[1] + 24)) / 2:
            lines[-1].append(one)
        else:
            lines.append([one])
    return [one for line in lines for one in sorted(line, key=lambda f: f.box[0])]


def name_fields(fields: list[Field], words: dict[int, list[Word]]) -> list[Field]:
    """Label every field, and give them in the order one fills them. `words`: those of each page, upright as displayed."""
    taken: dict[int, list[Word]] = {}
    for one in fields:
        taken.setdefault(one.page, []).extend(_name(one, fields, words))
    return [one for page in sorted(taken) for one in _place([f for f in fields if f.page == page], words[page], taken[page])]
