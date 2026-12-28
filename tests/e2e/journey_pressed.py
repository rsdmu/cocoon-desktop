"""Controls that touch what a person has, or says yes to, pressed in a real window with the real gateway."""

from __future__ import annotations

import json
import pathlib
import re
import zipfile

from playwright.sync_api import Locator, expect

from .journey_composer import drop, items
from .journey_remove import DOT
from .journey_sheet import cell
from .journey_text import paper
from .person import LONG, Person
from .server import ROOT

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
