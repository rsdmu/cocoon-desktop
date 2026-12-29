"""Speaking to Cocoon through the real gateway: the files come after a yes, a program listens, the words land in the field.
The sound is made in the page, and the program answers how much of it came. No model listens."""

from __future__ import annotations

import pathlib
import re
import subprocess

import pytest
from playwright.sync_api import expect

from .journey_speak import MICROPHONE
from .person import LONG, Person
from .server import ROOT, Cocoon

# What the program writes: the bytes of sound that it was given.
HEARD = re.compile(r"^heard (\d+)$")
HEARD_LINE = re.compile(r"heard \d+")


def heard(person: Person) -> int:
    return int(HEARD.match(person.composer.input_value())[1])


@pytest.fixture
def speaking(person: Person, cocoon: Cocoon, tmp_path: pathlib.Path, monkeypatch: pytest.MonkeyPatch) -> Person:
    """Someone whose Cocoon has a voice, with nothing downloaded yet."""
    made = subprocess.run(["node", str(ROOT / "tests" / "gateway" / "_voice.mjs"), str(tmp_path / "voice")], check=True, capture_output=True, text=True)
    monkeypatch.setenv("COCOON_VOICE_MANIFEST", made.stdout)
    person.link_is_cut = True
    cocoon.stop()
    cocoon.start()
    person.page.reload()
    expect(person.button("voice.speak")).to_be_visible(timeout=LONG)
    person.page.evaluate(MICROPHONE, "open")
    return person


