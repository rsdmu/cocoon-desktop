"""Who and what may come in, and how it is taken back: accounts, phones, plugins, files."""

from __future__ import annotations

import json
import pathlib
import re
import shutil

import pytest
from playwright.sync_api import Error, Locator, expect

from .journey_approvals import allow, ask_to_send, card, connect, write_email
from .person import LONG, Person
from .server import ROOT, Cocoon

GOOGLE = "connections/google_workspace"
SECRET = "test-value-not-a-secret-7302"


def panel(person: Person) -> Locator:
    return person.page.get_by_role("region", name="Google Workspace").or_(person.page.get_by_role("complementary", name="Google Workspace"))


@pytest.mark.account
def test_an_account_does_only_what_is_left_on(person: Person, cocoon: Cocoon) -> None:
    connect(person)
    prepare = panel(person).get_by_role("switch", name=person.t("connector.prepare"))
    reads = panel(person).get_by_role("switch").first
    expect(reads).to_be_checked()
    reads.click(force=True)
    expect(reads).not_to_be_checked()
    person.page.reload()
    expect(reads).not_to_be_checked()
    expect(prepare).to_be_checked()
    # Writing taken back: an email can no longer be sent from here.
    prepare.click(force=True)
    expect(prepare).not_to_be_checked()
    write_email(person, "Rencontre", "Bonjour.")
    expect(person.button("email.send", person.work)).to_have_count(0)
    assert cocoon.left() == []


@pytest.mark.account
def test_an_account_that_left_sends_nothing(person: Person, cocoon: Cocoon) -> None:
    """A question that waited is answered yes after its account was disconnected."""
    page = person.page
    connect(person)
    write_email(person, "Rencontre", "Bonjour Paul, à mardi.")
    ask_to_send(person)
    session = page.url.split("#/")[-1]
    person.visit(GOOGLE)
    ask = person.button("connector.disconnect", panel(person))
    ask.click()
    person.button("connector.cancel", person.dialog).click()
    expect(ask).to_be_visible()
    # The switch of its row asks the same.
    row = page.get_by_role("switch", name=re.compile("Google Workspace"))
    row.click(force=True)
    person.button("connector.disconnect", person.dialog).click()
    expect(row).not_to_be_checked(timeout=LONG)
    page.reload()
    expect(row).not_to_be_checked()
    person.visit(session)
    waiting = card(person).last
    expect(waiting).to_be_visible(timeout=LONG)
    if waiting.get_attribute("data-status") == "pending":
        person.link_is_cut = True
        allow(person, waiting, "Send", "Envoyer")
        expect(waiting).not_to_have_attribute("data-status", re.compile("pending|approved|done"), timeout=LONG)
    page.wait_for_timeout(500)
    assert cocoon.left() == []


def phone_at_the_door(person: Person, people) -> Person:
    """A phone that has opened the code and waits; the dialog of the computer is still open."""
    person.begin_work("Letter")
    expect(person.work.locator("[contenteditable='true']").first).to_be_visible()
    person.visit("devices")
    person.button("devices.connect").first.click()
    person.dialog.get_by_text(person.t("devices.pairMore")).click(timeout=LONG)
    address = person.dialog.get_by_role("textbox", name=person.t("devices.pairAddress"))
    expect(address).to_have_value(re.compile("^https://"), timeout=LONG)
    phone: Person = people(person.locale, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, ignore_https_errors=True)
    phone.open(address.input_value())
    phone.see(phone.t("shell.waitTitle"))
    phone.link_is_cut = True
    expect(person.button("devices.refuse", person.dialog)).to_be_visible()
    # Neither word is armed at once.
    person.page.wait_for_timeout(700)
    return phone


def stays_out(person: Person, phone: Person) -> None:
    phone.see(phone.t("shell.refusedTitle"), timeout=LONG)
    # Its door may be closed by now: whatever a reload gives, it is not the work.
    try:
        phone.page.reload()
    except Error:
        pass
    phone.page.wait_for_timeout(1000)
    expect(phone.composer).to_have_count(0)
    expect(person.page.get_by_role("list", name=person.t("devices.list"))).to_have_count(0)


def test_a_phone_refused_sees_nothing(person: Person, people) -> None:
    phone = phone_at_the_door(person, people)
    person.button("devices.refuse", person.dialog).click()
    person.see(person.t("devices.pairRefused"), person.dialog)
    person.button("devices.close", person.dialog).last.click()
    stays_out(person, phone)


def test_a_phone_put_off_waits_for_an_answer(person: Person, people) -> None:
    page = person.page
    phone = phone_at_the_door(person, people)
    # Leaving the dialog, then the question that follows, answers nothing.
    page.keyboard.press("Escape")
    question = page.get_by_test_id("device-request")
    expect(question).to_be_visible()
    page.keyboard.press("Escape")
    expect(question).to_have_count(0)
    expect(phone.composer).to_have_count(0)
    waiting = page.locator(".dv-request")
    expect(waiting).to_be_visible()
    person.button("devices.refuse", waiting).click()
    expect(waiting).to_have_count(0)
    stays_out(person, phone)


def shown_address(person: Person) -> str:
    """Opens the dialog of the phones, and gives the address its code holds."""
    person.button("devices.connect").first.click()
    person.dialog.get_by_text(person.t("devices.pairMore")).click(timeout=LONG)
    field = person.dialog.get_by_role("textbox", name=person.t("devices.pairAddress"))
    expect(field).to_have_value(re.compile("^https://"), timeout=LONG)
    return field.input_value()


# As Chrome and Firefox say it, then the engine of Safari.
REFUSED = ("ERROR_CONNECTION_REFUSED", "ERR_CONNECTION_REFUSED", "Could not connect to the server")


