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


def test_points_beside_a_table_are_seen(person: Person, cocoon: Cocoon, tmp_path) -> None:
    """A slide of a person may hold a table and points: both are on the screen, and both are saved."""
    deck = pptx.Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[1])
    slide.shapes.title.text = "Loyers"
    slide.placeholders[1].text_frame.text = "Deux loyers en retard"
    table = slide.shapes.add_table(2, 2, 914400, 3000000, 6000000, 800000).table
    for at, words in enumerate(["Qui", "Reste", "Anne", "250"]):
        table.cell(at // 2, at % 2).text = words
    file = tmp_path / "loyers.pptx"
    deck.save(str(file))
    person.open_file(file)
    point = person.work.get_by_role("textbox", name=person.t("slides.point", n=1), exact=True)
    expect(point).to_have_text("Deux loyers en retard")
    expect(person.work.get_by_text("Anne").first).to_be_visible()
    point.click()
    person.page.keyboard.press("End")
    person.page.keyboard.type(" ce mois")
    person.save_copy()
    [saved] = pptx.Presentation(str(cocoon.saved(".pptx"))).slides
    words = [shape.text_frame.text for shape in saved.shapes if shape.has_text_frame]
    assert any("Deux loyers en retard ce mois" in text for text in words), words
    assert any(shape.has_table for shape in saved.shapes)


def test_a_proposed_cell_is_decided_at_the_foot(person: Person, cocoon: Cocoon) -> None:
    person.open_file(ROOT / BUDGETS[person.locale])
    grid = person.page.get_by_role("grid")
    expect(grid).to_be_visible(timeout=LONG)
    person.ask(person.pick("Change B3 to 15000", "Changez B3 en 15000"))
    review = person.page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    # It is shown before it is decided: the sheet went to the cell.
    here = grid.get_by_role("gridcell", name=re.compile(r"^B3\W")).first
    expect(here).to_have_attribute("aria-selected", "true")
    # The person chose nothing: the cell is not given to the next request, and the words to decide do not move.
    where = review.bounding_box()
    person.page.wait_for_timeout(500)
    expect(person.page.locator(".ch-chips li")).to_have_count(0)
    assert review.bounding_box() == where
    person.button("canvas.accept", review).click()
    expect(review).to_have_count(0)
    here.click()
    expect(person.page.locator(".ch-chips li")).to_have_count(1)
    person.save_copy()
    assert openpyxl.load_workbook(cocoon.saved(".xlsx")).worksheets[0]["B3"].value == 15000


def test_a_cell_asked_twice_is_one_change(person: Person, cocoon: Cocoon) -> None:
    """Asked again before the first has its yes: one proposal, with the last number. What the cell shows is what is written."""
    person.open_file(ROOT / BUDGETS[person.locale])
    page = person.page
    grid = page.get_by_role("grid")
    expect(grid).to_be_visible(timeout=LONG)
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    proposed = grid.locator("[data-change] ins")
    for number in ("15000", "16000"):
        person.ask(person.pick(f"Change B3 to {number}", f"Changez B3 en {number}"))
        expect(proposed).to_have_text(re.compile(rf"{number[:2]}\D?{number[2:]}"), timeout=LONG)
        person.answered()
        expect(proposed).to_have_count(1)
        expect(person.button("canvas.next", review)).to_have_count(0)
    person.button("canvas.accept", review).click()
    expect(review).to_have_count(0)
    # Nothing was lost on the way, so nothing is said.
    expect(page.get_by_text(person.t("canvas.staleOne"), exact=True)).to_have_count(0)
    person.save_copy()
    assert openpyxl.load_workbook(cocoon.saved(".xlsx")).worksheets[0]["B3"].value == 16000


def test_a_change_that_no_longer_fits_is_said(person: Person, cocoon: Cocoon) -> None:
    """One writes in the cell oneself while a change waits on it: the change goes, it is said, and one's own words stay."""
    page = person.page
    person.open_file(ROOT / BUDGETS[person.locale])
    grid = page.get_by_role("grid")
    expect(grid).to_be_visible(timeout=LONG)
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    told = page.get_by_text(person.t("canvas.staleOne"), exact=True)
    person.ask(person.pick("Change B3 to 15000", "Changez B3 en 15000"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    expect(told).to_have_count(0)
    grid.get_by_role("gridcell", name=re.compile(r"^B3\W")).first.click()
    page.keyboard.type("17000")
    page.keyboard.press("Enter")
    expect(review).to_have_count(0)
    expect(told.first).to_be_visible()
    person.save_copy()
    assert openpyxl.load_workbook(cocoon.saved(".xlsx")).worksheets[0]["B3"].value == 17000


def test_a_slide_written_over_by_hand_is_said(person: Person, cocoon: Cocoon) -> None:
    """The same on a slide: one's own title stays, and the change made for the old one goes."""
    page = person.page
    person.open_file(ROOT / person.pick("examples/en/projects-briefing.pptx", "examples/fr/bilan-projets.pptx"))
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    told = page.get_by_text(person.t("canvas.staleOne"), exact=True)
    person.ask(person.pick("Make this slide more formal", "Rendez cette diapositive plus formelle"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    expect(told).to_have_count(0)
    # The proposal is only read; one's own slide, a press away, is written in.
    person.work.get_by_role("radio", name=person.t("slides.now"), exact=True).check(force=True)
    title = person.work.get_by_role("textbox", name=person.t("slides.title"), exact=True)
    title.click()
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.type("Titre de ma main")
    page.keyboard.press("Tab")
    expect(review).to_have_count(0)
    expect(told.first).to_be_visible()
    person.save_copy()
    first = pptx.Presentation(str(cocoon.saved(".pptx"))).slides[0]
    assert "Titre de ma main" in [shape.text_frame.text for shape in first.shapes if shape.has_text_frame]


def test_a_cell_out_of_sight_is_shown_first(person: Person) -> None:
    person.open_file(ROOT / BUDGETS[person.locale])
    page = person.page
    grid = page.get_by_role("grid")
    expect(grid).to_be_visible(timeout=LONG)
    person.ask(person.pick("Change B3 to 15000", "Changez B3 en 15000"))
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(person.button("canvas.accept", review)).to_be_visible(timeout=LONG)
    person.answered()
    # Far down the sheet, by the keyboard.
    grid.get_by_role("gridcell", name=re.compile(r"^A1\W")).first.click()
    for _ in range(6):
        page.keyboard.press("PageDown")
    show = person.button("canvas.showChange", review)
    expect(show).to_be_visible()
    expect(person.button("canvas.accept", review)).to_have_count(0)
    show.dblclick()
    expect(grid.locator("[data-change]").first).to_be_in_viewport()
    expect(person.button("canvas.accept", review)).to_be_visible()


def test_a_change_in_sight_is_decided_on_a_slow_computer(person: Person) -> None:
    """The browser tells late what is seen: a press on a change one sees still counts."""
    page = person.page
    page.add_init_script("""(() => { const Real = window.IntersectionObserver;
      window.IntersectionObserver = class extends Real {
        constructor(told, how) { super((...all) => setTimeout(() => told(...all), 5000), how); } }; })()""")
    page.reload()
    person.open_file(ROOT / BUDGETS[person.locale])
    grid = page.get_by_role("grid")
    expect(grid).to_be_visible(timeout=LONG)
    person.ask(person.pick("Change B3 to 15000", "Changez B3 en 15000"))
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    accept = person.button("canvas.accept", review)
    expect(accept).to_be_visible(timeout=LONG)
    expect(grid.locator("[data-change]").first).to_be_in_viewport()
    accept.click()
    expect(review).to_have_count(0)


def test_a_slide_without_a_change_decides_nothing(person: Person) -> None:
    page = person.page
    person.open_file(ROOT / person.pick("examples/en/projects-briefing.pptx", "examples/fr/bilan-projets.pptx"))
    person.ask(person.pick("Make this slide more formal", "Rendez cette diapositive plus formelle"))
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(person.button("canvas.accept", review)).to_be_visible(timeout=LONG)
    person.answered()
    strip = page.get_by_role("navigation", name=person.t("slides.strip"))
    slides = strip.locator("button[aria-label]").filter(has=page.locator(".cv-thumb-page"))
    slides.nth(1).click()
    person.button("canvas.showChange", review).click()
    expect(slides.nth(0)).to_have_attribute("aria-current", "true")
    person.button("canvas.accept", review).click()
    expect(review).to_have_count(0)


def test_slides_are_decided_as_they_are_seen(person: Person) -> None:
    """The words at the foot decide on the slide that is shown, wherever one went meanwhile."""
    page = person.page
    person.open_file(ROOT / person.pick("examples/en/projects-briefing.pptx", "examples/fr/bilan-projets.pptx"))
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    strip = page.get_by_role("navigation", name=person.t("slides.strip"))
    slides = strip.locator("button[aria-label]").filter(has=page.locator(".cv-thumb-page"))
    more_formal = person.pick("Make this slide more formal", "Rendez cette diapositive plus formelle")
    # A request is about the slide that is shown: one change on each.
    person.ask(more_formal)
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    slides.nth(1).click()
    person.ask(more_formal)
    expect(review).to_contain_text("2 / 2", timeout=LONG)
    person.answered()
    slides.nth(0).click()
    expect(review).to_contain_text("1 / 2")
    person.button("canvas.reject", review).click()
    # The next one is shown before it can be decided.
    expect(slides.nth(1)).to_have_attribute("aria-current", re.compile("true|page|step"))
    expect(page.get_by_role("region", name=person.t("slides.proposal"))).to_be_visible()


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
