#!/usr/bin/env python3
"""Build the polished synthetic demo site used for Microsoft Store screenshots.

Everything on the page is GENERATED copy — no user or customer data is used.
The script runs against a throwaway database (the real dev DB is moved aside
while the captures are taken) and is re-runnable: it clears the canvas first,
so you can iterate on the design without accumulating leftovers.

Design system (deliberate, not ad-hoc)
--------------------------------------
  canvas  #0B1220 deep navy        raised band #101B30
  accent  #38BDF8 (sky) -> #818CF8 (indigo), one brand ramp
  text    #F8FAFC / #CBD5E1 / #8FA0BC   (three levels, never more)
  grid    contentMaxWidth 1280, 80px outer gutter
  rhythm  alternating raised / flat bands, one hairline between them

Height discipline
-----------------
Band components are absolutely positioned with an explicit height.  If that
height is wrong the block is either clipped or leaves a hole.  This script
writes a *nominal* height; `refit_layout.py` then measures the real content
height in headless Chrome and rewrites every height + y offset until the
stack has no clipped and no empty block.
"""
import json
import os
import sys
import urllib.request

LANG = sys.argv[1] if len(sys.argv) > 1 else "zh"
MANIFEST = os.environ.get("WC_DEMO_MANIFEST", "/tmp/wc-demo-manifest.json")


def detect_port():
    """Find the web-craft agent API (18755 may be taken by another app)."""
    for p in range(18755, 18766):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{p}/health", timeout=2) as r:
                d = json.loads(r.read().decode())
        except Exception:
            continue
        name = d.get("serviceName") or d.get("product") or ""
        if name == "web-craft":
            return str(p)
    raise SystemExit("!! no web-craft agent-api found on 18755-18765")


PORT = detect_port()
HDRS = {"Content-Type": "application/json", "Accept": "application/json"}
DEV_DB = "/Volumes/HPFX900固态盘/GITHUB_PRO/web-craft/src-tauri/.data/dev/webcraft.db"


def ops(action, args, port=PORT):
    body = json.dumps({"action": action, "args": args, "target": "main"}).encode()
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/canvas-ops", data=body, headers=HDRS
    )
    out = json.loads(urllib.request.urlopen(req, timeout=180).read().decode())
    if not out.get("ok"):
        txt = json.dumps(out.get("error") or out, ensure_ascii=False)
        raise SystemExit(f"[{action}] FAILED: {txt[:400]}")
    return out.get("data") or {}


