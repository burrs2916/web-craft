#!/usr/bin/env python3
"""Measure the natural content height of every component in a published page.

Why this exists
---------------
Band components (hero-band / feature-cards / stat-band / …) are absolutely
positioned with an explicit height.  If that height does not match the real
content height you get either a clipped block or a large empty gap.  Guessing
the numbers is unreliable, so we measure them in a real browser.

How it works
------------
1. copy the published HTML to a temp file
2. inject a measurement script (runs after `load` + a tick, so the viewport
   fit script has already settled the page geometry)
3. run headless Chrome with --dump-dom
4. the script writes a JSON array into <pre id="__measure__">; parse it back

The script measures with `offsetHeight` (layout pixels, immune to the
`transform: scale()` the viewport fit script applies) and temporarily sets the
component root to `height:auto` to learn the natural content height.

usage: measure_layout.py <html-file> [--json out.json]
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

MEASURE_JS = r"""
<script>
(function(){
  function measure(){
    var out=[];
    var nodes=document.querySelectorAll('[data-component-id]');
    for(var i=0;i<nodes.length;i++){
      var w=nodes[i];
      var cid=w.getAttribute('data-component-id');
      var ctype=w.getAttribute('data-component-type');
      var boxH=w.offsetHeight;
      var top=w.style.top||'';
      var bot=w.style.bottom||'';
      var nat=boxH;
      var root=w.firstElementChild;
      if(root){
        var prev=root.style.height;
        root.style.height='auto';
        var h=root.offsetHeight;
        if(!h) h=root.scrollHeight;
        root.style.height=prev;
        if(h>0) nat=Math.ceil(h);
      }
      out.push({id:cid,type:ctype,boxH:boxH,naturalH:nat,
                pos:(bot&&!top)?('bottom:'+bot):top,
                offsetTop:w.offsetTop,
                rectTop:Math.round(w.getBoundingClientRect().top),
                rectBottom:Math.round(w.getBoundingClientRect().bottom)});
    }
    var page=document.querySelector('.page');
    var pre=document.createElement('pre');
    pre.id='__measure__';
    pre.textContent=JSON.stringify({
      items:out,
      pageOffsetHeight: page?page.offsetHeight:0,
      pageScrollHeight: page?page.scrollHeight:0,
      bodyScrollHeight: document.body.scrollHeight,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight
    });
    document.body.appendChild(pre);
  }
  if(document.readyState==='complete'){ setTimeout(measure,120); }
  else { window.addEventListener('load',function(){ setTimeout(measure,120); }); }
})();
</script>
"""


def measure(html_path: str) -> dict:
    with open(html_path, encoding="utf-8") as f:
        html = f.read()
    if "__measure__" in html:
        html = re.sub(r"<pre id=\"__measure__\">.*?</pre>", "", html, flags=re.S)
    html = html.replace("</body>", MEASURE_JS + "\n</body>")

    tmp_dir = os.path.dirname(os.path.abspath(html_path))
    tmp_html = os.path.join(tmp_dir, "__wc_measure_tmp.html")
    with open(tmp_html, "w", encoding="utf-8") as f:
        f.write(html)

    cmd = [
        CHROME,
        "--headless=old",
        "--no-sandbox",
        "--disable-gpu",
        "--hide-scrollbars",
        "--window-size=1920,1080",
        "--virtual-time-budget=6000",
        "--dump-dom",
        "file://" + tmp_html,
    ]
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=120).stdout
    try:
        os.remove(tmp_html)
    except OSError:
        pass

    m = re.search(r"<pre id=\"__measure__\">(.*?)</pre>", out, re.S)
    if not m:
        raise SystemExit("[fatal] measurement payload not found in chrome dump")
    import html as html_mod
    return json.loads(html_mod.unescape(m.group(1)))


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    html_path = sys.argv[1]
    data = measure(html_path)
    if "--json" in sys.argv:
        dest = sys.argv[sys.argv.index("--json") + 1]
        with open(dest, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
    print(f"page: offsetH={data['pageOffsetHeight']} scrollH={data['pageScrollHeight']} "
          f"bodyScrollH={data['bodyScrollHeight']} viewport={data['innerWidth']}x{data['innerHeight']}")
    print(f"{'type':18s} {'id':14s} {'box':>6s} {'natural':>8s} {'top':>7s} {'rTop':>7s} {'rBot':>7s}  pos")
    for it in data["items"]:
        print(f"{it['type']:18s} {it['id'][-12:]:14s} {it['boxH']:6d} {it['naturalH']:8d} "
              f"{it.get('offsetTop',0):7d} {it.get('rectTop',0):7d} {it.get('rectBottom',0):7d}  {it['pos']}")


if __name__ == "__main__":
    main()
