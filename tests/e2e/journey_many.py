"""Several works in one conversation, and the changes that wait on them."""

from __future__ import annotations

import re

import pytest
from playwright.sync_api import expect

from .journey_save import more
from .person import LINE_END, LONG, Person
from .server import ROOT, Cocoon

LETTERS = {"en": "examples/en/library-renovation-letter.docx", "fr": "examples/fr/avis-bibliotheque.docx"}


def new_or_open(person: Person) -> None:
    person.page.get_by_test_id("cv-more").click()
    person.page.get_by_role("menuitem", name=person.t("canvas.newOrOpen"), exact=True).click()


def test_other_works_beside_the_first(person: Person) -> None:
    """Each is started or opened here, and the first is found again as it was."""
    page = person.page
    person.begin_work("Letter")
    address = page.url
    person.write("La bibliothèque ouvre lundi.")
    seen = {
        "text": person.work.locator("[contenteditable='true']"), "sheet": person.work.get_by_role("grid"),
        "slides": person.work.get_by_role("region", name=person.t("slides.emptyTitle"), exact=True),
        "email": person.work.get_by_role("textbox", name=person.t("email.subject"), exact=True),
    }
    for kind in ("sheet", "slides", "email", "text"):
        new_or_open(person)
        page.get_by_test_id(f"cv-new-{kind}").click()
        expect(page.get_by_role("dialog")).to_have_count(0)
        expect(seen[kind].first).to_be_visible(timeout=LONG)
        expect(person.work.get_by_text("La bibliothèque ouvre lundi.")).to_have_count(0)
    new_or_open(person)
    person.dialog.locator("input[type='file']").set_input_files(ROOT / LETTERS[person.locale])
    expect(person.work.locator("[data-bid]").nth(2)).to_be_visible(timeout=LONG)
    assert page.url == address, "It is the same conversation"

    page.get_by_test_id("cv-works").click()
    works = page.get_by_role("menu", name=person.t("canvas.works")).locator("[role^='menuitem']")
    expect(works).to_have_count(6)
    works.first.click()
    expect(person.work.get_by_text("La bibliothèque ouvre lundi.")).to_be_visible()
    person.button("canvas.back", person.work).click()
    expect(page.get_by_role("heading", name=person.t("home.title"))).to_be_visible()


def test_saved_again_over_its_own_copy(person: Person, cocoon: Cocoon) -> None:
    import docx

    person.begin_work("Letter")
    paper = person.work.locator("[contenteditable='true']").first
    person.write("Première version")
    person.save_copy()
    file = cocoon.saved(".docx")
    paper.press(LINE_END)
    person.page.keyboard.type(" puis la seconde")
    person.button("canvas.save", person.work).click()
    for _ in range(80):
        if "la seconde" in docx.Document(str(file)).paragraphs[0].text:
            break
        person.page.wait_for_timeout(100)
    assert docx.Document(str(file)).paragraphs[0].text == "Première version puis la seconde"
    assert len(list(file.parent.glob("*.docx"))) == 1


def test_the_versions_are_read_again(person: Person) -> None:
    page = person.page
    person.begin_work("Letter")
    person.write("Bonjour")
    person.link_is_cut = True
    where = re.compile(r"/api/docs/[^/]+/history")
    page.route(where, lambda route: route.fulfill(status=500, json={"error": {}}))
    more(person, "canvas.history")
    person.see(person.t("canvas.historyFailed"))
    page.unroute(where)
    person.button("canvas.retry").click()
    versions = page.get_by_role("list", name=person.t("canvas.history"))
    expect(versions.get_by_role("listitem").first).to_be_visible()
    panel = page.locator(".cv-history")
    panel.get_by_role("button", name=re.compile(f"^{person.pick('Close', 'Fermer')}")).click()
    expect(panel).to_have_count(0)


