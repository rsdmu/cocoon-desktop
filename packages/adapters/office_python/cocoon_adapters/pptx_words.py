"""Changes the words of a PowerPoint file and leaves on the words that stay what the person gave them."""

from __future__ import annotations

import re
from collections import Counter
from copy import deepcopy
from difflib import SequenceMatcher
from typing import Any

from pptx.oxml import parse_xml
from pptx.oxml.ns import nsdecls, qn

_RUN, _BREAK, _FIELD = qn("a:r"), qn("a:br"), qn("a:fld")
_LINKS = (qn("a:hlinkClick"), qn("a:hlinkMouseOver"))
_TOKEN = re.compile(r"\n|\w+|[^\w\s]")
_MANY = 100_000  # comparing each point with each other one would take too long


def words_of(paragraph: Any) -> str:
    """The words of a paragraph as the page has them: a line break is a line break."""
    return paragraph.text.replace("\v", "\n")


def _tokens(text: str) -> list[str]:
    return [token.casefold() for token in _TOKEN.findall(text)]


def _same(olds: list[str], news: list[str]) -> list[tuple[int, int, int]]:
    """What is equal and in order: the places in both and how many. First from both ends: of words said twice, the right one stays."""
    least = min(len(olds), len(news))
    head = next((i for i in range(least) if olds[i] != news[i]), least)
    tail = next((i for i in range(least - head) if olds[-1 - i] != news[-1 - i]), least - head)
    middle = SequenceMatcher(None, olds[head : len(olds) - tail], news[head : len(news) - tail], autojunk=False).get_matching_blocks()
    return [(0, 0, head), *((a + head, b + head, size) for a, b, size in middle), (len(olds) - tail, len(news) - tail, tail), (len(olds), len(news), 0)]


# ───────── Which line was which ─────────


Lines = dict[int, str]  # the lines of one column that are not matched yet, by their place


def _alike(olds: Lines, news: Lines, least: float) -> dict[int, int]:
    """The points that share most words, the best pairs first: `least` is the part of their words that is the same."""
    if len(olds) * len(news) > _MANY:
        return {}
    before, after = ([(i, Counter(re.findall(r"\w+", text.casefold()))) for i, text in side.items()] for side in (olds, news))
    scores = [
        (-part, abs(a - b), new, old)
        for a, (old, was) in enumerate(before)
        for b, (new, now) in enumerate(after)
        if (part := 2 * (was & now).total() / max(1, was.total() + now.total())) > least
    ]
    found: dict[int, int] = {}
    used: set[int] = set()
    for _, _, new, old in sorted(scores):
        if new not in found and old not in used:
            found[new] = old
            used.add(old)
    return found


def _in_turn(olds: range, news: range, free: Lines, missing: Lines, found: dict[int, int]) -> dict[int, int]:
    """Points with other words stand for the ones that were there, one after the other, between the same neighbours."""
    out: dict[int, int] = {}
    waiting: list[int] = []
    start = olds.start
    for new in [*news, None]:
        place = olds.stop if new is None else found.get(new)
        if place is None:
            waiting += [new] if new in missing else []
        elif new is None or place in olds:
            out.update(zip(waiting, [old for old in range(start, place) if old in free]))
            waiting, start = [], max(start, place)
    return out


