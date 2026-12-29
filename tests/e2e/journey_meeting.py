"""A meeting is recorded. The microphone is a sound made in the page, the gateway's side is written by the test, and
its events come by the real way. No model listens, and nobody's voice is told apart."""

from __future__ import annotations

import re
from urllib.parse import parse_qs, urlparse

import pytest
from playwright.sync_api import Route, expect

from .journey_speak import Voice
from .person import LONG, Person
from .server import Cocoon

LINES = [
    {"from": 4.2, "to": 14.0, "text": "Bonjour. Trois points aujourd’hui, le toit, le budget et l’horaire d’été."},
    {"from": 15.1, "to": 23.0, "text": "Le couvreur est venu lundi. Il peut commencer le 12 janvier."},
    {"from": 24.3, "to": 26.0, "text": "Combien de temps faudra-t-il?"},
]


class Room:
    """The gateway's side of one meeting."""

    def __init__(self, person: Person, cocoon: Cocoon, status: str = "ready", microphone: str = "open") -> None:
        self.person, self.cocoon = person, cocoon
        self.voice = Voice(person, status=status, microphone=microphone, meetings=True)
        self.meeting: dict = {}
        self.lines: list[dict] = []
        self.parts: list[int] = []
        self.moves: list[str] = []
        self.cut = False
        # A full disk, told by the « answer » or by an « error ».
        self.full: str | None = None
        person.page.route(re.compile(r"/api/(sessions/[^/]+/recordings|recordings/)"), self._answer)

    def _answer(self, route: Route) -> None:
        request = route.request
        path = urlparse(request.url).path.split("/")
        if path[2] == "sessions":
            if request.method == "GET":
                return route.fulfill(json=[self.meeting] if self.meeting.get("sessionId") == path[3] else [])
            self.meeting = {
                "id": "r_1", "sessionId": path[3], "title": request.post_data_json["title"], "startedAt": "2026-12-28T15:00:00.000Z", "seconds": 0,
                "bytes": 0, "state": "recording", "parts": 0, "lines": 0, "speakers": 0, "names": {}, "typed": [],
            }
            return route.fulfill(json=self.meeting)
        act = path[4] if len(path) > 4 else ""
        if act == "lines":
            start = int(parse_qs(urlparse(request.url).query)["from"][0])
            return route.fulfill(json={"lines": self.lines[start:start + 2], "total": len(self.lines)})
        if act == "sound" and request.method == "POST":
            if self.cut:
                return route.fulfill(status=500, json={"error": {"code": "internal", "message": {"en": "No.", "fr": "Non."}}})
            if self.full or self.meeting["state"] != "recording":
                self.meeting = {**self.meeting, "state": "paused", "reason": "space"}
                if self.full == "answer":
                    return route.fulfill(json=self.meeting)
                self.becomes()
                return route.fulfill(status=507, json={"error": {"code": "internal", "message": {"en": "Full.", "fr": "Plein."}}})
            number = int(parse_qs(urlparse(request.url).query)["part"][0])
            self.parts.append(number)
            self.meeting = {**self.meeting, "parts": number + 1, "seconds": 10 * (number + 1), "bytes": 80_000 * (number + 1)}
        elif act == "sound":
            self.meeting = {**self.meeting, "bytes": 0}
        elif act == "typed":
            self.meeting = {**self.meeting, "typed": [*self.meeting["typed"], {"at": 5, "text": request.post_data_json["text"]}]}
        elif act in ("pause", "resume", "finish"):
            self.moves.append(act)
            self.meeting = {**self.meeting, "state": {"pause": "paused", "resume": "recording", "finish": "reading"}[act], "reason": None}
        elif request.method == "PATCH":
            self.meeting = {**self.meeting, "names": {**self.meeting["names"], **request.post_data_json["names"]}}
        return route.fulfill(json=self.meeting)

    def begin(self) -> None:
        self.person.button("composer.attach").click()
        self.person.page.get_by_role("menuitem", name=self.person.t("voice.meeting")).click()
        self.person.page.wait_for_url(re.compile("#/s/"), timeout=LONG)

    def says(self, at: int, *lines: dict) -> None:
        self.lines = [*self.lines[:at], *lines]
        self.cocoon.event(type="spoken", sessionId=self.meeting["sessionId"], recordingId="r_1", at=at, lines=list(lines))

    def becomes(self, **values: object) -> None:
        self.meeting = {**self.meeting, **values}
        self.cocoon.event(type="recording", recording=self.meeting)

    def closed(self) -> None:
        self.person.until("() => window.tracks.length > 0 && window.tracks.every(one => one.readyState === 'ended')")
        # A voice out of a loudspeaker is a voice of the meeting.
        assert self.person.page.evaluate("() => window.asked.echoCancellation") is False


