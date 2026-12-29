#!/usr/bin/env python3
"""Draws the icon of Cocoon, its logo on a white plate, at every size a computer asks.

The logo is one outline, here and in the pages of the website. Its four threads fall on whole pixels, so that they stay
apart in the small sizes. Run it again only when the drawing changes: `python scripts/make_icons.py`.
"""

from __future__ import annotations

import io
import struct
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "packages/desktop/assets/icon"
PUBLIC = ROOT / "packages/desktop/src/renderer/public"
WORD = (ROOT / "packages/desktop/assets/word", PUBLIC / "word-icons")

# The cocoon, then what is empty in it: from the top, down the right side, and up between the threads.
SHELL = (
    "M387 93.4C510 93.4 612.4 288.6 612.4 448C612.4 594.7 510 689.2 388 689.2"
    "C266 689.2 162 594.7 162 448C162 275 270 93.4 387 93.4Z"
)
EMPTY = (
    "M385 132.6C484 132.6 574 304.5 574 449C574 576.7 488 651.2 388 651.2C304 651.2 249.5 601.5 231.5 563"
    "C228 555 232 548.4 243 548.4L455.8 548.4C482.7 548.4 482.7 508 455.8 508L232 508C214 508 203 490 203 474"
    "C203 463 211 456 224 456L405.5 456C433.2 456 433.2 414.5 405.5 414.5L224 414.5C211 414.5 205.6 406 205.6 395"
    "C205.6 377 215 360 236 360L464.5 360C492.3 360 492.3 318.3 464.5 318.3L245 318.3C235 318.3 230.7 312 230.7 304"
    "C230.7 289 243 267.8 266 267.8L393.3 267.8C419.8 267.8 419.8 228 393.3 228L286 228C274 228 268 221 273.5 211"
    "C295 172 342.5 132.6 385 132.6Z"
)
MIDDLE = (387.2, 391.3)
THREAD, APART = 228.0, 93.4  # the top of the first thread, and from one thread to the next

INK = (37, 37, 37, 255)
PAPER = (252, 252, 252, 255)

# side of the picture: (side of the plate, pixels from one thread to the next). The Mac keeps a margin around the plate.
MAC = {16: (16, 2), 32: (28, 3), 64: (52, 6), 128: (104, 12), 256: (206, 23), 512: (412, 46), 1024: (824, 92)}
FULL = {16: (16, 2), 24: (24, 3), 32: (32, 4), 48: (48, 5), 64: (64, 7), 80: (80, 9), 128: (128, 14), 256: (256, 28)}
ICNS = {b"icp4": 16, b"ic11": 32, b"icp5": 32, b"ic12": 64, b"ic07": 128, b"ic13": 256, b"ic08": 256, b"ic14": 512, b"ic09": 512, b"ic10": 1024}
ICO = (16, 24, 32, 48, 64, 128, 256)

Point = tuple[float, float]


def points(outline: str, steps: int = 48) -> list[Point]:
    """An outline of lines and curves, as the points of a polygon."""
    out: list[Point] = []
    for part in outline.rstrip("Z").replace("C", "|C").replace("L", "|L").split("|"):
        n = [float(word) for word in part[1:].split()]
        given = list(zip(n[::2], n[1::2], strict=True))
        if part[0] != "C":
            out += given
            continue
        a, (b, c, d) = out[-1], given
        for step in range(1, steps + 1):
            t = step / steps
            w = ((1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t**3)
            out.append(tuple(sum(k * p[axis] for k, p in zip(w, (a, b, c, d), strict=True)) for axis in (0, 1)))
    return out


def draw(side: int, plate: int, apart: int) -> Image.Image:
    fine = 8 if side <= 256 else 4
    shape, logo = (Image.new("L", (side * fine, side * fine), 0) for _ in range(2))
    start = (side - plate) // 2
    ImageDraw.Draw(shape).rounded_rectangle(
        (start * fine, start * fine, (start + plate) * fine - 1, (start + plate) * fine - 1), radius=plate * fine * 0.225, fill=255
    )
    scale = apart / APART
    top = round(side / 2 + (THREAD - MIDDLE[1]) * scale)
    pen = ImageDraw.Draw(logo)
    for outline, fill in ((SHELL, 255), (EMPTY, 0)):
        pen.polygon([((side / 2 + (x - MIDDLE[0]) * scale) * fine, (top + (y - THREAD) * scale) * fine) for x, y in points(outline)], fill=fill)
    icon = Image.new("RGBA", (side, side), PAPER[:3] + (0,))
    icon.paste(PAPER, mask=shape.resize((side, side), Image.Resampling.LANCZOS))
    icon.paste(INK, mask=logo.resize((side, side), Image.Resampling.BOX))
    return icon


def png(icon: Image.Image) -> bytes:
    out = io.BytesIO()
    icon.save(out, "PNG", optimize=True)
    return out.getvalue()


def icns() -> bytes:
    parts = [(kind, png(draw(side, *MAC[side]))) for kind, side in ICNS.items()]
    body = b"".join(kind + struct.pack(">I", len(data) + 8) + data for kind, data in parts)
    return b"icns" + struct.pack(">I", len(body) + 8) + body


def ico() -> bytes:
    parts = [(side, png(draw(side, *FULL[side]))) for side in ICO]
    head, at = struct.pack("<HHH", 0, 1, len(parts)), 6 + 16 * len(parts)
    for side, data in parts:
        head += struct.pack("<BBBBHHII", side % 256, side % 256, 0, 0, 1, 32, len(data), at)
        at += len(data)
    return head + b"".join(data for _, data in parts)


def main() -> None:
    ICONS.mkdir(parents=True, exist_ok=True)
    (ICONS / "cocoon.icns").write_bytes(icns())
    (ICONS / "cocoon.ico").write_bytes(ico())
    (ICONS / "dock.png").write_bytes(png(draw(1024, *MAC[1024])))
    (PUBLIC / "icon.png").write_bytes(png(draw(256, *FULL[256])))
    for folder in WORD:
        for side in (16, 32, 64, 80):
            (folder / f"icon-{side}.png").write_bytes(png(draw(side, *FULL[side])))


if __name__ == "__main__":
    main()
