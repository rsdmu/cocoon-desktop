"""Home and its list, and what is done to a whole conversation: each control pressed, its effect seen."""

from __future__ import annotations

import re

import pytest
from playwright.sync_api import Locator, expect

from .person import LONG, Person


def rows(person: Person) -> Locator:
    return person.page.get_by_test_id("conversation")


def go_home(person: Person) -> None:
    person.visit("")
    expect(person.page.get_by_role("heading", name=person.t("home.title"))).to_be_visible()


def ask_from_home(person: Person, text: str) -> None:
    """A conversation without a document, under the name of its request."""
    go_home(person)
    person.ask(text)
    person.page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    person.answered()


def more_of(person: Person, row: Locator, act: str) -> None:
    row.get_by_role("button").last.click()
    person.page.get_by_role("menuitem", name=person.t(act), exact=True).click()


def more(person: Person, act: str) -> None:
    person.button("chat.more", person.talk).click()
    person.page.get_by_role("menuitem", name=person.t(act), exact=True).click()


@pytest.mark.parametrize("kind", ["Letter", "Email", "Sheet", "Slides"])
def test_each_new_document_is_of_its_kind(person: Person, kind: str) -> None:
    person.begin_work(kind)
    seen = {
        "Letter": person.work.locator("[contenteditable='true']"),
        "Email": person.work.get_by_label(person.t("email.subject"), exact=True),
        "Sheet": person.work.get_by_role("grid"),
        "Slides": person.work.get_by_role("region", name=person.t("slides.emptyTitle"), exact=True),
    }
    for one, place in seen.items():
        if one == kind:
            expect(place.first).to_be_visible(timeout=LONG)
        elif one != "Letter":  # An email and a slide are written in too.
            expect(place).to_have_count(0)
    # Nothing is in it yet: what is offered writes something, it does not shorten or correct.
    first = {
        "Letter": ("Write a letter to ask for a repair", "Écrire une lettre pour demander une réparation"),
        "Email": ("Write an email to move a meeting to Thursday", "Écrire un courriel pour déplacer une réunion à jeudi"),
        "Sheet": ("Make a monthly budget with totals", "Faire un budget mensuel avec les totaux"),
        "Slides": ("Make five slides to present a project", "Faire cinq diapositives pour présenter un projet"),
    }[kind]
    offered = person.talk.get_by_role("list", name=person.t("chat.suggestions")).get_by_role("button")
    expect(offered.first).to_have_text(person.pick(*first))


def test_the_list_of_home(person: Person) -> None:
    """Opened, pinned, kept, deleted: the list and what is under it say the same."""
    page = person.page
    names = [person.pick(f"Question number {word}", f"Question numéro {word}") for word in ("alpha", "beta", "gamma")]
    for name in names:
        ask_from_home(person, name)
    go_home(person)
    expect(rows(person)).to_have_count(3)
    expect(rows(person).first).to_contain_text("gamma")

    # Pinned, the oldest goes first, and stays there after a reload; unpinned, it goes back.
    more_of(person, rows(person).filter(has_text="alpha"), "home.pin")
    expect(rows(person).first).to_contain_text("alpha")
    page.reload()
    expect(rows(person).first).to_contain_text("alpha")
    expect(rows(person).first).to_contain_text(person.t("home.pinned"))
    more_of(person, rows(person).first, "home.unpin")
    expect(rows(person).first).to_contain_text("gamma")

    # Asked, then kept, by the word and by Escape: nothing goes.
    ask = page.get_by_test_id("delete-ask")
    beta = rows(person).filter(has_text="beta")
    more_of(person, beta, "home.delete")
    expect(ask).to_contain_text("beta")
    person.button("home.keep", ask).click()
    expect(ask).to_have_count(0)
    more_of(person, beta, "home.delete")
    expect(ask).to_be_focused()
    page.keyboard.press("Escape")
    expect(ask).to_have_count(0)
    expect(rows(person)).to_have_count(3)
    # Held, it goes, and only it, for good.
    more_of(person, beta, "home.delete")
    person.hold(person.button("home.deleteHold", ask))
    expect(rows(person)).to_have_count(2)
    expect(beta).to_have_count(0)
    page.reload()
    expect(rows(person)).to_have_count(2)

    rows(person).filter(has_text="alpha").get_by_role("link").click()
    page.wait_for_url(re.compile("#/s/"))
    expect(person.talk.locator("[data-mine]")).to_contain_text(names[0])


def test_the_whole_list(person: Person) -> None:
    """Eight are shown; one press shows all."""
    for number in range(9):
        ask_from_home(person, f"Question {number}")
    go_home(person)
    expect(rows(person)).to_have_count(8)
    person.button("home.showAll", n=9).click()
    expect(rows(person)).to_have_count(9)
    expect(person.button("home.showAll", n=9)).to_have_count(0)


def test_what_is_done_to_a_conversation(person: Person) -> None:
    page = person.page
    ask_from_home(person, "Question alpha")
    address = page.url

    # Its name is its own field; Escape gives the old one back, Enter keeps the new one.
    name = person.talk.get_by_role("heading").get_by_role("button")
    old = name.inner_text()
    field = person.talk.get_by_role("textbox", name=person.t("chat.nameField"), exact=True)
    name.click()
    field.fill("Nobody")
    page.keyboard.press("Escape")
    expect(name).to_have_text(old)
    name.click()
    # The old name is selected again: what one types takes its place.
    expect(field).to_be_focused()
    page.keyboard.type("Mardi")
    page.keyboard.press("Enter")
    expect(name).to_have_text("Mardi")
    page.reload()
    expect(name).to_have_text("Mardi")

    more(person, "chat.pair")
    expect(person.dialog).to_contain_text(person.t("devices.pairTitle"))
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)

    more(person, "chat.newSession")
    page.wait_for_url(lambda url: "#/s/" in url and url != address)
    expect(person.talk.locator("[data-mine]")).to_have_count(0)
    page.goto(address)
    expect(name).to_have_text("Mardi")

    more(person, "chat.remove")
    person.button("chat.keep", person.dialog).click()
    expect(page.get_by_role("dialog")).to_have_count(0)
    expect(name).to_have_text("Mardi")
    more(person, "chat.remove")
    person.hold(person.button("chat.removeYes", person.dialog))
    expect(page.get_by_role("heading", name=person.t("home.title"))).to_be_visible()
    expect(rows(person).filter(has_text="Mardi")).to_have_count(0)


def test_an_answer_is_copied_and_asked_again(person: Person) -> None:
    page = person.page
    person.with_clipboard()
    ask_from_home(person, "Question alpha")
    answer = person.talk.locator("li:not([data-mine])[data-message]").last
    answer.hover()  # What is done to an answer shows when one comes near.
    person.button("chat.copy", answer).click()
    expect(person.button("chat.copied", answer)).to_be_visible()
    copied = page.evaluate("() => navigator.clipboard.readText()")
    assert copied.strip()
    first = copied.strip().splitlines()[0].strip("*#- ")
    expect(answer).to_contain_text(first)
    # Asked again, the answer takes the place of the first: one request, one answer.
    with page.expect_request(lambda request: request.method == "POST" and "retry" in request.url):
        person.button("chat.tryAgain", answer).click()
    person.answered()
    expect(person.talk.locator("li[data-message]")).to_have_count(2)
    expect(answer).to_contain_text(first)
