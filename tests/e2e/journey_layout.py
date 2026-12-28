"""Every page at every width: in reach, named, readable."""

from __future__ import annotations

import pathlib
import re
import shutil

import pytest
from playwright.sync_api import expect

from .journey_outside import state
from .journey_text import LETTERS
from .person import LONG, Person
from .server import ROOT, Cocoon

MEASURE = pathlib.Path(__file__).with_name("measure.js").read_text("utf-8")
TOKENS = ROOT / "packages/kit/src/tokens.css"
PAGES = ["", "connections", "plugins", "devices", "settings", "settings/writing", "settings/files", "settings/shortcuts", "settings/model", "settings/about"]
WIDTHS = [320, 390, 768, 1024, 1440, 2560]


def look(person: Person, where: str, touch: bool = False) -> list[str]:
    # Two frames and the longest movement of a panel.
    person.page.wait_for_timeout(300)
    width = person.page.viewport_size["width"]
    return [f"{where or 'home'} at {width}: {trouble}" for trouble in person.page.evaluate(MEASURE, {"touch": touch})]


@pytest.mark.slow
def test_pages_at_every_width(person: Person) -> None:
    troubles: list[str] = []
    for width in WIDTHS:
        person.page.set_viewport_size({"width": width, "height": 800})
        for page in PAGES:
            person.visit(page)
            expect(person.page.locator("h1").first).to_be_visible()
            troubles += look(person, page)
    assert not troubles, "\n".join(troubles)


@pytest.mark.slow
@pytest.mark.parametrize("kind", ["Letter", "Sheet", "Slides"])
def test_work_at_every_width(people, cocoon: Cocoon, kind: str) -> None:
    # French has the longer words.
    person: Person = people("fr")
    person.begin(cocoon.url)
    person.begin_work(kind)
    expect(person.work).to_be_attached()
    troubles: list[str] = []
    for width in WIDTHS:
        person.page.set_viewport_size({"width": width, "height": 800})
        troubles += look(person, kind)
    assert not troubles, "\n".join(troubles)


@pytest.mark.parametrize("kind", ["Letter", "Sheet", "Slides"])
def test_the_work_keeps_the_height(people, cocoon: Cocoon, locale: str, kind: str) -> None:
    """A phone held sideways, then upright with its keyboard open: half of the window or near it is the work, and one can still ask."""
    person: Person = people(locale, viewport={"width": 844, "height": 390}, is_mobile=True, has_touch=True)
    person.begin(cocoon.url)
    person.begin_work(kind)
    expect(person.work).to_be_visible()
    if kind == "Slides":
        person.button("slides.add", person.work).first.click()
        person.work.get_by_role("textbox", name=person.t("slides.title"), exact=True).fill("Budget")
        # What goes with the words is still said.
        expect(person.page.locator(".ch-chips li")).to_be_visible()
    for width, height, least in ((844, 390, 200), (390, 500, 200)):
        person.page.set_viewport_size({"width": width, "height": height})
        person.page.wait_for_timeout(300)
        assert person.page.locator(".cv-room").bounding_box()["height"] >= least, (width, height)
        for part in (person.composer, person.button("composer.send")):
            expect(part).to_be_in_viewport(ratio=1)
        expect(person.page.locator(".ch-ai")).to_be_visible()
        troubles = look(person, kind, touch=True)
        assert not troubles, "\n".join(troubles)
    # Sideways with the keyboard open, as high as what it leaves: one writes in the work, or one asks.
    person.page.evaluate("document.activeElement.blur()")
    person.page.set_viewport_size({"width": 844, "height": 190})
    person.composer.tap()
    person.page.keyboard.type("Bonjour")
    expect(person.composer).to_be_in_viewport(ratio=1)
    field = person.work.locator("[contenteditable]:visible, .csh-field").first
    field.focus()
    expect(person.composer).to_be_hidden()
    assert person.page.locator(".cv-room").bounding_box()["height"] >= 120
    field.blur()
    expect(person.composer).to_have_value("Bonjour")
    expect(person.composer).to_be_visible()


