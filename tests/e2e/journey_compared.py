"""Two versions of one text: what differs is in the answer, and a press shows its place."""

from __future__ import annotations

import pathlib

from playwright.sync_api import Locator, expect

from pdf_files import PdfMaker, stacked

from .journey_composer import add, items, sent
from .journey_told import told
from .person import LONG, Person

OLD, NEW = "Lease 2025.pdf", "Lease 2026.pdf"


def lease(path: pathlib.Path, rent: str, last: str) -> pathlib.Path:
    return PdfMaker().page(stacked(["The lease begins in July."])).page(stacked([f"The rent is ${rent} a month.", last])).save(path)


def two_leases(person: Person, folder: pathlib.Path) -> list[str]:
    """The answer compares two real files. What is given back: each opening of a file from then on."""
    page = person.page
    messages = sent(person)
    files = [lease(folder / OLD, "1,240", "Heating is included."), lease(folder / NEW, "1,300", "No pets.")]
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
    person.page.on("request", lambda one: opened.append(one.url) if one.method == "POST" and one.url.endswith("/docs") else None)
    return opened


def rows_of(person: Person) -> Locator:
    return person.page.get_by_role("region", name=person.t("chat.differences")).get_by_role("listitem")


def shows(person: Person, name: str) -> None:
    expect(person.work.get_by_text(name.removesuffix(".pdf"), exact=True).first).to_be_visible(timeout=LONG)
    expect(person.work.locator(".cv-src-sheet[data-page='2'] .cv-src-marks > *").first).to_be_visible(timeout=LONG)


def test_a_difference_shows_its_place_in_either_version(person: Person, tmp_path: pathlib.Path) -> None:
    opened = two_leases(person, tmp_path)
    rows = rows_of(person)
    expect(rows).to_have_count(2)
    expect(rows.first.locator("ins")).to_have_text("1,300")
    for row, name in ((rows.first, NEW), (rows.last, OLD), (rows.first, NEW)):
        row.get_by_role("button").click()
        shows(person, name)
        expect(row).to_be_in_viewport()
    assert len(opened) == 2, "Each version is opened once, however often one presses"


def test_the_last_difference_pressed_is_the_one_shown(person: Person, tmp_path: pathlib.Path) -> None:
    page = person.page
    opened = two_leases(person, tmp_path)
    changed, removed = (rows_of(person).nth(n).get_by_role("button") for n in range(2))
    # Twice at once on a version that is not open yet.
    changed.dblclick()
    shows(person, NEW)
    assert len(opened) == 1, "A double press opened the file twice"
    # The other version, then this one again before the other could open: slowly, then as it comes.
    page.route("**/docs", lambda route: (page.wait_for_timeout(600), route.continue_()))
    removed.click()
    changed.click()
    page.wait_for_timeout(2000)
    shows(person, NEW)
    page.unroute("**/docs")
    # Both are open now.
    removed.click()
    changed.click()
    page.wait_for_timeout(800)
    shows(person, NEW)
    changed.click()
    removed.click()
    page.wait_for_timeout(800)
    shows(person, OLD)
    assert len(opened) == 2
    # Closed, a version is opened again: nothing of the first opening is trusted.
    for name in (OLD, NEW):
        expect(person.work.get_by_text(name.removesuffix(".pdf"), exact=True).first).to_be_visible(timeout=LONG)
        page.get_by_test_id("cv-more").click()
        page.get_by_role("menuitem", name=person.t("canvas.close"), exact=True).click()
    expect(person.work.locator(".cv-src-sheet")).to_have_count(0, timeout=LONG)
    removed.click()
    changed.click()
    page.wait_for_timeout(800)
    shows(person, NEW)
    expect(page.locator(".ct-toast-danger")).to_have_count(0)
    assert len(opened) == 4
