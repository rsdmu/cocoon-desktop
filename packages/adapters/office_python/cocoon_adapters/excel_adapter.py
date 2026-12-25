"""Excel adapter wrapping upstream `excel-mcp-server` (2.5.3, MIT) + `openpyxl`."""

from __future__ import annotations

import datetime as dt
import io
import re
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.chart import BarChart, LineChart, PieChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import column_index_from_string, get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo
from openpyxl.worksheet.worksheet import Worksheet

from cocoon_adapters._upstream import ExcelMcpHandle, load_excel_mcp
from cocoon_policy.paths import PathPolicy, PolicyError
from cocoon_policy.revisions import RecoverableFileStore, sha256_file
from cocoon_policy.untrusted import UntrustedDataGuard

MAX_ROWS, MAX_COLUMNS = 1_048_576, 16_384  # what a sheet of Excel holds
SUPPORTED_CHART_TYPES = frozenset({"bar", "column", "line", "pie"})

DECLARED_COMMON_FORMULAS = frozenset(
    {
        "SUM",
        "AVERAGE",
        "MIN",
        "MAX",
        "COUNT",
        "COUNTA",
        "IF",
        "IFERROR",
        "AND",
        "OR",
        "NOT",
        "ROUND",
        "ROUNDUP",
        "ROUNDDOWN",
        "ABS",
        "SUMIF",
        "SUMIFS",
        "COUNTIF",
        "COUNTIFS",
        "AVERAGEIF",
        "VLOOKUP",
        "HLOOKUP",
        "INDEX",
        "MATCH",
        "CONCAT",
        "CONCATENATE",
        "LEFT",
        "RIGHT",
        "MID",
        "LEN",
        "TRIM",
        "UPPER",
        "LOWER",
        "DATE",
        "YEAR",
        "MONTH",
        "DAY",
        "SUMPRODUCT",
        "MEDIAN",
        "PMT",
        "NPV",
    }
)

_FUNC_CALL_RE = re.compile(r"([A-Za-z_][A-Za-z0-9_.]*)\s*\(")
_RANGE_REF_RE = re.compile(r"^(?:'?([^'!]+)'?!)?\$?([A-Za-z]+)\$?(\d+)(?::\$?([A-Za-z]+)\$?(\d+))?$")


class UnsafeExcelFormulaError(PolicyError):
    """Raised when a formula violates Excel safety policy (e.g. WEBSERVICE, DDE, macros)."""


def _json_scalar(value: Any, excel_error_cls: type[Any]) -> Any:
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, excel_error_cls):
        return str(value)
    if isinstance(value, (dt.datetime, dt.date, dt.time)):
        return value.isoformat()
    return str(value)


def _extract_called_functions(formula: str) -> list[str]:
    names: list[str] = []
    for match in _FUNC_CALL_RE.finditer(formula):
        raw = match.group(1).upper()
        for prefix in ("_XLFN.", "_XLWS.", "_XLUDF.", "_XLETA."):
            if raw.startswith(prefix):
                raw = raw[len(prefix) :]
        names.append(raw)
    return names


def _check_formula_safety(
    formula: str,
    sheet_names: list[str],
    handle: ExcelMcpHandle,
) -> tuple[bool, str | None]:
    """Return `(is_safe, error_reason)` using upstream `excel_mcp.formulas.check_formula`."""
    if not formula.startswith("="):
        return True, None
    upper_funcs = set(_extract_called_functions(formula))
    blocked_hit = sorted(upper_funcs & handle.blocked_functions)
    if blocked_hit:
        return False, f"Blocked dangerous Excel function(s): {', '.join(blocked_hit)}"
    if "!" in formula and ("|" in formula or "://" in formula):
        return False, "Blocked external link or DDE expression in formula."

    if handle.available and handle.check_formula is not None:
        try:
            handle.check_formula(formula, sheet_names)
        except handle.unsafe_formula_error as exc:
            return False, str(exc)
        except handle.invalid_formula_error as exc:
            # Syntax error or unknown structure will be surfaced during evaluation too;
            # keep safety distinct from unsupported functions.
            return True, f"syntax:{exc}"
    return True, None


