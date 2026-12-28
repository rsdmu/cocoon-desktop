"""Controls that touch what a person has, or says yes to, pressed in a real window with the real gateway."""

from __future__ import annotations

import json
import pathlib
import re
import zipfile

import docx
import pytest
from playwright.sync_api import Locator, expect

from .journey_approvals import connect
from .journey_composer import drop, items
from .journey_home import ask_from_home, go_home, rows
from .journey_many import new_or_open
from .journey_outside import MICROSOFT, Outside, microsoft, state
from .journey_remove import DOT
from .journey_save import letter, more
from .journey_sheet import act, cell, fill, go
from .journey_slides import begin, part, write
from .journey_text import LETTERS, paper
from .journey_told import refuse, told
from .journey_window import in_window, picker
from .person import LONG, Person
from .server import ROOT, Cocoon

CALCULATOR = ROOT / "plugins/calculator"
# Stops at once while the file it is told of is there, as a program that lacks something does.
GUARD = 'import fs from "node:fs";\nif (fs.existsSync(%s)) { console.error("The ledger is locked"); process.exit(1); }\nawait import("./real.mjs");\n'


def test_the_settings_put_back_are_taken_again(person: Person) -> None:
    page = person.page
    size = "parseFloat(getComputedStyle(document.body).fontSize)"
    person.visit("settings/shortcuts")
    keys = page.locator("[data-act='newSession'] .st-key-set")
    first = keys.inner_text()
    keys.click()
    page.keyboard.press("Alt+Shift+KeyY")
    expect(keys).not_to_have_text(re.compile(f"^({re.escape(first)}|{re.escape(person.t('settings.pressKeys'))})$"))
    chosen = keys.inner_text()
    person.visit("settings")
    before = page.evaluate(size)
    page.get_by_role("radiogroup", name=person.t("settings.textSize")).get_by_role("radio", name=person.t("settings.sizeLarger")).check(force=True)
    person.until(f"was => {size} > was", before)
    page.get_by_text(person.t("settings.advanced"), exact=True).click()
    person.button("settings.reset").click()
    person.until(f"was => {size} === was", before)
    person.button("settings.undo").click()
    person.until(f"was => {size} > was", before)
    page.reload()
    person.until(f"was => {size} > was", before)
    person.visit("settings/shortcuts")
    expect(keys).to_have_text(chosen)


def test_two_shortcuts_change_places(person: Person) -> None:
    page = person.page
    person.visit("settings/shortcuts")
    mine, its = (page.locator(f"[data-act='{act}']") for act in ("focusChat", "focusCanvas"))
    one, other = (row.locator(".st-key-set") for row in (mine, its))
    names = [person.t(f"settings.sc_{act}") for act in ("focusChat", "focusCanvas")]
    was = [one.inner_text(), other.inner_text()]
    one.click()
    page.keyboard.press("ControlOrMeta+k")
    expect(mine.locator(".ct-notice")).to_contain_text(names[1])
    # Nothing moves before one says so.
    expect(other).to_have_text(was[1])
    person.button("settings.swap", mine).click()
    expect(one).to_have_text(was[1])
    expect(other).to_have_text(was[0])
    page.reload()
    expect(one).to_have_text(was[1])
    back = person.button("settings.resetOne", mine, name=names[0])
    back.click()
    person.button("settings.swap", mine).click()
    expect(one).to_have_text(was[0])
    expect(other).to_have_text(was[1])
    expect(back).to_have_count(0)


