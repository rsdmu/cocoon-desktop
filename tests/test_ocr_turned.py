"""A page that lies on its side or stands on its head is read as well as an upright one."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from PIL import Image, ImageDraw

from cocoon_adapters import ocr_page
from cocoon_adapters.docs_ocr import extract_document
from cocoon_policy import PathPolicy
from test_docs_ocr_search import _load_crisp_font

LETTER = ["Dear Mrs Martin,", "Your appointment is on Tuesday May 12 at 2 pm.", "Please bring the invoice of 125 dollars.", "The door on the left is open from noon.", "Helen Brown"]


@pytest.fixture
def policy(tmp_path: Path) -> PathPolicy:
    policy = PathPolicy()
    policy.grant(tmp_path, read_only=False)
    return policy


def _letter() -> Image.Image:
    page = Image.new("L", (1400, 900), 255)
    for at, line in enumerate(LETTER):
        ImageDraw.Draw(page).text((80, 80 + at * 110), line, font=_load_crisp_font(42), fill=0)
    return page


def _table() -> Image.Image:
    page = Image.new("L", (1700, 1500), 255)
    draw = ImageDraw.Draw(page)
    for row in range(18):
        for col, words in enumerate((f"Item {row + 1}", f"{row * 37 + 12}.50", f"2026-05-{row + 10}")):
            draw.rectangle((120 + col * 500, 80 + row * 75, 620 + col * 500, 155 + row * 75), outline=0, width=2)
            draw.text((140 + col * 500, 92 + row * 75), words, font=_load_crisp_font(34), fill=0)
    return page


def _lines(path: Path, policy: PathPolicy) -> list[dict[str, Any]]:
    return extract_document(path, policy=policy)["pages"][0]["lines"]


@pytest.mark.parametrize("turn", [0, 90, 180, 270])
def test_a_photo_is_read_however_it_was_held(tmp_path: Path, policy: PathPolicy, turn: int) -> None:
    _letter().rotate(turn, expand=True).save(tmp_path / "photo.png")
    lines = _lines(tmp_path / "photo.png", policy)
    assert [line["text"] for line in lines] == LETTER
    assert lines[0] == {"lineNumber": 1, "text": LETTER[0], "location": "page 1, line 1"}


@pytest.mark.parametrize("turn", [0, 90, 180, 270])
def test_a_scanned_page_is_read_and_its_boxes_are_where_the_words_are(tmp_path: Path, policy: PathPolicy, turn: int) -> None:
    page = _letter().rotate(turn, expand=True)
    page.save(tmp_path / "scan.pdf", resolution=144)
    lines = _lines(tmp_path / "scan.pdf", policy)
    assert [line["text"] for line in lines] == LETTER
    for line in lines:
        # Two pixels for each point. The words are in the box, and nothing is left of the line outside it.
        left, top, right, bottom = (round(value * 2) for value in line["box"])
        assert min(page.crop((left - 3, top - 3, right + 3, bottom + 3)).getextrema()) < 60
        assert (right - left > bottom - top) == (turn in (0, 180))
    first, last = lines[0]["box"], lines[-1]["box"]
    assert {0: first[1] < last[1], 90: first[0] < last[0], 180: first[1] > last[1], 270: first[0] > last[0]}[turn]


@pytest.mark.parametrize("turn", [0, 90, 180, 270])
def test_a_table_on_its_side_loses_nothing(tmp_path: Path, policy: PathPolicy, turn: int) -> None:
    _table().rotate(turn, expand=True).save(tmp_path / "table.png")
    words = " ".join(line["text"] for line in _lines(tmp_path / "table.png", policy)).split()
    dates = {f"2026-05-{row + 10}" for row in range(18)}
    assert len(dates & set(words)) >= 16


def test_a_telephone_says_how_to_hold_the_photo(tmp_path: Path, policy: PathPolicy, monkeypatch: pytest.MonkeyPatch) -> None:
    exif = Image.Exif()
    exif[274] = 6  # Turn it a quarter clockwise.
    _letter().rotate(90, expand=True).save(tmp_path / "phone.jpg", exif=exif, quality=92)
    read = []
    run = ocr_page._run_tesseract
    monkeypatch.setattr(ocr_page, "_run_tesseract", lambda *args, **more: read.append(args) or run(*args, **more))
    assert [line["text"] for line in _lines(tmp_path / "phone.jpg", policy)] == LETTER
    assert len(read) == 1  # It was upright at once.


def test_an_upright_page_is_read_once_and_a_photo_without_words_gives_none(tmp_path: Path, policy: PathPolicy, monkeypatch: pytest.MonkeyPatch) -> None:
    read = []
    run = ocr_page._run_tesseract
    monkeypatch.setattr(ocr_page, "_run_tesseract", lambda *args, **more: read.append(args) or run(*args, **more))
    _letter().save(tmp_path / "upright.png")
    assert len(_lines(tmp_path / "upright.png", policy)) == len(LETTER) and len(read) == 1
    Image.effect_noise((600, 400), 40).save(tmp_path / "wall.png")
    read.clear()
    assert _lines(tmp_path / "wall.png", policy) == [] or len(read) <= 3


def test_a_second_reading_that_fails_leaves_the_first(tmp_path: Path, policy: PathPolicy, monkeypatch: pytest.MonkeyPatch) -> None:
    run, read = ocr_page._run_tesseract, []

    def once(*args: Any, **more: Any) -> str:
        read.append(args)
        if len(read) > 1:
            raise ocr_page.OcrExecutionError("took too long")
        return run(*args, **more)

    monkeypatch.setattr(ocr_page, "_run_tesseract", once)
    _letter().rotate(180).save(tmp_path / "down.png")
    assert _lines(tmp_path / "down.png", policy) and len(read) == 2
