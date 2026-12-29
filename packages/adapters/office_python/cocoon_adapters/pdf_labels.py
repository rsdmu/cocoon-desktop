"""What a PDF form asks in each field: the words printed beside it, over it or under it, and the title it stands under."""

from __future__ import annotations

import re
from dataclasses import dataclass, field, replace
from statistics import median
from typing import Any

from cocoon_adapters.pdf_layout import Box, Fragment, Word, fragments_of, union
from cocoon_adapters.pdf_rules import Rules

MAX_TITLE = 80
MAX_LOUD = 130
"""Larger than the labels, a longer line is still a heading."""
MAX_TIP = 100
MOST_LINES = 6
MOST_WORDS = 160
MOST_ON_ROW = 8
SHORT_LINE, NARROW_LINE = 8, 3
"""The words of a line in the heading of a column, and of each of three."""
CLOSE, FAR, NEAR_HEAD = 60, 300, 40
"""From a label to its field: in a form set in columns the two can stand far apart."""
NO_NAME = re.compile(
    r"^(?:text|champ|field|textfield|texte|zone de texte|case|check ?box|button|bouton|radio|untitled|undefined"
    r"|sans titre|\w*bar ?code\w*|fill|group|groupe|combo ?box|list ?box|dropdown|liste|page|form|topmostsubform|[a-z]{0,2})[\s\d]*$"
    r"|^champ de (?:texte|saisie)[\s\d]*$|^\w*(?:radio ?button|button ?group)|^liste d.roulante[\s\d]*$",
    re.I,
)
"""Names that a program gave: they say nothing of what is asked."""
IF_DIFFERENT = re.compile(r"\b(?:if|si)\b.{0,60}\bdiff[eé]rente?\b", re.I)
"""« Fill in only if it is different from your home address »: said once, in a line that is no heading."""
GOES_ON = re.compile(r"[)\-–—]+")
"""« ( 819 ) 555-0142 »: between two fields of one number."""
ITS_NAME = re.compile(r"(?:form|formulaire)\s+[\w/-]{1,12}(?:\s\(.{4,30}\))?$|omb (?:no|number)\b.*", re.I)
"""« Form 9465 », in a corner of the page: the name of the form is over nothing."""
BULLETS = "•▪●◦‣■►"
NUMBERED = re.compile(r"\W?(?:\d{1,2}|[A-Z])\W")
PART = re.compile(r"(?:part|section|step|partie|étape|volet)\W{0,2}\w{1,3}\W?$", re.I)
"""« Part A: », and its name comes after."""
PART_ALONE = re.compile(r"(?:part|section|partie|volet)\s\w{1,4}[.:]?", re.I)
"""« Part I », in a box of its own, and its name farther on the same line."""
GOES_WITH = re.compile(r"(?:\b(?:to|of|for|with|and|or|the|your|de|du|des|à|au|aux|avec|pour|et|ou|la|le|les|votre)|\w/|[&,])$", re.I)
"""« Relationship to », over « Parent 1 »: the line under it ends it."""
RELATION = re.compile(r"\W?(?:relationship|relation|lien)\b", re.I)
"""« Relationship to the parent/ », over « Guardian 1 »: what a column asks, however its heading is cut in lines."""
A_PERSON = re.compile(r"(?:\W?\d{1,2}[.)]\s)?\W?(?:(?:legal )?guardian|mother|father|mom|dad|parent|spouse|partner|m[eè]re|p[eè]re|tut(?:eur|rice)|conjointe?)\b(?:\W*\w+){0,2}\W*", re.I)
"""« Father », « Parent / guardian 1 »: of whom a row is, when it is printed in a list."""
A_PART = re.compile(r"\W?(?:part|section|step|partie|étape|volet)\s(?:\d{1,2}|[A-Z]|[IVX]{1,4})\b", re.I)
"""« Part 4. The crew »: over the headings after it that bear no number, up to the next part."""
UNDER = re.compile(r"(\d{1,2})\.\d{1,2}\b(?![.,]?\d)")
OVER = re.compile(r"(?:(?:part|section|step|partie|étape|volet)\s+)?(\d{1,2})\b(?!\s?[.,/-]?\d)", re.I)
"""« 2.1 Address » stands under « Section 2 » or « 2. The club »."""


@dataclass
class Button:
    annot: Any
    page: int
    box: Box
    export: str
    label: str = ""


@dataclass
class Part:
    """« Part 4. The investor »: a part of the form, which may go on over the page."""

    text: str
    size: float
    numbered: bool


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
    also: str = ""
    """Its other name: its maker gave one, and the page prints another."""
    left: float = 0.0
    """Where its label starts, or itself."""
    title: str = ""
    """The heading it stands under."""
    over: str = ""
    """The heading over that heading: « Section 2. The club », over « 2.1 Address »."""
    within: str = ""
    """The part that these two stand in, when it starts farther up: « Part 4. The crew »."""
    follows: list[dict[str, Any]] = field(default_factory=list)
    """The headings before its title that look like it, the closest first, then the part that was open at the end of the page before. `alone`: it is over the next one, for nothing is asked under it."""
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
        # « Home: (___)________ Cell: »: a printed blank ends what is asked before it.
        if out and "___" in word.text:
            break
        out.append(word)
        edge = word.box[0] if leftwards else word.box[2]
    return out[::-1] if leftwards else out


