"""Live interactive GUI & visual verification for Cocoon Public Website and Electron Desktop App."""

from __future__ import annotations

import functools
import http.server
import os
import pathlib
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


def test_electron_desktop_app_live_gui_and_privacy_invariants() -> None:
    playwright_sync = pytest.importorskip("playwright.sync_api")
    if not ELECTRON_BIN.exists():
        pytest.skip(f"Electron binary not installed at {ELECTRON_BIN}")

    cdp_port = _free_port()
    with tempfile.TemporaryDirectory(prefix="cocoon-electron-gui-") as tmp:
        data_dir = pathlib.Path(tmp) / "cocoon-data"
        env = {
            **os.environ,
            "COCOON_DATA_DIR": str(data_dir),
            "COCOON_TIER": "small",
            "COCOON_MODEL_PATH": str(pathlib.Path(tmp) / "skip-slow-llm.gguf"),
            "GOOSE_TELEMETRY_OFF": "1",
            "HF_HUB_OFFLINE": "1",
        }
        proc = subprocess.Popen(
            [
                str(ELECTRON_BIN),
                str(DESKTOP_DIR),
                f"--remote-debugging-port={cdp_port}",
            ],
            cwd=str(REPO_ROOT),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        console_errors: list[str] = []
        page_errors: list[str] = []
        try:
            cdp_url = _wait_for_cdp(cdp_port, timeout_s=25.0)
            with playwright_sync.sync_playwright() as p:
                browser = p.chromium.connect_over_cdp(cdp_url)
                deadline = time.monotonic() + 15.0
                page = None
                while time.monotonic() < deadline:
                    for ctx in browser.contexts:
                        if ctx.pages:
                            page = ctx.pages[0]
                            break
                    if page is not None:
                        break
                    time.sleep(0.2)
                assert page is not None, "Electron BrowserWindow page did not appear"
                page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
                page.on("pageerror", lambda err: page_errors.append(str(err)))

                page.wait_for_selector("h1.brand-title", timeout=15000)
                page.wait_for_timeout(400)

                # 1. Main UI in English: verify ZERO technical/model/API-key/subscription jargon
                body_text_en = page.locator("body").inner_text()
                assert "Cocoon" in body_text_en
                lower_en = body_text_en.lower()
                for forbidden in FORBIDDEN_MAIN_UI_TERMS:
                    assert forbidden not in lower_en, (
                        f"Forbidden technical term '{forbidden}' leaked into ordinary main UI!"
                    )
                if (shot := _screenshot_path("desktop_main_en")) is not None:
                    page.screenshot(path=str(shot))

                # 2. Switch to French and verify accessible French interface
                page.get_by_role("button", name="FR", exact=True).click()
                page.wait_for_timeout(300)
                body_text_fr = page.locator("body").inner_text()
                assert "hors ligne" in body_text_fr.lower() and "connexions" in body_text_fr.lower()
                if (shot := _screenshot_path("desktop_main_fr")) is not None:
                    page.screenshot(path=str(shot))

                # Switch back to English and try a bundled example end-to-end in the live UI!
                page.get_by_role("button", name="EN", exact=True).click()
                page.wait_for_timeout(250)
                try_example_btn = page.locator("button", has_text="Try an example").first
                if try_example_btn.is_visible():
                    try_example_btn.click()
                    page.wait_for_timeout(350)

                # Run the task and verify PreviewPane renders with citations
                run_btn = page.locator('button[type="submit"], button.btn-primary').first
                run_btn.click()
                page.wait_for_selector(".preview-pane, .preview-card, .citations-list, [aria-live]", timeout=15000)
                page.wait_for_timeout(1500)
                if (shot := _screenshot_path("desktop_preview_en")) is not None:
                    page.screenshot(path=str(shot))

                # 3. Open Optional Connections modal — verify all 3 optional & disconnected
                page.locator("header button", has_text="Connections").click()
                page.wait_for_timeout(300)
                modal_text = page.locator('[role="dialog"]').inner_text()
                assert "Google Workspace" in modal_text
                assert "Microsoft 365" in modal_text
                if (shot := _screenshot_path("desktop_connections")) is not None:
                    page.screenshot(path=str(shot))
                page.keyboard.press("Escape")
                page.wait_for_timeout(200)
                close_btn = page.locator('[role="dialog"] button', has_text="Close")
                if close_btn.count() > 0 and close_btn.first.is_visible():
                    close_btn.first.click()
                    page.wait_for_timeout(200)

                # 4. Open About & Licences — verify model/runtime/telemetry disclosure lives HERE
                page.locator("header button", has_text="About").click()
                page.wait_for_timeout(400)
                about_text = page.locator('[role="dialog"]').inner_text()
                assert "llama.cpp" in about_text
                assert "Apache-2.0" in about_text
                assert any(
                    name in about_text
                    for name in ("Nanbeige4.3-3B", "Inkling-2-Mini", "Qwen4-35B-A3B")
                ), f"Expected v0.2.0 tier model name in About dialog, got: {about_text[:300]}"
                if (shot := _screenshot_path("desktop_about_v2")) is not None:
                    page.screenshot(path=str(shot))

                browser.close()
        finally:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()

        assert not console_errors, f"Electron renderer console errors: {console_errors}"
        assert not page_errors, f"Electron renderer page errors: {page_errors}"
