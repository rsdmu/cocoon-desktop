"""What takes something away: each is pressed, taken back, done again, and read in the saved file."""

from __future__ import annotations

import base64
import email
import email.policy
import re

import docx
import openpyxl
import pptx
import pytest
from playwright.sync_api import Locator, expect

from .journey_approvals import ask_to_send, connect, write_email
from .journey_office import BUDGETS
from .journey_text import words_of
from .person import LONG, Person
from .server import ROOT, Cocoon

DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="


def choose(person: Person, key: str, **values: object) -> None:
    person.page.get_by_role("menuitem", name=person.t(key, **values), exact=True).click()


def cell(person: Person, name: str) -> Locator:
    return person.page.get_by_role("grid").get_by_role("gridcell", name=re.compile(rf"^{name}(\W|$)")).first


def test_a_row_and_a_column_go_and_come_back(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    source = ROOT / BUDGETS[person.locale]
    before = openpyxl.load_workbook(source).worksheets[0]
    person.open_file(source)
    more = person.button("sheet.more", page.get_by_role("toolbar", name=person.t("sheet.tools")))
    gone, next_one = before["A3"].value, before["A4"].value

    def remove(at: str, key: str, names: str) -> None:
        cell(person, at).click()
        more.click()
        choose(person, key, names=names)

    remove("A3", "sheet.deleteRow", "3")
    expect(cell(person, "A3")).to_contain_text(next_one)
    page.keyboard.press("ControlOrMeta+z")
    expect(cell(person, "A3")).to_contain_text(gone)
    expect(cell(person, "A4")).to_contain_text(next_one)
    page.keyboard.press("ControlOrMeta+Shift+z")
    expect(cell(person, "A3")).to_contain_text(next_one)
    remove("C1", "sheet.deleteCol", "C")
    expect(cell(person, "C1")).to_contain_text(before["D1"].value)

    person.save_copy()
    after = openpyxl.load_workbook(cocoon.saved(".xlsx")).worksheets[0]
    names = [row[0].value for row in before.iter_rows() if row[0].value != gone]
    assert [row[0].value for row in after.iter_rows()] == names
    assert [one.value for one in after[1]] == [before[f"{column}1"].value for column in "ABD"]
    # The total follows its rows: one less to add.
    assert after[f"B{len(names)}"].value == f"=SUM(B2:B{len(names) - 1})"


def test_a_sheet_and_a_chart_go(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    person.open_file(ROOT / BUDGETS["en"])
    tabs = page.get_by_role("tablist", name=person.t("sheet.sheets")).get_by_role("tab")
    expect(tabs).to_have_count(1, timeout=LONG)
    # The only sheet stays.
    person.button("sheet.sheetMenu", name="Budget").click()
    expect(page.get_by_role("menuitem", name=re.compile(f"^{person.t('sheet.delete')}"))).to_be_disabled()
    page.keyboard.press("Escape")
    person.button("sheet.addSheet").click()
    expect(tabs).to_have_count(2)
    added = tabs.nth(1).inner_text()

    def ask() -> None:
        person.button("sheet.sheetMenu", name=added).click()
        choose(person, "sheet.delete")
        expect(person.dialog).to_contain_text(added)

    ask()
    person.button("sheet.keep", person.dialog).click()
    expect(tabs).to_have_count(2)
    ask()
    person.button("sheet.delete", person.dialog).click()
    expect(tabs).to_have_count(1)
    expect(tabs.first).to_have_attribute("aria-selected", "true")

    charts = page.get_by_role("list", name=person.t("sheet.charts"))
    charts.get_by_role("listitem").hover()
    charts.get_by_role("button").click()
    person.button("sheet.deleteChart", person.dialog).click()
    expect(charts.get_by_role("listitem")).to_have_count(0)
    person.save_copy()
    book = openpyxl.load_workbook(cocoon.saved(".xlsx"))
    assert book.sheetnames == ["Budget"] and not book.worksheets[0]._charts


def test_a_slide_goes_and_comes_back(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    source = ROOT / "examples/en/projects-briefing.pptx"
    titles = [slide.shapes.title.text for slide in pptx.Presentation(str(source)).slides]
    person.open_file(source)
    strip = page.get_by_role("navigation", name=person.t("slides.strip"))
    slides = strip.locator("button[aria-label]").filter(has=page.locator(".cv-thumb-page"))
    expect(slides).to_have_count(2, timeout=LONG)

    def remove() -> None:
        slides.first.hover()
        person.button("slides.more", strip, n=1).click()
        page.get_by_role("menuitem", name=re.compile(f"^{person.t('slides.delete')}")).click()

    remove()
    expect(slides).to_have_count(1)
    person.button("slides.undo", page.locator(".ct-toast")).click()
    expect(slides).to_have_count(2)
    expect(slides.first).to_have_accessible_name(re.compile(re.escape(titles[0])))
    # The same with the key.
    slides.first.click()
    page.keyboard.press("Delete")
    expect(slides).to_have_count(1)
    expect(slides.first).to_be_focused()
    person.save_copy()
    saved = pptx.Presentation(str(cocoon.saved(".pptx"))).slides
    assert [slide.shapes.title.text for slide in saved] == titles[1:]


def test_a_table_and_an_image_go(person: Person, cocoon: Cocoon, tmp_path) -> None:
    page = person.page
    dot = tmp_path / "dot.png"
    dot.write_bytes(base64.b64decode(DOT))
    made = docx.Document()
    made.add_paragraph("Avant.")
    table = made.add_table(rows=3, cols=3)
    for at in range(9):
        table.cell(at // 3, at % 3).text = f"c{at // 3}{at % 3}"
    made.add_paragraph("Milieu.")
    made.add_picture(str(dot), width=914400)
    made.add_paragraph("Fin.")
    file = tmp_path / "tableau.docx"
    made.save(str(file))
    person.open_file(file)
    grid = person.work.get_by_role("table")
    expect(grid).to_be_visible(timeout=LONG)

    def act(key: str) -> None:
        grid.get_by_text("c11", exact=True).click()
        person.button("text.tableActs", person.work).click()
        choose(person, key)

    act("text.rowDelete")
    expect(grid.get_by_text("c11", exact=True)).to_have_count(0)
    expect(grid.get_by_role("row")).to_have_count(2)
    page.keyboard.press("ControlOrMeta+z")
    expect(grid.get_by_role("row")).to_have_count(3)
    act("text.colDelete")
    expect(grid.get_by_text(re.compile("^c.1$"))).to_have_count(0)
    expect(grid.get_by_text(re.compile("^c.[02]$"))).to_have_count(6)
    page.keyboard.press("ControlOrMeta+z")
    act("text.tableDelete")
    expect(grid).to_have_count(0)

    # Acts of the same instant are one step for « Undo »: a person is never that quick.
    page.wait_for_timeout(600)
    image = person.work.locator(".cv-image-stop")
    image.click()
    person.button("text.imageDelete", person.work).click()
    expect(image).to_have_count(0)
    page.keyboard.press("ControlOrMeta+z")
    expect(image).to_have_count(1)
    expect(grid).to_have_count(0)
    image.focus()
    page.keyboard.press("Delete")
    expect(image).to_have_count(0)
    person.save_copy()
    saved = docx.Document(str(cocoon.saved(".docx")))
    assert not saved.tables and not saved.inline_shapes
    assert [line for line in words_of(cocoon.saved(".docx")).splitlines() if line.strip()] == ["Avant.", "Milieu.", "Fin."]


def test_only_the_names_that_stay_are_written_to(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    write_email(person, "Rencontre", "Bonjour.")
    to = person.work.get_by_label(person.t("email.to"), exact=True)
    remove = lambda name: person.button("email.remove", person.work, name=name)  # noqa: E731
    # A comma, a paste of several, and leaving the field: each adds.
    to.press_sequentially("anne@example.com,")
    to.fill("luc@example.com; zoe@example.com")
    page.keyboard.press("Tab")
    remove("paul@example.com").click()
    expect(remove("paul@example.com")).to_have_count(0)
    expect(to).to_be_focused()
    # The last goes with the key.
    page.keyboard.press("Backspace")
    # What is not an address is said, and is not a recipient.
    to.fill("marie")
    page.keyboard.press("Enter")
    person.see(person.t("email.notAddress", text="marie"), person.work)
    to.fill("")
    person.save_copy()
    message = email.message_from_bytes(cocoon.saved(".eml").read_bytes(), policy=email.policy.default)
    assert [one.addr_spec for one in message["To"].addresses] == ["anne@example.com", "luc@example.com"]


@pytest.mark.account
def test_no_answer_can_be_given_without_the_link(person: Person, cocoon: Cocoon) -> None:
    connect(person)
    write_email(person, "Rencontre", "Bonjour Paul, à mardi.")
    waiting = ask_to_send(person)
    answers = waiting.get_by_role("button")
    person.link_is_cut = True
    cocoon.stop()
    expect(waiting).to_contain_text(person.t("approval.offline"), timeout=LONG)
    expect(answers).to_have_count(2)
    for one in answers.all():
        expect(one).to_be_disabled()
    # A gateway that starts again has closed its questions: one asks again.
    cocoon.start()
    expect(waiting).to_have_attribute("data-status", "expired", timeout=LONG)
    expect(answers).to_have_count(0)
    assert cocoon.left() == []