@pytest.mark.slow
@pytest.mark.parametrize("size", ["sizeLarge", "sizeLarger"])
def test_larger_text(people, cocoon: Cocoon, size: str) -> None:
    """The size a person chose in the settings: nothing cut, nothing out of reach, on a computer and on a phone."""
    person: Person = people("fr")
    person.begin(cocoon.url)
    person.visit("settings")
    person.page.get_by_role("radio", name=person.t(f"settings.{size}"), exact=True).check(force=True)
    troubles: list[str] = []
    for width in (390, 1440):
        person.page.set_viewport_size({"width": width, "height": 800})
        for page in PAGES:
            person.visit(page)
            expect(person.page.locator("h1").first).to_be_visible()
            troubles += look(person, page)
    person.visit("")
    person.begin_work("Letter")
    expect(person.work).to_be_visible()
    for width in (390, 1440):
        person.page.set_viewport_size({"width": width, "height": 800})
        troubles += look(person, "Letter")
    assert not troubles, "\n".join(troubles)


@pytest.mark.parametrize("size", [(720, 450), (640, 360)])
def test_first_run_zoomed_twice(people, cocoon: Cocoon, locale: str, size: tuple[int, int]) -> None:
    """With the assistant still to install, where it will be slow: its download, and the way in without it."""
    person: Person = people(locale, viewport={"width": size[0], "height": size[1]}, device_scale_factor=2)
    state(person, lambda said: said["model"].update(ready=False, installedModelPresent=False, slow=True))
    person.open(cocoon.url)
    person.choose_language()
    for word in ("home.getAndStart", "home.later"):
        expect(person.button(word)).to_be_in_viewport(ratio=1)
    troubles = look(person, "first run")
    assert not troubles, "\n".join(troubles)


@pytest.mark.parametrize("size", [(720, 450), (640, 360)])
def test_zoomed_twice(people, cocoon: Cocoon, size: tuple[int, int]) -> None:
    """A browser zoomed to 200 % on a laptop: half of its window, with a mouse."""
    width, height = size
    person: Person = people("fr", viewport={"width": width, "height": height}, device_scale_factor=2)
    person.open(cocoon.url)
    person.choose_language()
    start = person.button("home.begin").or_(person.button("home.later"))
    expect(start).to_be_in_viewport(ratio=1)
    troubles = look(person, "first run")
    start.click()
    for page in PAGES:
        person.visit(page)
        expect(person.page.locator("h1").first).to_be_visible()
        troubles += look(person, page)
    for kind in ("Letter", "Sheet", "Slides"):
        person.visit("")
        person.begin_work(kind)
        expect(person.page.locator(".cv-room")).to_be_visible()
        expect(person.composer).to_be_in_viewport(ratio=1)
        troubles += look(person, kind)
        if kind == "Sheet":
            grid = person.page.get_by_role("grid").bounding_box()
            second = person.page.locator("[role=gridcell][id$='-A2']").bounding_box()
            assert second["y"] + second["height"] <= grid["y"] + grid["height"], "two rows are whole"
    assert not troubles, "\n".join(troubles)


