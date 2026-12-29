"""The workspace's own view of a workbook: every cell with its formula, format and value."""

from __future__ import annotations

import colorsys
import datetime as dt
import re
import zipfile
from copy import copy
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.cell.cell import MergedCell
from openpyxl.chart import BarChart, LineChart, PieChart, Reference
from openpyxl.styles import PatternFill
from openpyxl.styles.numbers import is_date_format
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.formula import ArrayFormula
from openpyxl.worksheet.worksheet import Worksheet

from cocoon_adapters._upstream import ExcelMcpHandle, load_excel_mcp
from cocoon_adapters.excel_adapter import (
    _RANGE_REF_RE,
    UnsafeExcelFormulaError,
    _autofit_columns,
    _chart_title_text,
    _chart_type_label,
    _check_formula_safety,
    _json_scalar,
    _parse_range_coords,
    cells_in,
    excel_evaluate_formulas,
)
from cocoon_adapters.excel_moved import follow_page
from cocoon_policy.paths import PathPolicy


_ERROR_VALUES = frozenset({"#DIV/0!", "#REF!", "#NAME?", "#VALUE!", "#N/A", "#NUM!", "#NULL!"})
_MODEL_FORMATS = {
    "number": "#,##0.00",
    "percent": "0.0%",
    "date": "yyyy-mm-dd",
    "general": "General",
}
# The pale shades that Excel itself offers for bad, neutral and good.
_FILLS = {"red": "FFFFC7CE", "yellow": "FFFFEB9C", "green": "FFC6EFCE"}
MAX_MODEL_ROWS = 5000
MAX_MODEL_COLUMNS = 200


_TIME = re.compile(r"\s*(\d{1,4}):([0-5]\d)(?::([0-5]\d))?\s*")


def _hours(value: dt.time | dt.timedelta) -> str:
    """« 08:00 », and « 26:30 » for more than a day."""
    if isinstance(value, dt.time):
        seconds = value.hour * 3600 + value.minute * 60 + value.second
    else:
        seconds = round(value.total_seconds())
    text = f"{seconds // 3600:02}:{seconds // 60 % 60:02}"
    return f"{text}:{seconds % 60:02}" if seconds % 60 else text


def _time_of(value: Any) -> tuple[dt.timedelta, str] | None:
    """What a person typed as an hour, and the format that shows it: Excel then calculates with it."""
    match = _TIME.fullmatch(value) if isinstance(value, str) else None
    if not match:
        return None
    hours, minutes, seconds = int(match.group(1)), int(match.group(2)), int(match.group(3) or 0)
    shown = ("[h]" if hours > 23 else "h") + ":mm" + (":ss" if seconds else "")
    return dt.timedelta(hours=hours, minutes=minutes, seconds=seconds), shown


def _format_kind(number_format: str | None) -> str:
    fmt = number_format or "General"
    if fmt == "General" or fmt == "@":
        return "general"
    if "h" in fmt.lower() and not re.search(r"[yd]", fmt.lower()):
        return "general"
    if is_date_format(fmt):
        return "date"
    if "%" in fmt:
        return "percent"
    if re.search(r"[$€£¥]|CAD|USD|EUR", fmt):
        return "currency"
    return "number" if re.search(r"[0#]", fmt) else "general"


def _percent_format(value: Any) -> str:
    """As many decimals as the screen shows, two at most: « 9,98 % » is « 0.00% »."""
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not abs(value) < 1e15:
        return _MODEL_FORMATS["percent"]
    shown = (Decimal(repr(value)) * 100).quantize(Decimal("0.01"), ROUND_HALF_UP)
    digits = len(f"{shown:f}".rstrip("0").partition(".")[2])
    return f"0.{'0' * digits}%" if digits else "0%"


def _model_value(value: Any) -> Any:
    if isinstance(value, dt.timedelta) or (isinstance(value, dt.time) and value.tzinfo is None):
        return _hours(value)
    if isinstance(value, dt.datetime):
        midnight = value.time() == dt.time(0, 0)
        return value.date().isoformat() if midnight else value.isoformat(sep=" ", timespec="minutes")
    return _json_scalar(value, object) if not isinstance(value, dt.date) else value.isoformat()


