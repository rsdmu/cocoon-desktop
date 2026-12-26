"""What leaves the computer: the card shows all of it, and only a yes given in time lets it go."""

from __future__ import annotations

import email
import email.policy
import io
import re
import zipfile
from datetime import UTC, datetime, timedelta

import pytest
from playwright.sync_api import Locator, expect

from .journey_layout import look
from .person import LONG, Person
from .server import Cocoon

TO = "paul@example.com"
SETUP = ("test-client-1234.apps.googleusercontent.com", "test-value-not-a-secret")


def connect(person: Person) -> None:
    """Signs in to the false Google, and lets Cocoon prepare emails and files."""
    page = person.page
    person.visit("connections/google_workspace")
    panel = page.get_by_role("region", name="Google Workspace").or_(page.get_by_role("complementary", name="Google Workspace"))
    for field, value in zip((panel.get_by_role("textbox").first, panel.locator("input[type='password']")), SETUP):
        field.fill(value)
    person.button("connector.setupSave", panel).click()
    person.button("connector.signIn", panel).click()
    prepare = panel.get_by_role("switch", name=person.t("connector.prepare"))
    expect(prepare).not_to_be_checked(timeout=LONG)
    prepare.click(force=True)
    expect(prepare).to_be_checked(timeout=LONG)


def card(person: Person) -> Locator:
    return person.page.get_by_test_id("approval")


def allow(person: Person, waiting: Locator, en: str, fr: str) -> None:
    waiting.get_by_role("button", name=person.pick(en, fr), exact=True).click()


def write_email(person: Person, subject: str, words: str) -> Locator:
    page = person.page
    person.visit("")
    person.begin_work("Email")
    to = person.work.get_by_role("textbox", name=re.compile(f"^{person.t('email.to')}")).or_(person.work.get_by_role("combobox", name=re.compile(f"^{person.t('email.to')}")))
    to.first.fill(TO)
    page.keyboard.press("Enter")
    person.work.get_by_role("textbox", name=re.compile(f"^{person.t('email.subject')}")).fill(subject)
    body = person.work.locator("[contenteditable='true']").last
    body.click()
    page.keyboard.type(words)
    return body


def ask_to_send(person: Person) -> Locator:
    person.button("email.send", person.work).click()
    waiting = card(person).last
    expect(waiting.get_by_role("button", name=person.pick("Don’t send", "Ne pas envoyer"))).to_be_visible(timeout=LONG)
    return waiting


def letter(cocoon: Cocoon) -> email.message.EmailMessage:
    """The one email that left, as Google received it."""
    left = cocoon.left()
    assert [kind for kind, _ in left] == ["email"], left
    return email.message_from_bytes(left[0][1], policy=email.policy.default)


@pytest.mark.account
@pytest.mark.parametrize("others", [0, 40])
def test_the_question_is_whole(person: Person, others: int) -> None:
    """Whom, what and the two words are in sight together, without a scroll, however long the message and the list."""
    connect(person)
    write_email(person, "Rencontre", "Bonjour Paul, voici une phrase de plus pour vous. " * 14)
    if others:
        to = person.work.get_by_role("textbox", name=re.compile(f"^{person.t('email.to')}")).or_(person.work.get_by_role("combobox", name=re.compile(f"^{person.t('email.to')}")))
        to.first.fill(", ".join(f"voisin{number}@example.com" for number in range(others)))
        person.page.keyboard.press("Enter")
    waiting = ask_to_send(person)
    if others:
        expect(waiting.locator("dd").first).to_contain_text(f"voisin{others - 1}@example.com")
    expect(waiting.locator(".ap-preview")).to_contain_text("une phrase de plus")
    hidden: list[str] = []
    for width, height in ((1440, 900), (1440, 600), (390, 844), (390, 600), (390, 500), (844, 390), (844, 190), (900, 480)):
        person.page.set_viewport_size({"width": width, "height": height})
        if height == 480:  # The smallest window on a Mac, with its lights over the page.
            person.page.evaluate("document.documentElement.dataset.window = 'mac'")
        person.page.wait_for_timeout(300)
        for part in waiting.locator("h3, dd, button").all():
            # Seen at its two ends, and nothing over it.
            if not part.evaluate(
                """node => { const box = node.getBoundingClientRect();
                return [box.top + 2, box.bottom - 2].every(y => { const at = document.elementFromPoint(box.left + 2, y);
                  return at && (node.contains(at) || at.contains(node) && at.closest('.ct-act, dl')); }); }"""
            ):
                hidden.append(f"{width}×{height}: {part.inner_text()}")
        # In the frame, whole: no line of it is cut by an edge.
        frame = waiting.bounding_box()
        for part in waiting.locator("h3, dt, button").all():
            box = part.bounding_box()
            if box["y"] < frame["y"] or box["y"] + box["height"] > frame["y"] + frame["height"] or frame["y"] < 0 or frame["y"] + frame["height"] > height:
                hidden.append(f"{width}×{height}, out of the frame: {part.inner_text()}")
        if waiting.locator("dl").evaluate("(dl) => dl.scrollHeight > dl.clientHeight + 1"):
            hidden.append(f"{width}×{height}: the lines that say to whom slide")
    assert not hidden, "\n".join(hidden)


