"""The second copy of the answers that Adobe's programs add is not in the file any more, whatever way it is named."""

from __future__ import annotations

import zlib
from pathlib import Path

from cocoon_adapters.pdf_adobe import fields_only


def test_the_second_copy_is_made_blank_wherever_its_parts_are_named(tmp_path: Path) -> None:
    def written(value: bytes, more: bytes = b"") -> bytes:
        parts = [b"<</AcroForm 2 0 R>>", b"<</Fields []/XFA " + value + b"/DR <</F 5 0 R>>>>", stream(b"answers"), stream(b"template"), stream(b"a font"), more or b"null"]
        data, places = b"%PDF-1.7\n", []
        for number, part in enumerate(parts, 1):
            places.append(len(data))
            data += b"%d 0 obj\r\n%s\r\nendobj\r\n" % (number, part)
        table = len(data)
        data += b"xref\r\n0 %d\r\n0000000000 65535 f\r\n" % (len(parts) + 1) + b"".join(b"%010d 00000 n\r\n" % at for at in places)
        (tmp_path / "x.pdf").write_bytes(data + b"trailer\r\n<</Root 1 0 R/Size 7>>\r\nstartxref\r\n%d\r\n%%%%EOF\r\n" % table)
        fields_only(tmp_path / "x.pdf")
        out = (tmp_path / "x.pdf").read_bytes()
        assert len(out) == len(data) + len(b"trailer\r\n<</Root 1 0 R/Size 7>>\r\nstartxref\r\n%d\r\n%%%%EOF\r\n" % table) and b"/XFA" not in out
        return out

    def stream(words: bytes) -> bytes:
        packed = zlib.compress(words)
        return b"<</Filter/FlateDecode/Length %d>>stream\r\n%s\r\nendstream" % (len(packed), packed)

    for value, more in [(b"[(datasets [5 0 R] \\) )3 0 R <74656d>4 0 R]", b""), (b"6 0 R", b"[(datasets)3 0 R(template)4 0 R]")]:
        out = written(value, more)
        assert zlib.compress(b"answers") not in out and zlib.compress(b"template") not in out and zlib.compress(b"a font") in out
        assert out.count(b"/filter/FlateDecode") == 2
    out = written(b"3 0 R")
    assert zlib.compress(b"answers") not in out and zlib.compress(b"template") in out
