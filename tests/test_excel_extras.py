"""What newer Excel writes apart in a file is still there after Cocoon saved it, on the cells it was for."""

from __future__ import annotations

import re
import zipfile
from pathlib import Path
from typing import Any, Callable

import openpyxl
import pytest
from lxml import etree
from openpyxl.cell.rich_text import CellRichText

from cocoon_adapters.excel_model import excel_read_model, excel_write_model
from cocoon_policy import PathPolicy
from office_books import BAR, TALK, workbook

pytestmark = pytest.mark.filterwarnings("ignore:.*extension is not supported")


@pytest.fixture
def through(tmp_path: Path) -> Callable[..., dict[str, Any]]:
    """Makes the workbook, changes what the page shows, saves, and says what the new file holds."""
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)
    source = workbook(tmp_path / "source.xlsx")

    def run(act: Callable[[list[dict[str, Any]]], None], again: bool = False) -> dict[str, Any]:
        path, target = source, tmp_path / "saved.xlsx"
        for turn in range(2 if again else 1):
            sheets = [{**sheet, "sourceIndex": i, "charts": []} for i, sheet in enumerate(excel_read_model(path, policy=policy)["sheets"])]
            if not turn:
                act(sheets)
            excel_write_model(target, {"locale": "en", "sourcePath": str(path), "sheets": sheets}, policy=policy)
            path, target = target, tmp_path / "again.xlsx"
        return seen(path)

    return run


def seen(path: Path) -> dict[str, Any]:
    book = openpyxl.load_workbook(path, rich_text=True)  # It opens.
    with zipfile.ZipFile(path) as archive:
        parts = {name: archive.read(name) for name in archive.namelist()}
    assert len(parts) == len(set(parts))
    root = etree.fromstring(parts["xl/worksheets/sheet1.xml"])
    text = parts["xl/worksheets/sheet1.xml"].decode()
    local = lambda element: etree.QName(element).localname  # noqa: E731
    holders = [(local(h.getparent()), [f.text for f in h.getparent().iter("{*}f")], h.text) for h in root.iter("{*}sqref")]
    assert "extLst" not in [local(child) for child in root[:-1]] and ":uid=" not in text
    types = parts["[Content_Types].xml"].decode()
    talk = parts.get("xl/threadedComments/threadedComment1.xml")
    if talk:
        assert "/xl/threadedComments/threadedComment1.xml" in types and "/xl/persons/person.xml" in types and b"Ana" in parts["xl/persons/person.xml"]
    page = book.worksheets[0]
    return {
        "lists": [(f, at) for kind, f, at in holders if kind == "dataValidation"],
        "colours": [(f, at) for kind, f, at in holders if kind == "conditionalFormatting" and f],
        "bars": [root.xpath("count(//*[local-name()='cfRule'][@type='dataBar'])"), len(re.findall(re.escape(BAR), text))],
        "small charts": [(f[0], at) for kind, f, at in holders if kind == "sparkline"],
        "talk": [(one.get("ref"), one[0].text) for one in etree.fromstring(talk)] if talk else [],
        "open": [cell.get("r") for cell in root.iter("{*}c") if cell.get("cm")] if "/xl/metadata.xml" in types else [],
        "bold": [cell.coordinate for row in page.iter_rows() for cell in row if isinstance(cell.value, CellRichText) and str(cell.value) == "Pay before Friday please"],
        "plain": [(str(rule.sqref), rule.formula1) for rule in page.data_validations.dataValidation if rule.formula1],
        "typed": [one.getparent().getparent().getparent().get("sqref") for one in root.iter("{*}list") if one.text == '"1,5","2,5"'],
        "names": {key: name.attr_text for key, name in book.defined_names.items()},
    }


WHOLE = {
    "lists": [(["Cities!$A$1:$A$3"], "D2:D4"), (["COUNTIF(Cities!$A$1:$A$3,D3)>0"], "E3")],
    "colours": [(["B2>Cities!$B$1"], "B2:B4")],
    "bars": [2, 2],
    "small charts": [("Data!B2:B4", "C2"), ("Data!B3:B4", "C3")],
    "talk": [("B3", "Is this right?"), ("B3", "Yes.")],
    "open": ["G2"],
    "bold": ["A6"],
    "plain": [("H2:H4", "Cities!$A$1:$A$3")],
    "typed": ["I2:I4"],
    "names": {"Towns": "Cities!$A$1:$A$3"},
}


