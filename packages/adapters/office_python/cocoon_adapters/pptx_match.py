"""Finds in the new words of a slide the ones that were there: which point each one is, and where its words come from."""

from __future__ import annotations

import re
from collections import Counter
from difflib import SequenceMatcher

_TOKEN = re.compile(r"\n|\w+|[^\w\s]")
_MANY = 100_000  # comparing each point with each other one would take too long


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


# ───────── Where the words come from ─────────


Place = tuple[int, int]  # a column and a line of it
Run = tuple[int, int, int, int, int]  # an old line and a new one, the first token in each, how many


class _Line:
    """A line cut in words and marks. `free`: the ones that are not found yet. `beside`: the lines around it in its column."""

    def __init__(self, text: str) -> None:
        self.text, self.beside = text, []
        self.spans = [one.span() for one in _TOKEN.finditer(text)]
        self.tokens = _tokens(text)
        self.word = [token[0].isalnum() or token[0] == "_" for token in self.tokens]
        self.free = [True] * len(self.tokens)
        self.times = Counter(self.tokens)

    def words(self, start: int = 0, size: int | None = None) -> int:
        return sum(self.word[start:] if size is None else self.word[start : start + size])

    def at_edge(self, start: int, size: int) -> bool:
        """No free word before it, or none after it."""
        waiting = [free and word for free, word in zip(self.free, self.word)]
        return not any(waiting[:start]) or not any(waiting[start + size :])


def _lines(columns: list[list[str]]) -> list[_Line]:
    out = []
    for column in columns:
        lines = [_Line(text) for text in column]
        full = [len(out) + i for i, line in enumerate(lines) if line.tokens]
        out += lines
        for k, i in enumerate(full):
            out[i].beside = [*full[max(0, k - 1) : k], *full[k + 1 : k + 2]]
    return out


def _runs(olds: list[_Line], news: list[_Line]) -> list[Run]:
    """Every series of free words that an old line and a new one share, each as long as it can be."""
    places: dict[str, list[tuple[int, int]]] = {}
    for a, old in enumerate(olds):
        for i, token in enumerate(old.tokens):
            if old.free[i]:
                places.setdefault(token, []).append((a, i))
    wanted = Counter(token for new in news for token, free in zip(new.tokens, new.free) if free)
    if sum(times * len(places.get(token, ())) for token, times in wanted.items()) > _MANY:
        return []

    def same(a: int, b: int, i: int, j: int) -> bool:
        old, new = olds[a], news[b]
        return 0 <= i < len(old.tokens) and 0 <= j < len(new.tokens) and old.free[i] and new.free[j] and old.tokens[i] == new.tokens[j]

    out = []
    for b, new in enumerate(news):
        for j, token in enumerate(new.tokens):
            for a, i in places.get(token, ()) if new.free[j] else ():
                if same(a, b, i - 1, j - 1):
                    continue
                size = 1
                while same(a, b, i + size, j + size):
                    size += 1
                if new.words(j, size):
                    out.append((a, b, i, j, size))
    return out


Kept = list[dict[int, tuple[int, int]]]  # for each new line, its tokens that were there: the old line and the place in it


def _take(olds: list[_Line], news: list[_Line], kept: Kept, run: Run) -> None:
    a, b, i, j, size = run
    olds[a].free[i : i + size] = news[b].free[j : j + size] = [False] * size
    kept[b].update({j + k: (a, i + k) for k in range(size)})


def _word_by(lines: list[_Line], a: int, i: int, way: int) -> tuple[int, int] | None:
    """The word before (-1) or after (1) a place, in the line beside it when this one ends."""
    while True:
        i += way
        if not 0 <= i < len(lines[a].tokens):
            a = next((one for one in lines[a].beside if (one - a) * way > 0), -1)
            if a < 0:
                return None
            i = 0 if way > 0 else len(lines[a].tokens) - 1
        if lines[a].word[i]:
            return a, i


def _in_place(old: _Line, new: _Line) -> dict[int, int]:
    """The tokens of a line that are in order in what it is now. Nothing when it is another sentence, with a word or two in common."""
    out = {j + k: i + k for i, j, size in _same(old.tokens, new.tokens) for k in range(size)}
    both = len(old.tokens), len(new.tokens)
    return {} if len(out) < min(both) and len(out) * 6 < sum(both) else out


def _is_sure(olds: list[_Line], news: list[_Line], own: list[int | None], stays: list[dict[int, int]], kept: Kept, run: Run) -> bool:
    """Is it the same words, not only the same word by chance? Five say so. Fewer do when the line was cut, joined or turned round."""
    a, b, i, j, size = run
    old, new = olds[a], news[b]
    words = new.words(j, size)
    if words >= 5:
        return True
    once = any(old.word[k] and old.times[old.tokens[k]] == new.times[old.tokens[k]] == 1 for k in range(i, i + size))
    if a == own[b]:
        rest = [sum(free and word for free, word in zip(line.free, line.word)) for line in (old, new)]
        in_place = all(stays[b].get(j + k) == i + k for k in range(size))
        return in_place or bool(stays[b]) and (once or rest == [words, words])

    if words > 1 and once and words == new.words() and old.at_edge(i, size):
        return True  # cut off, then moved

    def lines_in(one: int) -> set[int | None]:
        return {line for line, _ in kept[one].values()} | ({own[one]} if stays[one] else set())

    if a not in lines_in(b).union(*map(lines_in, new.beside)) and not lines_in(b) & set(old.beside):
        return False
    if words > 1:
        most = 2 * words >= sum(free and word for free, word in zip(old.free, old.word))
        return old.at_edge(i, size) and (most or new.at_edge(j, size))
    # One word has to follow the one it followed, or come before the same one: the cut may be between them.
    for was, now in ((_word_by(olds, a, i, -1), _word_by(news, b, j, -1)), (_word_by(olds, a, i + size - 1, 1), _word_by(news, b, j + size - 1, 1))):
        if was and now and kept[now[0]].get(now[1]) == was:
            return True
    return False


