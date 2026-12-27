"""Find and replace: in a letter, a sheet, slides, an email. One, all of them, and undone at once."""

from __future__ import annotations

import re

from playwright.sync_api import Locator, expect

from .journey_sheet import chosen, content, fill, go
from .journey_slides import act, begin, order, thumbs
from .person import LONG, Person
from .server import Cocoon


def bar(person: Person) -> Locator:
    return person.work.get_by_role("search", name=person.t("source.find"), exact=True)


def look_for(person: Person, words: str) -> Locator:
    """From the keyboard, wherever one is; the words asked before are written over."""
    person.page.keyboard.press("ControlOrMeta+f")
    field = bar(person).get_by_role("searchbox")
    expect(field).to_be_focused()
    person.page.keyboard.type(words)
    expect(field).to_have_value(words)
    return field


def stands(person: Person, at: int, count: int) -> None:
    expect(bar(person).locator(".cv-src-count")).to_have_text(person.t("source.match", at=at, count=count))


def by(person: Person, words: str) -> None:
    bar(person).get_by_role("textbox", name=person.t("find.by"), exact=True).fill(words)


def marked(person: Person, name: str) -> list[str]:
    return person.page.evaluate("(name) => [...(CSS.highlights?.get(name) ?? [])].map((r) => r.startContainer.nodeValue.slice(r.startOffset, r.endOffset))", name)


