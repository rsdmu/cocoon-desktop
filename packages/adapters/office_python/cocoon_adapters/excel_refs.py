"""The addresses inside the formulas of a file, when rows or columns came or went."""

from __future__ import annotations

import re
from dataclasses import dataclass

from openpyxl.utils import column_index_from_string, get_column_letter

from cocoon_adapters.excel_lines import Moves, Shift

LAST_ROW, LAST_COLUMN = 1_048_576, 16_384
_SKIPPED = r"\"(?:[^\"]|\"\")*\""
_REF = re.compile(
    _SKIPPED + r"""
    | (?<![\w.$\]\[!\\]) (?<!\w:)
      (?P<sheet> (?: '(?:[^']|'')+' | [^\W\d][\w.]* ) ! )?
      (?: (?P<c1>\$?[A-Za-z]{1,3}) (?P<r1>\$?[1-9]\d{0,6}) (?: : (?P<c2>\$?[A-Za-z]{1,3}) (?P<r2>\$?[1-9]\d{0,6}) )?
        | (?P<c3>\$?[A-Za-z]{1,3}) : (?P<c4>\$?[A-Za-z]{1,3})
        | (?P<r3>\$?[1-9]\d{0,6}) : (?P<r4>\$?[1-9]\d{0,6}) )
      (?! [\w.(!\]\[] )""",
    re.VERBOSE,
)
_ODD = re.compile(r"[\[\]{}@!|\\]|\d:")


def unread_by_page(formula: str) -> bool:
    """The page cannot follow the addresses of a formula with { }, [ ] or whole rows (2:5), and leaves it as it was."""
    return bool(_ODD.search(_REF.sub(lambda m: m.group(0) if m.group("r3") else "", formula)))


@dataclass(frozen=True)
class Seat:
    """The first cell of the area a rule belongs to, before and now: an address without « $ » is counted from it."""

    was: tuple[int, int]
    now: tuple[int, int]
    many: tuple[bool, bool]  # it covers several rows, several columns


def _number(text: str) -> int:
    text = text.lstrip("$")
    return int(text) if text.isdigit() else column_index_from_string(text.upper())


def _axis(first: str, last: str | None, shift: Shift, seat: Seat | None, axis: int, most: int) -> tuple[int, int] | None:
    low, high = _number(first), _number(last or first)
    loose = [seat is not None and "$" not in text for text in (first, last or first)]
    if seat is None or not any(loose):
        turned = low > high
        found = shift.span(min(low, high), max(low, high))
        return found and ((found[1], found[0]) if turned else found)
    out = []
    for place, free in zip((low, high), loose):
        now = None if free and seat.many[axis] else shift.at(place)
        if now is None:
            if not free:
                return None
            now = place - seat.was[axis] + seat.now[axis]
        out.append(now)
    return (out[0], out[1]) if min(out) > 0 and max(out) <= most else None


def carry(formula: str, home: str, maps: dict[str, Moves], seat: Seat | None = None, *, follow: bool = False) -> str:
    """The same formula, with its addresses on the same cells. `home` is the sheet that holds it.

    `follow`: the address of one cell goes with that cell in a new order of the rows too, as a name must.
    """

    def moved(m: re.Match[str]) -> str:
        whole, sheet = m.group(0), m.group("sheet")
        name = home if sheet is None else sheet[:-1].strip("'").replace("''", "'")
        moves = maps.get(name.lower())
        if moves is None or whole.startswith('"'):
            return whole
        c1, c2 = m.group("c1") or m.group("c3"), m.group("c2") or m.group("c4")
        r1, r2 = m.group("r1") or m.group("r3"), m.group("r2") or m.group("r4")
        cols: tuple[int, int] | None = (1, 1)
        rows: tuple[int, int] | None = (1, 1)
        if c1 and max(_number(c1), _number(c2 or c1)) > LAST_COLUMN:
            return whole
        if follow and c1 and r1 and not c2:
            at = moves.at(_number(r1), _number(c1))
            cols, rows = at and (at[1], at[1]), at and (at[0], at[0])
        else:
            cols = _axis(c1, c2, moves.cols, seat, 1, LAST_COLUMN) if c1 else cols
            rows = _axis(r1, r2, moves.rows, seat, 0, LAST_ROW) if r1 else rows
        if cols is None or rows is None:
            return "#REF!"
        ends = []
        for end, (col, row) in enumerate(((c1, r1), (c2, r2))):
            if col is None and row is None:
                continue
            letter = ("$" if "$" in col else "") + get_column_letter(min(cols[end], LAST_COLUMN)) if col else ""
            number = ("$" if "$" in row else "") + str(min(rows[end], LAST_ROW)) if row else ""
            ends.append(letter + number)
        made = (sheet or "") + ":".join(ends)
        return whole if made.upper() == whole.upper() else made

    return _REF.sub(moved, formula)
