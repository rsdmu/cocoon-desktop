"""A letter: asked for, shortened, written by hand while an answer comes, saved."""

from __future__ import annotations

import re

import docx
from playwright.sync_api import Locator, expect

from .person import LONG, Person
from .server import ROOT, Cocoon

LETTERS = {"en": "examples/en/library-renovation-letter.docx", "fr": "examples/fr/avis-bibliotheque.docx"}


def paper(person: Person) -> Locator:
    return person.work.locator("[contenteditable='true']").first


def words_of(path) -> str:
    return "\n".join(paragraph.text for paragraph in docx.Document(str(path)).paragraphs)


def test_ask_for_a_letter(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    person.ask(person.pick("Write a letter to residents about the library", "Rédigez une lettre aux résidents sur la bibliothèque"))
    expect(paper(person)).to_be_visible(timeout=LONG)
    person.answered()
    # The conversation stands at the right of the work.
    work, talk = paper(person).bounding_box(), person.composer.bounding_box()
    assert work and talk and talk["x"] >= work["x"] + work["width"]
    # What was done is told, step by step.
    person.talk.get_by_text(re.compile("^(I wrote|J’ai (écrit|rédigé))")).last.hover()
    person.button("chat.stepsDone", person.talk).last.click()
    expect(person.talk.get_by_role("list", name=person.t("chat.stepsDone")).get_by_role("listitem").first).to_be_visible()
    shown = paper(person).inner_text().strip()
    assert len(shown.split()) > 10
    person.save_copy()
    saved = words_of(cocoon.saved(".docx"))
    first = next(line.strip() for line in shown.splitlines() if len(line.split()) > 3)
    assert first in saved


def test_words_stream(person: Person) -> None:
    """The answer grows before it ends."""
    page = person.page
    page.evaluate(
        """() => { window.lengths = new Set();
        new MutationObserver(() => {
          const thread = document.querySelector('.sh-chat');
          if (thread) window.lengths.add(thread.innerText.length);
        }).observe(document.body, { subtree: true, childList: true, characterData: true }); }"""
    )
    person.ask(person.pick("How do I write a clear notice?", "Comment écrire un avis clair ?"))
    person.answered()
    assert page.evaluate("window.lengths.size") > 3


def test_shorten_accept_reject_undo(person: Person, cocoon: Cocoon) -> None:
    source = ROOT / LETTERS[person.locale]
    before = source.read_bytes()
    person.open_file(source)
    person.ask(person.pick("Shorten this letter", "Raccourcissez cette lettre"))
    review = person.page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    original = words_of(source)
    expect(review).to_contain_text(re.compile(r"\d"))
    person.button("canvas.accept", review).click()
    expect(person.talk.get_by_text(re.compile("1 (accepted|acceptée)"))).to_be_visible()
    while person.button("canvas.reject", review).count():
        left = review.inner_text()
        person.button("canvas.reject", review).click()
        expect(review.filter(has_text=left)).to_have_count(0)
    accepted = paper(person).inner_text()
    person.button("canvas.undo", person.work).first.click()
    expect(paper(person)).not_to_have_text(accepted, use_inner_text=True)
    person.button("canvas.redo", person.work).first.click()
    person.save_copy()
    saved = words_of(cocoon.saved(".docx"))
    assert saved != original, "The accepted change is not in the file"
    assert original.splitlines()[0] in saved
    assert source.read_bytes() == before, "The original was touched"


def test_accept_all_is_one_undo(person: Person) -> None:
    """Two requests leave two sets of proposals: they are accepted in one act, and taken back in one."""
    person.open_file(ROOT / LETTERS[person.locale])
    review = person.page.get_by_role("toolbar", name=person.t("canvas.review"))
    first = paper(person).inner_text()
    person.ask(person.pick("Shorten this letter", "Raccourcissez cette lettre"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    one = review.inner_text()
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    expect(review).not_to_have_text(one, use_inner_text=True, timeout=LONG)
    person.answered()
    waiting = paper(person).inner_text()
    count = review.inner_text()
    person.button("canvas.acceptAll", review).click()
    expect(review).to_have_count(0)
    accepted = paper(person).inner_text()
    assert accepted not in (first, waiting)
    assert person.pick("Ask Cocoon again", "Redemandez à Cocoon") not in accepted
    undo, redo = (person.button(f"canvas.{one}", person.work).first for one in ("undo", "redo"))
    undo.click()
    expect(review).to_have_text(count, use_inner_text=True)
    expect(paper(person)).to_have_text(waiting, use_inner_text=True)
    expect(undo).to_be_disabled()
    redo.click()
    expect(review).to_have_count(0)
    expect(paper(person)).to_have_text(accepted, use_inner_text=True)


def test_write_by_hand_while_an_answer_comes(person: Person) -> None:
    page = person.page
    person.begin_work("Letter")
    text = paper(person)
    text.click()
    person.composer.fill(person.pick("How do I write a clear notice?", "Comment écrire un avis clair ?"))
    person.button("composer.send").click()
    text.click()
    line = "L’été, le garçon a mangé où ? À Québec, près du « café », cœur léger."
    page.keyboard.type(line, delay=12)
    person.answered()
    page.keyboard.type(" Fin.")
    expect(text).to_contain_text(line + " Fin.")
    # Kept once it is said to be kept: the page may go.
    page.wait_for_timeout(1200)
    page.reload()
    expect(paper(person)).to_contain_text(line + " Fin.", timeout=LONG)
