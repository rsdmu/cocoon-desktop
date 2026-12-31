"""The last controls that nothing proved: the window of the system, the download, a link, a part that did not load.

What only the window of the desktop has (its picker, « Show in folder », its menu) is played by the test: this proves
what the page asks and what it does with the answer, not the window itself.
"""

from __future__ import annotations

import pathlib
import re
from collections.abc import Callable

import pytest
from playwright.sync_api import Locator, expect

from .journey_composer import add, items, options
from .journey_outside import Outside, state
from .journey_sheet import cell, chosen, fill, middle
from .person import LONG, Person
from .server import Cocoon

GIGA = 1_000_000_000


def in_window(person: Person, change: Callable[[dict], None] = lambda said: None) -> None:
    """The page as the window of the desktop opens it."""

    def window(said: dict) -> None:
        said["host"].update(nativePicker=True, reveal=True)
        said["me"]["kind"] = "desktop"
        change(said)

    person.page.add_init_script(
        "window.cocoonHost = { platform: 'darwin', pathForFile: () => null, onCommand: (act) => { window.fromMenu = act; return () => undefined; } };"
    )
    state(person, window)
    person.page.reload()
    expect(person.composer).to_be_visible(timeout=LONG)


def picker(person: Person, answers: dict[str, str]) -> list[str]:
    """The picker of the system: which kind was asked, each time."""
    asked: list[str] = []

    def answer(route) -> None:
        kind = route.request.post_data_json["kind"]
        asked.append(kind)
        route.fulfill(json={"grants": [], "picked": [answers[kind]]})

    person.page.route(re.compile(r"/api/grants$"), answer)
    return asked


def shown(person: Person) -> list[str]:
    """What the system was asked to show in its folder."""
    paths: list[str] = []

    def answer(route) -> None:
        paths.append(route.request.post_data_json["path"])
        route.fulfill(status=204)

    person.page.route(re.compile(r"/api/reveal$"), answer)
    return paths


def test_the_picker_of_the_system(person: Person) -> None:
    in_window(person)
    answers = {"folder": "/Users/marie/Photos", "file": "/Users/marie/Bail.pdf"}
    asked = picker(person, answers)
    add(person, "composer.attachFolder")
    expect(items(person)).to_have_text("Photos")
    answers["folder"] = "/Users/marie/Factures"
    expect(person.composer).to_be_focused()
    for word, name in (("chooseFile", "Bail.pdf"), ("chooseFolder", "Factures")):
        person.composer.press_sequentially("@")
        options(person, "composer.listMention").filter(has_text=person.t(f"composer.{word}")).click()
        expect(items(person).last).to_have_text(name)
        expect(person.composer).to_have_value("")
    assert asked == ["folder", "file", "folder"]
    person.visit("settings/files")
    person.button("settings.addFolder").click()
    person.page.wait_for_timeout(300)
    assert asked[3:] == ["folder"]
    expect(person.page.get_by_role("dialog")).to_have_count(0)


def test_what_was_saved_is_shown_in_its_folder(person: Person, cocoon: Cocoon) -> None:
    in_window(person, lambda said: said["settings"].update(saveFolder="/Users/marie/Cocoon"))
    paths = shown(person)
    person.visit("settings")
    person.button("settings.show").click()
    person.visit("")
    person.begin_work("Letter")
    person.write("Bonjour")
    person.save_copy()
    person.button("canvas.reveal").click()
    person.button("canvas.more", person.work).click()
    person.page.get_by_role("menuitem", name=person.t("canvas.reveal"), exact=True).click()
    person.page.wait_for_timeout(300)
    file = str(cocoon.saved(".docx"))
    assert [pathlib.Path(one).resolve() for one in paths] == [pathlib.Path(one).resolve() for one in ("/Users/marie/Cocoon", file, file)]


def test_the_menu_of_the_system(person: Person) -> None:
    """The words that `main/menu.ts` sends."""
    page = person.page
    in_window(person)
    choose = "(word) => window.fromMenu(word)"
    page.evaluate(choose, "settings")
    page.wait_for_url(re.compile("#/settings"))
    page.evaluate(choose, "newSession")
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    page.evaluate(choose, "shortcuts")
    expect(page.get_by_role("dialog")).to_be_visible()
    # Under an open question nothing moves.
    here = page.url
    page.evaluate(choose, "home")
    page.wait_for_timeout(300)
    assert page.url == here
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)
    page.evaluate(choose, "home")
    page.wait_for_url(re.compile(r"(#/?|/)$"))
    person.begin_work("Letter")
    person.write("Bonjour")
    page.evaluate(choose, "save")
    person.see(re.compile(re.escape(person.t("canvas.savedAs", file=""))), timeout=LONG)