def ledger(folder: pathlib.Path, lock: pathlib.Path) -> pathlib.Path:
    """A plugin of someone else: the calculator under another name, with a setting it needs and a command."""
    manifest = json.loads((CALCULATOR / "cocoon-plugin.json").read_text("utf-8"))
    both = lambda en, fr: {"en": en, "fr": fr}  # noqa: E731
    manifest.update(
        id="ledger", name=both("Ledger", "Registre"), author="Ana",
        settings=[{"key": "office", "label": both("Office", "Bureau"), "type": "text", "required": True}],
        commands=[{
            "id": "tidy", "title": both("Tidy", "Ranger"), "description": both("Tidies a text.", "Range un texte."),
            "prompt": both("Tidy: {{input}}", "Ranger : {{input}}"), "appliesTo": ["text"],
        }],
    )
    file = folder / "ledger.zip"
    with zipfile.ZipFile(file, "w") as archive:
        archive.writestr("cocoon-plugin.json", json.dumps(manifest))
        archive.writestr("server.mjs", GUARD % json.dumps(str(lock)))
        archive.writestr("real.mjs", (CALCULATOR / "server.mjs").read_text("utf-8"))
        for part in ("dates", "expression", "number", "tools", "units"):
            archive.writestr(f"{part}.mjs", (CALCULATOR / f"{part}.mjs").read_text("utf-8"))
    return file


def test_a_plugin_of_someone_else(person: Person, tmp_path: pathlib.Path) -> None:
    """Reviewed, told what it lacks, stopped and started again, one of its tools taken from it, its command tried."""
    page = person.page
    lock = tmp_path / "lock"
    person.visit("plugins")
    page.get_by_test_id("plugin-add-open").click()
    person.dialog.locator("input[type='file']").set_input_files(ledger(tmp_path, lock))
    allow = page.get_by_test_id("plugin-allow")
    expect(allow).to_be_visible(timeout=LONG)
    # It runs a program: one press is not a yes.
    page.wait_for_timeout(700)
    person.hold(allow)
    detail = page.get_by_test_id("plugin-detail")
    expect(detail).to_be_visible(timeout=LONG)
    switch = page.get_by_role("switch", name=re.compile("Ledger|Registre"))
    expect(switch).not_to_be_checked()
    switch.click(force=True)
    office = person.pick("Office", "Bureau")
    person.see(person.t("plugin.missing", label=office))
    expect(switch).not_to_be_checked()
    detail.get_by_role("textbox", name=re.compile(office)).fill("Lévis")
    person.button("plugin.save", detail).click()
    expect(person.button("plugin.saved", detail).or_(detail.get_by_text(person.t("plugin.saved"), exact=True)).first).to_be_visible()

    lock.touch()
    switch.click(force=True)
    expect(detail).to_contain_text("The ledger is locked", timeout=LONG)
    lock.unlink()
    person.button("plugin.restart", detail).click()
    tool = detail.get_by_role("switch", name=re.compile("calculate"))
    expect(tool).to_be_checked(timeout=LONG)
    tool.click(force=True)
    expect(tool).not_to_be_checked()
    page.reload()
    expect(tool).not_to_be_checked(timeout=LONG)
    expect(detail.get_by_role("switch", name=re.compile("days_between"))).to_be_checked()

    page.get_by_test_id("plugin-try-tidy").click()
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    expect(page.get_by_test_id("composer-command")).to_contain_text(person.pick("Tidy", "Ranger"))
    expect(paper(person)).to_be_visible()


def test_a_proposed_subject_is_refused(person: Person) -> None:
    page = person.page
    person.begin_work("Email")
    subject = person.work.get_by_role("textbox", name=person.t("email.subject"), exact=True)
    subject.fill("Lundi")
    person.work.locator("[contenteditable='true']").last.fill("Bonjour Paul, à mardi.")
    person.ask(person.pick("Change the subject to Rencontre", "Change l’objet pour Rencontre"))
    person.answered()
    proposal = person.work.get_by_role("region", name=person.t("email.proposed"), exact=True)
    expect(proposal).to_contain_text("Rencontre", timeout=LONG)
    person.button("canvas.reject", page.get_by_role("toolbar", name=person.t("canvas.review"))).click()
    expect(proposal).to_have_count(0)
    page.reload()
    expect(subject).to_have_value("Lundi")
    expect(proposal).to_have_count(0)


