"""Small acts of every day that only a unit test pressed; and a phone in front of a question that is not its own."""

from __future__ import annotations

import re

import pytest
from playwright.sync_api import expect

from .journey_approvals import TO, allow, ask_to_send, card, connect
from .journey_home import ask_from_home, go_home, more_of, rows
from .journey_links import let_phone_in
from .journey_save import letter, more
from .journey_sheet import cell
from .journey_slides import begin, order, thumbs
from .journey_text import paper
from .person import LONG, Person
from .server import Cocoon


@pytest.mark.account
def test_a_phone_sees_what_would_leave_and_cannot_say_yes(person: Person, people, cocoon: Cocoon, monkeypatch: pytest.MonkeyPatch) -> None:
    page = person.page
    connect(person)
    person.visit("")
    begin_work = person.begin_work
    monkeypatch.setattr(person, "begin_work", lambda kind: begin_work("Email"))
    phone, session = let_phone_in(person, people)
    page.keyboard.press("Escape")
    person.visit(session)
    to = person.work.get_by_role("combobox", name=re.compile(f"^{person.t('email.to')}")).or_(person.work.get_by_role("textbox", name=re.compile(f"^{person.t('email.to')}")))
    to.first.fill(TO)
    page.keyboard.press("Enter")
    person.work.get_by_role("textbox", name=re.compile(f"^{person.t('email.subject')}")).fill("Rencontre")
    person.work.locator("[contenteditable='true']").last.click()
    page.keyboard.type("Bonjour Paul, à mardi.")
    waiting = ask_to_send(person)

    there = card(phone).last
    expect(there).to_contain_text(phone.t("approval.decideOnComputer"), timeout=LONG)
    for word in (("Send", "Envoyer"), ("Don’t send", "Ne pas envoyer")):
        expect(there.get_by_role("button", name=phone.pick(*word), exact=True)).to_have_count(0)
    phone.page.wait_for_timeout(500)
    assert cocoon.left() == []
    # Decided on the computer, the phone hears it.
    allow(person, waiting, "Send", "Envoyer")
    expect(there).to_have_attribute("data-status", "done", timeout=LONG)
    assert len(cocoon.left()) == 1


def test_an_earlier_conversation_is_named_and_found(person: Person) -> None:
    page = person.page
    for name in ("Question alpha", "Question beta"):
        ask_from_home(person, name)
    go_home(person)
    field = page.get_by_role("textbox", name=person.t("home.newName"), exact=True)
    more_of(person, rows(person).filter(has_text="alpha"), "home.rename")
    field.fill("Nobody")
    page.keyboard.press("Escape")
    expect(rows(person).filter(has_text="alpha")).to_have_count(1)
    more_of(person, rows(person).filter(has_text="alpha"), "home.rename")
    field.fill("Le toit de la bibliothèque")
    page.keyboard.press("Enter")
    expect(rows(person).filter(has_text="Le toit")).to_have_count(1)
    page.reload()
    expect(rows(person).filter(has_text="Le toit")).to_have_count(1)
    page.get_by_test_id("home-search").click()
    search = page.get_by_role("searchbox", name=person.t("home.search"))
    search.fill("bibliotheque")
    expect(rows(person)).to_have_count(1)
    expect(rows(person)).to_contain_text("Le toit")
    search.fill("zzz")
    person.see(person.t("home.noResultTitle", q="zzz"))
    search.fill("")
    expect(rows(person)).to_have_count(2)


def test_a_new_line_is_not_a_message(person: Person) -> None:
    person.composer.press_sequentially("Une")
    person.composer.press("Shift+Enter")
    person.composer.press_sequentially("Deux")
    expect(person.composer).to_have_value("Une\nDeux")
    assert "#/s/" not in person.page.url
    person.composer.press("Enter")
    person.page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    expect(person.talk.locator("[data-mine]")).to_contain_text("Deux")


def test_a_letter_is_named_asked_about_and_closed(person: Person) -> None:
    page = person.page
    letter(person, "La bibliothèque ouvre lundi.")
    name = person.work.locator("button.cv-name")
    name.click()
    person.work.get_by_role("textbox", name=person.t("canvas.nameField"), exact=True).fill("Avis de lundi")
    page.keyboard.press("Enter")
    expect(name).to_contain_text("Avis de lundi")
    page.reload()
    expect(name).to_contain_text("Avis de lundi", timeout=LONG)

    paper(person).dblclick(position={"x": 30, "y": 12})
    person.button("text.ask", page).click()
    expect(person.composer).to_be_focused()
    about = page.get_by_test_id("composer-selection")
    expect(about).to_be_visible()
    about.get_by_role("button").click()
    expect(about).to_have_count(0)

    more(person, "canvas.close")
    person.button("canvas.closeAnyway", person.dialog).last.click()
    expect(page.get_by_role("dialog")).to_have_count(0)
    expect(person.work.get_by_text("La bibliothèque ouvre lundi.")).to_have_count(0, timeout=LONG)


def test_the_copy_of_an_email(person: Person) -> None:
    person.begin_work("Email")
    person.button("email.cc", person.work).click()
    copy = person.work.get_by_label(person.t("email.cc"), exact=True).last
    expect(copy).to_be_focused()
    person.page.keyboard.type("anne@example.com")
    person.page.keyboard.press("Enter")
    expect(person.button("email.remove", person.work, name="anne@example.com")).to_be_visible()


def test_cells_are_filled_and_cleared_by_the_keys(person: Person) -> None:
    page = person.page
    person.begin_work("Sheet")
    cell(person, "B2").click()
    page.keyboard.type("12")
    page.keyboard.press("Enter")
    cell(person, "B2").click()
    page.keyboard.press("Shift+ArrowDown")
    page.keyboard.press("ControlOrMeta+d")
    expect(cell(person, "B3")).to_have_text("12")
    page.keyboard.press("Delete")
    expect(cell(person, "B2")).to_have_text("")
    expect(cell(person, "B3")).to_have_text("")


def test_slides_are_moved_by_the_keys(person: Person) -> None:
    page = person.page
    begin(person, "Un", "Deux", "Trois")
    strip = thumbs(person)
    strip.first.focus()
    page.keyboard.press("Alt+ArrowDown")
    order(person, "Deux", "Un", "Trois")
    expect(strip.nth(1)).to_be_focused()
    page.keyboard.press("ArrowDown")
    expect(strip.nth(2)).to_have_attribute("aria-current", "true")
    page.keyboard.press("Alt+ArrowUp")
    order(person, "Deux", "Trois", "Un")
