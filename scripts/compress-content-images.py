#!/usr/bin/env python3
"""
Small copies of the images the project pages show (the <img> and ![]()
references in public/content/*.md), so a page no longer downloads tens of
megabytes of print-size artwork to show it 850 px wide.

    python scripts/compress-content-images.py          # make missing copies
    python scripts/compress-content-images.py --force  # remake them all

Each image is scaled down (never up) to twice the width it is shown at
(its width="..." attribute, 850 if it has none), which is every pixel a
2x screen can show, and saved as WebP in public/content/web/, under the
original's own path plus ".webp". The quality starts at 84 and rises until
the copy scores an SSIM of at least 0.985 against a lossless downscale of
the original (visually indistinguishable at the size it is shown), the
same test as scripts/compress-project-images.py. Grainy artwork can fall
a little short of that even at the top quality; it is still taken down to
0.975, and stored losslessly below that. Transparency is kept. A copy
that would not save at least 30% over the original is not made: the
original is already small, and re-encoding it only adds loss. A wide copy
gets a second, 1280 px one, made and checked the same way, for the screens
that cannot show more than that: a phone, or an ordinary 1x monitor. The
page picks by the size the image is actually drawn at, and moves up to the
wide copy if the visitor zooms in. Print (CMYK)
artwork is left alone as well: each browser turns its inks into screen
colours in its own way (Chrome shows the dark tones of the one poster here
visibly lighter than a colour-managed conversion does), so a copy would
change how it looks for someone. Exporting such an image as RGB from its
source is the way to make it light.

The pages find a copy through src/components/contentImages.json, keyed by
the original's path under public/content, so the Markdown keeps pointing
at the originals (which stay where they are, untouched). The list also
carries every original's size and each copy's width: the page lays the
image out with exactly the original's proportions (a copy's own are a
rounding off), and can keep its place before it has loaded. An image added
later without a copy still works: it is shown as it is. Needs Pillow and
numpy.
"""
import json
import os
import re
import sys

import numpy as np
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = None  # the print boards are larger than Pillow's default guard

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CONTENT = os.path.join(ROOT, "public", "content")
OUT_DIR = os.path.join(CONTENT, "web")
MANIFEST = os.path.join(ROOT, "src", "components", "contentImages.json")
SHOWN_AT = 850  # px, when a tag has no width
DENSITY = 2
SMALL = 1280  # px: the copy for screens that show no more than this
SMALL_FROM = 1.25  # ...made when the full copy is at least this much wider
QUALITIES = (84, 88, 92, 95)
MIN_SSIM = 0.985
FLOOR_SSIM = 0.975  # the least the top quality may score
MIN_SAVING = 0.3
PAPER = (255, 255, 255)  # the page behind transparent artwork, for the check


def references():
    """{path under public/content: widest width it is shown at}."""
    shown = {}
    for name in sorted(os.listdir(CONTENT)):
        if not name.endswith(".md"):
            continue
        src = open(os.path.join(CONTENT, name), encoding="utf-8").read()
        found = []
        for tag in re.findall(r"<img[^>]+>", src):
            ref = re.search(r'src="([^"]+)"', tag)
            width = re.search(r'width="(\d+)"', tag)
            if ref:
                found.append((ref.group(1), int(width.group(1)) if width else SHOWN_AT))
        found += [(ref, SHOWN_AT) for ref in re.findall(r"!\[[^\]]*\]\(([^)\s]+)", src)]
        for ref, width in found:
            if re.match(r"^(https?:)?//|^data:", ref):
                continue
            key = os.path.normpath(os.path.join(".", ref)).replace(os.sep, "/")
            if key.startswith("../") or not os.path.isfile(os.path.join(CONTENT, key)):
                continue
            shown[key] = max(shown.get(key, 0), width)
    return shown


def probe(path):
    """(width, height, mode) as a browser lays the image out, i.e. upright."""
    with Image.open(path) as im:
        width, height = im.size
        if im.getexif().get(0x0112) in (5, 6, 7, 8):  # stored on its side
            width, height = height, width
        return width, height, im.mode


def load(path):
    """The image as a browser shows it: upright, with or without alpha."""
    im = Image.open(path)
    im.load()
    im = ImageOps.exif_transpose(im)
    has_alpha = im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info)
    if has_alpha:
        im = im.convert("RGBA")
        if im.getchannel("A").getextrema()[0] == 255:
            im = im.convert("RGB")
    else:
        im = im.convert("RGB")
    return im