def _on_line(words: list[Word], top: float, bottom: float) -> list[Word]:
    return [w for w in words if top <= (w.box[1] + w.box[3]) / 2 <= bottom]


def _said(words: list[Word]) -> str:
    text = one_line(" ".join(w.text for w in words if not re.fullmatch(r"[._…]+", w.text)))
    return re.sub(r"[\s_.…]*[:_.…]$", "", text) if len(text) > 1 else ""


def _beside(box: Box, words: list[Word], walls: list[Box], reach: float = CLOSE) -> list[Word]:
    """The words that end at the left of a field: of several lines, the one that stands the closest to its middle."""
    first_line = min(box[3], box[1] + 24)
    level = [wall for wall in walls if wall[1] < first_line and wall[3] > box[1]]
    edge, middle = box[0], (box[1] + first_line) / 2
    lines = sorted(_by_line(_on_line(words, box[1] - 1, first_line + 1)), key=lambda line: abs((line[0].box[1] + line[0].box[3]) / 2 - middle))
    for line in lines:
        edge = box[0]
        # Past « $ » or « 4(a) », which stand between a question and its field.
        for _ in range(3):
            said = _follow(line, edge, reach, True, level)
            if not said or _speaks(_said(said)):
                break
            edge = said[0].box[0]
            line = [word for word in line if word.box[2] <= edge + 1]
        if said:
            return said
    return []


def _by_line(words: list[Word]) -> list[list[Word]]:
    lines: list[list[Word]] = []
    for word in sorted(words, key=lambda w: (w.box[1] + w.box[3], w.box[0])):
        last = lines[-1][0] if lines else None
        if last and (word.box[1] + word.box[3]) / 2 < last.box[3] - 0.2 * (last.box[3] - last.box[1]):
            lines[-1].append(word)
        else:
            lines.append([word])
    return [sorted(line, key=lambda w: w.box[0]) for line in lines]


def _gap(line: list[Word], box: Box) -> float:
    """How far a line stands from a field, over it or under it."""
    return max(box[1] - max(w.box[3] for w in line), min(w.box[1] for w in line) - box[3])


def _over(box: Box, pieces: list[Fragment], walls: list[Box], under: bool = False) -> list[Word]:
    """The line just above the field, or just under it."""
    near = [
        (p, w)
        for p in pieces
        for w in p.words
        if w.box[2] > box[0] and w.box[0] < box[2] and (0 <= w.box[1] - box[3] + 3 <= 12 if under else 0 <= box[1] - w.box[3] + 3 <= 16)
    ]
    if not near:
        return []
    piece, closest = min(near, key=lambda one: (one[1].box[1] if under else -one[1].box[3], one[1].box[0]))
    middle = (closest.box[1] + closest.box[3]) / 2
    # Another field stands between: the words are about that one.
    low, high = min(box[3], closest.box[3]) - 1, max(box[1], closest.box[1]) + 1
    if any(wall[0] < box[2] and wall[2] > box[0] and low <= (wall[1] + wall[3]) / 2 <= high for wall in walls):
        return []
    first = min((p for p, w in near if w.box[1] <= middle <= w.box[3]), key=lambda p: p.u0, default=piece)
    # Two labels close to each other: each is over its own field.
    level = [wall for wall in walls if wall[1] < box[3] and wall[3] > box[1]]
    left = max((wall[2] for wall in level if wall[2] <= box[0] + 1), default=0.0)
    right = min((wall[0] for wall in level if wall[0] >= box[2] - 1), default=1e6)
    line: list[Word] = []
    for word in first.words:
        apart = not line or word.box[0] - line[-1].box[2] > 0.5 * (word.box[3] - word.box[1])
        if apart and line and word.box[0] >= right - 3:
            break
        # One heading over the parts of a number has no wide gap, and is over each of them.
        line = [word] if apart and word.box[0] <= max(left, box[0]) + 3 else [*line, word]
    return line


def _closest(box: Box, pieces: list[Fragment], walls: list[Box]) -> list[Word]:
    """The line over the field or under it. Of two, the one that stands closer, and that no other field is closer to."""
    said = []
    # The second row of a list: what is printed under it starts something else.
    row = any(_next_row(box, wall) and wall[1] < box[1] for wall in walls)
    for under in (False,) if row else (False, True):
        line = _over(box, pieces, walls, under)
        if not _speaks(_said(line)):
            continue
        gap, left, right = _gap(line, box), line[0].box[0], line[-1].box[2]
        others = [_gap(line, wall) for wall in walls if wall[0] < right and wall[2] > left and (wall[1] > box[1]) == under and wall[1] != box[1]]
        if not any(-3 <= other and max(0, other) < max(0, gap) - 3 for other in others):
            said.append((gap + (4 if under else 0), line))
    return min(said, key=lambda one: one[0])[1] if said else []


