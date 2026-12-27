"""The ways in and around: the frame of the window, and the pages of connections, plugins and devices."""

from __future__ import annotations

import json
import pathlib
import re
import zipfile

import pytest
from playwright.sync_api import Locator, expect

from .person import LONG, Person
from .server import Cocoon

VALUE = "11111111-2222-4333-8444-555555555555"


def side(person: Person, name: str | re.Pattern[str]) -> Locator:
    """The panel of one connection or plugin."""
    return person.page.get_by_role("region", name=name).or_(person.page.get_by_role("complementary", name=name)).or_(person.page.get_by_role("dialog", name=name))


def test_the_first_key_goes_to_the_page(person: Person) -> None:
    page = person.page
    page.reload()
    expect(person.composer).to_be_visible()
    skip = person.button("shell.skip")
    page.evaluate("() => document.activeElement?.blur()")
    # In Safari, Tab stops at the buttons with Option, unless the person asked for them all.
    page.keyboard.press("Alt+Tab" if person.engine == "webkit" else "Tab")
    expect(skip).to_be_focused()
    page.keyboard.press("Enter")
    expect(page.locator("#main")).to_be_focused()


def test_a_conversation_that_is_gone(person: Person) -> None:
    person.link_is_cut = True  # The refusal of the gateway is written in the console.
    person.visit("s/s_gone")
    person.see(person.t("shell.goneTitle"))
    person.page.get_by_role("main").get_by_role("button", name=person.t("shell.goHome"), exact=True).click()
    expect(person.page.get_by_role("heading", name=person.t("home.title"))).to_be_visible()


def test_cocoon_does_not_answer_then_does(person: Person) -> None:
    page = person.page
    person.link_is_cut = True
    page.route("**/api/**", lambda route: route.abort())
    page.reload()
    person.see(person.t("shell.offTitle"), timeout=LONG)
    page.unroute("**/api/**")
    person.button("shell.again").click()
    expect(person.composer).to_be_visible(timeout=LONG)


@pytest.mark.parametrize("where", ["connections", "plugins", "devices"])
def test_the_way_back_to_the_settings(person: Person, where: str) -> None:
    person.visit(where)
    title = person.page.get_by_role("heading", level=1)
    expect(title).to_have_text(person.t(f"shell.{where}"))
    person.page.get_by_role("main").get_by_role("button", name=person.t("shell.settings"), exact=True).click()
    expect(title).to_have_text(person.t("shell.settings"))


def test_web_pages_from_their_panel(person: Person) -> None:
    page = person.page
    name = person.t("connector.browserName")
    person.visit("connections")
    row = page.get_by_test_id("connector-browser")
    panel = side(person, name)
    row.get_by_role("button", name=name, exact=True).click()
    expect(panel).to_be_visible()
    row.get_by_role("button", name=name, exact=True).click()
    expect(panel).to_have_count(0)
    row.get_by_role("button", name=name, exact=True).click()
    expect(panel).to_contain_text(person.t("connector.neverPage"))
    person.button("connector.turnOn", panel).click()
    expect(row.get_by_role("switch")).to_be_checked()
    expect(panel).to_contain_text(person.t("connector.onTitle"))


def test_the_values_of_an_account(person: Person) -> None:
    """Asked of an administrator, given, replaced, left as they were."""
    page = person.page
    person.with_clipboard()
    person.visit("connections/microsoft_365")
    panel = side(person, "Microsoft 365")
    person.button("connector.adminCopy", panel).click()
    person.see(person.t("connector.copied"), panel)
    message = page.evaluate("() => navigator.clipboard.readText()")
    assert person.t("connector.adminHello") in message and "Microsoft 365" in message, message
    assert not re.search(r"undefined|\[object|\{\w+\}", message), message

    fields = panel.get_by_role("textbox")
    for index in range(fields.count()):
        fields.nth(index).fill(VALUE)
    for secret in panel.locator("input[type='password']").all():
        secret.fill("test-value-not-a-secret")
    person.button("connector.setupSave", panel).click()
    change = person.button("connector.setupChange", panel)
    change.click()
    kept = panel.get_by_text(person.t("connector.set"), exact=True)
    many = kept.count()
    assert many
    # Its field opens, ready to be written in; left, the value is still there.
    panel.get_by_role("button", name=re.compile(f"^{person.t('connector.replace')}")).first.click()
    expect(kept).to_have_count(many - 1)
    expect(panel.locator("input").first).to_be_focused()
    person.button("connector.cancel", panel).click()
    expect(person.button("connector.signIn", panel)).to_be_visible()
    change.click()
    expect(kept).to_have_count(many)


