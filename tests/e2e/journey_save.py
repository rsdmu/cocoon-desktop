"""Where the work goes, in which format, and what brings an older one back: read in the files themselves."""

from __future__ import annotations

import email
import email.policy
import io
import pathlib
import re
import zipfile

import docx
import openpyxl
import pptx
import pytest
from playwright.sync_api import expect

from .journey_keep import outputs
from .journey_text import LETTERS, paper, words_of
from .person import LONG, Person
from .server import ROOT, Cocoon


def more(person: Person, key: str) -> None:
    person.page.get_by_test_id("cv-more").click()
    person.page.get_by_role("menuitem", name=re.compile(f"^{re.escape(person.t(key))}")).click()


def letter(person: Person, words: str) -> None:
    person.begin_work("Letter")
    paper(person).click()
    person.page.keyboard.type(words)


def quiet(person: Person) -> None:
    expect(person.page.locator(".ct-toast")).to_have_count(0, timeout=LONG)


def test_a_copy_goes_where_one_says(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    letter(person, "La bibliothèque ouvre lundi.")
    ask = person.page.get_by_test_id("cv-ask-copy")
    more(person, "canvas.saveCopyAs")
    person.button("canvas.cancel", ask).click()
    expect(ask).to_have_count(0)
    assert outputs(cocoon) == [], "« Cancel » wrote a file"

    # A folder Cocoon was not given: nothing is written, it is said, and another can be chosen.
    foreign = tmp_path / "foreign"
    foreign.mkdir()
    more(person, "canvas.saveCopyAs")
    folder = ask.get_by_role("textbox", name=person.t("canvas.folder"))
    folder.fill(str(foreign))
    person.link_is_cut = True
    person.button("canvas.saveCopy", ask).click()
    again = person.button("canvas.anotherFolder", person.page.locator(".ct-toast"))
    expect(again).to_be_visible()
    assert list(foreign.iterdir()) == []
    person.link_is_cut = False
    if ask.count():
        person.button("canvas.cancel", ask).click()
    again.click()
    folder.fill("")
    person.button("canvas.saveCopy", ask).click()
    person.see(re.compile(re.escape(person.t("canvas.savedAs", file=""))), timeout=LONG)
    assert words_of(cocoon.saved(".docx")).strip() == "La bibliothèque ouvre lundi."


def test_the_save_folder_is_the_one_chosen(person: Person, tmp_path: pathlib.Path) -> None:
    mine = tmp_path / "Mes lettres"
    mine.mkdir()
    person.visit("settings")
    change = person.button("settings.change")
    change.click()
    person.button("settings.cancel", person.dialog).click()
    change.click()
    person.dialog.get_by_role("textbox").fill(str(mine))
    person.button("settings.choose", person.dialog).click()
    expect(person.page.get_by_text(re.compile("› Mes lettres$"))).to_be_visible()
    person.visit("")
    letter(person, "Bonjour.")
    person.save_copy()
    [file] = mine.iterdir()
    person.see(person.t("canvas.savedIn", file=file.name, folder="Mes lettres"))
    assert words_of(file).strip() == "Bonjour."


def test_a_copy_with_its_changes_marked(person: Person, cocoon: Cocoon) -> None:
    person.open_file(ROOT / LETTERS[person.locale])
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    review = person.page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    person.button("canvas.acceptAll", review).or_(person.button("canvas.accept", review)).first.click()
    expect(review).to_have_count(0)
    ask = person.page.get_by_test_id("cv-ask-copy")
    for marked in (True, False):
        more(person, "canvas.saveCopyAs")
        ask.get_by_role("switch", name=person.t("canvas.marked")).set_checked(marked, force=True)
        quiet(person)
        person.button("canvas.saveCopy", ask).click()
        person.see(re.compile(re.escape(person.t("canvas.savedAs", file=""))), timeout=LONG)
        inside = zipfile.ZipFile(cocoon.saved(".docx")).read("word/document.xml").decode()
        assert ("<w:ins " in inside) is marked and ("<w:del " in inside) is marked


KINDS = {
    "Letter": ["docx", "txt", "md"],
    "Sheet": ["xlsx", "csv"],
    "Slides": ["pptx"],
    "Email": ["eml"],
}


def read(kind: str, raw: bytes) -> str:
    if kind == "docx":
        return "\n".join(one.text for one in docx.Document(io.BytesIO(raw)).paragraphs)
    if kind == "xlsx":
        return str(openpyxl.load_workbook(io.BytesIO(raw)).worksheets[0]["A1"].value)
    if kind == "pptx":
        return "\n".join(shape.text_frame.text for slide in pptx.Presentation(io.BytesIO(raw)).slides for shape in slide.shapes if shape.has_text_frame)
    if kind == "eml":
        return email.message_from_bytes(raw, policy=email.policy.default).get_body(("plain",)).get_content()
    return raw.decode("utf-8-sig")


def write(person: Person, kind: str, words: str) -> None:
    page = person.page
    if kind == "Sheet":
        page.get_by_role("grid").get_by_role("gridcell", name=re.compile(r"^A1(\W|$)")).first.click()
        page.keyboard.type(words)
        page.keyboard.press("Enter")
        return
    if kind == "Slides":
        person.button("slides.add", person.work).first.click()
        page.get_by_role("textbox", name=person.t("slides.title"), exact=True).click()
        page.keyboard.type(words)
        page.keyboard.press("Tab")
        return
    person.work.locator("[contenteditable='true']").last.click()
    page.keyboard.type(words)


@pytest.mark.parametrize("kind", KINDS)
def test_each_format_holds_the_words(person: Person, kind: str) -> None:
    """« Export » of each kind of work: every line of the menu but the PDF, which prints here."""
    page = person.page
    words = "Un été à Montréal"
    person.begin_work(kind)
    write(person, kind, words)
    for way in KINDS[kind]:
        page.get_by_test_id("cv-more").click()
        with page.expect_download() as got:
            page.get_by_role("menuitem", name=person.t(f"canvas.x_{way}"), exact=True).click()
        file = got.value
        assert file.suggested_filename.endswith(f".{way}"), file.suggested_filename
        assert words in read(way, pathlib.Path(file.path()).read_bytes())


def test_a_long_save_is_told(person: Person) -> None:
    letter(person, "Un mot.")
    page = person.page
    held: list = []
    page.route("**/save", held.append)
    page.get_by_test_id("cv-save").click()
    second = page.locator(".cv-name-second")
    expect(second).to_have_text(person.t("canvas.saving"))
    expect(page.locator(".cv-top-acts [role=status]").filter(has_text=person.t("canvas.saving"))).to_have_count(1)
    held[0].continue_()
    expect(page.locator(".ct-toast")).to_be_visible(timeout=LONG)
    expect(second.filter(has_text=person.t("canvas.saving"))).to_have_count(0)


def test_print_asks_the_browser(person: Person) -> None:
    letter(person, "Bonjour.")
    person.page.evaluate("() => { window.printed = 0; window.print = () => { window.printed += 1 }; }")
    more(person, "canvas.print")
    person.until("() => window.printed === 1")


def test_an_older_version_comes_back(person: Person) -> None:
    page = person.page
    letter(person, "Premier jet.")
    person.save_copy()
    quiet(person)
    paper(person).click()
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.type("Tout autre chose.")
    more(person, "canvas.history")
    panel = page.get_by_role("list", name=person.t("canvas.history"))
    rows = panel.get_by_role("listitem")
    expect(rows).not_to_have_count(0)

    person.button("canvas.restore", rows.first).click()
    expect(paper(person)).to_have_text("Premier jet.")
    person.button("canvas.undo", page.locator(".ct-toast")).click()
    expect(paper(person)).to_have_text("Tout autre chose.")


def test_closed_only_when_one_says_so(person: Person) -> None:
    letter(person, "Pas encore dans un fichier.")
    more(person, "canvas.close")
    expect(person.dialog).to_contain_text(person.t("canvas.closeAsk"))
    person.button("canvas.keepOpen", person.dialog).click()
    expect(person.dialog).to_have_count(0)
    expect(paper(person)).to_contain_text("Pas encore dans un fichier.")


def test_a_file_changed_elsewhere_is_opened_again(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    letter(person, "Version une.")
    person.save_copy()
    file = cocoon.saved(".docx")
    other = docx.Document(str(file))
    other.add_paragraph("Écrit ailleurs.")
    other.save(str(file))
    theirs = file.read_bytes()
    quiet(person)
    paper(person).click()
    page.keyboard.type("Ici. ")
    person.link_is_cut = True
    person.work.get_by_role("button", name=person.t("canvas.save"), exact=True).first.click()
    person.button("canvas.openAgain", page.get_by_test_id("cv-ask-stale")).click()
    expect(person.work.get_by_text("Écrit ailleurs.").first).to_be_visible(timeout=LONG)
    assert file.read_bytes() == theirs


def test_a_disk_that_refuses_is_told_until_it_takes_the_work(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    letter(person, "Déjà gardé.")
    page.wait_for_timeout(1500)
    told = page.get_by_test_id("cv-unwritten")
    expect(told).to_have_count(0)
    folder = cocoon.folder / "data" / "vault" / "docs"
    folder.chmod(0o500)
    try:
        page.keyboard.type(" Pas encore.")
        expect(told).to_contain_text(person.t("canvas.unwritten"), timeout=LONG)
        expect(told).to_have_role("alert")
        # One goes on writing, and a reload loses nothing.
        paper(person).click()
        page.keyboard.press("End")
        page.keyboard.type(" Ni ceci.")
        page.wait_for_timeout(1500)
        page.reload()
        expect(paper(person)).to_have_text("Déjà gardé. Pas encore. Ni ceci.", timeout=LONG)
        expect(told).to_be_visible()
    finally:
        folder.chmod(0o700)
    # Tried again every five seconds: nothing to press.
    expect(told).to_have_count(0, timeout=LONG)
    cocoon.stop()
    person.link_is_cut = True
    page.goto("about:blank")
    person.open(cocoon.start())
    person.page.get_by_test_id("conversation").first.get_by_role("link").click()
    expect(paper(person)).to_have_text("Déjà gardé. Pas encore. Ni ceci.", timeout=LONG)
