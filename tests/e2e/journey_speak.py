"""One speaks instead of typing. The microphone is a sound made in the page and the words are written by the test:
the sound itself, how it is cut, sent and ended are the real ones. No model listens."""

from __future__ import annotations

import io
import re
import wave

from playwright.sync_api import Route, expect

from .journey_composer import sent
from .journey_outside import state
from .person import LONG, Person

# A note of 220 Hz, in the place of the microphone. `mode`: what the system answers.
MICROPHONE = """(mode) => { window.tracks = []; Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => {
  if (mode !== "open") throw new DOMException("", mode);
  const context = new AudioContext({ sampleRate: 16000 }); const note = context.createOscillator(); const out = context.createMediaStreamDestination();
  note.frequency.value = 220; note.connect(out); note.start(); window.tracks.push(...out.stream.getTracks()); return out.stream; } } }); }"""
SAID = ["Écrivez à", "Écrivez à Mme Tremblay", "Écrivez à Mme Tremblay que la visite passe à jeudi."]


class Voice:
    """The gateway's side of a dictation: every part it got, and whether it was dropped."""

    def __init__(self, person: Person, status: str = "ready", microphone: str = "open", fails: bool = False) -> None:
        self.parts: list[tuple[int, bool, bytes]] = []
        self.dropped = 0
        self.asked: list[str] = []
        self.fails = fails
        state(person, lambda said: said.update(voice={"state": status, "bytes": 560_000_000, "keptBytes": 0}))
        person.page.route(re.compile(r"/api/voice/"), self._answer)
        person.page.reload()
        expect(person.composer).to_be_visible(timeout=LONG)
        person.page.evaluate(MICROPHONE, microphone)

    def _answer(self, route: Route) -> None:
        request = route.request
        if "/dictations/" not in request.url:
            self.asked.append(request.url.rsplit("/", 1)[1])
            return route.fulfill(status=202, json={})
        if request.method == "DELETE":
            self.dropped += 1
            return route.fulfill(status=204)
        if self.fails:
            return route.fulfill(status=500, json={"error": {"code": "internal", "message": {"en": "The voice stopped.", "fr": "La voix s’est arrêtée."}}})
        last = "last=1" in request.url
        self.parts.append((int(re.search(r"part=(\d+)", request.url)[1]), last, request.post_data_buffer))
        return route.fulfill(json={"text": SAID[-1] if last else SAID[min(len(self.parts), 2) - 1]})


def test_one_speaks_and_reads_before_sending(person: Person) -> None:
    page = person.page
    voice = Voice(person)
    messages = sent(person)
    person.button("voice.speak").click()
    stop = person.button("voice.stop")
    expect(stop).to_be_visible()
    # While it listens it is seen, and the loudness moves.
    person.until("() => [...document.querySelectorAll('.vo-level i')].some(one => Number(one.style.getPropertyValue('--vo-loud')) > 0.3)")
    expect(person.composer).to_have_value(SAID[0], timeout=LONG)
    expect(person.composer).to_have_value(SAID[1], timeout=LONG)
    page.keyboard.press("Enter")
    expect(person.composer).to_have_value(SAID[2])
    expect(person.button("voice.speak")).to_be_visible()
    expect(person.composer).to_be_focused()
    assert messages == [], "It was sent by itself"
    assert page.evaluate("() => window.tracks.every(one => one.readyState === 'ended')"), "The microphone is still open"
    assert [number for number, _, _ in voice.parts] == list(range(len(voice.parts)))
    assert [last for _, last, _ in voice.parts] == [False] * (len(voice.parts) - 1) + [True]
    # Playwright does not show what WebKit sends of a file.
    for number, last, raw in voice.parts if person.engine != "webkit" else []:
        with wave.open(io.BytesIO(raw)) as sound:
            assert (sound.getnchannels(), sound.getframerate(), sound.getsampwidth()) == (1, 16_000, 2)
            assert last or sound.getnframes() == 32_000, number
    # Corrected by hand, then sent like any other words.
    page.keyboard.press("ControlOrMeta+a")
    page.keyboard.type("Bonjour")
    page.keyboard.press("Enter")
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    assert [one["text"] for one in messages] == ["Bonjour"]


def test_what_is_said_goes_where_the_caret_is(person: Person) -> None:
    Voice(person)
    person.composer.fill("Bonjour, merci.")
    person.composer.evaluate("el => el.setSelectionRange(8, 8)")
    person.button("voice.speak").click()
    person.button("voice.stop").click()
    expect(person.composer).to_have_value(f"Bonjour, {SAID[2]} merci.")


def test_a_microphone_that_does_not_open_is_told(person: Person) -> None:
    voice = Voice(person, microphone="NotAllowedError")
    person.composer.fill("Mes mots")
    for name, word in (("NotAllowedError", "notAllowed"), ("NotFoundError", "noMicrophone")):
        person.page.evaluate("(name) => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', name); }; }", name)
        person.button("voice.speak").click()
        person.see(person.t(f"voice.{word}"))
        expect(person.button("voice.speak")).to_be_visible()
        expect(person.composer).to_have_value("Mes mots")
    assert voice.parts == []


def test_a_voice_that_stops_leaves_the_words(person: Person) -> None:
    person.link_is_cut = True
    voice = Voice(person)
    person.button("voice.speak").click()
    expect(person.composer).to_have_value(SAID[0], timeout=LONG)
    voice.fails = True
    person.see(person.pick("The voice stopped.", "La voix s’est arrêtée."), timeout=LONG)
    expect(person.composer).to_have_value(SAID[0])
    expect(person.button("composer.send")).to_be_enabled()
    assert person.page.evaluate("() => window.tracks.every(one => one.readyState === 'ended')")


def test_the_microphone_does_not_follow_to_another_page(person: Person) -> None:
    voice = Voice(person)
    person.button("voice.speak").click()
    expect(person.composer).to_have_value(SAID[0], timeout=LONG)
    person.visit("settings")
    person.until("() => window.tracks.length > 0 && window.tracks.every(one => one.readyState === 'ended')")
    person.visit("")
    expect(person.composer).to_have_value(SAID[0])
    person.page.wait_for_timeout(300)
    assert voice.dropped == 1


def test_the_first_time_one_speaks(person: Person) -> None:
    expect(person.button("voice.speak")).to_have_count(0)
    voice = Voice(person, status="missing")
    needed = person.page.get_by_test_id("voice-missing")
    expect(needed).to_have_count(0)
    person.button("voice.speak").click()
    expect(needed).to_contain_text(re.compile(person.pick(r"0\.6", "0,6")))
    person.button("voice.notNow", needed).click()
    expect(needed).to_have_count(0)
    expect(person.composer).to_be_focused()
    assert voice.asked == []
    person.button("voice.speak").click()
    person.button("voice.get", needed).click()
    person.page.wait_for_timeout(300)
    assert voice.asked == ["prepare"]
