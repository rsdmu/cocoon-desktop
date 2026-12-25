"""The workspace's own view of a deck: title, bullets, one table, one chart, notes."""

from __future__ import annotations

from copy import deepcopy
from pathlib import Path
from typing import Any

from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.oxml.ns import qn
from pptx.shapes.placeholder import PlaceholderPicture
from pptx.util import Inches, Pt

from cocoon_adapters.pptx_adapter import (
    _apply_chart_to_slide,
    _extract_chart_info,
    _scan_unsupported_ooxml_features,
)
from cocoon_policy.paths import PathPolicy


_MODEL_CHART_TYPES = {"bar": "column", "line": "line", "pie": "pie"}
_LAYOUT_INDEX = {"title": 0, "content": 1, "two_columns": 3, "table": 5, "chart": 5}
_DECORATIVE_PLACEHOLDERS = {13, 15, 16}  # slide number, footer, date


def _text_shapes(slide: Any) -> list[Any]:
    """The text shapes that hold bullets, left to right: the body first, then loose boxes."""
    title = slide.shapes.title
    found = []
    for shape in slide.shapes:
        if not shape.has_text_frame or (title is not None and shape.shape_id == title.shape_id):
            continue
        if shape.is_placeholder and int(shape.placeholder_format.type) in _DECORATIVE_PLACEHOLDERS:
            continue
        found.append(shape)
    return [s for s in found if s.is_placeholder] + [s for s in found if not s.is_placeholder]


def _lines(shape: Any) -> list[str]:
    return [p.text.replace("\v", "\n") for p in shape.text_frame.paragraphs if p.text.strip()]


def _first(slide: Any, attribute: str) -> Any:
    return next((s for s in slide.shapes if getattr(s, attribute, False)), None)


def _model_chart(shape: Any) -> dict[str, Any] | None:
    info = _extract_chart_info(shape)
    name = info["chartType"].upper()
    kind = next((k for k, word in (("pie", "PIE"), ("line", "LINE")) if word in name), None)
    if kind is None:
        kind = "bar" if "BAR" in name or "COLUMN" in name else None
    if kind is None or not info["series"]:
        return None
    series = [{"name": s["name"], "values": [float(v or 0) for v in s["values"]]} for s in info["series"]]
    return {"type": kind, "labels": info["categories"], "series": series}


def _model_slide(slide: Any, notes: set[str]) -> dict[str, Any]:
    title = slide.shapes.title
    texts = [_lines(s) for s in _text_shapes(slide)]
    texts = [t for t in texts if t]
    table = _first(slide, "has_table")
    chart = _first(slide, "has_chart")
    out: dict[str, Any] = {
        "title": title.text_frame.text.replace("\v", "\n").strip() if title is not None else "",
        "bullets": texts[0] if texts else [],
        "notes": "",
    }
    if len(texts) > 1:
        out["bulletsRight"] = [line for t in texts[1:] for line in t]
    if len(texts) > 2:
        notes.add("boxes")
    if table is not None:
        rows = [[cell.text.strip() for cell in row.cells] for row in table.table.rows]
        out["table"] = {"headers": rows[0] if rows else [], "rows": rows[1:]}
    if chart is not None:
        model = _model_chart(chart)
        if model:
            out["chart"] = model
        else:
            notes.add("charts")
    for flag in ("has_table", "has_chart"):
        if sum(1 for s in slide.shapes if getattr(s, flag, False)) > 1:
            notes.add("boxes")
    for shape in slide.shapes:
        if shape.shape_type == MSO_SHAPE_TYPE.PICTURE or (
            shape.is_placeholder and isinstance(shape, PlaceholderPicture)
        ):
            notes.add("pictures")
        elif shape.shape_type in (MSO_SHAPE_TYPE.GROUP, MSO_SHAPE_TYPE.MEDIA):
            notes.add("drawings")
    if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
        out["notes"] = slide.notes_slide.notes_text_frame.text.strip()
    if slide._element.find(qn("p:timing")) is not None:
        notes.add("animations")
    if "chart" in out:
        out["layout"] = "chart"
    elif "table" in out:
        out["layout"] = "table"
    elif "bulletsRight" in out:
        out["layout"] = "two_columns"
    else:
        is_title = title is not None and title.is_placeholder and int(title.placeholder_format.type) == 3
        out["layout"] = "title" if is_title else "content"
    return out


