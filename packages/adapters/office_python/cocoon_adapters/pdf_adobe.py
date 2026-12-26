"""What Adobe's programs add to a form: a second copy of its fields (XFA), and a right to change it, sealed on the file as it was."""

from __future__ import annotations

import re
from pathlib import Path

END = re.compile(rb"trailer\s*<<.*?/Root (\d+) \d+ R.*?startxref\s+(\d+)\s+%%EOF\s*$", re.S)
PART = re.compile(rb"\s*(\d+) (\d+)\s*?\r?\n(?=\d{10} \d{5} [nf])")
FORM = re.compile(rb"/AcroForm (\d+) \d+ R")
COPY = re.compile(rb"/XFA\b")
RIGHTS = re.compile(rb"/Perms\b")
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


def fields_only(path: Path) -> None:
    """Leave the fields alone in a form that PDFium has just written.

    Adobe's reader shows the second copy when there is one: it would show the answers from before. Two names in the
    file are changed for others of the same length, that no program reads: every place given in the file stays right,
    and a protected file stays protected.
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
    if changed != data:
        path.write_bytes(changed)
