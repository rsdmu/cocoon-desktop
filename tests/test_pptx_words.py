"""What stays with the words of a deck when its points, its cells or its slides change."""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from PIL import Image
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.opc.package import Part
from pptx.opc.packuri import PackURI
from pptx.oxml import parse_xml
from pptx.util import Inches

from cocoon_adapters.pptx_model import pptx_read_model, pptx_write_model
from cocoon_policy import PathPolicy

SITE, TERMS = "https://example.org/site", "https://example.org/terms"
FIRST = (0, [("First point", None, None)])
LINKED = (0, [("Our site", SITE, None)])
MIXED = (1, [("Read ", None, None), ("the terms", TERMS, None), (" before May", None, True)])
POINTS = ["First point", "Our site", "Read the terms before May"]


def _put(frame: object, lines: list) -> None:
    for i, (level, parts) in enumerate(lines):
        p = frame.add_paragraph() if i else frame.paragraphs[0]
        p.level = level
        for text, link, bold in parts:
            run = p.add_run()
            run.text, run.font.bold = text, bold
            if link:
                run.hyperlink.address = link


def _seen(frame: object) -> list:
    return [(p.level, [(r.text, r.hyperlink.address, r.font.bold) for r in p.runs]) for p in frame.paragraphs]


@pytest.fixture
def deck(tmp_path: Path):
    """The slide as it is read, and what writes slides made from it. It has points, a table, a chart, a picture and notes."""
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)
    source, target = tmp_path / "one.pptx", tmp_path / "two.pptx"
    made = Presentation()
    slide = made.slides.add_slide(made.slide_layouts[1])
    _put(slide.shapes.title.text_frame, [(0, [("Plan ", None, None), ("2026", SITE, None)])])
    _put(slide.placeholders[1].text_frame, [FIRST, LINKED, MIXED])
    table = slide.shapes.add_table(3, 1, Inches(1), Inches(5), Inches(4), Inches(1)).table
    for row, lines in enumerate(([FIRST], [LINKED], [MIXED])):
        _put(table.cell(row, 0).text_frame, lines)
    data = CategoryChartData()
    data.categories = ["a", "b"]
    data.add_series("S", [1, 2])
    slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(5), Inches(5), Inches(3), Inches(2), data)
    picture = io.BytesIO()
    Image.new("RGB", (4, 4), "red").save(picture, "PNG")
    slide.shapes.add_picture(picture, Inches(8), Inches(5), Inches(1))
    _put(slide.notes_slide.notes_text_frame, [FIRST, LINKED])
    slide.part.relate_to(Part(PackURI("/ppt/comments/comment1.xml"), "application/xml", made.part.package, b"<a/>"), RT.COMMENTS)
    made.save(str(source))

    def write(*slides: dict) -> tuple[list, list[str]]:
        notes = pptx_write_model(target, {"sourcePath": str(source), "slides": [{"sourceIndex": 0, **one} for one in slides]}, policy=policy)["notes"]
        assert [one["bullets"] for one in pptx_read_model(target, policy=policy)["slides"]] == [one["bullets"] for one in slides]
        return list(Presentation(str(target)).slides), notes

    return pptx_read_model(source, policy=policy)["slides"][0], write


@pytest.mark.parametrize(
    ("bullets", "want"),
    [
        ([POINTS[0], "A new point", *POINTS[1:]], [FIRST, (0, [("A new point", None, None)]), LINKED, MIXED]),
        (POINTS[1:], [LINKED, MIXED]),
        ([POINTS[2], *POINTS[:2]], [MIXED, FIRST, LINKED]),
        ([POINTS[2], "Our new site"], [MIXED, (0, [("Our", SITE, None), (" new ", None, None), ("site", SITE, None)])]),
        ([*POINTS[:2], "Read the terms before June"], [FIRST, LINKED, (1, [*MIXED[1][:2], (" before June", None, True)])]),
        ([*POINTS[:2], "Read it before May"], [FIRST, LINKED, (1, [("Read it ", None, None), ("before May", None, True)])]),
        ([*POINTS, "One more"], [FIRST, LINKED, MIXED, (1, [("One more", None, True)])]),
        # Cut in two, made one, turned round: the words take with them what they had.
        ([*POINTS[:2], "Read", "the terms before May"], [FIRST, LINKED, (1, [("Read", None, None)]), (1, MIXED[1][1:])]),
        ([*POINTS[:2], "Read the", "terms before May"], [FIRST, LINKED, (1, [("Read ", None, None), ("the", TERMS, None)]), (1, [("terms", TERMS, None), MIXED[1][2]])]),
        ([POINTS[0], f"{POINTS[1]} {POINTS[2]}"], [FIRST, (0, [*LINKED[1], (" ", None, None), *MIXED[1]])]),
        ([*POINTS[:2], "before May Read the terms"], [FIRST, LINKED, (1, [("before May ", None, True), *MIXED[1][:2]])]),
        # A word that is there by chance takes nothing.
        ([*POINTS[:2], "Nobody ever told us of their terms or prices"], [FIRST, LINKED, (1, [("Nobody ever told us of their terms or prices", None, True)])]),
    ],
)
def test_a_point_is_found_again_by_its_words(deck: tuple, bullets: list[str], want: list) -> None:
    now, write = deck
    (slide,), _ = write({**now, "bullets": bullets})
    assert _seen(slide.placeholders[1].text_frame) == want