def pptx_read_model(path: str | Path, *, policy: PathPolicy) -> dict[str, Any]:
    """Read a deck as the workspace shows it. `notes` are codes the caller puts into words."""
    canonical = policy.resolve_and_check(path, write=False)
    deck = Presentation(str(canonical))
    notes: set[str] = set()
    slides = [_model_slide(slide, notes) for slide in deck.slides]
    if _scan_unsupported_ooxml_features(canonical):
        notes.add("drawings")
    return {"slides": slides, "notes": sorted(notes)}


def _set_lines(shape: Any, lines: list[str]) -> None:
    """Changes the words and keeps each paragraph's own look; a new line takes the last one's."""
    body = shape.text_frame._txBody
    paragraphs = list(shape.text_frame.paragraphs)
    kept = [p for p in paragraphs if p.text.strip()] or paragraphs[:1]
    for p in paragraphs:
        if not any(p._p is k._p for k in kept):
            body.remove(p._p)
    while len(kept) > max(1, len(lines)):
        body.remove(kept.pop()._p)
    while len(kept) < len(lines):
        clone = deepcopy(kept[-1]._p)
        kept[-1]._p.addnext(clone)
        kept.append(shape.text_frame.paragraphs[-1])
    for p, line in zip(kept, lines or [""]):
        if p.text.replace("\v", "\n") != line:
            _set_paragraph(p, line)


def _set_paragraph(paragraph: Any, text: str) -> None:
    runs = list(paragraph.runs)
    text = text.replace("\n", "\v")
    if not runs or "\v" in text or "\v" in paragraph.text:
        paragraph.text = text
        return
    runs[0].text = text
    for run in runs[1:]:
        run._r.getparent().remove(run._r)


def _set_table(slide: Any, want: dict[str, Any] | None, wide: float, top: float) -> None:
    shape = _first(slide, "has_table")
    rows = [want["headers"], *want["rows"]] if want else []
    columns = max((len(r) for r in rows), default=0)
    if shape is not None:
        same = columns == len(shape.table.columns)
        if want and same:
            tbl = shape.table._tbl
            while len(tbl.tr_lst) > len(rows):
                tbl.remove(tbl.tr_lst[-1])
            while len(tbl.tr_lst) < len(rows):
                tbl.tr_lst[-1].addnext(deepcopy(tbl.tr_lst[-1]))
            for r_idx, row in enumerate(rows):
                for c_idx in range(columns):
                    cell = shape.table.cell(r_idx, c_idx)
                    value = row[c_idx] if c_idx < len(row) else ""
                    if cell.text.strip() != value:
                        _set_lines(cell, value.split("\n"))
            return
        shape._element.getparent().remove(shape._element)
    if not want or not columns:
        return
    height = Inches(min(6.9 - top, 0.42 * len(rows)))
    table = slide.shapes.add_table(len(rows), columns, Inches(0.8), Inches(top), Inches(wide - 1.6), height).table
    for r_idx, row in enumerate(rows):
        for c_idx, value in enumerate(row):
            cell = table.cell(r_idx, c_idx)
            cell.text = value
            for p in cell.text_frame.paragraphs:
                p.font.size = Pt(14)


def _set_chart(slide: Any, want: dict[str, Any] | None, wide: float, top: float) -> None:
    shape = _first(slide, "has_chart")
    if shape is not None:
        if want and (_model_chart(shape) or {}).get("type") == want["type"]:
            data = CategoryChartData()
            data.categories = want["labels"]
            for ser in want["series"]:
                data.add_series(ser["name"], ser["values"])
            shape.chart.replace_data(data)
            return
        shape._element.getparent().remove(shape._element)
    if want:
        spec = {
            "type": _MODEL_CHART_TYPES[want["type"]],
            "categories": want["labels"],
            "series": want["series"],
            "leftInches": 0.8,
            "topInches": top,
            "widthInches": wide - 1.6,
            "heightInches": 6.9 - top,
        }
        _apply_chart_to_slide(slide, spec, [])