def test_one_number_changed_and_everything_is_there_twice_in_a_row(through) -> None:
    def act(sheets: list[dict[str, Any]]) -> None:
        sheets[0]["rows"][1][1] = {"value": 14}

    assert through(act) == WHOLE
    assert through(act, again=True) == WHOLE


def test_rows_put_in_and_taken_out_carry_them(through) -> None:
    def act(sheets: list[dict[str, Any]]) -> None:
        rows = sheets[0]["rows"]
        rows.insert(1, [{"value": "April"}, {"value": 7}])
        assert rows[2][6]["formula"] == "=_xlfn.UNIQUE(D2:D4)"
        rows[2][6]["formula"] = "=_xlfn.UNIQUE(D3:D5)"  # The page moves the addresses in its own formulas.
        sheets[1]["rows"].insert(1, [{"value": "Magog"}])

    found = through(act)
    assert found == {
        **WHOLE,
        "lists": [(["Cities!$A$1:$A$4"], "D3:D5"), (["COUNTIF(Cities!$A$1:$A$4,D4)>0"], "E4")],
        "colours": [(["B3>Cities!$B$1"], "B3:B5")],
        "small charts": [("Data!B3:B5", "C3"), ("Data!B4:B5", "C4")],
        "talk": [("B4", "Is this right?"), ("B4", "Yes.")],
        "open": ["G3"],
        "bold": ["A7"],
        "plain": [("H3:H5", "Cities!$A$1:$A$4")],
        "typed": ["I3:I5"],
        "names": {"Towns": "Cities!$A$1:$A$4"},
    }


def test_a_row_taken_out_takes_its_own_and_leaves_the_others(through) -> None:
    def act(sheets: list[dict[str, Any]]) -> None:
        del sheets[0]["rows"][2]

    found = through(act)
    assert (found["small charts"], found["talk"], found["bold"]) == ([("Data!B2:B3", "C2")], [], ["A5"])
    assert found["lists"] == [(["Cities!$A$1:$A$3"], "D2:D3")]


def test_a_sheet_with_another_name_is_still_read(through) -> None:
    def act(sheets: list[dict[str, Any]]) -> None:
        sheets[1]["name"] = "Towns we serve"

    found = through(act)
    there = "'Towns we serve'!$A$1:$A$3"
    assert found["lists"][0] == ([there], "D2:D4") and found["colours"] == [(["B2>'Towns we serve'!$B$1"], "B2:B4")]
    assert (found["plain"], found["names"]) == ([("H2:H4", there)], {"Towns": there})


def test_a_sheet_taken_out_takes_only_what_read_it(through) -> None:
    def act(sheets: list[dict[str, Any]]) -> None:
        del sheets[1]

    found = through(act)
    assert (found["lists"], found["colours"], found["plain"], found["names"]) == ([], [], [], {})
    assert (found["bars"], found["small charts"], found["talk"]) == (WHOLE["bars"], WHOLE["small charts"], WHOLE["talk"])


@pytest.mark.parametrize(
    ("part", "text", "notes"),
    [
        ("xl/ctrlProps/ctrlProp1.xml", "<formControlPr/>", ["shapes"]),
        ("xl/timelines/timeline1.xml", "<timelines/>", ["shapes"]),
        ("xl/charts/chartEx1.xml", "<chartSpace/>", ["charts", "shapes"]),
        ("xl/drawings/drawing9.xml", '<xdr:wsDr xmlns:xdr="a"><xdr:cxnSp macro=""/></xdr:wsDr>', ["shapes"]),
        ("xl/connections.xml", "<connections/>", ["shapes"]),
        ("xl/threadedComments/threadedComment1.xml", TALK, []),
        ("docProps/custom.xml", "<Properties/>", []),
    ],
)
def test_what_cannot_be_kept_is_told_when_the_file_is_opened(tmp_path: Path, part: str, text: str, notes: list[str]) -> None:
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)
    book, path = openpyxl.Workbook(), tmp_path / "book.xlsx"
    book.active["A1"] = "Rent"
    book.save(path)
    with zipfile.ZipFile(path, "a") as archive:
        archive.writestr(part, text)
    assert excel_read_model(path, policy=policy)["notes"] == notes
