"""« What changed? » on two real Word files, from the request to the place in each version."""

from __future__ import annotations

import pathlib

from docx import Document
from playwright.sync_api import expect

from .journey_compared import rows_of
from .journey_composer import add, items
from .person import LONG, Person

OLD = ["Lease", "The lease begins on July 1.", "The rent is $1,240 a month, due on the first day.", "Heating is included.", "The tenant insures their belongings."]
NEW = ["Lease", "The lease begins on July 1.", "The rent is $1,300 a month, due on the first day.", "The tenant insures their belongings.", "No pets are allowed in the building."]


def word(path: pathlib.Path, lines: list[str]) -> pathlib.Path:
    document = Document()
    document.add_heading(lines[0], 1)
    for line in lines[1:]:
        document.add_paragraph(line)
    document.save(path)
    return path


def test_what_changed_between_two_word_files(person: Person, tmp_path: pathlib.Path) -> None:
    page = person.page
    files = [word(tmp_path / "Lease 2025.docx", OLD), word(tmp_path / "Lease 2026.docx", NEW)]
    with page.expect_file_chooser() as chooser:
        add(person, "composer.attachFiles")
    chooser.value.set_files(files)
    expect(items(person)).to_have_count(2)
    person.ask(person.pick("What changed?", "Qu’est-ce qui a changé?"))
    page.wait_for_url("**/#/s/**", timeout=LONG)
    person.answered()
    rows = rows_of(person)
    expect(rows).to_have_count(3)
    expect(rows.locator("del")).to_have_text(["1,240", "Heating is included."])
    expect(rows.locator("ins")).to_have_text(["1,300", "No pets are allowed in the building."])
    for words, line in (("1,300", NEW[2]), ("No pets", NEW[4]), ("Heating", OLD[3])):
        rows.filter(has_text=words).get_by_role("button").click()
        expect(person.work.locator(".cv-pulse")).to_have_text(line, timeout=LONG)
        expect(person.work.locator(".cv-pulse")).to_be_in_viewport()
