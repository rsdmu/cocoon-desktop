"""First run, settings, a lost link, and a whole letter without a mouse."""

from __future__ import annotations

import re

from playwright.sync_api import expect

from .person import LONG, Person
from .server import Cocoon


def test_first_run(people, cocoon: Cocoon, locale: str) -> None:
    person: Person = people(locale)
    person.open(cocoon.url)
    person.see(re.compile(person.pick("Welcome to Cocoon", "Bienvenue dans Cocoon") + "|Welcome to Cocoon"))
    person.choose_language()
    person.see(person.t("home.promise"))
    person.button("home.begin").or_(person.button("home.later")).click()
    expect(person.page.get_by_role("heading", name=person.t("home.title"))).to_be_visible()
    assert "k=" not in person.page.url, "The one-time key stays in the address"
    # The first run is not shown twice, and the tab stays signed in.
    person.page.reload()
    expect(person.composer).to_be_visible()
    expect(person.page.get_by_test_id("onboarding")).to_have_count(0)


def test_a_used_key_opens_nothing(person: Person, people, cocoon: Cocoon) -> None:
    stranger: Person = people(person.locale)
    # The refusal of the key is the point: the browser writes it in its console.
    stranger.link_is_cut = True
    stranger.open(cocoon.url)
    expect(stranger.page.get_by_text(re.compile("Open Cocoon from your computer|Ouvrez Cocoon depuis votre ordinateur"))).to_be_visible()
    expect(stranger.composer).to_have_count(0)


def advanced(person: Person) -> None:
    """The settings, with what is changed less often open."""
    person.visit("settings")
    person.page.get_by_text(person.t("settings.advanced"), exact=True).click()


def test_settings(person: Person) -> None:
    page = person.page
    person.visit("settings/shortcuts")
    keys = page.locator("[data-act='newSession'] .st-key-set")
    first = keys.inner_text()
    keys.click()
    page.keyboard.press("Alt+Shift+KeyY")
    expect(keys).not_to_have_text(re.compile(f"^{re.escape(first)}$|^{re.escape(person.t('settings.pressKeys'))}$"))

    size = "parseFloat(getComputedStyle(document.body).fontSize)"
    before = page.evaluate(size)
    ground = page.evaluate("getComputedStyle(document.body).backgroundColor")
    person.visit("settings")
    page.get_by_role("radiogroup", name=person.t("settings.theme")).get_by_role("radio", name=person.t("settings.themeDark")).check(force=True)
    person.until("was => getComputedStyle(document.body).backgroundColor !== was", ground)
    page.get_by_role("radiogroup", name=person.t("settings.textSize")).get_by_role("radio", name=person.t("settings.sizeLarger")).check(force=True)
    person.until(f"was => {size} > was", before)

    advanced(person)
    person.button("settings.reset").click()
    person.until(f"was => {size} === was", before)
    expect(page.locator("html")).to_have_attribute("lang", re.compile(f"^{person.locale}"))
    person.visit("settings/shortcuts")
    expect(keys).to_have_text(first)


def test_delete_all_conversations(person: Person) -> None:
    page = person.page
    person.begin_work("Letter")
    expect(person.work.locator("[contenteditable='true']").first).to_be_visible()
    person.visit("")
    expect(page.get_by_test_id("conversation")).to_have_count(1)
    advanced(person)
    person.hold(person.button("settings.delete"))
    person.see(person.t("settings.deleted"))
    person.visit("")
    expect(page.get_by_test_id("conversation")).to_have_count(0)
    person.see(person.t("home.examples"))


def test_lost_link(person: Person, cocoon: Cocoon) -> None:
    person.begin_work("Letter")
    text = person.work.locator("[contenteditable='true']").first
    text.click()
    person.page.keyboard.type("Avant la coupure. ")
    expect(text).to_contain_text("Avant la coupure.")
    person.link_is_cut = True
    cocoon.stop()
    person.see(person.t("shell.lost"), timeout=LONG)
    person.page.keyboard.type("Pendant. ")
    cocoon.start()
    expect(person.page.get_by_text(person.t("shell.lost"))).to_have_count(0, timeout=LONG)
    person.link_is_cut = False
    person.page.keyboard.type("Après.")
    expect(text).to_contain_text("Avant la coupure. Pendant. Après.")


def test_keyboard_only(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    for _ in range(40):
        if person.composer.evaluate("node => node === document.activeElement"):
            break
        page.keyboard.press("Tab")
    expect(person.composer).to_be_focused()
    page.keyboard.type(person.pick("Write a letter to residents about the library", "Rédigez une lettre aux résidents sur la bibliothèque"))
    page.keyboard.press("Enter")
    expect(person.work.locator("[contenteditable='true']").first).to_be_visible(timeout=LONG)
    person.answered()
    page.keyboard.press("ControlOrMeta+k")
    page.keyboard.press("ControlOrMeta+s")
    person.see(re.compile(re.escape(person.t("canvas.savedAs", file=""))), timeout=LONG)
    assert cocoon.saved(".docx").stat().st_size > 1000
