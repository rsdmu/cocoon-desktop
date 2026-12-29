"""What belongs to a row or a column of an Excel file stays with it when the page moved that row or column."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Callable

import openpyxl
import pytest
from openpyxl.chart import AreaChart, Reference
from openpyxl.comments import Comment
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Border, Font, PatternFill, Side
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.formula import ArrayFormula
from openpyxl.worksheet.table import Table
from openpyxl.worksheet.worksheet import Worksheet

from cocoon_adapters.excel_lines import find_moves, line_of
from cocoon_adapters.excel_model import excel_read_model, excel_write_model
from cocoon_policy import PathPolicy

Rows = list[list[Any]]
LINES = [
    ["Item", "Who", "Cost", "Day"],
    ["Rent", "Ana", 900, "May"],
    ["Heat", "Bo", 120, "June"],
    ["Phone", "Cy", 60, "July"],
    ["Section two"],
    ["Paper", "Di", 30, "May"],
    ["Ink", "Ed", 45, "June"],
    ["Total", None, "=SUM(C2:C7)"],
]


@pytest.fixture
def through(tmp_path: Path) -> Callable[..., tuple[openpyxl.Workbook, list[str]]]:
    """Makes the budget, dresses it, changes what the page shows, saves, and reads the file again."""
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)

    def run(dress: Callable[[Worksheet], None], act: Callable[[Rows], None]) -> tuple[openpyxl.Workbook, list[str]]:
        book, source, target = openpyxl.Workbook(), tmp_path / "source.xlsx", tmp_path / "saved.xlsx"
        for line in LINES:
            book.active.append(line)
        book.active.title = "Budget"
        dress(book.active)
        book.save(source)
        sheets = excel_read_model(source, policy=policy)["sheets"]
        act(sheets[0]["rows"])
        spec = {"locale": "en", "sourcePath": str(source), "sheets": [{**sheet, "sourceIndex": i, "charts": []} for i, sheet in enumerate(sheets)]}
        notes = excel_write_model(target, spec, policy=policy)["notes"]
        return openpyxl.load_workbook(target), notes

    return run


def total(rows: Rows, formula: str) -> None:
    """The page moves the addresses in its own formulas."""
    next(cell for row in rows for cell in row if cell and cell.get("formula"))["formula"] = formula


def dressed(ws: Worksheet) -> None:
    ws.merge_cells("A5:D5")
    ws["B3"].comment = Comment("Bo pays in cash", "Ana")
    ws["A4"].hyperlink = "https://example.org/phone"
    ws["C6"].font = Font(italic=True)
    ws["A8"].border = Border(top=Side(style="double"))
    ws.row_dimensions[7].height = 40
    choices = DataValidation(type="list", formula1="=$B$2:$B$4")
    choices.add("B7")
    ws.add_data_validation(choices)
    ws.conditional_formatting.add("A2:D4", FormulaRule(formula=["$C2>100"], fill=PatternFill("solid", bgColor="FFFF0000")))
    ws.parent.defined_names["Paper"] = DefinedName("Paper", attr_text="Budget!$C$6")
    chart = AreaChart()
    chart.add_data(Reference(ws, min_col=3, min_row=2, max_row=7))
    ws.add_chart(chart, "F6")


def seen(book: openpyxl.Workbook) -> dict[str, Any]:
    ws = book["Budget"]
    cells = [cell for row in ws.iter_rows() for cell in row]
    return {
        "merged": [str(area) for area in ws.merged_cells.ranges],
        "note": [c.coordinate for c in cells if c.comment],
        "link": [c.hyperlink.ref for c in cells if c.hyperlink],
        "italic": [c.coordinate for c in cells if c.font.i],
        "line": [c.coordinate for c in cells if c.border.top and c.border.top.style == "double"],
        "height": [r for r, d in ws.row_dimensions.items() if d.height == 40],
        "choices": [(str(v.sqref), v.formula1) for v in ws.data_validations.dataValidation],
        "colours": [(str(group.sqref), group.rules[0].formula) for group in ws.conditional_formatting],
        "name": book.defined_names["Paper"].attr_text,
        "chart": [(chart.series[0].val.numRef.f, chart.anchor._from.row + 1) for chart in ws._charts],
    }


def test_rows_put_in_and_taken_out_carry_everything(through) -> None:
    def act(rows: Rows) -> None:
        rows.insert(6, [{"value": "Water"}, None, {"value": 12}])
        rows.insert(3, [])
        del rows[1]
        total(rows, "=SUM(C2:C8)")

    book, notes = through(dressed, act)
    assert [row[0].value for row in book["Budget"].iter_rows()] == ["Item", "Heat", None, "Phone", "Section two", "Paper", "Water", "Ink", "Total"]
    assert (book["Budget"]["C9"].value, notes) == ("=SUM(C2:C8)", [])
    assert seen(book) == {
        "merged": ["A5:D5"], "note": ["B2"], "link": ["A4"], "italic": ["C6"], "line": ["A9"], "height": [8],
        "choices": [("B8", "=$B$2:$B$4")], "colours": [("A2:D4", ["$C2>100"])], "name": "Budget!$C$6",
        "chart": [("'Budget'!$C$2:$C$8", 6)],
    }  # fmt: skip


def test_a_column_in_the_middle_widens_the_merged_title(through) -> None:
    def act(rows: Rows) -> None:
        for row in rows:
            row.insert(1, None)
        total(rows, "=SUM(D2:D7)")

    book, _ = through(dressed, act)
    assert seen(book) == {
        "merged": ["A5:E5"], "note": ["C3"], "link": ["A4"], "italic": ["D6"], "line": ["A8"], "height": [7],
        "choices": [("C7", "=$C$2:$C$4")], "colours": [("A2:E4", ["$D2>100"])], "name": "Budget!$D$6",
        "chart": [("'Budget'!$D$2:$D$7", 6)],
    }  # fmt: skip


def test_rows_in_another_order_keep_their_own(through) -> None:
    def act(rows: Rows) -> None:
        rows[1:4] = [rows[3], rows[1], rows[2]]

    book, _ = through(dressed, act)
    found = seen(book)
    assert (found["note"], found["link"], found["merged"]) == (["B4"], ["A2"], ["A5:D5"])
    assert (found["colours"], found["choices"]) == ([("A2:D4", ["$C2>100"])], [("B7", "=$B$2:$B$4")])


def test_words_in_a_covered_cell_take_the_merged_area_apart(through) -> None:
    def act(rows: Rows) -> None:
        rows[4] = [{"value": "Section two"}, None, {"value": "typed here"}]

    book, notes = through(dressed, act)
    assert (book["Budget"]["C5"].value, seen(book)["merged"], notes) == ("typed here", [], ["apart"])


def test_other_words_typed_in_the_same_rows_move_nothing(through) -> None:
    """The names go up by one, and the formula of the page says that no row came or went."""

    def act(rows: Rows) -> None:
        rows[1:4] = [rows[2], rows[3], [{"value": "Water"}, {"value": "Flo"}, {"value": 7}, {"value": "May"}]]

    def dress(ws: Worksheet) -> None:
        dressed(ws)
        ws["C8"] = "=SUM(C4:C7)"

    book, _ = through(dress, act)
    assert (seen(book)["note"], book["Budget"]["C8"].value) == (["B3"], "=SUM(C4:C7)")


def test_what_the_page_cannot_read_or_never_showed_follows_too(through) -> None:
    def dress(ws: Worksheet) -> None:
        ws["E1"], ws["E2"] = "=SUM(6:7)", ArrayFormula("E2", "=SUM(C2:C4*2)")
        ws.cell(1, 250).value = "=C7"

    def act(rows: Rows) -> None:
        rows.insert(2, [])
        rows[1][4]["formula"] = "=SUM(C2:C5*2)"
        rows[-1][2]["formula"] = "=SUM(C2:C8)"

    ws = through(dress, act)[0]["Budget"]
    assert (ws["E1"].value, ws.cell(1, 250).value) == ("=SUM(7:8)", "=C8")
    assert (ws["E2"].value.ref, ws["E2"].value.text) == ("E2", "=SUM(C2:C5*2)")


def test_a_table_has_the_titles_of_its_cells_or_is_given_up(through) -> None:
    def dress(ws: Worksheet) -> None:
        table = Table(displayName="Costs", ref="A1:D4")
        table._initialise_columns()
        for column, title in zip(table.tableColumns, LINES[0]):
            column.name = title
        ws.add_table(table)

    def widen(rows: Rows) -> None:
        for row in rows:
            row.insert(1, None)

    book, notes = through(dress, widen)
    table = book["Budget"].tables["Costs"]
    assert (table.ref, table.column_names, notes) == ("A1:E4", ["Item", "Column1", "Who", "Cost", "Day"], [])
    assert book["Budget"]["B1"].value == "Column1"
    book, notes = through(dress, lambda rows: rows.pop(0))
    assert (list(book["Budget"].tables), notes) == ([], ["table"])


def test_a_large_sheet_is_compared_in_a_moment() -> None:
    import time

    old = [line_of({"value": (r * c) % 7} for c in range(1, 41)) for r in range(5000)]
    new = [*old[:9], (), *old[9:3000], *[(-r,) * 40 for r in range(1, 1000)], *old[4000:]]
    start = time.process_time()
    moves = find_moves(old, new, 40)
    assert moves is not None and (moves.rows.at(10), moves.rows.at(4500)) == (11, 4500)
    assert time.process_time() - start < 5
