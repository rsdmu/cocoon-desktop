"""A PDF form: its fields written over the page, by hand or by Cocoon, each answer decided alone."""

from __future__ import annotations

import pathlib
import re

import docx
import pytest
from playwright.sync_api import Locator, expect
from pypdf import PdfReader

from pdf_form import FormMaker

from .journey_composer import add, items
from .person import LONG, Person
from .server import Cocoon


def form(person: Person, cocoon: Cocoon, folder: pathlib.Path) -> None:
    (
        FormMaker(folder / "Form.pdf", pages=4)
        .add("Name", "text", 1, (72, 100, 220, 18), "Ana Roy")
        .add("Phone", "text", 1, (320, 100, 160, 18), most=12)
        .add("Remarks", "text", 1, (72, 150, 408, 60), lines=True)
        .add("I agree", "check", 1, (72, 240, 12, 12))
        .buttons("Contact", 1, {"Email": (72, 290, 12, 12), "Telephone": (172, 290, 12, 12)}, "Email")
        .add("Province", "choice", 1, (72, 340, 160, 18), "", options=["Ontario", "Quebec"])
        .add("Signature", "signature", 1, (72, 390, 200, 30))
        .add("File number", "text", 1, (320, 390, 120, 18), "A-12", locked=True)
        .add("Phone", "text", 4, (72, 500, 220, 18), part="Emergency contact")
        .save()
    )
    person.open_file(folder / "Form.pdf")
    expect(field(person, "Name")).to_be_visible(timeout=LONG)


def field(person: Person, name: str) -> Locator:
    return person.work.get_by_label(name, exact=True)


def comes(person: Person) -> Locator:
    return person.work.locator("[data-change]")


def review(person: Person) -> Locator:
    return person.page.get_by_test_id("cv-review")


def propose(person: Person, cocoon: Cocoon, *answers: tuple[str, str]) -> None:
    session = re.search(r"#/s/([^/?]+)", person.page.url)
    assert session
    cocoon.propose(session[1], [{"op": {"op": "set_fields", "fields": [{"id": one, "value": value}]}} for one, value in answers])
    expect(review(person)).to_be_visible(timeout=LONG)


def press(person: Person, verb: str) -> None:
    # After a decision the words rest half a second.
    person.page.wait_for_timeout(700)
    review(person).get_by_role("button", name=person.t(f"canvas.{verb}"), exact=True).click()


