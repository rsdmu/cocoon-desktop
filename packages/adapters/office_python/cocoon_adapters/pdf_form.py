"""Read the fields of a PDF form with their labels and places, and fill them, with PDFium: as a browser does."""

from __future__ import annotations

import ctypes
import re
import unicodedata
from collections import Counter
from dataclasses import replace
from pathlib import Path
from typing import Any, Iterator

try:
    import pypdfium2.raw as pdfium_c
except Exception:  # pragma: no cover - the other adapters must load even where PDFium cannot
    pdfium_c = None  # type: ignore[assignment]

from cocoon_adapters.pdf_adobe import NotFound, fields_only
from cocoon_adapters.pdf_labels import Button, Field, name_fields, one_line
from cocoon_adapters.pdf_layout import Box, Word, union
from cocoon_adapters.pdf_rules import Rules, read_rules
from cocoon_adapters.pdf_text import Frame, inside, open_page, open_pdf, read_words
from cocoon_policy.paths import PathPolicy, PolicyError

READ_ONLY = 1
SEVERAL_LINES = 1 << 12
PASSWORD = 1 << 13
HIDDEN = 2 | 32
MAY_FILL = 0x20 | 0x100
MAX_FIELDS = 3000
SPACE_KEY = 32
TOO_LONG = 200
FULL_XFA, FIELDS_AND_XFA = 2, 3
"""The first has no fields but Adobe's own; the second, common in taxes and immigration, has both."""
KEYBOARD = str.maketrans({**dict.fromkeys("‘’‚‛′", "'"), **dict.fromkeys("“”„‟″", '"'), **dict.fromkeys("‐‑‒–—―−•", "-"), "…": "...", "\u2028": "\n", "\u2029": "\n"})


class PdfFormError(PolicyError):
    """The form cannot be filled as asked: the message says which field."""


def _wide(call: Any, *args: Any) -> str:
    """A text of PDFium: its length first, then its letters."""
    size = call(*args, None, 0)
    if size <= 2:
        return ""
    buffer = ctypes.create_string_buffer(size + 2)
    call(*args, ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ushort)), size)
    return buffer.raw[: size - 2].decode("utf-16-le", "replace").replace("\0", "")


def _kinds() -> dict[int, str]:
    return {
        pdfium_c.FPDF_FORMFIELD_TEXTFIELD: "text",
        pdfium_c.FPDF_FORMFIELD_CHECKBOX: "check",
        pdfium_c.FPDF_FORMFIELD_RADIOBUTTON: "check",
        pdfium_c.FPDF_FORMFIELD_COMBOBOX: "choice",
        pdfium_c.FPDF_FORMFIELD_LISTBOX: "choice",
        pdfium_c.FPDF_FORMFIELD_SIGNATURE: "signature",
    }


def _widgets(page: Any, form: Any) -> Iterator[tuple[Any, str]]:
    kinds = _kinds()
    for index in range(pdfium_c.FPDFPage_GetAnnotCount(page)):
        annot = pdfium_c.FPDFPage_GetAnnot(page, index)
        if not annot or pdfium_c.FPDFAnnot_GetSubtype(annot) != pdfium_c.FPDF_ANNOT_WIDGET:
            continue
        kind = kinds.get(pdfium_c.FPDFAnnot_GetFormFieldType(form, annot))
        if kind and not pdfium_c.FPDFAnnot_GetFlags(annot) & HIDDEN:
            yield annot, kind


# --- The fields ------------------------------------------------------------------------------------------------------


def displayed(word: Word) -> Word:
    """An upright word, measured on the page as displayed: where the fields are."""
    left, top, right, bottom = word.box
    return replace(word, u0=left, v0=top, u1=right, v1=bottom, turn=0)


