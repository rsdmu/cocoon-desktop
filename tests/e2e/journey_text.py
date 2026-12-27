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


def test_an_answer_becomes_a_change(person: Person, cocoon: Cocoon) -> None:
    """Said in doubt, it was only answered: one press makes it a change of the letter, with the same request."""
    page = person.page
    person.open_file(ROOT / LETTERS[person.locale])
    before = paper(person).inner_text()
    person.ask("Air out the first lines")
    person.answered()
    change = person.button("chat.changeIt", person.talk)
    expect(change).to_be_visible()
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_have_count(0)
    # The end alone is shown under a document; all of it, in the region of the requests.
    asked = person.talk.locator("[data-mine]")
    many = asked.count()
    change.focus()
    page.keyboard.press("Enter")
    page.keyboard.press("Enter")
    expect(change).to_have_count(0)
    person.answered()
    expect(asked).to_have_count(many)
    expect(review).to_be_visible(timeout=LONG)
    # It is proposed: refused, the letter is as it was.
    person.button("canvas.rejectAll", review).or_(person.button("canvas.reject", review)).first.click()
    expect(review).to_have_count(0)
    expect(paper(person)).to_have_text(before, use_inner_text=True)
    page.reload()
    expect(paper(person)).to_be_visible(timeout=LONG)
    expect(change).to_have_count(0)


def test_reject_all_is_taken_back(person: Person) -> None:
    page = person.page
    person.open_file(ROOT / LETTERS[person.locale])
    before = paper(person).inner_text()
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    waiting = person.work.locator(".cv-change")
    many = waiting.count()
    assert many > 1
    person.button("canvas.rejectAll", review).click()
    expect(review).to_have_count(0)
    expect(waiting).to_have_count(0)
    person.button("canvas.undo", page.locator(".ct-toast")).click()
    expect(review).to_be_visible(timeout=LONG)
    expect(waiting).to_have_count(many)
    person.button("canvas.rejectAll", review).click()
    expect(paper(person)).to_have_text(before, use_inner_text=True)


def test_a_poor_answer_is_one_press_from_another(person: Person) -> None:
    """Refused, asked again, put otherwise: without writing the request twice, nor looking for it."""
    person.open_file(ROOT / LETTERS[person.locale])
    asked = person.pick("Make this letter more formal", "Rendez cette lettre plus formelle")
    person.ask(asked)
    review = person.page.get_by_test_id("cv-review")
    expect(review).to_be_visible(timeout=LONG)
    again, other = person.button("chat.tryAgain", person.talk), person.button("chat.editRequest", person.talk)
    expect(again).to_have_count(0)
    person.button("canvas.rejectAll").click()
    expect(review).to_have_count(0)
    again.click()
    expect(review).to_be_visible(timeout=LONG)
    person.button("canvas.rejectAll").click()
    person.composer.fill("Gardez la date.")
    other.click()
    # What was being written stays.
    expect(person.composer).to_have_value(f"Gardez la date.\n{asked}")
    expect(person.composer).to_be_focused()
    # An answer in words has the same acts under it, where it stands.
    person.composer.fill("")
    person.ask(person.pick("What does this letter say?", "Que dit cette lettre?"))
    person.answered()
    for act in (person.button("chat.copy", person.talk), again, other):
        expect(act.last).to_be_visible()


