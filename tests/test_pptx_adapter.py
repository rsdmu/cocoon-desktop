"""Tests for Cocoon PowerPoint adapter wrapping `python-pptx` (MIT)."""

from __future__ import annotations

import zipfile
from math import ceil
from pathlib import Path

import pytest
from PIL import Image, ImageDraw
from pptx import Presentation
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

from cocoon_adapters.pptx_adapter import pptx_create_or_edit, pptx_read
from cocoon_adapters.pptx_model import pptx_read_model, pptx_write_model
from cocoon_policy import (
    PathAccessDeniedError,
    PathPolicy,
    RecoverableFileStore,
    StaleFileError,
)


def _setup_env(tmp_path: Path) -> tuple[Path, PathPolicy, RecoverableFileStore]:
    work = tmp_path / "approved"
    work.mkdir()
    policy = PathPolicy()
    policy.grant(work, read_only=False)
    store = RecoverableFileStore(policy, state_dir=tmp_path / "state")
    return work, policy, store


def _create_sample_png(path: Path) -> Path:
    img = Image.new("RGB", (320, 180), color=(31, 78, 120))
    draw = ImageDraw.Draw(img)
    draw.rectangle([20, 20, 300, 160], outline=(255, 255, 255), width=4)
    img.save(path, format="PNG")
    return path


def _create_template_pptx(path: Path) -> Path:
    prs = Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[0])
    if slide.shapes.title:
        slide.shapes.title.text = "Municipal Template Cover"
    if len(slide.placeholders) > 1:
        slide.placeholders[1].text = "Prepared locally with Cocoon"
    prs.save(str(path))
    return path