@pytest.mark.account
def test_the_download_stops_and_goes_on(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    calls = Outside(page, "model")
    model: dict = {}
    state(person, lambda said: model.update(said["model"], ready=False))
    page.reload()
    expect(person.composer).to_be_visible(timeout=LONG)
    calls.answers["model/prepare"] = dict
    calls.answers["model/cancel"] = lambda: model
    bar = page.get_by_test_id("model-progress")
    missing = page.get_by_test_id("model-missing")
    for where in ("", "settings/model"):
        calls.asked.clear()
        person.visit(where)
        cocoon.download("downloading", 2 * GIGA, 5 * GIGA)
        expect(bar.get_by_role("progressbar")).to_have_attribute("aria-valuenow", re.compile(r"^(40|0\.4)$"))
        person.button("home.modelCancel", bar).click()
        cocoon.download("cancelled")
        expect(bar).to_have_count(0)
        person.button("home.modelGet", missing).click()
        cocoon.download("error")
        expect(missing).to_contain_text(person.t("home.modelFailed"))
        person.button("home.retry", missing).click()
        page.wait_for_timeout(300)
        assert calls.asked == ["model/cancel", "model/prepare", "model/prepare"]
    # Its end is told, wherever one is by then.
    person.visit("plugins")
    cocoon.download("done", 5 * GIGA, 5 * GIGA, ready=True)
    person.see(person.t("shell.nowReady"))


@pytest.mark.account
def test_a_download_that_failed_says_why(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    missing = page.get_by_test_id("model-missing")
    for why, word in (("network", "modelNetwork"), ("space", "modelFull"), ("damaged", "modelDamaged"), ("other", "modelOther"), (None, "modelFailedLine")):
        cocoon.download("error", why=why)
        expect(missing.get_by_role("alert")).to_contain_text(person.t(f"home.{word}"))
        expect(person.button("home.retry", missing)).to_be_enabled()
    # Too little room closes the act. What is on the disk already is not counted twice; and room made elsewhere is seen.
    again = missing.get_by_role("button")
    cocoon.download(None, freeDiskGb=0.5)
    expect(missing).to_contain_text(re.compile(person.pick("Free up", "Libérez")))
    expect(again).to_have_attribute("aria-disabled", "true")
    model: dict = {}
    Outside(page, "model").answers["model"] = lambda: {**model, "ready": False, "freeDiskGb": 0.5, "keptBytes": 10**15}
    state(person, lambda said: model.update(said["model"], installedModelPresent=False, runtimePresent=True))
    page.reload()
    expect(person.composer).to_be_visible(timeout=LONG)
    cocoon.download(None, freeDiskGb=0.5)
    expect(again).to_have_attribute("aria-disabled", "true")
    page.evaluate("() => window.dispatchEvent(new Event('focus'))")
    expect(again).not_to_have_attribute("aria-disabled", "true")


@pytest.mark.account
def test_the_message_field_leads_to_the_assistant(person: Person, cocoon: Cocoon) -> None:
    cocoon.download(None)
    person.composer.fill("Bonjour")
    person.page.get_by_role("link", name=person.t("composer.whyModelAct"), exact=True).click()
    expect(person.button("home.modelGet")).to_be_visible()
    person.page.go_back()
    expect(person.composer).to_have_value("Bonjour")


def web_page(person: Person, link: Locator) -> str:
    """Pressed, the link opens a page of its own; nothing goes out, the test answers."""
    context = person.page.context
    context.route(re.compile(r"^https://"), lambda route: route.fulfill(content_type="text/html", body="<p>out</p>"))
    here = person.page.url
    with context.expect_page() as opened:
        link.click()
    opened.value.wait_for_load_state()
    assert opened.value.evaluate("() => [document.referrer, window.opener]") == ["", None]
    assert person.page.url == here
    address = opened.value.url
    opened.value.close()
    return address


def test_a_link_opens_beside_cocoon(person: Person) -> None:
    person.ask("Bonjour")
    person.answered()

    def with_link(route) -> None:
        # The scripted assistant writes no link: its answer is given one on its way.
        answer = route.fetch()
        said = answer.json()
        said["messages"][-1]["text"] = "[Horaires](https://example.org/city)"
        route.fulfill(response=answer, json=said)

    person.page.route(re.compile(r"/api/sessions/[^/]+$"), with_link)
    person.page.reload()
    assert web_page(person, person.talk.get_by_role("link", name="Horaires")) == "https://example.org/city"
    person.visit("settings/about")
    # A newer Cocoon too is fetched by the person, on the page of its versions.
    for key, end in (("source", ""), ("help", "/discussions"), ("versions", "/releases")):
        line = person.page.get_by_role("link", name=person.t(f"settings.{key}"))
        assert web_page(person, line) == f"https://github.com/cocoonlab/cocoon-desktop{end}"


def test_a_document_made_before_is_opened(person: Person) -> None:
    """Another one is in sight: the answer that made the first leads to it."""
    person.ask(person.pick("Write a letter to Marie about the roof", "Écris une lettre à Marie au sujet du toit"))
    person.answered()
    title = person.work.locator(".cv-b").first
    expect(title).to_be_visible(timeout=LONG)
    first = title.inner_text()
    person.button("canvas.more", person.work).click()
    person.page.get_by_role("menuitem", name=person.t("canvas.newOrOpen"), exact=True).click()
    person.dialog.get_by_role("button", name=person.t("canvas.newSheet")).click()
    expect(person.page.get_by_role("grid")).to_be_visible(timeout=LONG)
    person.button("chat.open", person.talk).click()
    expect(person.page.get_by_role("grid")).to_have_count(0)
    expect(title).to_have_text(first)


def test_a_folder_is_refused_in_words(person: Person, tmp_path: pathlib.Path) -> None:
    """A real folder, as the system drops it."""
    folder = tmp_path / "Factures"
    folder.mkdir()
    (folder / "a.txt").write_text("a", "utf-8")
    wire = person.wire()

    def drop(place: Locator) -> None:
        x, y = middle(place)
        data = {"items": [], "files": [str(folder)], "dragOperationsMask": 1}
        for kind in ("dragEnter", "dragOver", "drop"):
            wire.send("Input.dispatchDragEvent", {"type": kind, "x": x, "y": y, "data": data})

    person.begin_work("Letter")
    drop(person.work)
    person.see(person.t("shell.folderDrop"))
    expect(person.page.locator(".sh-drop")).to_have_count(0)
    drop(person.composer)
    expect(items(person)).to_contain_text("Factures")
    person.see(person.t("composer.folderDropped"))
    person.button("shell.folderAllow").click()
    person.page.wait_for_url(re.compile("#/settings/files"))


def test_a_part_that_did_not_load_is_tried_again(person: Person) -> None:
    page = person.page
    person.link_is_cut = True
    page.route(re.compile(r"/assets/Plugins-.*\.js"), lambda route: route.abort())
    person.visit("plugins")
    person.see(person.t("shell.failedTitle"), timeout=LONG)
    # Written in the console by React, and nothing else is.
    assert all("dynamically imported module" in one for one in person.troubles)
    person.troubles.clear()
    # The rest goes on; and once it can be read, one press is enough.
    page.unroute_all()
    person.button("shell.again").click()
    expect(page.get_by_test_id("plugin-calculator")).to_be_visible(timeout=LONG)


def test_a_finger_takes_more_cells(locale: str, people, cocoon: Cocoon) -> None:
    """A finger that slides moves the page: the small handle is what takes more cells."""
    person: Person = people(locale, viewport={"width": 1000, "height": 800}, is_mobile=True, has_touch=True)
    wire = person.wire()
    person.begin(cocoon.url)
    fill(person, "1 2", "3 4")
    cell(person, "A1").tap()
    chosen(person, "A1")
    start, end = middle(person.page.locator("[data-grab=extend]")), middle(cell(person, "B2"))
    for kind, places in (("touchStart", [start]), ("touchMove", [end]), ("touchEnd", [])):
        wire.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y} for x, y in places]})
    chosen(person, "A1:B2")