# Functions younger than the file format: without this prefix in the file, Excel shows #NAME?.
# The others keep the prefix they came with.
_QUOTED = r"""\"[^\"]*\"|'(?:[^']|'')*'"""
_NEWER = re.compile(rf"{_QUOTED}|(?<![\w.])(CONCAT|IFS|MINIFS|MAXIFS|IFNA|DAYS|XLOOKUP)(?=\()", re.IGNORECASE)
_PREFIXED = re.compile(rf"{_QUOTED}|(_xlfn\.)(?=(?:CONCAT|IFS|MINIFS|MAXIFS|IFNA|DAYS|XLOOKUP)\()", re.IGNORECASE)


def _for_file(formula: str) -> str:
    return _NEWER.sub(lambda m: f"_xlfn.{m.group(1).upper()}" if m.group(1) else m.group(0), formula)


def _formula_text(value: Any) -> str | None:
    if isinstance(value, ArrayFormula):
        text = str(value.text or "")
        value = text if text.startswith("=") else f"={text}"
    if not isinstance(value, str) or not value.startswith("="):
        return None
    return _PREFIXED.sub(lambda m: "" if m.group(1) else m.group(0), value)


def _fill_of(cell: Any) -> str | None:
    """Red, yellow or green, whatever the shade. Any other colour stays in the file and is not told."""
    fill = cell.fill
    if fill is None or fill.fill_type != "solid" or fill.fgColor.type != "rgb":
        return None
    red, green, blue = (int(str(fill.fgColor.rgb)[at : at + 2], 16) / 255 for at in (2, 4, 6))
    hue, strength, light = colorsys.rgb_to_hsv(red, green, blue)
    hue *= 360
    if strength < 0.12 or light < 0.4:
        return None
    if hue < 15 or hue > 345:
        return "red"
    return "yellow" if 46 <= hue <= 68 else "green" if 80 <= hue <= 165 else None


def _model_cell(cell: Any, cached: Any, evaluated: dict[str, Any] | None) -> dict[str, Any] | None:
    formula = _formula_text(cell.value) if cell.data_type == "f" else None
    out: dict[str, Any] = {"value": None}
    if formula is not None:
        out["formula"] = formula
        status = (evaluated or {}).get("status")
        value = (evaluated or {}).get("value") if status in ("calculated", "error") else cached
        value = _model_value(value)
        if isinstance(value, str) and value in _ERROR_VALUES:
            out["error"] = value
        elif value is None and status in ("unsupported", "blocked"):
            out["error"] = "#NAME?"
        else:
            out["value"] = value
    else:
        out["value"] = _model_value(cell.value)
        if cell.data_type == "e":
            out = {"value": None, "error": str(cell.value)}
    kind = _format_kind(cell.number_format)
    if kind != "general":
        out["format"] = kind
    if cell.font is not None and cell.font.b:
        out["bold"] = True
    fill = _fill_of(cell)
    if fill:
        out["fill"] = fill
    return None if out == {"value": None} else out


def _content_edge(cells: dict[tuple[int, int], dict[str, Any] | None]) -> tuple[int, int]:
    """Where the content ends, in rows and columns. A colour behind nothing is not content: people paint whole columns."""
    filled = [at for at, cell in cells.items() if cell and (cell["value"] is not None or set(cell) - {"value", "fill"})]
    return max((r for r, _ in filled), default=0), max((c for _, c in filled), default=0)


def _local_range(ref: str | None, sheet_name: str) -> str | None:
    """`'Budget'!$B$2:$B$5` → `B2:B5`; None when it points at another sheet."""
    match = _RANGE_REF_RE.match(str(ref or "").strip())
    if not match or (match.group(1) and match.group(1) != sheet_name):
        return None
    _, c1, r1, c2, r2 = match.groups()
    return f"{c1}{r1}:{c2 or c1}{r2 or r1}"


def _with_header(values: str, header: str | None) -> str:
    """The workspace's ranges hold their header; the file keeps it apart."""
    match = _RANGE_REF_RE.match(values)
    head = _RANGE_REF_RE.match(header or "")
    if match and head and head.group(2) == match.group(2) and int(head.group(3)) == int(match.group(3)) - 1:
        return f"{match.group(2)}{head.group(3)}:{match.group(4)}{match.group(5)}"
    return values


