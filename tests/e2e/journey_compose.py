"""Words that are composed: Chinese or Japanese, an accent made of two keys. Enter chooses the word and never acts."""

from __future__ import annotations

from collections.abc import Callable

import pytest
from playwright.sync_api import Locator, expect

from .person import Person

WORD = "会議"


class Method:
    """The input method of a computer, as the browser hears it."""

    def __init__(self, person: Person) -> None:
        self.wire = person.wire()

    def enter_of_a_word(self) -> None:
        """The Enter that chooses the word. Safari ends the word first: only the number 229 is left to tell."""
        for kind in ("rawKeyDown", "keyUp"):
            self.wire.send("Input.dispatchKeyEvent", {"type": kind, "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 229})

    def compose(self, *steps: str) -> None:
        for step in steps[:-1]:
            self.wire.send("Input.imeSetComposition", {"text": step, "selectionStart": len(step), "selectionEnd": len(step)})
        # While it is composed, then once it is chosen.
        self.enter_of_a_word()
        self.wire.send("Input.insertText", {"text": steps[-1]})
        self.enter_of_a_word()


def a_letter(person: Person) -> tuple[Locator, Callable[[], None]]:
    person.begin_work("Letter")
    text = person.work.locator(".cv-paper [contenteditable='true']").first
    text.click()
    return text, lambda: expect(text.locator("p")).to_have_count(1)


def a_cell(person: Person) -> tuple[Locator, Callable[[], None]]:
    person.begin_work("Sheet")
    grid = person.page.get_by_role("grid")
    grid.focus()
    person.page.keyboard.press("F2")
    return person.page.locator(".csh-editor"), lambda: expect(person.page.locator(".csh-editor")).to_be_focused()


def a_title(person: Person) -> tuple[Locator, Callable[[], None]]:
    person.begin_work("Slides")
    person.button("slides.add", person.work).first.click()
    title = person.work.get_by_role("textbox", name=person.t("slides.title"), exact=True)
    title.click()
    return title, lambda: expect(title).to_be_focused()


def a_name(person: Person) -> tuple[Locator, Callable[[], None]]:
    person.begin_work("Letter")
    person.work.locator(".cv-name").first.click()
    field = person.page.locator("input:focus")
    person.page.keyboard.press("ControlOrMeta+A")
    return field, lambda: expect(field).to_be_visible()


@pytest.mark.parametrize("place", [a_letter, a_cell, a_title, a_name])
def test_a_word_is_composed_in_the_work(person: Person, place) -> None:
    method = Method(person)
    field, still_there = place(person)
    method.compose("か", "かいぎ", WORD)
    method.compose("´", "é")
    still_there()
    if field.evaluate("node => node.isContentEditable"):
        expect(field).to_contain_text(f"{WORD}é")
    else:
        expect(field).to_have_value(f"{WORD}é")
