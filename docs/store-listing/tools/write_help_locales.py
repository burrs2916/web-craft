#!/usr/bin/env python3
"""写入「使用手册」词表（zh-CN / en-US）。

手册正文放在 pages.json 的 HelpWindowPage 节点下 —— 命名空间按文件所在目录
推断（src/pages → pages），与 i18n-codemod 的产物结构一致，codemod 以后再跑
也只会往同一节点里合并，不会冲掉手写键。

用法: python3 docs/store-listing/tools/write_help_locales.py
"""
from __future__ import annotations

import json
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
LOCALES = os.path.join(ROOT, "src", "locales")

ZH = {
    "title": "使用手册",
    "subtitle": "从新建网站到上线部署的完整流程",
    "close": "关闭",
    "app_name": "AI-WebCraft",
    "footer": "本手册对应版本",
    "s1": {
        "title": "我的网站：一切从这里开始",
        "lead": "左侧导航第一项「我的网站」是整个工具的中枢。你在这里创建、编辑、发布网站，每个网站都有明确状态：草稿、已发布、已绑定站点。",
        "p1": "顶部四个统计卡片（全部网站 / 已发布 / 草稿 / 已绑定站点）点一下即可筛选，搜索框按名称与描述过滤。",
        "p2": "卡片上的「⋯」菜单是全套操作入口：编辑网站信息、设置工作目录、解除项目绑定、绑定站点、站点运维、发布、删除网站。",
        "p3": "卡片上的地球图标代表已绑定线上站点（显示域名与服务器），文件夹图标代表工作目录——工具把生成的产物写到这里。",
        "p4": "「+ 新建网站」创建站点；站点数量、发布状态与绑定情况都在卡片上一眼可见。",
        "caption": "我的网站：站点卡片、状态统计与操作菜单",
    },
    "s2": {
        "title": "新建网站：一次把方向定好",
        "lead": "新建网站对话框只需要几项信息。创建后除代码模板外都可以随时修改，所以第一次不妨想清楚再动手。",
        "p1": "网站名称：给人看的名字，中文即可。",
        "p2": "英文名称（项目标识）：英文短横线命名，例如 acme-site。它同时就是生成出来的工程目录名。",
        "p3": "网站描述（可选）：一句话说明这个站点是做什么的，会显示在卡片上。",
        "p4": "站点性质：自动判定 / 纯静态 / 动态。它决定 API 全局配置怎么填、事件能不能取数，创建后仍可在「API 配置」里改。",
        "p5": "选择代码模板：React / Vue / Angular / Svelte，创建后固定不可更改——选错只能删掉重建。",
        "caption": "新建网站对话框：名称、标识、站点性质与代码模板",
    },
    "s3": {
        "title": "设置工作目录：接上你的项目",
        "lead": "新建之后第一件事是给站点一个工作目录（本地文件夹）。工具会把你画的内容生成成完整工程写进去，之后就能像普通项目一样管理。",
        "p1": "卡片菜单 →「设置工作目录」，选择本地文件夹即可。",
        "p2": "两种工作模式：接管模式（项目源码只读，工具只按清单管理自己生成的产物）/ 托管模式（工作目录归工具管理，发布时按清单清理重建）。",
        "p3": "「参考项目与工作目录」窗口（反推工作室）可以把已有项目目录作为只读参考：照着参考项目重建页面，产物仍写回你自己的工作目录。",
        "p4": "解除项目绑定时，务必确认是否「同时清除站点与场景的工作目录」——留着旧输出目录，容易把历史产物当成新产物。",
        "tip": "设置工作目录会顺带把 Agent API 契约写进该目录；重新设置目录会重新生成契约。",
        "caption": "参考项目与工作目录：把已有项目作为只读参考源",
    },
    "s4": {
        "title": "可视化编辑：拖出来就是页面",
        "lead": "「网站编辑」是核心工作台，画布所见即所得。",
        "p1": "左侧是组件库：布局、文本、图片、表格、日历、树形、表单、卡片、导航栏等，拖到画布即可使用。",
        "p2": "中间是画布：1920 基准宽度，选中组件后可拖动、缩放，右侧属性面板改样式与数据源。",
        "p3": "右侧五个面板：属性、图层、画布、事件、API。事件面板绑定点击等交互，API 面板给组件接数据源。",
        "p4": "画布背景支持纯色、渐变、图片与视频；实时预览与编辑画布完全一致。",
        "p5": "顶部预览按钮一键打开生成结果，所见即所得。",
        "tip": "区块类组件的高度是显式值：给小了会被裁掉、给大了会留空洞；改完拿不准就恢复默认高度。",
        "caption": "网站编辑：组件库、画布与属性面板",
    },
    "s5": {
        "title": "AI 辅助：让它替你动手",
        "lead": "内置 Copilot 与 Agent 可以直接操作编辑器，也可以通过 Agent API 开放给外部 AI 工具。",
        "p1": "AI Copilot：用自然语言描述需求，它给出方案并可直接在画布上执行。",
        "p2": "AI Agent：能接管编辑器连续完成多步任务，例如建页面、填数据、调样式。",
        "p3": "Agent API：本地 HTTP 接口 + 目录内契约文件，把编辑器能力开放给外部 Agent 脚本。",
        "p4": "AI 反推工作室：给一个参考页面链接，采集后重建页面结构，并给出视觉反馈逐轮校正。",
        "caption": "AI Copilot：对话直接驱动编辑器",
    },
    "s6": {
        "title": "发布与部署：产物落到线上",
        "lead": "画好的页面通过「发布」生成工程产物，再绑定线上站点完成部署。",
        "p1": "卡片菜单 →「发布」：在工作目录下生成或更新完整工程，各套模板（React / Vue / Angular / Svelte）产物样式一致。",
        "p2": "「预览」直接打开生成结果，预览即最终上线效果。",
        "p3": "「绑定站点」把网站挂到「站点」页里配置过的服务器上（域名 + SFTP 连接）。",
        "p4": "「站点运维」窗口提供环境检测、部署、脚本、任务、历史五个页签。",
        "p5": "部署前先跑一次环境检测，缺什么依赖会直接列出来，不用猜。",
        "caption": "发布产物：生成结果与编辑画布完全一致",
    },
    "s7": {
        "title": "常用工具箱",
        "lead": "编辑器之外，这些工具覆盖日常开发与运维。",
        "p1": "终端：内置终端，在站点目录里直接跑命令。",
        "p2": "代码工作台：文件树 + 多标签编辑，直接改工程源码。",
        "p3": "SFTP 客户端：上传与同步已发布站点，可绑定到站点自动部署。",
        "p4": "自动化任务：把 SFTP 传输与 Agent 步骤串成一条流水线。",
        "p5": "已发布网站 / 站点 / 连接 / 设置：分别管理已发布产物、线上站点、服务器连接与应用偏好。",
        "caption": "站点运维窗口：环境检测、部署、脚本、任务与历史",
    },
    "s8": {
        "title": "三条省心原则",
        "lead": "三条贯穿全流程的原则。",
        "p1": "本地优先：所有项目、配置与数据只存在你自己的机器上，不上传、无遥测、不收集数据。",
        "p2": "Pro 一次买断：Copilot 与 Agent 对话、SFTP 上传与站点部署、Agent API 与外部 Agent 绑定、反推工作室永久解锁，无订阅；可视化编辑、组件库、代码导出、预览与代码工作台始终可用。",
        "p3": "随时可退：取消发布不会改动你的项目文件；删除网站也不影响磁盘上的源代码。",
    },
}

