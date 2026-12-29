"""Which old row and column each new one of a sheet is.

The page keeps no name for its rows, so they are found by what they hold: equal ones first, then those that
share cells, then those that stand at the same place between two that were found. Places are counted from 1.
"""

from __future__ import annotations

from bisect import bisect_left, bisect_right
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from itertools import count, groupby, zip_longest
from typing import Any, Callable, Iterable, Iterator

Line = tuple[Any, ...]
Area = tuple[int, int, int, int]  # first row, first column, last row, last column
# What may be compared pair by pair, in cells: a second of work at the very most.
_BUDGET = 2_000_000
_VOTES = 200_000


@dataclass
class Shift:
    """Rows (or columns) that came and went. The others keep their order."""

    to: dict[int, int]
    old: int
    new: int
    after: int = 0  # how far everything below the last one goes
    kept: list[int] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.kept = sorted(self.to)
        last = self.kept[-1] if self.kept else 0
        # A last row that was taken out leaves its place to what lies below; one typed after it does not push that down.
        self.after = 0 if not self.old else self.to[last] - last if last == self.old else self.new - self.old

    @property
    def still(self) -> bool:
        return not self.after and len(self.to) == self.old and all(i == j for i, j in self.to.items())

    def at(self, place: int) -> int | None:
        return self.to.get(place) if place <= self.old else place + self.after

    def span(self, first: int, last: int) -> tuple[int, int] | None:
        """Where a run of them stands now: larger with what was put inside, smaller without what was taken out."""
        low = bisect_left(self.kept, first)
        high = bisect_right(self.kept, last) - 1
        start = self.to[self.kept[low]] if low <= high else None
        end = self.to[self.kept[high]] if low <= high else None
        if last > self.old:
            start = start or max(first, self.old + 1) + self.after
            end = last + self.after
        return None if start is None or end is None or end < 1 else (max(start, 1), end)

    def fresh(self) -> list[int]:
        return sorted(set(range(1, self.new + 1)) - set(self.to.values()))


@dataclass
class Swap:
    """Rows in another order, in these columns only; None for the whole width of the sheet."""

    to: dict[int, int]
    columns: frozenset[int] | None


@dataclass
class Moves:
    rows: Shift
    cols: Shift
    col_order: dict[int, int] = field(default_factory=dict)
    swaps: list[Swap] = field(default_factory=list)

    def order_in(self, col: int) -> dict[int, int]:
        """The new order of the rows in this column of the page."""
        return next((s.to for s in self.swaps if s.columns is None or col in s.columns), {})

    def row(self, row: int) -> int | None:
        now = self.rows.at(row)
        whole = next((s.to for s in self.swaps if s.columns is None), {})
        return whole.get(now, now) if now else None

    def col(self, col: int) -> int | None:
        now = self.cols.at(col)
        return self.col_order.get(now, now) if now else None

    def at(self, row: int, col: int) -> tuple[int, int] | None:
        now, there = self.rows.at(row), self.col(col)
        return (self.order_in(there).get(now, now), there) if now and there else None

    def areas(self, area: Area) -> list[Area]:
        """Where the cells of an area stand now: one area, several when an order tore it apart, none when all are gone."""
        rows, cols = self.rows.span(area[0], area[2]), self.cols.span(area[1], area[3])
        if not rows or not cols:
            return []
        found: list[tuple[int, int, list[tuple[int, int]]]] = []
        cuts = sorted({c for s in self.swaps for c in s.columns or ()})
        for left, right in runs(cols, self.col_order):
            inside = cuts[bisect_left(cuts, left) : bisect_right(cuts, right)]
            edges = sorted({left, right + 1, *inside, *(c + 1 for c in inside if c < right)})
            for start, end in zip(edges, edges[1:]):
                parts = runs(rows, self.order_in(start))
                if found and found[-1][1] == start - 1 and found[-1][2] == parts:
                    found[-1] = (found[-1][0], end - 1, parts)
                else:
                    found.append((start, end - 1, parts))
        return sorted((top, left, bottom, right) for left, right, parts in found for top, bottom in parts)


def runs(span: tuple[int, int], order: dict[int, int]) -> list[tuple[int, int]]:
    """A run of rows or columns after a change of order."""
    first, last = span
    inside = [i for i in order if first <= i <= last]
    gone, came = set(inside), {order[i] for i in inside}
    if gone == came:
        return [span]
    edge = min(max(order), last)
    places = sorted({i for i in range(first, edge + 1) if i not in gone} | came)
    out: list[tuple[int, int]] = []
    for _, group in groupby(enumerate(places), key=lambda pair: pair[1] - pair[0]):
        run = [place for _, place in group]
        out.append((run[0], run[-1]))
    if last > edge:
        if out and out[-1][1] == edge:
            out[-1] = (out[-1][0], last)
        else:
            out.append((edge + 1, last))
    return out


