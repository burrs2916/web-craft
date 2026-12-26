#!/usr/bin/env python3
"""Normalise every Store screenshot to exactly 1920x1080 (16:9).

Microsoft asks for screenshots of at least 1366x768; the listings look best
when every frame has the same size and aspect ratio.  The app-window captures
come out at slightly different sizes (macOS restores window sizes between
runs), so each frame is scaled down to fit and the remainder is padded with
the app's own background colour — no upscaling, no cropping, no blur.

usage: normalize_store_images.py <store-assets-dir>
"""
import os
import sys

from PIL import Image

W, H = 1920, 1080


def pad_color(im: Image.Image):
    """Sample the frame's own dark background so the padding is invisible."""
    w, h = im.size
    for xy in ((6, 6), (w - 7, 6), (6, h - 7), (w - 7, h - 7), (w // 2, 3)):
        p = im.getpixel(xy)
        if sum(p) < 200:            # dark enough to read as app chrome
            return p
    return (13, 18, 28)


def normalize(path: str) -> None:
    im = Image.open(path).convert("RGB")
    if im.size == (W, H):
        print(f"  {os.path.basename(path)} already {W}x{H}")
        return
    color = pad_color(im)
    scale = min(W / im.size[0], H / im.size[1])
    nw, nh = max(1, round(im.size[0] * scale)), max(1, round(im.size[1] * scale))
    if (nw, nh) != im.size:
        im = im.resize((nw, nh), Image.LANCZOS)
    out = Image.new("RGB", (W, H), color)
    out.paste(im, ((W - nw) // 2, (H - nh) // 2))
    out.save(path, "PNG")
    print(f"  {os.path.basename(path)} {im.size[0]}x{im.size[1]} -> {W}x{H} (pad {color})")


def main():
    root = sys.argv[1] if len(sys.argv) > 1 else "."
    for sub in ("screenshots-en", "screenshots-zh"):
        d = os.path.join(root, sub)
        if not os.path.isdir(d):
            continue
        print(f"== {sub}")
        for name in sorted(os.listdir(d)):
            if name.lower().endswith(".png"):
                normalize(os.path.join(d, name))


if __name__ == "__main__":
    main()