def _write_model_slide(slide: Any, want: dict[str, Any], wide: float) -> None:
    now = _model_slide(slide, set())
    if want["title"] != now["title"]:
        if slide.shapes.title is not None:
            _set_lines(slide.shapes.title, want["title"].split("\n"))
        else:
            box = slide.shapes.add_textbox(Inches(0.8), Inches(0.4), Inches(wide - 1.6), Inches(1))
            box.text_frame.text = want["title"]
    texts = _text_shapes(slide)
    full = [s for s in texts if _lines(s)]
    free = [s for s in texts if not _lines(s)]
    right_now = now.get("bulletsRight") or []
    # The points of a slide with a table or a chart stand above it, across the slide.
    drawn = bool(want.get("table") or want.get("chart"))
    points = [line for line in want.get("bullets") or [] if line.strip()]
    top = 1.8 + (0.45 * len(points) + 0.1 if points else 0.1)
    for key, current, index in (("bullets", now["bullets"], 0), ("bulletsRight", right_now, 1)):
        lines = want.get(key) or []
        if lines == current:
            continue
        spare = full[index] if len(full) > index else (free.pop(0) if free else None)
        if spare is None:
            half = (wide - 1.8) / 2
            left = 0.8 if index == 0 else 1.0 + half
            size = (wide - 1.6, 0.45 * len(points)) if drawn and index == 0 else (half, 4)
            spare = slide.shapes.add_textbox(Inches(left), Inches(1.7 if drawn else 1.9), Inches(size[0]), Inches(size[1]))
            spare.text_frame.word_wrap = True
        if index == 1 and len(full) > 2:
            for extra in full[2:]:  # the right column was read from several boxes
                _set_lines(extra, [])
        _set_lines(spare, lines)
    if want.get("table") != now.get("table"):
        # A short table leaves room for more points above it.
        lines = 1 + len((want.get("table") or {}).get("rows") or [])
        _set_table(slide, want.get("table"), wide, min(top, max(3.6, 6.9 - 0.42 * lines)))
    if want.get("chart") != now.get("chart"):
        _set_chart(slide, want.get("chart"), wide, min(top, 3.6))
    if want.get("notes", "") != now["notes"]:
        slide.notes_slide.notes_text_frame.text = want.get("notes", "")


def _wide_deck() -> Any:
    """python-pptx starts from a 4:3 deck; the workspace shows 16:9."""
    deck = Presentation()
    ratio = Inches(13.333) / deck.slide_width
    deck.slide_width = Inches(13.333)
    for holder in (deck.slide_master, *deck.slide_layouts):
        for shape in holder.shapes:
            if shape._element.find(".//" + qn("a:xfrm")) is not None:
                shape.left, shape.width = int(shape.left * ratio), int(shape.width * ratio)
    return deck


def pptx_write_model(path: str | Path, spec: dict[str, Any], *, policy: PathPolicy) -> dict[str, Any]:
    """Write the workspace's slides to `path`.

    With `sourcePath`, the original deck is edited: a slide names the one it comes from in
    `sourceIndex`, and only what differs is touched. The caller works on private copies.
    """
    target = policy.resolve_and_check(path, write=True)
    source = spec.get("sourcePath")
    deck = Presentation(str(policy.resolve_and_check(source, write=False))) if source else _wide_deck()
    wide = deck.slide_width / 914400
    originals = list(deck.slides)
    id_list = deck.slides._sldIdLst
    entries = list(id_list)
    order = []
    for want in spec.get("slides") or []:
        index = want.get("sourceIndex")
        if index is not None and 0 <= index < len(originals) and entries[index] not in order:
            slide, entry = originals[index], entries[index]
        else:
            layouts = deck.slide_layouts
            slide = deck.slides.add_slide(layouts[min(_LAYOUT_INDEX[want["layout"]], len(layouts) - 1)])
            entry = list(id_list)[-1]
        _write_model_slide(slide, want, wide)
        if index is None:
            for shape in list(slide.placeholders):  # no « Click to add text » left behind
                if shape.has_text_frame and not shape.text_frame.text.strip():
                    shape._element.getparent().remove(shape._element)
        order.append(entry)
    for entry in list(id_list):
        if not any(entry is kept for kept in order):
            deck.part.drop_rel(entry.rId)
        id_list.remove(entry)
    for entry in order:
        id_list.append(entry)
    deck.save(str(target))
    return {"path": str(target)}