EN = {
    "title": "User Manual",
    "subtitle": "The full path from a new website to a live deployment",
    "close": "Close",
    "app_name": "AI-WebCraft",
    "footer": "This manual matches version",
    "s1": {
        "title": "My Websites: where everything starts",
        "lead": "The first item in the left navigation, My Websites, is the hub of the whole tool. You create, edit and publish websites here, and each one has a clear state: draft, published, or bound to a live site.",
        "p1": "The four counters on top (All websites / Published / Draft / Bound) filter the list on click, and the search box filters by name and description.",
        "p2": "The '⋯' menu on a card is the full action set: edit website info, set working directory, unbind project, bind site, site operations, publish, delete website.",
        "p3": "The globe icon on a card means a live site is bound (domain and server are shown); the folder icon is the working directory — the folder the generated output is written into.",
        "p4": "'+ New Website' creates a site; count, publish state and binding are all visible on the card at a glance.",
        "caption": "My Websites: site cards, state counters and the action menu",
    },
    "s2": {
        "title": "New Website: get the direction right once",
        "lead": "The New Website dialog only asks for a few things. Everything except the code template can be changed later, so it pays to think it through the first time.",
        "p1": "Website name: the name people will see — Chinese is fine.",
        "p2": "English name (project slug): lowercase with dashes, e.g. acme-site. It is also the name of the generated project folder.",
        "p3": "Website description (optional): one line on what the site is for; it shows on the card.",
        "p4": "Site type: Auto / Pure static / Dynamic. It decides how the API global config is filled and whether events can pull data; it can still be changed in 'API Config' later.",
        "p5": "Code template: React / Vue / Angular / Svelte. This is fixed after creation — the wrong choice means deleting and recreating the site.",
        "caption": "New Website dialog: name, slug, site type and code template",
    },
    "s3": {
        "title": "Set the working directory: plug into your project",
        "lead": "The first thing to do after creating a site is give it a working directory (a local folder). The tool generates a complete project there, so you can manage it like any other project afterwards.",
        "p1": "Card menu → 'Set working directory', then pick a local folder.",
        "p2": "Two working modes: adoption (project sources stay read-only, the tool only manages the output it generated by manifest) and managed (the working directory belongs to the tool and is cleaned and rebuilt on publish).",
        "p3": "The 'Reference project & working directory' window (Reverse Studio) can take an existing project folder as a read-only reference: pages are rebuilt from the reference while the output still lands in your own working directory.",
        "p4": "When unbinding a project, decide explicitly whether to also clear the working directory — a stale output folder makes it easy to mistake old artifacts for new ones.",
        "tip": "Setting the working directory also writes the Agent API contract into it (best effort); setting it again regenerates the contract.",
        "caption": "Reference project & working directory: an existing project as a read-only source",
    },
    "s4": {
        "title": "Visual editing: drag and it is a page",
        "lead": "Website Editor is the core workbench, and the canvas is exactly what you get.",
        "p1": "The component library on the left holds layouts, text, images, tables, calendars, trees, forms, cards, navigation bars and more — drag one onto the canvas to use it.",
        "p2": "The canvas in the middle is 1920px wide by default; select a component to move or resize it, and change its style and data source in the property panel.",
        "p3": "Five panels on the right: Properties, Layers, Canvas, Events, API. Events bind interactions such as clicks, API wires a data source to a component.",
        "p4": "Canvas backgrounds support solid colour, gradient, image and video; the live preview matches the editing canvas exactly.",
        "p5": "The preview button in the top bar opens the generated result in one click — what you see is what you get.",
        "tip": "Section components carry an explicit height: too small crops the content, too large leaves a gap. Restore the default height when in doubt.",
        "caption": "Website Editor: component library, canvas and property panel",
    },
    "s5": {
        "title": "AI assistance: let it do the work",
        "lead": "The built-in Copilot and Agent can operate the editor for you, and the Agent API exposes the same capabilities to external AI tools.",
        "p1": "AI Copilot: describe what you want in plain language — it proposes a plan and can execute it on the canvas.",
        "p2": "AI Agent: takes over the editor for multi-step work such as building a page, filling data and adjusting styles.",
        "p3": "Agent API: a local HTTP interface plus a contract file in the working directory, so external agent scripts can drive the editor.",
        "p4": "AI Reverse Studio: give it a reference page link, it captures and rebuilds the structure, then corrects it round by round with visual feedback.",
        "caption": "AI Copilot: the conversation drives the editor",
    },
    "s6": {
        "title": "Publish and deploy: get it live",
        "lead": "A finished page becomes a project through Publish, and goes live once the site is bound to a server.",
        "p1": "Card menu → 'Publish': generates or updates the full project in the working directory, with consistent styling across every template (React / Vue / Angular / Svelte).",
        "p2": "'Preview' opens the generated result directly — the preview is the final result.",
        "p3": "'Bind site' attaches the website to a server configured on the Sites page (domain + SFTP connection).",
        "p4": "The Site Operations window offers five tabs: environment check, deploy, scripts, tasks and history.",
        "p5": "Run the environment check before deploying — it lists exactly which dependencies are missing.",
        "caption": "Published output: the generated result matches the editing canvas exactly",
    },
    "s7": {
        "title": "Everyday tools",
        "lead": "Next to the editor, these cover the rest of daily development and operations.",
        "p1": "Terminal: a built-in shell — run commands right inside the site directory.",
        "p2": "Code workbench: file tree plus multi-tab editing for the project source.",
        "p3": "SFTP client: upload and sync published sites, and bind it to a site for automatic deployment.",
        "p4": "Automation tasks: chain SFTP transfers and agent steps into one pipeline.",
        "p5": "Published sites / Sites / Connections / Settings: manage published output, live sites, server connections and app preferences.",
        "caption": "Site Operations window: environment, deploy, scripts, tasks and history",
    },
    "s8": {
        "title": "Three things worth remembering",
        "lead": "Three principles that hold across the whole workflow.",
        "p1": "Local first: all projects, settings and data stay on your own machine — no upload, no telemetry, no data collection.",
        "p2": "One-time Pro purchase: Copilot and Agent chat, SFTP upload and site deployment, the Agent API with external agent binding, and Reverse Studio unlock permanently with no subscription; the visual editor, component library, code export, preview and code workbench stay available either way.",
        "p3": "Always reversible: cancelling a publish does not touch your project files, and deleting a website never touches the sources on disk.",
    },
}


def write(path: str, data: dict) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


def main() -> None:
    for lang, page in (("zh-CN", ZH), ("en-US", EN)):
        # pages.json —— 手册正文
        p = os.path.join(LOCALES, lang, "pages.json")
        book = json.load(open(p, encoding="utf-8"))
        book["HelpWindowPage"] = page
        write(p, book)

        # common.json —— 顶栏按钮文案
        p = os.path.join(LOCALES, lang, "common.json")
        book = json.load(open(p, encoding="utf-8"))
        book.setdefault("app", {})["help"] = "使用手册" if lang == "zh-CN" else "User Manual"
        write(p, book)

        # core.json —— 窗口标题
        p = os.path.join(LOCALES, lang, "core.json")
        book = json.load(open(p, encoding="utf-8"))
        book.setdefault("window", {})["service.help_title"] = "使用手册" if lang == "zh-CN" else "User Manual"
        write(p, book)

        print(f"[ok] {lang}: pages.HelpWindowPage / common.app.help / core.window.service.help_title")


if __name__ == "__main__":
    main()