def test_pptx_template_deck_with_text_picture_table_and_editable_charts(tmp_path: Path) -> None:
    work, policy, store = _setup_env(tmp_path)
    template_path = _create_template_pptx(work / "template.pptx")
    logo_png = _create_sample_png(work / "chart_banner.png")
    deck_path = work / "council_update.pptx"

    spec = {
        "summary": "Build council briefing deck from template",
        "slides": [
            {
                "action": "update",
                "slideIndex": 0,
                "title": "Q1 Municipal Infrastructure Briefing",
                "subtitle": "100% Local Offline Preparation",
            },
            {
                "action": "add",
                "layoutIndex": 1,
                "title": "Key Highlights & Photo",
                "bullets": [
                    "Parks renewal completed under budget",
                    "Library HVAC retrofit scheduled for May",
                ],
                "pictures": [
                    {
                        "path": str(logo_png),
                        "leftInches": 5.5,
                        "topInches": 2.2,
                        "widthInches": 3.5,
                    }
                ],
                "notes": "Remind council that all data remained on-device.",
            },
            {
                "action": "add",
                "layoutIndex": 5,
                "title": "Quarterly Spending Table",
                "table": {
                    "headers": ["Service", "Planned", "Actual"],
                    "rows": [
                        ["Parks", "$12,000", "$11,400"],
                        ["Libraries", "$8,500", "$9,100"],
                    ],
                },
            },
            {
                "action": "add",
                "layoutIndex": 5,
                "title": "Budget by Department (Editable Bar Chart)",
                "charts": [
                    {
                        "type": "bar",
                        "title": "Planned vs Actual",
                        "categories": ["Parks", "Libraries", "Transit"],
                        "series": [
                            {"name": "Planned", "values": [12000, 8500, 24000]},
                            {"name": "Actual", "values": [11400, 9100, 23250]},
                        ],
                    }
                ],
            },
            {
                "action": "add",
                "layoutIndex": 5,
                "title": "Allocation Share (Editable Pie Chart)",
                "charts": [
                    {
                        "type": "pie",
                        "title": "Actual Share",
                        "categories": ["Parks", "Libraries", "Transit"],
                        "series": [{"name": "Actual", "values": [11400, 9100, 23250]}],
                    }
                ],
            },
        ],
    }

    res = pptx_create_or_edit(
        deck_path,
        spec,
        policy=policy,
        store=store,
        template_path=template_path,
    )
    assert res["slideCount"] == 5
    assert res["chartCount"] == 2
    assert res["unsupportedWarnings"] == []

    # Verify genuinely editable OOXML chart parts exist inside the PPTX ZIP package
    with zipfile.ZipFile(deck_path, "r") as zf:
        chart_xml_files = [n for n in zf.namelist() if n.startswith("ppt/charts/chart") and n.endswith(".xml")]
        embedded_workbooks = [n for n in zf.namelist() if n.startswith("ppt/embeddings/") and n.endswith(".xlsx")]
        assert len(chart_xml_files) == 2
        assert len(embedded_workbooks) == 2

    read_res = pptx_read(deck_path, policy=policy)
    assert read_res["slideCount"] == 5
    assert read_res["slides"][0]["title"] == "Q1 Municipal Infrastructure Briefing"
    assert len(read_res["slides"][1]["pictures"]) == 1
    assert read_res["slides"][1]["notes"] == "Remind council that all data remained on-device."
    assert read_res["slides"][2]["tables"][0]["rows"][1] == ["Parks", "$12,000", "$11,400"]

    bar_chart = read_res["slides"][3]["charts"][0]
    assert bar_chart["categories"] == ["Parks", "Libraries", "Transit"]
    assert bar_chart["series"][0]["name"] == "Planned"
    assert list(bar_chart["series"][0]["values"]) == [12000.0, 8500.0, 24000.0]

    # Edit existing deck in-place: update chart data via replace_data while preserving all 5 slides
    sha_v1 = read_res["sha256"]
    with pytest.raises(StaleFileError):
        pptx_create_or_edit(
            deck_path,
            {"slides": [{"action": "update", "slideIndex": 0, "title": "Stale"}]},
            policy=policy,
            store=store,
            expected_sha256="bad-stale-hash",
        )

    edited = pptx_create_or_edit(
        deck_path,
        {
            "summary": "Refresh bar chart actual numbers",
            "slides": [
                {
                    "action": "update",
                    "slideIndex": 3,
                    "charts": [
                        {
                            "type": "bar",
                            "chartIndex": 0,
                            "title": "Planned vs Revised Actual",
                            "categories": ["Parks", "Libraries", "Transit"],
                            "series": [
                                {"name": "Planned", "values": [12000, 8500, 24000]},
                                {"name": "Actual", "values": [12500, 8900, 22900]},
                            ],
                        }
                    ],
                }
            ],
        },
        policy=policy,
        store=store,
        expected_sha256=sha_v1,
    )
    assert edited["receipt"]["backupPath"] is not None
    after_edit = pptx_read(deck_path, policy=policy)
    assert after_edit["slideCount"] == 5
    updated_chart = after_edit["slides"][3]["charts"][0]
    assert list(updated_chart["series"][1]["values"]) == [12500.0, 8900.0, 22900.0]

    # One-click restore reverts chart values cleanly
    store.restore_revision(edited["receipt"]["revisionId"])
    restored = pptx_read(deck_path, policy=policy)
    assert list(restored["slides"][3]["charts"][0]["series"][1]["values"]) == [11400.0, 9100.0, 23250.0]


def test_pptx_warns_on_unsupported_chart_type_and_denies_unapproved_paths(tmp_path: Path) -> None:
    work, policy, store = _setup_env(tmp_path)
    deck_path = work / "warn_deck.pptx"

    res = pptx_create_or_edit(
        deck_path,
        {
            "slides": [
                {
                    "title": "Unsupported Chart Test",
                    "charts": [
                        {
                            "type": "treemap",
                            "title": "Treemap Chart",
                            "categories": ["A", "B"],
                            "series": [{"name": "S1", "values": [10, 20]}],
                        }
                    ],
                }
            ]
        },
        policy=policy,
        store=store,
    )
    assert res["slideCount"] == 1
    assert res["chartCount"] == 0
    assert any("treemap" in w.lower() for w in res["unsupportedWarnings"])

    # Unapproved picture path must be denied
    outside_png = _create_sample_png(tmp_path / "outside.png")
    with pytest.raises(PathAccessDeniedError):
        pptx_create_or_edit(
            deck_path,
            {
                "slides": [
                    {
                        "title": "Should Fail",
                        "pictures": [{"path": str(outside_png)}],
                    }
                ]
            },
            policy=policy,
            store=store,
        )