def test_find_and_replace_in_a_letter(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    person.begin_work("Letter")
    person.write("The tenant pays. Tenant and owner agree.")
    page.keyboard.press("Enter")
    page.keyboard.type("Signed by the tenant.")
    paper = person.work.locator("[contenteditable='true']").first
    look_for(person, "tenant")
    stands(person, 1, 3)
    if page.evaluate("'highlights' in CSS"):
        # The search may have run between two keys: its marks are those of the whole word a moment later.
        person.until("() => { const [one] = CSS.highlights.get('cv-found-now') ?? []; return one?.endOffset - one?.startOffset === 6; }")
        assert marked(person, "cv-found-now") == ["tenant"] and len(marked(person, "cv-found")) == 2
    page.keyboard.press("Enter")
    stands(person, 2, 3)
    page.keyboard.press("Shift+Enter")
    stands(person, 1, 3)
    by(person, "renter")
    person.button("find.one", bar(person)).click()
    expect(paper).to_contain_text("The renter pays. Tenant and owner agree.")
    # On to the next: it is now the first of the two that are left.
    stands(person, 1, 2)
    person.button("find.all", bar(person)).click()
    expect(paper).to_contain_text("The renter pays. Renter and owner agree.")
    expect(paper).to_contain_text("Signed by the renter.")
    expect(bar(person).locator(".cv-src-count")).to_have_text(person.t("source.noMatch"))
    # All of them in one step.
    person.button("find.undo", page.get_by_role("status").filter(has_text=person.t("find.done", n=2))).or_(page.locator(".ct-toast").get_by_role("button", name=person.t("find.undo"), exact=True)).first.click()
    expect(paper).to_contain_text("The renter pays. Tenant and owner agree.")
    stands(person, 1, 2)
    # Closed, the words found are selected: one writes over them.
    page.keyboard.press("ControlOrMeta+f")
    page.keyboard.press("Enter")
    stands(person, 2, 2)
    person.button("source.findClose", bar(person)).click()
    expect(bar(person)).to_have_count(0)
    page.keyboard.type("lessee")
    expect(paper).to_contain_text("Signed by the lessee.")


def test_the_undo_of_replace_all_takes_back_that_only(person: Person) -> None:
    page = person.page
    person.begin_work("Letter")
    person.write("The tenant pays the tenant.")
    paper = person.work.locator("[contenteditable='true']").first
    undo = page.locator(".ct-toast").get_by_role("button", name=person.t("find.undo"), exact=True)
    look_for(person, "tenant")
    stands(person, 1, 2)
    by(person, "renter")
    person.button("find.all", bar(person)).click()
    expect(undo).to_be_visible()
    # Something else is written: it is the last step now, and the word that would take it back is gone.
    paper.click()
    page.keyboard.press("ControlOrMeta+End")
    page.keyboard.type(" Thanks.")
    expect(undo).to_have_count(0)
    expect(paper).to_contain_text("The renter pays the renter. Thanks.")


def test_replace_leaves_what_is_calculated(person: Person) -> None:
    fill(person, "Rent 40", "Heat 2", "Sum =B1")
    look_for(person, "40")
    stands(person, 1, 2)
    by(person, "50")
    person.button("source.findAfter", bar(person)).click()
    stands(person, 2, 2)
    person.see(person.t("find.calculated"), bar(person))
    expect(person.button("find.one", bar(person))).to_have_attribute("aria-disabled", "true")
    chosen(person, "B3")
    person.button("find.all", bar(person)).click()
    person.see(person.t("find.leftOne", done=person.t("find.doneOne")))
    # Written in B1 only; what is calculated from it followed.
    stopped = bar(person).locator(".cv-src-count")
    expect(stopped).to_have_text(person.t("source.noMatch"))
    person.button("source.findClose", bar(person)).click()
    go(person, "B1")
    expect(content(person, "B1")).to_have_value("50")
    go(person, "B3")
    expect(content(person, "B3")).to_have_value("=B1")


def test_replace_in_slides(person: Person) -> None:
    begin(person, "Plan 2025", "Budget 2025", "Merci")
    look_for(person, "2025")
    stands(person, 1, 2)
    by(person, "2026")
    person.button("find.all", bar(person)).click()
    order(person, "Plan 2026", "Budget 2026", "Merci")
    # Closed on a slide, its words are selected there.
    look_for(person, "budget")
    stands(person, 1, 1)
    person.page.keyboard.press("ControlOrMeta+g")
    expect(thumbs(person).nth(1)).to_have_attribute("aria-current", "true")
    person.button("source.findClose", bar(person)).click()
    person.page.keyboard.type("Argent")
    order(person, "Plan 2026", "Argent 2026", "Merci")


def test_replace_in_the_chart_of_a_slide(person: Person) -> None:
    begin(person, "Plan 2025")
    act(person, 1, "layout_chart")
    data = person.work.get_by_role("region", name=person.t("slides.chartData"))
    label = data.get_by_role("textbox", name=person.t("slides.labelOf", n=1), exact=True)
    series = data.get_by_role("textbox", name=person.t("slides.seriesOf", n=1), exact=True)
    label.fill("Mars 2025")
    series.fill("Total 2025")
    look_for(person, "2025")
    stands(person, 1, 3)
    by(person, "2026")
    person.button("find.all", bar(person)).click()
    order(person, "Plan 2026")
    expect(label).to_have_value("Mars 2026")
    expect(series).to_have_value("Total 2026")


def test_replace_in_an_email(person: Person) -> None:
    page = person.page
    person.begin_work("Email")
    subject = person.work.get_by_role("textbox", name=person.t("email.subject"), exact=True)
    subject.fill("Mardi")
    body = person.work.locator("[contenteditable='true']").last
    body.click()
    page.keyboard.type("À mardi, Paul.")
    # From the menu too.
    person.work.get_by_test_id("cv-more").click()
    page.get_by_role("menuitem", name=re.compile(f"^{re.escape(person.t('find.menu'))}")).click()
    expect(bar(person).get_by_role("searchbox")).to_be_focused()
    page.keyboard.type("mardi")
    stands(person, 1, 2)
    by(person, "jeudi")
    person.button("find.all", bar(person)).click()
    expect(subject).to_have_value("Jeudi")
    expect(body).to_contain_text("À jeudi, Paul.")


def test_changes_are_decided_before_words_are_replaced(person: Person) -> None:
    page = person.page
    person.begin_work("Letter")
    person.write("We would like to thank you very much for your help with the garden this year.")
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    expect(review).to_be_visible(timeout=LONG)
    look_for(person, "e")
    by(person, "a")
    person.see(person.t("find.decide"), bar(person))
    expect(person.button("find.all", bar(person))).to_have_attribute("aria-disabled", "true")
