"""Decks as PowerPoint writes them, with the parts that python-pptx cannot write.

`python tests/office_decks.py <folder>` makes them, saves each one through Cocoon and leaves both there, for
Microsoft's own checker (`scripts/office_check`): what our own code reads back is no proof of what Office accepts.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any, Callable, Iterable

from PIL import Image
from pptx import Presentation
from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.oxml import parse_xml
from pptx.util import Inches

MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
NAMES = ["Welcome", "Rent", "Heat", "Secret", "Thanks"]
P14 = "http://schemas.microsoft.com/office/powerpoint/2010/main"
_SPACES = f'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="{OFFICE}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
_BOX = '<a:xfrm><a:off x="{x}" y="0"/><a:ext cx="1524000" cy="1143000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
_FILLED = '<a:blip r:embed="{picture}"/><a:stretch><a:fillRect/></a:stretch>'


def _zoom(entry: Any, picture: str, jump: str) -> Any:
    small, box = _FILLED.format(picture=picture), _BOX.format(x=0)
    p166 = 'xmlns:p166="http://schemas.microsoft.com/office/powerpoint/2016/6/main"'
    uri = "http://schemas.microsoft.com/office/powerpoint/2016/slidezoom"
    return parse_xml(
        f'<mc:AlternateContent {MC} {_SPACES}><mc:Choice xmlns:pslz="{uri}" Requires="pslz"><p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="90" name="Slide Zoom 89"/><p:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>'
        f'<p:xfrm><a:off x="0" y="0"/><a:ext cx="1524000" cy="1143000"/></p:xfrm><a:graphic><a:graphicData uri="{uri}"><pslz:sldZm><pslz:sldZmObj sldId="{entry.id}" cId="0"><pslz:zmPr id="{{ABABABAB-0000-4000-8000-000000000000}}" returnToParent="0" transitionDur="1000">'
        f'<p166:blipFill {p166}>{small}</p166:blipFill><p166:spPr {p166}>{box}</p166:spPr></pslz:zmPr></pslz:sldZmObj></pslz:sldZm></a:graphicData></a:graphic></p:graphicFrame></mc:Choice>'
        f'<mc:Fallback><p:pic><p:nvPicPr><p:cNvPr id="90" name="Slide Zoom 89"><a:hlinkClick r:id="{jump}" action="ppaction://hlinksldjump"/></p:cNvPr><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill>{small}</p:blipFill><p:spPr>{box}</p:spPr></p:pic></mc:Fallback></mc:AlternateContent>'
    )  # fmt: skip


def deck(target: Path, kinds: Iterable[str] = ("order", "told")) -> Path:
    """Five slides. « order »: two sections, a custom show of the 2nd and the 4th, a link from the 1st to the 4th.
    « told »: what else PowerPoint writes of a slide outside of it: titles, the outline that was open, a zoom."""
    kinds = set(kinds)
    made = Presentation()
    for name in NAMES:
        slide = made.slides.add_slide(made.slide_layouts[1])
        slide.shapes.title.text, slide.placeholders[1].text = name, f"About {name}"
    slides, entries, root = list(made.slides), list(made.slides._sldIdLst), made.part._element
    made.core_properties.title = "Welcome"
    if "order" in kinds:
        button = slides[0].shapes.add_textbox(Inches(1), Inches(6), Inches(2), Inches(1))
        button.text_frame.text = "Go"
        button.click_action.target_slide = slides[3]
        show = "".join(f'<p:sld r:id="{entries[i].rId}"/>' for i in (1, 3))
        root.find("{*}notesSz").addnext(parse_xml(f'<p:custShowLst {_SPACES}><p:custShow name="Short" id="0"><p:sldLst>{show}</p:sldLst></p:custShow></p:custShowLst>'))
        runs = (("Start", entries[:2]), ("Rest", entries[2:]))
        lines = ["".join(f'<p14:sldId id="{entry.id}"/>' for entry in some) for _, some in runs]
        sections = "".join(f'<p14:section name="{name}" id="{{{n}1111111-0000-4000-8000-000000000000}}"><p14:sldIdLst>{ids}</p14:sldIdLst></p14:section>' for n, ((name, _), ids) in enumerate(zip(runs, lines), 1))
        ext = parse_xml(f'<p:ext {_SPACES} uri="{{521415D9-36F7-43E2-AB2F-B90AF26B5E84}}"><p14:sectionLst xmlns:p14="{P14}">{sections}</p14:sectionLst></p:ext>')
        lists = root.find("{*}extLst")
        if lists is None:
            lists = parse_xml(f"<p:extLst {_SPACES}/>")
            root.append(lists)
        lists.insert(0, ext)
    if "told" in kinds:
        picture = target.with_suffix(".png")
        Image.new("RGB", (40, 30), "red").save(picture)
        _, held = slides[0].part.get_or_add_image_part(str(picture))
        picture.unlink()
        slides[0].shapes._spTree.append(_zoom(entries[3], held, slides[0].part.relate_to(slides[3].part, RT.SLIDE)))
        view = made.part.part_related_by(RT.VIEW_PROPS)
        line = view.rels.get_or_add(RT.SLIDE, slides[3].part)
        scale = '<p:scale><a:sx n="33" d="100"/><a:sy n="33" d="100"/></p:scale><p:origin x="0" y="0"/>'
        view._blob = f'{_HEAD}<p:viewPr {_SPACES}><p:outlineViewPr><p:cViewPr>{scale}</p:cViewPr><p:sldLst><p:sld r:id="{line}"/></p:sldLst></p:outlineViewPr></p:viewPr>'.encode()
        words = "".join(f"<vt:lpstr>{name}</vt:lpstr>" for name in NAMES)
        own = made.part.package.part_related_by(RT.EXTENDED_PROPERTIES)
        own._blob = (
            f'{_HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><TotalTime>0</TotalTime><Words>5</Words><Application>Microsoft Office PowerPoint</Application><Slides>5</Slides>'
            f'<HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Slide Titles</vt:lpstr></vt:variant><vt:variant><vt:i4>5</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector size="5" baseType="lpstr">{words}</vt:vector></TitlesOfParts><AppVersion>16.0000</AppVersion></Properties>'
        ).encode()  # fmt: skip
    made.save(target)
    return target


def through(source: Path, target: Path, act: Callable[[list[dict[str, Any]]], None]) -> None:
    from cocoon_adapters.pptx_model import pptx_read_model, pptx_write_model
    from cocoon_policy import PathPolicy

    policy = PathPolicy()
    policy.grant(source.parent, read_only=False)
    slides = [{**slide, "sourceIndex": i} for i, slide in enumerate(pptx_read_model(source, policy=policy)["slides"])]
    act(slides)
    pptx_write_model(target, {"sourcePath": str(source), "slides": slides}, policy=policy)


def _more(slides: list[dict[str, Any]]) -> None:
    slides.insert(2, {"title": "New", "layout": slides[1]["layout"], "bullets": ["One"], "notes": "Say it"})
    slides.append({**slides[1], "copied": True, "title": "Rent again"})


def main(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for name, kinds in (("order", ("order",)), ("told", ("told",)), ("both", ("order", "told"))):
        source = deck(folder / f"{name}-0-source.pptx", kinds)
        through(source, folder / f"{name}-1-words.pptx", lambda slides: slides[2].update(title="Heating"))
        through(source, folder / f"{name}-2-slide-out.pptx", lambda slides: slides.pop(3))
        through(source, folder / f"{name}-3-turned.pptx", lambda slides: slides.reverse())
        through(source, folder / f"{name}-4-more.pptx", _more)


if __name__ == "__main__":
    here = Path(__file__).resolve().parents[1]
    sys.path[:0] = [str(here / "packages/adapters/office_python"), str(here / "packages/policy")]
    main(Path(sys.argv[1]).resolve())
