"""What newer Excel writes apart in a file, and openpyxl leaves out when it saves.

Small charts in cells, lists of choices and rules of colour that look at another sheet, typed lists with a comma in
one of their words, comments that are a conversation, and the mark of a formula that fills as many cells as it needs. They are taken from the original
file once the new one is written, on the cells where their rows and columns are now.
"""

from __future__ import annotations

import posixpath
import re
import zipfile
from copy import deepcopy
from pathlib import Path
from typing import Iterator

from lxml import etree
from openpyxl.utils import get_column_letter
from openpyxl.utils.cell import coordinate_to_tuple
from openpyxl.worksheet.cell_range import MultiCellRange

from cocoon_adapters.excel_lines import Moves
from cocoon_adapters.excel_moved import seat_of
from cocoon_adapters.excel_names import reads_one_of, rename_in_formula
from cocoon_adapters.excel_refs import carry

_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_X14 = "http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"
_XM = "http://schemas.microsoft.com/office/excel/2006/main"
_RELS = "http://schemas.openxmlformats.org/package/2006/relationships"
_OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_TYPES = "http://schemas.openxmlformats.org/package/2006/content-types"
_THREADED = "http://schemas.microsoft.com/office/2017/10/relationships/threadedComment"
_PERSON = "http://schemas.microsoft.com/office/2017/10/relationships/person"
_METADATA = f"{_OFFICE}/sheetMetadata"
_MC = "http://schemas.openxmlformats.org/markup-compatibility/2006"
_XR = "http://schemas.microsoft.com/office/spreadsheetml/2014/revision"
_NS = {"m": _MAIN, "x14": _X14, "xm": _XM, "r": _RELS, "mc": _MC}
# Whole in themselves: they name no other part of the file.
_LISTS, _COLOURS, _SMALL_CHARTS = "{CCE6A557-97BC-4B89-ADB6-D9C93CAAB3DF}", "{78C0D931-6437-407D-A8EE-F0AAD7539E65}", "{05C60535-1F16-4FD2-B633-F4F36F0B64E0}"
_BAR_LINK = "{B025F937-C7B1-47D3-B67F-A62EFF666E3E}"
_APART = re.compile(rb"extLst|x12ac| cm=")
# Marks of who changed what in Excel. They mean nothing in a file that Cocoon wrote, and old versions refuse them there.
_REVISION = re.compile(r"\{http://schemas\.microsoft\.com/office/spreadsheetml/\d+/revision\d*\}")

# Parts that no save of ours keeps. The person is told when the file is opened.
_LOST_PARTS = re.compile(
    r"xl/(?:slicers|slicerCaches|timelines|timelineCaches|externalLinks|embeddings|ctrlProps|activeX|richData|featurePropertyBag|queryTables|model)/|xl/connections\.xml$"
)
_LOST_DRAWINGS = re.compile(rb"<(?:\w+:)?(?:sp|grpSp|cxnSp)[ >]")
_LOST_IN_SHEET = re.compile(rb"<(?:\w+:)?(?:legacyDrawingHF|picture|controls|oleObjects)[ >]")


def lost_on_save(archive: zipfile.ZipFile) -> set[str]:
    """Codes for what the file holds and a save cannot keep."""
    names = archive.namelist()
    notes = {"shapes"} if any(map(_LOST_PARTS.match, names)) else set()
    if any(name.startswith("xl/charts/chartEx") or name.startswith("xl/charts/chartex") for name in names):
        notes |= {"charts", "shapes"}  # A waterfall, a map, a funnel: neither shown nor kept.
    for name in names:
        if "shapes" in notes:
            break
        looked_for = _LOST_DRAWINGS if name.startswith("xl/drawings/drawing") else _LOST_IN_SHEET if name.startswith("xl/worksheets/sheet") else None
        if (looked_for and looked_for.search(archive.read(name))) or re.match(r"xl/media/.*\.(?:emf|wmf)$", name, re.IGNORECASE):
            notes.add("shapes")
    return notes


