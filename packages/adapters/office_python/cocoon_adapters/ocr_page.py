"""Tesseract on one picture of a page, also when the page lies on its side or stands on its head."""

from __future__ import annotations

import csv
import io
import os
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from PIL import Image, ImageOps

from cocoon_adapters.pdf_layout import Box, Line, Word, union
from cocoon_policy.paths import PolicyError

OCR_TIMEOUT_SECONDS = 90.0
# Words of a page that stands upright are sure, 90 and more; those of a page upside down are guesses, under 60.
_SURE = 70.0
# One picture larger than this is not turned: it would take the memory of a small computer.
_MAX_TURNED_PIXELS = 60_000_000
_EXIF_ORIENTATION = 274
_TURNS = {90: Image.Transpose.ROTATE_90, 180: Image.Transpose.ROTATE_180, 270: Image.Transpose.ROTATE_270}


class OcrExecutionError(PolicyError):
    """Raised when Tesseract OCR cannot run or bundled tessdata is missing."""


def _bundled_tessdata() -> Path:
    here = Path(__file__).resolve()
    shipped = here.parents[2] / "tessdata"
    beside = shipped if shipped.is_dir() else here.parents[4] / "packages" / "desktop" / "assets" / "tessdata"
    return Path(os.environ.get("COCOON_TESSDATA_DIR") or beside)


def resolve_tessdata_dir(explicit_dir: str | Path | None = None) -> Path:
    if explicit_dir is not None:
        candidate = Path(explicit_dir).expanduser().resolve()
        if candidate.is_dir():
            return candidate
        raise OcrExecutionError(f"Explicit tessdata directory not found: {candidate}")
    bundled = _bundled_tessdata()
    if bundled.is_dir():
        return bundled
    raise OcrExecutionError(f"Bundled tessdata directory not found at {bundled}")


def _validate_tessdata_langs(tessdata_dir: Path, lang: str) -> list[str]:
    langs = [part.strip() for part in lang.split("+") if part.strip()]
    if not langs:
        raise OcrExecutionError("At least one OCR language (e.g. 'eng', 'fra', 'eng+fra') is required.")
    missing = [code for code in langs if not (tessdata_dir / f"{code}.traineddata").is_file()]
    if missing:
        raise OcrExecutionError(
            f"Missing traineddata model(s) in {tessdata_dir}: {', '.join(missing)}"
        )
    return langs


def resolve_tesseract_bin() -> str:
    """Prefer explicit or bundled Cocoon tesseract binary before system PATH."""
    env_bin = os.environ.get("COCOON_TESSERACT_BIN")
    if env_bin and Path(env_bin).is_file():
        return str(Path(env_bin).resolve())
    here = Path(__file__).resolve()
    if len(here.parents) > 2:
        exe_name = "tesseract.exe" if os.name == "nt" else "tesseract"
        bundled = here.parents[2] / "bin" / exe_name
        if bundled.is_file():
            return str(bundled)
    found = shutil.which("tesseract")
    if found:
        return found
    raise OcrExecutionError("Tesseract binary was not found (checked COCOON_TESSERACT_BIN, bundled bin/, and PATH).")


def _run_tesseract(
    image_path: Path,
    *,
    lang: str,
    tessdata_dir: str | Path | None,
    timeout_seconds: float,
    options: tuple[str, ...] = (),
) -> str:
    tesseract_bin = resolve_tesseract_bin()
    resolved_tessdata = resolve_tessdata_dir(tessdata_dir)
    _validate_tessdata_langs(resolved_tessdata, lang)
    cmd = [tesseract_bin, str(image_path), "stdout", "--oem", "1", "--psm", "3"]
    cmd += ["--tessdata-dir", str(resolved_tessdata), "-l", lang, *options]
    try:
        proc = subprocess.run(
            cmd, capture_output=True, encoding="utf-8", errors="replace", timeout=timeout_seconds, check=False
        )
    except subprocess.TimeoutExpired as error:
        raise OcrExecutionError(f"Tesseract OCR took more than {timeout_seconds:.0f} seconds on one page.") from error
    if proc.returncode != 0:
        raise OcrExecutionError(f"Tesseract OCR failed (exit {proc.returncode}): {proc.stderr.strip()}")
    return proc.stdout


@dataclass
class OcrLine:
    number: int
    line: Line


@dataclass
class _Reading:
    lines: list[OcrLine]
    sure: float  # how sure of its words, by letter
    letters: int  # in the words it is sure of
    lying: bool  # its words go up or down the picture