def test_a_computer_too_small_is_told_first(person: Person) -> None:
    computer: dict = {"totalRamGb": 7.7}

    def first(said: dict) -> None:
        said["settings"]["onboarded"] = False
        said["model"].update(ready=False, installedModelPresent=False, runtimePresent=True, freeDiskGb=200, keptBytes=0, **computer)

    state(person, first)
    person.page.reload()
    page = person.page.get_by_test_id("onboarding")
    expect(page.get_by_role("heading", level=1)).to_have_text(person.t("home.neverHere"), timeout=LONG)
    expect(page).to_contain_text(person.pick("needs 12 GB of memory. This computer has 8 GB.", "demande 12 Go de mémoire. Cet ordinateur en a 8 Go."))
    expect(page.get_by_role("button")).to_have_text([person.t("home.lookAround")])
    # A Mac with Intel, however much memory it has.
    computer.update(totalRamGb=64, slow=True, otherChip=True)
    person.page.reload()
    expect(page).to_contain_text(person.t("home.modelChip"), timeout=LONG)
    expect(page.get_by_role("button")).to_have_text([person.t("home.lookAround")])
    computer.pop("otherChip")
    # One sold with 12 GB, whose answers are slow: it is told that it is slow, and may install.
    computer.update(totalRamGb=11.5, slow=True)
    person.page.reload()
    expect(page.get_by_role("heading", level=1)).to_have_text(person.t("home.welcome"), timeout=LONG)
    expect(person.button("home.getAndStart")).to_have_accessible_description(re.compile(re.escape(person.t("home.getSlow"))))
