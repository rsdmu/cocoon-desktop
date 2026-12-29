"""Changes the words of a PowerPoint file and leaves on the words that stay what the person gave them."""

from __future__ import annotations

from copy import deepcopy
from typing import Any, NamedTuple

from pptx.oxml import parse_xml
from pptx.oxml.ns import nsdecls, qn

from cocoon_adapters.pptx_match import Place, carry, match

_RUN, _BREAK, _FIELD = qn("a:r"), qn("a:br"), qn("a:fld")
_LINKS = (qn("a:hlinkClick"), qn("a:hlinkMouseOver"))


def words_of(paragraph: Any) -> str:
    """The words of a paragraph as the page has them: a line break is a line break."""
    return paragraph.text.replace("\v", "\n")


# ───────── The words of one paragraph ─────────


class _Old(NamedTuple):
    """A paragraph as it was: its words, and for each letter the piece that holds it. `others`: an equation, for example, and its place."""

    p: Any
    text: str
    owners: list[Any]
    others: list[tuple[int, Any]]


def _read(p: Any) -> _Old:
    text, owners, others = "", [], []
    for one in p:
        if one.tag in (_RUN, _FIELD, _BREAK):
            piece = "\n" if one.tag == _BREAK else one.text.replace("\v", "\n")
            text += piece
            owners += [one] * len(piece)
        elif one.tag not in (qn("a:pPr"), qn("a:endParaRPr")):
            others.append((len(text), one))
    return _Old(p, text, owners, others)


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


Origins = list[tuple[_Old, int] | None]  # for each letter, the paragraph it was in and its place there


def _looks(old: _Old, new: str, origins: Origins, usual: Any) -> list[tuple[Any, bool]]:
    """For each letter, the piece whose look it has, and whether it stays that piece, link included."""
    placed = [None if origin is None else origin[0].owners[origin[1]] for origin in origins]
    # At the start of the text or of a line that stayed, the word before is the first one that was there.
    before = old.owners[0] if old.owners and any(one is not None for one in placed) and old.owners[0].tag != _BREAK else usual
    out = []
    for letter, owner, origin in zip(new, placed, origins):
        out.append((before, False) if owner is None else (owner, True))
        if letter == "\n" and owner is not None:
            before = next((one for one in origin[0].owners[origin[1] + 1 : origin[1] + 2] if one.tag != _BREAK), before)
        elif owner is not None and not letter.isspace():
            before = owner
    # A comma does not hold a link whose words are gone.
    said = {_link(owner) for owner, letter in zip(placed, new) if owner is not None and letter.isalnum()}
    return [(owner, stays and (_link(owner) in said or not any(c.isalnum() for c in owner.text or ""))) if owner is not None and _link(owner) else (owner, stays) for owner, stays in out]


def _write(old: _Old, new: str, origins: Origins, joined: list[_Old]) -> None:
    """Gives a paragraph its new words. A new word looks like the one before it, and never takes its link. `joined`: the paragraphs that end in this one."""
    if old.text == new:
        return
    p, others = old.p, [(one, at, other) for one in (old, *joined) for at, other in one.others]
    usual = _usual(p)
    looks = _looks(old, new, origins, usual)
    for one in [one for one in p if one.tag not in (qn("a:pPr"), qn("a:endParaRPr"))]:
        p.remove(one)

    def due(k: int) -> int | None:
        """The equation that stood before this letter, and is not there yet."""
        one, place = origins[k] or (None, 0)
        return next((n for n, (was, at, _) in enumerate(others) if was is one and at <= place), None)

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
        owner, stays = looks[start]
        while (n := due(start)) is not None:
            put(others.pop(n)[2])
        end = start + 1
        if new[start] == "\n":
            piece("br", owner, False, "") if origins[start] is None or owner.tag != _BREAK else put(deepcopy(owner))
        else:
            special = owner is not None and (owner.tag == _FIELD or _link(owner) is not None)
            while (
                end < len(new) and new[end] != "\n" and looks[end][0] is owner and (looks[end][1] == stays or not special)
                and due(end) is None
            ):
                end += 1
            # A date or a number of the slide stays one only when it is whole.
            whole = owner is not None and owner.tag == _FIELD and stays and new[start:end] == owner.text
            put(deepcopy(owner)) if whole else piece("r", owner, stays, new[start:end])
        start = end
    for *_, one in others:
        put(one)
    if not new:
        piece("r", usual, False, "")


def _fresh(p: Any) -> Any:
    """An empty paragraph like this one: its level, its bullet and its usual letters."""
    made = deepcopy(p)
    _write(_read(made), "", [], [])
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


def _fill(body: Any, first: Any, lines: list[tuple[str, _Old | None, Origins, list[_Old]]]) -> None:
    """The paragraphs of a box, each with its words; a new one is like the one above it, else like the one under it."""
    like = next((old.p for _, old, *_ in lines if old), first)
    for line, old, origins, joined in lines or [("", None, [], [])]:
        old = old or _read(_fresh(like))
        body.append(old.p)
        _write(old, line, origins, joined)
        like = old.p if line.strip() else like


def set_columns(columns: list[tuple[list[Any], list[str]]]) -> None:
    """The boxes of each column and its new lines. A line is found again by its words, with its level, its bullet and its links."""
    frames = [[box.text_frame for box in boxes] for boxes, _ in columns]
    olds = [[(at, _read(p._p)) for at, frame in enumerate(boxes) for p in frame.paragraphs] for boxes in frames]
    news = [[line.replace("\v", "\n") for line in lines] for _, lines in columns]
    texts = [[old.text for _, old in column] for column in olds]
    found, like, origins = carry(texts, news, match(texts, news))

    def old_of(place: Place | None) -> _Old | None:
        return olds[place[0]][place[1]][1] if place else None

    left = {(column, i) for column, lines in enumerate(texts) for i in range(len(lines))}.difference(*found)
    plans = []
    for column, (boxes, lines) in enumerate(zip(frames, news)):
        places = [olds[column][place[1]][0] if place and place[0] == column else None for place in found[column]]
        places = _in_order(places) if len(boxes) > 1 else [0] * len(lines)
        ready = []
        for line, own, other, letters in zip(lines, found[column], like[column], origins[column]):
            old = old_of(own) or (_read(_fresh(old_of(other).p)) if other else None)
            joined = sorted(left & {one[0] for one in letters if one})
            left.difference_update(joined)
            ready.append((line, old, [(old_of(one[0]), one[1]) if one else None for one in letters], [old_of(place) for place in joined]))
        for at, frame in enumerate(boxes):
            own = [p for p in frame.paragraphs]
            first = next((p for p in own if p.text.strip()), own[0])._p
            plans.append((frame._txBody, first, [one for one, box in zip(ready, places) if box == at]))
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
