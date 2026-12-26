"""A form of Word filled answer by answer: each in its cell, each accepted or refused alone."""

from __future__ import annotations

import pathlib
import re

import docx
import pytest
from playwright.sync_api import Locator, expect

from .journey_composer import add, items
from .person import LONG, Person
from .server import Cocoon

ROWS = [("Name", "Ana Roy"), ("Phone", "514 555-0199"), ("Address", "12 Elm Street"), ("Email", "ana@example.org")]


def form(person: Person, cocoon: Cocoon, folder: pathlib.Path, more: int = 0) -> list[str]:
    """Opens the form and has every blank answered. `more`: lines nobody answers, over the ones that count."""
    file = docx.Document()
    file.add_heading("Registration", 1)
    labels = [f"Line {n}" for n in range(more)] + [label for label, _ in ROWS]
    table = file.add_table(len(labels), 2)
    for line, label in zip(table.rows, labels, strict=True):
        line.cells[0].text = label
    file.save(folder / "Form.docx")
    person.open_file(folder / "Form.docx")
    block = person.work.locator("[data-bid]:has(table)")
    expect(block).to_be_visible(timeout=LONG)
    session = re.search(r"#/s/([^/?]+)", person.page.url)
    assert session
    cocoon.propose(session[1], [
        {"op": {"op": "set_table_cells", "blockId": block.get_attribute("data-bid"), "cells": [{"row": more + n, "col": 1, "text": text}], "beside": label}}
        for n, (label, text) in enumerate(ROWS)
    ])
    expect(review(person)).to_be_visible(timeout=LONG)
    return labels


def review(person: Person) -> Locator:
    return person.page.get_by_test_id("cv-review")


def waiting(person: Person) -> Locator:
    return person.work.locator("td [data-change], th [data-change]")


def decide(person: Person, verb: str, left: int) -> None:
    # After a decision the words rest half a second.
    person.page.wait_for_timeout(700)
    review(person).get_by_role("button", name=person.t(f"canvas.{verb}"), exact=True).click()
    expect(waiting(person)).to_have_count(left, timeout=LONG)


def saved(person: Person, cocoon: Cocoon) -> list[str]:
    person.save_copy()
    return [row.cells[1].text for row in docx.Document(str(cocoon.saved(".docx"))).tables[0].rows]