def paste_image(field: Locator) -> None:
    """Firefox empties what a script puts in a paste of its own: the event is given its content by hand."""
    field.evaluate(
        """(el, raw) => { const data = new DataTransfer();
        data.items.add(new File([Uint8Array.from(atob(raw), one => one.charCodeAt(0))], "image.png", { type: "image/png" }));
        const paste = new Event("paste", { bubbles: true, cancelable: true });
        el.dispatchEvent(Object.defineProperty(paste, "clipboardData", { value: data })); }""", DOT,
    )


def test_a_pasted_image_that_did_not_arrive_is_sent_again(person: Person) -> None:
    page = person.page
    person.link_is_cut = True
    place = re.compile(r"/api/uploads")
    page.route(place, lambda route: route.fulfill(status=500, json={"error": {"code": "internal", "message": {"en": "No", "fr": "Non"}}}))
    person.composer.fill("Regarde")
    paste_image(person.composer)
    refused = page.locator(".ch-refusal")
    expect(refused).to_contain_text(re.compile("image", re.I))
    expect(person.composer).to_have_value("Regarde")
    page.unroute(place)
    items(person).get_by_role("button").first.click()
    expect(refused).to_have_count(0, timeout=LONG)
    expect(items(person)).to_have_count(1)
    expect(person.button("composer.send")).to_be_enabled()


def test_a_file_dropped_beside_the_field_is_opened(person: Person) -> None:
    page = person.page
    drop(page.locator("body"), "Avis.txt", "text/plain", "La bibliothèque ouvre lundi.".encode())
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    person.see("La bibliothèque ouvre lundi.", person.work, timeout=LONG)
    here = page.url
    drop(person.talk, "Suite.txt", "text/plain", "Et ferme vendredi.".encode())
    person.see("Et ferme vendredi.", person.work, timeout=LONG)
    assert page.url == here


def test_a_suggestion_waits_in_the_field(person: Person) -> None:
    person.begin_work("Sheet")
    first = person.talk.get_by_role("list", name=person.t("chat.suggestions")).get_by_role("button").first
    words = first.inner_text().strip()
    first.click()
    expect(person.composer).to_have_value(words)
    expect(person.composer).to_be_focused()
    expect(person.talk.locator("[data-mine]")).to_have_count(0)


def test_a_cell_is_written_on_with_f2(person: Person) -> None:
    keys = person.page.keyboard
    person.begin_work("Sheet")
    cell(person, "B2").click()
    keys.type("12")
    keys.press("Enter")
    keys.press("ArrowUp")
    keys.press("F2")
    keys.type("5")
    keys.press("Enter")
    expect(cell(person, "B2")).to_have_text("125")
    keys.press("ArrowUp")
    keys.press("F2")
    keys.type("9")
    keys.press("Escape")
    expect(cell(person, "B2")).to_have_text("125")


def test_an_example_is_played(person: Person) -> None:
    """The first press of someone who has nothing yet gives an answer on a real document."""
    page = person.page
    examples = page.get_by_role("list", name=person.t("home.examples")).get_by_role("listitem")
    expect(examples.first).to_be_visible()
    examples.first.locator("button, a").first.click()
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    person.answered()
    expect(person.talk.locator("[data-mine]")).to_have_count(1)
    expect(person.work).to_be_visible()


def test_a_search_that_failed_is_tried_again(person: Person) -> None:
    page = person.page
    ask_from_home(person, "Question alpha")
    go_home(person)
    page.keyboard.press("ControlOrMeta+f")
    field = page.get_by_role("searchbox", name=person.t("home.search"))
    expect(field).to_be_focused()
    person.link_is_cut = True
    place = re.compile(r"/api/sessions\?.*q=")
    page.route(place, lambda route: route.fulfill(status=500, json={"error": {}}))
    field.fill("alpha")
    person.see(person.t("home.searchFailed"))
    page.unroute(place)
    person.button("home.retry").click()
    expect(rows(person)).to_have_count(1)
    expect(rows(person)).to_contain_text("alpha")


