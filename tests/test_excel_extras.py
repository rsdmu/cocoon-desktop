"""What newer Excel writes apart in a file is still there after Cocoon saved it, on the cells it was for."""

from __future__ import annotations

import re
import zipfile
from pathlib import Path
from typing import Any, Callable

import openpyxl
import pytest
from lxml import etree
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.comments import Comment
from openpyxl.formatting.rule import DataBarRule, FormulaRule
from openpyxl.styles import PatternFill
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.formula import ArrayFormula

from cocoon_adapters.excel_model import excel_read_model, excel_write_model
from cocoon_policy import PathPolicy

pytestmark = pytest.mark.filterwarnings("ignore:.*extension is not supported")
X14 = 'xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"'
XM = 'xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"'
XR = 'xmlns:xr="http://schemas.microsoft.com/office/spreadsheetml/2014/revision"'
BAR, FIRST, REPLY, ANA, BO = (f"{{{n * 8}-0000-4000-8000-000000000000}}" for n in "12345")
EXTENSIONS = f"""<extLst>
<ext {X14} uri="{{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}}"><x14:dataValidations {XM} count="2">
<x14:dataValidation {XR} type="list" allowBlank="1" xr:uid="{{99999999-0000-4000-8000-000000000000}}"><x14:formula1><xm:f>Cities!$A$1:$A$3</xm:f></x14:formula1><xm:sqref>D2:D4</xm:sqref></x14:dataValidation>
<x14:dataValidation type="custom"><x14:formula1><xm:f>COUNTIF(Cities!$A$1:$A$3,D3)&gt;0</xm:f></x14:formula1><xm:sqref>E3</xm:sqref></x14:dataValidation>
</x14:dataValidations></ext>
<ext {X14} uri="{{78C0D931-6437-407d-A8EE-F0AAD7539E65}}"><x14:conditionalFormattings>
<x14:conditionalFormatting {XM}><x14:cfRule type="expression" priority="3" id="{{77777777-0000-4000-8000-000000000000}}"><xm:f>B2&gt;Cities!$B$1</xm:f><x14:dxf><fill><patternFill><bgColor rgb="FFFFCC00"/></patternFill></fill></x14:dxf></x14:cfRule><xm:sqref>B2:B4</xm:sqref></x14:conditionalFormatting>
<x14:conditionalFormatting {XM}><x14:cfRule type="dataBar" id="{BAR}"><x14:dataBar minLength="0" maxLength="100"><x14:cfvo type="autoMin"/><x14:cfvo type="autoMax"/></x14:dataBar></x14:cfRule><xm:sqref>B2:B4</xm:sqref></x14:conditionalFormatting>
</x14:conditionalFormattings></ext>
<ext {X14} uri="{{05C60535-1F16-4fd2-B633-F4F36F0B64E0}}"><x14:sparklineGroups {XM}><x14:sparklineGroup displayEmptyCellsAs="gap"><x14:colorSeries rgb="FF376092"/><x14:sparklines>
<x14:sparkline><xm:f>Data!B2:B4</xm:f><xm:sqref>C2</xm:sqref></x14:sparkline><x14:sparkline><xm:f>Data!B3:B4</xm:f><xm:sqref>C3</xm:sqref></x14:sparkline>
</x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext>
<ext {X14} uri="{{A8765BA9-456A-4dab-B4F3-ACF838C121DE}}"><x14:slicerList><x14:slicer xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId9"/></x14:slicerList></ext>
</extLst>"""
TYPED = """<mc:AlternateContent xmlns:x12ac="http://schemas.microsoft.com/office/spreadsheetml/2011/1/ac" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="x12ac"><x12ac:list>"1,5","2,5"</x12ac:list></mc:Choice><mc:Fallback><formula1>"1,5,2,5"</formula1></mc:Fallback></mc:AlternateContent>"""
LINK = f'<extLst><ext {X14} uri="{{B025F937-C7B1-47D3-B67F-A62EFF666E3E}}"><x14:id>{BAR}</x14:id></ext></extLst>'
TALK = f"""<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments">
<threadedComment ref="B3" dT="2026-11-02T10:00:00.00" personId="{ANA}" id="{FIRST}"><text>Is this right?</text></threadedComment>
<threadedComment ref="B3" dT="2026-11-02T11:00:00.00" personId="{BO}" id="{REPLY}" parentId="{FIRST}"><text>Yes.</text></threadedComment></ThreadedComments>"""
PEOPLE = f"""<personList xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><person displayName="Ana" id="{ANA}" userId="a" providerId="None"/><person displayName="Bo" id="{BO}" userId="b" providerId="None"/></personList>"""
MARKS = """<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>"""
Rows = list[list[Any]]