# --- what a cell is worth when two rows are compared -------------------------------------------------

_SHAPE = {ord(c): None for c in "0123456789$ABCDEFGHIJKLMNOPQRSTUVWXYZ"}


def _key(cell: dict[str, Any] | None) -> Any:
    if not cell:
        return None
    formula = cell.get("formula")
    if formula:
        # A row that moves changes the addresses in its formulas, not their shape.
        value: Any = ("=", formula.translate(_SHAPE))
    else:
        value = cell.get("value")
        if value is None or value == "":
            value = cell.get("error")
        elif isinstance(value, bool):
            value = ("b", value)
    look = (cell.get("format") or None, bool(cell.get("bold")), cell.get("fill") or None)
    return value if look == (None, False, None) else (value, *look)


def _plain(key: Any) -> Any:
    return key[0] if type(key) is tuple and len(key) == 4 else key


def line_of(cells: Iterable[dict[str, Any] | None]) -> Line:
    keys = [_key(cell) for cell in cells]
    while keys and keys[-1] is None:
        keys.pop()
    return tuple(keys)


def _words(line: Line) -> Line:
    return tuple(map(_plain, line))


def _shared(one: Line, other: Line) -> tuple[float, int]:
    """How much two rows share: the part, and the number of cells."""
    same = sum(1 for p, q in zip(one, other) if p is not None and p == q)
    if not same:
        return 0.0, 0
    return same / max(sum(p is not None for p in one), sum(q is not None for q in other)), same


def _kind(key: Any) -> str:
    return "" if key is None else "=" if type(key) is tuple else "x"


def _likeness(one: Line, other: Line, *, last: bool) -> float:
    if last and not all(any(_kind(k) == "=" for k in line) for line in (one, other)):
        # At the end of a sheet, new words are rows typed below, not the last row with other words.
        return _shared(one, other)[0] + 0.06
    kinds = [_kind(p) == _kind(q) for p, q in zip_longest(one, other)]
    return _shared(one, other)[0] + 0.05 * (sum(kinds) / len(kinds) if kinds else 1) + 0.06


# --- pairs ---------------------------------------------------------------------------------------------


def _in_order(pairs: Iterable[tuple[int, int]]) -> dict[int, int]:
    """The longest list of pairs that do not cross."""
    ends: list[int] = []
    tops: list[int] = []
    pairs = sorted(pairs)
    before: list[int] = []
    for at, (_, j) in enumerate(pairs):
        place = bisect_left(ends, j)
        before.append(tops[place - 1] if place else -1)
        ends[place : place + 1] = [j]
        tops[place : place + 1] = [at]
    out: dict[int, int] = {}
    at = tops[-1] if tops else -1
    while at >= 0:
        out[pairs[at][0]] = pairs[at][1]
        at = before[at]
    return out


def _best(olds: list[int], news: list[int], score: Callable[[int, int], float]) -> dict[int, int]:
    """Pairs in order with the highest score in all; every pair is worth something, so as many as can be."""
    table = [[0.0] * (len(news) + 1) for _ in range(len(olds) + 1)]
    worth = [[score(i, j) for j in news] for i in olds]
    for x in range(len(olds) - 1, -1, -1):
        row, below, gain = table[x], table[x + 1], worth[x]
        for y in range(len(news) - 1, -1, -1):
            row[y] = max(below[y + 1] + gain[y], below[y], row[y + 1])
    out: dict[int, int] = {}
    x = y = 0
    while x < len(olds) and y < len(news):
        if table[x][y] <= table[x + 1][y + 1] + worth[x][y] + 1e-9:
            out[olds[x]] = news[y]
            x, y = x + 1, y + 1
        elif table[x + 1][y] >= table[x][y + 1]:
            x += 1
        else:
            y += 1
    return out


def _gaps(chain: dict[int, int], olds: int, news: int, taken: dict[int, int]) -> Iterator[tuple[list[int], list[int]]]:
    """What is not found yet, between two that are."""
    used = set(taken.values())
    last = (-1, -1)
    for i, j in [*sorted(chain.items()), (olds, news)]:
        left = [x for x in range(last[0] + 1, i) if x not in taken]
        right = [y for y in range(last[1] + 1, j) if y not in used]
        if left and right:
            yield left, right
        last = (i, j)


