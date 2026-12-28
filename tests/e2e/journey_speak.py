"""One speaks instead of typing. The microphone is a sound made in the page and the words are written by the test:
the sound itself, how it is cut, sent and ended are the real ones. No model listens."""

from __future__ import annotations

import io
import re
import wave

from playwright.sync_api import Route, expect

from .journey_composer import sent
from .journey_outside import state
from .journey_save import letter
from .journey_text import paper
from .person import LONG, Person

# A note of 220 Hz, in the place of the microphone. `mode`: what the system answers.
MICROPHONE = """(mode) => { window.tracks = []; Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async (asked) => {
  window.asked = asked?.audio; if (mode !== "open") throw new DOMException("", mode);
  const context = new AudioContext({ sampleRate: 16000 }); const note = context.createOscillator(); const out = context.createMediaStreamDestination();
  note.frequency.value = 220; note.connect(out); note.start(); window.tracks.push(...out.stream.getTracks()); return out.stream; } } }); }"""
SAID = ["Écrivez à", "Écrivez à Mme Tremblay", "Écrivez à Mme Tremblay que la visite passe à jeudi."]


class Voice:
    """The gateway's side of a dictation: every part it got, and whether it was dropped."""

    def __init__(self, person: Person, status: str = "ready", microphone: str = "open", fails: bool = False, meetings: bool = False) -> None:
        self.parts: list[tuple[int, bool, bytes]] = []
        self.dropped = 0
        self.asked: list[str] = []
        self.fails = fails
        self.said = SAID
        self.holds = False
        state(person, lambda said: said.update(voice={"state": status, "bytes": 560_000_000, "keptBytes": 0, "meetings": meetings}))
        person.page.route(re.compile(r"/api/voice/"), self._answer)
        # The end of the first run is still being written.
        person.page.wait_for_timeout(300)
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
        if self.holds:
            return None
        last = "last=1" in request.url
        self.parts.append((int(re.search(r"part=(\d+)", request.url)[1]), last, request.post_data_buffer))
        return route.fulfill(json={"text": self.said[-1] if last else self.said[min(len(self.parts), 2) - 1]})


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
    assert page.evaluate("() => window.asked") == {"channelCount": 1, "autoGainControl": True, "echoCancellation": True}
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
    expect(person.page.get_by_text(person.t("voice.written"))).to_have_count(0)
    expect(person.page.get_by_text(person.t("voice.listening"))).to_have_count(0)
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


def test_silence_takes_nothing_away(person: Person) -> None:
    voice = Voice(person)
    voice.said = ["", "", ""]
    person.composer.fill("Mes mots")
    person.composer.select_text()
    person.button("voice.speak").click()
    person.button("voice.stop").click()
    person.see(person.t("voice.nothing"))
    expect(person.composer).to_have_value("Mes mots")
    assert person.composer.evaluate("el => [el.selectionStart, el.selectionEnd]") == [0, 8]


def test_what_speaking_replaced_comes_back(person: Person) -> None:
    Voice(person)
    person.composer.fill("Bonjour à tous, merci.")
    person.composer.evaluate("el => el.setSelectionRange(8, 14)")
    person.button("voice.speak").click()
    expect(person.composer).to_have_value(f"Bonjour {SAID[1]}, merci.", timeout=LONG)
    person.button("voice.stop").click()
    expect(person.composer).to_have_value(f"Bonjour {SAID[2]}, merci.")
    expect(person.button("voice.speak")).to_be_visible()
    person.page.keyboard.press("ControlOrMeta+z")
    expect(person.composer).to_have_value("Bonjour à tous, merci.")
    # The field is an ordinary one again: it takes words, and sends what it shows.
    person.composer.evaluate("el => el.setSelectionRange(el.value.length, el.value.length)")
    person.page.keyboard.type(" Oui")
    expect(person.composer).to_have_value("Bonjour à tous, merci. Oui")


def test_a_voice_that_does_not_answer_gives_the_field_back(person: Person) -> None:
    page = person.page
    voice = Voice(person)
    person.button("voice.speak").click()
    expect(person.composer).to_have_value(SAID[0], timeout=LONG)
    voice.holds = True
    page.keyboard.press("Escape")
    expect(person.button("voice.ending")).to_be_visible()
    assert page.evaluate("() => window.tracks.every(one => one.readyState === 'ended')")
    # A second Enter does not lose the last words; Escape does not wait for them.
    page.keyboard.press("Enter")
    expect(person.composer).to_have_js_property("readOnly", True)
    page.keyboard.press("Escape")
    expect(person.composer).to_have_js_property("readOnly", False)
    expect(person.composer).to_have_value(SAID[0])
    expect(person.button("composer.send")).to_be_enabled()
    expect(page.get_by_text(person.t("voice.written"))).to_have_count(0)
    # Without a key, it comes back by itself.
    person.button("voice.speak").click()
    person.button("voice.stop").click()
    person.see(person.t("voice.late"), timeout=25_000)
    expect(person.composer).to_have_js_property("readOnly", False)
    assert voice.dropped == 2


