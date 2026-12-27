"""What is remembered from one conversation to the next. The gateway does not keep it yet: its answers are given here."""

from __future__ import annotations

import re

from playwright.sync_api import Route, expect

from .person import LONG, Person


def test_what_is_remembered_is_read_changed_and_deleted(person: Person) -> None:
    page = person.page
    lines = [
        {"id": "m1", "text": person.pick("The office closes at 4 pm", "Le bureau ferme à 16 h"), "createdAt": "2025-12-27T12:00:00Z"},
        {"id": "m2", "text": person.pick("Letters are one page", "Les lettres font une page"), "createdAt": "2025-12-12T12:00:00Z"},
    ]
    asked: list[tuple[str, str]] = []

    def answer(route: Route) -> None:
        method, one = route.request.method, route.request.url.rsplit("/", 1)[1]
        asked.append((method, one))
        if method == "GET":
            return route.fulfill(json=lines)
        found = next((line for line in lines if line["id"] == one), None)
        if method == "PATCH" and found:
            found["text"] = route.request.post_data_json["text"]
            return route.fulfill(json=found)
        lines[:] = [line for line in lines if found and line is not found]
        return route.fulfill(status=204)

    page.route(re.compile(r"/api/memory(/|$)"), answer)
    person.visit("settings")
    page.get_by_role("main").get_by_role("link", name=re.compile(f"^{person.t('settings.memoryTitle')}")).click()
    expect(page.get_by_role("heading", level=1)).to_have_text(person.t("settings.memoryTitle"))
    first, second = (line["text"] for line in lines)
    page.get_by_role("button", name=person.t("settings.memoryEdit", text=first)).click()
    field = page.get_by_role("textbox", name=person.t("settings.memoryText"))
    expect(field).to_be_focused()
    field.fill(person.pick("The office closes at 3 pm", "Le bureau ferme à 15 h"))
    field.press("Enter")
    person.see(person.pick("The office closes at 3 pm", "Le bureau ferme à 15 h"))
    # Asked first, by the keyboard too: Escape keeps.
    drop = page.get_by_role("button", name=person.t("settings.memoryDelete", text=second))
    drop.press("Enter")
    expect(person.button("settings.cancel")).to_be_focused()
    page.keyboard.press("Escape")
    drop.click()
    # The first « Delete » is the one of the line, the last the one of everything.
    page.get_by_role("button", name=person.t("settings.delete"), exact=True).first.click()
    expect(page.get_by_text(second, exact=True)).to_have_count(0)
    person.hold(page.get_by_role("button", name=re.compile(f"^{person.t('settings.delete')}")).last)
    person.see(person.t("settings.memoryNone"))
    assert [one for one in asked if one[0] != "GET"] == [("PATCH", "m1"), ("DELETE", "m2"), ("DELETE", "memory")]
    page.get_by_role("switch", name=re.compile(f"^{person.t('settings.memoryUse')}")).click(force=True)
    expect(page.locator(".st-saved")).to_have_text(person.t("settings.saved"))
    # Off, nothing offers to begin without it.
    person.visit("")
    person.button("composer.attach").click()
    expect(page.get_by_role("menuitem", name=person.t("home.openFile"))).to_be_visible()
    expect(page.get_by_role("menuitem", name=person.t("home.withoutMemory"))).to_have_count(0)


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
    # Chosen for one conversation, not for the next.
    person.visit("")
    expect(page.get_by_role("heading", name=person.t("home.title"))).to_be_visible(timeout=LONG)
    expect(chosen).to_have_count(0)
