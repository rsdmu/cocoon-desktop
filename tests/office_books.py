"""Workbooks as Excel writes them, with the parts that openpyxl cannot write.

`python tests/office_books.py <folder>` makes them, saves each one through Cocoon and leaves both there, for
Microsoft's own checker (`scripts/office_check`): what our own code reads back is no proof of what Office accepts.
"""

from __future__ import annotations

import re
import sys
import zipfile
from pathlib import Path
from typing import Any, Callable, Iterable

import openpyxl
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from openpyxl.comments import Comment
from openpyxl.formatting.rule import DataBarRule, FormulaRule
from openpyxl.styles import Color, PatternFill
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.formula import ArrayFormula

X14 = 'xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"'
XM = 'xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"'
XR = 'xmlns:xr="http://schemas.microsoft.com/office/spreadsheetml/2014/revision"'
MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
TALKS = "http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"
OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
BAR, FIRST, REPLY, ANA, BO = (f"{{{n * 8}-0000-4000-8000-000000000000}}" for n in "12345")

KINDS = ("lists", "colours", "small charts", "bold", "talk", "typed", "open")
_RULE = f"""<x14:conditionalFormatting {XM}><x14:cfRule type="expression" priority="3" id="{{77777777-0000-4000-8000-000000000000}}"><xm:f>B2&gt;Cities!$B$1</xm:f><x14:dxf><fill><patternFill><bgColor rgb="FFFFCC00"/></patternFill></fill></x14:dxf></x14:cfRule><xm:sqref>B2:B4</xm:sqref></x14:conditionalFormatting>"""
_BAR = f"""<x14:conditionalFormatting {XM}><x14:cfRule type="dataBar" id="{BAR}"><x14:dataBar minLength="0" maxLength="100"><x14:cfvo type="autoMin"/><x14:cfvo type="autoMax"/></x14:dataBar></x14:cfRule><xm:sqref>B2:B4</xm:sqref></x14:conditionalFormatting>"""
_EXTENSIONS = {
    "lists": f"""<ext {X14} uri="{{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}}"><x14:dataValidations {XM} count="2">
<x14:dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" xr:uid="{{99999999-0000-4000-8000-000000000000}}"><x14:formula1><xm:f>Cities!$A$1:$A$3</xm:f></x14:formula1><xm:sqref>D2:D4</xm:sqref></x14:dataValidation>
<x14:dataValidation type="custom" allowBlank="1" showInputMessage="1" showErrorMessage="1" xr:uid="{{88888888-0000-4000-8000-000000000000}}"><x14:formula1><xm:f>COUNTIF(Cities!$A$1:$A$3,D3)&gt;0</xm:f></x14:formula1><xm:sqref>E3</xm:sqref></x14:dataValidation>
</x14:dataValidations></ext>""",
    "colours": f"""<ext {X14} uri="{{78C0D931-6437-407d-A8EE-F0AAD7539E65}}"><x14:conditionalFormattings>{_RULE}{_BAR}</x14:conditionalFormattings></ext>""",
    "small charts": f"""<ext {X14} uri="{{05C60535-1F16-4fd2-B633-F4F36F0B64E0}}"><x14:sparklineGroups {XM}><x14:sparklineGroup displayEmptyCellsAs="gap" xr2:uid="{{66666666-0000-4000-8000-000000000000}}"><x14:colorSeries rgb="FF376092"/><x14:colorNegative rgb="FFD00000"/><x14:colorAxis rgb="FF000000"/><x14:colorMarkers rgb="FFD00000"/><x14:colorFirst rgb="FFD00000"/><x14:colorLast rgb="FFD00000"/><x14:colorHigh rgb="FFD00000"/><x14:colorLow rgb="FFD00000"/><x14:sparklines>
<x14:sparkline><xm:f>Data!B2:B4</xm:f><xm:sqref>C2</xm:sqref></x14:sparkline><x14:sparkline><xm:f>Data!B3:B4</xm:f><xm:sqref>C3</xm:sqref></x14:sparkline>
</x14:sparklines></x14:sparklineGroup></x14:sparklineGroups></ext>""",
}
EXTENSIONS = f"<extLst>{''.join(_EXTENSIONS.values())}</extLst>"
_ROOT = f'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" {MC} mc:Ignorable="xr xr2" {XR} xmlns:xr2="http://schemas.microsoft.com/office/spreadsheetml/2015/revision2">'
_TYPED = f"""<mc:AlternateContent xmlns:x12ac="http://schemas.microsoft.com/office/spreadsheetml/2011/1/ac" {MC}><mc:Choice Requires="x12ac"><x12ac:list>"1,5","2,5"</x12ac:list></mc:Choice><mc:Fallback><formula1>"1,5,2,5"</formula1></mc:Fallback></mc:AlternateContent>"""
_LINK = f'<extLst><ext {X14} uri="{{B025F937-C7B1-47D3-B67F-A62EFF666E3E}}"><x14:id>{BAR}</x14:id></ext></extLst>'
TALK = f"""<ThreadedComments xmlns="{TALKS}" xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><threadedComment ref="B3" dT="2026-11-02T10:00:00.00" personId="{ANA}" id="{FIRST}"><text>Is this right?</text></threadedComment><threadedComment ref="B3" dT="2026-11-02T11:00:00.00" personId="{BO}" id="{REPLY}" parentId="{FIRST}"><text>Yes.</text></threadedComment></ThreadedComments>"""
_PEOPLE = f"""<personList xmlns="{TALKS}" xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><person displayName="Ana" id="{ANA}" userId="Ana" providerId="None"/><person displayName="Bo" id="{BO}" userId="Bo" providerId="None"/></personList>"""
_NOTICE = "[Threaded comment]\n\nYour version of Excel allows you to read this threaded comment; however, any edits to it will get removed if the file is opened in a newer version of Excel. Learn more: https://go.microsoft.com/fwlink/?linkid=870924\n\nComment:\n    Is this right?\nReply:\n    Yes."
_MARKS = """<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>"""
_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'


