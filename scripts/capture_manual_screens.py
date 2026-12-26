#!/usr/bin/env python3
"""为「使用手册」页生成配图 —— 全部使用**合成数据**。

铁律：不使用用户真实数据。流程：
  1. 停应用，把真实 dev 库移走（记 md5）
  2. 空库启动应用 → 用**合成文案**填满演示画布（tools/build_demo_scene.py）
  3. 复制演示场景造 3 个**虚构站点**（Acme / Aurora / Nimbus）
  4. 逐个路由截图：主窗口旁边会开一个 1920×1080 的**无边框子窗口**承载同一套界面，
     抓它的像素即可得到不含 macOS 标题栏/菜单栏的纯净内容图
  5. 停应用，**原样移回**真实库，md5 校验

用法：
  python3 scripts/capture_manual_screens.py zh-CN
  python3 scripts/capture_manual_screens.py en-US
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import time
from urllib.parse import quote

ROOT = "/Volumes/HPFX900固态盘/GITHUB_PRO/web-craft"
DB = os.path.join(ROOT, "src-tauri/.data/dev/webcraft.db")
WORK = "/tmp/wc-manual"
STATE = "/tmp/wc-shot"
HELP_ASSETS = os.path.join(ROOT, "src/assets/help")
LISTWIN = "/tmp/wc-listwin2"          # docs/store-listing/tools/wc-listwin2.swift 编译产物
SHOT_W, SHOT_H = 1920, 1080            # 拍摄子窗口尺寸
APP_BIN = os.path.join(ROOT, "target/debug/web-craft")

# 虚构站点（名字 / 描述 / 工作目录全部是编的，不含任何真实项目）
FAKE_SITES = [
    {
        "name": "Acme Marketing Site",
        "description": "产品官网与活动落地页 · 静态站",
        "description_en": "Product site and campaign landing pages · static",
        "workdir": "/Users/demo/work/acme-site",
        "status": "published",
    },
    {
        "name": "Aurora Docs Hub",
        "description": "文档站 · 静态站",
        "description_en": "Documentation hub · static",
        "workdir": "/Users/demo/work/aurora-docs",
        "status": "draft",
    },
    {
        "name": "Nimbus Data Console",
        "description": "数据看板 · 动态站",
        "description_en": "Analytics dashboard · dynamic",
        "workdir": "/Users/demo/work/nimbus-console",
        "status": "draft",
    },
]


def md5(path: str) -> str:
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def list_webcraft_windows() -> list[list[str]]:
    out = subprocess.run([LISTWIN, "web-craft"], capture_output=True, text=True).stdout
    rows = []
    for line in out.splitlines():
        parts = line.split("\t")
        if len(parts) >= 4:
            rows.append(parts)
    return rows


def start_app(log_name: str) -> subprocess.Popen:
    log = open(os.path.join(WORK, log_name), "w")
    proc = subprocess.Popen([APP_BIN], cwd=ROOT, stdout=log, stderr=subprocess.STDOUT)
    return proc


def stop_app(proc: subprocess.Popen | None) -> None:
    if proc is not None:
        proc.terminate()
        try:
            proc.wait(timeout=12)
        except Exception:
            proc.kill()
    subprocess.run(["pkill", "-f", "target/debug/web-craft"], check=False)
    time.sleep(1.5)


def wait_shot_window(timeout: float = 60.0) -> list[str] | None:
    """等 1920×1080 的无边框拍摄子窗口出现。"""
    deadline = time.time() + timeout
    while time.time() < deadline:
        for row in list_webcraft_windows():
            rect = [int(x) for x in row[3].split(",")]
            if rect[2] == SHOT_W and rect[3] == SHOT_H:
                return row
        time.sleep(1)
    return None


def write_state(lang: str, route: str, query: str = "", localstorage: dict | None = None) -> None:
    os.makedirs(STATE, exist_ok=True)
    with open(os.path.join(STATE, "lang.txt"), "w") as f:
        f.write(lang)
    with open(os.path.join(STATE, "route.txt"), "w") as f:
        f.write(route)
    with open(os.path.join(STATE, "query.txt"), "w") as f:
        f.write(query)
    with open(os.path.join(STATE, "win.txt"), "w") as f:
        f.write(f"{SHOT_W}x{SHOT_H}")
    ls = os.path.join(STATE, "localstorage.json")
    if localstorage is None:
        if os.path.exists(ls):
            os.remove(ls)
    else:
        with open(ls, "w", encoding="utf-8") as f:
            json.dump(localstorage, f, ensure_ascii=False)


def capture(lang: str, route: str, slug: str, query: str = "",
            localstorage: dict | None = None, wait_after: float = 3.0) -> str:
    """重启应用 → 抓 1920×1080 子窗口 → 裁掉阴影边 → 落盘。"""
    out_dir = os.path.join(HELP_ASSETS, lang)
    os.makedirs(out_dir, exist_ok=True)
    write_state(lang, route, query, localstorage)

    proc = start_app(f"app-{slug}.log")
    try:
        win = wait_shot_window()
        if not win:
            raise SystemExit(f"!! capture failed: {slug} ({route}) — 没等到 {SHOT_W}x{SHOT_H} 子窗口")
        time.sleep(wait_after)
        raw = os.path.join(WORK, f"{slug}-raw.png")
        subprocess.run(["screencapture", "-x", "-l" + win[0], raw], check=False)
        if not os.path.isfile(raw):
            raise SystemExit(f"!! screencapture 失败: {slug}")
        path = os.path.join(out_dir, f"{slug}.png")
        crop_shadow(raw, path)
        print(f"  [ok] {path}")
        return path
    finally:
        stop_app(proc)


def crop_shadow(src: str, dst: str) -> None:
    """screencapture -l 会带上窗口阴影，按目标尺寸反推边距并裁掉。"""
    from PIL import Image
    im = Image.open(src).convert("RGB")
    pad_x = (im.size[0] - SHOT_W) // 2
    pad_y = (im.size[1] - SHOT_H) // 2
    if pad_x < 0 or pad_y < 0:
        raise SystemExit(f"!! 截图尺寸异常: {im.size}（目标 {SHOT_W}x{SHOT_H}）")
    im.crop((pad_x, pad_y, pad_x + SHOT_W, pad_y + SHOT_H)).save(dst, "PNG")
    print(f"  [裁剪] {im.size} -> {SHOT_W}x{SHOT_H}（阴影边距 {pad_x}/{pad_y}）")


def make_fake_scenes(db_path: str, lang: str = "zh-CN") -> list[dict]:
    """在**一次性空库**里造几个虚构站点：复制带演示画布的场景行，只改名字/描述/工作目录/状态。"""
    con = sqlite3.connect(db_path)
    con.row_factory = sqlite3.Row
    rows = list(con.execute("select * from scenes order by updated_at desc"))
    if not rows:
        raise SystemExit("!! 空库里没有默认场景，无法派生合成站点")
    demo = dict(rows[0])
    now = int(time.time())  # 秒（与前端 Math.floor(Date.now()/1000) 一致）

    def variant(src: dict, idx: int, site: dict, age_days: int) -> dict:
        row = dict(src)
        row["id"] = f"scene_demo_{idx:02d}_{now}"
        row["name"] = site["name"]
        row["description"] = site["description_en"] if lang == "en-US" else site["description"]
        row["status"] = site["status"]
        # 注意：scenes 的 created_at / updated_at / published_at 单位是**秒**
        # （前端 new Date(scene.updatedAt * 1000)），写毫秒会显示成 5 万年。
        row["published_at"] = now if site["status"] == "published" else None
        row["created_at"] = now - (age_days + 1) * 86400
        row["updated_at"] = now - age_days * 3600
        meta = {}
        try:
            meta = json.loads(row.get("metadata") or "{}")
        except Exception:
            meta = {}
        meta["localWorkDir"] = site["workdir"]
        meta["synthetic"] = True
        row["metadata"] = json.dumps(meta, ensure_ascii=False)
        return row

    new_rows = [
        variant(demo, 0, FAKE_SITES[0], 0),   # 已发布
        variant(demo, 1, FAKE_SITES[1], 1),   # 草稿（带演示画布）
        variant(demo, 2, FAKE_SITES[2], 2),   # 草稿
    ]
    con.execute("delete from scenes")
    for row in new_rows:
        cols = ",".join(row.keys())
        marks = ",".join("?" for _ in row)
        con.execute(f"insert into scenes ({cols}) values ({marks})", list(row.values()))
    con.commit()
    con.close()
    print(f"  [ok] 造了 {len(new_rows)} 个合成站点")
    return [{"id": r["id"], "name": r["name"]} for r in new_rows]


def make_fake_ops_records(db_path: str) -> dict:
    """造一条**虚构**的服务器连接 + 站点，供「站点运维」窗口使用。

    绝不复用真实库里的连接/站点（真实库里有服务器地址与加密口令）。
    """
    now_ms = int(time.time() * 1000)
    con = sqlite3.connect(db_path)
    con.execute("delete from connections")
    con.execute("delete from sites")
    con.execute(
        "insert into connections (id, name, connection_type, config_json, created_at) values (?,?,?,?,?)",
        (
            "conn_demo_0001",
            "演示服务器 (SSH)",
            "ssh",
            json.dumps({
                "auth_method": "password",
                "host": "demo.example.internal",
                "port": 22,
                "username": "deploy",
            }, ensure_ascii=False),
            now_ms,
        ),
    )
    con.execute(
        """insert into sites (id, name, domain, local_workdir, connection_id,
               deploy_config_json, build_config_json, theme_id, theme_config_json,
               status, last_deployed_at, created_at, updated_at, db_type,
               binding_mode, source_dir, output_dir, write_policy, detected_framework)
           values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            "site_demo_0001",
            "Acme Marketing Site",
            "acme.example.com",
            "/Users/demo/work/acme-site",
            "conn_demo_0001",
            json.dumps({
                "remote_path": "/var/www/acme-site",
                "build_command": "pnpm build",
                "output_dir": "dist",
            }, ensure_ascii=False),
            json.dumps({"dist_dir": "dist", "generate": {"theme_id": "craft-blog"}}, ensure_ascii=False),
            "craft-blog",
            "{}",
            "active",
            now_ms,
            now_ms,
            now_ms,
            "none",
            "managed",
            "",
            "/Users/demo/work/acme-site/out",
            "manifest_only",
            "react",
        ),
    )
    con.commit()
    con.close()
    print("  [ok] 造了 1 条合成连接 + 1 个合成站点")
    return {"site_id": "site_demo_0001", "connection_id": "conn_demo_0001",
            "site_name": "Acme Marketing Site"}