def test_from_one_change_to_another(person: Person) -> None:
    """« Previous » and « Next » go round."""
    page = person.page
    person.open_file(ROOT / LETTERS[person.locale])
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    many = person.work.locator(".cv-change").count()
    assert many > 1
    expect(review).to_contain_text(f"1 / {many}")
    person.button("canvas.previous", review).click()
    expect(review).to_contain_text(f"{many} / {many}")
    expect(person.work.locator(".cv-change").last).to_have_attribute("aria-current", "true")
    person.button("canvas.next", review).click()
    expect(review).to_contain_text(f"1 / {many}")


@pytest.mark.parametrize("way", ["read", "dismissed"])
def test_a_proposal_whose_words_were_changed(person: Person, way: str) -> None:
    """One writes in the paragraph that was to change: one's own words stay, the proposal is read or put away."""
    page = person.page
    person.begin_work("Letter")
    paper = person.work.locator("[contenteditable='true']").first
    paper.click()
    page.keyboard.type("La bibliothèque de la ville sera fermée lundi matin à cause des travaux de la grande salle.")
    person.composer.fill(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    person.button("composer.send").click()
    person.work.locator(".cv-b").last.click()
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    page.keyboard.press(LINE_END)
    page.keyboard.type(" Merci")
    stale = person.work.get_by_role("group", name=person.t("text.stale"), exact=True)
    expect(stale).to_be_visible(timeout=LONG)
    expect(review).to_have_count(0)
    if way == "read":
        person.button("text.staleShow", stale).click()
        late = stale.locator(".cv-late")
        expect(late).to_be_visible()
        # Not in the green of what comes: these words will not.
        expect(stale.locator("ins")).to_have_count(0)
        person.button("text.staleHide", stale).click()
        expect(late).to_have_count(0)
    else:
        person.button("text.dismiss", stale).click()
        expect(stale).to_have_count(0)
    expect(paper).to_contain_text("grande salle. Merci")


def test_the_text_that_was_there(person: Person) -> None:
    """Too much changes to be read word by word: the new text alone, the old one when it is asked."""
    # In both languages of Cocoon the English letter: it holds a paragraph written whole anew.
    person.open_file(ROOT / LETTERS["en"])
    person.ask("Make this letter more formal")
    show = person.button("text.oldShow", person.work)
    expect(show).to_be_visible(timeout=LONG)
    person.answered()
    change = person.work.locator(".cv-change").filter(has=person.page.locator(".cv-p-more"))
    expect(change.locator("ins")).to_be_visible()
    expect(change.locator("del")).to_have_count(0)
    show.click()
    expect(change.locator("del")).to_be_visible()
    assert change.locator("del").inner_text() != change.locator("ins").inner_text()
    person.button("text.oldHide", change).click()
    expect(change.locator("del")).to_have_count(0)


def test_redo_when_the_bar_is_narrow(person: Person) -> None:
    """« Redo » has no room beside « Undo »: it is in the menu."""
    page = person.page
    person.begin_work("Letter")
    paper = person.work.locator("[contenteditable='true']").first
    paper.click()
    page.keyboard.type("Bonjour")
    page.set_viewport_size({"width": 390, "height": 780})
    person.button("canvas.undo", person.work).click()
    expect(paper).not_to_contain_text("Bonjour")
    expect(person.button("canvas.redo", person.work)).to_have_count(0)
    more(person, "canvas.redo")
    expect(paper).to_contain_text("Bonjour")


def test_a_work_that_did_not_open(person: Person) -> None:
    page = person.page
    person.begin_work("Letter")
    person.write("Bonjour")
    person.button("canvas.undo", person.work).wait_for()
    page.wait_for_timeout(1500)
    person.link_is_cut = True
    where = re.compile(r"/api/docs/[^/?]+(\?|$)")
    page.route(where, lambda route: route.fulfill(status=500, json={"error": {}}))
    page.reload()
    expect(page.get_by_text(person.t("canvas.loadFailed"), exact=True)).to_be_visible(timeout=LONG)
    page.unroute(where)
    person.button("canvas.retry").click()
    expect(person.work.get_by_text("Bonjour")).to_be_visible(timeout=LONG)
