"""What belongs to a row or a column of the original file goes with it, when the page moved that row or column.

The page keeps values, formulas, bold and three colours. The rest is only in the file: notes, links, merged
areas, lists of choices, borders, heights, rules of colour, pictures. It is moved here, once, before the values are written.
"""

from __future__ import annotations

from copy import copy
from typing import Any, Iterable

import openpyxl
from openpyxl.cell.cell import Cell, MergedCell
from openpyxl.chart.data_source import MultiLevelStrRef, NumRef, StrRef
from openpyxl.chart.series import Series
from openpyxl.descriptors.serialisable import Serialisable
from openpyxl.formatting.formatting import ConditionalFormattingList
from openpyxl.styles import Border
from openpyxl.utils import get_column_letter, range_boundaries
from openpyxl.worksheet.cell_range import CellRange, MultiCellRange
from openpyxl.worksheet.dimensions import RowDimension
from openpyxl.worksheet.formula import ArrayFormula, DataTableFormula
from openpyxl.worksheet.merge import MergedCellRange
from openpyxl.worksheet.pagebreak import Break
from openpyxl.worksheet.print_settings import ColRange, PrintArea, RowRange
from openpyxl.worksheet.table import TableColumn
from openpyxl.worksheet.worksheet import Worksheet

from cocoon_adapters.excel_lines import Area, Moves, Shift, find_moves, line_of
from cocoon_adapters.excel_refs import LAST_COLUMN, LAST_ROW, Seat, carry, unread_by_page

Told = dict[tuple[int, int], dict[str, Any] | None]
_SERIES = ("tx", "cat", "val", "xVal", "yVal", "bubbleSize", "errBars")
Rows = list[list[dict[str, Any] | None]]


def follow_page(
    workbook: openpyxl.Workbook, sheets: list[tuple[Worksheet, Told, tuple[int, int], Rows]], *, french: bool
) -> tuple[dict[Worksheet, tuple[int, int]], set[str], dict[str, Moves]]:
    """Puts everything where the page has its row and its column now.

    `sheets`: each sheet of the file that is still there, its cells as they were shown, how far they go, and the
    rows of the page. Gives how far they go now, for the sheets where something moved, codes for what could not be kept,
    and where the rows and columns of each sheet went.
    """
    notes: set[str] = set()
    maps: dict[str, Moves] = {}
    for ws, told, edge, rows in sheets:
        moves = _moves(ws, told, edge, rows)
        if moves:
            maps[ws.title.lower()] = moves
    if maps:
        for ws, _, _, rows in sheets:
            _formulas(ws, rows, maps, notes)
        for ws, _, _, rows in sheets:
            moves = maps.get(ws.title.lower())
            if moves:
                _move_sheet(ws, moves, notes)
                _tables(ws, moves, maps, rows, notes, french=french)
        for ws, _, _, _ in sheets:
            _rules(ws, maps)
        _names(workbook, maps)
        for ws in [*workbook.worksheets, *workbook.chartsheets]:
            for chart in ws._charts:
                _chart(chart, ws.title, maps)
        for ws in workbook.worksheets:
            ws._charts = [chart for chart in ws._charts if not _is_empty(chart)]
    for ws, _, _, rows in sheets:
        _give_way(ws, rows, notes)
    edges = {}
    for ws, _, edge, _ in sheets:
        moves = maps.get(ws.title.lower())
        if moves:
            edges[ws] = (moves.rows.span(1, edge[0]) or (0, 0))[1], (moves.cols.span(1, edge[1]) or (0, 0))[1]
    return edges, notes, maps


def _wanted(rows: Rows, row: int, col: int) -> dict[str, Any]:
    line = rows[row - 1] if 0 < row <= len(rows) else []
    return (line[col - 1] if col <= len(line) else None) or {}


def _holds(cell: dict[str, Any]) -> bool:
    return bool(cell.get("formula") or cell.get("error") or cell.get("value") not in (None, ""))


# --- where it went ---------------------------------------------------------------------------------------


