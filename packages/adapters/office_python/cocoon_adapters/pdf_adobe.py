"""What Adobe's programs add to a form: a second copy of its fields (XFA), and a right to change it, sealed on the file as it was."""

from __future__ import annotations

import re
from pathlib import Path

END = re.compile(rb"trailer\s*<<.*?/Root (\d+) \d+ R.*?startxref\s+(\d+)\s+%%EOF\s*$", re.S)
PART = re.compile(rb"\s*(\d+) (\d+)\s*?\r?\n(?=\d{10} \d{5} [nf])")
FORM = re.compile(rb"/AcroForm (\d+) \d+ R")
COPY = re.compile(rb"/XFA\b")
RIGHTS = re.compile(rb"/Perms\b")
# The words of an array between ( ) or < > are names of its parts; « 12 0 R » is where a part is.
PLACES = re.compile(rb"\((?:\\.|[^\\()])*\)|<[0-9A-Fa-f\s]*>|(\d+) \d+ R|([\[\]/>])", re.S)
STREAM = re.compile(rb"(.*?/Length (\d+)\b(?! \d+ R).*?)stream\r?\n", re.S)
AFTER = re.compile(rb"\r?\n?endstream")
ENTRY = 20


class NotFound(ValueError):
    """The file is not built as PDFium builds it."""


def _object(data: bytes, table: int, number: int) -> tuple[int, int]:
    """Where an object starts and ends, by the table at the end of the file."""
    at = table + len(b"xref")
    while part := PART.match(data, at):
        first, count = int(part[1]), int(part[2])
        if first <= number < first + count:
            start = int(data[part.end() + ENTRY * (number - first) :][:10])
            if not data.startswith(b"%d 0 obj" % number, start):
                break
            return start, data.index(b"endobj", start)
        at = part.end() + ENTRY * count
    raise NotFound


def _parts(data: bytes, table: int, value: bytes) -> list[int]:
    """The objects that a value names: one stream, or an array of them, which can be an object itself."""
    found: list[int] = []
    inside = False
    for piece in PLACES.finditer(value):
        if piece[2] == b"[" and not inside and not found:
            inside = True
        elif piece[2]:
            break  # The end of the array, or the next key.
        elif piece[1]:
            found.append(int(piece[1]))
            if not inside:
                break
    if inside or not found:
        return found
    start, stop = _object(data, table, found[0])
    held = data[start:stop].split(b"obj", 1)[1].lstrip()
    return _parts(data, table, held) if held.startswith(b"[") else found


def _blank(data: bytes, table: int, number: int, changed: bytearray) -> None:
    """Spaces in the place of what the stream held. It says no more how it was packed, so it is read as spaces."""
    start, _stop = _object(data, table, number)
    head = STREAM.match(data, start, start + 4096)
    if not head or not AFTER.match(data, head.end() + int(head[2])):
        return
    changed[head.end() : head.end() + int(head[2])] = b" " * int(head[2])
    for name in re.finditer(rb"/(Filter|DecodeParms)\b", head[1]):
        changed[start + name.start(1)] = name[1][:1].lower()[0]


def fields_only(path: Path) -> None:
    """Leave the fields alone in a form that PDFium has just written.

    Adobe's reader shows the second copy when there is one: it would show the answers from before. Two names in the
    file are changed for others of the same length, that no program reads, and the copy itself is made blank: every
    place given in the file stays right, and a protected file stays protected.
    """
    data = path.read_bytes()
    end = END.search(data, max(0, len(data) - 4096))
    if not end:
        raise NotFound
    table = int(end[2])
    start, stop = _object(data, table, int(end[1]))
    changed = bytearray(data)
    if rights := RIGHTS.search(data, start, stop):
        changed[rights.start() : rights.end()] = b"/perms"
    if form := FORM.search(data, start, stop):
        start, stop = _object(data, table, int(form[1]))
    if copy := COPY.search(data, start, stop):
        changed[copy.start() : copy.end()] = b"/xfa"
        for number in _parts(data, table, data[copy.end() : stop]):
            _blank(data, table, number, changed)
    if changed != data:
        path.write_bytes(changed)