def _parse_range_coords(
    range_ref: str,
    default_sheet: Worksheet,
    workbook: openpyxl.Workbook,
) -> tuple[Worksheet, int, int, int, int]:
    match = _RANGE_REF_RE.match(range_ref.strip())
    if not match:
        raise ValueError(f"Invalid Excel range reference for chart: {range_ref!r}")
    sheet_name, c1, r1, c2, r2 = match.groups()
    ws = workbook[sheet_name] if sheet_name else default_sheet
    min_col = column_index_from_string(c1.upper())
    min_row = int(r1)
    max_col = column_index_from_string((c2 or c1).upper())
    max_row = int(r2 or r1)
    return ws, min_col, min_row, max_col, max_row


def _chart_title_text(chart: Any) -> str | None:
    title = getattr(chart, "title", None)
    if title is None:
        return None
    try:
        tx = title.tx
        if tx and tx.rich:
            parts: list[str] = []
            for para in tx.rich.p:
                for run in para.r:
                    if run.t:
                        parts.append(run.t)
            if parts:
                return "".join(parts)
    except Exception:
        pass
    return str(title) if isinstance(title, str) else None


def _chart_type_label(chart: Any) -> str:
    if isinstance(chart, BarChart):
        return "column" if getattr(chart, "type", "col") == "col" else "bar"
    if isinstance(chart, LineChart):
        return "line"
    if isinstance(chart, PieChart):
        return "pie"
    return type(chart).__name__.lower()