def test_the_keys_that_send(person: Person) -> None:
    page = person.page
    person.visit("settings/shortcuts")
    keys = page.locator("[data-act='send'] .st-key-set")
    first = keys.inner_text()
    keys.click()
    page.keyboard.press("Alt+Enter")
    expect(keys).not_to_have_text(re.compile(f"^({re.escape(first)}|{re.escape(person.t('settings.pressKeys'))})$"))
    person.visit("")
    person.composer.fill("Bonjour")
    person.composer.press("Enter")
    page.wait_for_timeout(500)
    assert "#/s/" not in page.url
    expect(person.composer).to_have_value(re.compile("^Bonjour"))
    person.composer.press("Alt+Enter")
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    expect(person.talk.locator("[data-mine]")).to_contain_text("Bonjour")


def test_a_document_is_named_with_the_keyboard(person: Person) -> None:
    page = person.page
    letter(person, "La bibliothèque ouvre lundi.")
    choices = page.get_by_role("listbox", name=person.t("composer.listMention"))
    person.composer.click()
    page.keyboard.type("Lis @")
    expect(choices).to_be_visible()
    page.keyboard.press("Escape")
    expect(choices).to_have_count(0)
    expect(person.composer).to_have_value("Lis @")
    page.keyboard.press("Backspace")
    page.keyboard.type("@")
    expect(choices).to_be_visible()
    page.keyboard.press("Enter")
    expect(items(person)).to_have_count(1)
    expect(person.composer).to_have_value("Lis ")


def test_from_the_answer_to_the_first_change(person: Person) -> None:
    """Another work is in sight: the answer leads back to the letter, on its first change."""
    page = person.page
    person.open_file(ROOT / LETTERS[person.locale])
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    changes = person.work.locator(".cv-change")
    expect(changes.first).to_be_visible(timeout=LONG)
    person.answered()
    new_or_open(person)
    page.get_by_test_id("cv-new-sheet").click()
    expect(person.work.get_by_role("grid")).to_be_visible()
    person.button("chat.review", person.talk).click()
    expect(changes.first).to_have_attribute("aria-current", "true", timeout=LONG)
    expect(changes.first).to_be_in_viewport()


def test_a_chart_is_read_by_the_arrows(person: Person) -> None:
    keys = person.page.keyboard
    fill(person, "a 1", "b 2")
    go(person, "A1:B2")
    act(person, "sheet.addChart")
    person.button("sheet.insert", person.dialog).click()
    chart = person.page.get_by_role("list", name=person.t("sheet.charts")).locator("[tabindex='0']").first
    chart.focus()
    keys.press("ArrowRight")
    said = person.page.get_by_role("list", name=person.t("sheet.charts")).locator("[aria-live]")
    first = said.inner_text()
    assert re.search(r"\d", first), first
    keys.press("ArrowRight")
    expect(said).not_to_have_text(first)


def test_the_pdf_of_a_letter_is_printed_where_the_window_cannot_make_one(person: Person) -> None:
    letter(person, "Bonjour.")
    person.page.evaluate("() => { window.printed = 0; window.print = () => { window.printed += 1 }; }")
    more(person, "canvas.x_pdf")
    person.until("() => window.printed === 1")


def test_a_pdf_that_did_not_come_is_read_again(person: Person) -> None:
    page = person.page
    place = re.compile(r"/api/docs/[^/]+/source")
    person.link_is_cut = True
    page.route(place, lambda route: route.fulfill(status=404, json={"error": {}}))
    person.open_file(ROOT / person.pick("examples/en/facility-report.pdf", "examples/fr/rapport-entretien.pdf"))
    again = person.button("source.again", person.work)
    expect(again).to_be_visible(timeout=LONG)
    page.unroute(place)
    again.click()
    expect(person.work.locator("canvas").first).to_be_visible(timeout=LONG)


