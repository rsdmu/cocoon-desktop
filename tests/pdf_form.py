"""A real PDF form for the tests, and its fields as Cocoon tells them."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from pdf_files import PdfMaker

WIDTH, HEIGHT = 612, 792
Rect = tuple[float, float, float, float]


def _names(**values: Any) -> Any:
    from pypdf.generic import DictionaryObject, NameObject

    return DictionaryObject({NameObject(f"/{key}"): value for key, value in values.items()})


class FormMaker:
    """Fields placed in points from the top left: (left, top, width, height)."""

    def __init__(self, path: Path, pages: int = 1, title: str = "Registration") -> None:
        self.path = path
        self.pages: list[list[tuple[float, float, str]]] = [[] for _ in range(pages)]
        self.pages[0].append((72, 60, title))
        self.fields: list[dict[str, Any]] = []

    def add(self, label: str, kind: str, page: int, box: Rect, value: str = "", **more: Any) -> "FormMaker":
        left, top, width, height = box
        self.pages[page - 1].append((left, top - 5, label))
        if more.get("part"):
            self.pages[page - 1].append((left, top - 40, more["part"].upper()))
        self.fields.append({"id": f"f{len(self.fields)}", "page": page, "box": self._share(box), "label": label, "type": kind, "value": value, **more})
        return self

    def buttons(self, label: str, page: int, options: dict[str, Rect], value: str = "") -> "FormMaker":
        boxes = list(options.values())
        for option, (left, top, width, height) in options.items():
            self.pages[page - 1].append((left + width + 5, top + height - 2, option))
        left, top = min(b[0] for b in boxes), min(b[1] for b in boxes)
        whole = (left, top, max(b[0] + b[2] for b in boxes) - left, max(b[1] + b[3] for b in boxes) - top)
        return self.add(label, "choice", page, whole, value, options=list(options), boxes=[self._share(one) for one in boxes])

    @staticmethod
    def _share(box: Rect) -> list[float]:
        return [box[0] / WIDTH, box[1] / HEIGHT, box[2] / WIDTH, box[3] / HEIGHT]

    def save(self) -> list[dict[str, Any]]:
        from pypdf import PdfReader, PdfWriter
        from pypdf.generic import ArrayObject, NameObject, TextStringObject

        maker = PdfMaker()
        for texts in self.pages:
            maker.page(texts, size=11)
        maker.save(self.path)
        self.writer = PdfWriter(clone_from=PdfReader(self.path))
        font = self.writer._add_object(_names(Type=NameObject("/Font"), Subtype=NameObject("/Type1"), BaseFont=NameObject("/Helvetica")))
        self.fonts = _names(Font=_names(Helv=font))
        roots = ArrayObject([self._field(field) for field in self.fields])
        self.writer.root_object[NameObject("/AcroForm")] = _names(Fields=roots, DR=self.fonts, DA=TextStringObject("/Helv 11 Tf 0 g"))
        self.writer.write(self.path)
        return self.fields

    def _field(self, field: dict[str, Any]) -> Any:
        from pypdf.generic import ArrayObject, NameObject, NumberObject, TextStringObject

        kind, value = field["type"], field["value"]
        own: dict[str, Any] = {"T": TextStringObject(field["id"]), "TU": TextStringObject(field["label"])}
        if "boxes" in field:
            parent = self.writer._add_object(_names(FT=NameObject("/Btn"), Ff=NumberObject(1 << 15), V=NameObject(f"/{value or 'Off'}"), **own))
            kids = [self._widget(field, box, {"Parent": parent}, option, option == value) for option, box in zip(field["options"], field["boxes"], strict=True)]
            parent.get_object()[NameObject("/Kids")] = ArrayObject(kids)
            return parent
        if kind == "check":
            return self._widget(field, field["box"], {**own, "FT": NameObject("/Btn"), "V": NameObject("/on" if value else "/Off")}, "on", value == "on")
        if kind == "signature":
            return self._widget(field, field["box"], {**own, "FT": NameObject("/Sig")})
        flags = (1 << 12 if field.get("lines") else 0) | (1 if field.get("locked") else 0) | (1 << 17 if kind == "choice" else 0)
        own |= {"FT": NameObject("/Ch" if kind == "choice" else "/Tx"), "Ff": NumberObject(flags), "V": TextStringObject(value), "DA": TextStringObject("/Helv 11 Tf 0 g")}
        if "most" in field:
            own["MaxLen"] = NumberObject(field["most"])
        if "options" in field:
            own["Opt"] = ArrayObject([TextStringObject(one) for one in field["options"]])
        return self._widget(field, field["box"], own)

    def _widget(self, field: dict[str, Any], share: list[float], own: dict[str, Any], state: str = "", on: bool = False) -> Any:
        """One box on the page: its edge, and what it holds."""
        from pypdf.generic import ArrayObject, FloatObject, NameObject, NumberObject, StreamObject

        left, top, width, height = share[0] * WIDTH, share[1] * HEIGHT, share[2] * WIDTH, share[3] * HEIGHT

        def look(inside: str) -> Any:
            stream = StreamObject()
            stream._data = f"q 0.5 G 0.5 0.5 {width - 1:.2f} {height - 1:.2f} re S Q {inside}".encode("cp1252")
            stream.update(_names(Type=NameObject("/XObject"), Subtype=NameObject("/Form"), Resources=self.fonts, BBox=ArrayObject([FloatObject(one) for one in (0, 0, width, height)])))
            return self.writer._add_object(stream)

        if state:
            cross = f"q 1.5 w 3 3 m {width - 3:.2f} {height - 3:.2f} l 3 {height - 3:.2f} m {width - 3:.2f} 3 l S Q"
            own |= {"AS": NameObject(f"/{state}" if on else "/Off"), "AP": _names(N=_names(**{state: look(cross), "Off": look("")}))}
        else:
            words = f"BT /Helv 11 Tf 0 g 3 {height - 13:.2f} Td ({field['value']}) Tj ET" if field["value"] else ""
            own["AP"] = _names(N=look(words))
        rect = ArrayObject([FloatObject(one) for one in (left, HEIGHT - top - height, left + width, HEIGHT - top)])
        # The edge is told too, as real forms do: who writes the field draws it again from this.
        edge = _names(BC=ArrayObject([FloatObject(0.5)]))
        widget = self.writer._add_object(_names(Type=NameObject("/Annot"), Subtype=NameObject("/Widget"), F=NumberObject(4), Rect=rect, MK=edge, **own))
        page = self.writer.pages[field["page"] - 1]
        page.setdefault(NameObject("/Annots"), ArrayObject()).append(widget)
        return widget
