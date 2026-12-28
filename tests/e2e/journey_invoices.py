"""Invoices given together: one line for each in a sheet, and totals that follow a correction by hand."""

from __future__ import annotations

import pathlib
import re

from playwright.sync_api import expect

from pdf_files import PdfMaker, stacked

from .journey_composer import add, items
from .journey_remove import cell
from .journey_sheet import content, saved
from .person import LONG, Person
from .server import Cocoon


def invoice(path: pathlib.Path, *lines: str) -> pathlib.Path:
    return PdfMaker().page(stacked(lines)).save(path)


def test_invoices_become_a_sheet(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    page = person.page
    files = [
        invoice(tmp_path / "Roof.pdf", "Toitures Belair inc.", "Invoice no. 2041", "Invoice date: 2026-04-03", "Subtotal: $500.00", "GST: $25.00", "QST: $49.88", "Total: $574.88"),
        invoice(tmp_path / "Tools.pdf", "Harbour Tools Ltd.", "Invoice no. 77", "Invoice date: 2026-04-05", "Subtotal: CA$100.00", "HST: CA$15.00", "Total: CA$125.00"),
    ]
    with page.expect_file_chooser() as chooser:
        add(person, "composer.attachFiles")
    chooser.value.set_files(files)
    expect(items(person)).to_have_count(2)
    person.ask(person.pick("Put these invoices in a spreadsheet", "Mets ces factures dans un tableur"))
    page.wait_for_url("**/#/s/**", timeout=LONG)
    person.answered()

    expect(cell(person, "B2")).to_contain_text("Toitures Belair inc.", timeout=LONG)
    expect(cell(person, "B3")).to_contain_text("Harbour Tools Ltd.")
    # The second one does not add up: its line says so, and nothing is put right in silence.
    expect(cell(person, "J3")).to_contain_text("115")
    # From an amount to its invoice, and back. A total was read nowhere.
    way = page.get_by_role("button", name=re.compile(person.pick("^Read in ", "^Lu dans ")))
    cell(person, "D2").click()
    expect(way).to_have_accessible_name(re.compile("Roof.pdf"))
    way.click()
    expect(person.work).to_contain_text("Toitures Belair inc.", timeout=LONG)
    expect(person.work.get_by_role("grid")).to_have_count(0)
    page.get_by_test_id("cv-works").click()
    works = page.get_by_role("menu", name=person.t("canvas.works")).locator("[role^='menuitem']")
    works.filter(has_text=person.pick("Invoices", "Factures")).first.click()
    cell(person, "G4").click()
    expect(content(person, "G4")).to_have_value("=SUM(G2:G3)")
    expect(way).to_have_count(0)

    cell(person, "G3").click()
    page.keyboard.type("115")
    page.keyboard.press("Enter")
    expect(cell(person, "G4")).to_contain_text("689")

    sheet = saved(person, cocoon).worksheets[0]
    assert [sheet[at].value for at in ("D2", "E2", "F2", "G3", "G4")] == [500, 25, 49.88, 115, "=SUM(G2:G3)"]