# ------------------------------------------------------------------ content
COPY = {
    "zh": {
        "brand": "AI-WebCraft",
        "nav": ["产品能力", "工作流", "客户评价", "价格"],
        "badge": "本地优先 · 无需注册 · 数据不出本机",
        "hero_title": "拖出页面，交给 AI 收尾",
        "hero_sub": "可视化编辑器 + AI 助手，一块画布走到生产环境",
        "hero_desc": "拖拽组件拼出页面，AI 直接替你改布局、换文案、加区块；"
                     "同一份画布一键导出 HTML / React / Vue / Angular，"
                     "或用 SFTP 直接发布到你的服务器。所有数据留在本机。",
        "cta": ["免费下载", "看看它能做什么"],
        "stat_title": "这些数字都对应编辑器里真实存在的东西",
        "stat_lead": "不是宣传话术，是组件库里能点开给你看的功能。",
        "stats": [
            {"value": "233", "label": "内置组件"},
            {"value": "4", "label": "代码导出框架"},
            {"value": "3", "label": "AI 能力模块"},
            {"value": "0", "label": "上传的数据量"},
        ],
        "features_title": "一个编辑器，覆盖从草图到上线",
        "features_lead": "不必在设计工具、代码仓库和部署脚本之间来回切换。",
        "features": [
            {"icon": "🧩", "title": "可视化搭建",
             "desc": "233 个组件自由组合，属性面板逐项调到像素级；布局、字体、渐变、边框、间距全部可控。"},
            {"icon": "🤖", "title": "AI 直接接管",
             "desc": "AI 助手在画布里动手：改布局、换文案、加区块、批量调样式。你说需求，它改画布。"},
            {"icon": "🪞", "title": "反推复刻",
             "desc": "给一个参考网址，AI 拆解它的结构与视觉，重新搭出一份属于你的页面。"},
            {"icon": "🧱", "title": "多框架导出",
             "desc": "同一份画布导出成干净的静态 HTML、React、Vue 或 Angular 代码，样式保持一致。"},
            {"icon": "🚀", "title": "部署与同步",
             "desc": "内置 SFTP 客户端与终端，一键把产物传到服务器，自动化任务可以串起整条流水线。"},
            {"icon": "🗂️", "title": "代码工作台",
             "desc": "文件树、多标签编辑、Git 友好目录结构，在可视化与源码之间随时切换。"},
        ],
        "flow_title": "四步，从想法到上线",
        "flow_lead": "每一步都在同一个窗口里完成，不需要导出再导入。",
        "marquee_title": "同一套工具，覆盖不同规模的团队",
        "marquee_lead": "从三人的创业团队到跨部门的内容平台，交付方式保持一致。",
        "marquee_items": ["SaaS", "金融科技", "教育", "制造", "医疗健康", "咨询", "电商", "媒体"],
        "flow": [
            {"icon": "🧱", "title": "搭出版面",
             "desc": "拖组件、拼区块、定栅格，画布实时预览与最终产物像素一致。"},
            {"icon": "✨", "title": "让 AI 补细节",
             "desc": "让助手按你的描述调整结构与文案，或直接反推一个参考站点。"},
            {"icon": "🚀", "title": "导出或直发",
             "desc": "导出标准代码交付给团队，或用 SFTP 直接推到生产服务器。"},
            {"icon": "🔁", "title": "持续迭代",
             "desc": "改完再发，版本可回溯，历史检查点随时还原。"},
        ],
        "quote_title": "团队怎么说",
        "quote_lead": "来自早期试用者的反馈（示例文案）。",
        "quotes": [
            {"text": "以前改一个落地页要开三个工具。现在拖完就能导出，团队里非工程同学也能自己改。",
             "name": "产品负责人", "role": "SaaS 团队"},
            {"text": "AI 助手是真的在改画布，不是给建议。给一句“把这里换成三列卡片”，它直接就改了。",
             "name": "前端工程师", "role": "工具团队"},
            {"text": "本地优先这点对我们很重要，客户资料不出内网，采购直接放行。",
             "name": "技术负责人", "role": "金融行业"},
        ],
        "cta_band_title": "现在就把第一个站点搭出来",
        "cta_band_desc": "免费版即可使用全部基础能力，无需信用卡，无需注册。",
        "footer_brand": "AI-WebCraft",
        "footer_copy": "© 2026 BURRS · 本地优先，不收集任何数据",
        "footer_cols": [
            {"title": "产品", "links": [{"text": "功能概览"}, {"text": "组件库"}, {"text": "更新日志"}]},
            {"title": "资源", "links": [{"text": "文档"}, {"text": "快捷键"}, {"text": "常见问题"}]},
            {"title": "联系", "links": [{"text": "GitHub"}, {"text": "支持邮箱"}, {"text": "隐私政策"}]},
        ],
    },
    "en": {
        "brand": "AI-WebCraft",
        "nav": ["Features", "Workflow", "Customers", "Pricing"],
        "badge": "Local-first · No account · Data never leaves your PC",
        "hero_title": "Drag it out. Let AI finish it.",
        "hero_sub": "A visual editor and an AI assistant, one canvas to production",
        "hero_desc": "Drag components into place, let AI rewrite the layout, copy and sections, "
                     "then export the same canvas as clean HTML, React, Vue or Angular - "
                     "or push it straight to your server over SFTP. Everything stays on your machine.",
        "cta": ["Download free", "See what it does"],
        "stat_title": "Every number maps to something real in the editor",
        "stat_lead": "Not marketing copy - features you can open and use.",
        "stats": [
            {"value": "233", "label": "Built-in components"},
            {"value": "4", "label": "Export frameworks"},
            {"value": "3", "label": "AI capability modules"},
            {"value": "0", "label": "Data uploaded"},
        ],
        "features_title": "One editor, from first wireframe to live site",
        "features_lead": "No more hopping between a design tool, a repo and a deploy script.",
        "features": [
            {"icon": "🧩", "title": "Compose visually",
             "desc": "233 components, tuned property by property - layout, type, gradients, borders and spacing down to the pixel."},
            {"icon": "🤖", "title": "AI takes the wheel",
             "desc": "The assistant works inside the canvas: restructures sections, rewrites copy, adds blocks, restyles in bulk."},
            {"icon": "🪞", "title": "Rebuild from a reference",
             "desc": "Give it a page to look at and it deconstructs the structure and visual, then rebuilds it as yours."},
            {"icon": "🧱", "title": "Export anywhere",
             "desc": "The same canvas ships as clean static HTML, React, Vue or Angular, with styling that stays consistent."},
            {"icon": "🚀", "title": "Deploy and sync",
             "desc": "A built-in SFTP client and terminal put the output on your server, and automation tasks chain the whole pipeline."},
            {"icon": "🗂️", "title": "Code workbench",
             "desc": "File tree, multi-tab editing and a Git-friendly layout, so you can drop between canvas and source at will."},
        ],
        "flow_title": "Idea to live site in four steps",
        "flow_lead": "Each step happens in the same window - nothing to export and re-import.",
        "marquee_title": "One toolchain, from three-person teams to whole departments",
        "marquee_lead": "The way you ship stays the same no matter how big the team gets.",
        "marquee_items": ["SaaS", "Fintech", "Education", "Manufacturing", "Healthcare", "Consulting", "Commerce", "Media"],
        "flow": [
            {"icon": "🧱", "title": "Lay out the page",
             "desc": "Drag components, stack blocks, fix the grid. The canvas preview matches the shipped pixels."},
            {"icon": "✨", "title": "Let AI fill the gaps",
             "desc": "Ask the assistant to restructure the copy and layout, or rebuild from a reference site outright."},
            {"icon": "🚀", "title": "Export or ship",
             "desc": "Hand standard code to your team, or push it to production over SFTP yourself."},
            {"icon": "🔁", "title": "Keep iterating",
             "desc": "Edit and redeploy as often as you like - versions are traceable and checkpoints restore."},
        ],
        "quote_title": "What early users say",
        "quote_lead": "Feedback from pilot teams (sample copy).",
        "quotes": [
            {"text": "A landing page used to mean three tools. Now I drag it together and export - non-engineers on the team edit it themselves.",
             "name": "Head of Product", "role": "SaaS team"},
            {"text": "The assistant actually edits the canvas, it does not just advise. I said 'make this a three-column card row' and it just did.",
             "name": "Frontend Engineer", "role": "Tooling team"},
            {"text": "Local-first was the deciding factor for us. Client material never leaves the network, and procurement signed off immediately.",
             "name": "Engineering Lead", "role": "Financial services"},
        ],
        "cta_band_title": "Ship your first site today",
        "cta_band_desc": "The free tier includes every core editing feature. No card, no sign-up.",
        "footer_brand": "AI-WebCraft",
        "footer_copy": "© 2026 BURRS · Local-first, collects no personal data",
        "footer_cols": [
            {"title": "Product", "links": [{"text": "Overview"}, {"text": "Components"}, {"text": "Changelog"}]},
            {"title": "Resources", "links": [{"text": "Docs"}, {"text": "Shortcuts"}, {"text": "FAQ"}]},
            {"title": "Contact", "links": [{"text": "GitHub"}, {"text": "Support"}, {"text": "Privacy"}]},
        ],
    },
}

