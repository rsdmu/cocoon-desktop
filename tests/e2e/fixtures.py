"""One gateway and one browser context a journey; one browser for all."""

from __future__ import annotations

import os
import pathlib
from collections.abc import Callable, Iterator

import pytest

from .person import Person, meet
from .server import WITH_ACCOUNT, Cocoon, missing

BROWSERS = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
]


# A module and not the session: another file may start a Playwright of its own.
@pytest.fixture(scope="module")
def browser() -> Iterator[object]:
    from playwright.sync_api import sync_playwright

    # `COCOON_BROWSER`: `firefox` or `webkit` (the engine of Safari), once `playwright install` has brought it.
    engine = os.environ.get("COCOON_BROWSER", "chromium")
    path = next((path for path in BROWSERS if pathlib.Path(path).is_file()), None) if engine == "chromium" else None
    with sync_playwright() as playwright:
        running = getattr(playwright, engine).launch(headless=True, executable_path=path)
        yield running
        running.close()


@pytest.fixture
def cocoon(tmp_path: pathlib.Path, request: pytest.FixtureRequest) -> Iterator[Cocoon]:
    if why := missing():
        pytest.skip(why)
    server = Cocoon(tmp_path / "cocoon", *([WITH_ACCOUNT] if request.node.get_closest_marker("account") else []))
    server.start()
    yield server
    server.stop()


@pytest.fixture(params=["en", "fr"])
def locale(request: pytest.FixtureRequest) -> str:
    return request.param


@pytest.fixture
def people(browser, cocoon: Cocoon, request: pytest.FixtureRequest) -> Iterator[Callable[..., Person]]:
    """Makes persons, each with a browser of their own, and checks at the end that nothing broke behind them.
    It leans on `cocoon` so that the pages close before the gateway does."""
    met: list[tuple[object, Person]] = []

    def make(locale: str, **options: object) -> Person:
        context, person = meet(browser, locale, **options)
        met.append((context, person))
        return person

    yield make
    folder = os.environ.get("COCOON_SCREENSHOT_DIR")
    for index, (context, person) in enumerate(met):
        if folder and not person.page.is_closed():
            pathlib.Path(folder).mkdir(parents=True, exist_ok=True)
            name = request.node.name.replace("/", "-")
            person.page.screenshot(path=str(pathlib.Path(folder) / f"{name}-{index}.png"))
        context.close()
    for _, person in met:
        person.fine()


@pytest.fixture
def person(people, cocoon: Cocoon, locale: str) -> Person:
    """Someone who is past the first run, at home, with nothing done yet."""
    someone = people(locale)
    someone.begin(cocoon.url)
    return someone
