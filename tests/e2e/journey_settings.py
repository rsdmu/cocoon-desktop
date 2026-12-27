"""The settings and the keys of the window: each choice is kept, and does what it says."""

from __future__ import annotations

import re

from playwright.sync_api import Locator, Route, expect

from .journey_start import advanced
from .journey_text import LETTERS, paper
from .person import LONG, Person
from .server import ROOT


def line(person: Person, key: str) -> Locator:
    """A line of the settings that opens a place."""
    return person.page.get_by_role("main").get_by_role("link", name=re.compile(f"^{re.escape(person.t(f'settings.{key}'))}"))


def saved(person: Person) -> None:
    expect(person.page.locator(".st-saved")).to_have_text(person.t("settings.saved"))


def back(person: Person) -> None:
    """The way back stands in the page itself; the bar above has its own way to the settings."""
    name = person.t("settings.title")
    main = person.page.get_by_role("main")
    main.get_by_role("button", name=name, exact=True).or_(main.get_by_role("link", name=name, exact=True)).click()
    person.page.wait_for_url(re.compile("#/settings$"))


def test_every_line_opens_its_place(person: Person) -> None:
    page = person.page
    person.button("shell.settings").or_(page.get_by_role("link", name=person.t("shell.settings"), exact=True)).first.click()
    title = page.get_by_role("heading", level=1)
    expect(title).to_have_text(person.t("settings.title"))
    places = {"connections": "#/connections", "plugins": "#/plugins", "devices": "#/devices", "writing": "#/settings/writing", "model": "#/settings/model", "about": "#/settings/about"}
    for key, where in places.items():
        line(person, key).click()
        page.wait_for_url(re.compile(re.escape(where) + "$"))
        expect(title).to_contain_text(re.compile(r"\w"))
        back(person)
    advanced(person)
    for key, where in {"allowed": "#/settings/files", "shortcuts": "#/settings/shortcuts"}.items():
        line(person, key).click()
        page.wait_for_url(re.compile(re.escape(where) + "$"))
        back(person)
        # What was unfolded still is.
        expect(line(person, key)).to_be_visible()
    page.get_by_role("link", name=f"Cocoon, {person.t('shell.home')}", exact=True).click()
    expect(page.get_by_role("heading", name=person.t("home.title"))).to_be_visible()


def test_cocoon_is_removed_with_what_one_says_of_the_content(person: Person) -> None:
    """The window alone can: its choices are given here, and nothing is removed."""
    page = person.page
    asked: list[str] = []

    def state(route: Route) -> None:
        answer = route.fetch()
        body = answer.json()
        body["host"]["removal"] = ["keep", "days90", "delete"]
        route.fulfill(response=answer, json=body)

    def remove(route: Route) -> None:
        asked.append(route.request.post_data_json["content"])
        route.fulfill(json={"ok": False, "why": "failed"})

    person.visit("settings")
    advanced(person)
    expect(page.get_by_text(person.t("settings.deleteAll"), exact=True)).to_be_visible()
    expect(page.get_by_text(person.t("settings.remove"), exact=True)).to_have_count(0)
    page.route("**/api/state", state)
    page.route("**/api/app/remove", remove)
    page.reload()
    page.get_by_text(person.t("settings.advanced"), exact=True).click()
    person.button("settings.removeYes").click()
    # Kept, unless one says otherwise.
    expect(person.dialog.get_by_role("radio").first).to_be_checked()
    act = person.button("settings.removeYes", person.dialog)
    act.click()
    person.see(person.t("settings.removeFailed"), person.dialog)
    assert asked == ["keep"]
    person.dialog.get_by_role("radio").last.check(force=True)
    act.click()
    page.wait_for_timeout(300)
    assert asked == ["keep"], "one press deleted"
    person.button("settings.cancel", person.dialog).click()
    expect(person.dialog).to_have_count(0)


def test_choices_are_kept(person: Person) -> None:
    page = person.page
    person.visit("settings")
    main = page.get_by_role("main")
    tone = main.get_by_role("combobox", name=person.t("settings.tone"))
    tone.select_option("warm")
    person.see(person.t("settings.toneWarmEx"))
    saved(person)
    keep = main.get_by_role("combobox", name=person.t("settings.keep"))
    expect(keep).to_have_value("always")
    keep.select_option("30")
    person.button("settings.cancel", person.dialog).click()
    expect(keep).to_have_value("always")
    advanced(person)
    marked = page.get_by_role("radio", name=person.t("settings.exportMarked"))
    marked.check(force=True)
    saved(person)
    page.reload()
    expect(tone).to_have_value("warm")
    expect(keep).to_have_value("always")
    page.get_by_text(person.t("settings.advanced"), exact=True).click()
    expect(marked).to_be_checked()
    # The other language, at once and after a reload.
    other = {"en": "fr", "fr": "en"}[person.locale]
    page.get_by_role("radio", name={"en": "English", "fr": "Français"}[other]).check(force=True)
    person.locale = other
    expect(page.get_by_role("heading", level=1)).to_have_text(person.t("settings.title"))
    page.reload()
    expect(page.locator("html")).to_have_attribute("lang", re.compile(f"^{other}"))
    expect(page.get_by_role("heading", level=1)).to_have_text(person.t("settings.title"))


def test_name_and_words_of_the_house(person: Person) -> None:
    page = person.page
    person.visit("settings/writing")
    name = page.get_by_role("textbox", name=person.t("settings.letterheadName"))
    name.fill("Bibliothèque du quartier")
    name.press("Enter")
    saved(person)
    person.button("settings.addWord").click()
    page.keyboard.type("client")
    page.get_by_role("textbox", name=person.t("settings.insteadOf")).fill("usager")
    page.keyboard.press("Enter")
    saved(person)
    cross = person.button("settings.removeWord", word="client")
    cross.click()
    expect(cross).to_have_count(0)
    person.button("settings.undo", page.locator(".ct-toast")).click()
    expect(cross).to_have_count(1)
    page.reload()
    expect(name).to_have_value("Bibliothèque du quartier")
    expect(page.get_by_role("textbox", name=person.t("settings.insteadOf"))).to_have_value("usager")


