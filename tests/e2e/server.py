"""The real gateway, started as `npm run serve` does, in a home folder of its own."""

from __future__ import annotations

import base64
import json
import os
import pathlib
import queue
import shutil
import subprocess
import threading
from urllib.parse import urlsplit

ROOT = pathlib.Path(__file__).resolve().parents[2]
DIST = ROOT / "packages" / "desktop" / "dist"
SERVE = DIST / "main" / "serve.js"
WITH_ACCOUNT = pathlib.Path(__file__).with_name("account.mjs")


def missing() -> str | None:
    """Why the journeys cannot run, or None."""
    if not SERVE.is_file() or not (DIST / "renderer" / "index.html").is_file():
        return "packages/desktop is not built: npm run build"
    return None if shutil.which("node") else "node is not installed"


class Cocoon:
    """One gateway with its data. `stop` then `start` is a restart: same data, same address."""

    def __init__(self, folder: pathlib.Path, program: pathlib.Path = SERVE) -> None:
        self.program = program
        self.folder = folder
        # A home of its own: nothing is ever read or written in the one of the person who runs the tests.
        self.home = folder / "home"
        self.home.mkdir(parents=True)
        self.port = 0
        self.url = ""
        self._process: subprocess.Popen[str] | None = None
        self._log = folder / "server.log"

    @property
    def origin(self) -> str:
        parts = urlsplit(self.url)
        return f"{parts.scheme}://{parts.netloc}"

    @property
    def log(self) -> str:
        return self._log.read_text("utf-8") if self._log.exists() else ""

    def start(self) -> str:
        env = {**os.environ, "HOME": str(self.home), "USERPROFILE": str(self.home), "HF_HUB_OFFLINE": "1"}
        env.pop("COCOON_DATA_DIR", None)
        with self._log.open("a", encoding="utf-8") as log:
            self._process = subprocess.Popen(
                ["node", str(self.program), "--port", str(self.port), "--data", str(self.folder / "data"), "--model", "scripted", "--no-open"],
                cwd=ROOT, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True, encoding="utf-8",
            )
        self.url = self._read_url(self._process)
        self.port = urlsplit(self.url).port or 0
        return self.url

    def _read_url(self, process: subprocess.Popen[str]) -> str:
        lines: queue.Queue[str] = queue.Queue()

        def read() -> None:
            assert process.stdout
            for line in process.stdout:
                lines.put(line)
            lines.put("")

        threading.Thread(target=read, daemon=True).start()
        while True:
            try:
                line = lines.get(timeout=60)
            except queue.Empty:
                self.stop()
                raise AssertionError(f"The gateway gave no address in a minute.\n{self.log}") from None
            if not line:
                raise AssertionError(f"The gateway stopped before it gave its address.\n{self.log}")
            if line.startswith("{"):
                return json.loads(line)["url"]

    def stop(self) -> None:
        if not self._process:
            return
        self._process.terminate()
        try:
            self._process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            self._process.kill()
            self._process.wait()
        self._process = None

    def left(self) -> list[tuple[str, bytes]]:
        """With `WITH_ACCOUNT`: all that left this computer, each with its kind, in the order it went."""
        file = self.folder / "left.jsonl"
        lines = file.read_text("utf-8").splitlines() if file.exists() else []
        return [(one["kind"], base64.urlsafe_b64decode(one["raw"] + "===")) for one in map(json.loads, lines)]

    def wait_eleven_minutes(self) -> None:
        """With `WITH_ACCOUNT`: the clock of the gateway jumps, as after a sleep of the computer."""
        self._tell("late")

    def hold(self) -> None:
        """With `WITH_ACCOUNT`: the assistant writes no word until `go`, as on a slow computer."""
        self._tell("hold")

    def go(self) -> None:
        self._tell("go")

    def _tell(self, line: str) -> None:
        assert self._process and self._process.stdin
        self._process.stdin.write(f"{line}\n")
        self._process.stdin.flush()

    def propose(self, session_id: str, ops: list[dict]) -> None:
        """With `WITH_ACCOUNT`: changes that wait for a yes on the document in sight, one for each of `ops`."""
        self._tell(json.dumps({"sessionId": session_id, "ops": ops}))

    def event(self, **event: object) -> None:
        """With `WITH_ACCOUNT`: an event of the gateway, to every window."""
        self._tell(json.dumps({"event": event}))

    def download(self, phase: str | None, done: int = 0, total: int = 0, ready: bool = False, why: str | None = None, **computer: object) -> None:
        """With `WITH_ACCOUNT`: what the window is told while the assistant comes. No file moves."""
        progress = phase and {
            "operation": "install", "phase": phase, "bytesDownloaded": done, "totalBytes": total,
            "percent": 100 * done / (total or 1), "messageEn": "", "messageFr": "", **({"why": why} if why else {}),
        }
        status = {"ready": ready, "installedModelPresent": ready, "runtimePresent": True, "totalRamGb": 32, "freeDiskGb": 100, "canUpgradePrecision": False, **computer}
        self._tell(json.dumps({"download": {"status": status, "progress": progress}}))

    def saved(self, suffix: str) -> pathlib.Path:
        """The newest file of that kind in the folder where Cocoon saves, by default beside its data."""
        folder = self.folder / "data" / "outputs"
        found = sorted(folder.rglob(f"*{suffix}"), key=lambda path: path.stat().st_mtime)
        assert found, f"No {suffix} was saved in {folder}: {list(folder.rglob('*'))}"
        return found[-1]