def match(olds: list[list[str]], news: list[list[str]]) -> list[list[tuple[int, int] | None]]:
    """For each new line of each column, the column and the place of the line it was. Only the very same words go from one column to another."""
    blocks = [_same(old, new) for old, new in zip(olds, news)]
    found = [{b + k: (column, a + k) for a, b, size in same for k in range(size)} for column, same in enumerate(blocks)]
    taken = {place for lines in found for place in lines.values()}
    free = [{i: text for i, text in enumerate(old) if (column, i) not in taken and text.strip()} for column, old in enumerate(olds)]
    missing = [{j: text for j, text in enumerate(new) if j not in lines and text.strip()} for lines, new in zip(found, news)]

    def take(column: int, pairs: dict[int, tuple[int, int]]) -> None:
        for j, (own, i) in pairs.items():
            found[column][j] = (own, i)
            del missing[column][j], free[own][i]

    # The same words out of order, in their own column first.
    for others in (False, True):
        for column, lines in enumerate(missing):
            for j, text in list(lines.items()):
                columns = [one for one in range(len(olds)) if (one != column) == others]
                place = next(((one, i) for one in columns for i, old in free[one].items() if old == text), None)
                if place:
                    take(column, {j: place})
    for column, same in enumerate(blocks):
        def here(pairs: dict[int, int]) -> None:
            take(column, {j: (column, i) for j, i in pairs.items()})

        ends = [(0, 0), *((a + size, b + size) for a, b, size in same)]
        gaps = [(range(a, next_a), range(b, next_b)) for (a, b), (next_a, next_b, _) in zip(ends, same)]
        # Half of the words, wherever it stands; then any word, between the same neighbours.
        here(_alike(free[column], missing[column], 0.49))
        for old, new in gaps:
            here(_alike({i: t for i, t in free[column].items() if i in old}, {j: t for j, t in missing[column].items() if j in new}, 0))
        for old, new in gaps:
            own = {j: i for j, (one, i) in found[column].items() if one == column}
            here(_in_turn(old, new, free[column], missing[column], own))
    return [[lines.get(j) for j in range(len(new))] for lines, new in zip(found, news)]


# ───────── The words of one paragraph ─────────


def _link(owner: Any) -> tuple[str, ...] | None:
    links = [one for one in owner.iter(*_LINKS)]
    return tuple(f"{one.tag} {one.get(qn('r:id'))} {one.get('action')}" for one in links) or None


def _usual(p: Any) -> Any:
    """What has the look of most of the letters, links last. An empty paragraph keeps the look of its end."""
    owners = [one for one in p if one.tag in (_RUN, _FIELD)]
    return max(owners, key=lambda one: (_link(one) is None, len(one.text)), default=p.find(qn("a:endParaRPr")))


def _look(owner: Any, linked: bool) -> Any:
    """The letters of a run, for another one; None when they have nothing of their own."""
    if owner is None:
        return None
    own = owner if owner.tag == qn("a:endParaRPr") else owner.find(qn("a:rPr"))
    if own is None:
        return None
    look = parse_xml(f"<a:rPr {nsdecls('a', 'r')}/>")
    look.attrib.update(own.attrib)
    look.extend(deepcopy(one) for one in own if linked or one.tag not in _LINKS)
    return look


def _origins(old: str, new: str) -> list[int | None]:
    """For each letter of the new words, the place it had in the old ones."""
    olds, news = list(_TOKEN.finditer(old)), list(_TOKEN.finditer(new))
    kept = {b + k: a + k for a, b, size in _same(_tokens(old), _tokens(new)) for k in range(size)}
    if len(kept) < min(len(olds), len(news)) and len(kept) * 6 < len(olds) + len(news):
        kept = {}  # another sentence, with a word or two in common
    out: list[int | None] = [None] * len(new)
    for j, i in kept.items():
        (start, end), (was, stop) = news[j].span(), olds[i].span()
        for k in range(end - start):
            out[start + k] = was + (k if stop - was == end - start else 0)
    # The space between two words that stayed side by side stays too.
    kept |= {-1: -1, len(news): len(olds)}
    for j in range(len(news) + 1):
        i = kept.get(j)
        if i is None or kept.get(j - 1) != i - 1:
            continue
        start, end = news[j - 1].end() if j else 0, news[j].start() if j < len(news) else len(new)
        was, stop = olds[i - 1].end() if i else 0, olds[i].start() if i < len(olds) else len(old)
        if new[start:end] == old[was:stop]:
            out[start:end] = range(was, stop)
    return out


def _looks(new: str, origins: list[int | None], owners: list[Any], usual: Any) -> list[tuple[Any, bool]]:
    """For each letter, the piece whose look it has, and whether it stays that piece, link included."""
    placed = [None if o is None else owners[o] for o in origins]
    # At the start of the text or of a line that stayed, the word before is the first one that was there.
    before = owners[0] if any(one is not None for one in placed) and owners[0].tag != _BREAK else usual
    out = []
    for letter, owner, origin in zip(new, placed, origins):
        out.append((before, False) if owner is None else (owner, True))
        if letter == "\n" and owner is not None:
            before = next((one for one in owners[origin + 1 : origin + 2] if one.tag != _BREAK), before)
        elif owner is not None and not letter.isspace():
            before = owner
    # A comma does not hold a link whose words are gone.
    said = {_link(owner) for owner, letter in ((owners[o], new[j]) for j, o in enumerate(origins) if o is not None) if letter.isalnum()}
    return [(owner, stays and (_link(owner) in said or not any(c.isalnum() for c in owner.text or ""))) if owner is not None and _link(owner) else (owner, stays) for owner, stays in out]