def _model_chart(chart: Any, sheet_name: str) -> dict[str, Any] | None:
    label = _chart_type_label(chart)
    kind = "bar" if label == "column" else label
    if kind not in ("bar", "line", "pie"):
        return None
    values: list[str] = []
    labels: str | None = None
    for ser in chart.series:
        ref = _local_range(ser.val.numRef.f if ser.val and ser.val.numRef else None, sheet_name)
        if ref is None:
            return None
        name = ser.tx.strRef.f if ser.tx and ser.tx.strRef else None
        values.append(_with_header(ref, _local_range(name, sheet_name)))
        if labels is None and ser.cat:
            source = ser.cat.strRef or ser.cat.numRef
            labels = _local_range(source.f if source else None, sheet_name)
    if not values:
        return None
    if labels:
        first = _RANGE_REF_RE.match(labels)
        value = _RANGE_REF_RE.match(values[0])
        if first and value and int(value.group(3)) == int(first.group(3)) - 1:
            labels = f"{first.group(2)}{value.group(3)}:{first.group(4)}{first.group(5)}"
    return {
        "type": kind,
        "title": _chart_title_text(chart) or "",
        "labelsRange": labels or "",
        "valuesRanges": values,
    }


def excel_read_model(path: str | Path, *, policy: PathPolicy) -> dict[str, Any]:
    """Read a workbook as the workspace shows it. `notes` are codes the caller puts into words."""
    canonical = policy.resolve_and_check(path, write=False)
    evaluated = excel_evaluate_formulas(canonical, policy=policy)["evaluated"]
    formulas = openpyxl.load_workbook(canonical, data_only=False)
    cached = openpyxl.load_workbook(canonical, data_only=True)
    notes: set[str] = set()
    sheets: list[dict[str, Any]] = []
    for ws in formulas.worksheets:
        max_row, max_col = min(ws.max_row, MAX_MODEL_ROWS), min(ws.max_column, MAX_MODEL_COLUMNS)
        if ws.max_row > max_row or ws.max_column > max_col:
            notes.add("truncated")
        if ws.merged_cells.ranges:
            notes.add("merged")
        if getattr(ws, "_pivots", None):
            notes.add("pivot")
        if getattr(ws, "_images", None):
            notes.add("pictures")
        if ws.sheet_state != "visible":
            notes.add("hidden")
        known = {(cell.row, cell.column): cell.value for cell in cells_in(cached[ws.title], max_row, max_col)}
        found: dict[tuple[int, int], dict[str, Any] | None] = {}
        for cell in cells_in(ws, max_row, max_col):
            at = (cell.row, cell.column)
            result = evaluated.get(f"{ws.title}!{cell.coordinate}")
            if result and result["status"] == "blocked":
                notes.add("blocked")
            elif result and result["status"] == "unsupported":
                notes.add("uncalculated")
            found[at] = _model_cell(cell, known.get(at), result)
        last_row, last_col = _content_edge(found)
        rows = [[found.get((r, c)) for c in range(1, last_col + 1)] for r in range(1, last_row + 1)]
        for row in rows:
            while row and row[-1] is None:
                row.pop()
        while rows and not rows[-1]:
            rows.pop()
        charts = [_model_chart(chart, ws.title) for chart in getattr(ws, "_charts", [])]
        if any(chart is None for chart in charts):
            notes.add("charts")
        widths = [
            ws.column_dimensions[get_column_letter(c)].width
            if get_column_letter(c) in ws.column_dimensions
            else None
            for c in range(1, max_col + 1)
        ]
        sheets.append({"name": ws.title, "rows": rows, "widths": widths, "charts": charts})
    if formulas.chartsheets:
        notes.add("charts")
    with zipfile.ZipFile(canonical) as archive:
        names = archive.namelist()
        drawings = [n for n in names if n.startswith("xl/drawings/drawing")]
        if any(b"<xdr:sp>" in archive.read(n) or b"<xdr:sp " in archive.read(n) for n in drawings):
            notes.add("shapes")
        if any(n.startswith(("xl/slicers/", "xl/externalLinks/", "xl/embeddings/")) for n in names):
            notes.add("shapes")
    return {"sheets": sheets, "notes": sorted(notes)}


def _told(ws: Worksheet) -> dict[tuple[int, int], dict[str, Any] | None]:
    """The cells of the file that were shown to the person when it was opened."""
    return {(c.row, c.column): _model_cell(c, None, None) for c in cells_in(ws, MAX_MODEL_ROWS, MAX_MODEL_COLUMNS)}


