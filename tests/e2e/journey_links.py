"""Plugins, connections and a phone: what comes in, what goes out, who may."""

from __future__ import annotations

import json
import pathlib
import re
import zipfile

import httpx
from playwright.sync_api import Locator, expect

from .person import LONG, Person
from .server import Cocoon

SECRET = "test-value-not-a-secret-4821"


def turn_on(person: Person, switch: Locator) -> None:
    """One that comes with Cocoon may ask for its review, or be ready to turn on."""
    switch.click(force=True)
    allow = person.page.get_by_test_id("plugin-allow")
    if allow.count():
        person.hold(allow)
    expect(switch).to_be_checked(timeout=LONG)


def test_plugin_on_command_off(person: Person) -> None:
    page = person.page
    calculator = page.get_by_role("switch", name=re.compile("Calculator|Calculatrice"))
    writing = page.get_by_role("switch", name=re.compile("Everyday writing|Écriture de tous les jours"))
    person.visit("plugins")
    # The calculator runs a program on this computer; the other brings commands.
    turn_on(person, calculator)
    turn_on(person, writing)
    page.reload()
    expect(calculator).to_be_checked()

    page.get_by_role("link", name=f"Cocoon, {person.t('shell.home')}", exact=True).click()
    person.begin_work("Letter")
    text = person.work.locator("[contenteditable='true']").first
    text.click()
    page.keyboard.type(person.pick("The library is closed on Monday because of the works.", "La bibliothèque est fermée lundi à cause des travaux."))
    person.composer.click()
    page.keyboard.type("/")
    choices = page.get_by_role("listbox", name=person.t("composer.listCommand"))
    expect(choices.get_by_role("option")).not_to_have_count(1)
    page.keyboard.press("Enter")
    expect(choices).to_have_count(0)
    page.keyboard.press("Enter")
    person.answered()

    person.visit("plugins")
    calculator.click(force=True)
    expect(calculator).not_to_be_checked()


def test_bad_plugin_is_refused_in_words(person: Person, tmp_path: pathlib.Path) -> None:
    bad = tmp_path / "bad.zip"
    with zipfile.ZipFile(bad, "w") as archive:
        archive.writestr("cocoon-plugin.json", json.dumps({"name": 3}))
    # The refusal comes back as an error of HTTP, and the browser writes it down.
    person.link_is_cut = True
    person.visit("plugins")
    person.page.get_by_test_id("plugin-add-open").click()
    person.dialog.locator("input[type='file']").set_input_files(bad)
    alert = person.dialog.get_by_role("alert")
    expect(alert).to_contain_text(person.t("plugin.add_wrong"))
    assert not re.search(r"undefined|\[object|Error:|TypeError", alert.inner_text())


def test_microsoft_setup_hides_its_values(person: Person) -> None:
    person.visit("connections/microsoft_365")
    panel = person.page.get_by_role("region", name="Microsoft 365").or_(person.page.get_by_role("complementary", name="Microsoft 365"))
    fields = panel.get_by_role("textbox")
    expect(fields.first).to_be_visible()
    person.button("connector.setupSave", panel).click()
    expect(panel).to_contain_text(person.t("connector.setupNeeded"))
    for index in range(fields.count()):
        fields.nth(index).fill("11111111-2222-4333-8444-555555555555")
    for secret in panel.locator("input[type='password']").all():
        secret.fill(SECRET)
    person.button("connector.setupSave", panel).click()
    expect(panel).not_to_contain_text(person.t("connector.setupNeeded"))
    person.page.reload()
    expect(panel).to_be_visible()
    html = person.page.content()
    assert SECRET not in html
    assert "11111111-2222-4333-8444-555555555555" not in html


def test_web_pages_on_and_off(person: Person) -> None:
    person.visit("connections")
    switch = person.page.get_by_role("switch", name=re.compile("Web pages|Pages Web", re.IGNORECASE))
    expect(switch).not_to_be_checked()
    switch.click(force=True)
    expect(switch).to_be_checked()
    person.page.reload()
    expect(switch).to_be_checked()
    switch.click(force=True)
    expect(switch).not_to_be_checked()