def write_words(p: Any, new: str) -> None:
    """Gives a paragraph its new words. A new word looks like the one before it, and never takes its link."""
    new = new.replace("\v", "\n")
    old, owners, others = "", [], []
    for one in p:
        if one.tag in (_RUN, _FIELD, _BREAK):
            text = "\n" if one.tag == _BREAK else one.text.replace("\v", "\n")
            old += text
            owners += [one] * len(text)
        elif one.tag not in (qn("a:pPr"), qn("a:endParaRPr")):
            others.append((len(old), one))  # an equation, for example
    if old == new:
        return
    usual, origins = _usual(p), _origins(old, new)
    looks = _looks(new, origins, owners, usual)
    for one in [one for one in p if one.tag not in (qn("a:pPr"), qn("a:endParaRPr"))]:
        p.remove(one)

    def put(one: Any) -> None:
        p.insert_element_before(one, "a:endParaRPr")

    def piece(tag: str, owner: Any, linked: bool, text: str) -> None:
        made = parse_xml(f"<a:{tag} {nsdecls('a')}/>") if tag == "br" else parse_xml(f"<a:r {nsdecls('a')}><a:t/></a:r>")
        look = _look(owner, linked)
        if look is not None:
            made.insert(0, look)
        if tag == "r":
            made.text = text
        put(made)

    start = 0
    while start < len(new):
        origin, (owner, stays) = origins[start], looks[start]
        while others and origin is not None and others[0][0] <= origin:
            put(others.pop(0)[1])
        end = start + 1
        if new[start] == "\n":
            piece("br", owner, False, "") if origin is None or owner.tag != _BREAK else put(deepcopy(owner))
        else:
            special = owner is not None and (owner.tag == _FIELD or _link(owner) is not None)
            while (
                end < len(new) and new[end] != "\n" and looks[end][0] is owner and (looks[end][1] == stays or not special)
                and not (others and origins[end] is not None and others[0][0] <= origins[end])
            ):
                end += 1
            # A date or a number of the slide stays one only when it is whole.
            whole = owner is not None and owner.tag == _FIELD and stays and new[start:end] == owner.text
            put(deepcopy(owner)) if whole else piece("r", owner, stays, new[start:end])
        start = end
    for _, one in others:
        put(one)
    if not new:
        piece("r", usual, False, "")


def _fresh(p: Any) -> Any:
    """An empty paragraph like this one: its level, its bullet and its usual letters."""
    made = deepcopy(p)
    write_words(made, "")
    for one in [one for one in made if one.tag not in (qn("a:pPr"), qn("a:endParaRPr"), _RUN)]:
        made.remove(one)
    return made


# ───────── Boxes ─────────


def _in_order(places: list[int | None]) -> list[int]:
    """The box of each line, so that the boxes read in their order: as few lines as possible leave theirs."""
    best: list[list[int]] = []  # best[j]: the longest rising row of lines that ends with j
    for j, place in enumerate(places):
        before = [best[i] for i in range(j) if place is not None and best[i] and places[i] <= place]
        best.append([] if place is None else [*max(before, key=len, default=[]), j])
    rising = set(max(best, key=len, default=[]))
    out, box = [], next((places[j] for j in sorted(rising)), 0)
    for j, place in enumerate(places):
        box = place if j in rising else box
        out.append(box)
    return out


def _fill(body: Any, first: Any, lines: list[tuple[str, Any]]) -> None:
    """The paragraphs of a box, each with its words; a new one is like the one above it, else like the one under it."""
    like = next((p for _, p in lines if p is not None), first)
    for line, p in lines or [("", None)]:
        if p is None:
            p = _fresh(like)
        body.append(p)
        write_words(p, line)
        like = p if line.strip() else like