def _write_model_cell(
    ws: Worksheet,
    row: int,
    col: int,
    want: dict[str, Any] | None,
    sheet_names: list[str],
    handle: ExcelMcpHandle,
    currency: str,
) -> None:
    cell = ws.cell(row=row, column=col)
    if isinstance(cell, MergedCell):
        return
    now = _model_cell(cell, None, None) or {}
    want = want or {}
    formula = want.get("formula")
    if formula:
        if formula != now.get("formula"):
            is_safe, reason = _check_formula_safety(formula, sheet_names, handle)
            if not is_safe:
                raise UnsafeExcelFormulaError(f"{ws.title}!{cell.coordinate}: {reason}")
            cell.value = _for_file(formula)
    elif "formula" in now or want.get("value") != now.get("value"):
        value = want.get("value")
        if value is None and want.get("error") and want.get("error") == now.get("error"):
            value = cell.value
        if want.get("format") == "date" and isinstance(value, str):
            try:
                # A day alone: with an hour, Excel would show « 0:00:00 » after it.
                value = dt.date.fromisoformat(value) if len(value) == 10 else dt.datetime.fromisoformat(value)
            except ValueError:
                pass
        hour = _time_of(value)
        cell.value = hour[0] if hour else value
        if hour:
            cell.number_format = hour[1]
        if isinstance(value, str) and value.startswith("="):
            cell.data_type = "s"  # words that begin with « = » stay words
    kind = want.get("format") or "general"
    # openpyxl gives a date its own format when the value is set, so look at the cell again.
    if want and kind != _format_kind(cell.number_format):
        if kind == "percent":
            cell.number_format = _percent_format(want.get("value"))
        else:
            cell.number_format = currency if kind == "currency" else _MODEL_FORMATS[kind]
    if want and bool(want.get("bold")) != bool(now.get("bold")):
        font = copy(cell.font)
        font.b = bool(want.get("bold"))
        cell.font = font
    colour = want.get("fill")
    if colour != now.get("fill"):
        cell.fill = PatternFill("solid", fgColor=_FILLS[colour]) if colour else PatternFill()


def _rename_in_formula(formula: str, renamed: dict[str, str]) -> str:
    for old, new in renamed.items():
        quoted = "'" + new.replace("'", "''") + "'!"
        formula = formula.replace("'" + old.replace("'", "''") + "'!", quoted)
        formula = re.sub(rf"(?<![\w'.\]]){re.escape(old)}!", lambda _m: quoted, formula)
    return formula


def _rename_in_charts(workbook: openpyxl.Workbook, renamed: dict[str, str]) -> None:
    for ws in workbook.worksheets:
        for chart in ws._charts:
            for ser in chart.series:
                holders = [ser.tx and ser.tx.strRef, ser.val and ser.val.numRef]
                holders += [ser.cat.strRef, ser.cat.numRef] if ser.cat else []
                for ref in holders:
                    if ref is not None and ref.f:
                        ref.f = _rename_in_formula(ref.f, renamed)


def _write_model_charts(ws: Worksheet, workbook: openpyxl.Workbook, charts: list[dict[str, Any]]) -> None:
    kept = [c for c in ws._charts if _model_chart(c, ws.title) is None]
    old = [c for c in ws._charts if _model_chart(c, ws.title) is not None]
    ws._charts = kept
    for index, spec in enumerate(charts):
        same = next((c for c in old if _model_chart(c, ws.title) == spec), None)
        if same is not None:
            ws._charts.append(same)
            continue
        chart: Any = {"bar": BarChart, "line": LineChart, "pie": PieChart}[spec["type"]]()
        chart.title = spec["title"] or None
        for values in spec["valuesRanges"]:
            target, c1, r1, c2, r2 = _parse_range_coords(values, ws, workbook)
            head = target.cell(row=r1, column=c1).value
            has_title = isinstance(head, str) and not head.startswith("=") and r2 > r1
            ref = Reference(target, min_col=c1, min_row=r1, max_col=c2, max_row=r2)
            chart.add_data(ref, titles_from_data=has_title)
            first_row = r1 + 1 if has_title else r1
        if spec["labelsRange"]:
            target, c1, r1, c2, r2 = _parse_range_coords(spec["labelsRange"], ws, workbook)
            start = max(r1, first_row) if r2 > r1 else r1
            chart.set_categories(Reference(target, min_col=c1, min_row=start, max_col=c2, max_row=r2))
        if spec["type"] != "pie":
            # Without this, recent Excel hides the axes of charts made by openpyxl.
            chart.x_axis.delete = False
            chart.y_axis.delete = False
        chart.width, chart.height = 16.0, 8.5
        ws.add_chart(chart, f"{get_column_letter(ws.max_column + 2)}{2 + index * 18}")