@pytest.mark.parametrize(
    ("points", "drawn"),
    [(["One", "Two", "Three", "Four", "Five", "Six", "Seven"][:n], drawn) for drawn, most in (("table", 7), ("chart", 4)) for n in (0, 1, 3, most)],
)
def test_points_stand_above_a_table_or_a_chart(tmp_path: Path, points: list[str], drawn: str) -> None:
    work, policy, _ = _setup_env(tmp_path)
    part = {
        "table": {"headers": ["Day", "Hour"], "rows": [["Monday", "9:00"], ["Friday", "10:00"]]},
        "chart": {"type": "bar", "labels": ["May", "June"], "series": [{"name": "Visits", "values": [31, 40]}]},
    }[drawn]
    want = {"title": "Visits", "layout": drawn, "bullets": points, "notes": "", drawn: part}
    path = work / "deck.pptx"
    pptx_write_model(path, {"slides": [want]}, policy=policy)
    again = pptx_read_model(path, policy=policy)["slides"][0]
    assert (again["bullets"], again[drawn]["type" if drawn == "chart" else "rows"]) == (points, part["type" if drawn == "chart" else "rows"])
    deck = Presentation(str(path))
    boxes = sorted((s.top, s.top + s.height) for s in deck.slides[0].shapes)
    assert all(end <= start for (_, end), (start, _) in zip(boxes, boxes[1:]))
    assert boxes[-1][1] <= deck.slide_height
    if drawn == "table":
        assert next(s for s in deck.slides[0].shapes if s.has_table).table.rows[1].height == Inches(0.42), "a short table has air"
    own = [_size(s.text_frame.paragraphs[0], 18) for s in deck.slides[0].shapes if s.has_text_frame and s.text_frame.text in ("One", "One\nTwo\nThree")]
    assert all(size == 18 for size in own), "a few points keep their size"


def _size(paragraph: object, usual: float) -> float:
    """PowerPoint reads the size on the words, or at the end of an empty paragraph, and not the one of the paragraph."""
    end = paragraph._p.find(qn("a:endParaRPr"))
    empty = int(end.get("sz", usual * 100)) / 100 if end is not None and not paragraph.runs else usual
    return next((r.font.size.pt for r in paragraph.runs if r.font.size), empty)


def _lines(paragraph: object, width: int, size: float) -> int:
    return max(1, ceil(len(paragraph.text) * size * 0.5 / 72 / (width / 914400 - 0.2)))


def _ends(deck: Presentation, index: int = 0) -> tuple[float, float, float]:
    """Where the points end, where the table or the chart starts and where it ends, in inches: by the words, not by the boxes."""
    slide = deck.slides[index]
    drawn = next(s for s in slide.shapes if s.has_table or s.has_chart)
    points = 0.0
    for box in (s for s in slide.shapes if s.has_text_frame and s.text_frame.text and s.shape_id != slide.shapes.title.shape_id):
        points = box.top / 914400 + 0.05
        for p in box.text_frame.paragraphs:
            size = _size(p, 28 if box.is_placeholder else 18)
            points += _lines(p, box.width, size) * size * 1.2 / 72
    top = drawn.top / 914400
    if drawn.has_chart:
        return points, top, top + drawn.height / 914400

    def tall(cell: object, width: int) -> float:
        # Measured in a viewer: a row of one line at 14 points takes 0.36 inch, whatever height is declared.
        p = cell.text_frame.paragraphs[0]
        return _lines(p, width, _size(p, 18)) * _size(p, 18) * 1.23 / 72 + (cell.margin_top + cell.margin_bottom) / 914400 + 0.02

    return points, top, top + sum(max(tall(c, column.width) for c, column in zip(row.cells, drawn.table.columns)) for row in drawn.table.rows)


CHART = {"type": "bar", "labels": ["May", "June"], "series": [{"name": "Visits", "values": [31, 40]}]}


def _hours(count: int, words: str = "10:00") -> dict:
    return {"headers": ["Day", "Hour"], "rows": [[f"Day {n + 1}", words if n % 4 else ""] for n in range(count)]}


