"""A deck names its slides in other places than their order: its sections, its custom shows, the links and zooms from
one slide to another, the properties of the file. They follow when a slide is taken out, put in or put elsewhere."""

from __future__ import annotations

from typing import Any

from lxml import etree
from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.oxml import parse_xml
from pptx.oxml.ns import qn

_P14 = "http://schemas.microsoft.com/office/powerpoint/2010/main"
_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_NS = {"p14": _P14}


def take_out(deck: Any, entries: list[Any]) -> None:
    """Slides leave the file, words and all: what still pointed to one would keep it there, unseen."""
    if not entries:
        return
    gone, numbers = {entry.rId for entry in entries}, {str(entry.id) for entry in entries}
    parts = {deck.part.related_part(rel_id) for rel_id in gone}
    shows = deck.part._element.find(qn("p:custShowLst"))
    for show in list(shows) if shows is not None else ():
        _without(show, gone)
        if show.find(f"{qn('p:sldLst')}/{qn('p:sld')}") is None:
            shows.remove(show)
    if shows is not None and not len(shows):
        shows.getparent().remove(shows)
    for entry in entries:
        deck.part.drop_rel(entry.rId)
    for part in [part for part in deck.part.package.iter_parts() if part not in parts]:
        links = {key for key, rel in part.rels.items() if not rel.is_external and rel.target_part in parts}
        if hasattr(part, "_element"):
            _without_zooms(part, numbers)
            _without(part._element, links)
        elif links:  # The view of the outline, that PowerPoint keeps for the next time.
            root = parse_xml(part.blob)
            _without(root, links)
            part._blob = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
        for key in links & set(part.rels):
            part.rels.pop(key)


def _without(root: Any, links: set[str]) -> None:
    for one in [one for one in root.iter(etree.Element) if one is not root and one.get(qn("r:id")) in links]:
        one.getparent().remove(one)


def _without_zooms(part: Any, numbers: set[str]) -> None:
    """A slide zoom shows a small picture of the slide it leads to: both go."""
    for zoom in [one for one in part._element.iter("{*}sldZmObj") if one.get("sldId") in numbers]:
        frame = next((up for up in zoom.iterancestors() if etree.QName(up).localname == "AlternateContent"), None)
        if frame is None or frame.getparent() is None:
            continue
        used = {value for one in frame.iter(etree.Element) for name, value in one.attrib.items() if name.startswith(f"{{{_REL}}}")}
        frame.getparent().remove(frame)
        left = {value for one in part._element.iter(etree.Element) for name, value in one.attrib.items() if name.startswith(f"{{{_REL}}}")}
        for key in (used - left) & set(part.rels):
            part.rels.pop(key)


def titles_of(deck: Any) -> list[str]:
    return [shape.text_frame.text.strip() if (shape := slide.shapes.title) is not None else "" for slide in deck.slides]


def follow_properties(deck: Any, before: list[str]) -> None:
    """PowerPoint writes the title of every slide in the properties of the file, and a small picture of the first one.

    It makes them again when it saves. Until then they would show what was taken out or renamed.
    """
    package, now = deck.part.package, titles_of(deck)
    for key, rel in list(package._rels.items()):
        if rel.reltype == RT.THUMBNAIL:
            package.drop_rel(key)
        elif rel.reltype == RT.EXTENDED_PROPERTIES:
            root = parse_xml(rel.target_part.blob)
            for one in [one for one in root if etree.QName(one).localname in ("HeadingPairs", "TitlesOfParts")]:
                root.remove(one)
            for count in root.iterfind("{*}Slides"):
                count.text = str(len(now))
            rel.target_part._blob = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
    # The title of the file is often that of its first slide.
    title = (deck.core_properties.title or "").strip()
    if title and title in before and title not in now:
        deck.core_properties.title = now[0] if now else ""


def follow_order(deck: Any) -> None:
    """Each section holds a run of slides: its own ones that still stand together, and what was put in among them."""
    sections = deck.part._element.findall(f".//{{{_P14}}}section")
    if not sections:
        return
    home = {line.get("id"): at for at, section in enumerate(sections) for line in section.iterfind("p14:sldIdLst/p14:sldId", _NS)}
    held: list[list[str]] = [[] for _ in sections]
    at = 0
    for entry in deck.slides._sldIdLst:
        # A slide put after those of a later section belongs there now: a section cannot be in two places.
        at = max(at, home.get(str(entry.id), at))
        held[at].append(str(entry.id))
    for section, ids in zip(sections, held):
        lines = section.find("p14:sldIdLst", _NS)
        if lines is None:
            lines = parse_xml(f'<p14:sldIdLst xmlns:p14="{_P14}"/>')
            section.insert(0, lines)
        for line in list(lines):
            lines.remove(line)
        for one in ids:
            lines.append(parse_xml(f'<p14:sldId xmlns:p14="{_P14}" id="{one}"/>'))