def set_columns(columns: list[tuple[list[Any], list[str]]]) -> None:
    """The boxes of each column and its new lines. A line is found again by its words, with its level, its bullet and its links."""
    frames = [[box.text_frame for box in boxes] for boxes, _ in columns]
    olds = [[(at, p._p, words_of(p)) for at, frame in enumerate(boxes) for p in frame.paragraphs] for boxes in frames]
    found = match([[text for _, _, text in old] for old in olds], [lines for _, lines in columns])
    plans = []
    for column, (boxes, (_, lines)) in enumerate(zip(frames, columns)):
        places = [olds[column][place[1]][0] if place and place[0] == column else None for place in found[column]]
        places = _in_order(places) if len(boxes) > 1 else [0] * len(lines)
        for at, frame in enumerate(boxes):
            own = [p for p in frame.paragraphs]
            first = next((p for p in own if p.text.strip()), own[0])._p
            mine = [(line, olds[place[0]][place[1]][1] if place else None) for line, place, box in zip(lines, found[column], places) if box == at]
            plans.append((frame._txBody, first, mine))
    for body, _, _ in plans:
        for p in body.findall(qn("a:p")):
            body.remove(p)
    for plan in plans:
        _fill(*plan)


def set_words(shape: Any, text: str) -> None:
    """The words of a title, a cell or the notes, where a new line is a paragraph or a line break: what was one stays one."""
    lines = text.split("\n")
    pieces = [(at, piece) for at, p in enumerate(shape.text_frame.paragraphs) for piece in words_of(p).split("\n")]
    found = match([[piece for _, piece in pieces]], [lines])[0]
    owner = [pieces[place[1]][0] if place else None for place in found]
    joined: list[str] = []
    last = None
    for j, line in enumerate(lines):
        # A line put in between two lines of one paragraph is of that paragraph.
        own = owner[j] if owner[j] is not None else next((o for o in owner[j:] if o is not None), None)
        if own is not None and own == last:
            joined[-1] += "\n" + line
        else:
            joined.append(line)
            last = owner[j]
    set_columns([([shape], joined)])


# ───────── Tables ─────────


def _mended(tbl: Any) -> None:
    """Cells merged from one row to the next hold together only when these rows still follow each other."""
    for column in range(len(tbl.tr_lst[0].tc_lst)):
        first, high = None, 0
        for tr in [*tbl.tr_lst, None]:
            cell = tr.tc_lst[column] if tr is not None else None
            if cell is not None and cell.get("vMerge") and first is not None:
                high += 1
                continue
            if first is not None:
                first.attrib.pop("rowSpan")
                if high > 1:
                    first.set("rowSpan", str(high))
            if cell is not None:
                cell.attrib.pop("vMerge", None)
                first, high = (cell, 1) if cell.get("rowSpan") else (None, 0)


def set_rows(table: Any, rows: list[list[str]]) -> None:
    """The rows of a table that keeps its columns. Under its headings, a row is found again by its words."""
    tbl = table._tbl
    olds = list(tbl.tr_lst)
    texts = ["\n".join(cell_words(cell) for cell in row.cells) for row in table.rows]
    found = match([texts[1:]], [["\n".join(row) for row in rows[1:]]])[0]
    order = [olds[0], *(olds[1 + place[1]] if place else None for place in found)]
    like = next((tr for tr in order[1:] if tr is not None), olds[-1])
    for tr in olds:
        tbl.remove(tr)
    for tr in order:
        if tr is None:
            tr = deepcopy(like)
            for extra in tr.findall(qn("a:extLst")):  # it holds the name of the row it was made from
                tr.remove(extra)
            for cell in tr.tc_lst:
                for merged in ("rowSpan", "gridSpan", "hMerge", "vMerge"):
                    cell.attrib.pop(merged, None)
                body = cell.get_or_add_txBody()
                first = _fresh(body.find(qn("a:p")))
                for p in body.findall(qn("a:p")):
                    body.remove(p)
                body.append(first)
        tbl.append(tr)
        like = tr if len(tbl.tr_lst) > 1 else like
    _mended(tbl)
    for row, values in zip(table.rows, rows):
        for at, cell in enumerate(row.cells):
            value = values[at] if at < len(values) else ""
            if cell_words(cell) != value:
                set_words(cell, value)


def cell_words(cell: Any) -> str:
    return words_of(cell).strip()
