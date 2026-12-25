#!/usr/bin/env python3
"""Draws the icon of Cocoon, the C of its name in square cells, at every size a computer asks.

Each size is drawn for itself, on whole pixels: a reduced picture would blur the cells.
Run it again only when the drawing changes: `python scripts/make_icons.py`.
"""

from __future__ import annotations

import io
import struct
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "packages/desktop/assets/icon"
PUBLIC = ROOT / "packages/desktop/src/renderer/public"

MARK = (
    "..#####....",
    ".##...##..#",
    "##.........",
    "##.........",
    "##........#",
    "##.........",
    "##.........",
    ".##...##..#",
    "..#####....",
)
INK = (21, 21, 23, 255)
PAPER = (252, 252, 252, 255)

# side of the picture: (side of the plate, side of a cell). The Mac keeps a margin around the plate.
MAC = {16: (16, 1), 32: (28, 2), 64: (52, 3), 128: (104, 6), 256: (206, 12), 512: (412, 24), 1024: (824, 48)}
FULL = {16: (16, 1), 24: (24, 1), 32: (32, 2), 48: (48, 3), 64: (64, 4), 128: (128, 8), 256: (256, 16)}
ICNS = {b"icp4": 16, b"ic11": 32, b"icp5": 32, b"ic12": 64, b"ic07": 128, b"ic13": 256, b"ic08": 256, b"ic14": 512, b"ic09": 512, b"ic10": 1024}


def draw(side: int, plate: int, cell: int) -> Image.Image:
    fine = 8 if side <= 256 else 4
    shape = Image.new("L", (side * fine, side * fine), 0)
    start = (side - plate) // 2
    ImageDraw.Draw(shape).rounded_rectangle(
        (start * fine, start * fine, (start + plate) * fine - 1, (start + plate) * fine - 1), radius=plate * fine * 0.225, fill=255
    )
    icon = Image.new("RGBA", (side, side), PAPER[:3] + (0,))
    icon.paste(PAPER, mask=shape.resize((side, side), Image.Resampling.LANCZOS))
    pen = ImageDraw.Draw(icon)
    left, top = (side - 11 * cell) // 2, (side - 9 * cell) // 2
    for y, row in enumerate(MARK):
        for x, one in enumerate(row):
            if one == "#":
                pen.rectangle((left + x * cell, top + y * cell, left + (x + 1) * cell - 1, top + (y + 1) * cell - 1), fill=INK)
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
    parts = [(side, png(draw(side, *how))) for side, how in FULL.items()]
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


if __name__ == "__main__":
    main()
