"""The real window, with a meeting being recorded: it is not closed without a word, and the computer stays awake.

The microphone is the pretend one of Chromium, the voice a program that counts bytes. The box of the system cannot be
pressed by a test: a small file answers in its place, and writes down what it was asked.
"""

from __future__ import annotations

import json
import os
import pathlib
import shutil
import signal
import subprocess
import sys
import time
import urllib.request

import pytest

from test_ui_and_website_visual import DESKTOP_DIR, ELECTRON_BIN, REPO_ROOT, _connect, _first_page, _free_port

INSTEAD = """
import fs from "node:fs";
import electron from "electron";
const { app, BrowserWindow, dialog, powerSaveBlocker, safeStorage, systemPreferences } = electron;
const say = (what) => fs.appendFileSync(process.env.SAID, JSON.stringify(what) + "\\n");
const answers = [0, 1];
dialog.showMessageBox = async (_window, { message, detail, buttons }) => { say({ asked: message, detail, buttons }); return { response: answers.shift() ?? 1 }; };
const [start, stop] = [powerSaveBlocker.start.bind(powerSaveBlocker), powerSaveBlocker.stop.bind(powerSaveBlocker)];
powerSaveBlocker.start = (kind) => { const id = start(kind); say({ awake: powerSaveBlocker.isStarted(id), kind }); return id; };
powerSaveBlocker.stop = (id) => { stop(id); say({ awake: powerSaveBlocker.isStarted(id) }); };
if (systemPreferences.askForMediaAccess) systemPreferences.askForMediaAccess = async () => true;
// The key stays in a file, so that the test can read what was kept.
safeStorage.isEncryptionAvailable = () => false;
// Nothing comes before what the person does on this computer.
const quietly = BrowserWindow.prototype.showInactive;
BrowserWindow.prototype.show = function () { return quietly.call(this); };
BrowserWindow.prototype.focus = () => undefined;
app.on("browser-window-created", (_event, window) => {
  // As its red button or the menu would.
  process.on("SIGUSR2", () => (process.env.HOW === "quit" ? app.quit() : window.close()));
  window.on("closed", () => say({ window: "closed" }));
});
await import(process.env.MAIN);
"""


def _until(check, what: str, seconds: float = 20):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if (found := check()):
            return found
        time.sleep(0.1)
    raise AssertionError(what)


def _has_page(port: int) -> bool:
    """One that connects while the window is being made may wait for ever."""
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list", timeout=2) as answer:
            return any(one["type"] == "page" and one["url"].startswith("http://127.0.0.1:") for one in json.load(answer))
    except OSError:
        return False


@pytest.mark.skipif(sys.platform == "win32", reason="the window is closed by a signal")
@pytest.mark.parametrize("how", ["close", "quit"])
def test_the_window_is_not_closed_under_a_meeting(tmp_path: pathlib.Path, how: str) -> None:
    playwright_sync = pytest.importorskip("playwright.sync_api")
    if not ELECTRON_BIN.exists() or not (DESKTOP_DIR / "dist" / "main" / "main.js").is_file():
        pytest.skip("No window here: npm ci, then npm run build")
    voice, data, said = tmp_path / "voice", tmp_path / "data", tmp_path / "said"
    manifest = subprocess.run(["node", str(REPO_ROOT / "tests/gateway/_voice.mjs"), str(voice)], check=True, capture_output=True, text=True).stdout
    (data / "models" / "voice").mkdir(parents=True)
    for name in ("voice.gguf", "ears.gguf"):
        shutil.copy(voice / name, data / "models" / "voice" / name)
    (tmp_path / "main.mjs").write_text(INSTEAD, encoding="utf-8")
    port = _free_port()
    env = {
        **os.environ, "COCOON_DATA_DIR": str(data), "COCOON_MODEL": "scripted", "COCOON_VOICE_MANIFEST": manifest, "SAID": str(said), "HOW": how,
        "MAIN": (DESKTOP_DIR / "dist" / "main" / "main.js").as_uri(),
    }
    heard = lambda: [json.loads(line) for line in said.read_text(encoding="utf-8").splitlines()] if said.exists() else []  # noqa: E731
    with (tmp_path / "log").open("w", encoding="utf-8") as log:
        program = subprocess.Popen(
            [str(ELECTRON_BIN), str(tmp_path / "main.mjs"), f"--remote-debugging-port={port}", f"--user-data-dir={tmp_path / 'profile'}",
             "--use-mock-keychain", "--password-store=basic", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
            cwd=REPO_ROOT, env=env, stdout=log, stderr=log,
        )
    try:
        with playwright_sync.sync_playwright() as p:
            _until(lambda: _has_page(port), "no window", 40)
            page = _first_page(_connect(p.chromium, f"http://127.0.0.1:{port}"))
            page.get_by_test_id("onboarding").wait_for(timeout=20_000)
            page.get_by_role("radio", name="English").check(force=True)
            page.get_by_role("button", name="Start").or_(page.get_by_role("button", name="Later")).or_(page.get_by_role("button", name="Look around")).first.click()
            page.get_by_role("button", name="Add", exact=True).first.click()
            page.get_by_role("menuitem", name="Record a meeting").click()
            _until(lambda: {"awake": True, "kind": "prevent-app-suspension"} in heard(), "the computer may sleep")
            time.sleep(3)

            program.send_signal(signal.SIGUSR2)
            question = _until(lambda: next((one for one in heard() if "asked" in one), None), "closed without a word")
            assert question["asked"] == "A meeting is being recorded." and question["buttons"] == ["Keep recording", "Pause and close"]
            time.sleep(1)
            assert {"window": "closed"} not in heard(), "the person chose to go on"
            assert heard()[-1] == question, "the computer stays awake"

            program.send_signal(signal.SIGUSR2)
            _until(lambda: {"window": "closed"} in heard() if how == "close" else program.poll() is not None, "the window stays")
    finally:
        program.terminate()
        try:
            program.wait(timeout=10)
        except subprocess.TimeoutExpired:
            program.kill()
            program.wait()
    # Awake no longer, and only then closed: the meeting was on hold first, with what was said until the end.
    assert [one for one in heard() if "asked" not in one][1:2] == [{"awake": False}]
    read = subprocess.run(
        ["node", "--input-type=module", "-e", f"""
          const {{ createVault }} = await import({json.dumps((REPO_ROOT / "packages/gateway/dist/vault.js").as_uri())});
          const {{ createFileKeeper }} = await import({json.dumps((REPO_ROOT / "packages/gateway/dist/keeper.js").as_uri())});
          const vault = createVault({{ dir: {json.dumps(str(data / "vault"))}, keeper: createFileKeeper({json.dumps(str(data))}) }});
          console.log(JSON.stringify(vault.list("recordings").map((name) => vault.read(name).recording)));
        """], check=True, capture_output=True, text=True,
    ).stdout
    [meeting] = json.loads(read)
    assert (meeting["state"], meeting.get("reason")) == ("paused", None)
    assert 4 < meeting["seconds"] < 12, "its last part, though it is not ten seconds long"
