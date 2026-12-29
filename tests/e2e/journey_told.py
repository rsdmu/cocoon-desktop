"""What stands under a request and an answer. What the scripted assistant never says is put in the words of the gateway."""

from __future__ import annotations

import re
from collections.abc import Callable

from playwright.sync_api import expect

from .journey_home import ask_from_home
from .person import LONG, Person


def told(person: Person, change: Callable[[dict], None]) -> None:
    """The last answer as the gateway would give it with `change` done to it, after a reload."""

    def with_change(route) -> None:
        answer = route.fetch()
        said = answer.json()
        if "messages" in said:
            change(said["messages"][-1])
        route.fulfill(response=answer, json=said)

    person.page.route(re.compile(r"/api/sessions/[^/?]+$"), with_change)
    person.page.reload()
    expect(person.composer).to_be_visible(timeout=LONG)


def refuse(code: str) -> Callable[[dict], None]:
    def change(message: dict) -> None:
        message.update(text="", status="failed", error={"code": code, "message": {"en": "It stopped.", "fr": "Tout s’est arrêté."}})

    return change


def test_an_answer_that_failed_is_asked_again(person: Person) -> None:
    page = person.page
    ask_from_home(person, "Question alpha")
    answer = person.talk.locator("li:not([data-mine])[data-message]").last
    good = answer.inner_text()
    told(person, refuse("model_failed"))
    expect(answer).to_contain_text(person.t("chat.failedModel"))
    page.unroute_all()
    person.button("chat.tryAgain", answer).click()
    person.answered()
    expect(answer).to_contain_text(good.splitlines()[0])
    expect(answer).not_to_contain_text(person.t("chat.failedModel"))


def test_a_file_that_is_not_allowed(person: Person) -> None:
    ask_from_home(person, "Question alpha")
    told(person, refuse("not_allowed"))
    person.button("chat.fileAccess", person.talk).click()
    person.page.wait_for_url(re.compile("#/settings/files"))
    expect(person.page.get_by_role("heading", level=1)).to_be_visible()


def test_a_failed_step_and_many_sources_unfold(person: Person) -> None:
    ask_from_home(person, "Question alpha")

    def change(message: dict) -> None:
        now = message["createdAt"]
        message["steps"] = [
            {"id": "a", "kind": "read", "label": {"en": "Reading alpha", "fr": "Lecture d’alpha"}, "status": "done", "startedAt": now},
            {"id": "b", "kind": "search", "label": {"en": "Searching beta", "fr": "Recherche de beta"}, "status": "failed", "startedAt": now},
        ]
        message["citations"] = [{"sourcePath": f"/tmp/{n}.pdf", "fileName": f"report-{n}.pdf", "location": "page 1", "excerpt": "x"} for n in range(7)]

    told(person, change)
    line = person.button("chat.stepsFailed", person.talk)
    steps = person.talk.get_by_role("list", name=person.t("chat.stepsDone"))
    expect(line).to_have_attribute("aria-expanded", "false")
    expect(steps).to_have_count(0)
    line.click()
    expect(steps.get_by_role("listitem")).to_have_count(2)
    line.click()
    expect(steps).to_have_count(0)

    sources = person.talk.get_by_role("list", name=person.t("chat.sources")).get_by_text(re.compile("report-"))
    expect(sources).to_have_count(4)
    person.button("chat.moreSources", person.talk, n=3).click()
    expect(sources).to_have_count(7)
    person.button("chat.fewerSources", person.talk).click()
    expect(sources).to_have_count(4)


def test_an_answer_is_copied_without_the_marks_of_its_sources(person: Person) -> None:
    page = person.page
    person.with_clipboard()
    ask_from_home(person, "Question alpha")

    def change(message: dict) -> None:
        message["text"] = "The rent is **$1,240** [1]. Heating is included [2]\n\n- Due on the 1st [1][2]\n- Paid by cheque [2]."
        message["citations"] = [{"sourcePath": "/tmp/lease.pdf", "fileName": "lease.pdf", "location": f"page {n}", "excerpt": "x"} for n in (1, 2)]

    told(person, change)
    answer = person.talk.locator("li:not([data-mine])[data-message]").last
    # They are read on the screen.
    expect(answer).to_contain_text("$1,240 [1].")
    answer.hover()
    person.button("chat.copy", answer).click()
    expect(person.button("chat.copied", answer)).to_be_visible()
    held = page.evaluate("""async () => { const [one] = await navigator.clipboard.read();
      return [await (await one.getType("text/plain")).text(), await (await one.getType("text/html")).text()] }""")
    assert held[0] == "The rent is $1,240. Heating is included\n\n- Due on the 1st\n- Paid by cheque."
    assert "<strong>$1,240</strong>." in held[1] and "[" not in held[1]
    # By hand too: the words are selected, then copied with the keys.
    page.evaluate("() => { const all = document.querySelectorAll('.ch-md'); getSelection().selectAllChildren(all[all.length - 1]) }")
    page.keyboard.press("ControlOrMeta+c")
    by_hand = page.evaluate("() => navigator.clipboard.readText()")
    assert "The rent is $1,240. Heating is included" in by_hand and "[" not in by_hand, by_hand