def test_the_voice_comes_after_a_yes_and_writes(speaking: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    person, page = speaking, speaking.page
    files = cocoon.folder / "data" / "models" / "voice"
    person.button("voice.speak").click()
    needed = page.get_by_test_id("voice-missing")
    expect(needed).to_be_visible()
    assert not files.exists(), "It came before one said yes"
    person.button("voice.get", needed).click()
    person.see(person.t("voice.ready"), timeout=LONG)

    person.button("voice.speak").click()
    expect(person.button("voice.stop")).to_be_visible()
    expect(person.composer).to_have_value(HEARD, timeout=LONG)
    first = heard(person)
    page.wait_for_function("(before) => Number(document.activeElement.value.split(' ')[1]) > before", arg=first, timeout=LONG)
    page.keyboard.press("Enter")
    expect(person.button("voice.speak")).to_be_visible(timeout=LONG)
    whole = heard(person)
    # All of it: two parts of two seconds at least, and the end.
    assert whole > first and whole >= 2 * 2 * 32_000, whole
    assert sorted(one.name for one in files.iterdir()) == ["ears.gguf", "engine-running.json", "voice.gguf"], "Some sound was written to the disk"
    assert len((tmp_path / "voice" / "notes").read_text("utf-8").splitlines()) == 1
    # Another go, on the words already there.
    page.keyboard.press("End")
    person.button("voice.speak").click()
    # Under one second, nothing is read.
    page.wait_for_timeout(1500)
    person.button("voice.stop").click()
    expect(person.composer).to_have_value(re.compile(rf"^heard {whole} heard \d+$"), timeout=LONG)
    expect(page).not_to_have_url(re.compile("#/s/"))


def test_a_meeting_is_recorded_kept_and_read_again(speaking: Person, cocoon: Cocoon) -> None:
    """The window and the real service of meetings: sound on the disk, a pause, Cocoon that ends in the middle, the end."""
    person, page = speaking, speaking.page
    person.button("voice.speak").click()
    person.button("voice.get", page.get_by_test_id("voice-missing")).click()
    person.see(person.t("voice.ready"), timeout=LONG)
    person.button("composer.attach").click()
    page.get_by_role("menuitem", name=person.t("voice.meeting")).click()
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    lines = page.get_by_label(person.t("voice.lines")).get_by_role("listitem")
    note = page.get_by_test_id("meeting-note")
    note.fill("Demander un devis")
    note.press("Enter")
    expect(lines.filter(has_text="Demander un devis")).to_have_count(1)
    # The words come while one speaks: a part leaves every ten seconds.
    expect(lines.filter(has_text=HEARD_LINE).first).to_be_visible(timeout=30_000)
    person.button("chat.more").click()
    page.get_by_role("menuitem", name=person.t("voice.pause")).click()
    person.see(person.t("voice.paused"), timeout=LONG)
    before = lines.count()
    person.button("voice.goOn").click()
    expect(person.button("voice.finish")).to_be_enabled(timeout=LONG)
    page.wait_for_timeout(1500)
    # Cocoon ends in the middle, and comes back: nothing that was heard since is lost.
    cocoon.stop()
    page.wait_for_timeout(11_000)
    cocoon.start()
    expect(person.button("voice.goOn")).to_be_visible(timeout=30_000)
    person.button("voice.goOn").click()
    expect(person.button("voice.finish")).to_be_enabled(timeout=LONG)
    page.wait_for_timeout(1500)
    person.button("voice.finish").click()
    expect(person.button("voice.finish")).to_have_count(0, timeout=30_000)
    expect(page.get_by_text(person.t("voice.reading"))).to_have_count(0, timeout=30_000)
    after = lines.count()
    assert after > before, (before, after)
    # Every second that was heard was read once: the lines hold as many bytes as the clock says.
    heard_bytes = sum(int(one) for text in lines.all_inner_texts() for one in re.findall(r"heard (\d+)", text))
    clock = page.locator(".mt-clock").inner_text()
    minutes, seconds = clock.split(":")
    assert abs(heard_bytes / 32_000 - 60 * int(minutes) - int(seconds)) < 1.5, (heard_bytes, clock)
    page.reload()
    expect(lines).to_have_count(after, timeout=LONG)


@pytest.mark.account
def test_the_notes_of_a_meeting_lead_to_what_was_said(speaking: Person, cocoon: Cocoon, tmp_path: pathlib.Path) -> None:
    person, page = speaking, speaking.page
    says = tmp_path / "voice" / "notes.says"
    said = person.pick(["We open the doors on 3 May.", "I call the printer."], ["On ouvre les portes le 3 mai.", "Je prépare les affiches."])
    person.button("voice.speak").click()
    person.button("voice.get", page.get_by_test_id("voice-missing")).click()
    person.see(person.t("voice.ready"), timeout=LONG)
    says.write_text("\n".join(said), "utf-8")
    person.button("composer.attach").click()
    page.get_by_role("menuitem", name=person.t("voice.meeting")).click()
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    lines = page.get_by_label(person.t("voice.lines")).get_by_role("listitem")
    expect(lines.filter(has_text=said[0])).to_have_count(1, timeout=30_000)
    expect(person.button("voice.notes")).to_have_count(0)
    page.wait_for_timeout(1500)
    person.button("voice.finish").click()
    expect(lines.filter(has_text=said[1])).to_have_count(1, timeout=30_000)
    person.button("voice.notes").click()
    person.see(person.t("voice.notesAsked"))
    answer = page.locator(".ch-md").last
    expect(answer).to_contain_text(person.pick("Nobody was named.", "Personne n’a été nommé."), timeout=LONG)
    expect(answer).to_contain_text(said[0])
    # Asked once: the answer has its own « Try again ».
    expect(person.button("voice.notes")).to_have_count(0)
    time = lines.filter(has_text=said[1]).locator("time").inner_text()
    moment = answer.get_by_role("button", name=time, exact=True)
    expect(answer.get_by_role("button")).to_have_count(2)
    moment.focus()
    page.keyboard.press("Enter")
    expect(lines.filter(has_text=said[1])).to_be_focused()
    expect(lines.filter(has_text=said[1])).to_have_attribute("data-sought", "")
    # No source is told twice.
    expect(page.get_by_role("list", name=person.t("chat.sources"))).to_have_count(0)
    # A line that nobody said is told, and only counted.
    session = page.url.rsplit("/", 1)[1].split("?")[0]
    message = page.locator("[data-message]").last.get_attribute("data-message")
    cocoon.event(type="message", message={
        "id": message, "sessionId": session, "role": "assistant", "text": said[0], "createdAt": "2026-12-28T15:00:00.000Z",
        "status": "done", "steps": [], "citations": [], "attachments": [], "leftOut": 2,
    })
    person.see(re.compile(person.pick("^2 lines were left out", "^2 lignes ont été écartées")))
