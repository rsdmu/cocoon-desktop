"""What a person could lose: a conversation deleted, a proposal refused, a file written over."""

from __future__ import annotations

import re

import docx
from playwright.sync_api import Locator, expect

from .journey_layout import look
from .journey_start import advanced
from .journey_text import LETTERS, paper, words_of
from .person import LONG, Person
from .server import ROOT, Cocoon


def held(person: Person, dialog: Locator, name: str, again: str) -> None:
    """One press only says how; held, it deletes."""
    button = dialog.get_by_role("button", name=re.compile(f"^({re.escape(name)}|{re.escape(again)})"))
    button.click()
    person.page.wait_for_timeout(1500)
    expect(button).to_have_accessible_name(re.compile(f"^{re.escape(again)}"))
    # Going away takes the first press back.
    person.page.mouse.move(2, 2)
    expect(button).to_have_accessible_name(re.compile(f"^{re.escape(name)}"))
    person.hold(button)


def test_delete_from_the_conversation(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    person.ask(person.pick("Write a letter to residents about the library", "Rédigez une lettre aux résidents sur la bibliothèque"))
    person.answered()
    person.save_copy()
    saved = cocoon.saved(".docx")
    address = page.url
    more = lambda: person.button("canvas.more", person.work).first.click()  # noqa: E731
    more()
    page.get_by_role("menuitem", name=person.t("chat.remove"), exact=True).click()
    person.button("chat.keep", person.dialog).click()
    expect(person.dialog).to_have_count(0)
    expect(paper(person)).to_be_visible()
    more()
    page.get_by_role("menuitem", name=person.t("chat.remove"), exact=True).click()
    held(person, person.dialog, person.t("chat.removeYes"), person.t("chat.removeAgain"))
    expect(page.get_by_role("heading", name=person.t("home.title"))).to_be_visible(timeout=LONG)
    expect(page.get_by_test_id("conversation")).to_have_count(0)
    assert saved.exists(), "The saved file went with the conversation"
    # Its address opens nothing any more, today or after a reload.
    person.link_is_cut = True
    page.goto(address)
    page.reload()
    person.see(person.t("shell.goneTitle"), timeout=LONG)


def test_delete_from_home(person: Person) -> None:
    page = person.page
    for kind in ("Letter", "Email"):
        person.begin_work(kind)
        expect(person.composer).to_be_visible()
        person.visit("")
    rows = page.get_by_test_id("conversation")
    expect(rows).to_have_count(2)
    # The latest is first: the email.
    gone, stays = (rows.nth(index).get_by_role("link").get_attribute("href") for index in (0, 1))

    def ask() -> None:
        rows.first.hover()
        rows.first.get_by_role("button").last.click()
        page.get_by_role("menuitem", name=person.t("home.delete"), exact=True).click()

    foot = page.get_by_test_id("delete-ask")
    ask()
    # The question is at the foot, and its row is the one marked in the list.
    expect(foot).to_be_focused()
    expect(rows.first).to_have_class(re.compile("hm-leaving"))
    assert not (troubles := look(person, "delete")), "\n".join(troubles)
    page.keyboard.press("Escape")
    expect(foot).to_have_count(0)
    ask()
    person.button("home.keep", foot).click()
    expect(rows).to_have_count(2)
    ask()
    held(person, foot, person.t("home.deleteHold"), person.t("home.deleteAgain"))
    expect(rows).to_have_count(1)
    expect(rows.first.get_by_role("link")).to_be_focused()
    page.reload()
    expect(rows).to_have_count(1)
    assert gone != stays and rows.first.get_by_role("link").get_attribute("href") == stays


def test_search_from_the_bar_and_words_that_follow(person: Person) -> None:
    """Home: the file one opens takes the words already written, and is found again by its name."""
    page = person.page
    source = ROOT / LETTERS[person.locale]
    person.composer.fill("Raccourcir")
    person.open_file(source)
    expect(person.composer).to_have_value("Raccourcir")
    person.visit("")
    expect(person.composer).to_have_value("")
    person.begin_work("Email")
    person.visit("")
    rows = page.get_by_test_id("conversation")
    expect(rows).to_have_count(2)
    page.get_by_test_id("home-search").click()
    page.keyboard.type(source.stem[:8])
    expect(rows).to_have_count(1)
    page.keyboard.press("Escape")
    expect(rows).to_have_count(2)
    page.keyboard.press("Escape")
    expect(page.get_by_role("searchbox")).to_have_count(0)
    expect(page.get_by_test_id("home-search")).to_be_focused()


def test_refused_changes_leave_the_letter_as_it_was(person: Person, cocoon: Cocoon) -> None:
    source = ROOT / LETTERS[person.locale]
    person.open_file(source)
    before = paper(person).inner_text()
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    review = person.page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    expect(paper(person)).not_to_have_text(before, use_inner_text=True)
    many = person.work.locator(".cv-change").count()
    person.button("canvas.rejectAll", review).or_(person.button("canvas.reject", review)).first.click()
    expect(review).to_have_count(0)
    expect(paper(person)).to_have_text(before, use_inner_text=True)
    # Refused by mistake: they come back waiting, all of them, and are refused again.
    person.button("canvas.undo", person.page.locator(".ct-toast")).first.click()
    expect(review).to_be_visible()
    expect(person.work.locator(".cv-change")).to_have_count(many)
    person.button("canvas.rejectAll", review).or_(person.button("canvas.reject", review)).first.click()
    expect(review).to_have_count(0)
    person.page.reload()
    expect(paper(person)).to_have_text(before, use_inner_text=True)
    expect(review).to_have_count(0)
    person.save_copy()
    assert words_of(cocoon.saved(".docx")) == words_of(source)


def outputs(cocoon: Cocoon) -> list[str]:
    return sorted(path.name for path in (cocoon.folder / "data" / "outputs").rglob("*.docx") if path.is_file())


def test_save_again_writes_the_same_file(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    person.begin_work("Letter")
    paper(person).click()
    page.keyboard.type("Version une.")
    person.save_copy()
    file = cocoon.saved(".docx")
    expect(page.locator(".ct-toast")).to_have_count(0, timeout=LONG)
    paper(person).click()
    page.keyboard.press("End")
    page.keyboard.type(" Version deux.")
    person.save_copy()
    assert outputs(cocoon) == [file.name], "Saving again made another file"
    assert "Version une. Version deux." in words_of(file)

    # Someone else changed the file meanwhile: it is asked, and their words stay.
    other = docx.Document(str(file))
    other.add_paragraph("Écrit ailleurs.")
    other.save(str(file))
    theirs = file.read_bytes()
    expect(page.locator(".ct-toast")).to_have_count(0, timeout=LONG)
    paper(person).click()
    page.keyboard.press("End")
    page.keyboard.type(" Version trois.")
    person.link_is_cut = True
    person.work.get_by_role("button", name=person.t("canvas.save"), exact=True).first.click()
    asked = page.get_by_test_id("cv-ask-stale")
    expect(asked).to_be_visible(timeout=LONG)
    assert file.read_bytes() == theirs, "Written over before it was asked"
    person.button("canvas.saveCopy", asked).click()
    expect(asked).to_have_count(0, timeout=LONG)
    assert file.read_bytes() == theirs
    assert len(outputs(cocoon)) == 2 and "Version trois." in words_of(cocoon.saved(".docx"))


def test_the_copies_of_replaced_files_are_deleted(person: Person, cocoon: Cocoon) -> None:
    """Said with the room they take, only when there are some. The file itself stays."""
    page = person.page
    copies = page.get_by_text(person.t("settings.copies"), exact=True)
    advanced(person)
    expect(page.get_by_text(person.t("settings.deleteAll"), exact=True)).to_be_visible()
    expect(copies).to_have_count(0)
    person.visit("")
    person.begin_work("Letter")
    for words in ("Version une.", " Version deux."):
        paper(person).click()
        page.keyboard.press("End")
        page.keyboard.type(words)
        person.save_copy()
        expect(page.locator(".ct-toast")).to_have_count(0, timeout=LONG)
    file = cocoon.saved(".docx")
    written = file.read_bytes()
    person.visit("settings")
    expect(copies).to_be_visible(timeout=LONG)
    act = page.get_by_role("button", name=re.compile(re.escape(person.t("settings.copies"))))
    person.hold(act)
    expect(copies).to_have_count(0, timeout=LONG)
    assert file.read_bytes() == written
    page.reload()
    advanced(person)
    expect(page.get_by_text(person.t("settings.deleteAll"), exact=True)).to_be_visible()
    expect(copies).to_have_count(0)
