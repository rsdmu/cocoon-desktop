"""What is written over or deleted for good, seen in the files themselves: only after a yes, and nothing beside it."""

from __future__ import annotations

import base64
import re

import docx
import pytest
from playwright.sync_api import expect

from .journey_home import rows
from .journey_save import letter, more
from .journey_settings import saved
from .journey_text import paper, words_of
from .journey_window import in_window, picker
from .person import LONG, Person
from .server import Cocoon

# The clock of the gateway, forty days behind.
BEHIND = """
const now = Date.now.bind(Date), late = 40 * 86400000, Real = Date;
globalThis.Date = class extends Real {
  constructor(...a) { super(...(a.length ? a : [now() - late])); }
  static now() { return now() - late; }
};
"""


def kept(cocoon: Cocoon, kind: str) -> int:
    return len(list((cocoon.folder / "data" / "vault" / kind).glob("*.sealed")))


@pytest.fixture
def forty_days_ago(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    monkeypatch.setenv("NODE_OPTIONS", "--import=data:text/javascript;base64," + base64.b64encode(BEHIND.encode()).decode())
    return monkeypatch


def test_older_conversations_go_only_after_a_yes(forty_days_ago, person: Person, cocoon: Cocoon) -> None:
    page = person.page
    letter(person, "Une vieille lettre.")
    person.save_copy()
    file = cocoon.saved(".docx")
    written = file.read_bytes()
    person.ask(person.pick("An old question", "Une vieille question"))
    person.answered()

    cocoon.stop()
    forty_days_ago.delenv("NODE_OPTIONS")
    person.link_is_cut = True
    page.goto("about:blank")
    person.open(cocoon.start())
    expect(rows(person)).to_have_count(1, timeout=LONG)
    letter(person, "Une lettre de ce matin.")
    person.ask(person.pick("A question of this morning", "Une question de ce matin"))
    person.answered()
    assert (kept(cocoon, "sessions"), kept(cocoon, "docs")) == (2, 2)

    person.visit("settings")
    keep = page.get_by_role("main").get_by_role("combobox", name=person.t("settings.keep"))
    keep.select_option("30")
    expect(person.dialog).to_contain_text(person.t("settings.keepAskDays", n=30))
    person.button("settings.cancel", person.dialog).click()
    assert (kept(cocoon, "sessions"), kept(cocoon, "docs")) == (2, 2), "Deleted without a yes"
    keep.select_option("30")
    person.button("settings.keepYes", person.dialog).click()
    saved(person)
    # Said in the question: it is done at the next start. The old one goes with its draft; the rest stays.
    assert (kept(cocoon, "sessions"), kept(cocoon, "docs")) == (2, 2)
    cocoon.stop()
    page.goto("about:blank")
    person.open(cocoon.start())
    expect(rows(person)).to_have_count(1, timeout=LONG)
    expect(rows(person)).to_contain_text(person.pick("this morning", "ce matin"))
    assert (kept(cocoon, "sessions"), kept(cocoon, "docs")) == (1, 1)
    assert file.read_bytes() == written


def test_the_original_is_replaced_only_after_a_yes(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    mine = cocoon.folder / "data" / "outputs" / "Lettre.docx"
    mine.parent.mkdir(parents=True, exist_ok=True)
    first = docx.Document()
    first.add_paragraph("Le premier texte.")
    first.save(str(mine))
    before = mine.read_bytes()
    in_window(person)
    picker(person, {"file": str(mine)})
    person.press_open()
    expect(paper(person)).to_contain_text("Le premier texte.", timeout=LONG)
    paper(person).click()
    page.keyboard.press("Home")
    page.keyboard.type("Ajout. ")

    more(person, "canvas.saveOver")
    expect(person.dialog).to_contain_text(person.t("canvas.overLine", file="Lettre.docx"))
    person.button("canvas.cancel", person.dialog).click()
    assert mine.read_bytes() == before, "Written over without a yes"
    more(person, "canvas.saveOver")
    person.dialog.get_by_role("button").last.click()
    expect(page.get_by_role("dialog")).to_have_count(0, timeout=LONG)
    assert "Ajout. Le premier texte." in words_of(mine)
    # « The present file stays in History. »
    more(person, "canvas.history")
    versions = page.get_by_role("list", name=person.t("canvas.history")).get_by_role("listitem")
    person.button("canvas.restore", versions.last).click()
    expect(paper(person)).to_have_text("Le premier texte.", timeout=LONG)


def test_the_signature_is_kept(person: Person) -> None:
    person.visit("settings/writing")
    field = person.page.get_by_role("textbox", name=person.t("settings.signature"), exact=True)
    field.fill("Marie Roy\nBibliothèque")
    field.blur()
    saved(person)
    person.page.reload()
    expect(field).to_have_value("Marie Roy\nBibliothèque")