class _Pack:
    """The parts of a workbook."""

    def __init__(self, path: Path) -> None:
        self.path = path
        with zipfile.ZipFile(path) as archive:
            self.parts = {info.filename: archive.read(info) for info in archive.infolist() if not info.is_dir()}

    def tree(self, part: str) -> etree._Element:
        return etree.fromstring(self.parts[part], etree.XMLParser(resolve_entities=False, no_network=True, huge_tree=True))

    def put(self, part: str, root: etree._Element) -> None:
        self.parts[part] = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)

    @staticmethod
    def _rels_of(part: str) -> str:
        folder, name = posixpath.split(part)
        return f"{folder}/_rels/{name}.rels"

    def linked(self, part: str) -> Iterator[tuple[str, str, str]]:
        """The parts it names: identifier, kind, path."""
        rels = self._rels_of(part)
        if rels in self.parts:
            for rel in self.tree(rels).iterfind("r:Relationship", _NS):
                if rel.get("TargetMode") != "External":
                    target = rel.get("Target", "")
                    path = target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join(posixpath.dirname(part), target))
                    yield rel.get("Id", ""), rel.get("Type", ""), path

    def one(self, part: str, kind: str) -> str | None:
        return next((path for _, found, path in self.linked(part) if found == kind and path in self.parts), None)

    def add(self, owner: str, part: str, content: bytes, kind: str, content_type: str) -> None:
        self.parts[part] = content
        rels = self._rels_of(owner)
        root = self.tree(rels) if rels in self.parts else etree.Element(f"{{{_RELS}}}Relationships", nsmap={None: _RELS})
        etree.SubElement(root, f"{{{_RELS}}}Relationship", Id=f"cocoon{len(root) + 1}", Type=kind, Target=f"/{part}")
        self.put(rels, root)
        types = self.tree("[Content_Types].xml")
        etree.SubElement(types, f"{{{_TYPES}}}Override", PartName=f"/{part}", ContentType=content_type)
        self.put("[Content_Types].xml", types)

    def sheets(self) -> dict[str, str]:
        paths = {key: path for key, _, path in self.linked("xl/workbook.xml")}
        found = self.tree("xl/workbook.xml").iterfind("m:sheets/m:sheet", _NS)
        return {sheet.get("name", ""): paths.get(sheet.get(f"{{{_OFFICE}}}id", ""), "") for sheet in found}

    def save(self) -> None:
        with zipfile.ZipFile(self.path, "w", zipfile.ZIP_DEFLATED) as archive:
            for name, content in self.parts.items():
                archive.writestr(name, content)


class _Sheet:
    """One sheet of the original file, and where its cells and the sheets it reads are now."""

    def __init__(self, title: str, maps: dict[str, Moves], renamed: dict[str, str], gone: set[str]) -> None:
        self.title, self.maps, self.renamed, self.gone = title, maps, renamed, gone
        self.moves = maps.get(title.lower())

    def at(self, ref: str) -> str | None:
        row, col = coordinate_to_tuple(ref)
        now = self.moves.at(row, col) if self.moves else (row, col)
        return f"{get_column_letter(now[1])}{now[0]}" if now else None

    def follow(self, holder: etree._Element, *, absolute: bool = False) -> bool:
        """Its cells and its formulas, where they are now. False when nothing is left for it to say."""
        cells = holder.find("xm:sqref", _NS)
        if cells is None or not (cells.text or "").strip():
            return False
        ranges, seat = seat_of(MultiCellRange(cells.text), self.moves)
        cells.text = " ".join(ranges)
        rules = holder.findall("x14:cfRule", _NS)
        for rule in rules or [holder]:
            texts = [f for f in rule.iter(f"{{{_XM}}}f") if f.text]
            now = [carry(f.text, self.title, self.maps, None if absolute else seat) for f in texts]
            if any(("#REF!" in new and "#REF!" not in f.text) or reads_one_of(new, self.gone) for f, new in zip(texts, now)):
                if rule is holder:
                    return False
                holder.remove(rule)
                continue
            for f, new in zip(texts, now):
                f.text = rename_in_formula(new, self.renamed)
        return bool(ranges) and (not rules or holder.find("x14:cfRule", _NS) is not None)