def test_a_choice_that_is_not_saved_is_tried_again(person: Person) -> None:
    page = person.page
    person.visit("settings")
    size = page.get_by_role("radio", name=person.t("settings.sizeLarge"), exact=True)
    expect(size).to_be_visible()
    person.link_is_cut = True
    page.route("**/api/settings", lambda route: route.fulfill(status=500, json={"error": {}}))
    # Refused at once, it may be back before one looks whether it was checked.
    size.click(force=True)
    again = page.locator(".st-saved").get_by_role("button")
    expect(again).to_contain_text(person.t("settings.notSaved"))
    page.unroute("**/api/settings")
    again.click()
    saved(person)
    page.reload()
    expect(size).to_be_checked()


def test_a_choice_without_an_answer_holds_nothing(person: Person) -> None:
    """The first request never ends: it is given up, and the choice made after it is kept."""
    page = person.page
    person.visit("settings")
    main = page.get_by_role("main")
    tone = main.get_by_role("combobox", name=person.t("settings.tone"))
    size = page.get_by_role("radio", name=person.t("settings.sizeLarge"), exact=True)
    held: list[Route] = []
    page.route("**/api/settings", lambda route: route.continue_() if held else held.append(route))
    first = tone.input_value()
    tone.select_option("warm")
    size.click(force=True)
    expect(tone).to_have_value(first, timeout=LONG)
    page.reload()
    expect(tone).to_have_value(first)
    expect(size).to_be_checked()


def test_about(person: Person) -> None:
    page = person.page
    person.with_clipboard()
    person.visit("settings/about")
    for key in ("privacy", "terms", "licences"):
        person.button(f"settings.{key}").click()
        text = person.dialog.locator(".st-text, .st-licences")
        expect(text).to_contain_text(re.compile(r"\w{4}"))
        page.keyboard.press("Escape")
        expect(person.dialog).to_have_count(0)
    page.get_by_text(person.t("settings.technical"), exact=True).click()
    person.button("settings.copy").click()
    person.button("settings.copied").or_(page.get_by_text(person.t("settings.copied"), exact=True)).first.wait_for()
    copied = page.evaluate("() => navigator.clipboard.readText()")
    assert person.t("settings.d_system") in copied and "undefined" not in copied
    # Outside of Cocoon, in a page of its own that learns nothing of this one. Not followed here.
    for key in ("source", "help"):
        link = line(person, key)
        assert link.get_attribute("href").startswith("https://github.com/")
        assert (link.get_attribute("target"), link.get_attribute("rel")) == ("_blank", "noreferrer")


def test_a_shortcut_given_up_or_tried_again(person: Person) -> None:
    page = person.page
    person.visit("settings/shortcuts")
    keys = page.locator("[data-act='newSession'] .st-key-set")
    first = keys.inner_text()
    keys.click()
    expect(keys).to_have_text(person.t("settings.pressKeys"))
    page.keyboard.press("Escape")
    expect(keys).to_have_text(first)
    # A letter alone would act while one writes: it is refused, and others are asked for.
    keys.click()
    page.keyboard.press("y")
    expect(keys).to_have_text(first)
    person.button("settings.otherKeys").click()
    expect(keys).to_have_text(person.t("settings.pressKeys"))
    page.keyboard.press("Alt+Shift+KeyY")
    saved(person)
    person.visit("")
    page.get_by_role("heading", name=person.t("home.title")).click()
    page.keyboard.press("Alt+Shift+KeyY")
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)


def test_the_keys_of_the_window(person: Person) -> None:
    page = person.page
    press = page.keyboard.press
    person.open_file(ROOT / LETTERS[person.locale])
    before = paper(person).inner_text()
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    changes = person.work.locator(".cv-change")
    expect(page.get_by_role("toolbar", name=person.t("canvas.review"))).to_be_visible(timeout=LONG)
    person.answered()
    many = changes.count()
    assert many > 2
    press("ControlOrMeta+k")
    expect(paper(person)).to_be_focused()
    press("ControlOrMeta+j")
    expect(person.composer).to_be_focused()
    # The same keys go back to the document.
    press("ControlOrMeta+j")
    expect(paper(person)).to_be_focused()
    page.wait_for_timeout(700)
    press("ControlOrMeta+Enter")
    expect(changes).to_have_count(many - 1)
    page.wait_for_timeout(700)
    press("ControlOrMeta+Backspace")
    expect(changes).to_have_count(many - 2)
    accepted = paper(person).inner_text()
    press("ControlOrMeta+z")
    expect(paper(person)).not_to_have_text(accepted, use_inner_text=True)
    press("ControlOrMeta+Shift+z")
    expect(changes).to_have_count(many - 2)
    assert before != accepted
    # « ? » lists the keys, and leads to where they are changed.
    person.visit("")
    page.get_by_role("heading", name=person.t("home.title")).click()
    press("?")
    expect(person.dialog).to_contain_text(person.t("settings.sc_acceptChange"))
    person.dialog.get_by_role("link").or_(person.dialog.get_by_role("button", name=person.t("settings.change"))).first.click()
    page.wait_for_url(re.compile("#/settings/shortcuts$"))
    person.visit("")
    page.get_by_role("heading", name=person.t("home.title")).click()
    with page.expect_file_chooser():
        press("ControlOrMeta+o")