def _next_to(box: Box, words: list[Word], pieces: list[Fragment], walls: list[Box]) -> list[Word]:
    beside, close = _first(_beside(box, words, walls)), _closest(box, pieces, walls)
    # A note in the margin stands farther than the label right under the field; a sentence there is no label.
    far = bool(beside) and box[0] - beside[-1].box[2] > 8 and not beside[-1].text.endswith(":")
    if close and (not beside or (far and (close[0].box[1] > box[1] or len(beside) > MOST_ON_ROW) and _gap(close, box) <= 5 and abs(close[0].box[0] - box[0]) < 6)):
        return close
    return beside


def _speaks(text: str) -> bool:
    """« Name », and not « $ », « 3. » nor « / / »."""
    return bool(re.search(r"[^\W\d_]{2}", text))


def _first(*choices: list[Word]) -> list[Word]:
    return next((words for words in choices if _speaks(_said(words))), [])


def _starts_small(line: list[Word]) -> bool:
    """« code (if any) »: the end of what the line above began."""
    letter = re.search(r"\w", line[0].text)
    return bool(letter) and letter[0].islower() and not re.match(r"\W?\w[.)]", line[0].text)


def _whole(line: list[Word], pieces: list[Fragment]) -> list[Word]:
    """A line, with those above it that it goes on from."""
    lines = [list(line)] if line else []
    while lines and len(lines) <= MOST_LINES:
        first = lines[0]
        left, top, right = first[0].box[0], min(w.box[1] for w in first[:3]), max(w.box[2] for w in first)
        size = first[0].box[3] - first[0].box[1]
        over = [p for p in pieces if -3 <= top - p.v1 <= 0.8 * size and p.u0 < right and p.u1 > left and abs(p.size - size) < 0.3 * size]
        if not over:
            break
        lines.insert(0, min(over, key=lambda p: abs(p.u0 - left)).words)
    # It goes on from the line above when it starts small, or when a line above ends with « to » or « of ».
    start = len(lines) - 1
    while start > 0 and _starts_small(lines[start]):
        start -= 1
    def tied(line: list[Word]) -> bool:
        return len(line) > 1 and bool(GOES_WITH.search(line[-1].text))

    if start > 0 and tied(lines[start - 1]) and max(map(len, lines[start - 1 :])) <= SHORT_LINE:
        start -= 1
    # « Relationship to », « primary household » and « Parent 1 », in a narrow column.
    elif start > 1 and tied(lines[start - 2]) and len(lines[start]) > 1 and max(map(len, lines[start - 2 :])) <= NARROW_LINE:
        start -= 2
    return [word for one in lines[start:] for word in one]


def _middle_in(box: Box, area: Box) -> bool:
    return area[0] <= (box[0] + box[2]) / 2 <= area[2] and area[1] <= (box[1] + box[3]) / 2 <= area[3]


def _in_cell(box: Box, pieces: list[Fragment], others: list[Box], rules: Rules) -> list[Word]:
    """All that is printed with a field in a cell of its own; in a cell of several, what stands closest."""
    cell, sides = rules.cell(box)
    if sides < 3:
        return []
    own = (box[0] + 1, box[1] + 2, box[2] - 1, box[3] - 1)
    # A line that goes past the cell is about more than it.
    lines = [p for p in pieces if cell[0] - 3 <= p.u0 and p.u1 <= cell[2] + 3 and cell[1] - 2 <= p.middle <= cell[3] + 2]
    here = [w for p in sorted(lines, key=lambda p: (p.middle, p.u0)) for w in p.words if not _middle_in(w.box, own)]
    beside = _beside(box, here, others, FAR)
    if any(_middle_in(other, cell) for other in others):
        return _next_to(box, here, lines, others)
    ended = _said(beside)
    alone = _speaks(ended) and not _starts_small(beside) and not ended.endswith(".") and not beside[-1].text.endswith(".")
    return beside if alone or len(here) > MOST_WORDS else here


def _on_row(box: Box, words: list[Word], others: list[Box], rules: Rules) -> list[Word]:
    """In a table, what stands on the same line: what is over it, or under it, is of another row."""
    line = _beside(box, words, others, FAR) if rules.cell(box)[1] == 4 else []
    return line if 0 < len(line) <= MOST_ON_ROW and line[0].text[0].isupper() else []


def _is_answer(word: Word, box: Box, others: list[Box], rules: Rules) -> bool:
    """« From: ___ To: today »: in a table, printed after a field of the same row, where the next row has a field."""
    if word.box[2] > box[0] + 3 or not box[1] <= (word.box[1] + word.box[3]) / 2 <= box[3]:
        return False
    if not any(abs(other[1] - box[1]) < 4 and other[2] <= word.box[0] + 3 for other in others):
        return False
    (left, _, right, _), sides = rules.cell(word.box)
    column = [rules.cell(other)[0] for other in others if left - 3 <= other[0] and other[2] <= right + 3 and other[2] - other[0] > 0.6 * (right - left) and 3 < abs(other[1] - box[1]) <= NEAR_HEAD]
    return sides == 4 and any(abs(cell[0] - left) < 3 and abs(cell[2] - right) < 3 for cell in column)