def _part(text: str, part: str, kind: str) -> str:
    return text.replace("</Relationships>", f'<Relationship Id="x{len(part)}" Type="{kind}" Target="/{part}"/></Relationships>')


def _like_excel(plain: Path, target: Path) -> None:
    """openpyxl cannot write what it leaves out, so it is put in by hand, as Excel writes it."""
    first, office = "xl/worksheets/sheet1.xml", "http://schemas.microsoft.com/office/2017/10/relationships"
    with zipfile.ZipFile(plain) as old, zipfile.ZipFile(target, "w") as new:
        for name in old.namelist():
            text = old.read(name)
            if name == first:
                page = text.decode().replace("</dataBar></cfRule>", f"</dataBar>{LINK}</cfRule>").replace("</worksheet>", f"{EXTENSIONS}</worksheet>")
                page = page.replace('<formula1>"1,5,2,5"</formula1>', TYPED)
                assert "x12ac" in page and LINK in page
                text = re.sub(r'<c r="G2"', '<c r="G2" cm="1"', page).encode()
            elif name == "xl/worksheets/_rels/sheet1.xml.rels":
                text = _part(text.decode(), "xl/threadedComments/threadedComment1.xml", f"{office}/threadedComment").encode()
            elif name == "xl/_rels/workbook.xml.rels":
                marked = _part(text.decode(), "xl/metadata.xml", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata")
                text = _part(marked, "xl/persons/person.xml", f"{office}/person").encode()
            new.writestr(name, text)
        for name, text in (("xl/threadedComments/threadedComment1.xml", TALK), ("xl/persons/person.xml", PEOPLE), ("xl/metadata.xml", MARKS)):
            new.writestr(name, text)


@pytest.fixture
def through(tmp_path: Path) -> Callable[..., dict[str, Any]]:
    """Makes the workbook, changes what the page shows, saves, and says what the new file holds."""
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)
    book = openpyxl.Workbook()
    page = book.active
    page.title = "Data"
    for line in [["Month", "Sales", "Trend", "City"], ["May", 12, None, "Laval"], ["June", 15, None, "Gatineau"], ["July", 9, None, "Laval"]]:
        page.append(line)
    page["A6"] = CellRichText("Pay ", TextBlock(InlineFont(b=True), "before Friday "), "please")
    page["G2"] = ArrayFormula("G2:G4", "=_xlfn.UNIQUE(D2:D4)")
    page["B3"].comment = Comment("[Threaded comment]\nIs this right?\nReply:\nYes.", f"tc={FIRST}")
    page.conditional_formatting.add("B2:B4", DataBarRule(start_type="min", end_type="max", color="FF638EC6"))
    page.conditional_formatting.add("D2:D4", FormulaRule(formula=["COUNTIF(Cities!$A$1:$A$3,D2)=0"], fill=PatternFill("solid", bgColor="FFFF0000")))
    plain = DataValidation(type="list", formula1="Cities!$A$1:$A$3")
    plain.add("H2:H4")
    page.add_data_validation(plain)
    typed = DataValidation(type="list", formula1='"1,5,2,5"')
    typed.add("I2:I4")
    page.add_data_validation(typed)
    book.defined_names["Towns"] = DefinedName("Towns", attr_text="Cities!$A$1:$A$3")
    cities = book.create_sheet("Cities")
    for line in [["Laval", 10], ["Gatineau"], ["Rimouski"]]:
        cities.append(line)
    book.save(tmp_path / "plain.xlsx")
    source = tmp_path / "source.xlsx"
    _like_excel(tmp_path / "plain.xlsx", source)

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
    assert "extLst" not in [local(child) for child in root[:-1]] and "xr:uid" not in text and "slicer" not in text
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