C = COPY[LANG]

# ------------------------------------------------------------------- tokens
CANVAS = "#0B1220"
RAISED = "#101B30"
HAIRLINE = "rgba(148,163,184,0.16)"
TXT_HI = "#F8FAFC"
TXT_MID = "#CBD5E1"
TXT_LOW = "#8FA0BC"
ACCENT_A = "#38BDF8"
ACCENT_B = "#818CF8"

W = 1920            # canvas width (app baseline; canvas_set cannot narrow it)
GUTTER = 80         # outer gutter
MAXW = 1280         # content max width


def link(t, variant="url"):
    return {"text": t, "link": "", "linkTarget": "_self", "linkType": variant, "sourceUrl": ""}


def menu(label, **kw):
    """navbar menuItems use the MenuItem contract (editor/utils/menuItems.ts).

    `menuItems` is stored as a JSON **string**; items support label / icon /
    color / fontSize / isDivider / children.
    """
    item = {"label": label, "href": "", "linkType": "none", "newTab": False}
    item.update(kw)
    return item


def add(kind, name, transform, config):
    res = ops("component_add", {
        "type": kind, "name": name, "transform": transform, "config": config,
    })
    cid = res.get("componentId") or res.get("id") or (res.get("component") or {}).get("id")
    print(f"  + {kind:16s} {name:12s} -> {cid}")
    return cid


