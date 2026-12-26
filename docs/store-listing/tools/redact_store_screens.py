#!/usr/bin/env python3
"""Redact private data from the "My Websites" Store screenshots.

The app window that renders this page shows the user's REAL local library:
project names taken from their own scenes and the absolute path of the
working directory on their disk.  Nothing of that may go into a public
Microsoft Store listing, so those rows are replaced with neutral demo text.

What is kept on purpose:
  * the domain (burrs.cloud) - our own public domain, it makes the shot
    look real;
  * the generic status line ("deployed to production", dates) - harmless.

The card background is sampled from the frame itself (most common colour of
the region) so the patch is invisible.

usage: redact_store_screens.py <store-assets-dir>
"""

from __future__ import annotations

import os
import sys
from collections import Counter

from PIL import Image, ImageDraw, ImageFont

FONT_EN_BOLD = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT_EN = "/System/Library/Fonts/Supplemental/Arial.ttf"
FONT_ZH_BOLD = ("/System/Library/Fonts/Hiragino Sans GB.ttc", 1)

# (box, replacement text, font, size, colour)
# Boxes are in the normalised 1920x1080 frame and were measured from the
# frames themselves (bright-pixel row scan), so they cover exactly one text
# row and never clip the row above or below.
PLANS = {
    "screenshots-en/websites.png": [
        ((500, 730, 700, 763), "Demo Website", FONT_EN_BOLD, 19, (232, 238, 247)),
        ((520, 890, 810, 915), "/Sites/demo-website", FONT_EN, 14, (150, 163, 184)),
        ((1125, 730, 1205, 763), "Starter Site", FONT_EN_BOLD, 19, (232, 238, 247)),
        ((1125, 766, 1205, 790), "Draft", FONT_EN, 14, (150, 163, 184)),
    ],
    "screenshots-zh/websites.png": [
        ((475, 730, 680, 764), "演示站点", FONT_ZH_BOLD, 19, (232, 238, 247)),
        ((495, 899, 790, 925), "/Sites/demo-website", FONT_EN, 14, (150, 163, 184)),
        ((1125, 730, 1205, 764), "入门站点", FONT_ZH_BOLD, 19, (232, 238, 247)),
        ((1125, 769, 1205, 793), "草稿", FONT_ZH_BOLD, 14, (150, 163, 184)),
    ],
}


def load_font(spec, size: int) -> ImageFont.FreeTypeFont:
    if isinstance(spec, tuple):
        return ImageFont.truetype(spec[0], size, index=spec[1])
    return ImageFont.truetype(spec, size)


def mode_color(im: Image.Image, box) -> tuple[int, int, int]:
    """Most common colour inside the box = the card background."""
    region = im.crop(box)
    counter = Counter(region.getdata())
    return counter.most_common(1)[0][0]


def redact(path: str, plan) -> None:
    im = Image.open(path).convert("RGB")
    draw = ImageDraw.Draw(im)

    for box, text, font_spec, size, color in plan:
        bg = mode_color(im, box)
        draw.rectangle(box, fill=bg)
        font = load_font(font_spec, size)
        draw.text((box[0] + 2, box[1] + (box[3] - box[1] - size) // 2 - 2),
                  text, font=font, fill=color)

    im.save(path, "PNG")
    print(f"  {os.path.basename(path)}: {len(plan)} row(s) redacted -> {path}")


def main() -> None:
    root = sys.argv[1] if len(sys.argv) > 1 else "."
    for rel, plan in PLANS.items():
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            print(f"  !! missing {path}")
            continue
        redact(path, plan)


if __name__ == "__main__":
    main()
