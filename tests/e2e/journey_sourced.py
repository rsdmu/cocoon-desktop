"""A change that says where its words were read: quoted beside the decision, one press away from the file."""

from __future__ import annotations

import pathlib
import re

from playwright.sync_api import expect

from pdf_files import PdfMaker, stacked

from .journey_composer import add, items
from .journey_write import bar, begin, select
from .person import LONG, Person

READ = "Phone: 514 555-0199"


def test_a_change_leads_to_where_it_was_read(person: Person, tmp_path: pathlib.Path) -> None:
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
    card = PdfMaker().page(stacked(["Card of Ana Roy."])).page(stacked([READ, "Laval"])).save(tmp_path / "Card.pdf")
    with page.expect_file_chooser() as chooser:
        add(person, "composer.attachFiles")
    chooser.value.set_files(card)
    expect(items(person)).to_have_count(1)
    # The draft names the file as the gateway does, once it has it.
    kept = "() => Object.values(sessionStorage).map(one => /up_[a-z0-9]+/.exec(one)?.[0]).find(Boolean)"
    upload = page.wait_for_function(kept).json_value()
    source = {"sourcePath": f"upload:{upload}", "fileName": "Card.pdf", "location": "page 2", "excerpt": READ}

    def with_source(route) -> None:
        answer = route.fetch()
        said = answer.json()
        for one in said.get("changeSets", []):
            for change in one["changes"]:
                change["sources"] = [source]
        route.fulfill(response=answer, json=said)

    page.route(re.compile(r"/api/sessions/[^/?]+$"), with_source)
    page.reload()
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