@pytest.mark.account
def test_each_answer_of_a_form_is_decided_alone(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    form(person, cocoon, tmp_path)
    cells = waiting(person)
    expect(cells).to_have_text([text for _, text in ROWS])
    expect(cells.locator("ins")).to_have_count(4)
    # A press on an answer chooses it.
    cells.nth(1).click()
    expect(cells.nth(1)).to_have_attribute("aria-current", "true")
    expect(review(person)).to_contain_text("2 / 4")
    decide(person, "accept", 3)
    expect(person.work.locator("[data-cell='0:1']")).to_have_text("514 555-0199")
    # The next one takes its place, and is refused.
    expect(person.work.locator("[data-cell='1:1']")).to_have_attribute("aria-current", "true")
    decide(person, "reject", 2)
    expect(person.work.locator("[data-cell='1:1']")).to_have_text("")
    decide(person, "reject", 1)
    decide(person, "reject", 0)
    assert saved(person, cocoon) == ["", "514 555-0199", "", ""]


@pytest.mark.account
def test_writing_beside_the_answers_leaves_them(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    form(person, cocoon, tmp_path)
    keys = person.page.keyboard
    cells = waiting(person)
    cells.first.click()
    decide(person, "reject", 3)
    # The keys of the table go through the answers that wait, and do not write in them.
    person.work.locator("[data-cell='-1:1']").click()
    keys.type("Luc")
    keys.press("Tab")
    keys.press("Tab")
    expect(cells.first).to_be_focused()
    expect(cells.first).to_have_attribute("aria-current", "true")
    keys.type("x")
    expect(cells.first).to_have_text("514 555-0199")
    label = person.work.locator("[data-cell='0:0']")
    expect(label).to_have_text("Phone")
    keys.press("Shift+Tab")
    expect(label).to_be_focused()
    cells.first.click()
    keys.type("x")
    expect(label).to_have_text("Phone")
    expect(cells).to_have_count(3)
    decide(person, "accept", 2)
    expect(person.work.locator("[data-cell='-1:1']")).to_have_text("Luc")
    person.page.wait_for_timeout(700)
    review(person).get_by_role("button", name=person.t("canvas.acceptAll"), exact=True).click()
    expect(cells).to_have_count(0, timeout=LONG)
    assert saved(person, cocoon) == ["Luc", "514 555-0199", "12 Elm Street", "ana@example.org"]


def slow(person: Person, wait: int) -> None:
    """Every change takes this long to leave, as from a phone."""
    person.page.add_init_script(
        f"""const real = window.fetch; window.fetch = async (address, init) => {{
        if (init?.method === "POST") await new Promise((done) => setTimeout(done, {wait}));
        return real(address, init); }};"""
    )
    person.page.reload()
    expect(review(person)).to_be_visible(timeout=LONG)


@pytest.mark.account
@pytest.mark.parametrize("wait", [600, 900])
def test_what_is_written_while_answers_leave_stays_with_them(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path, wait: int) -> None:
    form(person, cocoon, tmp_path, more=4)
    # An answer and a letter cross on their way: the gateway says « stale », the browser writes it down, the page starts again from there.
    person.link_is_cut = True
    slow(person, wait)
    accept = review(person).get_by_role("button", name=person.t("canvas.accept"), exact=True)
    for line in range(4):
        cell = person.work.locator(f"[data-cell='{line - 1}:1']")
        expect(accept).to_be_enabled()
        person.page.wait_for_timeout(700)
        accept.click()
        cell.click()
        person.page.keyboard.type(f"mine {line}")
        expect(waiting(person)).to_have_count(3 - line, timeout=LONG)
    # Nothing was given back: both stay, on the page and in the file.
    person.page.wait_for_timeout(3 * wait)
    expect(person.page.locator(".ct-toast").get_by_role("button", name=person.pick("Restore my text", "Rétablir mon texte"))).to_have_count(0)
    assert saved(person, cocoon) == [f"mine {n}" for n in range(4)] + [text for _, text in ROWS]


@pytest.mark.account
def test_an_answer_far_down_a_long_form_is_shown_first(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    labels = form(person, cocoon, tmp_path, more=60)
    assert len(labels) == 64
    cells = waiting(person)
    expect(cells.first).to_be_in_viewport(timeout=LONG)
    review(person).get_by_role("button", name=person.t("canvas.accept"), exact=True).wait_for(timeout=LONG)
    person.work.get_by_text("Registration").scroll_into_view_if_needed()
    expect(cells.last).not_to_be_in_viewport()
    person.button("canvas.previous", review(person)).click()
    expect(cells.last).to_be_in_viewport(timeout=LONG)
    expect(cells.last).to_have_attribute("aria-current", "true")


def word(path: pathlib.Path, lines: list[str], table: list[tuple[str, str]] | None = None, last: str = "") -> pathlib.Path:
    file = docx.Document()
    for line in lines:
        file.add_paragraph(line)
    if table:
        rows = file.add_table(len(table), 2).rows
        for row, words in zip(rows, table, strict=True):
            row.cells[0].text, row.cells[1].text = words
    if last:
        file.add_paragraph(last)
    file.save(path)
    return path


def test_a_form_is_filled_from_a_file(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    """The request, the form and the file with the answers; each answer with the place it was read; the file saved."""
    page = person.page
    blank = word(tmp_path / "Registration.docx", ["Registration", "Name: ____  Phone: ____"], [("Email", ""), ("Allergies", "")], "Signature: ____")
    mine = word(tmp_path / "About me.docx", ["Name: Nadia Fortin", "Phone: 418 555-0123", "Email: nadia@example.org"])
    with page.expect_file_chooser() as chooser:
        add(person, "composer.attachFiles")
    chooser.value.set_files([mine, blank])
    expect(items(person)).to_have_count(2)
    person.ask(person.pick("Fill in this form with my information", "Remplis ce formulaire avec mes informations"))
    page.wait_for_url("**/#/s/**", timeout=LONG)
    person.answered()
    expect(person.work).to_contain_text("Registration", timeout=LONG)
    expect(person.talk).to_contain_text("Allergies")
    expect(person.talk).to_contain_text("Signature")
    expect(review(person)).to_contain_text("1 / 2")
    expect(person.work.locator(".cv-change ins")).to_have_text(["Nadia Fortin", "418 555-0123"])
    # Each blank of the line says where its answer was read.
    read = review(person).get_by_role("list", name=person.t("canvas.readFrom")).get_by_role("button")
    expect(read).to_contain_text(["Name: Nadia Fortin", "Phone: 418 555-0123"])
    decide(person, "accept", 1)
    # The second answer has its own source.
    expect(read).to_have_count(1, timeout=LONG)
    read.click()
    expect(person.work.locator(".cv-pulse")).to_have_text("Email: nadia@example.org", timeout=LONG)
    person.button("chat.review", person.talk).click()
    expect(waiting(person)).to_be_in_viewport(timeout=LONG)
    decide(person, "accept", 0)
    person.save_copy()
    file = docx.Document(str(cocoon.saved(".docx")))
    assert [one.text for one in file.paragraphs if one.text] == ["Registration", "Name: Nadia Fortin  Phone: 418 555-0123", "Signature: ____"]
    assert [[one.text for one in row.cells] for row in file.tables[0].rows] == [["Email", "nadia@example.org"], ["Allergies", ""]]


def test_a_source_opened_while_an_answer_leaves_stays(person: Person, tmp_path: pathlib.Path) -> None:
    """« Accept », then at once the source beside it: the next answer does not take the page back."""
    page = person.page
    blank = word(tmp_path / "Registration.docx", ["Registration", "Name: ____"], [("Email", ""), ("Allergies", "")])
    mine = word(tmp_path / "About me.docx", ["Name: Nadia Fortin", "Email: nadia@example.org"])
    with page.expect_file_chooser() as chooser:
        add(person, "composer.attachFiles")
    chooser.value.set_files([mine, blank])
    expect(items(person)).to_have_count(2)
    person.ask(person.pick("Fill in this form with my information", "Remplis ce formulaire avec mes informations"))
    page.wait_for_url("**/#/s/**", timeout=LONG)
    person.answered()
    expect(review(person)).to_contain_text("1 / 2", timeout=LONG)
    slow(person, 900)
    page.wait_for_timeout(700)
    review(person).get_by_role("button", name=person.t("canvas.accept"), exact=True).click()
    review(person).get_by_role("list", name=person.t("canvas.readFrom")).get_by_role("button").click()
    lines = person.work.get_by_role("textbox", name="About me")
    expect(lines).to_be_visible(timeout=LONG)
    page.wait_for_timeout(2500)
    expect(lines).to_be_visible()


def test_the_phone_of_someone_else_is_left_empty(person: Person, tmp_path: pathlib.Path) -> None:
    """After « Emergency contact », a phone is not the one of the person who fills the form."""
    page = person.page
    blank = word(tmp_path / "Registration.docx", ["Registration", "Name: ____", "Phone: ____", "Emergency contact: ____", "Phone: ____"])
    mine = word(tmp_path / "About me.docx", ["Name: Nadia Fortin", "Phone: 418 555-0123"])
    with page.expect_file_chooser() as chooser:
        add(person, "composer.attachFiles")
    chooser.value.set_files([blank, mine])
    expect(items(person)).to_have_count(2)
    person.ask(person.pick("Fill in this form with my information", "Remplis ce formulaire avec mes informations"))
    page.wait_for_url("**/#/s/**", timeout=LONG)
    person.answered()
    expect(person.work.locator(".cv-change ins")).to_have_text(["Nadia Fortin", "418 555-0123"], timeout=LONG)
    expect(person.talk).to_contain_text("Phone (Emergency contact)")