LOW = ((390, 500), (390, 300), (844, 390), (844, 190))
QUESTIONS = {
    "alone": {},
    "plugin": {
        "actionType": "share_file", "connectorId": None,
        "facts": [{"label": {"en": en, "fr": fr}, "value": value} for en, fr, value in (
            ("File", "Fichier", "Rapport annuel de la bibliothèque municipale.pdf"),
            ("With", "Avec", "paul@example.com, lucie@example.com"),
            ("Until", "Jusqu’au", "31 décembre"),
        )],
    },
    "computer": {},
    "computer, with a letter": {},
}


@pytest.mark.parametrize("kind", QUESTIONS)
def test_every_question_is_whole_when_low(person: Person, kind: str) -> None:
    """Without a document, from a plugin, or to be answered on the computer. The question is put in what the gateway says."""
    page = person.page
    elsewhere = kind.startswith("computer")
    if "letter" in kind:
        person.begin_work("Letter")
        person.work.locator("[contenteditable='true']").first.fill("La bibliothèque ouvre lundi.")
    person.ask("Question alpha")
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    person.answered()

    def with_question(route) -> None:
        answer = route.fetch()
        said = answer.json()
        if route.request.url.endswith("/api/state"):
            if elsewhere:  # Under another name, so that the news of this browser does not give the right back.
                said["me"].update(deviceId="phone", scope={**said["me"]["scope"], "canApprove": False})
        elif "messages" in said:
            now = datetime.now(UTC)
            said["approvals"] = [{
                "id": "ap", "sessionId": said["id"], "messageId": said["messages"][-1]["id"], "actionType": "send_email",
                "connectorId": "google_workspace", "title": "", "summary": "", "targetDescription": TO, "status": "pending",
                "payloadPreview": "Bonjour Paul, voici une phrase de plus pour vous. " * 14,
                "createdAt": now.isoformat(), "expiresAt": (now + timedelta(minutes=9)).isoformat(),
                "facts": [{"label": {"en": en, "fr": fr}, "value": value} for en, fr, value in (
                    ("To", "À", TO), ("Cc", "Cc", "lucie@example.com"),
                    ("Subject", "Objet", "Réunion du comité de la bibliothèque, reportée au jeudi suivant"),
                )],
                **QUESTIONS[kind],
            }]
        route.fulfill(response=answer, json=said)

    page.route(re.compile(r"/api/(state|sessions/[^/?]+)$"), with_question)
    page.reload()
    waiting = card(person)
    expect(waiting).to_be_visible(timeout=LONG)
    expect(waiting.get_by_role("button")).to_have_count(0 if elsewhere else 2)
    wrong: list[str] = []
    for width, height in LOW:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_timeout(300)
        # To whom, and the words that decide, or that say where to: whole, and nothing over them.
        # Where it can only be read, it slides, and what one was doing goes on.
        parts = [waiting.locator(".ap-outcome"), person.composer] if elsewhere else [waiting.locator("h3"), *waiting.locator("dl > div").all()[:2], *waiting.locator("button").all()]
        if "letter" in kind and height >= 390:
            parts.append(person.work.get_by_text("La bibliothèque ouvre lundi."))
        for part in parts:
            if not part.evaluate(
                """node => { const box = node.getBoundingClientRect();
                return box.top >= 0 && box.bottom <= innerHeight && [box.top + 2, box.bottom - 2].every(y => {
                  const at = document.elementFromPoint(box.left + 2, y);
                  return at && (node.contains(at) || at.contains(node) && at.closest('.ct-act, dl')); }); }"""
            ):
                wrong.append(f"{width}×{height}: {part.inner_text()}")
    assert not wrong, "\n".join(wrong)


