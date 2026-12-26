"""What these tests may not really touch: Word, the pages of Microsoft, the assistant and the versions of Cocoon.

The browser and all the pages are real. The gateway's answers about these four are written here, and every
call to them is stopped in the browser: nothing is installed, removed or asked outside.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from playwright.sync_api import Page, expect

from .journey_ways import side
from .person import LONG, Person

MICROSOFT = "Microsoft 365"


class Outside:
    """Answers for one part of the gateway. `asked`: every call that is not a plain reading, in order."""

    def __init__(self, page: Page, part: str) -> None:
        self.asked: list[str] = []
        self.answers: dict[str, Callable[[], object]] = {}
        self.fails = False
        page.route(re.compile(rf"/api/{part}(/|\?|$)"), self._answer)

    def _answer(self, route) -> None:
        request = route.request
        path = request.url.split("/api/", 1)[1].split("?")[0]
        if request.method != "GET":
            self.asked.append(path)
        if self.fails:
            return route.fulfill(status=500, json={"error": {}})
        # Never `continue_`: what is not foreseen here does not reach the gateway either.
        if path not in self.answers:
            return route.fulfill(status=404, json={"error": {}})
        return route.fulfill(json=self.answers[path]())


def state(person: Person, change: Callable[[dict], None]) -> None:
    """The state of Cocoon as the page reads it when it opens, with `change` done to it."""

    def with_change(route) -> None:
        answer = route.fetch()
        said = answer.json()
        change(said)
        route.fulfill(response=answer, json=said)

    person.page.route("**/api/state", with_change)


def test_word_is_looked_for_then_removed(person: Person) -> None:
    page = person.page
    word = Outside(page, "word")
    now = {"wordInstalled": False, "addinInstalled": False, "certificate": "missing", "connected": False, "manifestPath": None, "platformSupported": True}
    word.answers["word"] = lambda: now
    person.visit("devices")
    row = page.get_by_role("listitem").filter(has_text="Microsoft Word")
    expect(row).to_contain_text(person.t("devices.wordMissing"))
    now = {**now, "wordInstalled": True}
    person.button("devices.tryAgain", row).click()
    expect(row).to_contain_text(person.t("devices.wordOff"))

    # Asked, then left: nothing was installed.
    person.button("devices.install", row).click()
    person.button("devices.cancel", person.dialog).click()
    expect(page.get_by_role("dialog")).to_have_count(0)
    assert word.asked == []

    now = {**now, "addinInstalled": True, "certificate": "trusted"}
    page.reload()
    expect(row).to_contain_text(person.t("devices.wordReady"), timeout=LONG)

    def ask() -> None:
        person.button("devices.more", row).click()
        page.get_by_role("menuitem", name=person.t("devices.wordRemove"), exact=True).click()

    ask()
    expect(person.dialog).to_contain_text(person.t("devices.wordRemoveLine"))
    person.button("devices.cancel", person.dialog).click()
    expect(page.get_by_role("dialog")).to_have_count(0)
    assert word.asked == []

    def removed() -> dict:
        nonlocal now
        now = {**now, "addinInstalled": False, "certificate": "missing"}
        return now

    word.answers["word/remove"] = removed
    ask()
    person.button("devices.wordRemove", person.dialog).click()
    person.see(person.t("devices.wordRemoved"))
    expect(row).to_contain_text(person.t("devices.wordOff"))
    assert word.asked == ["word/remove"]


def microsoft(person: Person, **values: object) -> dict:
    """The connection as the gateway gives it, with some of it changed."""
    account: dict = {}

    def change(said: dict) -> None:
        one = next(one for one in said["connectors"] if one["id"] == "microsoft_365")
        one.update(values)
        account.update(one)

    state(person, change)
    person.page.reload()
    expect(person.composer.or_(person.page.locator("main")).first).to_be_visible(timeout=LONG)
    return account


def later(minutes: float) -> str:
    return (datetime.now(UTC) + timedelta(minutes=minutes)).isoformat()


def test_a_sign_in_with_a_code(person: Person) -> None:
    page = person.page
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    page.add_init_script("window.opened = []; window.open = (...all) => { window.opened.push(all); return null; };")
    sign_in = {"url": "https://microsoft.com/devicelogin", "code": "ABCD1234", "expiresAt": later(9)}
    calls = Outside(page, "connectors")
    person.visit("connections")
    account = microsoft(person, state="signing_in", signIn=sign_in)
    row = page.get_by_test_id("connector-microsoft_365")
    panel = side(person, MICROSOFT)

    # It is on its way: the word of the row opens its panel, and starts nothing again.
    person.button("connector.resume", row).click()
    expect(panel).to_contain_text("ABCD1234")
    assert calls.asked == []
    person.button("connector.copyAndOpen", panel).click()
    assert page.evaluate("() => navigator.clipboard.readText()") == "ABCD1234"
    [[address, target, given]] = page.evaluate("() => window.opened")
    assert (address, target) == (sign_in["url"], "_blank") and "noopener" in given and "noreferrer" in given

    calls.answers["connectors/microsoft_365/cancel"] = lambda: {**account, "state": "off", "signIn": None}
    person.button("connector.cancel", panel).click()
    expect(panel).not_to_contain_text("ABCD1234")
    expect(person.button("connector.signIn", panel)).to_be_visible()
    assert calls.asked == ["connectors/microsoft_365/cancel"]


def test_a_sign_in_that_took_too_long(person: Person) -> None:
    """Started again, the old attempt is given up first."""
    page = person.page
    calls = Outside(page, "connectors")
    person.visit("connections/microsoft_365")
    account = microsoft(person, state="signing_in", signIn={"url": "https://microsoft.com/login", "expiresAt": later(-1)})
    panel = side(person, MICROSOFT)
    expect(panel).to_contain_text(person.t("connector.lateTitle"))
    calls.answers["connectors/microsoft_365/cancel"] = lambda: {**account, "state": "off", "signIn": None}
    calls.answers["connectors/microsoft_365/connect"] = lambda: {**account, "signIn": {"url": "https://microsoft.com/login", "expiresAt": later(9)}}
    person.button("connector.startAgain", panel).click()
    expect(person.button("connector.openAgain", panel)).to_be_visible()
    assert calls.asked == ["connectors/microsoft_365/cancel", "connectors/microsoft_365/connect"]


def test_an_account_that_ended_or_failed(person: Person) -> None:
    page = person.page
    calls = Outside(page, "connectors")
    person.visit("connections/microsoft_365")
    panel = side(person, MICROSOFT)
    for stage, word in (("expired", "signInAgain"), ("failed", "tryAgain")):
        account = microsoft(person, state=stage, signIn=None)
        calls.asked.clear()
        calls.answers["connectors/microsoft_365/connect"] = lambda: {**account, "state": "on", "account": "marie@example.com"}
        person.button(f"connector.{word}", panel).click()
        expect(panel).to_contain_text(person.t("connector.onTitle"))
        assert calls.asked == ["connectors/microsoft_365/connect"]
        page.unroute("**/api/state")


def test_what_is_chosen_in_an_account(person: Person) -> None:
    """One kind at a time; « Cancel » attaches nothing, « Attach » only what was ticked."""
    page = person.page
    items = {
        kind: {"id": kind, "connectorId": "microsoft_365", "kind": kind, "title": f"Alpha {kind}", "subtitle": "Paul"}
        for kind in ("email", "file", "event")
    }

    def found(route) -> None:
        kind = re.search(r"[?&]kind=(\w+)", route.request.url)
        route.fulfill(json=[items[kind[1]]] if kind else list(items.values()))

    Outside(page, "connectors")
    page.route(re.compile(r"/api/connectors/microsoft_365/items"), found)
    microsoft(person, state="on", account="marie@example.com", signIn=None)
    picker = page.get_by_test_id("connector-picker")

    def pick() -> None:
        person.button("composer.attach").click()
        page.get_by_role("menuitem", name=re.compile(f"^{re.escape(person.t('composer.groupAccounts'))}")).click()
        page.get_by_role("option", name=re.compile(MICROSOFT)).click()
        picker.get_by_role("searchbox").fill("alpha")

    pick()
    results = picker.get_by_role("list", name=person.t("connector.results")).get_by_role("listitem")
    expect(results).to_have_count(3)
    for word, kind in (("email", "email"), ("file", "file"), ("event", "event")):
        picker.get_by_role("radio", name=person.t(f"connector.{word}"), exact=True).check(force=True)
        expect(results).to_have_count(1)
        expect(results).to_contain_text(f"Alpha {kind}")
    picker.get_by_role("radio", name=person.t("connector.all"), exact=True).check(force=True)
    expect(results).to_have_count(3)
    results.first.get_by_role("checkbox").check(force=True)
    person.button("connector.cancel", picker).click()
    expect(picker).to_have_count(0)
    attached = page.get_by_role("list", name=person.t("composer.attachments")).get_by_role("listitem")
    expect(attached).to_have_count(0)
    pick()
    results.filter(has_text="Alpha file").get_by_role("checkbox").check(force=True)
    person.button("connector.attach", picker).click()
    expect(attached).to_have_count(1)
    expect(attached).to_contain_text("Alpha file")


def test_the_versions_of_the_assistant(person: Person) -> None:
    """The larger one is asked for in one press; the one before comes back only after a hold."""
    page = person.page
    calls = Outside(page, "model")
    model: dict = {}

    def change(said: dict) -> None:
        said["model"].update(ready=True, canUpgradePrecision=True, canRollback=True, rollbackCount=1)
        model.update(said["model"])

    state(person, change)
    person.visit("settings/model")
    page.reload()
    calls.answers["model/prepare"] = dict
    calls.answers["model/rollback"] = lambda: {**model, "canRollback": False}
    person.button("settings.upgrade").click()
    page.wait_for_timeout(300)
    assert calls.asked == ["model/prepare"]
    back = page.get_by_role("button", name=re.compile(f"^({re.escape(person.t('settings.goBack'))}|{re.escape(person.t('settings.holdBackAgain'))})"))
    back.click()
    page.wait_for_timeout(500)
    assert calls.asked == ["model/prepare"], "One press was enough"
    page.mouse.move(2, 2)
    page.wait_for_timeout(4000)
    person.hold(back)
    page.wait_for_timeout(500)
    assert calls.asked == ["model/prepare", "model/rollback"]


def test_the_versions_of_cocoon(person: Person) -> None:
    page = person.page
    calls = Outside(page, "updates")
    status = {"currentVersion": "2.0.0", "optIn": False, "available": None, "canRollback": True, "previousVersion": "1.9.0", "lastCheckedAt": None}
    calls.answers["updates"] = lambda: status
    calls.answers["updates/rollback"] = lambda: {**status, "canRollback": False}
    calls.fails = True
    person.link_is_cut = True
    person.visit("settings/about")
    failed = page.get_by_text(person.t("settings.updatesFailed"), exact=True)
    expect(failed).to_be_visible(timeout=LONG)
    calls.fails = False
    person.button("settings.retry").first.click()
    expect(failed).to_have_count(0)
    line = page.get_by_text(person.t("settings.updateBack", version="1.9.0"), exact=True)
    expect(line).to_be_visible()
    back = page.get_by_role("button", name=re.compile(f"^({re.escape(person.t('settings.goBack'))}|{re.escape(person.t('settings.holdBackAgain'))})"))
    back.click()
    page.wait_for_timeout(500)
    assert calls.asked == [], "One press was enough"
    page.mouse.move(2, 2)
    page.wait_for_timeout(4000)
    person.hold(back)
    person.see(person.t("settings.updateBackDone"))
    expect(line).to_have_count(0)
    assert calls.asked == ["updates/rollback"]


def test_the_row_of_a_plugin(person: Person) -> None:
    """Pressed, it opens the panel of the plugin; pressed again, it closes it."""
    person.visit("plugins")
    row = person.page.get_by_test_id("plugin-calculator")
    panel = side(person, re.compile("Calcul"))
    row.click()
    expect(panel).to_be_visible()
    row.click()
    expect(panel).to_have_count(0)