def test_a_conversation_is_read_again(person: Person) -> None:
    page = person.page
    ask_from_home(person, "Question alpha")
    person.link_is_cut = True
    here = re.compile(r"/api/sessions/[^/?]+$")
    page.route(here, lambda route: route.fulfill(status=500, json={"error": {}}))
    page.reload()
    person.see(person.t("shell.goneTitle"), timeout=LONG)
    page.unroute(here)
    person.button("shell.again").click()
    expect(person.talk.locator("[data-mine]")).to_contain_text("Question alpha")


def test_the_passage_a_request_is_about(person: Person) -> None:
    """Pressed on the request, it brings the passage back in sight."""
    page = person.page
    person.begin_work("Letter")
    paper = person.work.locator("[contenteditable='true']").first
    paper.click()
    for number in range(40):
        page.keyboard.type(f"Ligne {number}")
        page.keyboard.press("Enter")
    first, last = (person.work.get_by_text(f"Ligne {number}", exact=True) for number in (0, 39))
    first.click(click_count=3)
    expect(page.get_by_test_id("composer-selection")).to_contain_text("Ligne 0")
    person.ask(person.pick("What does it mean?", "Qu’est-ce que cela veut dire?"))
    person.answered()
    last.scroll_into_view_if_needed()
    expect(first).not_to_be_in_viewport()
    person.button("canvas.earlier").click()
    person.talk.locator("[data-mine]").last.get_by_role("button", name=re.compile("Ligne 0")).click()
    expect(first).to_be_in_viewport()


def test_the_assistant_is_not_there(person: Person) -> None:
    """Said on every page but home, and it leads to where it is installed."""
    page = person.page

    def without(route) -> None:
        answer = route.fetch()
        said = answer.json()
        said["model"].update(ready=False, installedModelPresent=False)
        route.fulfill(response=answer, json=said)

    page.route("**/api/state", without)
    page.reload()
    person.visit("plugins")
    page.get_by_role("link", name=person.t("shell.notReady"), exact=True).click()
    page.wait_for_url(re.compile("#/settings/model"))
    expect(page.get_by_role("heading", level=1)).to_be_visible()


def test_what_is_still_to_be_read_is_said(person: Person) -> None:
    ask_from_home(person, "Question alpha")
    for left, words in ((2016, person.pick("2,016 files are still to be read. Ask again", "Il reste 2\u202f016 fichiers à lire. Redemandez")), (1, person.pick("One file is still to be read.", "Il reste un fichier à lire."))):
        told(person, lambda message, left=left: message.update(filesLeft=left))
        expect(person.talk.get_by_text(re.compile(re.escape(words).replace("\u202f", r"\s")))).to_have_count(1)
        person.page.unroute_all()


def test_what_could_not_be_read_is_named(person: Person) -> None:
    ask_from_home(person, "Question alpha")
    for names, more, words in ((["page-1.pdf"], 0, person.pick("Cocoon could not read page-1.pdf.", "Cocoon n’a pas pu lire page-1.pdf.")), (["page-1.pdf", "page-2.pdf"], 3, person.pick("page-2.pdf and 3 more.", "page-2.pdf et 3 de plus."))):
        told(person, lambda message, unread={"names": names, "more": more}: message.update(filesUnread=unread))
        expect(person.talk.get_by_text(words)).to_have_count(1)
        person.page.unroute_all()


def test_the_assistant_gets_ready_while_one_writes(person: Person) -> None:
    """Once a minute at most, never at each word."""
    asked: list[str] = []
    person.page.on("request", lambda request: asked.append(request.method) if request.url.endswith("/api/model/warm") else None)
    person.composer.click()
    person.page.wait_for_timeout(300)
    assert asked == []
    person.page.keyboard.type("Bonjour à tous")
    person.composer.fill("")
    person.page.keyboard.type("Encore")
    person.page.wait_for_timeout(300)
    assert asked == ["POST"]
    # Back to the same words later: it may have been put away meanwhile.
    person.page.evaluate("() => { const now = performance.now.bind(performance); performance.now = () => now() + 61000; }")
    person.page.keyboard.type(" plus tard")
    person.page.wait_for_timeout(300)
    assert asked == ["POST", "POST"]
