#!/usr/bin/env python3
"""Measure the demo page in a real browser and rewrite every block height.

Why
---
Band components are absolutely positioned with an explicit height.  If that
height does not match the real content height the block is either clipped
(cut off) or leaves a hole (empty gap).  The only reliable source of truth is
a real layout engine, so this script

  1. regenerates the published artifact (preview_open),
  2. measures the natural content height of every component in headless
     Chrome (measure_layout.py),
  3. rewrites each component's height and re-stacks the y offsets,
  4. updates the canvas height,
  5. repeats until the numbers stop moving.

usage: refit_layout.py [--max-passes 4] [--lang zh]
"""
import json
import os
import subprocess
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from measure_layout import measure  # noqa: E402

MANIFEST = os.environ.get("WC_DEMO_MANIFEST", "/tmp/wc-demo-manifest.json")
PREVIEW_ROOT = os.path.expanduser(
    "~/Library/Application Support/BURRS.AI-WebCraft/web-craft-preview")
TOOLS = HERE


def detect_port():
    for p in range(18755, 18766):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{p}/health", timeout=2) as r:
                d = json.loads(r.read().decode())
        except Exception:
            continue
        if (d.get("serviceName") or d.get("product") or "") == "web-craft":
            return str(p)
    raise SystemExit("!! no web-craft agent-api")


PORT = detect_port()


def ops(action, args):
    body = json.dumps({"action": action, "args": args, "target": "main"}).encode()
    req = urllib.request.Request(
        f"http://127.0.0.1:{PORT}/canvas-ops", data=body,
        headers={"Content-Type": "application/json", "Accept": "application/json"})
    out = json.loads(urllib.request.urlopen(req, timeout=300).read().decode())
    if not out.get("ok"):
        raise SystemExit(f"[{action}] FAILED: {json.dumps(out.get('error'), ensure_ascii=False)[:400]}")
    return out.get("data") or {}


def regenerate(scene_id: str) -> str:
    """Ask the app to rebuild the published artifact; return the index.html path."""
    print("  preview_open ...")
    ops("preview_open", {"sceneId": scene_id})
    idx = os.path.join(PREVIEW_ROOT, scene_id, "static-html", "index.html")
    if not os.path.exists(idx):
        raise SystemExit(f"[fatal] preview artifact not found: {idx}")
    return idx


def main():
    max_passes = 3
    if "--max-passes" in sys.argv:
        max_passes = int(sys.argv[sys.argv.index("--max-passes") + 1])
    with open(MANIFEST, encoding="utf-8") as f:
        man = json.load(f)
    scene_id = man["sceneId"]
    items = man["items"]
    by_id = {it["id"]: it for it in items}

    for p in range(1, max_passes + 1):
        print(f"\n=== pass {p} ===")
        idx = regenerate(scene_id)
        data = measure(idx)
        measured = {it["id"]: it for it in data["items"]}

        # 高度规则：
        #  * navbar 根节点是 height:100%，"natural" 无意义 —— 固定 72。
        #  * 其余组件高度 = 实测自然高度（既不裁切也不留洞）。
        #  * site-footer 是贴底语义：发布端把页脚条累加进页面总高，所以
        #    **画布高只算内容底（不含页脚）**，否则页脚上方会出现一条空洞。
        #  * 倒数第二块（marquee）高度对齐页脚高 F，让编辑端的贴底页脚正好
        #    覆盖它 —— 编辑端与发布端都不重叠、不留洞。
        footer = items[-1] if items and items[-1]["type"] == "site-footer" else None
        F = 0
        if footer:
            fm = measured.get(footer["id"])
            F = max(fm["naturalH"], footer["height"]) if fm else footer["height"]

        changes = []
        y = 0
        for i, it in enumerate(items):
            m = measured.get(it["id"])
            if not m:
                continue
            h = it["height"]
            if it["type"] == "navbar-horizontal":
                h = 72
            elif it["type"] == "site-footer":
                h = F
            else:
                nat = m["naturalH"]
                if footer and i == len(items) - 2:
                    nat = max(nat, F)          # 末段填充带：与页脚等高
                h = int(nat)
            if h != it["height"] or it["y"] != y:
                changes.append((it["id"], it["name"], it["type"], it["height"], h, it["y"], y))
            it["height"] = h
            it["y"] = y
            if not (footer and it["id"] == footer["id"]):
                y += h                            # 页脚不占画布高度
        canvas_h = y

        print(f"  page height {data['pageOffsetHeight']} / body {data['bodyScrollHeight']}")
        for cid, name, ctype, old_h, new_h, old_y, new_y in changes:
            print(f"    {ctype:16s} {name:8s} h {old_h:5d} -> {new_h:5d}   y {old_y:5d} -> {new_y:5d}")

        if changes:
            for it in items:
                ops("component_update", {"id": it["id"], "transform": {
                    "x": 0, "y": it["y"], "width": 1920, "height": it["height"]}})
            ops("canvas_set", {"canvas": {"height": canvas_h}})
            man["canvasHeight"] = canvas_h
            with open(MANIFEST, "w", encoding="utf-8") as f:
                json.dump(man, f, ensure_ascii=False, indent=1)
        else:
            print("  converged")
            break

    print(f"\nfinal canvas height: {man.get('canvasHeight')}")


if __name__ == "__main__":
    main()