def count_components(db_path: str) -> int:
    """组件存在 scenes.views 的 JSON 里（view.components[]）；可能有多条场景行，全部累加。"""
    try:
        c = sqlite3.connect(db_path)
        rows = c.execute("select views from scenes").fetchall()
        c.close()
        total = 0
        for (raw,) in rows:
            views = json.loads(raw or "[]")
            total += sum(len(v.get("components") or []) for v in views)
        return total
    except Exception:
        return 0


def main() -> None:
    lang = sys.argv[1] if len(sys.argv) > 1 else "zh-CN"
    os.makedirs(WORK, exist_ok=True)
    os.makedirs(STATE, exist_ok=True)

    print("== 1) 停应用 + 隔离真实库")
    stop_app(None)
    real_backup = os.path.join(WORK, "real-dev.db")
    if os.path.exists(real_backup):
        os.remove(real_backup)
    if os.path.exists(DB):
        shutil.move(DB, real_backup)
    real_md5 = md5(real_backup)
    print(f"  [ok] 真实库已移走 md5={real_md5}")

    try:
        print("== 2) 空库启动应用 → 填演示画布（合成文案）")
        # 演示画布要由**编辑器窗口**消费（canvas-ops 的 overview 找不到编辑器会报
        # WC_CANVAS_NO_EDITOR），所以先让 harness 把应用开在 /editor。
        write_state(lang, "/editor")
        proc = start_app("app-scene.log")
        time.sleep(20)
        fresh_db = DB
        if not os.path.exists(fresh_db):
            raise SystemExit("!! 空库启动后没有生成 dev 库")

        env = dict(os.environ)
        env["WC_DEMO_MANIFEST"] = f"/tmp/wc-manual/manifest-{lang}.json"
        # 编辑器窗口是 canvas-ops 的消费端：Vite 首次加载会重优化依赖，窗口可能十几秒
        # 才就绪 —— 失败就等一轮再试，最多三次。
        r = None
        for attempt in range(1, 4):
            r = subprocess.run(
                ["python3", os.path.join(ROOT, "docs/store-listing/tools/build_demo_scene.py"),
                 "zh" if lang == "zh-CN" else "en"],
                cwd=ROOT, env=env, capture_output=True, text=True)
            if r.returncode == 0:
                break
            print(f"  .. build_demo_scene 第 {attempt} 次失败，等 20s 重试")
            print("     " + (r.stderr or "").strip()[-200:])
            time.sleep(20)
        if r and r.stdout:
            print("  " + (r.stdout or "").strip().splitlines()[-1])
        if r and r.returncode != 0:
            print("  !! build_demo_scene 失败:", (r.stderr or "")[-800:])

        # 画布落库是 1s 防抖自动保存：构建完立刻杀进程会丢组件 → 先等它刷完
        time.sleep(9)
        comps = count_components(fresh_db)
        print(f"  [ok] 演示画布已落盘：{comps} 个组件")
        if comps == 0:
            print("  !! 画布为空，编辑器截图会是空画布")

        print("== 3) 停应用 → 造合成站点")
        stop_app(proc)
        make_fake_scenes(fresh_db, lang)
        ops = make_fake_ops_records(fresh_db)

        print("== 4) 逐页截图")
        # 合成 localStorage：
        #   - 反推工作室的记忆（真实路径/站点名）不能出现在图里
        #   - 编辑器左右面板宽度要收窄，否则 1920 宽的窗口里画布会被挤成 0
        base_ls = {
            "webcraft-reverse-studio-prefs": {
                "last": {
                    "siteName": "Acme Marketing Site",
                    "projectRoot": "/Users/demo/work/acme-site",
                    "outputDir": "/Users/demo/work/acme-site/out",
                    "targetStack": "react",
                }
            },
            "webcraft:editor:panel-widths": {"left": 240, "right": 300},
        }
        shots = [
            ("01-websites", "/websites", "", 3.0),
            ("02-create-site", "/websites", "newsite=1", 3.0),
            ("03-reverse-studio", "/reverse-studio", "", 4.0),
            ("04-editor", "/editor", "", 5.0),
            ("05-agent", "/agent", "", 5.0),
            ("06-published", "/published", "", 4.0),
            ("07-ops",
             f"/site-ops?siteId={ops['site_id']}"
             f"&siteName={quote(ops['site_name'])}"
             f"&connectionId={ops['connection_id']}&tab=deploy",
             "", 8.0),
        ]
        for slug, route, query, wait in shots:
            capture(lang, route, slug, query, base_ls, wait_after=wait)

    finally:
        print("== 5) 还原真实库")
        stop_app(None)
        for suffix in ("", "-wal", "-shm"):
            p = DB + suffix
            if os.path.exists(p):
                os.remove(p)
        if os.path.exists(real_backup):
            shutil.move(real_backup, DB)
        ov = os.path.join(STATE, "localstorage.json")
        if os.path.exists(ov):
            os.remove(ov)
        back_md5 = md5(DB)
        ok = back_md5 == real_md5
        print(f"  [ok] 真实库已还原 md5={back_md5} {'一致 ✓' if ok else '不一致 ✗'}")
        if not ok:
            raise SystemExit("!! 真实库 md5 不一致，请人工核对")


if __name__ == "__main__":
    main()