@pytest.mark.parametrize("long", [40, 120])
@pytest.mark.parametrize("count", [0, 1, 3])
@pytest.mark.parametrize(
    "drawn",
    [{"table": _hours(14)}, {"table": _hours(14, "")}, {"table": _hours(20)}, {"table": _hours(8, "from ten in the morning until the last visitor has gone home, every week of the summer")}, {"chart": CHART}],
)
def test_long_points_and_many_rows_stay_on_the_page(tmp_path: Path, long: int, count: int, drawn: dict) -> None:
    work, policy, _ = _setup_env(tmp_path)
    points = [("The hall opens to all visitors on Monday. " * 4)[:long].strip() for _ in range(count)]
    path = work / "deck.pptx"
    pptx_write_model(path, {"slides": [{"title": "Visits", "layout": next(iter(drawn)), "bullets": points, "notes": "", **drawn}]}, policy=policy)
    deck = Presentation(str(path))
    points_end, top, end = _ends(deck)
    assert points_end <= top
    assert end <= 7.3
    if "table" in drawn and len(drawn["table"]["rows"]) == 14:
        # Not by smaller margins, which some viewers do not follow.
        cell = next(s for s in deck.slides[0].shapes if s.has_table).table.cell(1, 0)
        assert (cell.margin_top, _size(cell.text_frame.paragraphs[0], 18) >= 10) == (Inches(0.05), True)


def test_a_saved_deck_that_grows_stays_on_the_page_and_the_rest_does_not_move(tmp_path: Path) -> None:
    work, policy, _ = _setup_env(tmp_path)
    first, second = work / "one.pptx", work / "two.pptx"
    base = {"title": "Visits", "notes": ""}
    slides = [
        {**base, "layout": "table", "bullets": ["Open"], "table": _hours(6)},
        {**base, "layout": "chart", "bullets": ["Open"], "chart": CHART},
        {**base, "layout": "table", "bullets": ["Open"], "table": _hours(6)},
    ]
    pptx_write_model(first, {"slides": slides}, policy=policy)
    longer = ["The hall opens to all visitors on Monday, " * 3] * 3
    want = [{**slides[0], "table": _hours(18)}, {**slides[1], "bullets": longer}, {**slides[2], "bullets": ["Closed"], "table": _hours(5)}]
    pptx_write_model(second, {"sourcePath": str(first), "slides": [{**s, "sourceIndex": i} for i, s in enumerate(want)]}, policy=policy)
    before, after = Presentation(str(first)), Presentation(str(second))
    for index in (0, 1):
        points_end, top, end = _ends(after, index)
        assert points_end <= top
        assert end <= 7.5
    place = [[(s.top, s.height if not s.has_table else 0, _size(s.table.cell(0, 0).text_frame.paragraphs[0], 18) if s.has_table else 0) for s in d.slides[2].shapes] for d in (before, after)]
    assert place[0] == place[1]


def _of_the_person(path: Path, box: tuple[float, float, float], rows: int = 3, layout: int = 5, size: int | None = None, high: float = 7.5) -> None:
    """A deck made in PowerPoint: a box of words where the person put it, and a table at two inches."""
    deck = Presentation()
    deck.slide_height = Inches(high)
    slide = deck.slides.add_slide(deck.slide_layouts[layout])
    slide.shapes.title.text = "Visits"
    if layout == 1:
        slide.placeholders[1].text = "Open"
    elif box[2]:
        run = slide.shapes.add_textbox(*(Inches(n) for n in box), Inches(0.4)).text_frame.paragraphs[0].add_run()
        run.text = "Open"
        run.font.size = Pt(size) if size else None
    if rows:
        table = slide.shapes.add_table(rows, 2, Inches(4), Inches(2), Inches(5), Inches(1)).table
        for row in table.rows:
            for cell in row.cells:
                cell.text = "Friday"
                cell.text_frame.paragraphs[0].runs[0].font.size = Pt(size) if size else None
    deck.save(str(path))


def _changed(tmp_path: Path, change: dict, **own: object) -> Presentation:
    work, policy, _ = _setup_env(tmp_path)
    source, target = work / "one.pptx", work / "two.pptx"
    _of_the_person(source, **own)
    now = pptx_read_model(source, policy=policy)["slides"][0]
    pptx_write_model(target, {"sourcePath": str(source), "slides": [{**now, **change, "sourceIndex": 0}]}, policy=policy)
    return Presentation(str(target))


SIX = ["Open every day of the week"] * 6