def _apply_header_style(ws: Worksheet, row_idx: int, col_count: int) -> None:
    header_fill = PatternFill(start_color="1F4E78", end_color="1F4E78", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF", name="Calibri", size=11)
    thin = Side(style="thin", color="D9E1F2")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)
    for col_idx in range(1, col_count + 1):
        cell = ws.cell(row=row_idx, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = border


def cells_in(ws: Worksheet, rows: int = MAX_ROWS, columns: int = MAX_COLUMNS) -> list[Any]:
    """The cells that exist, row by row. `ws.cell` and `ws.iter_rows` make all those that stand before one
    typed far away: a single number in column ALL then costs minutes."""
    return [ws._cells[at] for at in sorted(ws._cells) if at[0] <= rows and at[1] <= columns]


def _autofit_columns(ws: Worksheet) -> None:
    widths = dict.fromkeys(range(1, ws.max_column + 1), 10)
    for cell in cells_in(ws):
        text = "" if cell.value is None else str(cell.value)
        if not text.startswith("="):
            widths[cell.column] = max(widths[cell.column], min(len(text) + 4, 42))
    for col_idx, width in widths.items():
        ws.column_dimensions[get_column_letter(col_idx)].width = width


def _add_chart_to_sheet(
    ws: Worksheet,
    workbook: openpyxl.Workbook,
    chart_spec: dict[str, Any],
    warnings: list[str],
) -> None:
    chart_type = str(chart_spec.get("type", "bar")).lower().strip()
    if chart_type not in SUPPORTED_CHART_TYPES:
        warnings.append(
            f"Unsupported Excel chart type {chart_type!r} on sheet '{ws.title}'; "
            f"supported editable types are bar, column, line, and pie."
        )
        return

    values_range = str(chart_spec["valuesRange"])
    val_ws, vmin_c, vmin_r, vmax_c, vmax_r = _parse_range_coords(values_range, ws, workbook)
    data_ref = Reference(val_ws, min_col=vmin_c, min_row=vmin_r, max_col=vmax_c, max_row=vmax_r)
    titles_from_data = bool(chart_spec.get("titlesFromData", True))

    chart: BarChart | LineChart | PieChart
    if chart_type in ("bar", "column"):
        chart = BarChart()
        chart.type = "bar" if chart_type == "bar" else "col"
        chart.style = int(chart_spec.get("style", 10))
    elif chart_type == "line":
        chart = LineChart()
        chart.style = int(chart_spec.get("style", 12))
    else:
        chart = PieChart()

    if chart_spec.get("title"):
        chart.title = str(chart_spec["title"])
    if isinstance(chart, (BarChart, LineChart)):
        if chart_spec.get("xTitle"):
            chart.x_axis.title = str(chart_spec["xTitle"])
        if chart_spec.get("yTitle"):
            chart.y_axis.title = str(chart_spec["yTitle"])

    chart.add_data(data_ref, titles_from_data=titles_from_data)
    if chart_spec.get("categoriesRange"):
        cat_ws, cmin_c, cmin_r, cmax_c, cmax_r = _parse_range_coords(
            str(chart_spec["categoriesRange"]), ws, workbook
        )
        cat_ref = Reference(cat_ws, min_col=cmin_c, min_row=cmin_r, max_col=cmax_c, max_row=cmax_r)
        chart.set_categories(cat_ref)

    chart.width = float(chart_spec.get("widthCm", 15.0))
    chart.height = float(chart_spec.get("heightCm", 9.0))
    anchor = str(chart_spec.get("anchor", "E2"))
    ws.add_chart(chart, anchor)


def excel_evaluate_formulas(
    path: str | Path,
    *,
    policy: PathPolicy,
) -> dict[str, Any]:
    """Calculate workbook formulas locally using upstream `excel-mcp-server` and flag unsupported ones."""
    canonical = policy.resolve_and_check(path, write=False)
    handle = load_excel_mcp()

    wb_formulas = openpyxl.load_workbook(canonical, data_only=False)
    wb_cached = openpyxl.load_workbook(canonical, data_only=True)
    sheet_names = list(wb_formulas.sheetnames)

    engine = (
        handle.engine_cls(wb_cached, wb_formulas, canonical.name)
        if handle.available and handle.engine_cls is not None
        else None
    )

    evaluated: dict[str, dict[str, Any]] = {}
    blocked_formulas: list[dict[str, str]] = []
    uncalculated_cells: list[dict[str, str]] = []
    unsupported_warnings: list[str] = []

    for ws in wb_formulas.worksheets:
        for cell in cells_in(ws):
            raw_val = cell.value
            if not isinstance(raw_val, str) or not raw_val.startswith("="):
                continue
            ref = f"{ws.title}!{cell.coordinate}"
            is_safe, safety_note = _check_formula_safety(raw_val, sheet_names, handle)
            if not is_safe:
                reason = safety_note or "Blocked unsafe Excel formula."
                blocked_formulas.append({"cell": ref, "formula": raw_val, "reason": reason})
                unsupported_warnings.append(f"{ref}: {reason}")
                evaluated[ref] = {
                    "formula": raw_val,
                    "value": None,
                    "status": "blocked",
                    "reason": reason,
                }
                continue

            called = _extract_called_functions(raw_val)
            unknown_fns = [
                fn
                for fn in called
                if handle.available and fn not in handle.functions_registry
            ]

            if engine is None:
                reason = "Upstream excel-mcp-server calculation engine unavailable."
                uncalculated_cells.append({"cell": ref, "formula": raw_val, "reason": reason})
                unsupported_warnings.append(f"{ref}: {reason}")
                evaluated[ref] = {
                    "formula": raw_val,
                    "value": None,
                    "status": "unsupported",
                    "reason": reason,
                }
                continue

            try:
                computed = engine.calculate(ws, cell.row, cell.column)
                json_val = _json_scalar(computed, handle.excel_error_cls)
                if unknown_fns:
                    reason = f"Unsupported Excel function(s): {', '.join(sorted(set(unknown_fns)))}"
                    uncalculated_cells.append({"cell": ref, "formula": raw_val, "reason": reason})
                    unsupported_warnings.append(f"{ref}: {reason}")
                    evaluated[ref] = {
                        "formula": raw_val,
                        "value": json_val,
                        "status": "unsupported",
                        "reason": reason,
                    }
                elif isinstance(computed, handle.excel_error_cls):
                    evaluated[ref] = {
                        "formula": raw_val,
                        "value": json_val,
                        "status": "error",
                    }
                else:
                    evaluated[ref] = {
                        "formula": raw_val,
                        "value": json_val,
                        "status": "calculated",
                    }
            except handle.uncalculable_error as exc:
                reason = f"Uncalculable or unsupported formula ({exc})"
                uncalculated_cells.append({"cell": ref, "formula": raw_val, "reason": reason})
                unsupported_warnings.append(f"{ref}: {reason}")
                evaluated[ref] = {
                    "formula": raw_val,
                    "value": None,
                    "status": "unsupported",
                    "reason": reason,
                }

    return {
        "path": str(canonical),
        "engine": f"excel-mcp-server-{handle.version}" if handle.available else "fallback",
        "declaredCommonFormulas": sorted(DECLARED_COMMON_FORMULAS),
        "supportedFunctionCount": len(handle.functions_registry),
        "evaluated": evaluated,
        "blockedFormulas": blocked_formulas,
        "uncalculatedCells": uncalculated_cells,
        "unsupportedWarnings": unsupported_warnings,
    }


def excel_read(path: str | Path, *, policy: PathPolicy) -> dict[str, Any]:
    """Read sheets, rows, formulas, calculated values, tables, and charts from an XLSX workbook."""
    canonical = policy.resolve_and_check(path, write=False)
    evaluation = excel_evaluate_formulas(canonical, policy=policy)
    wb_formulas = openpyxl.load_workbook(canonical, data_only=False)
    wb_cached = openpyxl.load_workbook(canonical, data_only=True)
    eval_map = evaluation["evaluated"]

    sheets_out: list[dict[str, Any]] = []
    text_summary_lines: list[str] = []

    for ws_f in wb_formulas.worksheets:
        ws_c = wb_cached[ws_f.title]
        rows_data: list[list[Any]] = []
        formulas_map: dict[str, str] = {}
        calc_map: dict[str, Any] = {}

        for row_idx in range(1, ws_f.max_row + 1):
            row_vals: list[Any] = []
            for col_idx in range(1, ws_f.max_column + 1):
                cell_f = ws_f.cell(row=row_idx, column=col_idx)
                cell_c = ws_c.cell(row=row_idx, column=col_idx)
                val_f = cell_f.value
                coord = cell_f.coordinate
                full_ref = f"{ws_f.title}!{coord}"
                if isinstance(val_f, str) and val_f.startswith("="):
                    formulas_map[coord] = val_f
                    calc_val = eval_map.get(full_ref, {}).get("value", cell_c.value)
                    calc_map[coord] = calc_val
                    row_vals.append(calc_val)
                else:
                    norm_val = _json_scalar(val_f, object)
                    row_vals.append(norm_val)
            rows_data.append(row_vals)
            if any(v is not None for v in row_vals):
                text_summary_lines.append(
                    f"{ws_f.title} row {row_idx}: " + " | ".join("" if v is None else str(v) for v in row_vals)
                )

        charts_info = [
            {
                "type": _chart_type_label(chart),
                "title": _chart_title_text(chart),
                "anchor": str(getattr(chart, "anchor", "")),
                "seriesCount": len(getattr(chart, "series", [])),
            }
            for chart in getattr(ws_f, "_charts", [])
        ]
        tables_info = [
            {"name": tbl.name, "ref": tbl.ref}
            for tbl in ws_f.tables.values()
        ]
        sheets_out.append(
            {
                "name": ws_f.title,
                "maxRow": ws_f.max_row,
                "maxColumn": ws_f.max_column,
                "rows": rows_data,
                "formulas": formulas_map,
                "calculatedValues": calc_map,
                "tables": tables_info,
                "charts": charts_info,
            }
        )

    wrapped = UntrustedDataGuard.wrap_untrusted_document(
        "\n".join(text_summary_lines),
        source_path=str(canonical),
        file_type="xlsx",
    )
    return {
        "path": str(canonical),
        "fileName": canonical.name,
        "sha256": sha256_file(canonical),
        "engine": evaluation["engine"],
        "sheets": sheets_out,
        "evaluation": evaluation,
        "unsupportedWarnings": evaluation["unsupportedWarnings"],
        "wrappedText": wrapped,
    }


def _populate_sheet(
    ws: Worksheet,
    workbook: openpyxl.Workbook,
    sheet_spec: dict[str, Any],
    sheet_names: list[str],
    handle: ExcelMcpHandle,
    warnings: list[str],
    *,
    allow_unsafe_formulas: bool = False,
) -> None:
    headers = sheet_spec.get("headers")
    rows = sheet_spec.get("rows", [])
    start_row = int(sheet_spec.get("startRow", 1))
    current_row = start_row

    if headers:
        for col_idx, header in enumerate(headers, start=1):
            ws.cell(row=current_row, column=col_idx, value=header)
        _apply_header_style(ws, current_row, len(headers))
        current_row += 1

    thin = Side(style="thin", color="D9E1F2")
    cell_border = Border(left=thin, right=thin, top=thin, bottom=thin)
    for row_vals in rows:
        for col_idx, value in enumerate(row_vals, start=1):
            if isinstance(value, str) and value.startswith("="):
                is_safe, reason = _check_formula_safety(value, sheet_names, handle)
                if not is_safe and not allow_unsafe_formulas:
                    raise UnsafeExcelFormulaError(reason or f"Unsafe formula rejected: {value}")
            cell = ws.cell(row=current_row, column=col_idx, value=value)
            cell.border = cell_border
        current_row += 1

    for coord, value in (sheet_spec.get("cells") or {}).items():
        if isinstance(value, str) and value.startswith("="):
            is_safe, reason = _check_formula_safety(value, sheet_names, handle)
            if not is_safe and not allow_unsafe_formulas:
                raise UnsafeExcelFormulaError(reason or f"Unsafe formula rejected: {value}")
        ws[coord] = value

    for coord_or_col, fmt in (sheet_spec.get("numberFormats") or {}).items():
        if re.fullmatch(r"[A-Za-z]+", str(coord_or_col)):
            col_idx = column_index_from_string(str(coord_or_col).upper())
            for r_idx in range(start_row + (1 if headers else 0), max(current_row, ws.max_row + 1)):
                ws.cell(row=r_idx, column=col_idx).number_format = str(fmt)
        else:
            ws[str(coord_or_col)].number_format = str(fmt)

    if sheet_spec.get("tableName") and headers and rows:
        end_row = start_row + len(rows)
        end_col = get_column_letter(len(headers))
        table_ref = f"A{start_row}:{end_col}{end_row}"
        table_name = re.sub(r"[^A-Za-z0-9_]", "_", str(sheet_spec["tableName"]))
        if table_name not in ws.tables:
            tbl = Table(displayName=table_name, ref=table_ref)
            tbl.tableStyleInfo = TableStyleInfo(
                name=str(sheet_spec.get("tableStyle", "TableStyleMedium9")),
                showFirstColumn=False,
                showLastColumn=False,
                showRowStripes=True,
                showColumnStripes=False,
            )
            ws.add_table(tbl)

    if sheet_spec.get("freezePanes"):
        ws.freeze_panes = str(sheet_spec["freezePanes"])

    for col_letter, width in (sheet_spec.get("columnWidths") or {}).items():
        ws.column_dimensions[str(col_letter).upper()].width = float(width)
    if not sheet_spec.get("columnWidths"):
        _autofit_columns(ws)

    for chart_spec in sheet_spec.get("charts") or []:
        _add_chart_to_sheet(ws, workbook, chart_spec, warnings)


def excel_create_or_edit(
    path: str | Path,
    spec: dict[str, Any],
    *,
    policy: PathPolicy,
    store: RecoverableFileStore,
    expected_sha256: str | None = None,
) -> dict[str, Any]:
    """Create or edit an XLSX workbook through PathPolicy + FileWriteLock + RecoverableFileStore."""
    canonical = policy.resolve_and_check(path, write=True)
    handle = load_excel_mcp()
    warnings: list[str] = []

    sheet_specs: list[dict[str, Any]] = list(spec.get("sheets") or [])
    if not sheet_specs:
        raise ValueError("Excel spec must include at least one sheet definition in 'sheets'.")

    def _build_workbook(target: Path) -> bytes:
        if target.exists() and not spec.get("overwriteWorkbook", False):
            wb = openpyxl.load_workbook(target)
        else:
            wb = openpyxl.Workbook()
            default_ws = wb.active
            if default_ws is not None:
                default_ws.title = str(sheet_specs[0].get("name", "Sheet1"))

        all_names = list(wb.sheetnames)
        for s_spec in sheet_specs:
            s_name = str(s_spec.get("name", "Sheet1"))
            if s_name not in all_names:
                all_names.append(s_name)

        for idx, s_spec in enumerate(sheet_specs):
            s_name = str(s_spec.get("name", f"Sheet{idx + 1}"))
            if s_name in wb.sheetnames:
                ws = wb[s_name]
            else:
                ws = wb.create_sheet(title=s_name)
            _populate_sheet(ws, wb, s_spec, all_names, handle, warnings)

        buf = io.BytesIO()
        wb.save(buf)
        return buf.getvalue()

    summary = str(spec.get("summary") or f"Updated Excel workbook {canonical.name}")
    receipt = store.write_with_builder(
        canonical,
        _build_workbook,
        summary=summary,
        expected_sha256=expected_sha256,
        unsupported_warnings=warnings,
    )
    evaluation = excel_evaluate_formulas(canonical, policy=policy)
    combined_warnings = list(dict.fromkeys(warnings + evaluation["unsupportedWarnings"]))
    return {
        "receipt": receipt.to_dict(),
        "evaluation": evaluation,
        "unsupportedWarnings": combined_warnings,
    }