def _written(pieces: list[Fragment], fields: list[Field], page: int) -> list[tuple[Fragment, Box]]:
    """« Mother », printed in the last column of the first row of a list, where the next rows have a field: it says who that row is about, and names no column. With the place of the field that it stands for."""
    boxes = [one.box for one in fields if one.page == page and one.kind != "check" and not one.buttons]
    everything = [box for one in fields for box in one.boxes(page)]
    out: list[tuple[Fragment, Box]] = []
    sure: set[int] = set()
    for piece in pieces:
        level = [box for box in boxes if box[1] < piece.middle < box[3]]
        # « Mother » is a word of a list in the middle of a wide cell too, and when one row is a little narrower.
        person = bool(A_PERSON.fullmatch(piece.text))
        for box in boxes if level else []:
            row = [other for other in boxes if other is not box and abs(other[1] - box[1]) < 4]
            if box in level or not (box[0] - 4 <= piece.u0 and piece.u1 <= box[2] + 4 and (person or piece.u0 <= box[0] + 14)):
                continue
            place = (box[0], level[0][1], box[2], level[0][3])
            free = not any(a[0] < place[2] - 1 and a[2] > place[0] + 1 and a[1] < place[3] - 1 and a[3] > place[1] + 1 for a in everything)
            columns = [(a, b) for a in level for b in row if _same_column(a, b, person)]
            if free and columns:
                out.append((piece, place))
                # « Father  Tie to the child [ ] » over « [ ]  Tie to the child [ ] »: asked in each row.
                if person and any((asked := _before(a, pieces)) and asked == _before(b, pieces) for a, b in columns):
                    sure.add(id(piece))
                break

    def in_a_list(piece: Fragment, box: Box) -> bool:
        """A label over its field, beside another column, is alone: a list has two such rows, or two rows of fields."""
        person = bool(A_PERSON.fullmatch(piece.text))
        after = [other for other in boxes if _next_row(box, other, person)]
        return id(piece) in sure or any(_next_row(box, other, person) for _, other in out) or any(_next_row(one, other, person) for one in after for other in boxes)

    return [(piece, box) for piece, box in out if in_a_list(piece, box)] + _persons([p for p in pieces if not any(p is piece for piece, _ in out)], boxes, everything)


def _before(box: Box, pieces: list[Fragment]) -> str:
    """What is printed on the line of a field, right before it."""
    line = [p for p in pieces if box[1] < p.middle < box[3] and -3 <= box[0] - p.u1 <= CLOSE]
    return max(line, key=lambda p: p.u1).text if line else ""


def _persons(pieces: list[Fragment], boxes: list[Box], everything: list[Box]) -> list[tuple[Fragment, Box]]:
    """« Mother  [phone]  [email] » over « Father  [phone]  [email] »: the persons of a list, printed before the fields of their rows, and not after a box to tick."""
    rows: list[tuple[Fragment, list[Box]]] = []
    persons = [piece for piece in pieces if A_PERSON.fullmatch(piece.text) and not _starts_small(piece.words)]
    for piece in persons:
        level = [box for box in boxes if box[1] < piece.middle < box[3]]
        ticked = any(box[1] < piece.middle < box[3] and -3 <= piece.u0 - box[2] <= 14 for box in everything)
        # « Father [ ]  Mother [ ] », on one line, or a box as high as the two rows: of neither.
        shared = any(box[1] < other.middle < box[3] for other in persons if other is not piece for box in level)
        if level and not (ticked or shared) and all(box[0] >= piece.u1 - 3 for box in level):
            rows.append((piece, level))

    def in_a_list(piece: Fragment, level: list[Box]) -> bool:
        return any(other is not piece and any(_same_column(a, b, True) for a in level for b in also) for other, also in rows)

    return [(piece, (piece.u0, level[0][1], piece.u1, level[0][3])) for piece, level in rows if in_a_list(piece, level)]


def _same_column(box: Box, other: Box, person: bool = False) -> bool:
    """`person`: the row of someone, which says enough by itself for its fields to be a little out of line."""
    near = 8 if person else 3
    return abs(box[0] - other[0]) < near and abs(box[2] - other[2]) < near


def _next_row(box: Box, other: Box, person: bool = False) -> bool:
    """In a list, the same column one row farther, up or down."""
    apart = max(box[1] - other[3], other[1] - box[3])
    return _same_column(box, other, person) and -3 <= apart < (1 if person else 0.5) * (box[3] - box[1])


def _asks(piece: Fragment, walls: list[Box]) -> bool:
    """« Sex: ☐ F ☐ M »: a field follows on the same line."""
    return any(wall[1] < piece.middle < wall[3] and -3 <= wall[0] - piece.u1 <= CLOSE for wall in walls)