def _collect(document: Any) -> tuple[list[Field], dict[int, Any]]:
    """Every field, in the order of the file, and the pages they are on: once a page is closed, its fields are gone."""
    form = document.formenv
    found: dict[str, Field] = {}
    words: dict[int, list[Word]] = {}
    rules: dict[int, Rules] = {}
    pages: dict[int, Any] = {}
    for index in range(len(document)):
        page = document.get_page(index)
        widgets = list(_widgets(page, form))
        if not widgets:
            continue
        pages[index] = page
        frame = Frame(page)
        words[index] = [displayed(word) for word in read_words(page, frame) if word.turn == frame.rotation]
        rules[index] = read_rules(page, frame)
        for number, (annot, kind) in enumerate(widgets):
            if len(found) >= MAX_FIELDS:
                break
            rect = pdfium_c.FS_RECTF()
            pdfium_c.FPDFAnnot_GetRect(annot, rect)
            box = frame.box(rect.left, min(rect.bottom, rect.top), rect.right, max(rect.bottom, rect.top))
            name = _wide(pdfium_c.FPDFAnnot_GetFormFieldName, form, annot) or f"{index + 1}:{number}"
            one = found.get(name)
            if one is None:
                tip = one_line(_wide(pdfium_c.FPDFAnnot_GetFormFieldAlternateName, form, annot))
                flags = pdfium_c.FPDFAnnot_GetFormFieldFlags(form, annot)
                one = found[name] = Field(name, index, kind, flags, tip, box, (frame.width, frame.height), annot=annot)
                _read_value(one, form)
            if kind == "check":
                export = _wide(pdfium_c.FPDFAnnot_GetFormFieldExportValue, form, annot)
                one.buttons.append(Button(annot, index, box, export))
                if index == one.page:
                    one.box = union([one.box, box])
    fields = list(found.values())
    for one in fields:
        if len({button.export for button in one.buttons}) > 1:
            one.kind = "choice"
    fields = name_fields(fields, words, rules)
    for one in fields:
        if one.buttons:
            on = [i for i, button in enumerate(one.buttons) if pdfium_c.FPDFAnnot_IsChecked(form, button.annot)]
            one.value = "" if not on else one.options[on[0]] if one.kind == "choice" else "on"
    return fields, pages


def _read_value(one: Field, form: Any) -> None:
    if one.kind == "text":
        one.value = _wide(pdfium_c.FPDFAnnot_GetFormFieldValue, form, one.annot).replace("\r\n", "\n").replace("\r", "\n")
        number = ctypes.c_float()
        if pdfium_c.FPDFAnnot_GetNumberValue(one.annot, b"MaxLen", number) and number.value >= 1:
            one.most = int(number.value)
    elif one.kind == "choice":
        count = max(0, pdfium_c.FPDFAnnot_GetOptionCount(form, one.annot))
        one.options = [_wide(pdfium_c.FPDFAnnot_GetOptionLabel, form, one.annot, i) for i in range(count)]
        chosen = [i for i in range(count) if pdfium_c.FPDFAnnot_IsOptionSelected(form, one.annot, i)]
        one.value = one.options[chosen[0]] if chosen else _wide(pdfium_c.FPDFAnnot_GetFormFieldValue, form, one.annot)


def _is_signed(document: Any) -> bool:
    count = max(0, pdfium_c.FPDF_GetSignatureCount(document))
    signatures = (pdfium_c.FPDF_GetSignatureObject(document, i) for i in range(count))
    return any(s and pdfium_c.FPDFSignatureObj_GetContents(s, None, 0) > 0 for s in signatures)


def _why_not(document: Any) -> str | None:
    """A form that nobody can fill here without harm: to a signature, to a protection, to what Adobe's reader shows."""
    if document.get_formtype() == FULL_XFA:
        return "adobe"
    if _is_signed(document):
        return "signed"
    if pdfium_c.FPDF_GetSecurityHandlerRevision(document) != -1 and not pdfium_c.FPDF_GetDocPermissions(document) & MAY_FILL:
        return "protected"
    return None


def _share(box: Box, size: tuple[float, float]) -> list[float]:
    """Left, top, width and height, as shares of the page as displayed."""
    width, height = size
    share = (box[0] / width, box[1] / height, (box[2] - box[0]) / width, (box[3] - box[1]) / height)
    return [round(min(1.0, max(0.0, x)), 4) for x in share]