def let_phone_in(person: Person, people) -> tuple[Person, str]:
    """A phone given the letter in front; and where that work is."""
    page = person.page
    person.begin_work("Letter")
    expect(person.work.locator("[contenteditable='true']").first).to_be_visible()
    session = page.url.split("#/")[-1]
    person.visit("devices")
    person.button("devices.connect").first.click()
    person.dialog.get_by_text(person.t("devices.pairMore")).click(timeout=LONG)
    address = person.dialog.get_by_role("textbox", name=person.t("devices.pairAddress"))
    expect(address).to_have_value(re.compile("^https://"), timeout=LONG)

    phone: Person = people(
        person.locale, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, ignore_https_errors=True,
    )
    phone.open(address.input_value())
    phone.see(phone.t("shell.waitTitle"))
    allow = person.button("devices.allow", person.dialog)
    expect(allow).to_be_visible()
    # The yes is not armed at once: a key on its way must not let a phone in.
    page.wait_for_timeout(700)
    digits = re.sub(r"\D", "", phone.page.locator("body").inner_text())
    assert digits[:4] in re.sub(r"\D", "", person.dialog.inner_text()), f"{digits} is not on the computer"
    # The question names the letter, never the conversation: the phone does not get its title.
    # That it uses the memory is said there too, before the yes.
    expect(person.dialog.get_by_role("listitem")).to_have_count(3)
    expect(person.dialog.get_by_text(person.t("devices.canMemory"))).to_be_visible()
    person.see(re.compile(re.escape(person.t("devices.canDoc").split("{")[0])))
    allow.click()
    expect(phone.composer).to_be_visible(timeout=LONG)
    return phone, session


def test_phone_when_its_document_closes(person: Person, people) -> None:
    phone, session = let_phone_in(person, people)
    person.visit(session)
    person.page.get_by_test_id("cv-more").click()
    person.page.get_by_role("menuitem", name=person.t("canvas.close"), exact=True).click()
    # It is in no file: the computer asks first. The cross of the question has the same name.
    person.dialog.get_by_role("button", name=person.t("canvas.closeAnyway"), exact=True).last.click()
    phone.see(phone.t("shell.closedTitle"))
    # Nothing it could ask would be allowed: nothing is offered.
    expect(phone.composer).to_have_count(0)
    phone.page.reload()
    phone.see(phone.t("shell.closedTitle"))
    person.visit("devices")
    person.see(re.compile(re.escape(person.t("devices.goneDoc"))))


def test_phone(person: Person, people, cocoon: Cocoon) -> None:
    page = person.page
    phone, session = let_phone_in(person, people)

    phone.ask(phone.pick("Write a letter to residents about the library", "Rédigez une lettre aux résidents sur la bibliothèque"))
    phone.answered()
    expect(phone.page.get_by_role("button", name=phone.t("canvas.accept"), exact=True)).to_have_count(0)
    # Nothing is offered that a phone may not do: another document, the pages of the computer.
    phone.page.get_by_test_id("cv-more").click()
    expect(phone.page.get_by_role("menuitem", name=phone.t("canvas.print"))).to_be_visible()
    expect(phone.page.get_by_role("menuitem", name=phone.t("canvas.newOrOpen"))).to_have_count(0)
    phone.page.keyboard.press("Escape")
    phone.composer.fill("/")
    phone.see(phone.t("composer.noCommands"))
    expect(phone.page.get_by_role("option")).to_have_count(0)
    phone.composer.fill("")
    phone.composer.press_sequentially("@")
    expect(phone.page.get_by_role("option")).to_have_count(1)
    phone.composer.fill("")
    for forbidden in ("settings", "plugins", "connections"):
        phone.visit(forbidden)
        expect(phone.page.get_by_role("switch")).to_have_count(0)
        expect(phone.page.get_by_role("radio")).to_have_count(0)

    phone.link_is_cut = True
    person.visit("devices")
    if page.get_by_role("dialog").count():
        page.keyboard.press("Escape")
    page.get_by_role("list", name=person.t("devices.list")).get_by_role("button").first.click()
    person.see(re.compile(re.escape(person.t("devices.revoked", name=""))))
    # Out at once: what it still tries to send never arrives,
    if phone.composer.count():
        phone.composer.fill("Sent after the end")
        phone.composer.press("Enter")
        phone.button("composer.send").click(force=True)
    person.visit(session)
    expect(person.composer).to_be_visible()
    page.wait_for_timeout(2000)
    expect(person.talk.get_by_text("Sent after the end")).to_have_count(0)
    # and the conversation leaves its screen.
    expect(phone.composer).to_have_count(0, timeout=LONG)


def test_word_pane_has_its_own_rules(cocoon: Cocoon) -> None:
    """The main door never lets the scripts of Office in."""
    main = httpx.get(cocoon.origin + "/")
    assert main.status_code == 200
    assert "appsforoffice" not in main.headers["content-security-policy"]
    assert "frame-ancestors 'none'" in main.headers["content-security-policy"]
    foreign = httpx.get(cocoon.origin + "/api/state", headers={"Host": "evil.test"})
    assert foreign.status_code in (403, 421)
    assert httpx.get(cocoon.origin + "/api/state").status_code == 401
