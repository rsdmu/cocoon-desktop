"""Live interactive GUI & visual verification for Cocoon Public Website and Electron Desktop App."""

from __future__ import annotations

import http.server
import os
import pathlib
import re
import socket
import subprocess
import tempfile
import threading
import time
import urllib.request

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
WEBSITE_DIR = REPO_ROOT / "packages" / "website"
DESKTOP_DIR = REPO_ROOT / "packages" / "desktop"
ELECTRON_BIN = REPO_ROOT / "node_modules" / ".bin" / "electron"

FORBIDDEN_MAIN_UI_TERMS = [
    "nanbeige",
    "inkling",
    "qwen4",
    "glimmer",
    "qwen3.5",
    "gguf",
    "llama.cpp",
    "api key",
    "subscription",
    "terminal",
]


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _wait_for_cdp(port: int, timeout_s: float = 20.0) -> str:
    deadline = time.monotonic() + timeout_s
    url = f"http://127.0.0.1:{port}/json/version"
    last_err: Exception | None = None
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return f"http://127.0.0.1:{port}"
        except Exception as exc:
            last_err = exc
        time.sleep(0.25)
    raise RuntimeError(f"Electron CDP endpoint on port {port} did not become ready: {last_err}")


def _screenshot_path(name: str) -> pathlib.Path | None:
    raw = os.environ.get("COCOON_SCREENSHOT_DIR")
    if not raw:
        return None
    out_dir = pathlib.Path(raw)
    out_dir.mkdir(parents=True, exist_ok=True)
    return out_dir / f"{name}.png"


def _launch_chromium(p):
    chrome_paths = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    ]
    for path_str in chrome_paths:
        if pathlib.Path(path_str).is_file():
            return p.chromium.launch(headless=True, executable_path=path_str)
    return p.chromium.launch(headless=True)


def test_public_website_live_browser_journey_en_fr() -> None:
    playwright_sync = pytest.importorskip("playwright.sync_api")

    port = _free_port()

    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(WEBSITE_DIR), **kwargs)

        def log_message(self, format, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), QuietHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    console_errors: list[str] = []
    failed_requests: list[str] = []
    try:
        with playwright_sync.sync_playwright() as p:
            browser = _launch_chromium(p)
            page = browser.new_page(viewport={"width": 1280, "height": 860})
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("requestfailed", lambda req: failed_requests.append(f"{req.url}: {req.failure}"))

            base = f"http://127.0.0.1:{port}"
            page.goto(f"{base}/index.html", wait_until="networkidle")
            assert page.locator("form").count() == 0
            assert "Cocoon" in page.title()
            if (shot := _screenshot_path("website_home_en")) is not None:
                page.screenshot(path=str(shot), full_page=True)

            # Switch to French
            page.locator('.lang-btn[data-lang="fr"]').click()
            page.wait_for_timeout(150)
            assert page.evaluate("document.documentElement.lang") == "fr"
            if (shot := _screenshot_path("website_home_fr")) is not None:
                page.screenshot(path=str(shot), full_page=True)

            # Navigate to Download page (6 platform tabs + 3 RAM tiers: 8 / 16 / 24 GB+)
            page.goto(f"{base}/download.html", wait_until="networkidle")
            page.locator('.lang-btn[data-lang="en"]').click()
            page.wait_for_timeout(150)
            assert page.locator("[data-tier-card]").count() == 3
            assert page.locator(".tab-btn[data-platform]").count() == 6

            page.locator('.tab-btn[data-platform="macos-arm64"]').click()
            page.wait_for_timeout(150)
            for summary in page.locator("#tier-cards-container summary").all():
                summary.click()
            page.wait_for_timeout(100)
            mac_text = page.locator("#tier-cards-container").inner_text()
            assert "Cocoon-small-macos-arm64.dmg" in mac_text
            assert "Cocoon-large-macos-arm64.dmg" in mac_text
            assert "8 GB" in mac_text and "16 GB" in mac_text and "24 GB" in mac_text
            assert "13e6af49" in mac_text  # verified Nanbeige4.3-3B model SHA-256
            if (shot := _screenshot_path("website_download_mac_v2")) is not None:
                page.screenshot(path=str(shot), full_page=True)

            page.locator('.tab-btn[data-platform="windows-x64"]').click()
            page.wait_for_timeout(150)
            win_text = page.locator("#tier-cards-container").inner_text()
            assert "Cocoon-small-win32-x64-setup.exe" in win_text
            if (shot := _screenshot_path("website_download_win_v2")) is not None:
                page.screenshot(path=str(shot), full_page=True)

            page.locator('.tab-btn[data-platform="linux-x64"]').click()
            page.wait_for_timeout(150)
            linux_text = page.locator("#tier-cards-container").inner_text()
            assert "Cocoon-small-linux-x64.tar.gz" in linux_text
            if (shot := _screenshot_path("website_download_linux_v2")) is not None:
                page.screenshot(path=str(shot), full_page=True)

            # Navigate to Help page
            page.goto(f"{base}/help.html", wait_until="networkidle")
            assert page.locator("#install").is_visible()
            assert page.locator("#privacy").is_visible()
            assert page.locator("#undo").is_visible()
            if (shot := _screenshot_path("website_help_en")) is not None:
                page.screenshot(path=str(shot), full_page=True)

            browser.close()
    finally:
        server.shutdown()
        server.server_close()

    assert not console_errors, f"Website console errors: {console_errors}"
    assert not failed_requests, f"Website failed requests: {failed_requests}"


def _words_shown(page) -> str:
    return page.locator("body").inner_text().lower()