def excel_write_model(path: str | Path, spec: dict[str, Any], *, policy: PathPolicy) -> dict[str, Any]:
    """Write the workspace's sheets to `path`.

    With `sourcePath`, the original workbook is edited, so styles, widths and pictures stay; a sheet
    names the one it comes from in `sourceName` or `sourceIndex`. The caller works on private copies: no backup here.
    `notes` are codes for what could not be kept, which the caller puts into words.
    """
    target = policy.resolve_and_check(path, write=True)
    handle = load_excel_mcp()
    source = spec.get("sourcePath")
    workbook = (
        openpyxl.load_workbook(policy.resolve_and_check(source, write=False))
        if source
        else openpyxl.Workbook()
    )
    specs: list[dict[str, Any]] = list(spec.get("sheets") or [])
    if not specs:
        raise ValueError("A workbook needs at least one sheet.")
    titles = [ws.title for ws in workbook.worksheets]
    for item in specs:
        index = item.get("sourceIndex") if source else None
        if index is not None and 0 <= index < len(titles):
            item["sourceName"] = titles[index]
    originals = {ws.title: ws for ws in workbook.worksheets}
    wanted = {s["sourceName"] for s in specs if s.get("sourceName") in originals}
    chosen: list[Worksheet] = []
    for item in specs:
        ws = originals.get(item.get("sourceName") or "")
        chosen.append(ws if ws is not None else workbook.create_sheet("cocoon_new"))
    for name, ws in originals.items():
        if name not in wanted:
            workbook.remove(ws)
    known = [(ws, _told(ws), item.get("rows") or []) for item, ws in zip(specs, chosen) if item.get("sourceName") in originals]
    edges = {ws: _content_edge(cells) for ws, cells, _ in known}
    moved, notes = follow_page(workbook, [(ws, cells, edges[ws], rows) for ws, cells, rows in known], french=spec.get("locale") == "fr")
    edges.update(moved)
    for index, ws in enumerate(chosen):
        if ws.title != specs[index]["name"]:
            ws.title = f"cocoon_tmp_{index}"
    for index, ws in enumerate(chosen):
        if ws.title != specs[index]["name"]:
            ws.title = str(specs[index]["name"])
    renamed = {
        s["sourceName"]: s["name"]
        for s in specs
        if s.get("sourceName") in originals and s["sourceName"] != s["name"]
    }
    # A name taken over by another sheet of the workspace is not a leftover of the old one.
    renamed = {old: new for old, new in renamed.items() if old not in {s["name"] for s in specs}}
    if renamed:
        _rename_in_charts(workbook, renamed)
    others = [s for s in workbook._sheets if s not in chosen]
    workbook._sheets = [*chosen, *others]
    if all(ws.sheet_state != "visible" for ws in chosen):
        chosen[0].sheet_state = "visible"
    if workbook.active is None or workbook.active not in chosen:
        workbook.active = 0

    names = list(workbook.sheetnames)
    currency = '#,##0.00\\ "$"' if spec.get("locale") == "fr" else '"$"#,##0.00'
    for item, ws in zip(specs, chosen):
        rows = item.get("rows") or []
        from_file = bool(item.get("sourceName"))
        told = edges.get(ws, (0, 0))
        asked = {(r, c): want for r, row in enumerate(rows, start=1) for c, want in enumerate(row, start=1)}
        there = {(c.row, c.column) for c in cells_in(ws, MAX_MODEL_ROWS, MAX_MODEL_COLUMNS)} if from_file else set()
        for r_idx, c_idx in sorted(asked.keys() | there):
            want = asked.get((r_idx, c_idx))
            if (r_idx, c_idx) not in there and (not want or want == {"value": None}):
                continue  # Nothing there and nothing wanted: a cell made for it would only take time.
            if renamed and want and want.get("formula"):
                want = {**want, "formula": _rename_in_formula(want["formula"], renamed)}
            if want is None and (r_idx > told[0] or c_idx > told[1]):
                continue  # Never shown to the person, so nothing they did: its colour stays.
            _write_model_cell(ws, r_idx, c_idx, want, names, handle, currency)
        widths = item.get("widths") or []
        for c_idx, width in enumerate(widths, start=1):
            letter = get_column_letter(c_idx)
            now = ws.column_dimensions[letter].width if letter in ws.column_dimensions else 0
            # The screen rounds to whole pixels: a width nobody touched keeps its exact number.
            if width and abs(float(width) - now) > 0.1:
                ws.column_dimensions[letter].width = float(width)
        if not from_file and not widths:
            _autofit_columns(ws)
        _write_model_charts(ws, workbook, item.get("charts") or [])
    workbook.calculation.fullCalcOnLoad = True
    workbook.save(target)
    return {"path": str(target), "notes": sorted(notes)}