def test_a_folder_to_save_in_is_chosen(person: Person, tmp_path: pathlib.Path) -> None:
    in_window(person)
    asked = picker(person, {"folder": str(tmp_path)})
    person.visit("settings")
    line = person.page.locator(".st-path")
    person.button("settings.change").first.click()
    expect(line).to_have_attribute("title", str(tmp_path))
    assert asked == ["folder"]
    person.page.reload()
    expect(line).to_have_attribute("title", str(tmp_path), timeout=LONG)


def test_word_is_installed_after_a_yes(person: Person) -> None:
    page = person.page
    word = Outside(page, "word")
    now = {"wordInstalled": True, "addinInstalled": False, "certificate": "missing", "connected": False, "manifestPath": None, "platformSupported": True}
    word.answers["word"] = lambda: now
    word.answers["word/install"] = lambda: {**now, "addinInstalled": True, "certificate": "trusted"}
    person.visit("devices")
    row = page.get_by_role("listitem").filter(has_text="Microsoft Word")
    person.button("devices.install", row).click()
    assert word.asked == []
    person.button("devices.install", person.dialog).click()
    expect(row).to_contain_text(person.t("devices.wordReady"))
    assert word.asked == ["word/install"]


def test_a_code_that_was_not_made_is_asked_again(person: Person) -> None:
    page = person.page
    person.begin_work("Letter")
    person.visit("devices")
    person.link_is_cut = True
    place = re.compile(r"/api/devices/pair")
    page.route(place, lambda route: route.fulfill(status=500, json={"error": {}}))
    person.button("devices.connect").first.click()
    expect(person.dialog).to_contain_text(person.t("devices.pairFailed"))
    page.unroute(place)
    person.button("devices.tryAgain", person.dialog).click()
    expect(person.dialog.get_by_role("img", name=person.t("devices.pairQr"))).to_be_visible(timeout=LONG)


def test_an_account_is_reached_from_the_field(person: Person) -> None:
    """What went wrong is tried again; an account whose sign-in ended leads to where one signs in."""
    page = person.page
    person.link_is_cut = True
    calls = Outside(page, "connectors")
    microsoft(person, state="on", account="marie@example.com", signIn=None)
    calls.fails = True
    person.composer.click()
    page.keyboard.type("@micro")
    page.get_by_role("option", name=re.compile(MICROSOFT)).wait_for()
    page.keyboard.press("Enter")
    picked = page.get_by_test_id("connector-picker")
    again = person.button("connector.tryAgain", picked)
    expect(again).to_be_visible()
    calls.fails = False
    calls.answers["connectors/microsoft_365/items"] = lambda: [{"id": "a", "connectorId": "microsoft_365", "kind": "email", "title": "Alpha", "subtitle": "Paul"}]
    again.click()
    expect(picked.get_by_role("checkbox")).to_have_count(1)
    person.button("connector.cancel", picked).click()
    page.unroute("**/api/state")
    microsoft(person, state="off", signIn=None)
    person.visit("connections")
    page.get_by_role("switch", name=re.compile(MICROSOFT)).click(force=True)
    page.wait_for_url(re.compile("#/connections/microsoft_365"))
    assert calls.asked == [], "It was turned on before one read what it does"


def test_what_a_file_holds_and_is_not_shown(person: Person, tmp_path: pathlib.Path) -> None:
    file = tmp_path / "entete.docx"
    made = docx.Document()
    made.add_paragraph("La bibliothèque ouvre lundi.")
    made.sections[0].header.paragraphs[0].text = "Ville de Lévis"
    made.save(str(file))
    person.open_file(file)
    told = person.button("canvas.warnTitleOne", person.work)
    expect(told).to_be_visible(timeout=LONG)
    line = person.page.get_by_text(re.compile(person.pick("The header and footer stay", "L’en-tête et le pied de page restent")))
    expect(line).to_have_count(0)
    told.click()
    expect(line.first).to_be_visible()


