"""Tests for Cocoon PowerPoint adapter wrapping `python-pptx` (MIT)."""

from __future__ import annotations

import zipfile
from pathlib import Path

import pytest
from PIL import Image, ImageDraw
from pptx import Presentation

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