def _read(image_path: Path, back: Callable[[Box], Box], *, lang: str, tessdata_dir: Path | None, wanted: Callable[[Box, float], bool]) -> _Reading:
    """Tesseract's words with their boxes, brought back to the page. Numbers count the blank line it leaves between paragraphs."""
    table = _run_tesseract(
        image_path,
        lang=lang,
        tessdata_dir=tessdata_dir,
        timeout_seconds=OCR_TIMEOUT_SECONDS,
        options=("-c", "tessedit_create_tsv=1"),
    )
    lines: list[OcrLine] = []
    number, paragraph, words = 0, None, []
    total = weighed = sure = high = 0.0

    def close() -> None:
        if words:
            text = " ".join(word.text for word in words)
            lines.append(OcrLine(number, Line(text, union(word.box for word in words), list(words))))
            words.clear()

    for row in csv.DictReader(io.StringIO(table), delimiter="\t", quoting=csv.QUOTE_NONE):
        if row["level"] == "4":
            close()
            here = (row["block_num"], row["par_num"])
            number += 1 if paragraph in (None, here) else 2
            paragraph = here
        elif row["level"] == "5" and (row["text"] or "").strip():
            text, confidence = row["text"].strip(), float(row["conf"])
            left, top, width, height = (int(row[key]) for key in ("left", "top", "width", "height"))
            total += len(text)
            weighed += len(text) * confidence
            sure += len(text) if confidence >= _SURE else 0
            high += len(text) if len(text) > 2 and height > width else 0
            box = back((left, top, left + width, top + height))
            if wanted(box, confidence):
                words.append(Word(text, box, *box))
    close()
    return _Reading(lines, weighed / total if total else 0.0, int(sure), high > total / 2)


def _turned(source: Path, turn: int, target: Path) -> tuple[int, int] | None:
    """The picture turned against the clock, and the size it had. None when it is too large, or not one picture."""
    try:
        with Image.open(source) as image:
            if image.width * image.height > _MAX_TURNED_PIXELS or getattr(image, "n_frames", 1) > 1:
                return None
            image.transpose(_TURNS[turn]).save(target)
            return image.size
    except (OSError, ValueError, Image.DecompressionBombError):
        return None


def read_picture(
    image: Path,
    scale: float,
    *,
    lang: str,
    tessdata_dir: Path | None,
    wanted: Callable[[Box, float], bool] = lambda _box, _confidence: True,
    turning: bool = True,
) -> list[OcrLine]:
    """The lines of a page, with their boxes in points on the page as it is.

    Tesseract reads a page that lies on one side, and only guesses when it lies on the other or stands on its head.
    So a page of guesses is turned half round and read again; one that was read lying is then stood up, as
    Tesseract leaves out much of a table that lies. The reading with the most sure letters is kept.
    """

    def read(turn: int) -> _Reading | None:
        if not turn:
            return _read(image, lambda box: _points(box, scale), lang=lang, tessdata_dir=tessdata_dir, wanted=wanted)
        with tempfile.TemporaryDirectory(prefix="cocoon-turn-") as folder:
            size = _turned(image, turn, Path(folder) / "page.png")
            if size is None:
                return None
            try:
                return _read(Path(folder) / "page.png", lambda box: _points(_back(box, turn, size), scale), lang=lang, tessdata_dir=tessdata_dir, wanted=wanted)
            except OcrExecutionError:
                return None  # The first reading stands.

    best, turn = read(0), 0
    assert best is not None
    if not turning:
        return best.lines
    if best.sure < _SURE:
        half = read(180)
        if half and half.sure >= _SURE and half.letters > best.letters:
            best, turn = half, 180
    if best.lying and best.sure >= _SURE:
        # Lying means that the top of its letters is on the right: a quarter against the clock stands it up.
        upright = read((turn + 90) % 360)
        if upright and upright.sure >= _SURE and upright.letters >= best.letters:
            best = upright
    return best.lines


def _points(box: Box, scale: float) -> Box:
    left, top, right, bottom = box
    return left / scale, top / scale, right / scale, bottom / scale


def _back(box: Box, turn: int, size: tuple[int, int]) -> Box:
    """A box of the turned picture, on the picture as it was."""
    left, top, right, bottom = box
    width, height = size
    if turn == 180:
        return width - right, height - bottom, width - left, height - top
    if turn == 90:
        return width - bottom, left, width - top, right
    return top, height - right, bottom, height - left


def read_photo(path: Path, *, lang: str, tessdata_dir: Path | None) -> list[OcrLine]:
    """A picture file. A telephone keeps the photo as it was taken, and says in the file how to hold it."""
    with tempfile.TemporaryDirectory(prefix="cocoon-photo-") as folder:
        held = path
        try:
            with Image.open(path) as image:
                if image.getexif().get(_EXIF_ORIENTATION, 1) in range(2, 9) and image.width * image.height <= _MAX_TURNED_PIXELS:
                    held = Path(folder) / "photo.png"
                    ImageOps.exif_transpose(image).convert("RGB").save(held)
        except (OSError, ValueError, Image.DecompressionBombError):
            held = path
        return read_picture(held, 1.0, lang=lang, tessdata_dir=tessdata_dir)