def test_a_plugin_from_a_folder_that_runs_nothing(person: Person, tmp_path: pathlib.Path) -> None:
    """Chosen in the window; it runs no program, so one press is a yes."""
    page = person.page
    folder = tmp_path / "tidy"
    folder.mkdir()
    manifest = json.loads((ROOT / "plugins/everyday-writing/cocoon-plugin.json").read_text("utf-8"))
    (folder / "cocoon-plugin.json").write_text(json.dumps({**manifest, "id": "tidy", "name": {"en": "Tidy", "fr": "Ranger"}}), "utf-8")
    in_window(person)
    picker(person, {"folder": str(folder)})
    person.visit("plugins")
    page.get_by_test_id("plugin-add-open").click()
    person.button("plugin.add_folder", person.dialog).click()
    allow = page.get_by_test_id("plugin-allow")
    expect(allow).to_be_visible(timeout=LONG)
    page.wait_for_timeout(700)
    allow.click()
    expect(page.get_by_role("switch", name=re.compile("Tidy|Ranger"))).to_be_checked(timeout=LONG)


def test_one_plugin_among_many_is_found(person: Person) -> None:
    def many(said: dict) -> None:
        first = said["plugins"][0]
        said["plugins"] += [{**first, "id": f"p{n}", "manifest": {**first["manifest"], "id": f"p{n}", "name": {"en": f"Extra {n}", "fr": f"Extra {n}"}}} for n in range(12)]

    person.visit("plugins")
    state(person, many)
    person.page.reload()
    switches = person.page.get_by_role("switch")
    expect(switches.nth(12)).to_be_attached(timeout=LONG)
    person.page.get_by_role("searchbox").fill("tra 11")
    expect(switches).to_have_count(1)


@pytest.mark.parametrize(("word", "asked"), [("getAndStart", ["model/prepare"]), ("later", [])])
def test_the_first_run_brings_the_assistant_or_not(people, cocoon: Cocoon, locale: str, word: str, asked: list[str]) -> None:
    """One press: the download is asked for, and home is there meanwhile. « Later » asks for nothing."""
    person: Person = people(locale)
    state(person, lambda said: said["model"].update(ready=False, installedModelPresent=False, runtimePresent=True, totalRamGb=32, freeDiskGb=100))
    calls = Outside(person.page, "model")
    calls.answers["model/prepare"] = dict
    person.open(cocoon.url)
    person.choose_language()
    person.button(f"home.{word}").click()
    expect(person.composer).to_be_visible(timeout=LONG)
    assert calls.asked == asked


def test_points_are_cut_and_joined(person: Person) -> None:
    keys = person.page.keyboard
    begin(person, "Couverture", "Points")
    write(person, part(person, "point", n=1), "Un et deux")
    keys.press("End")
    keys.press("Enter")
    keys.type("Trois")
    second = part(person, "point", n=2)
    expect(second).to_have_text("Trois")
    expect(second).to_be_focused()
    for _ in "Trois":
        keys.press("ArrowLeft")
    keys.press("Backspace")
    expect(second).to_have_count(0)
    expect(part(person, "point", n=1)).to_have_text("Un et deuxTrois")