def _moves(ws: Worksheet, told: Told, edge: tuple[int, int], rows: Rows) -> Moves | None:
    old = [line_of(told.get((r, c)) for c in range(1, edge[1] + 1)) for r in range(1, edge[0] + 1)]
    wide = max(map(len, rows), default=0)
    moves = find_moves(old, [line_of(row) for row in rows], wide)
    if moves and moves.rows.old == moves.rows.new and moves.cols.old == moves.cols.new and _typed_over(ws.title, told, rows, moves):
        # As many rows as before, and the formulas say that none came or went: other words were typed in the same rows.
        moves = None
    return moves


def _typed_over(title: str, told: Told, rows: Rows, moves: Moves) -> bool:
    """The page moves the addresses in the formulas it knows. They are the witnesses."""
    if moves.rows.still and moves.cols.still:
        return False
    moved = left = 0
    for (row, col), cell in told.items():
        formula = (cell or {}).get("formula")
        now = moves.at(row, col) if formula else None
        if not now or unread_by_page(formula):
            continue
        new = carry(formula, title, {title.lower(): moves})
        if new != formula:
            there = _wanted(rows, *now).get("formula")
            moved, left = moved + (there == new), left + (there == formula)
        if moved + left > 500:
            break
    return left > moved


# --- the sheet itself --------------------------------------------------------------------------------------


def _move_sheet(ws: Worksheet, moves: Moves, notes: set[str]) -> None:
    merged = []
    for area in ws.merged_cells.ranges:
        first = ws._cells[area.min_row, area.min_col]
        merged.append(((area.min_row, area.min_col, area.max_row, area.max_col), copy(first._style)))
    for at in [at for at, cell in ws._cells.items() if isinstance(cell, MergedCell)]:
        del ws._cells[at]
    ws.merged_cells = MultiCellRange()
    _move_cells(ws, moves)
    _move_heights(ws, moves)
    _move_widths(ws, moves)
    _dress(ws, moves)
    for area, style in merged:
        areas = moves.areas(area)
        if len(areas) > 1:
            notes.add("apart")  # A new order of the rows took its cells to several places.
            continue
        for top, left, bottom, right in areas:
            if (top, left) not in ws._cells or moves.at(area[0], area[1]) != (top, left):
                ws.cell(top, left)._style = copy(style)  # Its first cell was taken out: the next one looks the same.
            if (top, left) != (bottom, right):
                _merge(ws, (top, left, bottom, right))
    _move_page(ws, moves)
    for drawn in [*ws._images, *ws._charts]:
        _move_anchor(drawn.anchor, moves)
    for pivot in ws._pivots:
        first_col, first_row, last_col, last_row = range_boundaries(pivot.location.ref)
        at = moves.at(first_row, first_col)
        if at:
            pivot.location.ref = _ref((*at, at[0] + last_row - first_row, at[1] + last_col - first_col))


def _merge(ws: Worksheet, area: Area) -> None:
    merged = MergedCellRange(ws, _ref(area))
    ws.merged_cells.ranges.add(merged)
    ws._clean_merge_range(merged)


def _ref(area: Area) -> str:
    top, left, bottom, right = area
    return CellRange(min_row=top, min_col=left, max_row=min(bottom, LAST_ROW), max_col=min(right, LAST_COLUMN)).coord


def _move_cells(ws: Worksheet, moves: Moves) -> None:
    lines: dict[int, tuple[int, dict[int, int]] | None] = {}
    places: dict[int, int | None] = {}
    cells = ws._cells
    moved = {}
    for at in list(cells):
        row, col = at
        if col not in lines:
            there = moves.col(col)
            lines[col] = (there, moves.order_in(there)) if there else None
        if row not in places:
            places[row] = moves.rows.at(row)
        line, now = lines[col], places[row]
        if line is None or now is None:
            del cells[at]
            continue
        to = (line[1].get(now, now), line[0])
        if to != at:
            cell = cells.pop(at)
            cell.row, cell.column = to
            if cell.hyperlink is not None:
                cell.hyperlink.ref = cell.coordinate
            moved[to] = cell
    cells.update(moved)


