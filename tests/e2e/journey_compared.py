"""Two versions of one text: what differs is in the answer, and a press shows its place."""

from __future__ import annotations

import pathlib

from playwright.sync_api import expect

from pdf_files import PdfMaker, stacked

from .journey_composer import add, items, sent
from .journey_told import told
from .person import LONG, Person

OLD, NEW = "Lease 2025.pdf", "Lease 2026.pdf"


def lease(path: pathlib.Path, rent: str, last: str) -> pathlib.Path:
    return PdfMaker().page(stacked(["The lease begins in July."])).page(stacked([f"The rent is ${rent} a month.", last])).save(path)


def test_a_difference_shows_its_place_in_either_version(person: Person, tmp_path: pathlib.Path) -> None:
    page = person.page
    messages = sent(person)
    files = [lease(tmp_path / OLD, "1,240", "Heating is included."), lease(tmp_path / NEW, "1,300", "No pets.")]
    with page.expect_file_chooser() as chooser:
        add(person, "composer.attachFiles")
    chooser.value.set_files(files)
    expect(items(person)).to_have_count(2)
    person.ask(person.pick("What changed?", "Qu’est-ce qui a changé?"))
    page.wait_for_url("**/#/s/**", timeout=LONG)
    person.answered()

    [message] = messages
    before, after = ({"sourcePath": f"upload:{one['uploadId']}", "fileName": one["name"]} for one in message["attachments"])

    def compare(answer: dict) -> None:
        def at(version: dict, words: str) -> dict:
            return {**version, "location": "page 2", "excerpt": words}

        rent = ["The rent is $1,240 a month.", "The rent is $1,300 a month."]
        answer["compared"] = {
            "before": before, "after": after, "notes": [],
            "differences": [
                {"id": "a", "kind": "changed", "before": rent[0], "after": rent[1], "from": at(before, rent[0]), "to": at(after, rent[1])},
                {"id": "b", "kind": "removed", "before": "Heating is included.", "after": "", "from": at(before, "Heating is included.")},
            ],
        }

    told(person, compare)
    opened: list[str] = []
    page.on("request", lambda one: opened.append(one.url) if one.method == "POST" and one.url.endswith("/docs") else None)
    rows = page.get_by_role("region", name=person.t("chat.differences")).get_by_role("listitem")
    expect(rows).to_have_count(2)
    expect(rows.first.locator("ins")).to_have_text("1,300")
    marks = person.work.locator(".cv-src-sheet[data-page='2'] .cv-src-marks > *")
    for row, name in ((rows.first, NEW), (rows.last, OLD), (rows.first, NEW)):
        row.get_by_role("button").click()
        expect(person.work.get_by_text(name.removesuffix(".pdf")).first).to_be_visible(timeout=LONG)
        expect(marks.first).to_be_visible(timeout=LONG)
        expect(row).to_be_in_viewport()
    assert len(opened) == 2, "Each version is opened once, however often one presses"