def test_nothing_begins_while_the_link_is_lost(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    person.link_is_cut = True
    cocoon.stop()
    person.see(person.t("shell.lost"), timeout=LONG)
    person.button("composer.attach").click()
    for key in ("startSheet", "openFile"):
        act = page.get_by_role("menuitem", name=re.compile(f"^{re.escape(person.t(f'home.{key}'))}"))
        expect(act).to_have_attribute("aria-disabled", "true")
        act.click(force=True)
    page.wait_for_timeout(300)
    assert "#/s/" not in page.url
    cocoon.start()
    expect(page.get_by_text(person.t("shell.lost"))).to_have_count(0, timeout=LONG)


@pytest.mark.account
def test_an_answer_out_of_sight_is_reached(person: Person, cocoon: Cocoon) -> None:
    """One reads further up while the answer comes: the page does not move, and a word leads to it."""
    page = person.page
    page.set_viewport_size({"width": 1440, "height": 420})
    for n in range(4):
        person.composer.fill(f"Question {n}\n" * 6)
        person.button("composer.send").click()
        page.wait_for_url(re.compile("#/s/"), timeout=LONG)
        person.answered()
    cocoon.hold()
    person.composer.fill("La suite")
    person.button("composer.send").click()
    expect(person.button("composer.stop")).to_be_visible(timeout=LONG)
    log = page.locator(".ch-log")
    log.hover()
    page.mouse.wheel(0, -4000)
    person.until("() => document.querySelector('.ch-log').scrollTop === 0")
    cocoon.go()
    new = person.button("chat.newAnswer")
    expect(new).to_be_visible(timeout=LONG)
    assert log.evaluate("el => el.scrollTop") == 0
    new.click()
    person.until("() => { const el = document.querySelector('.ch-log'); return el.scrollHeight - el.scrollTop - el.clientHeight < 4; }")
    expect(new).to_have_count(0)


@pytest.mark.account
def test_an_answer_that_had_no_assistant_is_asked_again(person: Person, cocoon: Cocoon) -> None:
    """The assistant is installed from the answer itself, then the request goes again."""
    page = person.page
    calls = Outside(page, "model")
    calls.answers["model/prepare"] = dict
    ask_from_home(person, "Question alpha")
    told(person, refuse("model_missing"))
    cocoon.download(None)
    person.button("home.modelGet", person.talk).click()
    page.wait_for_timeout(300)
    assert calls.asked == ["model/prepare"]
    cocoon.download("done", ready=True)
    page.unroute_all()
    person.button("chat.tryAgain", person.talk).last.click()
    person.answered()
    expect(person.talk.get_by_text(person.t("chat.failedModelMissing"))).to_have_count(0)
    expect(person.talk.locator("li:not([data-mine])[data-message]").last).to_contain_text(re.compile(r"\w{3}"))


def test_a_conversation_is_named_from_its_head(person: Person) -> None:
    page = person.page
    ask_from_home(person, "Question alpha")
    field = page.get_by_role("textbox", name=person.t("chat.nameField"), exact=True)

    def rename() -> None:
        person.button("chat.more").click()
        page.get_by_role("menuitem", name=person.t("chat.rename"), exact=True).click()
        expect(field).to_be_focused()

    rename()
    page.keyboard.type("Nobody")
    page.keyboard.press("Escape")
    expect(person.button("chat.renameThis", name="Question alpha")).to_be_visible()
    rename()
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.type("Le toit")
    page.keyboard.press("Enter")
    expect(person.button("chat.renameThis", name="Le toit")).to_be_visible()
    page.reload()
    expect(person.button("chat.renameThis", name="Le toit")).to_be_visible(timeout=LONG)


@pytest.mark.account
def test_a_sign_in_that_ends_while_one_chooses(person: Person, cocoon: Cocoon) -> None:
    """The way back stands in the window where one was choosing."""
    page = person.page
    connect(person)
    page.route(re.compile(r"/api/connectors/google_workspace/items"), lambda route: route.fulfill(json=[]))
    with page.expect_response("**/api/state") as read:
        page.reload()
    google = next(one for one in read.value.json()["connectors"] if one["id"] == "google_workspace")
    chooser = page.get_by_test_id("connector-picker")
    for stage, word in (("expired", "signInAgain"), ("off", "goConnections")):
        cocoon.event(type="connector", connector=google)
        person.visit("")
        person.button("composer.attach").click()
        page.get_by_role("menuitem", name=re.compile(f"^{re.escape(person.t('composer.groupAccounts'))}")).click()
        page.get_by_role("option", name=re.compile("Google")).click()
        expect(chooser.get_by_role("searchbox")).to_be_visible()
        cocoon.event(type="connector", connector={**google, "state": stage})
        person.button(f"connector.{word}", chooser).click()
        page.wait_for_url(re.compile("#/connections/google_workspace"))
        expect(chooser).to_have_count(0)
