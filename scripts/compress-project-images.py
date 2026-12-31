#!/usr/bin/env python3
"""
Small copies of the portfolio project images (dataportfolio[].img in
src/content_option.js), for the portfolio cards and the research shelf.

    python scripts/compress-project-images.py          # make missing copies
    python scripts/compress-project-images.py --force  # remake them all

Each image is scaled down (never up) until it just covers 960x600, the
card's 16:10 picture at up to ~2.7x screen density, and saved as WebP in
src/images/cards/<name>.webp, keeping transparency. A second copy covering
640x400, <name>-640.webp, serves the card at up to 2x density (desktop
screens); the card picks the smaller copy that still covers its pixels. The quality starts at
82 and rises until the copy scores an SSIM of at least 0.985 against a
lossless downscale of the original (visually indistinguishable at the size
it is shown). A copy that would not save at least 30% over the original
is not made: the original is already small, and re-encoding it only adds
loss.

The pages find a copy by the original file's name (src/images/cards/
index.js), so content_option.js keeps importing the originals. A project
added later without a copy still works: it shows the original. Needs
Pillow; numpy is used for the quality check when it is installed.
"""
import os
import re
import sys

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DATA = os.path.join(ROOT, "src", "content_option.js")
IMAGES = os.path.join(ROOT, "src", "images")
OUT_DIR = os.path.join(IMAGES, "cards")
# (width, height, suffix) of each copy: the card at ~2.7x, and at 2x
SIZES = ((960, 600, ""), (640, 400, "-640"))
QUALITIES = (82, 86, 90, 94)
MIN_SSIM = 0.985
MIN_SAVING = 0.3
CREAM = (244, 243, 236)  # the card's picture background, for the check

try:
    import numpy as np
except ImportError:  # the quality check is skipped without numpy
    np = None


def project_images():
    """File names of the images used as dataportfolio[].img."""
    src = open(DATA, encoding="utf-8").read()
    imports = dict(re.findall(r"import\s+(\w+)\s+from\s+['\"]\./images/([^'\"]+)['\"]", src))
    start = src.index("const dataportfolio")
    end = src.index("];", start)
    used = re.findall(r"img:\s*(\w+)\s*,", src[start:end])
    return [imports[v] for v in dict.fromkeys(used) if v in imports]


def flat(im):
    """RGB as seen on the card (transparent parts over cream)."""
    if im.mode == "RGBA":
        bg = Image.new("RGB", im.size, CREAM)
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


def compress(name, force, cover_w, cover_h, suffix, against):
    """One copy covering cover_w x cover_h; it must save MIN_SAVING over `against`."""
    src = os.path.join(IMAGES, name)
    out = os.path.join(OUT_DIR, os.path.splitext(name)[0] + suffix + ".webp")
    if os.path.exists(out) and not force:
        return f"{name}{suffix}: kept existing copy"
    im = Image.open(src)
    im.load()
    has_alpha = im.mode in ("RGBA", "LA", "P") and im.convert("RGBA").getchannel("A").getextrema()[0] < 255
    im = im.convert("RGBA" if has_alpha else "RGB")
    scale = max(cover_w / im.width, cover_h / im.height)
    if scale < 1:
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    for q in QUALITIES if np is not None else (90,):
        im.save(out, "WEBP", quality=q, method=6, alpha_quality=100)
        score = ssim(im, Image.open(out)) if np is not None else None
        if score is None or score >= MIN_SSIM:
            break
    size, orig = os.path.getsize(out), os.path.getsize(against)
    if size > orig * (1 - MIN_SAVING):
        os.remove(out)
        return f"{name}{suffix}: none ({orig / 1024:.0f} KB already; a copy saves under {MIN_SAVING:.0%})"
    check = f", SSIM {score:.4f}" if score is not None else ""
    return f"{name}{suffix}: {orig / 1024:.0f} KB -> {size / 1024:.0f} KB, {im.width}x{im.height}, quality {q}{check}"


def main():
    force = "--force" in sys.argv
    os.makedirs(OUT_DIR, exist_ok=True)
    for name in project_images():
        against = os.path.join(IMAGES, name)
        for w, h, suffix in SIZES:
            print(compress(name, force, w, h, suffix, against))
            made = os.path.join(OUT_DIR, os.path.splitext(name)[0] + suffix + ".webp")
            if os.path.exists(made):
                against = made  # a smaller copy has to beat the larger one


if __name__ == "__main__":
    main()
