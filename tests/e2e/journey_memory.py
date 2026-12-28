"""What is remembered from one conversation to the next: said, read, corrected, taken back."""

from __future__ import annotations

import re

from playwright.sync_api import Locator, Route, expect

from .journey_home import ask_from_home, more
from .journey_links import let_phone_in
from .person import LONG, Person


def last_answer(person: Person) -> Locator:
    return person.talk.locator("li:not([data-mine])[data-message]").last


def open_memory(person: Person) -> None:
    person.visit("settings")
    person.page.get_by_role("main").get_by_role("link", name=re.compile(f"^{person.t('settings.memoryTitle')}")).click()
    expect(person.page.get_by_role("heading", level=1)).to_have_text(person.t("settings.memoryTitle"))


def test_what_is_remembered_is_read_changed_and_deleted(person: Person) -> None:
    page = person.page
    first = person.pick("the office closes at 4 pm", "le bureau ferme à 16 h")
    second = person.pick("my letters are one page", "mes lettres font une page")
    ask_from_home(person, person.pick(f"Remember that {first}.", f"Retiens que {first}."))
    expect(last_answer(person)).to_contain_text(person.t("chat.remembered", text=first), ignore_case=True)
    person.ask(person.pick(f"Remember that {second}.", f"Retiens que {second}."))
    person.answered()
    expect(last_answer(person)).to_contain_text(person.t("chat.remembered", text=second), ignore_case=True)

    def name(key: str, text: str) -> re.Pattern[str]:
        # Any space for a space: French holds « 16 h » together.
        return re.compile("^" + r"\s".join(map(re.escape, person.t(key, text=text).split())) + "$", re.IGNORECASE)

    open_memory(person)
    page.get_by_role("button", name=name("settings.memoryEdit", first)).click()
    field = page.get_by_role("textbox", name=person.t("settings.memoryText"))
    expect(field).to_be_focused()
    corrected = person.pick("The office closes at 3 pm", "Le bureau ferme à 15 h")
    field.fill(corrected)
    field.press("Enter")
    person.see(corrected)
    # Asked first, by the keyboard too: Escape keeps.
    drop = page.get_by_role("button", name=name("settings.memoryDelete", second))
    drop.press("Enter")
    expect(person.button("settings.cancel")).to_be_focused()
    page.keyboard.press("Escape")
    drop.click()
    # The first « Delete » is the one of the line, the last the one of everything.
    page.get_by_role("button", name=person.t("settings.delete"), exact=True).first.click()
    expect(drop).to_have_count(0)
    # Read again from what is kept, not from what the page still holds.
    page.reload()
    person.see(corrected, timeout=LONG)
    expect(drop).to_have_count(0)
    person.hold(page.get_by_role("button", name=re.compile(f"^{person.t('settings.delete')}")).last)
    person.see(person.t("settings.memoryNone"))
    page.reload()
    person.see(person.t("settings.memoryNone"), timeout=LONG)
    # For the phone too, or not; with the memory off there is nothing to choose.
    on_phone = page.get_by_role("switch", name=re.compile(f"^{person.t('settings.memoryPhone')}"))
    expect(on_phone).to_be_checked()
    on_phone.click(force=True)
    expect(page.locator(".st-saved")).to_have_text(person.t("settings.saved"))
    page.reload()
    expect(on_phone).not_to_be_checked(timeout=LONG)
    page.get_by_role("switch", name=re.compile(f"^{person.t('settings.memoryUse')}")).click(force=True)
    expect(page.locator(".st-saved")).to_have_text(person.t("settings.saved"))
    expect(on_phone).to_have_count(0)
    # Off, nothing offers to begin without it.
    person.visit("")
    person.button("composer.attach").click()
    expect(page.get_by_role("menuitem", name=person.t("home.openFile"))).to_be_visible()
    expect(page.get_by_role("menuitem", name=person.t("home.withoutMemory"))).to_have_count(0)


def test_what_is_remembered_is_taken_back(person: Person) -> None:
    fact = person.pick("the office closes at 4 pm", "le bureau ferme à 16 h")
    ask_from_home(person, person.pick(f"Remember that {fact}.", f"Retiens que {fact}."))
    person.button("chat.undo", last_answer(person)).click()
    expect(last_answer(person)).to_contain_text(person.t("chat.notRemembered"))
    person.page.reload()
    expect(last_answer(person)).to_contain_text(person.t("chat.notRemembered"), timeout=LONG)
    open_memory(person)
    person.see(person.t("settings.memoryNone"))


def test_a_lasting_wish_is_kept_after_a_yes(person: Person) -> None:
    wish = person.pick("Always sign “The night team”.", "Signe toujours « L’équipe de nuit ».")
    signed = person.pick("The night team", "L’équipe de nuit")
    ask_from_home(person, wish)
    person.button("chat.remember", last_answer(person)).click()
    expect(last_answer(person)).to_contain_text(signed)
    expect(person.button("chat.undo", last_answer(person))).to_be_visible()
    # It has its own place in the settings, and stands there as it was typed.
    person.visit("settings/writing")
    expect(person.page.get_by_role("textbox", name=person.t("settings.signature"), exact=True)).to_have_value(signed, timeout=LONG)