def _move_heights(ws: Worksheet, moves: Moves) -> None:
    dimensions = [(moves.row(row), dimension) for row, dimension in ws.row_dimensions.items()]
    ws.row_dimensions.clear()
    for row, dimension in dimensions:
        if row:
            dimension.index = row
            ws.row_dimensions[row] = dimension


def _move_widths(ws: Worksheet, moves: Moves) -> None:
    dimensions = list(ws.column_dimensions.values())
    ws.column_dimensions.clear()
    for dimension in dimensions:
        dimension.reindex()
        for _, first, _, last in Moves(Shift({1: 1}, 1, 1), moves.cols, moves.col_order).areas((1, dimension.min, 1, dimension.max)):
            piece = copy(dimension)
            piece.min, piece.max, piece.index = first, min(last, LAST_COLUMN), get_column_letter(first)
            ws.column_dimensions[piece.index] = piece


def _dress(ws: Worksheet, moves: Moves) -> None:
    """A new row between two that look the same looks like them, and so does a new column."""
    wide, deep = ws.max_column, ws.max_row
    for new, before, after in _between(moves.rows):
        for col in range(1, wide + 1):
            _dress_cell(ws, (new, col), (before, col), (after, col))
        heights = [ws.row_dimensions[r].height for r in (before, after) if r in ws.row_dimensions]
        if len(heights) == 2 and heights[0] == heights[1] and heights[0] and new not in ws.row_dimensions:
            ws.row_dimensions[new] = RowDimension(ws, index=new, ht=heights[0])
    for new, before, after in _between(moves.cols):
        for row in range(1, deep + 1):
            _dress_cell(ws, (row, new), (row, before), (row, after))


def _between(shift: Shift) -> Iterable[tuple[int, int, int]]:
    fresh = shift.fresh()
    new = set(fresh)
    before = 0
    for place in fresh:
        before = place - 1 if place - 1 not in new else before
        after = place + 1
        while after in new:
            after += 1
        if before:
            yield place, before, after


def _dress_cell(ws: Worksheet, new: tuple[int, int], before: tuple[int, int], after: tuple[int, int]) -> None:
    one, other = ws._cells.get(before), ws._cells.get(after)
    if one is not None and other is not None and new not in ws._cells and one.has_style and one._style == other._style:
        ws._cells[new] = Cell(ws, row=new[0], column=new[1], style_array=copy(one._style))


def _move_page(ws: Worksheet, moves: Moves) -> None:
    """What is printed, where the pages are cut, and the filter."""
    areas = [_ref(area) for r in ws._print_area.ranges for area in moves.areas((r.min_row, r.min_col, r.max_row, r.max_col))]
    ws._print_area = PrintArea([CellRange(area) for area in areas])
    if ws._print_rows:
        span = moves.rows.span(ws._print_rows.min_row, ws._print_rows.max_row)
        ws._print_rows = RowRange(min_row=span[0], max_row=span[1]) if span else None
    if ws._print_cols:
        first, _, last, _ = range_boundaries(f"{ws._print_cols.min_col}1:{ws._print_cols.max_col}1")
        span = moves.cols.span(first, last)
        ws._print_cols = ColRange(min_col=get_column_letter(span[0]), max_col=get_column_letter(span[1])) if span else None
    for breaks, shift in ((ws.row_breaks, moves.rows), (ws.col_breaks, moves.cols)):
        ends = {span[1]: one for one in breaks.brk if (span := shift.span(1, one.id))}
        breaks.brk = [Break(id=end, min=one.min, max=one.max, man=one.man, pt=one.pt) for end, one in sorted(ends.items())]
    if ws.auto_filter.ref and not _move_filter(ws.auto_filter, moves):
        ws.auto_filter.ref = None
        ws.auto_filter.filterColumn = []
        ws.auto_filter.sortState = None


