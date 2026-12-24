"""Documents that are read: a PDF with its sources, a scan."""

from __future__ import annotations

import pytest
from playwright.sync_api import expect

from .person import LONG, Person
from .server import ROOT

REPORTS = {"en": "examples/en/facility-report.pdf", "fr": "examples/fr/rapport-entretien.pdf"}
SCANS = {"en": "examples/en/scanned-invoice.png", "fr": "examples/fr/facture-numerisee.png"}


def test_a_source_opens_its_page(person: Person) -> None:
    person.open_file(ROOT / REPORTS[person.locale])
    page_of_pdf = person.work.locator("canvas").first
    expect(page_of_pdf).to_be_visible(timeout=LONG)
    person.ask(person.pick("What are the urgent findings in this report?", "Quels sont les constats prioritaires de ce rapport ?"))
    person.answered()
    sources = person.talk.get_by_role("list", name=person.t("chat.sources")).last
    sources.get_by_role("button").first.click()
    expect(person.work.locator("mark, [data-mark], .cv-mark").first).to_be_visible()


@pytest.mark.slow
def test_a_scan_is_read_here(person: Person) -> None:
    person.open_file(ROOT / SCANS[person.locale])
    expect(person.work.locator("img, canvas").first).to_be_visible(timeout=LONG)
    person.ask(person.pick("What is the total of this invoice?", "Quel est le total de cette facture ?"))
    person.answered(timeout=3 * LONG)
    expect(person.talk.get_by_role("list", name=person.t("chat.sources")).last).to_be_visible()