def test_what_is_forgotten_comes_back(person: Person) -> None:
    fact = person.pick("the gym opens at 6 am", "le gymnase ouvre à 6 h")
    ask_from_home(person, person.pick(f"Remember that {fact}.", f"Retiens que {fact}."))
    person.answered()
    person.ask(person.pick(f"Forget that {fact}.", f"Oublie que {fact}."))
    expect(last_answer(person)).to_contain_text(person.t("chat.forgotten", text=fact), ignore_case=True, timeout=LONG)
    person.button("chat.undo", last_answer(person)).click()
    expect(last_answer(person)).to_contain_text(person.t("chat.notForgotten"))
    person.page.reload()
    expect(last_answer(person)).to_contain_text(person.t("chat.notForgotten"), timeout=LONG)
    open_memory(person)
    person.see(re.compile(r"\s".join(map(re.escape, fact.split())), re.IGNORECASE))


def test_a_word_to_use_is_found_where_it_is_said_to_be(person: Person) -> None:
    ask_from_home(person, person.pick("Remember to always say “client”, not “customer”.", "Retiens de toujours dire « client », pas « acheteur »."))
    expect(last_answer(person)).to_contain_text(person.t("settings.writing"))
    person.visit("settings/writing")
    expect(person.page.get_by_role("textbox", name=person.t("settings.use"))).to_have_value("client", timeout=LONG)


def test_the_memory_serves_a_phone_or_not(person: Person, people) -> None:
    phone, _ = let_phone_in(person, people)
    fact = person.pick("the office closes at 4 pm", "le bureau ferme à 16 h")
    tell = person.pick(f"Remember that {fact}.", f"Retiens que {fact}.")
    phone.ask(tell)
    phone.answered()
    expect(last_answer(phone)).to_contain_text(phone.t("chat.remembered", text=fact), ignore_case=True)
    open_memory(person)
    person.see(re.compile(fact.replace(" ", r"\s"), re.IGNORECASE))
    phone.ask(phone.pick(f"Forget that {fact}.", f"Oublie que {fact}."))
    phone.answered()
    phone.button("chat.undo", last_answer(phone)).click()
    expect(last_answer(phone)).to_contain_text(phone.t("chat.notForgotten"))
    # Not on the phone any more: what is in sight there changes at once, and nothing more is kept.
    person.page.get_by_role("switch", name=re.compile(f"^{person.t('settings.memoryPhone')}")).click(force=True)
    expect(person.page.locator(".st-saved")).to_have_text(person.t("settings.saved"))
    expect(phone.button("chat.undo", phone.talk)).to_have_count(0)
    phone.ask(phone.pick("Remember that the gate is green.", "Retiens que la porte est verte."))
    phone.answered()
    expect(phone.button("chat.undo", phone.talk)).to_have_count(0)
    person.page.reload()
    person.see(re.compile(fact.replace(" ", r"\s"), re.IGNORECASE), timeout=LONG)
    expect(person.page.get_by_text(person.pick("The gate is green", "La porte est verte"), exact=True)).to_have_count(0)


def test_a_source_opens_the_conversation_where_it_was_said(person: Person) -> None:
    page = person.page
    said = person.pick("The deposit for the cottage is 500 dollars", "Le dépôt pour le chalet est de 500 dollars")
    ask_from_home(person, said)
    for n in range(6):
        person.ask(f"Question {n}")
        person.answered()
    before = page.url
    person.visit("")
    ask_from_home(person, person.pick("What did we say about the deposit for the cottage last time?", "Qu'avait-on dit sur le dépôt pour le chalet la dernière fois?"))
    now = page.url
    sources = person.talk.get_by_role("list", name=person.t("chat.sources"))
    sources.get_by_role("button").first.click()
    page.wait_for_url(before, timeout=LONG)
    there = person.talk.locator("[data-sought]")
    expect(there).to_be_visible()
    expect(there).to_be_in_viewport()
    expect(there).to_have_count(0, timeout=LONG)
    expect(person.talk.locator("[data-message]").first).to_be_in_viewport()
    page.go_back()
    page.wait_for_url(now, timeout=LONG)
    person.visit(before.split("#/")[-1])
    expect(person.talk.locator("[data-message]").first).to_be_visible(timeout=LONG)
    more(person, "chat.remove")
    person.hold(person.button("chat.removeYes", person.dialog))
    expect(page.get_by_role("heading", name=person.t("home.title"))).to_be_visible(timeout=LONG)
    person.visit(now.split("#/")[-1])
    # Deleted since: one line says so, and one stays here.
    sources.get_by_role("button").first.click()
    person.see(person.t("canvas.saidGone"))
    assert page.url == now


def test_a_conversation_begins_without_memory(person: Person) -> None:
    page = person.page
    made: list[object] = []

    def begin(route: Route) -> None:
        if route.request.method == "POST":
            made.append((route.request.post_data_json or {}).get("memory"))
        route.continue_()

    page.route(re.compile(r"/api/sessions$"), begin)
    chosen = page.get_by_test_id("composer-memory")

    def choose() -> None:
        person.button("composer.attach").click()
        page.get_by_role("menuitem", name=person.t("home.withoutMemory"), exact=True).click()
        expect(chosen).to_be_visible()

    choose()
    chosen.get_by_role("button").click()
    expect(chosen).to_have_count(0)
    choose()
    person.ask(person.pick("Hello, what can you do?", "Bonjour, que savez-vous faire?"))
    person.answered()
    assert made == [False]
    # Nothing said there is kept.
    person.ask(person.pick("Remember that the office closes at 4 pm.", "Retiens que le bureau ferme à 16 h."))
    person.answered()
    expect(person.button("chat.undo", person.talk)).to_have_count(0)
    open_memory(person)
    person.see(person.t("settings.memoryNone"))
    # Chosen for one conversation, not for the next.
    person.visit("")
    expect(page.get_by_role("heading", name=person.t("home.title"))).to_be_visible(timeout=LONG)
    expect(chosen).to_have_count(0)