@pytest.mark.parametrize(
    ("box", "bullets", "moves"),
    [
        ((0.5, 1.8, 3), SIX, False),  # beside the table
        ((4, 4, 5), SIX, False),  # under it
        ((4, 1.8, 5), ["Shut"], False),  # as near as it was
        ((4, 1.5, 5), SIX[:2], True),
    ],
)
def test_the_table_of_the_person_moves_only_when_the_new_points_cover_it(tmp_path: Path, box: tuple, bullets: list[str], moves: bool) -> None:
    deck = _changed(tmp_path, {"bullets": bullets}, box=box, size=20)
    shapes = list(deck.slides[0].shapes)
    assert (shapes[2].top > Inches(2)) == moves
    # There is room for the letters as they are.
    assert [_size(s.text_frame.paragraphs[0], 18) for s in (shapes[1], shapes[2].table.cell(1, 1))] == [20, 20]


def test_the_letters_of_the_person_only_get_smaller_and_only_for_new_rows(tmp_path: Path) -> None:
    def size(deck: Presentation) -> float:
        return _size(next(s for s in deck.slides[0].shapes if s.has_table).table.cell(1, 0).text_frame.paragraphs[0], 18)

    none = (0, 0, 0)
    (tmp_path / "a").mkdir(), (tmp_path / "b").mkdir()
    # It ran off the page before, and one cell changes: that is how the person wants it.
    long = {"headers": ["Friday", "Friday"], "rows": [["Friday", "Monday"], *[["Friday", "Friday"]] * 23]}
    assert size(_changed(tmp_path / "a", {"table": long}, box=none, rows=25)) == 18
    assert size(_changed(tmp_path / "b", {"table": long}, box=none, rows=6, size=8)) <= 8


@pytest.mark.parametrize(
    ("own", "bullets"),
    [
        ({"layout": 1}, SIX[:2]),  # the words of the slide itself, that filled the page
        ({"layout": 0}, []),  # the title is in the middle
        ({"layout": 5, "high": 5.625}, []),
        ({"layout": 5, "box": (0.5, 1.6, 9), "size": 14}, ["Open"]),
    ],
)
def test_a_table_put_on_a_slide_of_the_person(tmp_path: Path, own: dict, bullets: list[str]) -> None:
    deck = _changed(tmp_path, {"bullets": bullets, "table": _hours(12)}, **{"box": (0, 0, 0), "rows": 0, **own})
    points_end, top, end = _ends(deck)
    assert points_end <= top < 4
    assert end <= deck.slide_height / 914400
    title = deck.slides[0].shapes.title
    assert own["layout"] == 0 or title.top + title.height <= Inches(top)
    if "size" in own:
        assert _size(deck.slides[0].shapes[1].text_frame.paragraphs[0], 18) == 14
    elif bullets:
        words, table = (next(s for s in deck.slides[0].shapes if has(s)) for has in (lambda s: s.has_text_frame and "Open" in s.text_frame.text, lambda s: s.has_table))
        assert (words.left, words.width) == (Inches(0.5), Inches(9))
        assert words.top + words.height <= table.top


def test_many_points_leave_a_chart_that_can_be_read(tmp_path: Path) -> None:
    work, policy, _ = _setup_env(tmp_path)
    path = work / "deck.pptx"
    pptx_write_model(path, {"slides": [{"title": "Visits", "layout": "chart", "bullets": ["The hall opens to all visitors on Monday, " * 3] * 7, "notes": "", "chart": CHART}]}, policy=policy)
    points_end, top, end = _ends(Presentation(str(path)))
    assert points_end <= top <= end - 2.3


def _box_ends(slide: object, usual: float) -> list[tuple[float, float]]:
    """Where the words of each box of points end, and where the box does, in inches."""
    out = []
    for box in (s for s in slide.shapes if s.has_text_frame and s.text_frame.text and s.shape_id != slide.shapes.title.shape_id):
        sizes = [_size(p, usual) for p in box.text_frame.paragraphs]
        lines = [_lines(p, box.width - Inches(0.375), size) for p, size in zip(box.text_frame.paragraphs, sizes)]
        words = sum(n * size * 1.2 / 72 + 0.2 * size / 72 for n, size in zip(lines, sizes))
        out.append((box.top / 914400 + 0.05 + words, (box.top + box.height) / 914400))
    return out


