"""Documents that are read: a PDF with its sources, a scan."""

from __future__ import annotations

import pathlib
import re

import pytest
from playwright.sync_api import expect

from pdf_files import PdfMaker, stacked, write_in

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
    expect(person.work.locator(".cv-src-marks > *").first).to_be_visible()


@pytest.mark.slow
def test_the_answers_of_a_filled_form_are_seen(person: Person, tmp_path: pathlib.Path) -> None:
    path = PdfMaker().page([(72, 150, "Name:")]).save(tmp_path / "Filled.pdf")
    write_in(path, "Nadia Fortin", (120, 636, 320, 656))
    person.open_file(path)
    expect(person.work.locator("canvas").first).to_be_visible(timeout=LONG)
    # The dots of the page where the answer stands: 612 by 792 points, from the top.
    dark = """() => { const one = document.querySelector(".cv-src-sheet canvas"); const by = one.width / 612;
      const { data } = one.getContext("2d").getImageData(120 * by, 136 * by, 200 * by, 20 * by);
      let n = 0; for (let i = 0; i < data.length; i += 4) if (data[i] < 90) n += 1; return n; }"""
    assert person.page.evaluate(dark) > 50


def test_a_scan_is_read_here(person: Person) -> None:
    person.open_file(ROOT / SCANS[person.locale])
    expect(person.work.locator("img, canvas").first).to_be_visible(timeout=LONG)
    person.ask(person.pick("What is the total of this invoice?", "Quel est le total de cette facture ?"))
    person.answered(timeout=3 * LONG)
    expect(person.talk.get_by_role("list", name=person.t("chat.sources")).last).to_be_visible()


def three_pages(folder: pathlib.Path) -> pathlib.Path:
    """The word « library » stands on the first page and twice on the third."""
    return (
        PdfMaker()
        .page(stacked(["The library opens on Monday.", "Bring your card."]))
        .page(stacked(["Nothing to look for here."]))
        .page(stacked(["The library closes at nine.", "Call the library first."]))
        .save(folder / "hours.pdf")
    )


def test_a_pdf_is_searched_and_leafed_through(person: Person, tmp_path: pathlib.Path) -> None:
    page, work = person.page, person.work
    person.open_file(three_pages(tmp_path))
    expect(work.locator("canvas").first).to_be_visible(timeout=LONG)
    number = work.get_by_role("textbox", name=re.compile(re.escape(person.t("source.pageNumber"))))
    sheet = work.locator(".cv-src-sheet[data-page='3']")

    # A page by its number; one too many goes to the last.
    number.fill("3")
    page.keyboard.press("Enter")
    expect(sheet).to_be_in_viewport()
    expect(number).to_have_value("3")
    number.fill("1")
    page.keyboard.press("Enter")
    expect(sheet).not_to_be_in_viewport()
    number.fill("99")
    page.keyboard.press("Enter")
    expect(number).to_have_value("3")

    person.button("source.find", work).click()
    bar = work.get_by_role("search")
    field = bar.get_by_role("searchbox")
    field.fill("library")
    at = bar.locator(".cv-src-count")

    def stands(place: int) -> None:
        expect(at).to_have_text(person.t("source.match", at=place, count=3))
        expect(work.locator(".cv-src-sheet[data-page='1'] .cv-src-marks [data-current]" if place == 1 else ".cv-src-sheet[data-page='3'] .cv-src-marks [data-current]").first).to_be_in_viewport()

    expect(at).to_contain_text("3")
    start = int(at.inner_text().split()[0])
    around = lambda step: (start - 1 + step) % 3 + 1  # noqa: E731
    stands(start)
    person.button("source.findAfter", bar).click()
    stands(around(1))
    person.button("source.findAfter", bar).click()
    stands(around(2))
    person.button("source.findBefore", bar).click()
    stands(around(1))
    field.focus()
    page.keyboard.press("Shift+Enter")
    stands(around(0))
    page.keyboard.press("Enter")
    stands(around(1))
    person.button("source.findClose", bar).click()
    expect(bar).to_have_count(0)
    # By the keyboard: the first Escape empties the field, the second closes, and the focus is not lost.
    page.keyboard.press("ControlOrMeta+f")
    expect(field).to_be_focused()
    field.fill("library")
    page.keyboard.press("Escape")
    expect(field).to_have_value("")
    page.keyboard.press("Escape")
    expect(bar).to_have_count(0)
    expect(person.button("source.find", work)).to_be_focused()


WIDER = "was => document.querySelector(\".cv-src-sheet[data-page='1']\").getBoundingClientRect().width > was + 20"


def way(person: Person, name: str) -> None:
    """One of the ways to look, in « More » of the reading tools."""
    tools = person.work.get_by_role("group", name=person.t("source.tools"))
    tools.hover()
    person.button("source.more", tools).click()
    person.page.get_by_role("menu").get_by_text(person.t(f"source.{name}"), exact=True).click()


def test_a_pdf_as_text_and_its_words_given_to_cocoon(person: Person, tmp_path: pathlib.Path) -> None:
    page, work = person.page, person.work
    person.open_file(three_pages(tmp_path))
    expect(work.locator("canvas").first).to_be_visible(timeout=LONG)
    way(person, "textOnly")
    expect(work.locator("canvas")).to_have_count(0)
    person.see("Bring your card.", work)
    way(person, "textOnly")
    expect(work.locator("canvas").first).to_be_visible(timeout=LONG)

    # Larger, smaller, its true size, then the whole width.
    sheet = work.locator(".cv-src-sheet[data-page='1']")
    width = lambda: sheet.bounding_box()["width"]  # noqa: E731
    true = width()
    page.get_by_test_id("cv-more").click()
    page.get_by_role("menuitem", name=person.t("canvas.zoom"), exact=True).or_(page.get_by_role("menuitemcheckbox", name=person.t("canvas.zoom"), exact=True)).click()
    pane = page.get_by_role("group", name=person.t("canvas.zoom"), exact=True)
    size = pane.get_by_role("button", name=re.compile(re.escape(person.t("canvas.zoomReset"))))
    person.button("canvas.zoomIn", pane).click()
    person.button("canvas.zoomIn", pane).click()
    expect(size).to_contain_text("120")
    person.until(WIDER, true)
    person.button("canvas.zoomOut", pane).click()
    expect(size).to_contain_text("110")
    size.click()
    person.until(f"was => !({WIDER})(was - 18)", true)
    way(person, "fit")
    person.until(WIDER, true)
    room = work.locator(".cv-src-scroll").bounding_box()["width"]
    assert room * 0.8 < width() <= room, (room, width())

    # Words chosen on the page are what the next request is about.
    words = work.get_by_text("Bring your card.").first
    words.click(click_count=3)
    person.button("source.ask", work).click()
    expect(person.composer).to_be_focused()
    person.ask(person.pick("What does it mean?", "Qu’est-ce que cela veut dire?"))
    person.answered()
    expect(person.talk.locator("[data-mine]").last).to_contain_text(person.t("chat.selected", text="Bring your card."))


def test_an_image_is_turned(person: Person) -> None:
    person.open_file(ROOT / SCANS[person.locale])
    picture = person.work.locator(".cv-src-sheet img")
    expect(picture).to_be_visible(timeout=LONG)
    upright = person.work.locator(".cv-src-sheet").bounding_box()
    way(person, "turn")
    expect(picture).to_have_attribute("style", re.compile(r"rotate\(90deg\)"))
    lying = person.work.locator(".cv-src-sheet").bounding_box()
    assert (upright["width"] < upright["height"]) != (lying["width"] < lying["height"]), (upright, lying)