def described(one: Field) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": one.id,
        "page": one.page + 1,
        "box": _share(one.box, one.size),
        "label": one.label[:300],
        "type": one.kind,
        "value": one.value,
    }
    if one.also:
        out["also"] = one.also[:300]
    if one.title:
        out["title"] = one.title
    if one.over:
        out["over"] = one.over
    if one.within:
        out["within"] = one.within
    if one.follows:
        out["follows"] = one.follows
    if one.near:
        out["near"] = one.near
    if one.kind == "choice":
        out["options"] = one.options
        if one.buttons:
            out["boxes"] = [_share(button.box, one.size) for button in one.buttons]
    if one.kind == "text" and one.flags & SEVERAL_LINES:
        out["lines"] = True
    if one.flags & READ_ONLY:
        out["locked"] = True
    return out


def _most(one: Field, form: Any, pages: dict[int, Any]) -> int:
    """How many letters a field takes when its group says it, and not the field: PDFium only shows it by cutting.

    The file is not kept after this.
    """
    if one.kind != "text" or one.flags & READ_ONLY or pdfium_c.FPDFAnnot_HasKey(one.annot, b"T"):
        return 0
    pdfium_c.FORM_SetFocusedAnnot(form, one.annot)
    _type(form, pages[one.page], "0" * TOO_LONG)
    pdfium_c.FORM_ForceToKillFocus(form)
    taken = len(_wide(pdfium_c.FPDFAnnot_GetFormFieldValue, form, one.annot))
    return taken if 0 < taken < TOO_LONG else 0


def pdf_form_read(path: str | Path, *, policy: PathPolicy) -> dict[str, Any]:
    """The fields of a form: `{fields, why}`. `why` says that there is a form, and why it cannot be filled."""
    with open_pdf(policy.resolve_and_check(path, write=False)) as document:
        if document.formenv is None:
            return {"fields": [], "why": None}
        why = _why_not(document)
        if why:
            return {"fields": [], "why": why}
        fields, pages = _collect(document)
        read = [described(one) for one in fields]
        for one, out in zip(fields, read, strict=True):
            if most := one.most or _most(one, document.formenv, pages):
                out["most"] = most
        return {"fields": read, "why": None}


# --- Filling ---------------------------------------------------------------------------------------------------------


def _type(form: Any, page: Any, text: str) -> None:
    buffer = ctypes.create_string_buffer((text + "\0").encode("utf-16-le"))
    pdfium_c.FORM_SelectAllText(form, page)
    pdfium_c.FORM_ReplaceSelection(form, page, ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ushort)))


def _press(form: Any, page: Any, button: Button) -> None:
    pdfium_c.FORM_SetFocusedAnnot(form, button.annot)
    pdfium_c.FORM_OnChar(form, page, SPACE_KEY, 0)


def _fill(one: Field, value: str, form: Any, pages: dict[int, Any]) -> None:
    if one.kind == "check":
        _press(form, pages[one.buttons[0].page], one.buttons[0])
    elif one.kind == "choice" and one.buttons:
        at = one.options.index(value if value else one.value)
        _press(form, pages[one.buttons[at].page], one.buttons[at])
    else:
        page = pages[one.page]
        pdfium_c.FORM_SetFocusedAnnot(form, one.annot)
        if one.kind == "choice" and value not in one.options:
            _empty(one, form, page)
        elif one.kind == "choice":
            pdfium_c.FORM_SetIndexSelected(form, page, one.options.index(value), True)
        else:
            _type(form, page, _typed(one, value).replace("\n", "\r\n"))
    pdfium_c.FORM_ForceToKillFocus(form)


