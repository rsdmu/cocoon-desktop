"""The limits of speed on a slow computer, the same everywhere: the window is there in 2 s, a key shows in 100 ms."""

from __future__ import annotations

import os
import pathlib
import time

import pytest
from playwright.sync_api import expect

from .person import LONG, Person

USABLE_S = 2
KEY_MS = 100
# What the work below takes on the slow computer: four times the time of a Mac with an M processor.
SLOW_MS = 72
WORK = """() => {
  const once = () => {
    const start = performance.now();
    const words = new Map();
    for (let n = 0; n < 300000; n += 1) { const word = `w${n % 5000}`; words.set(word, (words.get(word) ?? 0) + word.length); }
    return performance.now() - start;
  };
  return Math.min(...Array.from({ length: 7 }, once));
}"""
WATCH = """window.took = [];
new PerformanceObserver((list) => { for (const one of list.getEntries()) if (one.name === "keydown") window.took.push(one.duration); })
  .observe({ type: "event", durationThreshold: 16 });"""

only_chrome = pytest.mark.skipif(os.environ.get("COCOON_BROWSER", "chromium") != "chromium", reason="only Chrome can be slowed down")


def slowed(person: Person) -> None:
    """A computer that is slow already is slowed less, one that is slower still is not slowed at all."""
    rate = max(1, SLOW_MS / person.page.evaluate(WORK))
    print(f"slowed {rate:.1f} times")
    person.page.context.new_cdp_session(person.page).send("Emulation.setCPUThrottlingRate", {"rate": rate})
    person.page.add_init_script(WATCH)


def quick_keys(person: Person, text: str = "Bonjour à toutes et à tous, voici la suite.", delay: int = 40) -> None:
    """All but the slowest one or two: another program may take the processor for a moment."""
    person.page.evaluate("window.took.length = 0")
    person.page.keyboard.type(text, delay=delay)
    person.page.wait_for_timeout(500)
    took = sorted(person.page.evaluate("window.took"))
    # A key faster than 16 ms is not reported.
    slow = [one for one in took if one > KEY_MS]
    assert len(slow) <= len(text) * 0.05, f"{len(slow)} keys of {len(text)} took over {KEY_MS} ms: {slow}"


@only_chrome
def test_the_window_is_usable_at_once(person: Person) -> None:
    page = person.page
    slowed(person)
    best = 60.0
    for _ in range(3):
        start = time.monotonic()
        page.reload()
        expect(person.composer).to_be_visible()
        best = min(best, time.monotonic() - start)
    assert best < USABLE_S, f"the window took {best:.1f} s"
    # What opens documents comes with a document, never before.
    loaded = page.evaluate("performance.getEntriesByType('resource').map((one) => one.name.split('/').pop())")
    late = [name for name in loaded if name.startswith(("pdf", "Canvas-", "TextEditor-", "SheetEditor-", "SlidesEditor-", "EmailEditor-", "SourceViewer-"))]
    assert not late, f"loaded on home: {late}"
    person.composer.click()
    quick_keys(person)


@only_chrome
def test_one_writes_in_a_long_document(person: Person, tmp_path: pathlib.Path) -> None:
    """About 300 pages: every key still shows at once."""
    import docx

    paper = docx.Document()
    for n in range(3000):
        paper.add_paragraph(f"{n}. " + "La bibliothèque de la ville sera fermée lundi matin à cause des travaux. " * 4)
    paper.save(tmp_path / "long.docx")
    slowed(person)
    person.page.reload()
    person.open_file(tmp_path / "long.docx")
    line = person.work.locator(".cv-b").nth(3)
    expect(line).to_be_visible(timeout=LONG)
    line.click()
    quick_keys(person)
    expect(line).to_contain_text("voici la suite.")
    # In the search too. What was just written cut one of the 12,000 in two.
    person.page.keyboard.press("ControlOrMeta+f")
    quick_keys(person, "la bibliothèque de la ville sera fermée")
    expect(person.work.locator(".cv-src-count")).to_have_text(person.t("source.match", at=1, count=11_999), timeout=LONG)
    # At the pace of a person the work is searched between two letters: the next one does not wait for it.
    person.page.keyboard.press("ControlOrMeta+a")
    quick_keys(person, "la bibliothèque de la ville", delay=220)
    # Only what is in sight is marked, wherever one goes.
    marks = """() => {
      const page = document.querySelector(".cv-desk").getBoundingClientRect();
      const seen = (el) => { const box = el.getBoundingClientRect(); return box.bottom > page.top && box.top < page.bottom; };
      const all = [...CSS.highlights.get("cv-found")].map((one) => one.startContainer.parentElement.closest("[data-text]"));
      const bare = [...document.querySelectorAll(".cv-desk [data-text]")].filter((el) => seen(el) && !all.includes(el));
      return [all.length, bare.length];
    }"""
    person.work.locator(".cv-desk").evaluate("(desk) => { desk.scrollTop = desk.scrollHeight / 2; }")
    person.page.wait_for_timeout(500)
    count, bare = person.page.evaluate(marks)
    assert 0 < count < 500 and bare == 0, (count, bare)
    # A window made much taller shows places that were far away.
    person.page.set_viewport_size({"width": 1280, "height": 4000})
    person.page.wait_for_timeout(500)
    count, bare = person.page.evaluate(marks)
    assert 0 < count < 1500 and bare == 0, (count, bare)
