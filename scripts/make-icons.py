#!/usr/bin/env python3
"""
The site's icons, drawn on a 16x16 pixel grid and scaled with hard edges:
a notched ink badge holding a green pixel tree, in the site's palette.

    python scripts/make-icons.py

Writes public/favicon.ico (16, 32 and 48 px), public/logo192.png and
public/logo512.png (the manifest's and the home-screen icons). Needs Pillow.
"""
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PUBLIC = os.path.join(ROOT, "public")

GRID = [
    "..IIIIIIIIIIII..",
    ".IIIIIIIIIIIIII.",
    "IIIIIIGGGGIIIIII",
    "IIIIIGGGGGGIIIII",
    "IIIIGGGGGLLGIIII",
    "IIIGGGGGGGLLGIII",
    "IIIGGGGGGGGLGIII",
    "IIIGGGGGGGGGGIII",
    "IIIIGGGGGGGGIIII",
    "IIIIIDGGGGDIIIII",
    "IIIIIIITTIIIIIII",
    "IIIIIIITTIIIIIII",
    "IIIIIIITTIIIIIII",
    "IIIIDDDDDDDDIIII",
    ".IIIIIIIIIIIIII.",
    "..IIIIIIIIIIII..",
]

COLORS = {
    "I": (31, 32, 24, 255),  # ink
    "G": (74, 143, 58, 255),  # green
    "L": (125, 255, 154, 255),  # phosphor highlight
    "D": (35, 93, 25, 255),  # forest
    "T": (139, 106, 71, 255),  # trunk
    ".": (0, 0, 0, 0),
}


def base():
    im = Image.new("RGBA", (16, 16))
    for y, row in enumerate(GRID):
        for x, ch in enumerate(row):
            im.putpixel((x, y), COLORS[ch])
    return im


def main():
    im = base()
    sizes = [16, 32, 48]
    frames = [im.resize((s, s), Image.NEAREST) for s in sizes]
    frames[-1].save(os.path.join(PUBLIC, "favicon.ico"), format="ICO", sizes=[(s, s) for s in sizes], append_images=frames[:-1])
    for s in (192, 512):
        im.resize((s, s), Image.NEAREST).save(os.path.join(PUBLIC, f"logo{s}.png"), optimize=True)
    for name in ("favicon.ico", "logo192.png", "logo512.png"):
        print(name, os.path.getsize(os.path.join(PUBLIC, name)), "bytes")


if __name__ == "__main__":
    main()