# ------------------------------------------------------------------- build
ov = ops("overview", {})
sc = ov.get("scene") or {}
scene_id = sc.get("sceneId")
view_id = sc.get("activeViewId")
print("target scene:", scene_id, sc.get("sceneName"), "| view:", view_id)


# ── 清场 ──────────────────────────────────────────────────────────────────
# 三个坑（都踩过）：
#  1) component_batch_remove 的参数名是 `ids`（不是 `componentIds`）。
#  2) component_list 返回的是**缓存快照**，不能用来判断"还有没有组件"；
#     真值在 scene_inspect（编辑器内存态）。
#  3) 库里可能残留前端已不认识的「孤儿组件」——它们照样渲染（与新组件重叠），
#     但 component_batch_remove 会以 WC_CANVAS_NOT_FOUND 整批中止（atomic）。
def db_components(scene_id: str) -> list:
    import sqlite3
    con = sqlite3.connect(f"file:{DEV_DB}?mode=ro", uri=True)
    try:
        row = con.execute("select views from scenes where id = ?", (scene_id,)).fetchone()
    finally:
        con.close()
    if not row:
        return []
    out = []
    for v in json.loads(row[0] or "[]"):
        out.extend(v.get("components") or [])
    return out


def purge_orphans(scene_id: str, live_ids: set) -> int:
    """Delete DB components the editor no longer knows about."""
    import sqlite3
    orphans = [c for c in db_components(scene_id) if c.get("id") not in live_ids]
    if not orphans:
        return 0
    con = sqlite3.connect(DEV_DB)
    try:
        row = con.execute("select views from scenes where id = ?", (scene_id,)).fetchone()
        views = json.loads(row[0] or "[]")
        orphan_set = {c["id"] for c in orphans}
        for v in views:
            v["components"] = [c for c in (v.get("components") or []) if c.get("id") not in orphan_set]
        con.execute("update scenes set views = ? where id = ?",
                    (json.dumps(views, ensure_ascii=False), scene_id))
        con.commit()
    finally:
        con.close()
    return len(orphans)


def clear_all():
    """Remove every component of the active view, then verify against the DB."""
    for _ in range(5):
        si = ops("scene_inspect", {"detail": "full"})
        ids = [c["id"] for v in (si.get("views") or [])
               for c in (v.get("components") or []) if c.get("id")]
        if ids:
            print(f"  removing {len(ids)} component(s)")
            for i in range(0, len(ids), 8):
                ops("component_batch_remove", {"ids": ids[i:i + 8], "confirm": True})
        n = purge_orphans(scene_id, set(ids))
        if n:
            print(f"  purged {n} orphan component(s)")
        left = [c.get("id") for c in db_components(scene_id) if c.get("id")]
        if not left:
            print("  canvas cleared")
            return
        print(f"  retrying, {len(left)} left")
    raise SystemExit("[fatal] 清场失败")


clear_all()

# --- canvas ----------------------------------------------------------------
# canvas.background is an OBJECT: {"type":"solid","color":"#..."} — a bare
# string is silently dropped and the canvas falls back to white.
# fitMode "width-fill" = long-page document flow (contain would scale the
# whole page down into the viewport and shrink everything).
ops("canvas_set", {"canvas": {
    "width": W,
    "height": 3000,
    "fitMode": "width-fill",
    "background": {"type": "solid", "color": CANVAS},
    "fontFamily": "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', "
                  "'Microsoft YaHei', Helvetica, Arial, sans-serif",
}})
print("  canvas set:", CANVAS, f"{W}x3000 (width-fill)")

# --- layout ----------------------------------------------------------------
# (type, name, nominal height, config) — heights are fixed up by refit_layout.py
LAYOUT = []

# 1) navbar —— 品牌在左（图标 + 高亮白），细分隔线，导航链接紧随其后
LAYOUT.append(("navbar-horizontal", "Nav", 72, {
    "menuItems": json.dumps(
        [menu(C["brand"], icon="◈", color=TXT_HI, fontSize=18),
         menu("", isDivider=True),
         *[menu(t) for t in C["nav"]]],
        ensure_ascii=False),
    "horizontalAlign": "flex-start",
    "itemTextAlign": "left",
    "backgroundColor": "rgba(9,14,26,0.88)",
    "backgroundOpacity": 88,
    "blurEnabled": True,
    "blurAmount": 16,
    "menuColor": TXT_MID,
    "menuFontSize": 15,
    "menuFontWeight": 500,
    "menuActiveColor": TXT_HI,
    "menuActiveWeight": 600,
    "activeKey": "0",
    "menuGap": 34,
    "itemPaddingX": 4,
    "indicatorEnabled": False,
    "dividerEnabled": True,
    "dividerColor": HAIRLINE,
    "dividerWidth": 1,
    "paddingX": GUTTER,
    "borderEnabled": False,
    "shadowEnabled": True,
    "shadowBlur": 28,
    "shadowColor": "rgba(0,0,0,0.45)",
}))

