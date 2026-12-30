"""A deck names its slides in other places than their order: its sections, its custom shows, the links from one slide
to another. They follow when a slide is taken out, put in or put elsewhere."""

from __future__ import annotations

from typing import Any

from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.oxml import parse_xml
from pptx.oxml.ns import qn

_P14 = "http://schemas.microsoft.com/office/powerpoint/2010/main"
_NS = {"p14": _P14}


def take_out(deck: Any, entries: list[Any]) -> None:
    """Slides leave the file, words and all: what still pointed to one would keep it there, unseen."""
    gone = {entry.rId for entry in entries}
    if not gone:
        return
    parts = {deck.part.related_part(rel_id) for rel_id in gone}
    shows = deck.part._element.find(qn("p:custShowLst"))
    for show in list(shows) if shows is not None else ():
        for line in list(show.iter(qn("p:sld"))):
            if line.get(qn("r:id")) in gone:
                line.getparent().remove(line)
        if show.find(f"{qn('p:sldLst')}/{qn('p:sld')}") is None:
            shows.remove(show)
    if shows is not None and not len(shows):
        shows.getparent().remove(shows)
    for slide in deck.slides:
        links = {key for key, rel in slide.part.rels.items() if rel.reltype == RT.SLIDE and rel.target_part in parts}
        if slide.part in parts or not links:
            continue
        for link in list(slide._element.iter(qn("a:hlinkClick"), qn("a:hlinkHover"), qn("a:hlinkMouseOver"))):
            if link.get(qn("r:id")) in links:
                link.getparent().remove(link)
        for key in links:
            slide.part.rels.pop(key)
    for entry in entries:
        deck.part.drop_rel(entry.rId)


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