def _move_filter(own: Any, moves: Moves) -> bool:
    """False: its row of titles is gone, and the filter with it."""
    first_col, first_row, last_col, last_row = range_boundaries(own.ref)
    area = _hull(moves.areas((first_row, first_col, last_row, last_col)))
    if area is None or moves.row(first_row) != area[0]:
        return False
    own.ref = _ref(area)
    kept = []
    for column in own.filterColumn:
        there = moves.col(first_col + column.colId)
        if there:
            column.colId = there - area[1]
            kept.append(column)
    own.filterColumn = kept
    _move_sort(own, moves)
    return True


def _move_sort(own: Any, moves: Moves) -> None:
    """The arrow that says by which column the table was sorted."""
    if own.sortState is None:
        return
    for part in [own.sortState, *own.sortState.sortCondition]:
        first_col, first_row, last_col, last_row = range_boundaries(part.ref)
        area = _hull(moves.areas((first_row, first_col, last_row, last_col)))
        if area is None:
            own.sortState = None
            return
        part.ref = _ref(area)


def _hull(areas: list[Area]) -> Area | None:
    if not areas:
        return None
    return min(a[0] for a in areas), min(a[1] for a in areas), max(a[2] for a in areas), max(a[3] for a in areas)


def _move_anchor(anchor: Any, moves: Moves) -> None:
    """A picture or a chart stays on the cells it stood on."""
    start = getattr(anchor, "_from", None)
    if start is None or getattr(anchor, "editAs", None) == "absolute":
        return
    was = (start.row, start.col)
    rows, cols = moves.rows.span(start.row + 1, LAST_ROW), moves.cols.span(start.col + 1, LAST_COLUMN)
    start.row, start.col = (rows[0] if rows else 1) - 1, (cols[0] if cols else 1) - 1
    end = getattr(anchor, "to", None)
    if end is not None:
        rows, cols = moves.rows.span(1, end.row + 1), moves.cols.span(1, end.col + 1)
        grows = anchor.editAs != "oneCell" and rows and cols and rows[1] - 1 > start.row and cols[1] - 1 > start.col
        if grows and rows and cols:
            end.row, end.col = rows[1] - 1, cols[1] - 1
        else:
            end.row, end.col = end.row + start.row - was[0], end.col + start.col - was[1]
    there = moves.col_order.get(start.col + 1, start.col + 1)
    down = moves.order_in(there).get(start.row + 1, start.row + 1)
    for corner in (end, start):
        if corner is not None:
            corner.row, corner.col = corner.row + down - start.row - 1, corner.col + there - start.col - 1


# --- formulas, rules, names, charts ----------------------------------------------------------------------------


def _formulas(ws: Worksheet, rows: Rows, maps: dict[str, Moves], notes: set[str]) -> None:
    """The formulas that the page could not move: those it never showed, and those it cannot read. Before the cells move."""
    moves = maps.get(ws.title.lower())
    for cell in ws._cells.values():
        link = getattr(cell, "hyperlink", None)
        if link is not None and link.location:
            link.location = carry(link.location, ws.title, maps, follow=True)
        if cell.data_type != "f":
            continue
        at = moves.at(cell.row, cell.column) if moves else (cell.row, cell.column)
        if at is None:
            continue
        value = cell.value
        want = _wanted(rows, *at)
        if isinstance(value, DataTableFormula):
            area = moves.areas(_area(value.ref)) if moves else []
            value.ref = _ref(area[0]) if area else value.ref
            value.r1, value.r2 = (r and carry(r, ws.title, maps) for r in (value.r1, value.r2))
        elif isinstance(value, ArrayFormula):
            was = Seat((cell.row, cell.column), at, (True, True))
            sorted_text = carry(value.text or "", ws.title, {ws.title.lower(): moves} if moves else {}, was)
            _array(value, ws.title, maps, at, notes)
            if want.get("formula") == f"={sorted_text.removeprefix('=')}":
                value.text = sorted_text  # In a new order of the rows, it reads its own new row.
            if want.get("formula") and unread_by_page(want["formula"]):
                want["formula"] = carry(want["formula"], ws.title, maps)
        elif not want.get("formula"):
            cell.value = carry(value, ws.title, maps)
        elif unread_by_page(value) and want["formula"].replace("_xlfn.", "") == value.replace("_xlfn.", ""):
            cell.value = carry(value, ws.title, maps)
            want["formula"] = carry(want["formula"], ws.title, maps)