# 2) hero —— 徽标 + 渐变标题 + 副标题 + 描述 + 双 CTA
LAYOUT.append(("hero-band", "Hero", 480, {
    "badgeText": C["badge"],
    "title": C["hero_title"],
    "titleFontSize": 62,
    "titleColor": TXT_HI,
    "gradientEnabled": True,
    "gradientFrom": ACCENT_A,
    "gradientTo": ACCENT_B,
    "gradientDirection": "to-right",
    "subtitle": C["hero_sub"],
    "subtitleFontSize": 22,
    "subtitleColor": TXT_MID,
    "description": C["hero_desc"],
    "descriptionFontSize": 16,
    "descriptionColor": TXT_LOW,
    "ctaItems": [
        {**link(C["cta"][0]), "variant": "primary"},
        {**link(C["cta"][1]), "variant": "outline"},
    ],
    "ctaGap": 16,
    "ctaHoverEffect": "liftGlow",
    "align": "center",
    "contentMaxWidth": 1120,
    "paddingY": 80,
    "paddingX": GUTTER,
}))

# 3) stats —— 抬升底色带
LAYOUT.append(("stat-band", "Stats", 300, {
    "title": C["stat_title"],
    "titleFontSize": 26,
    "titleColor": TXT_HI,
    "lead": C["stat_lead"],
    "leadFontSize": 15,
    "leadColor": TXT_LOW,
    "items": C["stats"],
    "bgKind": "color",
    "bgColor": RAISED,
    "align": "center",
    "contentMaxWidth": MAXW,
    "paddingY": 72,
    "paddingX": GUTTER,
}))

# 4) features —— 6 张卡片 / 3 列
LAYOUT.append(("feature-cards", "Features", 700, {
    "title": C["features_title"],
    "titleFontSize": 34,
    "titleColor": TXT_HI,
    "lead": C["features_lead"],
    "leadFontSize": 16,
    "leadColor": TXT_LOW,
    "columnMode": "fixed",
    "columns": 3,
    "gap": 24,
    "cardBg": "rgba(255,255,255,0.04)",
    "cardBorderColor": HAIRLINE,
    "cardBorderWidth": 1,
    "cardRadius": 16,
    "cardPadding": 28,
    "cardHoverEffect": "lift",
    "items": [
        {**link(it["title"]), "icon": it["icon"], "title": it["title"], "desc": it["desc"]}
        for it in C["features"]
    ],
    "align": "center",
    "contentMaxWidth": MAXW,
    "paddingY": 96,
    "paddingX": GUTTER,
}))

# 5) workflow 标题带 —— 只放标题 + 副标题 + 分隔线
LAYOUT.append(("section-band", "Workflow", 240, {
    "title": C["flow_title"],
    "titleFontSize": 34,
    "titleColor": TXT_HI,
    "lead": C["flow_lead"],
    "leadFontSize": 16,
    "leadColor": TXT_LOW,
    "dividerEnabled": True,
    "dividerColor": HAIRLINE,
    "bgKind": "none",
    "bgColor": "",
    "align": "center",
    "contentMaxWidth": MAXW,
    "paddingY": 72,
    "paddingX": GUTTER,
}))

# 6) steps —— 4 列流程卡
LAYOUT.append(("feature-cards", "Steps", 260, {
    "title": "",
    "lead": "",
    "columnMode": "fixed",
    "columns": 4,
    "gap": 24,
    "cardBg": "rgba(255,255,255,0.035)",
    "cardBorderColor": HAIRLINE,
    "cardBorderWidth": 1,
    "cardRadius": 16,
    "cardPadding": 26,
    "cardHoverEffect": "lift",
    "items": [
        {**link(""), "icon": it["icon"], "title": it["title"], "desc": it["desc"]}
        for it in C["flow"]
    ],
    "align": "center",
    "contentMaxWidth": MAXW,
    "paddingY": 40,
    "paddingX": GUTTER,
}))