@pytest.mark.parametrize(
    ("layout", "count", "long", "least"),
    [("content", 1, 160, 32), ("content", 3, 20, 32), ("content", 3, 120, 28), ("content", 8, 20, 28), ("content", 8, 120, 16), ("content", 8, 160, 16),
     ("two_columns", 1, 160, 28), ("two_columns", 3, 20, 28), ("two_columns", 3, 120, 20), ("two_columns", 8, 20, 28), ("two_columns", 8, 120, 11)],
)
def test_long_points_stay_in_their_box(tmp_path: Path, layout: str, count: int, long: int, least: float) -> None:
    work, policy, _ = _setup_env(tmp_path)
    points = [("The hall opens to all visitors on Monday. " * 4)[:long].strip() for _ in range(count)]
    path = work / "deck.pptx"
    right = {"bulletsRight": points} if layout == "two_columns" else {}
    pptx_write_model(path, {"slides": [{"title": "Visits", "layout": layout, "bullets": points, "notes": "", **right}]}, policy=policy)
    slide = Presentation(str(path)).slides[0]
    usual = 28 if right else 32
    boxes = _box_ends(slide, usual)
    assert len(boxes) == (2 if right else 1) and all(words <= box for words, box in boxes)
    assert [_size(s.text_frame.paragraphs[0], usual) for s in slide.placeholders if s.placeholder_format.idx in (1, 2)] == [least] * len(boxes)


def test_points_of_the_person_get_smaller_only_when_the_change_makes_them_too_long(tmp_path: Path) -> None:
    work, policy, _ = _setup_env(tmp_path)
    deck = Presentation()
    line = "The hall opens to all visitors on Monday"
    for count in (3, 9):
        slide = deck.slides.add_slide(deck.slide_layouts[1])
        slide.shapes.title.text = "Visits"
        slide.placeholders[1].text = "\n".join([line] * count)
    # The layout of this deck has letters of its own.
    small = deck.slides.add_slide(deck.slide_layouts[3])
    small.shapes.title.text = "Visits"
    small.placeholders[1].text = "\n".join(["Open"] * 5)
    deck.slide_layouts[3].placeholders[1]._element.find(".//" + qn("a:lvl1pPr")).find(qn("a:defRPr")).set("sz", "1600")
    for size in (None, Pt(9)):
        loose = deck.slides.add_slide(deck.slide_layouts[5])
        loose.shapes.title.text = "Visits"
        frame = loose.shapes.add_textbox(Inches(1), Inches(2), Inches(6), Inches(2)).text_frame
        frame.text = "Open"
        frame.paragraphs[0].runs[0].font.size = size
    source, path = work / "source.pptx", work / "deck.pptx"
    deck.save(str(source))
    slides = [{**slide, "sourceIndex": i} for i, slide in enumerate(pptx_read_model(source, policy=policy)["slides"])]
    slides[0]["bullets"] = [line] * 7
    slides[1]["bullets"] = [line] * 10
    slides[2]["bullets"] = ["Open"] * 8
    slides[3]["bullets"] = slides[4]["bullets"] = ["Open"] * 14
    pptx_write_model(path, {"sourcePath": str(source), "slides": slides}, policy=policy)
    boxes = [next(s for s in slide.shapes if s.has_text_frame and s.text_frame.text not in ("", "Visits")) for slide in Presentation(str(path)).slides]
    # Seven are too many; the second was too full before; the third has small letters; a loose box has those of 18, or its own.
    assert [_size(box.text_frame.paragraphs[0], 0) for box in boxes] == [28, 0, 0, 10, 9]


def test_new_columns_have_letters_of_the_same_size(tmp_path: Path) -> None:
    work, policy, _ = _setup_env(tmp_path)
    path = work / "deck.pptx"
    line = "The hall opens to all visitors on Monday, and it closes when the last of them has gone home"
    pptx_write_model(path, {"slides": [{"title": "Visits", "layout": "two_columns", "bullets": [line] * 6, "bulletsRight": ["Open", "Closed"], "notes": ""}]}, policy=policy)
    sizes = {_size(p, 0) for index in (1, 2) for p in Presentation(str(path)).slides[0].placeholders[index].text_frame.paragraphs}
    assert len(sizes) == 1 and 14 <= sizes.pop() < 28