def _over_column(box: Box, pieces: list[Fragment], others: list[Box], rules: Rules) -> list[Word]:
    """The heading of the column a field is in, over the fields of the other rows."""
    cell, sides = rules.cell(box)
    left, right = (cell[0], cell[2]) if sides == 4 else (box[0], box[2])
    column = [p for p in pieces if p.v1 <= box[1] + 3 and p.u1 > left and p.u0 < right]
    elsewhere = [other for other in others if abs(other[0] - box[0]) >= 6]
    out: list[Fragment] = []
    for piece in sorted(column, key=lambda p: -p.middle):
        # Words that go past the column are about more than it; those before another field are of that one.
        if _asks(piece, elsewhere) or (out and out[0].v0 - piece.v1 > 0.8 * piece.size) or piece.u0 < left - 4 or piece.u1 > right + 4:
            break
        if out or _speaks(piece.text):
            out.insert(0, piece)
    if not out:
        return []
    rows = [other for other in others if other[0] < right and other[2] > left and out[-1].v1 - 3 <= other[1] < box[1] - 3]
    column = sorted([*rows, box], key=lambda row: row[1])
    aligned = all(abs(row[0] - box[0]) < 6 for row in rows) and all(low[1] - high[3] <= NEAR_HEAD for high, low in zip(column, column[1:]))
    # The second row, when a third one comes after it, is one of a list too.
    listed = len(rows) > 1 or (rows and (sides == 4 or any(_same_column(box, other) and -3 <= other[1] - box[3] <= NEAR_HEAD for other in others)))
    return [w for p in out for w in p.words] if aligned and (listed or box[1] - out[-1].v1 < NEAR_HEAD) else []


def _from_name(name: str) -> str:
    last = re.sub(r"\[\d+\]", "", name).split(".")[-1]
    words = one_line(re.sub(r"(?<=[a-zà-ÿ])(?=[A-Z])|[_\-/]+", " ", last))
    return "" if NO_NAME.match(words) or not re.search(r"[^\W\d_]{3}", words) else words


def _name(one: Field, fields: dict[int, list[Field]], words: dict[int, list[Word]], pieces: list[Fragment], written: list[tuple[Fragment, Box]], rules: Rules) -> list[Word]:
    """Give a field its label, and its buttons theirs; the words that were taken for it. `fields`: those of each page. `written`: what is printed in the rows of a list."""
    taken: list[Word] = []

    def walls(page: int, but: Any) -> list[Box]:
        others = [box for other in fields[page] if other is not one for box in other.boxes(page)]
        return others + [b.box for b in one.buttons if b is not but and b.page == page]

    for button in one.buttons:
        here = words[button.page]
        line = _on_line(here, button.box[1] - 3, button.box[3] + 3)
        level = [wall for wall in walls(button.page, button) if wall[1] < button.box[3] and wall[3] > button.box[1]]
        after, before = _follow(line, button.box[2], 14, False, level), _follow(line, button.box[0], CLOSE, True, level)
        # « ☐ M.  ☐ Mme »
        beside = after if re.fullmatch(r"[^\W\d_]", _said(after).rstrip(".")) else _first(after, before)
        button.label = _said(beside)
        taken += beside
    printed = one.buttons[0].label if one.kind == "check" else ""
    if one.kind != "check":
        others = [box for other in fields[one.page] if other is not one for box in other.boxes(one.page)]
        rows = [(piece, box) for piece, box in written if not one.box[1] < piece.middle < one.box[3]]
        others += [box for _, box in rows]
        pieces = [piece for piece in pieces if not any(piece is other for other, _ in rows)]
        column = _over_column(one.box, pieces, others, rules)
        # A strip that ends well before the field holds a heading, and not its label.
        strips = [band for band in rules.bands if one.box[0] - band[2] > 10]
        here = [w for w in words[one.page] if not any(_middle_in(w.box, strip) for strip in strips) and not _is_answer(w, one.box, others, rules)]
        asked = _first(
            _in_cell(one.box, pieces, others, rules),
            _on_row(one.box, here, others, rules),
            _whole(_next_to(one.box, here, pieces, others), pieces),
            _whole(_beside(one.box, here, others, FAR), pieces),
            column,
        )
        # « Father », printed in the row, under « Name »: the row says of whom, and the column what.
        by_row = {id(word) for piece, _ in written if one.box[1] < piece.middle < one.box[3] and A_PERSON.fullmatch(piece.text) for word in piece.words}
        if (_speaks(_said(column)) and any(id(word) in by_row for word in asked)) or RELATION.match(_said(column)):
            asked = column
        printed = _said(asked)
        one.left = min([one.box[0], *(w.box[0] for w in asked)])
        taken += asked
    tip = "" if NO_NAME.match(one.tip) or not _speaks(one.tip) else one.tip
    if re.sub(r"\W", "", tip) == re.sub(r"\W", "", printed):
        # « Nom de fam i lle »: the page writes it better.
        tip = ""
    both = [tip, printed] if len(tip) <= MAX_TIP or len(printed) > MAX_TIP else [printed, tip]
    one.label, one.also = [*filter(None, both), "", ""][:2]
    one.label = one.label or _from_name(one.id)
    if one.kind == "choice" and one.buttons:
        labels = [button.label for button in one.buttons]
        clear = all(labels) and len(set(labels)) == len(labels)
        one.options = labels if clear else [button.export for button in one.buttons]
    return taken


