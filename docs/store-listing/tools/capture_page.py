#!/usr/bin/env python3
"""Capture a full-page screenshot of a published WebCraft artifact.

Why a dedicated tool
--------------------
The published page recomputes its own height in JS (see src/codegen/viewport.ts):
`page height = max(canvasHeight, viewportHeight) + footerHeight`.
Because the height depends on the viewport height, a naive headless capture is
circular: a taller window makes the page taller, so the footer always ends up
below the fold and never appears in the shot.

Fix: capture from a patched copy in which `window.innerHeight` is pinned to a
small value.  That removes the "at least one screen tall" term, so the page
height becomes exactly `canvasHeight + footerHeight` regardless of the capture
window, and one screenshot contains the whole page.

The copy is written next to the original so relative `assets/...` references
keep resolving (a copy in /tmp loses the stylesheet and the page collapses).

usage: capture_page.py <html-file> <out.png> [--width 1920]
"""
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from measure_layout import measure  # noqa: E402

CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

# Pin the viewport height so the page height stops depending on the capture
# window.  Must run before the fit script (inline in <head> for preview.html,
# in assets/js/main.js for the published artifact).
PATCH = r"""
<script>
try{
  Object.defineProperty(window,'innerHeight',{configurable:true,get:function(){return 64;}});
}catch(e){}
</script>
"""


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    src = os.path.abspath(sys.argv[1])
    out = os.path.abspath(sys.argv[2])
    width = 1920
    if "--width" in sys.argv:
        width = int(sys.argv[sys.argv.index("--width") + 1])

    with open(src, encoding="utf-8") as f:
        html = f.read()
    html = re.sub(r"<pre id=\"__measure__\">.*?</pre>", "", html, flags=re.S)
    # inject right after <head> so it precedes any inline fit script
    if "<head" in html:
        i = html.find(">", html.find("<head")) + 1
        html = html[:i] + PATCH + html[i:]
    else:
        html = PATCH + html

    tmp = os.path.join(os.path.dirname(src), "__wc_capture_tmp.html")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(html)

    try:
        data = measure(tmp)
        page_h = data["pageOffsetHeight"] or data["bodyScrollHeight"]
        print(f"page height: {page_h} (viewport {data['innerWidth']}x{data['innerHeight']})")
        cmd = [
            CHROME,
            "--headless=old",
            "--no-sandbox",
            "--disable-gpu",
            "--hide-scrollbars",
            "--force-device-scale-factor=1",
            f"--window-size={width},{page_h}",
            "--virtual-time-budget=8000",
            f"--screenshot={out}",
            "file://" + tmp,
        ]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if not os.path.exists(out):
            raise SystemExit(f"[fatal] screenshot failed: {r.stderr[-500:]}")
        print("saved:", out, os.path.getsize(out), "bytes")
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass


if __name__ == "__main__":
    main()
