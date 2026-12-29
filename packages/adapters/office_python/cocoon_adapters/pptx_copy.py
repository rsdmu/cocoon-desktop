"""A second slide made from one of the file: all that the first shows, in parts of its own."""

from __future__ import annotations

import re
from itertools import count
from typing import Any

from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.opc.packuri import PackURI
from pptx.oxml import parse_xml
from pptx.oxml.ns import qn

# What two slides may hold together: nothing here is ever written by a change to one of them.
_SHARED = {RT.SLIDE, RT.SLIDE_LAYOUT, RT.NOTES_MASTER, RT.THEME, RT.IMAGE, RT.MEDIA, RT.VIDEO, RT.AUDIO}


def _is_comments(rel: Any) -> bool:
    return rel.reltype.endswith("/comments")


def _copied(part: Any, copies: dict[Any, Any], names: set[str]) -> Any:
    """The part and those that are its own, such as a chart and its sheet, with the same names for their links."""
    if part in copies:
        return copies[part]
    stem, ending = re.fullmatch(r"(.*?)\d*(\.\w+)?", part.partname).groups()
    name = next(name for n in count(1) if (name := f"{stem}{n}{ending or ''}") not in names)
    names.add(name)
    twin = copies[part] = type(part).load(PackURI(name), part.content_type, part.package, part.blob)
    targets = {}
    for rel in part.rels.values():
        if not rel.is_external and not _is_comments(rel):
            own = rel.target_part
            targets[own.partname] = own if rel.reltype in _SHARED and own not in copies else _copied(own, copies, names)
    twin.load_rels_from_xml(parse_xml(part.rels.xml), targets)
    return twin


def copy_slide(deck: Any, slide: Any) -> tuple[Any, Any, bool]:
    """The new slide, its entry in the deck, and whether comments stayed behind: these name the slide they were written on."""
    left = {rel.rId for rel in slide.part.rels.values() if _is_comments(rel)}
    twin = _copied(slide.part, {}, {part.partname for part in deck.part.package.iter_parts()})
    for extra in list(twin._element.iter(qn("p:ext"))):
        if any(one.get(qn("r:id")) in left for one in extra.iter()):
            extra.getparent().remove(extra)
    entry = deck.slides._sldIdLst.add_sldId(deck.part.relate_to(twin, RT.SLIDE))
    return twin.slide, entry, bool(left)