def _area(ref: str) -> Area:
    first_col, first_row, last_col, last_row = range_boundaries(ref)
    return first_row, first_col, last_row, last_col


def _array(value: ArrayFormula, home: str, maps: dict[str, Moves], at: tuple[int, int], notes: set[str]) -> None:
    """A formula with { }: its address says how many cells it fills."""
    value.text = carry(value.text or "", home, maps)
    moves = maps.get(home.lower())
    if moves is None:
        return
    was = _area(value.ref)
    area = next((a for a in moves.areas(was) if a[:2] == at), (*at, *at))
    if (area[2] - area[0], area[3] - area[1]) != (was[2] - was[0], was[3] - was[1]):
        # Excel lets nobody cut one. The first cell keeps it; the others keep the numbers they showed.
        area = (*at, *at)
        notes.add("array")
    value.ref = _ref(area)


def _rules(ws: Worksheet, maps: dict[str, Moves]) -> None:
    """Lists of choices and rules of colour: the cells they are for, and the addresses in their formulas."""
    moves = maps.get(ws.title.lower())
    kept = []
    for rule in ws.data_validations.dataValidation:
        ranges, seat = seat_of(rule.sqref, moves)
        if ranges:
            rule.sqref = MultiCellRange(ranges)
            for name in ("formula1", "formula2"):
                text = getattr(rule, name)
                if text:
                    setattr(rule, name, carry(text, ws.title, maps, seat))
            if "#REF!" not in f"{rule.formula1}{rule.formula2}":
                kept.append(rule)  # Else the cells it read were taken out: it can say nothing any more.
    ws.data_validations.dataValidation = kept
    colours = ConditionalFormattingList()
    for group in ws.conditional_formatting:
        ranges, seat = seat_of(group.sqref, moves)
        for rule in group.rules if ranges else ():
            scales = [scale for scale in (rule.colorScale, rule.dataBar, rule.iconSet) if scale]
            points = [point for scale in scales for point in scale.cfvo if point.type == "formula" and point.val]
            rule.formula = [carry(text, ws.title, maps, seat) for text in rule.formula]
            for point in points:
                point.val = carry(str(point.val), ws.title, maps, seat)
            if "#REF!" not in "".join([*rule.formula, *(str(point.val) for point in points)]):
                colours.add(" ".join(ranges), rule)
    ws.conditional_formatting = colours


def seat_of(cells: MultiCellRange, moves: Moves | None) -> tuple[list[str], Seat | None]:
    areas = [(r.min_row, r.min_col, r.max_row, r.max_col) for r in cells.ranges]
    if moves is None or not areas:
        return [r.coord for r in cells.ranges], None
    now = [area for one in areas for area in moves.areas(one)]
    was, there = _hull(areas), _hull(now)
    if was is None or there is None:
        return [], None
    return [_ref(area) for area in now], Seat(was[:2], there[:2], (was[2] > was[0], was[3] > was[1]))


def _names(workbook: openpyxl.Workbook, maps: dict[str, Moves]) -> None:
    for home, names in [("", workbook.defined_names), *((ws.title, ws.defined_names) for ws in workbook.worksheets)]:
        for name in names.values():
            if name.attr_text:
                name.attr_text = carry(name.attr_text, home, maps, follow=True)
    for ws in workbook.worksheets:
        for pivot in ws._pivots:
            source = pivot.cache.cacheSource.worksheetSource if pivot.cache and pivot.cache.cacheSource else None
            moves = maps.get(source.sheet.lower()) if source and source.sheet and source.ref else None
            area = _hull(moves.areas(_area(source.ref))) if moves else None
            if area:
                source.ref = _ref(area)