# 7) quotes —— 评价墙（抬升底色带）
LAYOUT.append(("testimonial-wall", "Quotes", 460, {
    "title": C["quote_title"],
    "titleFontSize": 34,
    "titleColor": TXT_HI,
    "lead": C["quote_lead"],
    "leadFontSize": 16,
    "leadColor": TXT_LOW,
    "items": [
        {"text": q["text"], "name": q["name"], "role": q["role"], "source": ""}
        for q in C["quotes"]
    ],
    "bgKind": "color",
    "bgColor": RAISED,
    "align": "center",
    "contentMaxWidth": MAXW,
    "paddingY": 88,
    "paddingX": GUTTER,
}))

# 8) CTA —— 收尾行动带
LAYOUT.append(("hero-band", "CTA", 300, {
    "badgeText": "",
    "title": C["cta_band_title"],
    "titleFontSize": 40,
    "titleColor": TXT_HI,
    "gradientEnabled": True,
    "gradientFrom": ACCENT_A,
    "gradientTo": ACCENT_B,
    "gradientDirection": "to-right",
    "subtitle": C["cta_band_desc"],
    "subtitleFontSize": 17,
    "subtitleColor": TXT_MID,
    "description": "",
    "ctaItems": [
        {**link(C["cta"][0]), "variant": "primary"},
        {**link(C["cta"][1]), "variant": "outline"},
    ],
    "ctaGap": 16,
    "ctaHoverEffect": "liftGlow",
    "bgKind": "color",
    "bgColor": "#16203A",
    "align": "center",
    "contentMaxWidth": MAXW,
    "paddingY": 72,
    "paddingX": GUTTER,
}))

# 9) marquee —— 末段填充带
# 为什么需要它：site-footer 是「贴底」语义 —— 编辑区贴画布底、发布端贴 .page 底，
# 两端差一个页脚高。发布端把页脚条累加进页面总高，所以画布高必须等于**内容底**
# （不含页脚），否则页脚上方会多出一整条空洞。
# 这里用一条真实的 marquee 带把这段高度填满：发布端它是内容，编辑端它正好被
# 贴底页脚覆盖 —— 两端都严丝合缝。
LAYOUT.append(("logo-marquee", "Marquee", 288, {
    "title": C["marquee_title"],
    "titleFontSize": 24,
    "titleColor": TXT_HI,
    "lead": C["marquee_lead"],
    "leadFontSize": 15,
    "leadColor": TXT_LOW,
    "items": [
        {"name": n, "source": "", "link": "", "linkTarget": "_self"}
        for n in C["marquee_items"]
    ],
    "direction": "left",
    "duration": 36,
    "gap": 56,
    "logoHeight": 40,
    "pauseOnHover": True,
    "bgKind": "none",
    "bgColor": "",
    "align": "center",
    "contentMaxWidth": MAXW,
    "paddingY": 56,
    "paddingX": GUTTER,
}))

# 10) footer —— 贴底，位置由 bottom:0 语义决定，其 transform.y 不参与布局
LAYOUT.append(("site-footer", "Footer", 288, {
    "brand": C["footer_brand"],
    "brandFontSize": 20,
    "brandFontWeight": 600,
    "brandColor": TXT_HI,
    "copyright": C["footer_copy"],
    "copyrightColor": TXT_LOW,
    "columns": [
        {"title": col["title"], "links": [link(l["text"]) for l in col["links"]]}
        for col in C["footer_cols"]
    ],
    "groupColor": TXT_MID,
    "bgKind": "color",
    "bgColor": "#0D1729",
    "topBorderColor": HAIRLINE,
    "topBorderWidth": 1,
    "align": "left",
    "contentMaxWidth": MAXW,
    "paddingX": GUTTER,
    "paddingY": 56,
}))

# --- 落件 ---------------------------------------------------------------
y = 0
manifest = []
for kind, name, height, config in LAYOUT:
    cid = add(kind, name, {"x": 0, "y": y, "width": W, "height": height}, config)
    manifest.append({"id": cid, "type": kind, "name": name, "height": height, "y": y})
    y += height

print(f"  stacked {len(manifest)} components, total height {y}")
with open(MANIFEST, "w", encoding="utf-8") as f:
    json.dump({"lang": LANG, "sceneId": scene_id, "viewId": view_id,
               "canvasHeight": y, "items": manifest}, f, ensure_ascii=False, indent=1)
print("manifest:", MANIFEST)
print("done:", json.dumps({"sceneId": scene_id, "viewId": view_id}, ensure_ascii=False))
