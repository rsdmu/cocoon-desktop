"""The message field: what one adds to the words, takes away, and sends."""

from __future__ import annotations

import base64
import json
import re

from playwright.sync_api import Locator, Route, expect

from .journey_links import turn_on
from .journey_remove import DOT
from .journey_text import paper
from .person import LONG, Person


def items(person: Person) -> Locator:
    return person.page.get_by_test_id("composer-item")


def options(person: Person, key: str) -> Locator:
    return person.page.get_by_role("listbox", name=person.t(key)).get_by_role("option")


def add(person: Person, key: str) -> None:
    person.button("composer.attach").click()
    person.page.get_by_role("menuitem", name=person.t(key), exact=True).click()


def remove(person: Person, chip: Locator) -> None:
    """The cross of a chip, which says what it takes away."""
    chip.get_by_role("button", name=re.compile(f"^{person.t('composer.remove')}")).click()


def sent(person: Person) -> list[dict]:
    """Every message that leaves the page from now on, as it leaves."""
    found: list[dict] = []
    person.page.on("request", lambda one: found.append(json.loads(one.post_data)) if one.method == "POST" and one.url.endswith("/messages") else None)
    return found


def drop(field: Locator, name: str, kind: str, raw: bytes) -> None:
    field.evaluate(
        """(el, [name, type, raw]) => { const data = new DataTransfer();
        data.items.add(new File([Uint8Array.from(atob(raw), one => one.charCodeAt(0))], name, { type }));
        for (const what of ["dragenter", "dragover", "drop"])
          el.dispatchEvent(new DragEvent(what, { bubbles: true, cancelable: true, dataTransfer: data })); }""",
        [name, kind, base64.b64encode(raw).decode()],
    )


def test_files_are_added_and_taken_away(person: Person, tmp_path) -> None:
    page = person.page
    messages = sent(person)
    note = tmp_path / "Ordre du jour.txt"
    note.write_text("La séance commence à 18 h.", encoding="utf-8")
    with page.expect_file_chooser() as chooser:
        add(person, "composer.attachFiles")
    chooser.value.set_files(note)
    expect(items(person)).to_have_text("Ordre du jour.txt")
    remove(person, items(person))
    expect(items(person)).to_have_count(0)
    expect(person.composer).to_be_focused()
    # The same file can be chosen again; another one is dropped on the field.
    with page.expect_file_chooser() as chooser:
        add(person, "composer.attachFiles")
    chooser.value.set_files(note)
    expect(items(person)).to_have_count(1)
    drop(person.composer, "plan.png", "image/png", base64.b64decode(DOT))
    expect(items(person)).to_have_count(2)
    expect(items(person).last).to_have_text("plan.png")
    person.ask(person.pick("When does the meeting begin?", "À quelle heure commence la séance ?"))
    person.answered()
    [message] = messages
    assert [one["name"] for one in message["attachments"]] == ["Ordre du jour.txt", "plan.png"]
    expect(items(person)).to_have_count(0)
    # Put otherwise, the request comes back with its files, once.
    for _ in range(2):
        person.talk.locator(".ch-message").last.hover()
        person.button("chat.editRequest", person.talk).last.click()
        expect(items(person)).to_have_text(["Ordre du jour.txt", "plan.png"])
    person.composer.press("Enter")
    person.until("() => !document.querySelector(\"[data-testid='composer-stop']\")")
    expect(items(person)).to_have_count(0)
    assert messages[1]["attachments"] == message["attachments"]


def test_the_two_signs_from_the_menu(person: Person) -> None:
    """« Document or connection » and « Command » write the sign, and the mouse chooses in the list."""
    page = person.page
    person.visit("plugins")
    turn_on(person, page.get_by_role("switch", name=re.compile("Everyday writing|Écriture de tous les jours")))
    person.visit("")
    person.begin_work("Letter")
    paper(person).click()
    page.keyboard.type(person.pick("The library is closed on Monday.", "La bibliothèque est fermée lundi."))
    messages = sent(person)

    add(person, "composer.mention")
    expect(person.composer).to_have_value("@")
    options(person, "composer.listMention").first.click()
    expect(items(person)).to_have_count(1)
    expect(person.composer).to_have_value("")
    expect(person.composer).to_be_focused()
    remove(person, items(person))
    expect(items(person)).to_have_count(0)

    chip = page.get_by_test_id("composer-command")
    for take_away in (lambda: remove(person, chip), lambda: page.keyboard.press("Backspace")):
        add(person, "composer.command")
        options(person, "composer.listCommand").first.click()
        expect(chip).to_be_visible()
        expect(person.composer).to_have_value("")
        take_away()
        expect(chip).to_have_count(0)
        expect(person.composer).to_be_focused()

    # The open letter, and a command, leave with the words.
    add(person, "composer.command")
    options(person, "composer.listCommand").first.click()
    page.keyboard.type("@")
    options(person, "composer.listMention").first.click()
    page.keyboard.type("Bref")
    page.keyboard.press("Enter")
    person.answered()
    [message] = messages
    assert message["text"] == "Bref" and message["command"]["commandId"]
    assert [one["kind"] for one in message["attachments"]] == ["doc"]


def test_plugins_are_reached_from_the_list(person: Person) -> None:
    person.begin_work("Letter")
    add(person, "composer.command")
    options(person, "composer.listCommand").filter(has_text=person.t("composer.managePlugins")).click()
    person.page.wait_for_url(re.compile("#/plugins"), timeout=LONG)


