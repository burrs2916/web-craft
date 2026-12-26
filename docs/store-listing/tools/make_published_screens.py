#!/usr/bin/env python3
"""Slice the published demo page into Microsoft Store screenshots.

The published artifact is one long page (canvas height + footer strip).  The
Store wants 1920x1080 PNG frames, so we cut the page at the boundaries of the
demo sections — the frame boundary always lands on a section title, never in
the middle of a card.

usage: make_published_screens.py <lang> <published-index.html> <out-dir> [manifest.json]
"""
import json
import os
import subprocess
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
BG = (11, 18, 32)          # canvas colour, used to pad short frames

SLUGS = ["published-01-hero", "published-02-features", "published-03-workflow",
         "published-04-testimonials"]


def main():
    lang = sys.argv[1]
    html = os.path.abspath(sys.argv[2])
    out_dir = os.path.abspath(sys.argv[3])
    manifest = sys.argv[4] if len(sys.argv) > 4 else "/tmp/wc-demo-manifest.json"
    os.makedirs(out_dir, exist_ok=True)

    full = os.path.join("/tmp", f"wc-full-{lang}.png")
    r = subprocess.run([sys.executable, os.path.join(HERE, "capture_page.py"), html, full],
                       capture_output=True, text=True)
    if not os.path.exists(full):
        raise SystemExit(f"[fatal] capture failed: {r.stdout}\n{r.stderr}")
    print(r.stdout.strip())

    im = Image.open(full).convert("RGB")
    W, H = im.size
    print(f"full page: {W}x{H}")

    with open(manifest, encoding="utf-8") as f:
        man = json.load(f)
    by_name = {it["name"]: it for it in man["items"]}

    def top_of(name, fallback):
        it = by_name.get(name)
        return it["y"] if it else fallback

    offsets = [0, top_of("Features", 800), top_of("Workflow", 1500), top_of("Quotes", 2000)]

    for slug, off in zip(SLUGS, offsets):
        off = max(0, min(off, max(0, H - 1080)))
        frame = Image.new("RGB", (W, 1080), BG)
        src = im.crop((0, off, W, min(off + 1080, H)))
        frame.paste(src, (0, 0))
        dst = os.path.join(out_dir, f"{slug}.png")
        frame.save(dst, "PNG")
        print(f"  {dst}  (offset {off})")


if __name__ == "__main__":
    main()
