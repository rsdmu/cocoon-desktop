"""An email: what Cocoon proposes for its subject, the message it answers, the copy, the way to an account."""

from __future__ import annotations

import re

from playwright.sync_api import expect

from .person import LONG, Person
from .server import ROOT

RECEIVED = {"en": ("examples/en/citizen-inquiry.eml", "Claire Martin"), "fr": ("examples/fr/demande-citoyenne.eml", None)}


def test_a_proposed_subject_and_address(person: Person) -> None:
    """Nothing changes before the yes; the yes changes that line and leaves the others."""
    page = person.page
    person.begin_work("Email")
    subject = person.work.get_by_role("textbox", name=person.t("email.subject"), exact=True)
    subject.fill("Lundi")
    body = person.work.locator("[contenteditable='true']").last
    body.fill("Bonjour Paul, à mardi.")
    review = page.get_by_role("toolbar", name=person.t("canvas.review"))
    for asked, name in (
        (person.pick("Change the subject to Rencontre", "Change l’objet pour Rencontre"), "Rencontre"),
        (person.pick("Add paul@example.com to the recipients", "Ajoute paul@example.com aux destinataires"), "paul@example.com"),
    ):
        person.ask(asked)
        person.answered()
        proposal = person.work.get_by_role("region", name=person.t("email.proposed"), exact=True)
        expect(proposal).to_contain_text(name, timeout=LONG)
        expect(subject).to_have_value("Lundi" if name == "Rencontre" else "Rencontre")
        person.button("canvas.accept", review).click()
        expect(proposal).to_have_count(0)
    expect(subject).to_have_value("Rencontre")
    expect(person.button("email.remove", person.work, name="paul@example.com")).to_be_visible()
    expect(body).to_contain_text("Bonjour Paul, à mardi.")
    page.reload()
    expect(subject).to_have_value("Rencontre")


def test_the_copy_and_the_way_to_an_account(person: Person) -> None:
    page = person.page
    page.context.grant_permissions(["clipboard-read", "clipboard-write"])
    person.begin_work("Email")
    person.work.locator("[contenteditable='true']").last.fill("Bonjour Paul, à mardi.")
    person.button("email.copy", person.work).click()
    expect(person.button("email.copied", person.work)).to_be_visible()
    assert page.evaluate("() => navigator.clipboard.readText()").strip() == "Bonjour Paul, à mardi."
    person.work.get_by_role("link", name=person.t("email.connect"), exact=True).click()
    page.wait_for_url(re.compile("#/connections"))
    expect(page.get_by_role("heading", level=1)).to_be_visible()


def test_the_message_it_answers(person: Person) -> None:
    """Folded under the reply; pressed, it is read whole."""
    file = ROOT / RECEIVED[person.locale][0]
    person.open_file(file)
    person.ask(person.pick("Write a reply to this email", "Rédige une réponse à ce courriel"))
    person.answered()
    received = person.work.locator("details")
    expect(received).to_be_visible(timeout=LONG)
    text = received.locator("div")
    expect(text).to_be_hidden()
    received.locator("summary").click()
    expect(text).to_be_visible()
    line = next(line for line in file.read_text("utf-8").split("\n\n", 1)[1].splitlines() if len(line) > 25)
    expect(text).to_contain_text(line)
    received.locator("summary").click()
    expect(text).to_be_hidden()