@pytest.mark.account
@pytest.mark.parametrize("press", ["two clicks", "Enter twice"])
def test_send_asks_and_never_sends(person: Person, cocoon: Cocoon, press: str) -> None:
    """« Send » under an email opens one question, whatever the haste, and the keyboard never lands on its yes."""
    connect(person)
    write_email(person, "Rencontre", "Bonjour Paul, à mardi.")
    send = person.button("email.send", person.work)
    if press == "two clicks":
        send.dblclick()
    else:
        send.focus()
        person.page.keyboard.press("Enter")
        person.page.keyboard.press("Enter")
    expect(card(person)).to_have_attribute("data-status", "pending", timeout=LONG)
    if press == "Enter twice":
        expect(card(person)).to_be_focused()
        person.page.keyboard.press("Enter")
    # One « Send » on the page: the one of the question.
    expect(person.page.get_by_role("button", name=person.t("email.send"), exact=True)).to_have_count(1)
    person.page.wait_for_timeout(800)
    expect(card(person)).to_have_count(1)
    expect(card(person)).to_have_attribute("data-status", "pending")
    assert cocoon.left() == []


@pytest.mark.account
def test_send_only_what_the_card_showed(person: Person, cocoon: Cocoon) -> None:
    connect(person)
    body = write_email(person, "Rencontre", "Bonjour Paul, à mardi.")
    waiting = ask_to_send(person)
    for words in (TO, "Rencontre", "Bonjour Paul, à mardi.", "marie@example.com · Google Workspace"):
        expect(waiting).to_contain_text(words)
    # The account that sends is not a recipient.
    expect(waiting.locator("dd").first).to_have_text(TO)
    for width in (390, 1440):
        person.page.set_viewport_size({"width": width, "height": 900})
        assert not (troubles := look(person, "send")), "\n".join(troubles)
    # The email changes while its card waits: what was shown is what leaves.
    body.click()
    person.page.keyboard.press("End")
    person.page.keyboard.type(" Ajout tardif.")
    expect(body).to_contain_text("Ajout tardif.")
    expect(waiting).not_to_contain_text("Ajout tardif.")
    # The card also outlives the page.
    person.page.reload()
    expect(waiting).to_contain_text("Bonjour Paul, à mardi.")
    assert cocoon.left() == [], "It left before the yes"
    allow(person, waiting, "Send", "Envoyer")
    expect(waiting).to_have_attribute("data-status", "done", timeout=LONG)
    sent = letter(cocoon)
    assert sent["To"] == TO and not sent["Cc"] and not sent["Bcc"], str(sent)
    assert sent["Subject"] == "Rencontre"
    text = sent.get_body(("plain",)).get_content()
    assert "Bonjour Paul, à mardi." in text and "Ajout tardif" not in text
    expect(waiting.get_by_role("button")).to_have_count(0)
    expect(person.button("email.sendAgain", person.work)).to_be_visible()
    expect(person.button("email.send", person.work)).to_have_count(0)