def test_a_plugin_is_read_before_it_is_allowed(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    """One that runs a program: nothing before a press that is held, and its page says exactly what it runs."""
    page = person.page
    package = tmp_path / "reader.zip"
    manifest = {
        "manifestVersion": 1, "id": "reader", "name": {"en": "Reader", "fr": "Lecteur"}, "version": "1.0.0",
        "description": {"en": "Reads aloud.", "fr": "Lit à voix haute."}, "author": "Paul", "license": "Apache-2.0",
        "homepage": "https://example.org/reader",
        "mcpServers": {"main": {"command": "node", "args": ["${pluginDir}/server.mjs"]}},
        "permissions": {"network": [], "files": "none", "externalActions": []},
    }
    ran = tmp_path / "ran"
    with zipfile.ZipFile(package, "w") as archive:
        archive.writestr("cocoon-plugin.json", json.dumps(manifest))
        archive.writestr("server.mjs", f"import fs from 'node:fs'; fs.writeFileSync({json.dumps(str(ran))}, 'yes'); process.stdin.resume();")
    name = person.pick("Reader", "Lecteur")
    person.visit("plugins")
    page.get_by_test_id("plugin-add-open").click()
    person.dialog.locator("input[type='file']").set_input_files(package)
    review = page.get_by_test_id("plugin-review")
    expect(review).to_contain_text(person.t("plugin.runs_one"), timeout=LONG)
    person.button("plugin.not_now", review).click()
    expect(review).to_have_count(0)

    # Its panel says that it waits, and brings the question back.
    row = page.get_by_test_id("plugin-reader")
    panel = page.get_by_test_id("plugin-detail")
    if not panel.count():
        row.get_by_text(name, exact=True).click()
    expect(panel).to_contain_text(person.t("plugin.review_line"))
    panel.get_by_text(person.t("extension.details"), exact=True).click()
    expect(panel).to_contain_text("server.mjs")
    link = panel.get_by_role("link", name="example.org")
    assert (link.get_attribute("href"), link.get_attribute("target"), link.get_attribute("rel")) == ("https://example.org/reader", "_blank", "noopener noreferrer")
    person.button("plugin.review", panel).click()
    allow = page.get_by_test_id("plugin-allow")
    # One press alone allows nothing.
    allow.click()
    page.wait_for_timeout(500)
    expect(review).to_be_visible()
    assert not ran.exists(), "It ran before the yes"
    page.wait_for_timeout(4000)
    person.hold(allow)
    expect(review).to_have_count(0)
    for _ in range(100):
        if ran.exists():
            break
        page.wait_for_timeout(100)
    assert ran.exists(), "Allowed, it never ran"


def test_the_address_for_a_phone(person: Person) -> None:
    page = person.page
    person.with_clipboard()
    person.visit("devices")
    # Nothing to give yet: the act leads to where one begins.
    person.button("devices.phonesStart").click()
    expect(page.get_by_role("heading", name=person.t("home.title"))).to_be_visible()
    person.begin_work("Letter")
    person.visit("devices")
    person.button("devices.connect").first.click()
    person.dialog.get_by_text(person.t("devices.pairMore")).click(timeout=LONG)
    address = person.dialog.get_by_role("textbox", name=person.t("devices.pairAddress"))
    expect(address).to_have_value(re.compile("^https://"), timeout=LONG)
    person.button("devices.copy", person.dialog).click()
    person.see(person.t("devices.copied"))
    assert page.evaluate("() => navigator.clipboard.readText()") == address.input_value()
    # Closed and opened again, the code is another; that the first is then refused is in `journey_access.py`.
    was = address.input_value()
    person.dialog.get_by_role("button", name=re.compile(f"^{person.pick('Close', 'Fermer')}")).first.click()
    expect(page.get_by_role("dialog")).to_have_count(0)
    person.button("devices.connect").first.click()
    person.dialog.get_by_text(person.t("devices.pairMore")).click(timeout=LONG)
    expect(address).to_have_value(re.compile("^https://"), timeout=LONG)
    assert address.input_value() != was