def _equal(old: list[Line], new: list[Line], olds: Iterable[int], news: Iterable[int], *, nth: bool) -> list[tuple[int, int]]:
    """Equal rows. `nth`: the third « 0 » is the third « 0 »; else only those that are alone of their kind."""
    here: dict[Line, list[int]] = defaultdict(list)
    there: dict[Line, list[int]] = defaultdict(list)
    for i in olds:
        here[old[i]].append(i)
    for j in news:
        there[new[j]].append(j)
    out = []
    for line, places in here.items():
        others = there.get(line, [])
        if nth or (line and len(places) == len(others) == 1):
            out += zip(places, others)
    return out


def _alike(old: dict[int, Line], new: dict[int, Line]) -> list[tuple[int, int]]:
    """Rows that share cells which no other row has at that column, the surest first; each row once."""
    size = max(8, _VOTES // max(1, len(old) + len(new)))
    seen: list[dict[Any, int]] = [{}, {}]
    for found, lines in zip(seen, (old, new)):
        for i, line in lines.items():
            for at in enumerate(line[:size]):
                if at[1] is not None:
                    found[at] = -1 if at in found else i
    votes = Counter((i, seen[1][at]) for at, i in seen[0].items() if i >= 0 and seen[1].get(at, -1) >= 0)
    out, used_old, used_new = [], set(), set()
    for (i, j), _ in sorted(votes.items(), key=lambda item: (-item[1], abs(item[0][0] - item[0][1]), item[0])):
        if i not in used_old and j not in used_new:
            out.append((i, j))
            used_old.add(i)
            used_new.add(j)
    return out


def _same_class(old: list[Line], new: list[Line], olds: list[int], news: list[int]) -> dict[int, int]:
    """Equal rows that are elsewhere: only when none of their kind is missing."""
    pairs = _equal(old, new, olds, news, nth=True)
    left, right = Counter(old[i] for i in olds), Counter(new[j] for j in news)
    return {i: j for i, j in pairs if old[i] and left[old[i]] == right[old[i]]}


def _pair_rows(old: list[Line], new: list[Line]) -> dict[int, int]:
    """Old row → new row, counted from 0. Those that are not in it were taken out."""
    chain: dict[int, int] = {}
    head, short = 0, min(len(old), len(new))
    while head < short and old[head] == new[head]:
        chain[head] = head
        head += 1
    tail = 1
    while tail <= short - head and old[-tail] == new[-tail]:
        chain[len(old) - tail] = len(new) - tail
        tail += 1
    crossed: dict[int, int] = {}
    for nth in (False, True):
        for left, right in list(_gaps(chain, len(old), len(new), crossed)):
            pairs = _equal(old, new, left, right, nth=nth)
            if len(left) == len(right):  # An emptied row beside an empty one is not a row that moved.
                pairs = [(i, j) for i, j in pairs if old[i] or i - left[0] == j - right[0]]
            chain.update(_in_order(pairs))

    def rest() -> tuple[list[int], list[int]]:
        used = {*chain.values(), *crossed.values()}
        return [i for i in range(len(old)) if i not in chain and i not in crossed], [j for j in range(len(new)) if j not in used]

    crossed.update(_same_class(old, new, *rest()))
    olds, news = rest()
    words, now = {i: _words(old[i]) for i in olds}, {j: _words(new[j]) for j in news}
    pairs = _alike(words, now)
    sure = [(i, j) for i, j in pairs if (part := _shared(words[i], now[j]))[0] >= 0.5 and part[1] > 1]
    zones = [(i, j, zone) for zone, sides in enumerate(_gaps(chain, len(old), len(new), crossed)) for i, j in zip_longest(*sides)]
    zone_old, zone_new = {i: zone for i, _, zone in zones}, {j: zone for _, j, zone in zones}
    found = _in_order((i, j) for i, j in sure if zone_old.get(i, -1) == zone_new.get(j, -2))
    chain.update(found)
    crossed.update((i, j) for i, j in sure if i not in found)
    if crossed:  # In a new order, the empty rows changed places too.
        empty = [[r for r in side if not lines[r]] for side, lines in zip(rest(), (old, new))]
        crossed.update(zip(*empty) if len(empty[0]) == len(empty[1]) else ())
    budget = _BUDGET
    for left, right in list(_gaps(chain, len(old), len(new), crossed)):
        budget -= len(left) * len(right) * max(1, max(len(words[i]) for i in left))
        if budget > 0:
            last = left[-1] == len(old) - 1 and right[-1] == len(new) - 1
            chain.update(_best(left, right, lambda i, j: _likeness(words[i], now[j], last=last)))
        else:
            chain.update(_in_order(_within(pairs, left, right)))
    for left, right in list(_gaps(chain, len(old), len(new), crossed)):
        chain.update(zip(left, right))
    return {**chain, **crossed}


def _within(pairs: list[tuple[int, int]], left: list[int], right: list[int]) -> list[tuple[int, int]]:
    olds, news = set(left), set(right)
    return [(i, j) for i, j in pairs if i in olds and j in news]


def _pair_columns(old: list[Line], new: list[Line], wide_old: int, wide_new: int) -> dict[int, int]:
    """Old column → new column, counted from 0."""
    there = set(new)
    kept = {line for line in old if line and line in there}
    left = [line for line in old if line not in kept]
    right = [line for line in new if line not in kept]
    # Rows that did not change say that no column before their last cell did.
    sure = max(map(len, kept), default=0)
    if len(kept) < len(left) / 2:
        sure, left, right = 0, old, new
    if sure >= min(wide_old, wide_new) or not left or not right:
        return {c: c for c in range(min(wide_old, wide_new))}
    room = max(50, 100_000 // max(wide_old, wide_new))
    counts = [_by_column(lines[:room], sure) for lines in (left, right)]
    sizes = [Counter(c for at in side.values() for c in at.elements()) for side in counts]
    same: Counter[tuple[int, int]] = Counter()
    budget = _BUDGET // 2
    for key in sorted(counts[0].keys() & counts[1].keys(), key=lambda k: len(counts[0][k]) * len(counts[1][k])):
        budget -= len(counts[0][key]) * len(counts[1][key])
        if budget < 0:
            break
        for c, n in counts[0][key].items():
            for d, m in counts[1][key].items():
                same[c, d] += min(n, m)

    def alike(c: int, d: int) -> float:
        # One word that went to the next column is not a column that moved.
        if not same[c, d] or (same[c, d] < 2 and c != d and wide_old == wide_new):
            return 0.02 + 0.01 / (1 + abs(sizes[0][c] - sizes[1][d]))
        return same[c, d] / max(sizes[0][c], sizes[1][d]) + 0.001

    olds, news = list(range(sure, wide_old)), list(range(sure, wide_new))
    found = _best(olds, news, alike)
    chain = {c: d for c, d in found.items() if alike(c, d) > 0.3}
    crossed: dict[int, int] = {}
    for (c, d), _ in same.most_common():
        if alike(c, d) >= 0.8 and same[c, d] > 1 and not {c} & {*chain, *crossed} and d not in {*chain.values(), *crossed.values()}:
            crossed[c] = d
    chain.update((c, c) for c in range(sure))
    for one, other in list(_gaps(chain, wide_old, wide_new, crossed)):
        chain.update(_best(one, other, alike))
    return {**chain, **crossed}


def _by_column(lines: list[Line], first: int) -> dict[Any, Counter[int]]:
    out: dict[Any, Counter[int]] = defaultdict(Counter)
    for line in lines:
        for c in range(first, len(line)):
            key = _plain(line[c])
            if key is not None:
                out[key][c] += 1
    return out


def _split(pairs: dict[int, int], olds: int, news: int) -> tuple[Shift, dict[int, int]]:
    """What came and went, and then the change of order among those that stayed."""
    came = sorted(pairs.values())
    shift = Shift({i + 1: j + 1 for i, j in zip(sorted(pairs), came)}, olds, news)
    return shift, {shift.to[i + 1]: j + 1 for i, j in pairs.items() if shift.to[i + 1] != j + 1}


# --- rows in another order --------------------------------------------------------------------------------


def _swaps(before: list[Line], after: list[Line], fresh: list[int]) -> list[Swap]:
    """Rows that changed places, table by table: two of them can stand side by side, with an empty column between.
    A `fresh` column that is empty was put in the middle of a table."""
    size = max(len(before), len(after))
    before, after = [*before, *[()] * (size - len(before))], [*after, *[()] * (size - len(after))]
    changed = [r for r in range(size) if before[r] != after[r]]
    if len(changed) < 2:
        return []
    full = [c in fresh or any(k is not None for k in col) for c, col in enumerate(zip_longest(*before, *after), 1)]
    tables = [[c for c, _ in group] for used, group in groupby(enumerate(full), key=lambda pair: pair[1]) if used]
    out = []
    for cols in tables:
        part = slice(cols[0], cols[-1] + 1)
        old, new = [line[part] for line in before], [line[part] for line in after]
        old, new = [_cut(line) for line in old], [_cut(line) for line in new]
        places = [r for r in changed if old[r] != new[r]]
        pairs = _same_class(old, new, places, places)
        left = {r: _words(old[r]) for r in places if r not in pairs and old[r]}
        right = {r: _words(new[r]) for r in places if r not in pairs.values() and new[r]}
        for i, j in _alike(left, right):
            part_there, cells = _shared(left[i], right[j])
            if i != j and part_there >= 0.5 and cells > 1 and part_there > _shared(left[i], _words(new[i]))[0]:
                pairs[i] = j
        if not pairs:
            continue
        going = _columns_that_go(before, after, pairs, cols, fresh)
        olds, news = sorted(set(pairs.values()) - set(pairs)), sorted(set(pairs) - set(pairs.values()))
        order = {i + 1: j + 1 for i, j in {**pairs, **dict(zip(olds, news))}.items()}
        out.append(Swap(order, frozenset(c + 1 for c in going)))
    if len(out) == 1:
        rows, going = [r - 1 for r in out[0].to], out[0].columns or frozenset()
        stays = ((k, after[r][c : c + 1]) for r in rows for c, k in enumerate(before[r]) if k is not None and c + 1 not in going)
        if not any(there == (k,) for k, there in stays):
            out[0].columns = None
    return [swap for swap in out if swap.columns != frozenset()]


def _cut(line: Line) -> Line:
    end = len(line)
    while end and line[end - 1] is None:
        end -= 1
    return line[:end]


def _columns_that_go(before: list[Line], after: list[Line], pairs: dict[int, int], cols: list[int], fresh: list[int]) -> list[int]:
    """A cell beside a sorted table stays where it is, so ask each column. An empty one does as the one before it."""

    def cell(lines: list[Line], r: int, c: int) -> Any:
        return _plain(lines[r][c]) if c < len(lines[r]) else None

    out, last = [], True
    for c in cols:
        go = sum(cell(before, i, c) == cell(after, j, c) for i, j in pairs.items())
        stay = sum(cell(before, i, c) == cell(after, i, c) for i in pairs)
        last = go > stay if go != stay and c + 1 not in fresh else last
        if last:
            out.append(c)
    return out


# --- the whole sheet ------------------------------------------------------------------------------------


def find_moves(old: list[Line], new: list[Line], wide_new: int) -> Moves | None:
    """What happened to the rows and columns between the file and the page. None: nothing moved."""
    if old == new:
        return None
    wide_old = max(map(len, old), default=0)
    columns = _pair_columns(old, new, wide_old, wide_new)
    same = all(c == d for c, d in columns.items()) and len(columns) == wide_old == wide_new
    pick = [columns.get(c) for c in range(wide_old)]
    if same:
        olds, news = old, new
    else:
        olds = [_cut(tuple(k if pick[c] is not None else None for c, k in enumerate(line))) for line in old]
        news = [_cut(tuple(line[d] if d is not None and d < len(line) else None for d in pick)) for line in new]
    rows = _pair_rows(olds, news)
    # A last column that is empty because its only rows were taken out is still there.
    for c in count(max(columns, default=-1) + 1):
        if c >= wide_old or any(len(old[i]) > c and old[i][c] is not None for i in rows):
            break
        place = max(columns.values(), default=-1) + 1
        columns[c], wide_new = place, max(wide_new, place + 1)
    col_shift, col_order = _split(columns, wide_old, wide_new)
    row_shift, _ = _split(rows, len(old), len(new))
    moves = Moves(row_shift, col_shift, col_order)
    moved = moved_lines(old, moves, len(new), wide_new)
    moves.swaps = _swaps(moved, new, col_shift.fresh())
    return None if still(moves) else moves


def still(moves: Moves) -> bool:
    return moves.rows.still and moves.cols.still and not moves.col_order and not moves.swaps


def moved_lines(old: list[Line], moves: Moves, size: int, wide: int) -> list[Line]:
    """The old rows where the page has them now, before any change of their order."""
    out: list[Line] = [()] * max(size, 0)
    plain = moves.cols.still and not moves.col_order
    source = {} if plain else {moves.col(c): c - 1 for c in range(1, moves.cols.old + 1) if moves.col(c)}
    places = [source.get(c, -1) for c in range(1, wide + 1)]
    for i, line in enumerate(old, 1):
        row = moves.rows.at(i)
        if row and row <= size:
            out[row - 1] = line if plain else _cut(tuple(line[c] if 0 <= c < len(line) else None for c in places))
    return out
