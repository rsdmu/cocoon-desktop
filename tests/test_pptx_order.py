"""A slide that is taken out leaves the file, and the deck's sections, custom shows and links follow."""

from __future__ import annotations

import re
import zipfile
from pathlib import Path
from typing import Any, Callable

import pytest
from pptx import Presentation
from pptx.oxml import parse_xml
from pptx.util import Inches

from cocoon_adapters.pptx_model import pptx_read_model, pptx_write_model
from cocoon_policy import PathPolicy

P14 = "http://schemas.microsoft.com/office/powerpoint/2010/main"
SPACES = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
NAMES = ["Welcome", "Rent", "Heat", "Secret", "Thanks"]


@pytest.fixture
def through(tmp_path: Path) -> Callable[..., dict[str, Any]]:
    """Five slides, two sections (two slides, three slides), a custom show of the 2nd and the 4th, a link from the 1st to the 4th."""
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)
    source, target = tmp_path / "deck.pptx", tmp_path / "saved.pptx"
    deck = Presentation()
    for name in NAMES:
        slide = deck.slides.add_slide(deck.slide_layouts[1])
        slide.shapes.title.text, slide.placeholders[1].text = name, f"About {name}"
    slides, entries = list(deck.slides), list(deck.slides._sldIdLst)
    button = slides[0].shapes.add_textbox(Inches(1), Inches(6), Inches(2), Inches(1))
    button.text_frame.text = "Go"
    button.click_action.target_slide = slides[3]
    section = lambda name, some: f'<p14:section name="{name}" id="{{{len(some)}1111111-0000-4000-8000-000000000000}}"><p14:sldIdLst>{"".join(f"<p14:sldId id=%s/>" % chr(34).join(["", str(e.id), ""]) for e in some)}</p14:sldIdLst></p14:section>'  # noqa: E731
    root = deck.part._element
    show = "".join(f'<p:sld r:id="{entries[i].rId}"/>' for i in (1, 3))
    root.find("{*}notesSz").addnext(parse_xml(f'<p:custShowLst {SPACES}><p:custShow name="Short" id="0"><p:sldLst>{show}</p:sldLst></p:custShow></p:custShowLst>'))
    lists = f'<p14:sectionLst xmlns:p14="{P14}">{section("Start", entries[:2])}{section("Rest", entries[2:])}</p14:sectionLst>'
    root.append(parse_xml(f'<p:extLst {SPACES}><p:ext uri="{{521415D9-36F7-43E2-AB2F-B90AF26B5E84}}">{lists}</p:ext></p:extLst>'))
    deck.save(source)

    def run(act: Callable[[list[dict[str, Any]]], None]) -> dict[str, Any]:
        slides = [{**slide, "sourceIndex": i} for i, slide in enumerate(pptx_read_model(source, policy=policy)["slides"])]
        act(slides)
        pptx_write_model(target, {"sourcePath": str(source), "slides": slides}, policy=policy)
        saved = Presentation(target)
        title = {str(entry.id): slide.shapes.title.text for entry, slide in zip(saved.slides._sldIdLst, saved.slides)}
        rels = {entry.rId: slide.shapes.title.text for entry, slide in zip(saved.slides._sldIdLst, saved.slides)}
        root = saved.part._element
        with zipfile.ZipFile(target) as archive:
            text = b" ".join(archive.read(name) for name in archive.namelist() if re.match(r"ppt/slides/slide\d+\.xml", name)).decode()
        links = [shape.click_action.target_slide for shape in saved.slides[0].shapes if shape.name.startswith("TextBox")]
        return {
            "order": list(title.values()),
            "sections": [[title[line.get("id")] for line in one.iter(f"{{{P14}}}sldId")] for one in root.iter(f"{{{P14}}}section")],
            "show": [rels[line.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id")] for show in root.iter("{*}custShow") for line in show.iter("{*}sld")],
            "link": [slide and slide.shapes.title.text for slide in links],
            "secret": "About Secret" in text,
        }

    return run


def test_nothing_moved_and_nothing_changes(through) -> None:
    assert through(lambda slides: slides[2].update(title="Heating")) == {
        "order": ["Welcome", "Rent", "Heating", "Secret", "Thanks"],
        "sections": [["Welcome", "Rent"], ["Heating", "Secret", "Thanks"]], "show": ["Rent", "Secret"], "link": ["Secret"], "secret": True,
    }  # fmt: skip


def test_a_slide_taken_out_is_nowhere_in_the_file(through) -> None:
    found = through(lambda slides: slides.pop(3))
    assert found == {"order": ["Welcome", "Rent", "Heat", "Thanks"], "sections": [["Welcome", "Rent"], ["Heat", "Thanks"]], "show": ["Rent"], "link": [None], "secret": False}


def test_a_new_slide_and_a_copy_join_the_section_they_stand_in(through) -> None:
    def act(slides: list[dict[str, Any]]) -> None:
        slides.insert(2, {"title": "New", "layout": slides[1]["layout"], "body": [], "notes": ""})
        slides.append({**slides[1], "copied": True, "title": "Rent again"})

    found = through(act)
    assert found["sections"] == [["Welcome", "Rent", "New"], ["Heat", "Secret", "Thanks", "Rent again"]]


def test_slides_in_another_order_are_each_in_one_section(through) -> None:
    found = through(lambda slides: slides.insert(4, slides.pop(1)))
    assert (found["order"], found["sections"]) == (["Welcome", "Heat", "Secret", "Thanks", "Rent"], [["Welcome"], ["Heat", "Secret", "Thanks", "Rent"]])
    assert through(lambda slides: slides.reverse())["sections"] == [[], ["Thanks", "Secret", "Heat", "Rent", "Welcome"]]
