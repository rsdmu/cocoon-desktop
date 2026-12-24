"""A budget, slides and a reply: changed in the page, checked in the files."""

from __future__ import annotations

import email
import email.policy
import re

import openpyxl
import pptx
from playwright.sync_api import expect

from .person import LONG, Person
from .server import ROOT, Cocoon

BUDGETS = {"en": "examples/en/quarterly-budget.xlsx", "fr": "examples/fr/budget-trimestriel.xlsx"}


def test_budget(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    person.open_file(ROOT / BUDGETS[person.locale])
    charts = len(openpyxl.load_workbook(ROOT / BUDGETS[person.locale]).worksheets[0]._charts)
    grid = page.get_by_role("grid")
    expect(grid).to_be_visible(timeout=LONG)
    total = {"en": 6, "fr": 5}[person.locale]
    cell = lambda name: grid.get_by_role("gridcell", name=re.compile(rf"^{name}(,|$)"))  # noqa: E731
    sums = cell(f"B{total}").inner_text()
    cell("B2").click()
    page.keyboard.type("20000")
    page.keyboard.press("Enter")
    expect(cell(f"B{total}")).not_to_have_text(sums)
    digits = re.sub(r"\D", "", cell(f"B{total}").inner_text())
    assert digits.startswith({"en": "46700", "fr": "43200"}[person.locale]), digits

    cell("A1").click()
    page.keyboard.down("Shift")
    cell(f"B{total - 1}").click()
    page.keyboard.up("Shift")
    person.button("sheet.more", page.get_by_role("toolbar", name=person.t("sheet.tools"))).click()
    page.get_by_role("menuitem", name=person.t("sheet.addChart"), exact=True).click()
    insert = person.button("sheet.insert")
    if insert.count():
        insert.click()
    expect(person.work.get_by_role("img").or_(person.work.locator("figure svg")).first).to_be_visible()

    person.save_copy()
    sheet = openpyxl.load_workbook(cocoon.saved(".xlsx")).worksheets[0]
    assert sheet["B2"].value == 20000
    assert sheet[f"B{total}"].value == f"=SUM(B2:B{total - 1})"
    assert sheet["D2"].value == "=C2-B2"
    assert len(sheet._charts) == charts + 1


def test_slides(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    person.open_file(ROOT / "examples/en/projects-briefing.pptx")
    strip = page.get_by_role("navigation", name=person.t("slides.strip"))
    slides = strip.locator("button[aria-label]").filter(has=page.locator(".cv-thumb-page"))
    expect(slides).to_have_count(2)
    person.button("slides.add", person.work).first.click()
    expect(slides).to_have_count(3)
    title = page.get_by_role("textbox", name=person.t("slides.title"), exact=True)
    title.click()
    page.keyboard.type("Étapes à venir")
    page.keyboard.press("Tab")
    expect(strip.get_by_role("button", name=re.compile("Étapes à venir")).first).to_be_visible()
    person.button("slides.present").click()
    show = page.get_by_role("dialog", name=person.t("slides.presentation"))
    expect(show).to_be_visible()
    page.keyboard.press("Home")
    expect(show.get_by_text("Q2 Community Projects Briefing").first).to_be_visible()
    # The new slide came after the first.
    page.keyboard.press("ArrowRight")
    page.keyboard.press("ArrowRight")
    expect(show.get_by_text("Budget Highlights").first).to_be_visible()
    page.keyboard.press("Escape")
    expect(show).to_have_count(0)
    person.save_copy()
    saved = pptx.Presentation(str(cocoon.saved(".pptx")))
    texts = [shape.text_frame.text for slide in saved.slides for shape in slide.shapes if shape.has_text_frame]
    assert len(saved.slides) == 3
    assert "Étapes à venir" in texts


def test_reply_waits_for_a_yes(person: Person, cocoon: Cocoon) -> None:
    person.open_file(ROOT / "examples/en/citizen-inquiry.eml")
    person.ask(person.pick("Draft a reply to this email", "Rédigez une réponse à ce courriel"))
    person.answered()
    subject = person.work.get_by_role("textbox", name=re.compile("^(Subject|Objet)"))
    expect(subject).to_be_visible()
    # Asking to send leaves everything here: no account is on, and nothing goes without a yes.
    person.ask(person.pick("Send this email", "Envoyez ce courriel"))
    person.answered()
    expect(person.page.get_by_text(re.compile("Message sent to|Courriel envoyé à"))).to_have_count(0)
    person.save_copy()
    message = email.message_from_bytes(cocoon.saved(".eml").read_bytes(), policy=email.policy.default)
    assert message["Subject"]
    body = message.get_body(("plain", "html"))
    assert body and len(body.get_content().split()) > 5