def _goes_on(one: Field, fields: list[Field], words: list[Word]) -> Field | None:
    """The field before it, when the two hold one number: « ( 819 ) 555-0142 »."""
    level = [w for w in _on_line(words, one.box[1] - 1, one.box[3] + 1) if w.box[2] <= one.box[0] + 3]
    last = max(level, key=lambda w: w.box[2], default=None)
    if one.kind != "text" or one.tip or not last or not GOES_ON.fullmatch(last.text) or one.box[0] - last.box[2] > 14:
        return None
    before = [f for f in fields if f.kind == "text" and f.page == one.page and abs(f.box[1] - one.box[1]) < 4 and -3 <= last.box[0] - f.box[2] <= 14]
    return before[0] if before else None


def _over_it(box: Box, rows: list[list[Fragment]], middle: float, strong: set[int]) -> list[Fragment]:
    """The lines over a field, the closest first: of each row, the piece that starts over the field or before it, or a title in the middle of the page."""
    out = []
    for row in reversed(rows):
        if row[0].v1 > box[1] + max(3, min(6, 0.4 * (box[3] - box[1]))):
            continue
        starts = [piece for piece in row if piece.u0 <= box[0] + 12]
        if starts or row[0].u0 < max(box[2], box[0] + 150) or abs(row[0].u0 + row[0].u1 - 2 * middle) < 80:
            out.append(starts[-1] if starts else row[0])
            # « C. Applicant   Applicant is:  ☐ Owner »: the heading of the row, with other words after it.
            out += [piece for piece in starts[:-1] if id(piece) in strong and id(starts[-1]) not in strong][-1:]
    return out


def _strong(pieces: list[Fragment], labels: list[Word], bands: list[Box]) -> set[int]:
    """The headings: on a strip of their own, unless it hangs under another and is a note in small letters; or larger than the labels, or in capitals where the labels are not."""
    firsts: list[tuple[Box, Fragment]] = []
    for band in bands:
        lines = sorted((piece for piece in pieces if _middle_in(piece.words[0].box, band)), key=lambda p: (round(p.middle), p.u0))
        if lines and not _starts_small(lines[0].words):
            firsts.append((band, lines[0]))
    on_strips = {id(p) for band, p in firsts if not any(-3 <= band[1] - over[3] <= 3 and band[0] < over[2] and band[2] > over[0] and p.size < 0.85 * o.size for over, o in firsts)}
    if len(on_strips) > 1:
        return on_strips

    def capitals(piece: Fragment) -> bool:
        """« OTHER CONTACTS (besides the parents) »"""
        said = piece.text.split(" (")[0]
        return said.isupper() and sum(c.isalpha() for c in said) > 3

    usual = median([w.box[3] - w.box[1] for w in labels] or [0.0])
    loud = bool(labels) and sum(w.text.isupper() for w in labels) > len(labels) / 2
    return on_strips | {
        id(piece)
        for piece in pieces
        if (usual and piece.size >= 1.15 * usual) or (not loud and capitals(piece))
    }


def _as_title(piece: Fragment, bands: list[Box], usual: float) -> Fragment | None:
    """« Section 1. Information: complete this section … »: on a strip, the heading is what stands before."""
    if len(piece.text) <= (MAX_LOUD if usual and piece.size >= 1.15 * usual else MAX_TITLE):
        return None if piece.text.endswith((".", ",", ";")) or piece.text[0] in BULLETS or ITS_NAME.match(piece.text) or not _speaks(piece.text) else piece
    if len(piece.words) < 2 or not any(_middle_in(piece.words[0].box, band) for band in bands):
        # « __________ »: a line to write on, and no title.
        return None
    said = [" ".join(w.text for w in piece.words[: i + 1]) for i in range(min(14, len(piece.words)))]
    end = next((i for i, w in enumerate(piece.words[:14]) if i and not PART.match(said[i]) and (w.text.endswith(":") or w.text.startswith(("(", "–", "—")))), None)
    if end is None:
        if not NUMBERED.match(piece.text) and not PART.match(said[1]):
            # A sentence says how to fill the form, and is over nothing.
            return None
        end = next(i for i in range(len(piece.words)) if len(" ".join(w.text for w in piece.words[: i + 2])) > MAX_TITLE)
        if not end:
            # « 3. __________ »
            return None
    words = piece.words[: end + 1 if piece.words[end].text.endswith(":") else end]
    return Fragment(words, *union([w.box for w in words]))


def _with_name(pieces: list[Fragment]) -> list[Fragment]:
    """« Part I      Where the boat is kept »: one heading."""
    out = list(pieces)
    for part in [piece for piece in pieces if PART_ALONE.fullmatch(piece.text)]:
        level = [p for p in out if p is not part and p.u0 >= part.u1 - 1 and abs(p.middle - part.middle) < 0.4 * part.size]
        name = min(level, key=lambda p: p.u0, default=None)
        whole = name and _speaks(name.text) and not _starts_small(name.words) and not name.text.endswith((".", ",", ";")) and len(part.text) + len(name.text) < MAX_TITLE
        if whole and name.u0 - part.u1 < CLOSE:
            last = part.words[-1]
            words = [*part.words[:-1], last if last.text.endswith((".", ":")) else replace(last, text=f"{last.text}."), *name.words]
            out[out.index(part)] = Fragment(words, *union([w.box for w in words]))
            out.remove(name)
    return out