def opens_nothing(person: Person, people, address: str) -> None:
    phone: Person = people(person.locale, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, ignore_https_errors=True)
    phone.link_is_cut = True
    try:
        phone.open(address)
    except Error as error:
        # With no code and no phone, the computer does not even answer.
        assert any(words in str(error) for words in REFUSED), error
    else:
        phone.see(phone.t("shell.signedOutTitle"), timeout=LONG)
    expect(phone.composer).to_have_count(0)
    expect(person.button("devices.allow")).to_have_count(0)


def test_an_older_code_opens_nothing(person: Person, people) -> None:
    """The code works only while it is shown: an address seen or copied before lets nobody ask."""
    person.begin_work("Letter")
    person.visit("devices")
    address = shown_address(person)
    person.page.keyboard.press("Escape")
    expect(person.page.get_by_role("dialog")).to_have_count(0)
    person.page.wait_for_timeout(300)
    opens_nothing(person, people, address)
    # Nor when another code is shown.
    assert shown_address(person) != address
    opens_nothing(person, people, address)


@pytest.mark.parametrize("way", ["button", "another page", "reload"])
def test_a_code_ends_with_its_dialog(person: Person, people, way: str) -> None:
    person.begin_work("Letter")
    person.visit("devices")
    address = shown_address(person)
    if way == "button":
        person.button("devices.close", person.dialog).click()
    elif way == "another page":
        person.visit("settings")
    else:
        person.link_is_cut = True
        person.page.reload()
    expect(person.page.get_by_role("dialog")).to_have_count(0)
    person.page.wait_for_timeout(300)
    opens_nothing(person, people, address)


def test_a_plugin_comes_and_goes(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    page = person.page
    folder = tmp_path / "reference"
    shutil.copytree(ROOT / "tests/fixtures/plugins/reference", folder)
    name = json.loads((folder / "cocoon-plugin.json").read_text("utf-8"))["name"][person.locale]
    person.visit("plugins")
    page.get_by_test_id("plugin-add-open").click()
    person.dialog.get_by_role("textbox", name=person.t("plugin.add_path")).fill(str(folder))
    person.button("plugin.add_path_act", person.dialog).click()
    review = page.get_by_test_id("plugin-review")
    expect(review).to_contain_text(name, timeout=LONG)
    expect(review).to_contain_text(person.t("plugin.honest"))
    # « Cancel »: it is here, and does nothing.
    person.button("plugin.not_now", review).click()
    switch = page.get_by_role("switch", name=re.compile(f"^{name}"))
    expect(switch).to_have_count(0)
    detail = page.get_by_test_id("plugin-detail")
    person.button("plugin.review", detail).click()
    # It runs a program: one press only says how.
    yes = page.get_by_test_id("plugin-allow")
    yes.click()
    page.wait_for_timeout(300)
    expect(review).to_be_visible()
    page.mouse.move(2, 2)
    person.hold(yes)
    expect(review).to_have_count(0, timeout=LONG)

    secret = detail.locator("input[type='password']")
    secret.fill(SECRET)
    person.button("plugin.save", detail).click()
    forget = person.button("plugin.secret_forget", detail)
    expect(forget).to_be_visible(timeout=LONG)
    # Saved, the field forgets what was typed: only then is the page read.
    expect(secret).to_have_value("")
    assert SECRET not in page.content()
    forget.click()
    expect(forget).to_have_count(0)

    detail.locator("summary").last.click()
    remove = detail.get_by_role("button", name=re.compile(f"^({re.escape(person.t('plugin.remove'))}|{re.escape(person.t('plugin.remove_again'))})"))
    remove.click()
    page.wait_for_timeout(300)
    expect(detail).to_be_visible()
    page.mouse.move(2, 2)
    person.hold(remove)
    expect(detail).to_have_count(0, timeout=LONG)
    page.reload()
    expect(page.get_by_role("heading", name=person.t("plugin.title"), exact=True)).to_be_visible()
    expect(page.get_by_text(name, exact=True)).to_have_count(0)
    assert folder.is_dir(), "The folder of the person went with the plugin"


def test_a_file_and_a_folder_are_given_and_taken_back(person: Person, tmp_path: pathlib.Path) -> None:
    page = person.page
    folder = tmp_path / "Dossier"
    folder.mkdir()
    file = tmp_path / "note.txt"
    file.write_text("Bonjour.", "utf-8")
    person.visit("settings/files")
    rows = page.get_by_role("list", name=person.t("settings.allowed")).get_by_role("listitem")
    names = lambda: [one.inner_text().split("\n")[0] for one in rows.all()]  # noqa: E731
    expect(person.button("settings.addFolder")).to_be_visible()
    before = names()
    # What is not there is said, and nothing is added.
    person.link_is_cut = True
    person.button("settings.addFolder").click()
    person.dialog.get_by_role("textbox").fill(str(tmp_path / "absent"))
    person.button("settings.allow", person.dialog).click()
    expect(page.locator(".ct-toast")).to_be_visible()
    person.button("settings.cancel", person.dialog).click()
    assert names() == before
    person.link_is_cut = False
    for key, path in (("settings.addFolder", folder), ("settings.addFile", file)):
        person.button(key).click()
        person.dialog.get_by_role("textbox").fill(str(path))
        person.button("settings.allow", person.dialog).click()
        expect(person.dialog).to_have_count(0)
    page.reload()
    expect(rows).to_have_count(len(before) + 2)
    assert {"Dossier", "note.txt"} <= set(names())
    for name in ("Dossier", "note.txt"):
        person.button("settings.revoke", name=name).click()
        expect(person.button("settings.revoke", name=name)).to_have_count(0)
    page.reload()
    expect(rows).to_have_count(len(before))
    assert folder.is_dir() and file.is_file()