def test_one_gives_up_while_the_system_asks(person: Person) -> None:
    page = person.page
    voice = Voice(person)
    page.evaluate("""() => { const open = navigator.mediaDevices.getUserMedia;
      navigator.mediaDevices.getUserMedia = async () => { await new Promise((go) => { window.allow = go; }); return open(); }; }""")
    person.composer.fill("Mes mots")
    person.button("voice.speak").click()
    expect(person.composer).to_have_js_property("readOnly", True)
    page.keyboard.press("Escape")
    expect(person.composer).to_have_js_property("readOnly", False)
    # The yes comes too late: the microphone closes at once.
    page.evaluate("() => window.allow()")
    person.until("() => window.tracks.length > 0 && window.tracks.every(one => one.readyState === 'ended')")
    expect(person.composer).to_have_value("Mes mots")
    assert voice.parts == []


def test_one_speaks_in_a_document(person: Person) -> None:
    """The words come over what is selected, the keys change nothing meanwhile, and one « Undo » takes it all back."""
    page = person.page
    Voice(person)
    letter(person, "Bonjour merci.")
    page.wait_for_timeout(1000)
    left: list[dict] = []
    page.on("request", lambda request: left.append(request.post_data_json) if request.url.endswith("/ops") else None)
    for _ in range(6):
        page.keyboard.press("ArrowLeft")
    person.button("voice.speak", person.work).click()
    line = paper(person)
    expect(line).to_have_text(f"Bonjour {SAID[0]} merci.", timeout=LONG)
    page.keyboard.type("xyz")
    page.keyboard.press("Backspace")
    expect(line).to_have_text(f"Bonjour {SAID[1]} merci.", timeout=LONG)
    # One still speaks, and the words are with Cocoon already: a crash does not take them.
    page.wait_for_timeout(1000)
    assert SAID[1] in str(left), left
    expect(person.button("voice.stop", person.work)).to_be_visible()
    page.keyboard.press("Enter")
    expect(line).to_have_text(f"Bonjour {SAID[2]} merci.")
    expect(person.button("voice.speak", person.work)).to_be_visible()
    assert page.evaluate("() => window.tracks.every(one => one.readyState === 'ended')")
    page.keyboard.press("ControlOrMeta+z")
    expect(line).to_have_text("Bonjour merci.")
    assert len({one.get("join") for one in left}) == 1 and left[0]["join"], left
    page.keyboard.press("ControlOrMeta+Shift+z")
    expect(line).to_have_text(f"Bonjour {SAID[2]} merci.")
    # The text is an ordinary one again, and what was said is kept.
    page.keyboard.type("!")
    expect(line).to_contain_text("!")
    page.wait_for_timeout(1000)
    page.reload()
    expect(paper(person)).to_contain_text(SAID[2], timeout=LONG)


def test_a_document_whose_voice_hears_nothing_or_stops(person: Person) -> None:
    person.link_is_cut = True
    page = person.page
    voice = Voice(person)
    voice.said = ["", "", ""]
    letter(person, "Mes mots")
    page.keyboard.press("ControlOrMeta+a")
    speak = person.button("voice.speak", person.work)
    speak.click()
    person.button("voice.stop", person.work).click()
    person.see(person.t("voice.nothing"))
    expect(paper(person)).to_have_text("Mes mots")
    voice.said, voice.parts = SAID, []
    page.keyboard.press("End")
    paper(person).click()
    speak.click()
    expect(paper(person)).to_contain_text(SAID[0], timeout=LONG)
    voice.holds = True
    page.keyboard.press("Escape")
    expect(person.button("voice.ending", person.work)).to_be_visible()
    page.keyboard.press("Escape")
    expect(speak).to_be_visible()
    page.keyboard.type(" Oui")
    expect(paper(person)).to_contain_text("Oui")
    expect(paper(person)).to_contain_text(SAID[0])


def test_one_microphone_for_the_message_and_the_document(person: Person) -> None:
    page = person.page
    voice = Voice(person)
    letter(person, "Bonjour")
    person.button("voice.speak", person.work).click()
    expect(paper(person)).to_contain_text(SAID[0], timeout=LONG)
    page.get_by_test_id("composer-speak").and_(person.button("voice.speak")).last.click()
    expect(paper(person)).to_contain_text(SAID[2])
    voice.parts = []
    expect(person.composer).to_have_value(re.compile(SAID[0]), timeout=LONG)
    expect(paper(person)).to_have_text(f"Bonjour {SAID[2]}")
    page.keyboard.press("Escape")
    expect(person.composer).to_have_value(SAID[2])
    assert voice.dropped == 0


def test_the_first_time_one_speaks_in_a_document(person: Person) -> None:
    voice = Voice(person, status="missing")
    letter(person, "Bonjour")
    person.button("voice.speak", person.work).click()
    expect(person.dialog).to_contain_text(person.t("voice.first"))
    person.button("voice.notNow", person.dialog).click()
    expect(person.dialog).to_have_count(0)
    assert voice.asked == []