def test_an_equation_stays_when_its_point_is_joined(tmp_path: Path) -> None:
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)
    source, target = tmp_path / "one.pptx", tmp_path / "two.pptx"
    made = Presentation()
    frame = made.slides.add_slide(made.slide_layouts[1]).placeholders[1].text_frame
    _put(frame, [(1, [("First", None, None)]), (0, [("The area ", None, None), ("of the whole hall", None, True)])])
    frame.paragraphs[1].runs[0]._r.addnext(parse_xml('<a14:m xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main"/>'))
    made.save(str(source))
    now = pptx_read_model(source, policy=policy)["slides"][0]
    pptx_write_model(target, {"sourcePath": str(source), "slides": [{**now, "sourceIndex": 0, "bullets": ["First The area of the whole hall"]}]}, policy=policy)
    (p,) = Presentation(str(target)).slides[0].placeholders[1].text_frame.paragraphs
    assert p.level == 1 and [one.text if one.tag.endswith("}r") else "=" for one in p._p if not one.tag.endswith("Pr")][-2:] == ["=", "of the whole hall"]


def test_the_title_the_rows_and_the_notes_keep_their_links(deck: tuple) -> None:
    now, write = deck
    table = {"headers": [POINTS[0]], "rows": [["New"], [POINTS[2]], [POINTS[1]]]}
    (slide,), _ = write({**now, "title": "Our plan 2026", "table": table, "notes": "Hello\nOur site"})
    assert _seen(slide.shapes.title.text_frame) == [(0, [("Our plan ", None, None), ("2026", SITE, None)])]
    cells = [row.cells[0] for row in next(s for s in slide.shapes if s.has_table).table.rows]
    assert [_seen(cells[i].text_frame) for i in (0, 2, 3)] == [[FIRST], [MIXED], [LINKED]]
    assert [link for _, runs in _seen(cells[1].text_frame) for _, link, _ in runs] == [None]
    assert _seen(slide.notes_slide.notes_text_frame) == [(0, [("Hello", None, None)]), LINKED]


def test_a_copy_has_all_of_its_slide_and_its_own_words(deck: tuple) -> None:
    now, write = deck
    chart = {**now["chart"], "series": [{"name": "S", "values": [7, 8]}]}
    copy = {**now, "copied": True, "bullets": POINTS[1:], "chart": chart, "notes": "Our site"}
    slides, notes = write(copy, now, {**now, "copied": True})
    assert notes == ["comments"]
    assert [_seen(s.placeholders[1].text_frame) for s in slides] == [[LINKED, MIXED], [FIRST, LINKED, MIXED], [FIRST, LINKED, MIXED]]
    assert [_seen(s.notes_slide.notes_text_frame) for s in slides] == [[LINKED], [FIRST, LINKED], [FIRST, LINKED]]
    charts = [next(x for x in s.shapes if x.has_chart).chart for s in slides]
    assert [list(c.plots[0].series[0].values) for c in charts] == [[7, 8], [1, 2], [1, 2]]
    assert len({c.part.chart_workbook.xlsx_part.partname for c in charts}) == 3
    assert all(any(x.shape_type == MSO_SHAPE_TYPE.PICTURE for x in s.shapes) for s in slides)
    assert len({s.part.part_related_by(RT.IMAGE).partname for s in slides}) == 1
    # The comments are on the original, which is second here.
    assert [any(rel.reltype == RT.COMMENTS for rel in s.part.rels.values()) for s in slides] == [False, True, False]


def test_a_copy_whose_original_is_gone_takes_its_place(deck: tuple) -> None:
    now, write = deck
    (slide,), notes = write({**now, "copied": True})
    assert notes == [] and any(rel.reltype == RT.COMMENTS for rel in slide.part.rels.values())


def test_what_is_changed_in_one_line_of_a_title_stays_in_that_line(tmp_path: Path) -> None:
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)
    source, target = tmp_path / "one.pptx", tmp_path / "two.pptx"
    deck = Presentation()
    title = deck.slides.add_slide(deck.slide_layouts[1]).shapes.title.text_frame
    title.text = "Annual report\v2026 plan"
    title.paragraphs[0].runs[1].font.italic = True
    deck.save(str(source))
    now = pptx_read_model(source, policy=policy)["slides"][0]
    pptx_write_model(target, {"sourcePath": str(source), "slides": [{**now, "sourceIndex": 0, "title": "Annual report\n2027 plan"}]}, policy=policy)
    (p,) = Presentation(str(target)).slides[0].shapes.title.text_frame.paragraphs
    assert p.text == "Annual report\v2027 plan" and [run.font.italic for run in p.runs] == [None, *[True] * (len(p.runs) - 1)]


def test_a_row_put_in_a_merged_cell_is_seen(tmp_path: Path) -> None:
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)
    source, target = tmp_path / "one.pptx", tmp_path / "two.pptx"
    deck = Presentation()
    table = deck.slides.add_slide(deck.slide_layouts[5]).shapes.add_table(4, 2, Inches(1), Inches(2), Inches(5), Inches(1)).table
    for row in range(4):
        table.cell(row, 1).text = f"Day {row}"
    table.cell(1, 0).merge(table.cell(3, 0))
    deck.save(str(source))
    now = pptx_read_model(source, policy=policy)["slides"][0]
    now["table"]["rows"].insert(2, ["New", "row"])
    pptx_write_model(target, {"sourcePath": str(source), "slides": [{**now, "sourceIndex": 0}]}, policy=policy)
    rows = next(s for s in Presentation(str(target)).slides[0].shapes if s.has_table).table.rows
    assert [(cell.text, cell.span_height, cell.is_spanned) for cell in (row.cells[0] for row in rows)] == [
        ("", 1, False), ("", 2, False), ("", 1, True), ("New", 1, False), ("", 1, False)
    ]