def test_two_requests_in_a_row(person: Person) -> None:
    """The second is asked before the first has its yes: it is done on the text to come, and one yes gives both."""
    page = person.page
    formal = person.pick("We wish to inform you", "Nous tenons à vous informer")
    person.open_file(ROOT / LETTERS[person.locale])
    before = paper(person).inner_text()
    assert formal not in before
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    waiting = person.work.locator(".cv-change")
    many = waiting.count()
    # What one decides oneself holds: the first is refused, and does not come back.
    person.button("canvas.reject", review).click()
    expect(waiting).to_have_count(many - 1)
    # The words to decide never leave while one proposal takes the place of the other.
    review.evaluate(
        """(el) => { window.gone = 0;
        new MutationObserver(() => { if (!document.contains(el)) window.gone += 1; }).observe(document.body, { childList: true, subtree: true }); }"""
    )
    person.ask(person.pick("Make this letter shorter", "Rendez cette lettre plus courte"))
    with_them = person.pick("those that were waiting", "celles qui attendaient")
    expect(person.talk.locator("p", has_text=with_them)).to_be_visible(timeout=LONG)
    person.answered()
    assert page.evaluate("window.gone") == 0
    expect(page.locator(".ct-toast")).to_have_count(0)
    expect(person.talk.get_by_text(person.pick("rejected", "refusée"))).to_have_count(0)
    # « Undo that » takes back the second only: the first waits again, and what was refused stays refused.
    second = waiting.first.inner_text()
    person.ask(person.pick("Undo that", "Annule ça"))
    again = person.pick("waits for your yes again", "attend de nouveau votre accord")
    expect(person.talk.locator("p", has_text=again)).to_be_visible(timeout=LONG)
    person.answered()
    expect(waiting).to_have_count(many - 1)
    assert waiting.first.inner_text() != second
    assert page.evaluate("window.gone") == 0
    person.ask(person.pick("Make this letter shorter", "Rendez cette lettre plus courte"))
    expect(waiting.first).to_have_text(second, use_inner_text=True, timeout=LONG)
    person.answered()
    person.button("canvas.acceptAll", review).click()
    expect(review).to_have_count(0)
    after = paper(person).inner_text()
    assert formal in after
    # One undo takes back all that one yes gave: the proposal waits again, alone. Refused, the letter is as it was.
    person.button("canvas.undo", person.work).click()
    expect(waiting).to_have_count(many - 1)
    person.button("canvas.rejectAll", review).click()
    expect(review).to_have_count(0)
    expect(paper(person)).to_have_text(before, use_inner_text=True)
    page.reload()
    expect(paper(person)).to_be_visible(timeout=LONG)
    expect(review).to_have_count(0)


def test_a_double_press_decides_once(person: Person) -> None:
    """The next change takes the place of the one decided: the second press of a double one is not for it."""
    person.open_file(ROOT / LETTERS[person.locale])
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    review = person.page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    waiting = person.work.locator(".cv-change")
    many = waiting.count()
    assert many > 3
    for done, (key, pause) in enumerate((("canvas.accept", 60), ("canvas.reject", 300)), 1):
        word = person.button(key, review)
        word.click()
        person.page.wait_for_timeout(pause)
        word.click()
        person.page.wait_for_timeout(1200)
        expect(waiting).to_have_count(many - done)
    # After a moment, a press is for the next one.
    person.button("canvas.accept", review).click()
    expect(waiting).to_have_count(many - 3)


