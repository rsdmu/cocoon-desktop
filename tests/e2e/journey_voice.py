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