def _clean(ext: etree._Element) -> etree._Element:
    ext = deepcopy(ext)
    for element in ext.iter(etree.Element):
        for name in [name for name in element.attrib if _REVISION.match(name)]:
            del element.attrib[name]
    return ext


def _extension(ext: etree._Element, sheet: _Sheet, bars: dict[str, bool]) -> etree._Element | None:
    """The same extension on the cells of the new file; None when nothing of it is left. `bars`: is the rule it completes still there?"""
    kind = (ext.get("uri") or "").upper()
    if kind not in (_LISTS, _COLOURS, _SMALL_CHARTS) or len(ext) != 1:
        return None
    ext = _clean(ext)
    whole = ext[0]
    if kind == _SMALL_CHARTS:
        for group in whole.findall("x14:sparklineGroup", _NS):
            dates = group.find("xm:f", _NS)
            if dates is not None and dates.text:
                dates.text = rename_in_formula(carry(dates.text, sheet.title, sheet.maps), sheet.renamed)
                if "#REF!" in dates.text or reads_one_of(dates.text, sheet.gone):
                    group.remove(dates)
                    group.attrib.pop("dateAxis", None)
            for small in group.findall("x14:sparklines/x14:sparkline", _NS):
                if not sheet.follow(small, absolute=True):
                    small.getparent().remove(small)
            if group.find("x14:sparklines/x14:sparkline", _NS) is None:
                whole.remove(group)
    else:
        for rule in whole.findall("x14:conditionalFormatting/x14:cfRule", _NS):
            if not bars.get(rule.get("id", ""), True):
                rule.getparent().remove(rule)
        for holder in list(whole):
            if not sheet.follow(holder) or (kind == _COLOURS and holder.find("x14:cfRule", _NS) is None):
                whole.remove(holder)
        if whole.get("count"):
            whole.set("count", str(len(whole)))
    return ext if len(whole) else None


def _link_bars(old: etree._Element, new: etree._Element) -> dict[str, bool]:
    """A coloured bar is one rule in two places, tied by an identifier. Ties the rule of the new file again."""
    there = {rule.get("priority"): rule for rule in new.iterfind("m:conditionalFormatting/m:cfRule", _NS) if rule.get("type") == "dataBar"}
    found = {}
    for link in old.iterfind("m:conditionalFormatting/m:cfRule/m:extLst/m:ext/x14:id", _NS):
        ext = link.getparent()
        rule = there.get(ext.getparent().getparent().get("priority"))
        found[link.text or ""] = rule is not None
        if rule is not None and (ext.get("uri") or "").upper() == _BAR_LINK and rule.find("m:extLst", _NS) is None:
            etree.SubElement(rule, f"{{{_MAIN}}}extLst").append(_clean(ext))
    return found


def _typed_lists(old: etree._Element, new: etree._Element, sheet: _Sheet) -> None:
    """A list typed as « 1,5; 2,5 »: a comma in a word is written in a newer way, and openpyxl leaves the list empty."""
    rules = [rule for rule in old.iterfind("m:dataValidations/m:dataValidation", _NS) if rule.find("mc:AlternateContent", _NS) is not None]
    left = [rule for rule in rules if seat_of(MultiCellRange(rule.get("sqref", "")), sheet.moves)[0]]
    empty = [rule for rule in new.iterfind("m:dataValidations/m:dataValidation", _NS) if rule.get("type") == "list" and rule.find("m:formula1", _NS) is None]
    if len(left) == len(empty):
        for rule, bare in zip(left, empty):
            bare.insert(0, deepcopy(rule.find("mc:AlternateContent", _NS)))


def _open_formulas(old: etree._Element, new: etree._Element, sheet: _Sheet) -> bool:
    """« =UNIQUE(A2:A40) » fills as many cells as it needs. Without its mark it is shut in the cells it had."""
    marks = {sheet.at(cell.get("r", "A1")): cell.get("cm") for cell in old.iterfind("m:sheetData/m:row/m:c[@cm]", _NS)}
    done = False
    for cell in new.iterfind("m:sheetData/m:row/m:c", _NS) if marks else ():
        mark, formula = marks.get(cell.get("r")), cell.find("m:f", _NS)
        if mark and formula is not None and formula.get("t") == "array":
            cell.set("cm", mark)
            done = True
    return done