def _before_a_box(piece: Fragment, ticks: list[Box], bands: list[Box]) -> Fragment | None:
    """« Owner (if the same as the tenant, tick here ☐) », on a strip: the heading of its part, though a box took it for its label."""
    at = next((i for i, w in enumerate(piece.words) if i and w.text.startswith("(")), 0)
    after = [box for box in ticks if at and box[0] > piece.words[at].box[0] and box[1] < piece.middle < box[3] + 3]
    if not after or not any(_middle_in(piece.words[0].box, band) for band in bands):
        return None
    return Fragment(piece.words[:at], *union([w.box for w in piece.words[:at]]))


def _place(fields: list[Field], words: list[Word], taken: list[Word], written: list[tuple[Fragment, Box]], bands: list[Box], heads: dict[str, str], before: Field | None, still: Part | None, largest: float) -> tuple[list[Field], Part | None]:
    """Give the fields of a page their titles, and put them in the order one fills them: title by title, line by line.
    `written`: what is printed in the rows of a list. `heads`: the numbered headings so far. `before`: the last field of the page before, and `still`: the part that was open at its end. `largest`: the size of the name of the form.
    Also the part that is open at the end of this one."""
    used = {id(word) for word in taken}
    rows_say = {id(word) for piece, _ in written for word in piece.words}
    words = [word for word in words if id(word) not in rows_say]
    walls = [box for one in fields for box in one.boxes(one.page)]

    ticks = [button.box for one in fields if one.kind == "check" for button in one.buttons]
    free = [head for piece in fragments_of(words) if (head := _before_a_box(piece, ticks, bands) if any(id(w) in used for w in piece.words) else piece)]
    usual = median([w.box[3] - w.box[1] for w in taken] or [0.0])
    pieces = [title for piece in _with_name(free) if (title := _as_title(piece, bands, usual))]
    strong = _strong([piece for piece in pieces if not _asks(piece, walls)], taken, bands)
    rows: list[list[Fragment]] = []
    for piece in sorted(pieces, key=lambda p: (p.middle, p.u0)):
        if rows and abs(rows[-1][0].middle - piece.middle) < 0.5 * piece.size:
            rows[-1].append(piece)
            rows[-1].sort(key=lambda p: p.u0)
        else:
            rows.append([piece])

    middle = (min((p.u0 for p in free), default=0.0) + max((p.u1 for p in free), default=0.0)) / 2

    def crossed(title: Fragment, box: Box) -> bool:
        """Something as wide as the page stands between: the heading of a column ends there."""
        everything = [*walls, *((p.u0, p.v0, p.u1, p.v1) for p in free)]
        return any(w[0] < title.u0 - 5 and w[2] > title.u0 + 5 and title.v1 <= (w[1] + w[3]) / 2 < box[1] for w in everything)

    def strip(piece: Fragment) -> int:
        return next((i for i, band in enumerate(bands) if _middle_in(piece.words[0].box, band)), -1)

    def leads(part: Fragment, title: Fragment) -> bool:
        """« Part 4. The crew », or a larger heading that is not the name of the form, over « Harbour »: in its column or under its strip, and not in the other column."""
        return is_over(part, title.size) and beside(part, title)

    def is_over(part: Fragment, size: float) -> bool:
        return bool(A_PART.match(part.text) or size + 1 < part.size < largest - 1)

    def beside(part: Fragment, title: Fragment) -> bool:
        band = bands[strip(part)] if strip(part) >= 0 else None
        wide = band[0] - 3 <= title.u0 <= band[2] if band else abs(part.u0 + part.u1 - 2 * middle) < 80
        return wide or abs(part.u0 - title.u0) < CLOSE

    headings = sorted((piece for piece in pieces if id(piece) in strong), key=lambda p: p.middle)

    def alike(one: Fragment, other: Fragment) -> bool:
        return (strip(one) >= 0) == (strip(other) >= 0) and abs(one.size - other.size) <= 1 and one.size < largest - 1

    def is_bare(part: Fragment) -> bool:
        """« The investor », and « Mailing address » in the same letters under it, with no field between."""
        after = next((p for p in headings if p.v0 >= part.v1 and beside(part, p)), None)
        return bool(after and alike(part, after)) and not any(part.v1 <= (w[1] + w[3]) / 2 < after.v0 for w in walls)

    bare = {id(piece) for piece in headings if is_bare(piece)}

    def goes_on(top: float, size: float) -> list[dict[str, Any]]:
        """The part of the page before, when no other one starts over this place."""
        other = still is None or any(A_PART.match(p.text) or (id(p) in strong and is_over(p, size)) for p in pieces if p.v0 < top)
        return [{"title": still.text, "alone": True}] if still and not other and (still.numbered or size + 1 < still.size) else []

    places: dict[int, tuple[float, float]] = {}
    for one in fields:
        over = _over_it(one.box, rows, middle, strong)
        at = next((i for i, piece in enumerate(over) if id(piece) in strong), len(over))
        if at < len(over) and over[at].u1 < one.left - 40:
            # Two parts side by side: the title over this column, and not one that stands lower in the other column.
            left = over[at].u1
            mine = [piece for piece in over if piece.u0 > left]
            column = next((i for i, p in enumerate(mine) if id(p) in strong and abs(p.u0 - one.left) < 60), None)
            if column is not None and not crossed(mine[column], one.box):
                over, at = mine, column
        own_row = [_said(piece.words) for piece, _ in written if one.box[1] < piece.middle < one.box[3]]
        one.near = [*own_row, *(_said(piece.words) for piece in over[: min(at, MOST_LINES)])]
        height = over[at].v0 if at < len(over) else 0
        one.near += [p.text[:200] for p in free if height - 3 <= p.v0 < one.box[1] and IF_DIFFERENT.search(p.text)][-1:]
        if at < len(over):
            title = [over[at]]
            for piece in over[at + 1 :]:
                far = piece.u0 >= title[0].u1 or piece.u1 <= title[0].u0 or id(piece) not in strong or title[0].v0 - piece.v1 > 0.9 * piece.size
                if far or strip(piece) != strip(title[0]) or abs(title[0].size - piece.size) > 1:
                    # « Section 2. The club », and « Address » right under it.
                    one.over = "" if far else _said(piece.words)
                    break
                title.insert(0, piece)
            one.title = _said([w for piece in title for w in piece.words])
            if not (A_PART.match(one.title) or re.match(r"\W?\d", one.title)):
                higher = [piece for piece in over[at + 1 :] if id(piece) in strong and piece not in title]
                part = next((p for p in higher if leads(p, title[0])), None)
                one.within = _said(part.words) if part else ""
                level = higher[: higher.index(part)] if part else higher
                one.follows = [{"title": _said(p.words), "alone": id(p) in bare} for p in level if alike(p, title[0]) and beside(p, title[0])][:MOST_LINES]
                one.follows += [] if part else goes_on(title[0].v0, title[0].size)
            number = UNDER.match(one.title)
            if number:
                higher = (_said(piece.words) for piece in over[at + 1 :] if id(piece) in strong and (its := OVER.match(piece.text)) and its[1] == number[1])
                one.over = next(higher, heads.get(number[1], one.over))
            places[id(one)] = (over[at].middle, over[at].u0)
        else:
            one.follows = goes_on(one.box[1], largest)
    for one in fields:
        if before and not one.title and not any(p.v0 < one.box[1] and _speaks(p.text) for p in free):
            # Nothing stands over it: the part goes on from the page before.
            one.title, one.over, one.within, one.follows = before.title, before.over, before.within, before.follows
    open_part = still
    top = max((p.size for p in headings if p.size < largest - 1), default=0.0)
    parts = [p for p in headings if A_PART.match(p.text)] or [p for p in headings if top - 1 < p.size < largest - 1]
    if parts:
        # In two columns, which one is the last is not sure.
        last = parts[-1]
        open_part = Part(_said(last.words), last.size, bool(A_PART.match(last.text))) if all(abs(p.u0 - last.u0) < CLOSE for p in headings) else None
    heads.update({its[1]: _said(piece.words) for piece in pieces if id(piece) in strong and (its := OVER.match(piece.text))})
    ordered = sorted(fields, key=lambda f: (places.get(id(f), (0.0, 0.0)), f.box[1]))
    lines: list[list[Field]] = []
    for one in ordered:
        last = lines[-1][0] if lines else None
        if last and places.get(id(last)) == places.get(id(one)) and one.box[1] < (last.box[1] + min(last.box[3], last.box[1] + 24)) / 2:
            lines[-1].append(one)
        else:
            lines.append([one])
    return [one for line in lines for one in sorted(line, key=lambda f: f.box[0])], open_part


