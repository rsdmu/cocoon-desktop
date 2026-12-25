"""Opening a file from anywhere: dropped on home, dropped on another page, one that cannot open."""

import base64
import re

from playwright.sync_api import expect

from .journey_composer import drop
from .person import LONG, Person


def conversations(person: Person) -> list[str]:
    """The conversations made and deleted from now on, as the gateway answers."""
    found: list[str] = []
    here = re.compile(r"/api/sessions(/[^/]+)?$")
    person.page.on("response", lambda one: found.append(one.request.method) if one.ok and here.search(one.url) and one.request.method in ("POST", "DELETE") else None)
    return found


def test_a_file_dropped_on_home_opens(person: Person) -> None:
    page = person.page
    body = page.locator("body")
    person.composer.fill("Résume")
    seen = conversations(person)
    # Nothing that opens: it is said, home stays, and no empty conversation is left.
    person.link_is_cut = True
    drop(body, "archive.zip", "application/zip", base64.b64decode("UEsDBAoAAAAAAA=="))
    expect(page.locator(".ct-toast")).to_be_visible(timeout=LONG)
    page.wait_for_timeout(500)
    assert seen in ([], ["POST", "DELETE"])
    seen.clear()
    expect(page.get_by_role("heading", name=person.t("home.title"))).to_be_visible()
    person.link_is_cut = False
    # A document opens, with the words already written.
    drop(body, "Ordre du jour.txt", "text/plain", "La séance commence à 18 h.".encode())
    page.wait_for_url(re.compile("#/s/"), timeout=LONG)
    expect(person.work).to_contain_text("La séance commence à 18 h.", timeout=LONG)
    expect(person.composer).to_have_value("Résume")
    assert seen == ["POST"]


def test_a_file_dropped_on_the_settings_changes_nothing(person: Person) -> None:
    page = person.page
    person.visit("settings")
    expect(page.get_by_role("heading", level=1)).to_have_text(person.t("settings.title"))
    seen = conversations(person)
    prevented = page.evaluate(
        """() => { const data = new DataTransfer(); data.items.add(new File(["x"], "a.txt"));
        return ["dragover", "drop"].map((what) => !document.body.dispatchEvent(
          new DragEvent(what, { bubbles: true, cancelable: true, dataTransfer: data }))); }"""
    )
    assert prevented == [True, True]
    expect(page.locator(".sh-drop")).to_have_count(0)
    assert seen == []


def test_the_size_of_the_page_can_always_be_put_back(person: Person) -> None:
    page = person.page
    person.begin_work("Letter")
    person.button("canvas.more").click()
    page.get_by_role("menuitem", name=person.t("canvas.zoom")).click()
    pane = page.get_by_role("group", name=person.t("canvas.zoom"))
    pane.get_by_role("button", name=person.t("canvas.zoomIn"), exact=True).click()
    # The window is made small afterwards: the way back stays.
    page.set_viewport_size({"width": 700, "height": 900})
    back = pane.get_by_role("button", name=re.compile(re.escape(person.t("canvas.zoomReset"))))
    back.click()
    expect(pane).to_have_count(0)
