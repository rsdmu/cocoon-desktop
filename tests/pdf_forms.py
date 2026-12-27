"""Make small real PDF forms for the tests: texts and fields placed in points from the top left of the page as displayed."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, BooleanObject, DictionaryObject, FloatObject, NameObject, NumberObject, StreamObject, TextStringObject

WIDTH, HEIGHT = 612, 792
READ_ONLY, SEVERAL_LINES, PASSWORD, COMB, RADIO, LIST = 1, 1 << 12, 1 << 13, 1 << 24, 1 << 15 | 1 << 14, 1 << 17


def _pdf(value: Any) -> Any:
    if isinstance(value, dict):
        return DictionaryObject({NameObject(f"/{key}"): _pdf(one) for key, one in value.items()})
    if isinstance(value, (list, tuple)):
        return ArrayObject([_pdf(one) for one in value])
    if isinstance(value, bool):
        return BooleanObject(value)
    if not isinstance(value, (int, float, str)):
        return value
    if isinstance(value, int):
        return NumberObject(value)
    if isinstance(value, float):
        return FloatObject(value)
    return NameObject(value) if value.startswith("/") else TextStringObject(value)


class FormMaker:
    def __init__(self, rotation: int = 0) -> None:
        self.rotation = rotation
        self.writer = PdfWriter()
        self.font = self.writer._add_object(_pdf({"Type": "/Font", "Subtype": "/Type1", "BaseFont": "/Helvetica", "Encoding": "/WinAnsiEncoding"}))
        self.fields: list[Any] = []
        self.more: dict[str, Any] = {}
        self.root: dict[str, Any] = {}
        self.page()

    def page(self) -> "FormMaker":
        turned = self.rotation in (90, 270)
        self.sheet = self.writer.add_blank_page(*((HEIGHT, WIDTH) if turned else (WIDTH, HEIGHT)))
        self.sheet[NameObject("/Resources")] = _pdf({"Font": {"Helv": self.font}})
        self.sheet[NameObject("/Annots")] = ArrayObject()
        if self.rotation:
            self.sheet[NameObject("/Rotate")] = NumberObject(self.rotation)
        self.contents = StreamObject()
        self.contents._data = b""
        self.sheet[NameObject("/Contents")] = self.writer._add_object(self.contents)
        return self

    def _point(self, x: float, y: float) -> tuple[float, float]:
        return {0: (x, HEIGHT - y), 90: (y, x), 180: (WIDTH - x, y), 270: (HEIGHT - y, WIDTH - x)}[self.rotation]

    def say(self, x: float, y: float, text: str, size: float = 11, sideways: bool = False) -> "FormMaker":
        """`y` is the line the letters stand on."""
        turn = {0: "1 0 0 1", 90: "0 1 -1 0", 180: "-1 0 0 -1", 270: "0 -1 1 0"}[(self.rotation + 90 * sideways) % 360]
        left, bottom = self._point(x, y)
        escaped = text.replace("\\", r"\\").replace("(", r"\(").replace(")", r"\)")
        self.contents._data += f"BT /Helv {size} Tf {turn} {left} {bottom} Tm ({escaped}) Tj ET\n".encode("cp1252")
        return self

    def draw(self, x: float, y: float, width: float, height: float, grey: float | None = None) -> "FormMaker":
        """The outline of a box, or a box filled with a grey: 0 is black, 1 is white. Without a height, a line."""
        (x0, y0), (x1, y1) = self._point(x, y), self._point(x + width, y + height)
        # At half its size, and shown twice as large.
        box = " ".join(str(v / 2) for v in (min(x0, x1), min(y0, y1), abs(x1 - x0), abs(y1 - y0)))
        self.contents._data += f"q 2 0 0 2 0 0 cm 0.25 w {box} re S Q\n".encode() if grey is None else f"q 2 0 0 2 0 0 cm {grey} g {box} re f Q\n".encode()
        return self

    def _widget(self, box: tuple[float, float, float, float], entries: dict[str, Any], top: bool = True) -> Any:
        x, y, width, height = box
        (x0, y0), (x1, y1) = self._point(x, y), self._point(x + width, y + height)
        rect = [float(v) for v in (min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1))]
        look = {"MK": {"R": self.rotation}} if self.rotation else {}
        made = self.writer._add_object(_pdf({"Type": "/Annot", "Subtype": "/Widget", "F": 4, "Rect": rect, "P": self.sheet.indirect_reference, **look, **entries}))
        self.sheet["/Annots"].append(made)
        if top:
            self.fields.append(made)
        return made

    def _drawn(self, marks: str, width: float = 12, height: float = 12) -> Any:
        stream = StreamObject()
        stream._data = marks.encode()
        stream.update(_pdf({"Type": "/XObject", "Subtype": "/Form", "BBox": [0, 0, width, height]}))
        return self.writer._add_object(stream)

    def _states(self, on: str) -> dict[str, Any]:
        return {"AS": "/Off", "AP": {"N": {on: self._drawn("0 0 12 12 re f"), "Off": self._drawn("")}}}

    def text(self, name: str, x: float, y: float, width: float = 200, height: float = 18, *, tip: str = "", flags: int = 0, most: int = 0, value: str = "", drawn: str = "", hidden: bool = False, size: int = 0) -> "FormMaker":
        more = {**({"TU": tip} if tip else {}), **({"MaxLen": most} if most else {}), **({"V": value} if value else {}), **({"F": 2} if hidden else {})}
        if drawn:
            look = self._drawn(f"BT /Helv 11 Tf 2 5 Td ({drawn}) Tj ET", width, height)
            look.get_object().update(_pdf({"Resources": {"Font": {"Helv": self.font}}}))
            more["AP"] = {"N": look}
        self._widget((x, y, width, height), {"FT": "/Tx", "T": name, "Ff": flags, "DA": f" /Helv {size} Tf 0 g", **more})
        return self

    def grouped(self, name: str, x: float, y: float, most: int, width: float = 200) -> "FormMaker":
        """A field whose name and length are said by its group, as Word's forms do."""
        parent = self.writer._add_object(_pdf({"FT": "/Tx", "T": name, "MaxLen": most, "Kids": []}))
        parent.get_object()["/Kids"].append(self._widget((x, y, width, 18), {"Parent": parent, "DA": " /Helv 11 Tf 0 g"}, top=False))
        self.fields.append(parent)
        return self

    def adobe(self, whole: bool = False) -> "FormMaker":
        """The second copy of the fields, and the right to change the form; `whole`: with nothing else to show."""
        self.more = {"XFA": ["preamble", self._drawn("<xdp>/XFA [1 0 R]</xdp>"), "template", self._drawn("<template/>")]}
        rights = _pdf({"Type": "/Sig", "Filter": "/Adobe.PPKLite", "ByteRange": [0, 1, 2, 3], "Contents": "sealed"})
        self.root = {"Perms": {"UR3": self.writer._add_object(rights)}, **({"NeedsRendering": True} if whole else {})}
        return self

    def check(self, name: str, x: float, y: float, *, tip: str = "") -> "FormMaker":
        self._widget((x, y, 12, 12), {"FT": "/Btn", "T": name, "V": "/Off", **({"TU": tip} if tip else {}), **self._states("Yes")})
        return self

    def radio(self, name: str, places: dict[str, tuple[float, float]]) -> "FormMaker":
        group = _pdf({"FT": "/Btn", "T": name, "Ff": RADIO, "V": "/Off", "Kids": []})
        parent = self.writer._add_object(group)
        for state, (x, y) in places.items():
            group["/Kids"].append(self._widget((x, y, 12, 12), {"Parent": parent, **self._states(state)}, top=False))
        self.fields.append(parent)
        return self

    def choice(self, name: str, x: float, y: float, options: list[tuple[str, str]], width: float = 120) -> "FormMaker":
        self._widget((x, y, width, 18), {"FT": "/Ch", "T": name, "Ff": LIST, "DA": " /Helv 11 Tf 0 g", "Opt": [list(one) for one in options]})
        return self

    def signature(self, name: str, x: float, y: float, *, signed: bool = False) -> "FormMaker":
        seal = {"V": self.writer._add_object(_pdf({"Type": "/Sig", "Filter": "/Adobe.PPKLite", "ByteRange": [0, 1, 2, 3], "Contents": "sealed"}))} if signed else {}
        self._widget((x, y, 200, 30), {"FT": "/Sig", "T": name, **seal})
        return self

    def save(self, path: Path, password: str = "", permissions: int | None = None) -> Path:
        form = {"Fields": self.fields, "DR": {"Font": {"Helv": self.font}}, "DA": " /Helv 0 Tf 0 g", **self.more}
        self.writer._root_object[NameObject("/AcroForm")] = self.writer._add_object(_pdf(form))
        self.writer._root_object.update(_pdf(self.root))
        if password:
            self.writer.encrypt("", password, permissions_flag=permissions)
        self.writer.write(str(path))
        return path


def kept(path: Path) -> dict[str, Any]:
    """The value of each field, as another program reads it."""
    return {name: one.get("/V") for name, one in (PdfReader(str(path)).get_fields() or {}).items()}
