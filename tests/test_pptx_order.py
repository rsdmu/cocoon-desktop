"""A slide that is taken out leaves the file, and the deck's sections, custom shows and links follow."""

from __future__ import annotations

import re
import zipfile
from pathlib import Path
from typing import Any, Callable

import pytest
from pptx import Presentation

from cocoon_adapters.pptx_model import pptx_read_model, pptx_write_model
from cocoon_policy import PathPolicy
from office_decks import P14, deck


@pytest.fixture
def through(tmp_path: Path) -> Callable[..., dict[str, Any]]:
    """Five slides, two sections (two slides, three slides), a custom show of the 2nd and the 4th, a link from the 1st to the 4th."""
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)
    source, target = tmp_path / "deck.pptx", tmp_path / "saved.pptx"
    deck(source, ("order",))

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


@pytest.fixture
def told_everywhere(tmp_path: Path) -> tuple[Path, PathPolicy]:
    """What PowerPoint writes of a slide outside of it: its title and a picture of the first one in the properties, the outline that was open, a zoom."""
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)
    return deck(tmp_path / "told.pptx", ("told",)), policy


def _saved(source: Path, policy: PathPolicy, act: Callable[[list[dict[str, Any]]], None]) -> dict[str, bytes]:
    slides = [{**slide, "sourceIndex": i} for i, slide in enumerate(pptx_read_model(source, policy=policy)["slides"])]
    act(slides)
    pptx_write_model(source.with_name("saved.pptx"), {"sourcePath": str(source), "slides": slides}, policy=policy)
    assert len(Presentation(source.with_name("saved.pptx")).slides) == len(slides)
    with zipfile.ZipFile(source.with_name("saved.pptx")) as archive:
        return {name: archive.read(name) for name in archive.namelist()}


def test_a_slide_taken_out_is_in_no_property_view_or_zoom(told_everywhere) -> None:
    source, policy = told_everywhere
    parts = _saved(source, policy, lambda slides: slides.pop(3))
    assert [name for name, text in parts.items() if b"Secret" in text] == []
    assert not [name for name in parts if "media/image" in name or "thumbnail" in name]  # The small pictures of the slide.
    assert b"sldZm" not in parts["ppt/slides/slide1.xml"] and b"<Slides>4</Slides>" in parts["docProps/app.xml"]
    assert b"p:outlineViewPr" in parts["ppt/viewProps.xml"] and b"p:sld " not in parts["ppt/viewProps.xml"]
    assert b"Welcome" in parts["docProps/core.xml"]


def test_the_old_title_of_a_slide_is_in_no_property(told_everywhere) -> None:
    source, policy = told_everywhere
    parts = _saved(source, policy, lambda slides: slides[0].update(title="Hello all"))
    assert [name for name, text in parts.items() if b"Welcome" in text.replace(b"About Welcome", b"")] == [] and b"Hello all" in parts["docProps/core.xml"]
    assert b"sldZm" in parts["ppt/slides/slide1.xml"] and [name for name in parts if "media/image" in name]  # The zoom stays: its slide is there.