@pytest.mark.account
def test_what_has_left_is_said_for_good(person: Person, cocoon: Cocoon) -> None:
    """The reply to the yes comes after the news that the email left: the card must not go back."""
    page = person.page
    connect(person)
    write_email(person, "Rencontre", "Bonjour Paul, à mardi.")
    waiting = ask_to_send(person)
    late: list[object] = []

    def hold(route) -> None:
        late.append((route, route.fetch()))

    page.route("**/api/approvals/*", hold)
    allow(person, waiting, "Send", "Envoyer")
    expect(waiting).to_have_attribute("data-status", "done", timeout=LONG)
    [(route, answer)] = late
    assert answer.json()["status"] == "approved"
    route.fulfill(response=answer)
    page.wait_for_timeout(800)
    expect(waiting).to_have_attribute("data-status", "done")
    letter(cocoon)


@pytest.mark.account
def test_refuse_and_nothing_leaves(person: Person, cocoon: Cocoon) -> None:
    connect(person)
    write_email(person, "Rencontre", "Bonjour Paul, à mardi.")
    refused = ask_to_send(person)
    # The question is alone at the foot: nothing else can be asked before it is answered.
    expect(person.composer).to_be_hidden()
    allow(person, refused, "Don’t send", "Ne pas envoyer")
    expect(refused).to_have_attribute("data-status", "denied")
    expect(person.composer).to_be_visible()
    person.answered()
    # Said once, and a no is not a failure.
    answers = person.talk.get_by_role("listitem")
    expect(answers.get_by_text(person.t("approval.deniedLine"))).to_have_count(1)
    expect(answers.get_by_text(person.t("chat.stepsFailed"))).to_have_count(0)
    # Asked again, it needs another yes.
    asked = ask_to_send(person)
    expect(card(person)).to_have_count(2)
    expect(asked).to_have_attribute("data-status", "pending")
    person.page.wait_for_timeout(500)
    assert cocoon.left() == []


@pytest.mark.account
def test_a_late_yes_sends_nothing(person: Person, cocoon: Cocoon) -> None:
    """The computer slept: its clock says it is too late, the page does not know it yet."""
    connect(person)
    write_email(person, "Rencontre", "Bonjour Paul, à mardi.")
    waiting = ask_to_send(person)
    cocoon.wait_eleven_minutes()
    # The refusal of the gateway is the point: the browser writes it in its console.
    person.link_is_cut = True
    allow(person, waiting, "Send", "Envoyer")
    expect(waiting).to_have_attribute("data-status", "expired", timeout=LONG)
    expect(waiting.get_by_role("button")).to_have_count(0)
    person.see(person.t("approval.expiredLine"))
    assert cocoon.left() == []


@pytest.mark.account
def test_a_card_closes_with_its_time(person: Person, cocoon: Cocoon) -> None:
    person.page.clock.install()
    connect(person)
    write_email(person, "Rencontre", "Bonjour Paul, à mardi.")
    waiting = ask_to_send(person)
    expect(waiting.get_by_role("timer")).to_have_count(0)
    person.page.clock.fast_forward("09:00")
    expect(waiting.get_by_role("timer")).to_be_visible()
    person.page.clock.fast_forward("01:30")
    expect(waiting).to_have_attribute("data-status", "expired")
    expect(waiting.get_by_role("button")).to_have_count(0)
    # The gateway has said nothing yet: one can ask again all the same.
    expect(person.composer).to_be_visible()
    assert cocoon.left() == []


@pytest.mark.account
def test_upload_after_a_yes(person: Person, cocoon: Cocoon) -> None:
    connect(person)
    person.visit("")
    person.begin_work("Letter")
    person.work.locator("[contenteditable='true']").first.click()
    person.page.keyboard.type("La bibliothèque ouvre lundi.")
    person.ask(person.pick("Upload this document to Google Drive", "Téléversez ce document dans Google Drive"))
    waiting = card(person)
    expect(waiting).to_contain_text(".docx", timeout=LONG)
    assert cocoon.left() == [], "It left before the yes"
    allow(person, waiting, "Upload", "Téléverser")
    expect(waiting).to_have_attribute("data-status", "done", timeout=LONG)
    [(kind, raw)] = cocoon.left()
    assert kind == "file"
    file = zipfile.ZipFile(io.BytesIO(raw[raw.index(b"PK\x03\x04"):]))
    assert "La bibliothèque ouvre lundi." in re.sub("<[^>]+>", "", file.read("word/document.xml").decode())