def _chart(part: Any, home: str, maps: dict[str, Moves]) -> None:
    if isinstance(part, (NumRef, StrRef, MultiLevelStrRef)):
        part.f = part.f and carry(part.f, home, maps)
        return
    for other in getattr(part, "_charts", ()):
        if other is not part:
            _chart(other, home, maps)
    # A series of openpyxl names its parts only while it is written.
    for name in _SERIES if isinstance(part, Series) else getattr(part, "__elements__", ()):
        value = getattr(part, name, None)
        for one in value if isinstance(value, (list, tuple)) else (value,):
            if isinstance(one, Serialisable):
                _chart(one, home, maps)


def _is_empty(chart: Any) -> bool:
    """None of its values are left: the page takes such a chart out too."""
    values = [getattr(one, "val", None) or getattr(one, "yVal", None) for part in chart._charts for one in part.ser]
    return bool(values) and all(v is not None and v.numRef is not None and v.numRef.f == "#REF!" for v in values)


# --- tables and merged areas -----------------------------------------------------------------------------------


def _tables(ws: Worksheet, moves: Moves, maps: dict[str, Moves], rows: Rows, notes: set[str], *, french: bool) -> None:
    """Excel repairs a file whose table does not say its own titles: each column of it needs the words of its first cell."""
    for key, table in list(dict.items(ws.tables)):
        was = _area(table.ref)
        areas = moves.areas(was)
        titled = table.headerRowCount != 0
        if not areas:
            del ws.tables[key]
            continue
        top, left, bottom, right = areas[0]
        total = table.totalsRowCount if table.totalsRowCount and moves.row(was[2]) == bottom else None
        if len(areas) > 1 or bottom - top < titled + bool(total) or (titled and moves.row(was[0]) != top):
            del ws.tables[key]
            notes.add("table")
            continue
        table.ref, table.totalsRowCount = _ref(areas[0]), total
        if table.autoFilter and not _move_filter(table.autoFilter, moves):
            table.autoFilter = None
        _move_sort(table, moves)
        columns = {moves.col(col): column for col, column in enumerate(table.tableColumns, was[1])}
        last = max((column.id for column in table.tableColumns), default=0)
        made, taken = [], set()
        for col in range(left, right + 1):
            column = columns.get(col)
            if column is None:
                last += 1
                column = TableColumn(id=last, name="")
            for formula in (column.calculatedColumnFormula, column.totalsRowFormula):
                if formula is not None and formula.attr_text:
                    formula.attr_text = carry(formula.attr_text, ws.title, maps)
            if titled:
                column.name = _title(rows, top, col, taken, "Colonne" if french else "Column")
            made.append(column)
        table.tableColumns = made


def _title(rows: Rows, row: int, col: int, taken: set[str], word: str) -> str:
    """The title of a column of a table. Excel wants one, and no two alike: a new column gets the one that Excel gives."""
    want = _wanted(rows, row, col)
    title = str(want.get("value") or "")
    if not title or title.lower() in taken:
        number = 1
        while f"{title or word}{number}".lower() in taken:
            number += 1
        title = f"{title or word}{number}"
        while len(rows) < row:
            rows.append([])
        line = rows[row - 1]
        line.extend([None] * (col - len(line)))
        line[col - 1] = {**want, "value": title}
    taken.add(title.lower())
    return title


def _give_way(ws: Worksheet, rows: Rows, notes: set[str]) -> None:
    """Only the first cell of a merged area is seen in Excel. When the page has words in another, the area is taken apart."""
    for area in list(ws.merged_cells.ranges):
        inside = [
            (row, col)
            for row in range(area.min_row, min(area.max_row, len(rows)) + 1)
            for col in range(area.min_col, min(area.max_col, len(rows[row - 1])) + 1)
            if (row, col) != (area.min_row, area.min_col)
        ]
        if not any(_holds(_wanted(rows, *at)) for at in inside):
            continue
        first = ws._cells[area.min_row, area.min_col]
        ws.merged_cells.ranges.remove(area)
        for at in [at for at in area.cells if isinstance(ws._cells.get(at), MergedCell)]:
            side: Border = copy(ws._cells[at].border)
            ws._cells[at] = cell = Cell(ws, row=at[0], column=at[1], style_array=copy(first._style))
            cell.border = side
        notes.add("apart")