def test_a_web_page_is_added_by_its_address(person: Person) -> None:
    """Only once « Web pages » is on; and nothing is fetched before it is sent."""
    page = person.page
    address = "ville.example.org/horaires"
    line = person.t("composer.readPage", address=address)
    person.composer.press_sequentially(f"@{address}")
    expect(page.get_by_role("option", name=line)).to_have_count(0)
    person.composer.fill("")
    person.visit("connections")
    page.get_by_role("switch", name=re.compile("Web pages|Pages Web", re.IGNORECASE)).click(force=True)
    person.visit("")
    person.composer.press_sequentially(f"@{address}")
    page.get_by_role("option", name=line).click()
    expect(items(person)).to_have_text("ville.example.org")
    remove(person, items(person))
    expect(items(person)).to_have_count(0)


def test_a_word_being_composed_is_never_sent(person: Person) -> None:
    """Japanese, Chinese, Korean, and accents: Enter keeps the word, and does not send it."""
    page = person.page
    messages = sent(person)
    person.composer.click()
    wire = person.wire()
    enter = {"key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 229}
    wire.send("Input.imeSetComposition", {"text": "とう", "selectionStart": 2, "selectionEnd": 2})
    wire.send("Input.dispatchKeyEvent", {"type": "rawKeyDown", **enter})
    wire.send("Input.dispatchKeyEvent", {"type": "keyUp", **enter})
    wire.send("Input.imeSetComposition", {"text": "東京", "selectionStart": 2, "selectionEnd": 2})
    wire.send("Input.insertText", {"text": "東京"})
    expect(person.composer).to_have_value("東京")
    page.wait_for_timeout(500)
    assert messages == []
    page.keyboard.press("Enter")
    person.answered()
    assert [one["text"] for one in messages] == ["東京"]


def drop_many(field: Locator, names: list[str], size: int = 200_000) -> None:
    field.evaluate(
        """(el, [names, size]) => { const data = new DataTransfer();
        for (const name of names) data.items.add(new File([new Uint8Array(size).fill(65)], name, { type: "text/plain" }));
        el.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true })); }""",
        [names, size],
    )


def test_many_files_at_once(person: Person) -> None:
    """The gateway takes a few at a time: every file gets there all the same."""
    names = [f"facture-{n:02}.txt" for n in range(1, 54)]
    drop_many(person.composer, names)
    chips = items(person)
    expect(chips).to_have_count(53)
    for n, name in enumerate(names):
        expect(chips.nth(n)).to_have_text(name, timeout=LONG)
    expect(person.page.locator(".ch-refusal")).to_have_count(0)
    # Three more than one message takes: said before anything is sent, until they are taken away.
    person.composer.fill("Lis ces fichiers")
    why = person.page.locator(".ch-why")
    expect(why).to_have_text(person.t("composer.whyMany", n=3, limit=50))
    for _ in range(3):
        remove(person, chips.last)
    expect(why).to_have_count(0)
    expect(person.button("composer.send")).to_be_enabled()
    # Not all are in sight: their number is, and one press takes them all away.
    count = person.page.get_by_test_id("composer-count")
    expect(count).to_have_text(person.t("composer.many", n=50))
    remove_all = re.compile(f"^{person.t('composer.removeAll')}")
    count.get_by_role("button", name=remove_all).click()
    expect(chips).to_have_count(0)
    expect(count).to_have_count(0)
    expect(person.composer).to_be_focused()
    expect(person.composer).to_have_value("Lis ces fichiers")


def held_uploads(person: Person) -> list[Route]:
    """No file gets to the gateway until its route is let go."""
    held: list[Route] = []
    person.page.route("**/api/uploads*", held.append)
    return held


def reach(person: Person, held: list[Route], count: int) -> None:
    for _ in range(80):
        if len(held) >= count:
            return
        person.page.wait_for_timeout(100)
    raise AssertionError(f"{len(held)} files left, not {count}")


def test_a_file_taken_away_leaves_its_place(person: Person) -> None:
    held = held_uploads(person)
    drop_many(person.composer, ["a.txt", "b.txt", "c.txt", "d.txt"], 20)
    expect(items(person)).to_have_count(4)
    reach(person, held, 3)
    remove(person, items(person).first)
    # The fourth leaves at once, though not one of the first three has arrived.
    reach(person, held, 4)
    assert "d.txt" in held[3].request.url
    # The browser may tell of the first three in another order than they left.
    for route in held:
        if "a.txt" not in route.request.url:
            route.continue_()
    expect(items(person)).to_have_text(["b.txt", "c.txt", "d.txt"])
    expect(person.page.locator(".ch-refusal")).to_have_count(0)


def test_files_on_their_way_follow_the_words(person: Person) -> None:
    """Dropped on home, then a document is begun: they arrive in its conversation."""
    held = held_uploads(person)
    names = ["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"]
    drop_many(person.composer, names, 20)
    person.composer.fill("Lis ces fichiers")
    reach(person, held, 3)
    person.begin_work("Letter")
    expect(items(person)).to_have_count(5)
    expect(person.composer).to_have_value("Lis ces fichiers")
    # As the first ones arrive, the last ones leave and are held in their turn.
    for n in range(5):
        reach(person, held, max(3, n + 1))
        held[n].continue_()
    expect(items(person)).to_have_text(names)
    messages = sent(person)
    person.button("composer.send").click()
    person.answered()
    assert [one["name"] for one in messages[0]["attachments"]] == names