def _with_part(parts: dict[str, str | bytes], owner: str, part: str, text: str, kind: str, content_type: str) -> None:
    rels = f"{Path(owner).parent.as_posix()}/_rels/{Path(owner).name}.rels"
    parts[part] = _HEAD + text
    parts[rels] = str(parts[rels]).replace("</Relationships>", f'<Relationship Id="rId{70 + len(parts)}" Type="{kind}" Target="/{part}"/></Relationships>')
    parts["[Content_Types].xml"] = str(parts["[Content_Types].xml"]).replace("</Types>", f'<Override PartName="/{part}" ContentType="{content_type}"/></Types>')


def workbook(target: Path, kinds: Iterable[str] = KINDS) -> Path:
    """Three months, their cities on another sheet, and what newer Excel writes apart; `kinds`: only these of it."""
    kinds = set(kinds)
    book = openpyxl.Workbook()
    page = book.active
    page.title = "Data"
    for line in [["Month", "Sales", "Trend", "City"], ["May", 12, None, "Laval"], ["June", 15, None, "Gatineau"], ["July", 9, None, "Laval"]]:
        page.append(line)
    cities = book.create_sheet("Cities")
    for line in [["Laval", 10], ["Gatineau"], ["Rimouski"]]:
        cities.append(line)
    if "bold" in kinds:
        own = {"rFont": "Calibri", "family": 2, "sz": 11, "color": Color(theme=1), "scheme": "minor"}
        page["A6"] = CellRichText("Pay ", TextBlock(InlineFont(b=True, **own), "before Friday "), TextBlock(InlineFont(**own), "please"))
    if "open" in kinds:
        page["G2"] = ArrayFormula("G2:G3", "=_xlfn.UNIQUE(D2:D4)")
    if "talk" in kinds:
        page["B3"].comment = Comment(_NOTICE, f"tc={FIRST}")
    if "colours" in kinds:
        page.conditional_formatting.add("B2:B4", DataBarRule(start_type="min", end_type="max", color="FF638EC6"))
        page.conditional_formatting.add("D2:D4", FormulaRule(formula=["COUNTIF(Cities!$A$1:$A$3,D2)=0"], fill=PatternFill("solid", bgColor="FFFF0000")))
    for kind, words, cells in (("lists", "Cities!$A$1:$A$3", "H2:H4"), ("typed", '"1,5,2,5"', "I2:I4")):
        if kind in kinds:
            rule = DataValidation(type="list", formula1=words)
            rule.add(cells)
            page.add_data_validation(rule)
    book.defined_names["Towns"] = DefinedName("Towns", attr_text="Cities!$A$1:$A$3")
    book.save(target)
    with zipfile.ZipFile(target) as archive:
        parts: dict[str, str | bytes] = {name: archive.read(name).decode() for name in archive.namelist()}
    first = "xl/worksheets/sheet1.xml"
    text = re.sub(r"<worksheet[^>]*>", _ROOT, str(parts[first]), count=1).replace("</dataBar></cfRule>", f"</dataBar>{_LINK}</cfRule>")
    text = text.replace('<formula1>"1,5,2,5"</formula1>', _TYPED)
    apart = "".join(extension for kind, extension in _EXTENSIONS.items() if kind in kinds)
    parts[first] = text.replace("</worksheet>", f"<extLst>{apart}</extLst></worksheet>" if apart else "</worksheet>")
    if "talk" in kinds:
        notes = next(name for name in parts if name.startswith("xl/comments/"))
        root = f'<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" {MC} mc:Ignorable="xr" {XR}>'
        parts[notes] = re.sub(r"<comments[^>]*>", root, str(parts[notes]), count=1).replace("<comment ", f'<comment xr:uid="{FIRST}" ')
        newer = "http://schemas.microsoft.com/office/2017/10/relationships"
        _with_part(parts, first, "xl/threadedComments/threadedComment1.xml", TALK, f"{newer}/threadedComment", "application/vnd.ms-excel.threadedcomments+xml")
        _with_part(parts, "xl/workbook.xml", "xl/persons/person.xml", _PEOPLE, f"{newer}/person", "application/vnd.ms-excel.person+xml")
    if "open" in kinds:
        parts[first] = str(parts[first]).replace('<c r="G2"', '<c r="G2" cm="1"')
        _with_part(parts, "xl/workbook.xml", "xl/metadata.xml", _MARKS, f"{OFFICE}/sheetMetadata", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml")
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in parts.items():
            archive.writestr(name, content)
    return target


# --- all of them, saved through Cocoon -------------------------------------------------------------------------------


def through(source: Path, target: Path, act: Callable[[list[dict[str, Any]]], None]) -> None:
    from cocoon_adapters.excel_model import excel_read_model, excel_write_model
    from cocoon_policy import PathPolicy

    policy = PathPolicy()
    policy.grant(source.parent, read_only=False)
    sheets = [{**sheet, "sourceIndex": i, "charts": []} for i, sheet in enumerate(excel_read_model(source, policy=policy)["sheets"])]
    act(sheets)
    excel_write_model(target, {"locale": "en", "sourcePath": str(source), "sheets": sheets}, policy=policy)


def one_number(sheets: list[dict[str, Any]]) -> None:
    sheets[0]["rows"][1][1] = {"value": 14}


def rows_and_name(sheets: list[dict[str, Any]]) -> None:
    rows = sheets[0]["rows"]
    rows.insert(1, [{"value": "April"}, {"value": 7}])
    for cell in rows[2]:
        if cell and cell.get("formula"):  # The page moves the addresses in its own formulas.
            cell["formula"] = cell["formula"].replace("D2:D4", "D3:D5")
    sheets[1]["name"] = "Towns we serve"


def main(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for kinds in [*((kind,) for kind in KINDS), KINDS]:
        name = kinds[0].replace(" ", "-") if len(kinds) == 1 else "all"
        source = workbook(folder / f"{name}-0-source.xlsx", kinds)
        through(source, folder / f"{name}-1-one-number.xlsx", one_number)
        through(source, folder / f"{name}-2-rows-and-name.xlsx", rows_and_name)


if __name__ == "__main__":
    here = Path(__file__).resolve().parents[1]
    sys.path[:0] = [str(here / "packages/adapters/office_python"), str(here / "packages/policy")]
    main(Path(sys.argv[1]).resolve())