@pytest.mark.slow
def test_fingers(people, cocoon: Cocoon) -> None:
    person: Person = people("fr", viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    person.begin(cocoon.url)
    troubles: list[str] = []
    for page in PAGES:
        person.visit(page)
        troubles += look(person, page, touch=True)
    person.visit("")
    person.begin_work("Letter")
    expect(person.composer).to_be_visible()
    troubles += look(person, "conversation", touch=True)
    expect(person.work).to_be_visible()
    troubles += look(person, "text", touch=True)
    assert not troubles, "\n".join(troubles)


def test_each_press_is_its_own(person: Person) -> None:
    """Beside « Reject » is not « Accept »: measured where a change waits, and where all is quiet."""
    person.open_file(ROOT / LETTERS[person.locale])
    person.ask(person.pick("Make this letter more formal", "Rendez cette lettre plus formelle"))
    expect(person.page.get_by_test_id("cv-review")).to_be_visible(timeout=LONG)
    person.answered()
    troubles: list[str] = []
    for width in (1440, 1024, 390):
        person.page.set_viewport_size({"width": width, "height": 800})
        troubles += look(person, "changes")
    assert not troubles, "\n".join(troubles)


def test_the_bar_of_a_document_stays_in_place(person: Person, tmp_path: pathlib.Path) -> None:
    """« Save » comes and goes: no icon beside it moves under the hand."""
    person.open_file(pathlib.Path(shutil.copy(ROOT / LETTERS[person.locale], tmp_path / "letter.docx")))
    icons = [person.button(key, person.work) for key in ("canvas.undo", "text.table", "canvas.earlier", "canvas.more")]
    places = lambda: [icon.bounding_box() for icon in icons]
    before = places()
    person.write("Hello ")
    expect(person.work.get_by_test_id("cv-save")).to_be_visible()
    assert places() == before
    person.save_copy()
    expect(person.work.get_by_test_id("cv-save")).to_have_count(0)
    assert places() == before


def test_focus_is_seen(person: Person) -> None:
    page = person.page
    unseen = []
    for _ in range(14):
        page.keyboard.press("Tab")
        page.wait_for_timeout(150)  # the colours have settled
        told = page.evaluate(
            """() => { const node = document.activeElement;
            if (!node || node === document.body) return null;
            for (let at = node; at && at !== document.body; at = at.parentElement) {
              const style = getComputedStyle(at);
              if ((style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 1) || (style.boxShadow !== 'none' && at === node)) return null;
              // The line one writes on: its pixels are at full ink with the focus, at half without.
              const line = getComputedStyle(at, '::after');
              if (at.querySelector(':scope > textarea') && line.backgroundImage !== 'none' && line.opacity === '1') return null;
              if (at !== node && !at.matches(':focus-within')) break;
            }
            return node.outerHTML.slice(0, 120); }"""
        )
        if told:
            unseen.append(told)
    assert not unseen, "\n".join(unseen)


# Contrast, from the tokens ---------------------------------------------------

Colour = tuple[float, float, float, float]


def _colour(value: str) -> Colour | None:
    if match := re.fullmatch(r"#([0-9a-f]{3}|[0-9a-f]{6})", value, re.IGNORECASE):
        text = match[1] if len(match[1]) == 6 else "".join(c * 2 for c in match[1])
        return (*(int(text[i : i + 2], 16) for i in (0, 2, 4)), 1.0)  # type: ignore[return-value]
    if match := re.fullmatch(r"rgb\((\d+) (\d+) (\d+) / ([\d.]+)\)", value):
        return (float(match[1]), float(match[2]), float(match[3]), float(match[4]))
    return None


def _over(front: Colour, back: Colour) -> Colour:
    alpha = front[3]
    return (*(front[i] * alpha + back[i] * (1 - alpha) for i in range(3)), 1.0)  # type: ignore[return-value]


def _light(colour: Colour) -> float:
    parts = [(c / 255) / 12.92 if c / 255 <= 0.04045 else ((c / 255 + 0.055) / 1.055) ** 2.4 for c in colour[:3]]
    return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]


def contrast(front: Colour, back: Colour) -> float:
    high, low = sorted((_light(_over(front, back)), _light(back)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def tokens() -> dict[str, dict[str, Colour]]:
    css = re.sub(r"/\*.*?\*/", "", TOKENS.read_text("utf-8"), flags=re.DOTALL)
    themes: dict[str, dict[str, Colour]] = {"light": {}, "dark": {}}
    for selector, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        theme = "dark" if "dark" in selector else "light"
        for name, value in re.findall(r"--ct-([\w-]+):\s*([^;]+);", body):
            if colour := _colour(value.strip()):
                themes[theme].setdefault(name, colour)
    themes["dark"] = {**themes["light"], **themes["dark"]}
    return themes


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_words_are_readable(theme: str) -> None:
    colours = tokens()[theme]
    pairs = [(ink, ground) for ink in ("ink", "ink-2", "ink-3") for ground in ("bg", "canvas", "surface", "sunken")]
    pairs += [(tone, ground) for tone in ("danger", "warning", "success", "info") for ground in ("bg", "surface", f"{tone}-soft")]
    pairs += [("on-solid", "solid"), ("on-tip", "tip"), ("ink", "accent-soft"), ("ink", "success-soft")]
    pairs += [(ink, f"cell-{colour}") for ink in ("ink", "ink-2", "danger") for colour in ("red", "yellow", "green")]
    weak = [f"{ink} on {ground}: {contrast(colours[ink], colours[ground]):.2f}" for ink, ground in pairs if contrast(colours[ink], colours[ground]) < 4.5]
    # What is pressed or under the pointer lies over a ground.
    for ink in ("ink", "ink-2"):
        for laid in ("hover", "press"):
            ground = _over(colours[laid], colours["bg"])
            if contrast(colours[ink], ground) < 4.5:
                weak.append(f"{ink} on {laid}: {contrast(colours[ink], ground):.2f}")
    assert not weak, "\n".join(weak)