def _empty(one: Field, form: Any, page: Any) -> None:
    """Nobody can type « nothing » in a closed list: its answer and its drawing are taken out of the file."""
    if one.value in one.options:
        pdfium_c.FORM_SetIndexSelected(form, page, one.options.index(one.value), False)
    pdfium_c.FORM_ForceToKillFocus(form)
    nothing = ctypes.cast(ctypes.create_string_buffer(b"\0\0"), ctypes.POINTER(ctypes.c_ushort))
    for key in (b"V", b"I"):
        if pdfium_c.FPDFAnnot_HasKey(one.annot, key):
            pdfium_c.FPDFAnnot_SetStringValue(one.annot, key, nothing)
    pdfium_c.FPDFAnnot_SetAP(one.annot, pdfium_c.FPDF_ANNOT_APPEARANCEMODE_NORMAL, None)


def _typed(one: Field, value: str) -> str:
    """The signs of a keyboard: PDFium draws the curly ones wide and small, and « 10 000 » with a narrow space as « 10 /000 »."""
    if one.kind != "text":
        return value
    text = unicodedata.normalize("NFC", value).translate(KEYBOARD).replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[^\S\n]", " ", text)
    text = "".join(sign for sign in text if sign == "\n" or unicodedata.category(sign) not in ("Cc", "Cf"))
    return text if one.flags & SEVERAL_LINES else re.sub(r"\s*\n\s*", " ", text)


def _drawn(path: Path, fields: list[Field]) -> dict[str, Counter[str]]:
    """How many of each letter stand in the field, on paper."""
    out: dict[str, Counter[str]] = {}
    with open_pdf(path) as document:
        for index in sorted({one.page for one in fields}):
            with open_page(document, index) as page:
                words = read_words(page, Frame(page))
            for one in fields:
                if one.page == index:
                    # A long word can start in the field and end out of it.
                    whole = [word for word in words if inside(word.box, one.box, 3) and word.box[0] > one.box[0] - 3 and word.box[2] < one.box[2] + 3]
                    out[one.id] = _letters("".join(word.text for word in whole))
    return out


def _letters(text: str) -> Counter[str]:
    return Counter(sign for sign in text if not sign.isspace())


def pdf_form_write(path: str | Path, source: str | Path, values: dict[str, str], *, policy: PathPolicy) -> dict[str, Any]:
    """Write `source` to `path` with these fields filled, then read it again: what it holds has to be what was asked.

    `undrawn` names the answers that some programs will not show whole.
    """
    origin, target = policy.resolve_and_check(source, write=False), policy.resolve_and_check(path, write=True)
    with open_pdf(origin) as document:
        if document.formenv is None or _why_not(document):
            raise PdfFormError("This PDF has no form that can be filled.")
        found, pages = _collect(document)
        fields = {one.id: one for one in found}
        for name, value in values.items():
            one = fields.get(name)
            if one is None or one.kind == "signature" or one.flags & READ_ONLY:
                raise PdfFormError(f"The field « {one and one.label or name} » cannot be filled.")
            if one.kind == "choice" and value and value not in one.options:
                raise PdfFormError(f"The field « {one.label or name} » has no answer « {value} ».")
            if one.value != _typed(one, value):
                _fill(one, value, document.formenv, pages)
        shown = [one for one in found if one.id in values and one.kind == "text" and not one.flags & PASSWORD]
        document.save(str(target))
        # What the page itself prints there is no part of an answer.
        printed = {name: letters - _letters(fields[name].value) for name, letters in _drawn(origin, shown).items()}
    try:
        fields_only(target)
    except NotFound as error:
        raise PdfFormError("This form could not be written.") from error
    with open_pdf(target) as document:
        again, _pages = _collect(document)
        written = {one.id: one.value for one in again}
        for name, value in values.items():
            if written.get(name) != _typed(fields[name], value):
                raise PdfFormError(f"The field « {fields[name].label or name} » could not be filled with « {value} ».")
        if document.get_formtype() == FIELDS_AND_XFA:
            raise PdfFormError("The second copy of this form could not be taken out.")
    drawn = _drawn(target, shown)
    # Cut at the edge, or with a letter that has no drawing: it is in the file, and not whole on paper.
    cut = [one for one in shown if _letters(written[one.id]) - (drawn[one.id] - printed[one.id])]
    return {"undrawn": [one.label or one.id for one in cut]}