def _tied(comments: etree._Element, authors: list[str], kept: set[str]) -> etree._Element:
    """The first comment of a conversation carries its identifier, as Excel writes it. Old programs leave that out."""
    root = etree.Element(comments.tag, nsmap={None: _MAIN, "mc": _MC, "xr": _XR})
    root.set(f"{{{_MC}}}Ignorable", "xr")
    names = {f"tc={first.lower()}": first for first in kept}
    for comment in comments.iterfind("m:commentList/m:comment", _NS):
        first = names.get(authors[int(comment.get("authorId", "0"))])
        if first:
            comment.set(f"{{{_XR}}}uid", first)
    root.extend(list(comments))
    return root


def _conversation(old: _Pack, new: _Pack, before: str, now: str, sheet: _Sheet) -> bool:
    """The answers under a comment, and who wrote them. The first comment is in the new file already, in the old way."""
    part, plain = old.one(before, _THREADED), new.one(now, f"{_OFFICE}/comments")
    if part is None or plain is None:
        return False
    comments = new.tree(plain)
    authors = [(author.text or "").lower() for author in comments.iterfind("m:authors/m:author", _NS)]
    known = {(c.get("ref"), authors[int(c.get("authorId", "0"))]) for c in comments.iterfind("m:commentList/m:comment", _NS)}
    root, kept = old.tree(part), set()
    for one in list(root):
        ref = sheet.at(one.get("ref", "A1"))
        first = one.get("parentId") or one.get("id") or ""
        if ref is None or not ((ref, f"tc={first.lower()}") in known or first in kept):
            root.remove(one)
            continue
        kept.add(first)
        one.set("ref", ref)
    if not len(root):
        return False
    new.put(plain, _tied(comments, authors, kept))
    count = sum(name.startswith("xl/threadedComments/") for name in new.parts) + 1
    content = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
    new.add(now, f"xl/threadedComments/threadedComment{count}.xml", content, _THREADED, "application/vnd.ms-excel.threadedcomments+xml")
    return True


def put_back(source: Path, target: Path, names: dict[str, str], maps: dict[str, Moves], renamed: dict[str, str]) -> None:
    """`names`: the sheets of the original that are still there, and their names now. `maps`: where their rows and columns went."""
    old = _Pack(source)
    paths = old.sheets()
    extras = {name: _APART.search(old.parts.get(path, b"")) or old.one(path, _THREADED) for name, path in paths.items()}
    if not any(extras.get(name) for name in names):
        return
    new = _Pack(target)
    there = new.sheets()
    gone = set(paths) - set(names)
    changed = spoken = opened = False
    for name, now in names.items():
        before, after = paths.get(name, ""), there.get(now, "")
        if not extras.get(name) or after not in new.parts:
            continue
        sheet = _Sheet(name, maps, renamed, gone)
        was, root = old.tree(before), new.tree(after)
        bars = _link_bars(was, root)
        found = [_extension(ext, sheet, bars) for ext in was.iterfind("m:extLst/m:ext", _NS)]
        if any(ext is not None for ext in found):
            etree.SubElement(root, f"{{{_MAIN}}}extLst").extend(ext for ext in found if ext is not None)
        _typed_lists(was, root, sheet)
        opened = _open_formulas(was, root, sheet) or opened
        new.put(after, root)
        spoken = _conversation(old, new, before, after, sheet) or spoken
        changed = True
    for wanted, kind, content_type in (
        (spoken, _PERSON, "application/vnd.ms-excel.person+xml"),
        (opened, _METADATA, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml"),
    ):
        part = old.one("xl/workbook.xml", kind) if wanted else None
        if part:
            new.add("xl/workbook.xml", part, old.parts[part], kind, content_type)
    if changed:
        new.save()