def test_ask_for_a_letter(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    person.ask(person.pick("Write a letter to residents about the library", "Rédigez une lettre aux résidents sur la bibliothèque"))
    expect(paper(person)).to_be_visible(timeout=LONG)
    person.answered()
    # One page: the next request is written under the letter, inside its column.
    work, line = paper(person).bounding_box(), person.composer.bounding_box()
    assert work and line and line["y"] >= work["y"] + work["height"]
    assert line["x"] >= work["x"] and line["x"] + line["width"] <= work["x"] + work["width"]
    # What was asked is one press away, and what was done is told, step by step.
    asked = person.talk.get_by_text(re.compile("^(Write a letter to residents|Rédigez une lettre aux résidents)")).last
    expect(asked).to_be_hidden()
    person.button("canvas.earlier", person.work).click()
    expect(asked).to_be_visible()
    person.talk.get_by_text(re.compile("^(I wrote|J’ai (écrit|rédigé))")).last.hover()
    person.button("chat.stepsDone", person.talk).last.click()
    expect(person.talk.get_by_role("list", name=person.t("chat.stepsDone")).get_by_role("listitem").first).to_be_visible()
    person.button("canvas.earlier", person.work).click()
    expect(asked).to_be_hidden()
    shown = paper(person).inner_text().strip()
    assert len(shown.split()) > 10
    person.save_copy()
    saved = words_of(cocoon.saved(".docx"))
    first = next(line.strip() for line in shown.splitlines() if len(line.split()) > 3)
    assert first in saved


def test_words_stream(person: Person) -> None:
    """The answer grows before it ends."""
    page = person.page
    # One look at the words while the answer is still being written: a slow machine draws fewer of them.
    page.evaluate(
        """() => { window.early = 0;
        new MutationObserver(() => {
          const words = document.querySelector("[data-status='streaming'] .ch-md")?.textContent.trim();
          if (words && !window.early) window.early = words.length;
        }).observe(document.body, { subtree: true, childList: true, characterData: true }); }"""
    )
    person.ask(person.pick("How do I write a clear notice?", "Comment écrire un avis clair ?"))
    person.answered()
    whole = len(person.talk.locator("[data-status='done'] .ch-md").last.text_content().strip())
    assert 0 < page.evaluate("window.early") < whole


def test_shorten_accept_reject_undo(person: Person, cocoon: Cocoon) -> None:
    source = ROOT / LETTERS[person.locale]
    before = source.read_bytes()
    person.open_file(source)
    # Every word the foot ever says is kept, however short its stay.
    person.page.evaluate("""() => { window.said = new Set(); new MutationObserver(() =>
      document.querySelectorAll('.cv-review-one button').forEach(one => window.said.add(one.textContent)))
      .observe(document.body, { subtree: true, childList: true, characterData: true }); }""")
    person.ask(person.pick("Shorten this letter", "Raccourcissez cette lettre"))
    review = person.page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    original = words_of(source)
    changes = person.work.locator(".cv-change")
    left = changes.count()
    assert left
    person.page.wait_for_timeout(700)
    # The change came in sight: the words that decide came with it.
    assert person.t("canvas.showChange") not in person.page.evaluate("[...window.said].join()")
    person.button("canvas.accept", review).click()
    expect(changes).to_have_count(left - 1)
    for still in range(left - 1, 0, -1):
        person.button("canvas.reject", review).click()
        expect(changes).to_have_count(still - 1)
    expect(review).to_have_count(0)
    accepted = paper(person).inner_text()
    person.button("canvas.undo", person.work).first.click()
    expect(paper(person)).not_to_have_text(accepted, use_inner_text=True)
    person.button("canvas.redo", person.work).first.click()
    person.save_copy()
    saved = words_of(cocoon.saved(".docx"))
    assert saved != original, "The accepted change is not in the file"
    assert original.splitlines()[0] in saved
    assert source.read_bytes() == before, "The original was touched"


def test_press_a_change_to_decide_on_it(person: Person) -> None:
    person.open_file(ROOT / LETTERS[person.locale])
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    review = person.page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    changes = person.work.locator(".cv-change")
    many = changes.count()
    assert many > 1
    expect(changes.first).to_have_attribute("aria-current", "true")
    # The one that is pressed is the one that is marked, and the one the words decide on.
    changes.nth(1).click()
    expect(person.work.locator(".cv-change[aria-current]")).to_have_count(1)
    expect(changes.nth(1)).to_have_attribute("aria-current", "true")
    expect(review).to_contain_text(re.compile(rf"2 / {many}"))
    first = changes.first.inner_text()
    person.button("canvas.reject", review).click()
    expect(changes).to_have_count(many - 1)
    expect(changes.first).to_have_text(first, use_inner_text=True)


def test_a_change_that_comes_while_one_writes(person: Person) -> None:
    """The page stays where one writes, and nothing up there is decided before it is seen."""
    page = person.page
    person.begin_work("Letter")
    text = paper(person)
    text.click()
    for number in range(40):
        page.keyboard.type(f"Paragraphe {number} de la lettre, assez long pour changer.")
        page.keyboard.press("Enter")
    person.composer.fill(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    person.button("composer.send").click()
    last = person.work.locator(".cv-b").last
    last.click()
    page.keyboard.type("Fin")
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    person.answered()
    changes = person.work.locator(".cv-change")
    show = person.button("canvas.showChange", review)
    expect(show).to_be_visible()
    expect(person.button("canvas.accept", review)).to_have_count(0)
    waiting = changes.count()
    show.click()
    expect(person.work.locator(".cv-change[aria-current]")).to_be_in_viewport()
    person.button("canvas.accept", review).click()
    expect(changes).to_have_count(waiting - 1)
    expect(text).to_contain_text("Fin")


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