def _assert_plain_words(page, where: str) -> None:
    shown = _words_shown(page)
    found = [term for term in FORBIDDEN_MAIN_UI_TERMS if term in shown]
    assert not found, f"Technical words in an ordinary screen ({where}): {found}"


def _connect(chromium, url: str):
    """One that connects while the window is being made may wait for ever: it hangs up after ten seconds and calls again."""
    from playwright.sync_api import TimeoutError as TooLong

    for _ in range(3):
        try:
            return chromium.connect_over_cdp(url, timeout=10_000)
        except TooLong as late:
            trouble = late
    raise trouble


def _first_page(browser, timeout_s: float = 25.0):
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        for ctx in browser.contexts:
            for page in ctx.pages:
                if page.url.startswith("http://127.0.0.1:"):
                    return page
        time.sleep(0.2)
    raise AssertionError("The window did not open the page of the gateway")


def _walk_window(page) -> None:
    """The first run, then each page in both languages: plain words everywhere but in About."""
    page.get_by_test_id("onboarding").wait_for(timeout=20000)
    page.get_by_role("radio", name="English").check(force=True)
    _assert_plain_words(page, "first run")
    # « Look around » is what a computer without the memory for an assistant offers.
    page.get_by_role("button", name=re.compile("^(Start|Later|Look around)$")).click()
    page.get_by_role("heading", name="What do you need?").wait_for()

    pages = ["", "connections", "plugins", "devices", "settings", "settings/writing", "settings/files", "settings/model"]
    for locale, language in (("en", "English"), ("fr", "Français")):
        page.evaluate("location.hash = '#/settings'")
        page.get_by_role("radio", name=language).check(force=True)
        page.locator(f"html[lang^='{locale}']").wait_for(state="attached")
        for where in pages:
            page.evaluate("hash => { location.hash = hash }", f"#/{where}")
            page.locator("h1").first.wait_for()
            page.wait_for_timeout(250)
            _assert_plain_words(page, f"{where or 'home'} in {locale}")
            if (shot := _screenshot_path(f"desktop_{where.replace('/', '_') or 'home'}_{locale}")) is not None:
                page.screenshot(path=str(shot))

    # Without a connection turned on, nothing says it is on.
    page.evaluate("location.hash = '#/connections'")
    page.get_by_text("Google Workspace").first.wait_for()
    assert page.locator("[role='switch']:checked").count() == 0

    # What it is made of is told in one place.
    page.evaluate("location.hash = '#/settings/about'")
    page.locator("h1, h2").first.wait_for()
    for folded in page.locator("details:not([open]) > summary").all():
        folded.click()
    page.get_by_text("llama.cpp").locator("visible=true").first.wait_for()
    about = page.locator("body").inner_text()
    assert "Apache-2.0" in about
    page.get_by_text(re.compile(r"Inkling-2-Mini|Muse-Glimmer")).locator("visible=true").first.wait_for()
    if (shot := _screenshot_path("desktop_about")) is not None:
        page.screenshot(path=str(shot))


def test_electron_desktop_app_live_gui_and_privacy_invariants() -> None:
    playwright_sync = pytest.importorskip("playwright.sync_api")
    # An installed Cocoon, for packaging/try_installer.py: it opens by itself, and what is missing is no reason to skip.
    installed = os.environ.get("COCOON_APP")
    if not installed and not ELECTRON_BIN.exists():
        pytest.skip(f"Electron binary not installed at {ELECTRON_BIN}")
    if not installed and not (DESKTOP_DIR / "dist" / "main" / "main.js").is_file():
        pytest.skip("packages/desktop is not built: npm run build")

    cdp_port = _free_port()
    with tempfile.TemporaryDirectory(prefix="cocoon-electron-gui-", ignore_cleanup_errors=True) as tmp:
        home = pathlib.Path(tmp)
        env = {
            **os.environ,
            "COCOON_DATA_DIR": str(home / "cocoon-data"),
            "COCOON_TIER": "medium",
            "COCOON_MODEL_PATH": str(home / "skip-slow-llm.gguf"),
            "HF_HUB_OFFLINE": "1",
        }
        start = time.monotonic()
        with (home / "electron.log").open("w", encoding="utf-8") as log:
            proc = subprocess.Popen(
                [
                    *([installed] if installed else [str(ELECTRON_BIN), str(DESKTOP_DIR)]),
                    f"--remote-debugging-port={cdp_port}",
                    # Its own profile and a pretend keychain: nothing of the person's is touched.
                    f"--user-data-dir={home / 'profile'}",
                    "--use-mock-keychain",
                    "--password-store=basic",
                ],
                cwd=str(home if installed else REPO_ROOT),
                env=env,
                stdout=log,
                stderr=log,
            )
        troubles: list[str] = []
        try:
            cdp_url = _wait_for_cdp(cdp_port, timeout_s=25.0)
            with playwright_sync.sync_playwright() as p:
                browser = _connect(p.chromium, cdp_url)
                page = _first_page(browser)
                print(f"The page of the window is there after {time.monotonic() - start:.1f} s")
                origin = "/".join(page.url.split("/")[:3])
                page.on("console", lambda msg: troubles.append(f"console: {msg.text}") if msg.type == "error" else None)
                page.on("pageerror", lambda err: troubles.append(f"page error: {err}"))
                page.on(
                    "request",
                    lambda req: troubles.append(f"another place: {req.url}")
                    if req.url.startswith(("http:", "https:")) and not req.url.startswith(origin + "/")
                    else None,
                )
                _walk_window(page)
                browser.close()
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=8)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()

    assert not troubles, "\n".join(troubles)