@pytest.mark.account
def test_a_meeting_from_its_beginning_to_the_names(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    room = Room(person, cocoon)
    room.begin()
    expect(page.get_by_role("heading", level=2)).to_contain_text(re.compile(person.pick("^Meeting, ", "^Réunion du ")))
    person.see(person.t("voice.tellOthers"))
    person.until("() => [...document.querySelectorAll('.vo-level i')].some(one => Number(one.style.getPropertyValue('--vo-loud')) > 0.3)")
    # The words come as they are said, and the last line may still change.
    room.says(0, LINES[0], {**LINES[1], "text": "Le couvreur"})
    person.see("Le couvreur")
    expect(page.get_by_text(person.t("voice.tellOthers"))).to_have_count(0)
    room.says(1, LINES[1])
    person.see(LINES[1]["text"])
    # Words that were missed are read again.
    room.lines = LINES
    cocoon.event(type="spoken", sessionId=room.meeting["sessionId"], recordingId="r_1", at=9, lines=[])
    person.see(LINES[2]["text"])
    # A note of one's own stands among the lines, at its time.
    note = page.get_by_test_id("meeting-note")
    expect(person.button("voice.speak")).to_have_count(0)
    note.fill("Demander un devis")
    note.press("Enter")
    expect(note).to_have_value("")
    expect(note).to_be_focused()
    lines = page.get_by_label(person.t("voice.lines")).get_by_role("listitem")
    expect(lines.nth(1)).to_have_text("0:05Demander un devis")
    expect(lines.nth(2)).to_have_text(f"0:15{LINES[1]['text']}")
    person.button("voice.finish").click()
    room.closed()
    person.see(person.t("voice.reading"))
    assert room.parts == [0] and room.moves == ["finish"]
    expect(person.composer).to_be_visible()
    # Who spoke. The names are the person's.
    room.lines = [{**one, "speaker": who} for one, who in zip(LINES, (1, 2, 1))]
    room.becomes(state="ready", speakers=2, lines=3, seconds=41)
    person.see(person.pick("About two people spoke. Who is Speaker 1?", "Environ deux personnes ont parlé. Qui est la voix 1?"))
    page.get_by_test_id("meeting-name").fill("Ana")
    page.keyboard.press("Enter")
    person.see(person.pick("About two people spoke. Who is Speaker 2?", "Environ deux personnes ont parlé. Qui est la voix 2?"))
    expect(lines.nth(0)).to_contain_text("Ana")
    page.get_by_test_id("meeting-name").fill("Marc Roy")
    page.get_by_role("button", name=person.t("voice.name"), exact=True).click()
    expect(page.get_by_test_id("meeting-name")).to_have_count(0)
    # A wrong name is pressed, and changed.
    page.get_by_role("button", name=person.t("voice.nameThis").replace("{name}", "Marc Roy")).click()
    expect(page.get_by_test_id("meeting-name")).to_be_focused()
    page.get_by_test_id("meeting-name").fill("Marc Roi")
    page.keyboard.press("Enter")
    expect(lines.nth(2)).to_contain_text("Marc Roi")
    expect(page.get_by_test_id("meeting-name")).to_have_count(0)
    # It is all there after the window was closed.
    page.reload()
    expect(lines.nth(3)).to_contain_text("Ana", timeout=LONG)


@pytest.mark.account
def test_a_meeting_goes_on_from_page_to_page(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    room = Room(person, cocoon)
    room.begin()
    expect(page.get_by_test_id("meeting-note")).to_be_visible()
    way_back = page.get_by_role("link", name=re.compile(person.t("voice.back")))
    expect(way_back).to_have_count(0)
    person.visit("settings")
    expect(way_back).to_be_visible()
    assert page.evaluate("() => window.tracks.every(one => one.readyState === 'live')"), "It stopped by itself"
    # One microphone: nobody speaks in the box meanwhile.
    person.visit("")
    expect(person.composer).to_be_visible()
    expect(person.button("voice.speak")).to_have_count(0)
    way_back.click()
    expect(person.button("voice.finish")).to_be_visible()
    # Pause, then go on.
    person.button("chat.more").click()
    page.get_by_role("menuitem", name=person.t("voice.pause")).click()
    person.see(person.t("voice.paused"))
    room.closed()
    person.button("voice.goOn").click()
    expect(person.button("voice.goOn")).to_have_count(0)
    person.button("voice.finish").click()
    person.see(person.t("voice.reading"))
    assert room.moves == ["pause", "resume", "finish"]
    assert room.parts == [0, 1], "A part was lost or numbered twice"


@pytest.mark.account
def test_no_sound_is_lost_when_cocoon_does_not_answer(person: Person, cocoon: Cocoon) -> None:
    person.link_is_cut = True
    room = Room(person, cocoon)
    room.begin()
    room.cut = True
    person.button("voice.finish").click()
    room.closed()
    # The page is not held: it says what waits, and the meeting is not finished behind it.
    person.see(re.compile(person.t("voice.unsent").replace("{time}", r"0:\d\d")), timeout=LONG)
    expect(person.button("voice.finishWithout")).to_be_visible()
    assert room.parts == [] and room.moves == []
    room.cut = False
    person.see(person.t("voice.reading"), timeout=LONG)
    assert room.parts == [0] and room.moves == ["finish"]


@pytest.mark.account
@pytest.mark.parametrize("told", ["answer", "error"])
def test_what_a_full_computer_did_not_take_waits(person: Person, cocoon: Cocoon, told: str) -> None:
    person.link_is_cut = True
    room = Room(person, cocoon)
    room.begin()
    room.full = told
    person.see(person.t("voice.space"), timeout=20_000)
    room.closed()
    waits = person.page.get_by_text(re.compile(person.t("voice.unsent").replace("{time}", r"0:\d\d")))
    expect(waits).to_be_visible()
    # Finished while it is still full: nothing is thrown away.
    person.button("voice.finish").click()
    expect(person.button("voice.finish")).to_be_enabled()
    expect(waits).to_be_visible()
    assert "finish" not in room.moves and room.parts == []
    room.full = None
    person.button("voice.goOn").click()
    expect(person.button("voice.goOn")).to_have_count(0)
    person.button("voice.finish").click()
    person.see(person.t("voice.reading"), timeout=LONG)
    expect(waits).to_have_count(0)
    assert room.parts == list(range(len(room.parts))) and len(room.parts) >= 3, room.parts


@pytest.mark.account
def test_one_may_finish_without_the_sound_that_waits(person: Person, cocoon: Cocoon) -> None:
    person.link_is_cut = True
    room = Room(person, cocoon)
    room.begin()
    room.full = "error"
    person.button("voice.finish").click()
    person.button("voice.finishWithout").click()
    person.see(person.t("voice.reading"))
    assert room.parts == [] and room.moves[-1] == "finish"


@pytest.mark.account
def test_a_full_computer_closes_the_microphone_and_keeps_what_was_said(person: Person, cocoon: Cocoon) -> None:
    room = Room(person, cocoon)
    room.begin()
    room.says(0, LINES[0])
    person.see(LINES[0]["text"])
    room.becomes(state="paused", reason="space")
    person.see(person.t("voice.space"))
    room.closed()
    person.see(LINES[0]["text"])
    expect(person.button("voice.goOn")).to_be_visible()
    assert room.moves == []
    # The voices could not be read: one tries again.
    room.becomes(state="failed", reason="engine")
    person.see(person.t("voice.engine"))
    person.button("voice.tryAgain").click()
    person.see(person.t("voice.reading"))


@pytest.mark.account
def test_the_sound_alone_can_be_deleted(person: Person, cocoon: Cocoon) -> None:
    page = person.page
    room = Room(person, cocoon)
    room.begin()
    room.says(0, LINES[0])
    person.button("voice.finish").click()
    person.see(person.t("voice.reading"))
    room.becomes(state="ready", lines=1)
    more = person.button("chat.more")
    more.click()
    page.get_by_role("menuitem", name=person.t("voice.deleteSound")).click()
    yes = page.get_by_role("dialog").get_by_role("button", name=person.t("voice.deleteSound"))
    person.hold(yes)
    expect(page.get_by_role("dialog")).to_have_count(0)
    assert room.meeting["bytes"] == 0
    person.see(LINES[0]["text"])
    more.click()
    expect(page.get_by_role("menuitem", name=person.t("chat.rename"))).to_be_visible()
    expect(page.get_by_role("menuitem", name=person.t("voice.deleteSound"))).to_have_count(0)


@pytest.mark.account
def test_a_closed_microphone_leaves_no_meeting(person: Person, cocoon: Cocoon) -> None:
    room = Room(person, cocoon, microphone="NotAllowedError")
    rows = "() => document.querySelectorAll('.hm-page li').length"
    before = person.page.evaluate(rows)
    person.button("composer.attach").click()
    person.page.get_by_role("menuitem", name=person.t("voice.meeting")).click()
    person.see(person.t("voice.notAllowed"))
    assert room.meeting == {} and "#/s/" not in person.page.url
    assert person.page.evaluate(rows) == before


@pytest.mark.account
def test_a_deleted_meeting_closes_the_microphone(person: Person, cocoon: Cocoon) -> None:
    room = Room(person, cocoon)
    room.begin()
    expect(person.page.get_by_test_id("meeting-note")).to_be_visible()
    cocoon.event(type="session_deleted", sessionId=room.meeting["sessionId"])
    room.closed()
    assert room.moves == []
