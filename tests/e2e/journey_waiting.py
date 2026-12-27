"""The first words can take a minute on a slow computer: it is said, it stops at once, and nothing is lost."""

from __future__ import annotations

import re
import time

import pytest
from playwright.sync_api import expect

from .person import LONG, Person
from .server import Cocoon

QUESTION = "Question alpha"


def asked_in_vain(person: Person, cocoon: Cocoon) -> None:
    cocoon.hold()
    person.composer.fill(QUESTION)
    person.button("composer.send").click()
    person.page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    expect(person.button("composer.stop")).to_be_visible(timeout=LONG)


@pytest.mark.account
def test_a_long_wait_is_told(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    asked_in_vain(person, cocoon)
    clock = person.talk.locator(".ch-steps-time")
    expect(clock).to_have_count(0)
    expect(clock).to_have_text(re.compile(r"^[5-9] s$"), timeout=LONG)
    expect(person.talk.get_by_text(person.t("chat.long"))).to_be_visible(timeout=LONG)
    # Read again, the page still knows since when; and what one writes meanwhile stays.
    person.composer.fill("La suite")
    page.reload()
    expect(clock).to_have_text(re.compile(r"^[1-9]\d s$"), timeout=4000)
    expect(person.composer).to_have_value("La suite")
    cocoon.go()
    person.answered()
    expect(clock).to_have_count(0)
    expect(person.talk.get_by_text(person.t("chat.long"))).to_have_count(0)
    expect(person.composer).to_have_value("La suite")


@pytest.mark.account
def test_a_long_wait_is_stopped_at_once(person: Person, cocoon: Cocoon) -> None:
    asked_in_vain(person, cocoon)
    start = time.monotonic()
    person.button("composer.stop").click()
    expect(person.talk.locator(".ch-stopped")).to_have_text(person.t("chat.stopped"))
    assert time.monotonic() - start < 2
    # One's own press is no failure.
    expect(person.talk.get_by_text(person.t("chat.stepsFailed"))).to_have_count(0)
    # The request is still there, and one press asks it again.
    expect(person.talk.locator("[data-mine]").last).to_contain_text(QUESTION)
    again = person.button("chat.tryAgain", person.talk)
    expect(again).to_have_css("opacity", "1")
    # Asked again after a while, the time begins again with it.
    person.page.wait_for_timeout(6000)
    again.click()
    expect(person.button("composer.stop")).to_be_visible()
    person.page.wait_for_timeout(1500)
    expect(person.talk.locator(".ch-steps-time")).to_have_count(0)
    cocoon.go()
    person.answered()
    expect(person.talk.locator("li:not([data-mine])[data-message]").last).not_to_contain_text(person.t("chat.stopped"))


@pytest.mark.account
def test_one_works_while_it_thinks(person: Person, cocoon: Cocoon) -> None:
    """The document stays one's own during the wait, and the words typed in it are kept."""
    person.begin_work("Letter")
    paper = person.work.locator("[contenteditable='true']").first
    person.write("La réunion est lundi.")
    cocoon.hold()
    person.ask(person.pick("What day is the meeting?", "Quel jour est la réunion ?"))
    expect(person.button("composer.stop")).to_be_visible(timeout=LONG)
    paper.click()
    person.page.keyboard.press("End")
    person.page.keyboard.type(" Apportez vos notes.")
    cocoon.go()
    person.answered()
    expect(paper).to_contain_text("La réunion est lundi. Apportez vos notes.")
    person.page.reload()
    expect(paper).to_contain_text("La réunion est lundi. Apportez vos notes.", timeout=LONG)