def downscale(im, width):
    if im.width <= width:
        return im
    size = (width, max(1, round(im.height * width / im.width)))
    if im.mode == "RGBA":  # scaled with colour weighted by alpha, so clear pixels don't bleed in
        return im.convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")
    return im.resize(size, Image.LANCZOS)


def flat(im):
    """RGB as seen on the page (transparent parts over white)."""
    if im.mode == "RGBA":
        bg = Image.new("RGB", im.size, PAPER)
        bg.paste(im, mask=im.getchannel("A"))
        return bg
    return im.convert("RGB")


def ssim(a, b):
    """Mean SSIM of the luma over 8x8 windows."""
    x = np.asarray(flat(a).convert("L"), dtype=np.float64)
    y = np.asarray(flat(b).convert("L"), dtype=np.float64)
    h, w = x.shape[0] // 8 * 8, x.shape[1] // 8 * 8
    x = x[:h, :w].reshape(h // 8, 8, w // 8, 8)
    y = y[:h, :w].reshape(h // 8, 8, w // 8, 8)
    mx, my = x.mean((1, 3)), y.mean((1, 3))
    vx, vy = x.var((1, 3)), y.var((1, 3))
    cov = ((x - mx[:, None, :, None]) * (y - my[:, None, :, None])).mean((1, 3))
    c1, c2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    return float((((2 * mx * my + c1) * (2 * cov + c2)) / ((mx**2 + my**2 + c1) * (vx + vy + c2))).mean())


def encode(im, out):
    """Saves `im` as WebP at the lowest quality that passes the check; returns how."""
    for q in QUALITIES:
        im.save(out, "WEBP", quality=q, method=6, alpha_quality=100)
        score = ssim(im, Image.open(out))
        how = f"quality {q}, SSIM {score:.4f}"
        if score >= MIN_SSIM:
            break
    if score < FLOOR_SSIM:
        im.save(out, "WEBP", lossless=True, quality=100, method=6)
        how = "lossless"
    return how


def compress(key, shown_at, force):
    """Makes (or keeps) the copies of one image; returns its manifest entry and a report line."""
    src = os.path.join(CONTENT, key)
    out = os.path.join(OUT_DIR, key + ".webp")
    small = os.path.join(OUT_DIR, f"{key}.w{SMALL}.webp")
    orig = os.path.getsize(src)
    width, height, mode = probe(src)
    entry = {"width": width, "height": height}
    if mode == "CMYK":
        for stale in (out, small):
            if os.path.exists(stale):
                os.remove(stale)
        return entry, f"{key}: kept the original ({orig / 1024:.0f} KB; print (CMYK) colours are left to the browser)"
    full = None
    report = f"{key}: kept existing copy"
    if force or not os.path.exists(out):
        full = load(src)
        im = downscale(full, shown_at * DENSITY)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        how = encode(im, out)
        size = os.path.getsize(out)
        if size > orig * (1 - MIN_SAVING):
            os.remove(out)
            if os.path.exists(small):
                os.remove(small)
            return entry, f"{key}: kept the original ({orig / 1024:.0f} KB; a copy saves under {MIN_SAVING:.0%})"
        report = f"{key}: {orig / 1e6:.2f} MB -> {size / 1024:.0f} KB, {im.width}x{im.height}, {how}"
    entry.update(copy=f"web/{key}.webp", copyWidth=probe(out)[0])
    if entry["copyWidth"] < SMALL * SMALL_FROM:
        if os.path.exists(small):
            os.remove(small)
        return entry, report
    if force or not os.path.exists(small):
        how = encode(downscale(full or load(src), SMALL), small)
        report += f"; {SMALL} px copy {os.path.getsize(small) / 1024:.0f} KB, {how}"
    entry.update(small=f"web/{key}.w{SMALL}.webp", smallWidth=probe(small)[0])
    return entry, report


def main():
    force = "--force" in sys.argv
    manifest = {}
    before = after = phone = 0
    for key, shown_at in references().items():
        entry, report = compress(key, shown_at, force)
        manifest[key] = entry
        print(report)
        before += os.path.getsize(os.path.join(CONTENT, key))
        after += os.path.getsize(os.path.join(CONTENT, entry.get("copy", key)))
        phone += os.path.getsize(os.path.join(CONTENT, entry.get("small", entry.get("copy", key))))
    with open(MANIFEST, "w", encoding="utf-8", newline="\n") as f:
        json.dump(manifest, f, indent=2, sort_keys=True)
        f.write("\n")
    print(f"\n{len(manifest)} images: {before / 1e6:.1f} MB -> {after / 1e6:.1f} MB as the pages load them ({phone / 1e6:.1f} MB on a phone)")


if __name__ == "__main__":
    main()
