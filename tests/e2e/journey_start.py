"""First run, settings, a lost link, and a whole letter without a mouse."""

from __future__ import annotations

import re

from playwright.sync_api import expect

from .person import LONG, Person
from .server import Cocoon


def test_first_run(people, cocoon: Cocoon, locale: str) -> None:
    person: Person = people(locale)
    person.open(cocoon.url)
    # Before anything is chosen, it speaks the language of the computer.
    person.see(person.pick("Welcome to Cocoon", "Bienvenue dans Cocoon"))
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
    expect(stranger.page.get_by_text(stranger.t("shell.signedOutTitle"))).to_be_visible()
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


def test_a_late_reply_keeps_the_newer_choice(person: Person) -> None:
    page = person.page
    person.visit("settings")
    theme = page.get_by_role("radiogroup", name=person.t("settings.theme"))
    expect(theme).to_be_visible()

    def late(route) -> None:
        answer = route.fetch()
        page.wait_for_timeout(700)
        route.fulfill(response=answer)

    page.route("**/api/settings", late)
    dark, light = (theme.get_by_role("radio", name=person.t(f"settings.theme{one}")) for one in ("Dark", "Light"))
    dark.evaluate("""radio => { window.seen = [];
        const look = () => { const on = radio.ariaChecked === 'true'; if (on !== window.seen.at(-1)) window.seen.push(on); requestAnimationFrame(look); };
        look(); }""")
    dark.check(force=True)
    light.check(force=True)
    page.wait_for_timeout(2500)
    expect(light).to_be_checked()
    seen = page.evaluate("() => window.seen")
    assert seen in ([False], [False, True, False]), f"The older choice came back: {seen}"
    page.unroute("**/api/settings")
    page.reload()
    expect(light).to_be_checked()


def test_an_error_stays_on_its_page(people, cocoon: Cocoon, locale: str, tmp_path) -> None:
    person: Person = people(locale, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    person.begin(cocoon.url)
    # The refusal of the files is the point: the browser writes it in its console.
    person.link_is_cut = True
    page = person.page
    damaged = tmp_path / "damaged.pdf"
    damaged.write_bytes(b"%PDF-1.7 broken")
    with page.expect_file_chooser() as chooser:
        person.press_open()
    chooser.value.set_files(damaged)
    told = page.locator(".ct-toast")
    expect(told).to_have_count(1, timeout=LONG)
    page.wait_for_timeout(1200)
    person.visit("settings")
    expect(page.get_by_role("heading", name=person.t("shell.settings"))).to_be_visible()
    expect(told).to_have_count(0)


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


def test_one_types_straight_on(people, cocoon: Cocoon, locale: str) -> None:
    """After « Start », after the first request and in a new one, the words land in the message field."""
    person: Person = people(locale)
    person.begin(cocoon.url)
    page = person.page
    expect(person.composer).to_be_focused()
    page.keyboard.type(person.pick("Good morning", "Bonjour"))
    page.keyboard.press("Enter")
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    expect(person.composer).to_be_focused()
    page.keyboard.type(person.pick("And then", "Et ensuite"))
    expect(person.composer).to_have_value(person.pick("And then", "Et ensuite"))
    person.answered()
    expect(person.composer).to_be_focused()
    first = page.url
    page.keyboard.press("ControlOrMeta+n")
    page.wait_for_function("was => location.href !== was", arg=first)
    expect(person.composer).to_be_focused()
    expect(person.composer).to_have_value("")


def test_no_keyboard_over_the_answer_of_a_phone(people, cocoon: Cocoon, locale: str) -> None:
    person: Person = people(locale, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    person.begin(cocoon.url)
    expect(person.composer).not_to_be_focused()
    person.ask(person.pick("Good morning", "Bonjour"))
    person.page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    person.answered()
    expect(person.composer).not_to_be_focused()