@pytest.mark.account
def test_the_fields_of_a_pdf_are_written_by_hand(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    form(person, cocoon, tmp_path)
    expect(field(person, "Name")).to_have_value("Ana Roy")
    # What the file closes, and what one signs, are seen in the page and no more.
    expect(field(person, "Signature")).to_have_count(0)
    expect(field(person, "File number")).to_have_count(0)

    field(person, "Name").click()
    person.page.keyboard.press("End")
    person.page.keyboard.type(" Diaz", delay=20)
    expect(field(person, "Name")).to_have_value("Ana Roy Diaz")
    # Enter goes to the next field; this one takes no more than its letters.
    person.page.keyboard.press("Enter")
    expect(field(person, "Phone")).to_be_focused()
    person.page.keyboard.type("514 555-0199 ext 4")
    expect(field(person, "Phone")).to_have_value("514 555-0199")
    person.page.keyboard.press("Tab")
    person.page.keyboard.type("One\nTwo")
    expect(field(person, "Remarks")).to_have_value("One\nTwo")
    field(person, "I agree").check()
    field(person, "Telephone").check()
    expect(field(person, "Email")).not_to_be_checked()
    field(person, "Province").select_option("Quebec")

    # The last page is not drawn yet: Tab goes there all the same, and back.
    field(person, "Province").focus()
    person.page.keyboard.press("Tab")
    far = field(person, "EMERGENCY CONTACT, Phone")
    expect(far).to_be_focused(timeout=LONG)
    expect(far).to_be_in_viewport()
    person.page.keyboard.press("Shift+Tab")
    expect(field(person, "Province")).to_be_focused(timeout=LONG)

    undo = person.page.get_by_role("button", name=person.t("canvas.undo"), exact=True)
    undo.click()
    expect(field(person, "Province")).to_have_value("", timeout=LONG)
    expect(field(person, "Telephone")).to_be_checked()


@pytest.mark.account
@pytest.mark.parametrize("way", ["wheel", "end"])
def test_letters_of_a_pdf_are_kept_wherever_one_scrolls(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path, way: str) -> None:
    form(person, cocoon, tmp_path)
    page, pages = person.page, person.work.locator(".cv-src-scroll")
    field(person, "Name").click()
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.type("Ana", delay=20)
    if way == "end":
        # On a Mac this key scrolls to the last page; elsewhere it goes to the end of the words.
        page.keyboard.press("End")
        page.wait_for_timeout(400)
    else:
        pages.hover()
        page.mouse.wheel(0, 9000)
        expect(person.work.locator(".cv-src-sheet[data-page='4']")).to_be_in_viewport(timeout=LONG)
        expect(field(person, "Name")).not_to_be_in_viewport()
    page.wait_for_timeout(300)
    page.keyboard.type(" Diaz", delay=20)
    expect(field(person, "Name")).to_have_value("Ana Diaz")
    expect(field(person, "Name")).to_be_in_viewport()
    # Tab from a field out of sight goes to the next one, as from any other.
    person.work.locator(".cv-src-scroll").evaluate("one => { one.scrollTop = one.scrollHeight }")
    expect(field(person, "Name")).not_to_be_in_viewport()
    page.wait_for_timeout(300)
    page.keyboard.press("Tab")
    page.keyboard.type("514", delay=20)
    expect(field(person, "Phone")).to_have_value("514")


@pytest.mark.account
def test_each_answer_of_a_pdf_is_decided_alone(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    form(person, cocoon, tmp_path)
    propose(person, cocoon, ("f0", "Ana Diaz"), ("f1", "514 555-0199"), ("f3", "on"), ("f4", "Telephone"), ("f8", "438 555-0100"))
    expect(comes(person)).to_have_count(4)
    # A press on an answer chooses it.
    comes(person).nth(1).click()
    expect(comes(person).nth(1)).to_have_attribute("aria-current", "true")
    expect(review(person)).to_contain_text("2 / 5")
    press(person, "accept")
    expect(field(person, "Phone")).to_have_value("514 555-0199", timeout=LONG)
    press(person, "accept")
    expect(field(person, "I agree")).to_be_checked(timeout=LONG)
    press(person, "reject")
    # The last one is three pages down: it is shown before it is decided.
    far = person.work.locator('[data-field="f8"][data-change]')
    expect(far).to_be_in_viewport(timeout=LONG)
    press(person, "accept")
    # The first one waits still, and is shown again.
    expect(comes(person)).to_have_count(1, timeout=LONG)
    expect(comes(person)).to_contain_text("Diaz")
    expect(field(person, "Email")).to_be_checked()
    press(person, "accept")
    expect(review(person)).to_have_count(0, timeout=LONG)
    expect(field(person, "Name")).to_have_value("Ana Diaz")
    field(person, "Province").focus()
    person.page.keyboard.press("Tab")
    expect(field(person, "EMERGENCY CONTACT, Phone")).to_have_value("438 555-0100", timeout=LONG)


def answers(file: pathlib.Path) -> dict[str, str]:
    """What the file holds, by the question it prints."""
    return {str(one.get("/TU")): str(one.get("/V", "")).lstrip("/") for one in PdfReader(file).get_fields().values()}


def test_a_filled_pdf_is_saved_in_its_own_fields(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    form(person, cocoon, tmp_path)
    given = (tmp_path / "Form.pdf").read_bytes()
    field(person, "Name").fill("Ana Diaz")
    field(person, "Remarks").fill("One\nTwo")
    field(person, "I agree").check()
    field(person, "Telephone").check()
    field(person, "Province").select_option("Quebec")
    person.save_copy()
    first = cocoon.saved(".pdf")
    held = answers(first)
    assert (held["Name"], held["I agree"], held["Contact"], held["Province"], held["File number"]) == ("Ana Diaz", "on", "Telephone", "Quebec", "A-12")
    assert held["Remarks"].split() == ["One", "Two"]
    assert len(PdfReader(first).pages) == 4

    # Written again in the same copy, and there when one comes back.
    field(person, "Name").fill("Ana Roy Diaz")
    person.save_copy()
    person.until("() => !document.querySelector('[data-testid=cv-save]')")
    assert answers(first)["Name"] == "Ana Roy Diaz"
    assert len(list(first.parent.rglob("*.pdf"))) == 1
    person.page.reload()
    expect(field(person, "Name")).to_have_value("Ana Roy Diaz", timeout=LONG)
    expect(field(person, "Telephone")).to_be_checked()
    assert (tmp_path / "Form.pdf").read_bytes() == given

    # The copy opens as a form that holds these answers.
    person.button("canvas.back").click()
    person.page.wait_for_url(lambda url: "#/s/" not in url)
    person.open_file(first)
    expect(field(person, "Name")).to_have_value("Ana Roy Diaz", timeout=LONG)
    expect(field(person, "I agree")).to_be_checked()
    expect(person.work.locator(".cv-src-sheet[data-page='1'] canvas")).to_be_visible(timeout=LONG)


def test_a_pdf_form_is_filled_from_a_file(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    """The request, the form and the file with the answers; each answer with the place it was read; the file saved."""
    page = person.page
    blank, mine = tmp_path / "Registration.pdf", tmp_path / "About me.docx"
    (
        FormMaker(blank, pages=2)
        .add("Name", "text", 1, (72, 100, 220, 18))
        .add("Phone", "text", 1, (320, 100, 160, 18))
        .add("Allergies", "text", 1, (72, 150, 408, 18))
        .add("I agree to the rules", "check", 1, (72, 200, 12, 12))
        .add("Signature", "signature", 1, (72, 250, 200, 30))
        .add("Email", "text", 2, (72, 500, 220, 18))
        .save()
    )
    file = docx.Document()
    for line in ("Name: Nadia Fortin", "Phone: 418 555-0123", "Email: nadia@example.org"):
        file.add_paragraph(line)
    file.save(mine)
    with page.expect_file_chooser() as chooser:
        add(person, "composer.attachFiles")
    chooser.value.set_files([mine, blank])
    expect(items(person)).to_have_count(2)
    person.ask(person.pick("Fill in this form with my information", "Remplis ce formulaire avec mes informations"))
    page.wait_for_url("**/#/s/**", timeout=LONG)
    person.answered()
    # What was not found, and what only the person may write, is named.
    for left in ("Allergies", "Signature", "I agree to the rules"):
        expect(person.talk).to_contain_text(left)
    expect(review(person)).to_contain_text("1 / 3", timeout=LONG)
    expect(comes(person)).to_have_text(["Nadia Fortin", "418 555-0123", "nadia@example.org"])
    read = review(person).get_by_role("list", name=person.t("canvas.readFrom")).get_by_role("button")
    press(person, "accept")
    expect(review(person)).to_contain_text("1 / 2", timeout=LONG)
    press(person, "accept")
    # The last one is on the next page, with its own source; one goes to it and comes back.
    expect(comes(person)).to_have_text(["nadia@example.org"], timeout=LONG)
    expect(comes(person)).to_be_in_viewport(timeout=LONG)
    expect(read).to_have_count(1)
    read.click()
    expect(person.work.locator(".cv-pulse")).to_have_text("Email: nadia@example.org", timeout=LONG)
    person.button("chat.review", person.talk).click()
    expect(comes(person)).to_be_in_viewport(timeout=LONG)
    press(person, "accept")
    expect(review(person)).to_have_count(0, timeout=LONG)
    person.save_copy()
    held = answers(cocoon.saved(".pdf"))
    assert (held["Name"], held["Phone"], held["Email"], held["Allergies"]) == ("Nadia Fortin", "418 555-0123", "nadia@example.org", "")
    assert held["I agree to the rules"] in ("", "Off")


def test_the_answers_of_a_pdf_are_found(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    """What was written in the fields is searched like the words of the page, and marked in its place."""
    form(person, cocoon, tmp_path)
    page = person.page
    field(person, "Remarks").fill("Livrer le vendredi")
    page.keyboard.press("ControlOrMeta+f")
    search = person.work.get_by_role("searchbox")
    mark = person.work.locator(".cv-src-marks > i[data-current]")

    def stands_on(name: str) -> None:
        expect(mark).to_have_count(1)
        one, other = mark.bounding_box(), field(person, name).bounding_box()
        assert abs(one["x"] - other["x"]) < 3 and abs(one["y"] - other["y"]) < 3, (one, other)

    search.fill("ana")
    expect(person.work.get_by_text(person.t("source.match", at=1, count=1), exact=True).first).to_be_attached()
    stands_on("Name")
    search.fill("vendredi")
    stands_on("Remarks")
    # An answer comes before the words printed lower on the page.
    field(person, "Name").fill("Province")
    search.fill("provinc")
    expect(person.work.get_by_text(person.t("source.match", at=1, count=2), exact=True).first).to_be_attached()
    stands_on("Name")
    # Written again while the search is open: the page does not move, and the new words are found.
    field(person, "Remarks").fill("Livrer le lundi")
    expect(person.work.get_by_text(person.t("source.match", at=1, count=1), exact=True)).to_have_count(0)
    expect(mark).to_have_count(0)
    expect(field(person, "Remarks")).to_be_focused()
    search.fill("lundi")
    stands_on("Remarks")
    search.fill("jeudi")
    expect(mark).to_have_count(0)
