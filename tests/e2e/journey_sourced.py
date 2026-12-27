"""A change that says where its words were read: quoted beside the decision, one press away from the file."""

from __future__ import annotations

import pathlib
import re

import pytest
from playwright.sync_api import expect

from pdf_files import PdfMaker, stacked

from .journey_composer import add, items
from .journey_write import bar, begin, select
from .person import LONG, Person

READ = "Phone: 514 555-0199"
LONG_READ = " ".join(f"Clause {n} of the card says where Ana Roy may be reached on a working day." for n in range(1, 9))


def sourced(person: Person, folder: pathlib.Path, words: str) -> None:
    """A letter with one change that waits, read on the second page of a real file."""
    page = person.page
    line = person.pick(
        "The library will be closed on Monday because of the works that have to be done in the main hall.",
        "La bibliothèque sera fermée lundi en raison des travaux qui doivent être faits dans la grande salle.",
    )
    begin(person, line)
    select(person, line[:14])
    person.button("text.shorten", bar(person)).click()
    review = page.get_by_test_id("cv-review")
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    card = PdfMaker().page(stacked(["Card of Ana Roy."])).page(stacked([READ, "Laval"])).save(folder / "Card.pdf")
    with page.expect_file_chooser() as chooser:
        add(person, "composer.attachFiles")
    chooser.value.set_files(card)
    expect(items(person)).to_have_count(1)
    # The draft names the file as the gateway does, once it has it.
    kept = "() => Object.values(sessionStorage).map(one => /up_[a-z0-9]+/.exec(one)?.[0]).find(Boolean)"
    upload = page.wait_for_function(kept).json_value()
    source = {"sourcePath": f"upload:{upload}", "fileName": "Card.pdf", "location": "page 2", "excerpt": words}

    def with_source(route) -> None:
        answer = route.fetch()
        said = answer.json()
        for one in said.get("changeSets", []):
            for change in one["changes"]:
                change["sources"] = [source]
        route.fulfill(response=answer, json=said)

    page.route(re.compile(r"/api/sessions/[^/?]+$"), with_source)
    page.reload()


def test_a_change_leads_to_where_it_was_read(person: Person, tmp_path: pathlib.Path) -> None:
    page = person.page
    sourced(person, tmp_path, READ)
    review = page.get_by_test_id("cv-review")
    read = review.get_by_role("list", name=person.t("canvas.readFrom")).get_by_role("button")
    expect(read).to_have_text(re.compile(f"{re.escape(READ)}.*Card\\.pdf, page 2"), timeout=LONG)
    # The words that decide stay in sight beside it.
    expect(review.get_by_role("button", name=person.t("canvas.accept"), exact=True)).to_be_in_viewport()
    read.click()
    expect(person.work.locator(".cv-src-sheet[data-page='2'] .cv-src-marks > *").first).to_be_visible(timeout=LONG)
    # Back to the document by the line of its changes.
    person.button("chat.review", person.talk).click()
    expect(review).to_be_visible(timeout=LONG)
    person.button("canvas.accept", review).click()
    expect(review).to_have_count(0, timeout=LONG)


def test_a_change_asked_for_after_its_source_stays(person: Person, tmp_path: pathlib.Path) -> None:
    """The file is slow to open; « Review » is pressed before it comes."""
    page = person.page
    sourced(person, tmp_path, READ)
    review = page.get_by_test_id("cv-review")
    read = review.get_by_role("list", name=person.t("canvas.readFrom")).get_by_role("button")

    def slowly(route) -> None:
        answer = route.fetch()
        page.wait_for_timeout(1200)
        route.fulfill(response=answer)

    page.route("**/docs", slowly)
    read.click(timeout=LONG)
    person.button("chat.review", person.talk).click()
    page.wait_for_timeout(2500)
    expect(review).to_be_visible()
    expect(person.work.locator("[contenteditable='true']").first).to_be_visible()


@pytest.mark.parametrize("width", [1440, 1024, 390])
def test_a_long_passage_leaves_the_decision_in_sight(person: Person, tmp_path: pathlib.Path, width: int) -> None:
    page = person.page
    sourced(person, tmp_path, LONG_READ)
    page.set_viewport_size({"width": width, "height": 800})
    review = page.get_by_test_id("cv-review")
    expect(review.get_by_text("Clause 1 of")).to_be_visible(timeout=LONG)
    for word in ("accept", "reject"):
        expect(review.get_by_role("button", name=person.t(f"canvas.{word}"), exact=True)).to_be_in_viewport(ratio=1)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    passage = review.locator(".cv-review-from")
    assert passage.evaluate("one => one.scrollWidth <= one.clientWidth + 1")
    assert passage.bounding_box()["height"] < 160