def test_a_heading_in_a_box_stays_larger_and_no_letter_grows(tmp_path: Path) -> None:
    work, policy, _ = _setup_env(tmp_path)
    source, path = work / "source.pptx", work / "deck.pptx"
    deck = Presentation()
    loose = deck.slides.add_slide(deck.slide_layouts[5])
    loose.shapes.title.text = "Visits"
    frame = loose.shapes.add_textbox(Inches(1), Inches(2), Inches(6), Inches(1.4)).text_frame
    frame.text = "Hours\nOpen on Monday"
    for p, size in zip(frame.paragraphs, (28, 14)):
        p.runs[0].font.size = Pt(size)
    levels = deck.slides.add_slide(deck.slide_layouts[1])
    levels.shapes.title.text = "Visits"
    levels.placeholders[1].text = "\n".join(["Open"] * 6)
    for p in levels.placeholders[1].text_frame.paragraphs[1:]:
        p.level = 1
    table = deck.slides.add_slide(deck.slide_layouts[5])
    table.shapes.title.text = "Visits"
    cells = table.shapes.add_table(12, 1, Inches(1), Inches(2), Inches(6), Inches(1)).table
    for n in range(12):
        cells.cell(n, 0).text = f"Day {n}"
        cells.cell(n, 0).text_frame.paragraphs[0].runs[0].font.size = Pt(10 if n else 18)
    columns = deck.slides.add_slide(deck.slide_layouts[3])
    columns.shapes.title.text = "Visits"
    columns.placeholders[1].text = columns.placeholders[2].text = "Open"
    columns.placeholders[2].text_frame.paragraphs[0].runs[0].font.size = Pt(14)
    deck.save(str(source))
    slides = [{**slide, "sourceIndex": i} for i, slide in enumerate(pptx_read_model(source, policy=policy)["slides"])]
    slides[3].update(bullets=["Open"] * 13, bulletsRight=["Open"] * 2)
    slides[0]["bullets"] = ["Hours", "Open on Monday", "Open on Tuesday", "Closed on Friday"]
    slides[1]["bullets"] = ["Open"] * 9
    slides[2]["table"]["rows"] += [["Day 12"], ["Day 13"]]
    pptx_write_model(path, {"sourcePath": str(source), "slides": slides}, policy=policy)
    first, second, third, fourth = Presentation(str(path)).slides
    box = next(s for s in first.shapes if s.has_text_frame and "Hours" in s.text_frame.text)
    assert [_size(p, 0) for p in box.text_frame.paragraphs] == [24, 12, 12, 12]
    assert [_size(p, 0) for p in second.placeholders[1].text_frame.paragraphs] == [28] + [24] * 8
    assert [_size(fourth.placeholders[n].text_frame.paragraphs[0], 0) for n in (1, 2)] == [18, 10]
    rows = next(s for s in third.shapes if s.has_table).table.rows
    assert {_size(row.cells[0].text_frame.paragraphs[0], 0) for row in list(rows)[1:]} == {10}


def test_a_deck_whose_layout_lost_a_box_is_saved(tmp_path: Path) -> None:
    work, policy, _ = _setup_env(tmp_path)
    source, path = work / "source.pptx", work / "deck.pptx"
    deck = Presentation()
    for _ in range(3):
        slide = deck.slides.add_slide(deck.slide_layouts[1])
        slide.shapes.title.text = "Visits"
        slide.placeholders[1].text = "Open"
    deck.slides[2].shapes.add_table(2, 1, Inches(1), Inches(4), Inches(6), Inches(1)).table.cell(0, 0).text = "Day"
    for holder in list(deck.slide_layouts[1].placeholders):
        holder._element.getparent().remove(holder._element)
    deck.save(str(source))
    slides = [{**slide, "sourceIndex": i} for i, slide in enumerate(pptx_read_model(source, policy=policy)["slides"])]
    assert Presentation(str(source)).slides[0].placeholders[1].width is None
    slides[0]["bullets"] = ["Open", "Every day"]
    slides[1].update(layout="table", table={"headers": ["Day"], "rows": [["Monday"]]})
    slides[2]["bullets"] = ["Open", "Every day"]
    pptx_write_model(path, {"sourcePath": str(source), "slides": slides}, policy=policy)
    again = pptx_read_model(path, policy=policy)["slides"]
    assert [slide["bullets"] for slide in again] == [["Open", "Every day"], ["Open"], ["Open", "Every day"]]
    assert again[1]["table"]["rows"] == [["Monday"]]
    assert _size(Presentation(str(path)).slides[0].placeholders[1].text_frame.paragraphs[0], 0) == 0