def _paragraphs(olds: list[_Line], news: list[_Line], own: list[int | None], kept: Kept) -> list[int | None]:
    """The line that keeps each paragraph, once the words are known, is put in `own`. The answer: the line that a new one is a part of."""
    like: list[int | None] = [None] * len(news)
    given = [Counter(a for j, (a, _) in mine.items() if new.word[j]) for new, mine in zip(news, kept)]
    most = [next((a for a, times in one.most_common(1) if 2 * times >= new.words()), None) for new, one in zip(news, given)]
    for b, a in enumerate(most):
        if a is not None and not given[b][own[b]]:
            own[b] = None  # it stood for a line that it has no word of
    for b, (new, mine) in enumerate(zip(news, kept)):
        first = mine.get(new.word.index(True), (None, 0))[0] if given[b] else None
        if first is not None and first not in own and 2 * given[b][first] >= olds[first].words():
            own[b] = first  # two lines made one: the first says what it is
        elif own[b] is None and most[b] is not None:
            own[b], like[b] = (None, most[b]) if most[b] in own else (most[b], None)
    return like


def _letters(olds: list[_Line], new: _Line, kept: dict[int, tuple[int, int]]) -> list[tuple[int, int] | None]:
    """For each letter of a new line, the old line it was in and its place there."""
    out: list[tuple[int, int] | None] = [None] * len(new.text)
    for j, (a, i) in kept.items():
        (start, end), (was, stop) = new.spans[j], olds[a].spans[i]
        for k in range(end - start):
            out[start + k] = (a, was + (k if stop - was == end - start else 0))
    # The space between two words that stayed side by side stays too.
    for j in range(len(new.spans) + 1):
        before, after = kept.get(j - 1), kept.get(j)
        a, i = after or (before[0], before[1] + 1) if before or after else (0, -1)
        spans = olds[a].spans if olds else []
        if (before != (a, i - 1) if j else i != 0) or (not after and (j < len(new.spans) or i != len(spans))):
            continue
        start, end = new.spans[j - 1][1] if j else 0, new.spans[j][0] if after else len(new.text)
        was, stop = spans[i - 1][1] if i else 0, spans[i][0] if after else len(olds[a].text)
        if new.text[start:end] == olds[a].text[was:stop]:
            out[start:end] = [(a, place) for place in range(was, stop)]
    return out


def carry(olds: list[list[str]], news: list[list[str]], found: list[list[Place | None]]) -> tuple[list, list, list]:
    """Where the words of each new line come from: its own old line first, then the ones that were cut, joined or turned round.

    For each new line of each column: the line it was, else the line it is a part of, and for each letter the line it was in and its place there.
    """
    names = [(column, i) for column, lines in enumerate(olds) for i in range(len(lines))]
    number = {name: a for a, name in enumerate(names)}
    before, after = _lines(olds), _lines(news)
    own = [number[place] if place else None for lines in found for place in lines]
    kept: Kept = [{} for _ in after]
    stays = [_in_place(before[a], new) if a is not None else {} for new, a in zip(after, own)]

    def stay(least: int) -> None:
        """What is still free in its place, by series of so many words or more, or the whole line."""
        for b, (new, a) in enumerate(zip(after, own)):
            series: list[list[int]] = []
            for j, i in sorted(stays[b].items()):
                if not (new.free[j] and before[a].free[i]):
                    continue
                if series and series[-1][-1] == j - 1 and stays[b][j - 1] == i - 1:
                    series[-1].append(j)
                else:
                    series.append([j])
            for one in series:
                if new.words(one[0], len(one)) >= least or len(one) == len(new.tokens):
                    _take(before, after, kept, (a, b, stays[b][one[0]], one[0], len(one)))

    stay(3)
    more = True
    while more:
        more = False
        for run in sorted(_runs(before, after), key=lambda run: (-after[run[1]].words(run[3], run[4]), run[0] != own[run[1]])):
            a, b, i, j, size = run
            if all(before[a].free[i : i + size]) and all(after[b].free[j : j + size]) and _is_sure(before, after, own, stays, kept, run):
                _take(before, after, kept, run)
                more = True
    stay(0)
    like = _paragraphs(before, after, own, kept)
    letters = [_letters(before, new, mine) for new, mine in zip(after, kept)]

    def in_columns(flat: list) -> list[list]:
        rest = iter(flat)
        return [[next(rest) for _ in lines] for lines in news]

    def name(a: int | None) -> Place | None:
        return None if a is None else names[a]

    return in_columns([name(a) for a in own]), in_columns([name(a) for a in like]), in_columns([[one and (names[one[0]], one[1]) for one in line] for line in letters])
