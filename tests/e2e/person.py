"""What a person does and sees in a page, by the names they read."""

from __future__ import annotations

import functools
import json
import os
import pathlib
import re
import subprocess
import sys
from urllib.parse import urlsplit

import pytest
from playwright.sync_api import Browser, BrowserContext, Locator, Page, expect

from .server import ROOT

# A busy machine answers late: COCOON_E2E_PATIENCE=4 waits four times longer.
PATIENCE = float(os.environ.get("COCOON_E2E_PATIENCE", "1"))
WAIT = int(8_000 * PATIENCE)
LONG = int(20_000 * PATIENCE)
expect.set_options(timeout=WAIT)
# On a Mac « Home » and « End » move the page and not the caret, except in Chrome.
LINE_START, LINE_END = ("Meta+ArrowLeft", "Meta+ArrowRight") if sys.platform == "darwin" else ("Home", "End")
TAGS = {"en": "en-CA", "fr": "fr-CA"}


@functools.cache
def all_words() -> dict[str, dict[str, dict[str, str]]]:
    script = pathlib.Path(__file__).with_name("words.mjs")
    done = subprocess.run(["node", str(script)], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", check=True)
    return json.loads(done.stdout)


class Person:
    """A page, a language, and the list of everything that went wrong behind it."""

    def __init__(self, page: Page, locale: str) -> None:
        self.page = page
        self.locale = locale
        self.origin = ""
        self.troubles: list[str] = []
        # While the link is cut on purpose, the browser itself writes about failed requests.
        self.link_is_cut = False
        page.set_default_timeout(WAIT)
        page.on("console", self._console)
        page.on("pageerror", self._broke)
        page.on("request", self._request)

    def _broke(self, error) -> None:
        # Said by the engine of Safari where the others are silent: a size is only told one frame later.
        if "ResizeObserver loop completed" not in str(error):
            self.troubles.append(f"page error: {error}")

    def _console(self, message) -> None:
        if message.type != "error" or (self.link_is_cut and "Failed to load resource" in message.text):
            return
        self.troubles.append(f"console: {message.text} ({message.location.get('url', '')})")

    def _request(self, request) -> None:
        parts = urlsplit(request.url)
        if parts.scheme in ("http", "https", "ws", "wss") and f"{parts.scheme}://{parts.netloc}" != self.origin:
            self.troubles.append(f"request to another place: {request.url}")

    # Words ------------------------------------------------------------------

    def t(self, key: str, **values: object) -> str:
        """`t("canvas.saveCopy")`: the words of the interface in the language of this person."""
        area, name = key.split(".", 1)
        text = all_words()[area][self.locale][name]
        return re.sub(r"\{(\w+)\}", lambda m: str(values.get(m[1], m[0])), text)

    def pick(self, en: str, fr: str) -> str:
        return fr if self.locale == "fr" else en

    # Places -----------------------------------------------------------------

    @property
    def work(self) -> Locator:
        return self.page.get_by_role("main")

    @property
    def talk(self) -> Locator:
        return self.page.get_by_role("region", name=self.t("shell.requests"), exact=True).first

    @property
    def composer(self) -> Locator:
        return self.page.get_by_role("textbox", name=self.t("composer.label"), exact=True)

    @property
    def dialog(self) -> Locator:
        return self.page.get_by_role("dialog").last

    def button(self, key: str, within: Locator | Page | None = None, **values: object) -> Locator:
        return (within or self.page).get_by_role("button", name=self.t(key, **values), exact=True)

    def see(self, text: str | re.Pattern[str], within: Locator | Page | None = None, timeout: int = WAIT) -> None:
        expect((within or self.page).get_by_text(text).first).to_be_visible(timeout=timeout)

    # Acts -------------------------------------------------------------------

    def open(self, url: str) -> None:
        parts = urlsplit(url)
        self.origin = f"{parts.scheme}://{parts.netloc}"
        self.page.goto(url)

    def begin(self, url: str) -> None:
        """Opens Cocoon for the first time, in this person's language, and leaves the first run."""
        self.open(url)
        self.choose_language()
        self.button("home.begin").or_(self.button("home.later")).click()
        expect(self.composer).to_be_visible()

    def choose_language(self) -> None:
        self.page.get_by_role("radio", name=self.pick("English", "Français")).check(force=True)
        expect(self.page.locator("html")).to_have_attribute("lang", re.compile(f"^{self.locale}"))

    def visit(self, page: str) -> None:
        """A page by its address, as a bookmark or the back button does."""
        self.page.evaluate("hash => { location.hash = hash }", f"#/{page}")

    def begin_work(self, kind: str) -> None:
        """A blank document, from the menu of home. `kind`: the word of `home.start…`."""
        self.button("composer.attach").click()
        self.page.get_by_role("menuitem", name=self.t(f"home.start{kind}"), exact=True).click()
        self.page.wait_for_url(re.compile("#/s/"), timeout=LONG)

    def ask(self, text: str) -> None:
        self.composer.fill(text)
        self.button("composer.send").click()

    def answered(self, timeout: int = LONG) -> None:
        """The answer came to its end: nothing left to stop."""
        expect(self.talk.locator("li:last-child[data-status='done']:not([data-mine])").last).to_be_attached(timeout=timeout)
        expect(self.button("composer.stop")).to_have_count(0, timeout=timeout)

    def press_open(self) -> None:
        self.button("composer.attach").click()
        self.page.get_by_role("menuitem", name=self.t("home.openFile"), exact=True).click()

    def open_file(self, path: pathlib.Path) -> None:
        """Opens a file from home, with the picker of the browser."""
        with self.page.expect_file_chooser() as chooser:
            self.press_open()
        chooser.value.set_files(path)
        self.page.wait_for_url(re.compile("#/s/"), timeout=LONG)
        expect(self.work).to_be_visible(timeout=LONG)

    def hold(self, button: Locator) -> None:
        """Keeps it pressed, as asked for what cannot be undone."""
        button.scroll_into_view_if_needed()
        button.hover()
        self.page.wait_for_timeout(300)
        self.page.mouse.down()
        self.page.wait_for_timeout(1500)
        self.page.mouse.up()

    def until(self, script: str, *args: object) -> None:
        """Waits for a function of the page to say yes. The page refuses `eval`, so it is asked again from here."""
        for _ in range(int(WAIT / 100)):
            if self.page.evaluate(script, *args):
                return
            self.page.wait_for_timeout(100)
        raise AssertionError(f"Never true: {script}")

    @property
    def engine(self) -> str:
        return self.page.context.browser.browser_type.name

    def with_clipboard(self) -> None:
        """The test reads and writes the clipboard: only Chromium lets it."""
        if self.engine != "chromium":
            pytest.skip("The clipboard is only read in Chromium")
        self.page.context.grant_permissions(["clipboard-read", "clipboard-write"])

    def wire(self):
        """Fingers and input methods, as the system sends them."""
        if self.engine != "chromium":
            pytest.skip("Only Chromium can be sent these")
        return self.page.context.new_cdp_session(self.page)

    def write(self, words: str) -> None:
        """In the text that is open, with the keys: `fill` writes the page of Firefox in a way no person can."""
        self.work.locator("[contenteditable='true']").first.click()
        self.page.keyboard.type(words)

    def save_copy(self) -> None:
        """Saves with the one solid act of the work, whichever name it has now."""
        name = re.compile(f"^({re.escape(self.t('canvas.save'))}|{re.escape(self.t('canvas.saveCopy'))})$")
        self.work.get_by_role("button", name=name).first.click()
        self.see(re.compile(re.escape(self.t("canvas.savedAs", file=""))), timeout=LONG)

    def fine(self) -> None:
        assert not self.troubles, "\n".join(self.troubles)


def meet(browser: Browser, locale: str, **options: object) -> tuple[BrowserContext, Person]:
    settings = {"viewport": {"width": 1440, "height": 900}, "locale": TAGS[locale], "reduced_motion": "reduce", **options}
    context = browser.new_context(**settings)
    if browser.browser_type.name == "webkit":
        # Without a script of its own in the page, about one `fill` in a hundred just after the first run writes nothing there.
        context.add_init_script("0")
    return context, Person(context.new_page(), locale)
