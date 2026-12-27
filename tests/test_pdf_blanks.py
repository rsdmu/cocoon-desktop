"""A form that is only printed: where one writes, and what is asked there."""

from __future__ import annotations

from pathlib import Path

import pytest

from cocoon_adapters.pdf_blanks import pdf_blanks_read
from cocoon_policy.paths import PathPolicy, PolicyError
from pdf_forms import FormMaker


@pytest.fixture
def policy(tmp_path: Path) -> PathPolicy:
    made = PathPolicy()
    made.grant(tmp_path, kind="directory")
    return made


def asked(form: FormMaker, tmp_path: Path, policy: PathPolicy, kind: str = "text") -> list[tuple[int, str, str]]:
    found = pdf_blanks_read(form.save(tmp_path / "form.pdf"), policy=policy)["fields"]
    assert all(0 <= share <= 1 for one in found for share in one["box"])
    assert len({one["id"] for one in found}) == len(found)
    return [(one["page"], one["label"], one.get("title", "")) for one in found if one["type"] == kind]


def line(form: FormMaker, x: float, y: float, width: float) -> FormMaker:
    return form.draw(x, y, width, 0.7, 0)


def cell(form: FormMaker, x: float, y: float, width: float, height: float) -> FormMaker:
    for side in ((x, y, width, 0.7), (x, y + height, width, 0.7), (x, y, 0.7, height), (x + width, y, 0.7, height)):
        form.draw(*side, 0)
    return form


def test_a_typed_line_a_drawn_line_and_the_room_after_a_colon(tmp_path: Path, policy: PathPolicy) -> None:
    form = FormMaker().say(50, 40, "Garden club", 20)
    form.say(50, 100, "Full name: ______________________").say(320, 100, "Phone ................................")
    line(form.say(50, 140, "Town"), 85, 141, 200)
    form.say(50, 180, "Email:").say(50, 220, "Bring this page to the desk before the end of the month.")
    assert [label for _, label, _ in asked(form, tmp_path, policy)] == ["Full name", "Phone", "Town", "Email"]


def test_the_empty_cells_of_a_table_under_their_part(tmp_path: Path, policy: PathPolicy) -> None:
    form = FormMaker().say(50, 40, "Garden club", 20).say(50, 90, "Emergency contact", 16)
    for row, words in enumerate(("Name", "Phone")):
        cell(form, 50, 110 + row * 24, 120, 24).say(56, 126 + row * 24, words)
        cell(form, 170, 110 + row * 24, 200, 24)
    assert asked(form, tmp_path, policy) == [(1, "Name", "Emergency contact"), (1, "Phone", "Emergency contact")]


def test_small_words_at_the_top_of_a_cell_leave_the_rest_of_it_free(tmp_path: Path, policy: PathPolicy) -> None:
    form = FormMaker().say(50, 40, "Membership form", 20)
    cell(form, 50, 80, 200, 34).say(54, 90, "Family name", 8)
    cell(form, 250, 80, 200, 34).say(254, 90, "First name", 8)
    assert [label for _, label, _ in asked(form, tmp_path, policy)] == ["Family name", "First name"]


def test_a_letter_a_rule_under_a_title_and_an_empty_grid_ask_nothing(tmp_path: Path, policy: PathPolicy) -> None:
    form = line(FormMaker().say(50, 60, "Rules of the garden", 20), 50, 66, 500)
    form.say(50, 100, "The garden opens at nine: please close the gate behind you.").say(50, 120, "Dogs stay on the path.")
    for row in range(3):
        cell(form, 50, 300 + row * 24, 200, 24)
    assert asked(form, tmp_path, policy) == []


def test_a_box_to_tick_is_told_apart_and_the_second_page_has_its_number(tmp_path: Path, policy: PathPolicy) -> None:
    form = FormMaker().say(50, 60, "First name: ____________________")
    form.draw(50, 90, 10, 10).say(66, 99, "I want the newsletter")
    form.page().say(50, 60, "Last name: ____________________")
    assert [(page, label) for page, label, _ in asked(form, tmp_path, policy)] == [(1, "First name"), (2, "Last name")]
    assert [label for _, label, _ in asked(form, tmp_path, policy, "check")] == ["I want the newsletter"]


def test_a_file_that_was_not_given_is_not_read(tmp_path: Path) -> None:
    with pytest.raises(PolicyError):
        pdf_blanks_read(FormMaker().say(50, 60, "Name: ______").save(tmp_path / "form.pdf"), policy=PathPolicy())