def name_fields(fields: list[Field], words: dict[int, list[Word]], rules: dict[int, Rules]) -> list[Field]:
    """Label every field, and give them in the order one fills them. `words`: those of each page, upright as displayed."""
    taken: dict[int, list[Word]] = {}
    # Dots lead from a question to its field, and say nothing.
    words = {page: [w for w in words[page] if w.text.strip(".…")] for page in words}
    pieces = {page: [part for piece in fragments_of(words[page]) for part in rules[page].parted(piece)] for page in words}
    on = {page: [f for f in fields if f.boxes(page)] for page in words}
    written = {page: _written(pieces[page], on[page], page) for page in words}
    for one in fields:
        taken.setdefault(one.page, []).extend(_name(one, on, words, pieces[one.page], written[one.page], rules[one.page]))
    for one in fields:
        first = _goes_on(one, on[one.page], words[one.page])
        if first:
            one.label, one.also = first.label, first.also
    out: list[Field] = []
    heads: dict[str, str] = {}
    still: Part | None = None
    largest = max((piece.size for piece in pieces[min(taken)]), default=0.0) if taken else 0.0
    for page in sorted(taken):
        here = [f for f in fields if f.page == page]
        try:
            placed, still = _place(here, words[page], taken[page], written[page], rules[page].bands, heads, out[-1] if out else None, still, largest)
            out += placed
        except Exception:  # The form is still there to fill by hand.
            for one in here:
                # « Name », without its title « Mother », would be taken for the person's.
                one.label = one.also = one.title = one.over = one.within = ""
                one.near, one.follows = [], []
            out += sorted(here, key=lambda f: (f.box[1], f.box[0]))
    return out
