# AI-WebCraft — Microsoft Store 上架素材目录

> Partner Center「Store listings」模块逐字段素材，中英文分开。
> 身份：Name `AI-WebCraft` / Publisher `BURRS` / Store ID `9PBKH2CLKWFT` / Identity `BURRS.AI-WebCraft`。
> 素材组织方式对齐 `sight-folio/store-assets`：`logos/` + `screenshots-en/` + `screenshots-zh/`。

## 目录结构

```
docs/store-listing/
├── README.md                       ← 本文件（素材清单 + 复现方法 + 踩坑记录）
├── store-listing-walkthrough.md    ← ★ 商店页填写指南（逐字段粘贴 + 图片怎么用 + 红线）
├── en-US/store-listing.md          ← 英文商店页全部文案（逐字段可粘贴）
├── zh-CN/store-listing.md          ← 简体中文商店页全部文案
├── privacy-policy.md               ← 隐私政策（中英双语，待托管成公开 URL）
├── certification-notes.md          ← Notes for certification（中英两版 + 审核问答预案）
├── tools/
│   ├── make_store_images.py        ← 生成 Logo/海报/磁贴（品牌化，非占位；含合规自检）
│   ├── build_demo_scene.py         ← 生成合成演示场景（中/英两套文案，10 个区块）
│   ├── measure_layout.py           ← 无头 Chrome 实测各区块自然高度
│   ├── refit_layout.py             ← 依据实测结果回写高度与 y 偏移（迭代至收敛）
│   ├── capture_page.py             ← 发布产物整页截图（钉死视口高，绕开页脚死循环）
│   ├── make_published_screens.py   ← 整页图切 1920×1080 商城帧
│   ├── capture_app.sh              ← 抓应用窗口（语言 + 路由 + 文件名）
│   ├── redact_store_screens.py     ← 抹掉截图里的真实项目名与本机路径（隐私）
│   ├── normalize_store_images.py   ← 统一所有截图为 1920×1080
│   ├── wc-shot.sh / wc-shot-one.sh ← 旧版批量截图（会重启 harness）
│   └── wc-capture.sh               ← 只抓当前窗口并裁切
└── store-assets/                   ← ★ 全部素材（唯一真源）
    ├── logos/
    │   ├── en-US/
    │   │   ├── poster-9x16-720x1080.png     9:16 海报（Windows 10/11 主 Logo）
    │   │   ├── boxart-1x1-1080x1080.png     1:1 盒装图
    │   │   ├── hero-16x9-1920x1080.png      16:9 超级英雄图（不得含产品名）
    │   │   ├── tile-300x300.png / tile-150x150.png / tile-71x71.png
    │   │   └── 2x/                          印刷母版 1440×2160 / 2160×2160
    │   └── zh-CN/                          同上（中文文案）
    ├── screenshots-en/
    │   ├── editor.png                      可视化编辑器（画布上是演示站点）
    │   ├── websites.png                    我的网站 / My Websites（站点管理，已脱敏）
    │   ├── published-01-hero.png           发布产物 · 首屏
    │   ├── published-02-features.png       发布产物 · 特性矩阵
    │   ├── published-03-workflow.png       发布产物 · 四步工作流
    │   └── published-04-testimonials.png   发布产物 · 客户评价 + 页脚
    └── screenshots-zh/                     同上（中文界面）
```

> 📌 **填商店页看这一份就行 → [`store-listing-walkthrough.md`](store-listing-walkthrough.md)**
> 里面按 Partner Center 页面顺序给出：每个字段粘什么（带字符数）、每个上传位传哪张图
> （带尺寸）、微软的红线、以及提交前自检清单。

## 提交节奏与审核时长（别按 3 天卡点）

| 环节 | 时长 | 谁在等 |
|---|---|---|
| 年龄分级（IARC 问卷 → Save and generate） | **即时出分级**，无人工审核 | 不等微软 |
| 认证审核（Certification） | 官方口径**最多 3 个工作日** | 等微软 |
| 首次公开发布 + 生成式 AI 内容 | 人工内容合规复核 → **5–10 个工作日甚至更久** | 等微软 |
| 通过后列表可见 | 约 15 分钟 | — |

**Age ratings 模块显示 "In Progress" ≠ 在等审核。** 那是草稿状态：问卷答完点 **「Save and generate」**，
分级当场生成；IARC 的确认邮件是**上架之后**才发到邮箱的，不是审核前发。

本项目问卷里两处会拉长审核，都要在 `certification-notes.md` 里写清楚：

- **Online Content = Yes**（AI 生成内容）→ 触发生成式 AI 内容披露 + 更严的人工内容复核
- **Digital goods = Yes**（IAP 买断）→ 触发支付/退款合规检查

→ 首次公开发布按 **1–2 周** 准备，别按 3 天卡点。提交前先确认 `<PASTE_PRIVACY_POLICY_URL>`
和 `<PASTE_SUPPORT_EMAIL>` 已填（微软要求隐私政策是可公开访问的 URL，仓库内文件不算）。

## 提交前必须补的两个占位符

| 位置 | 占位符 | 填什么 |
|---|---|---|
| `certification-notes.md` | `<PASTE_PRIVACY_POLICY_URL>` | 已公开托管的隐私政策 URL |
| `certification-notes.md` | `<PASTE_SUPPORT_EMAIL>` | 支持邮箱 |

微软要求隐私政策是**可公开访问的 URL**，仓库里的文件不算。托管方式见 `privacy-policy.md` 文末。

`certification-notes.md` 提供两个英文版本：

- **紧凑版（1989 字符）** —— 微软该字段上限 2000 字符时直接粘贴 `## English` 段内的代码块。
- **完整版（3753 字符）** —— 若你的 Partner Center 页面计数器显示上限更大，用 `## Extended version` 段内的代码块，内容更全（含 Agent API 加固细节与精确数据目录路径）。

`## 中文参考版` 与 `## 微软审核常见追问预案` 是内部留档，不提交。

## 提交用截图（★ 直接上传）

两个语言各 6 张，全部 `.png`、**1920×1080**（16:9）：

| 文件 | 内容 |
|---|---|
| `screenshots-{en,zh}/editor.png` | 网站编辑器主界面：左侧导航 + 组件库 233 项 + **画布上是本次演示站点** + 右侧属性/图层/画布/事件/API 面板 |
| `screenshots-{en,zh}/websites.png` | 我的网站 / My Websites：站点卡片（含演示站点缩略图）、已发布/草稿统计、发布与部署入口 |
| `screenshots-{en,zh}/published-01-hero.png` | 发布产物真实像素 · 首屏（导航 + 主视觉 + 数据条） |
| `screenshots-{en,zh}/published-02-features.png` | 发布产物真实像素 · 6 格特性矩阵 |
| `screenshots-{en,zh}/published-03-workflow.png` | 发布产物真实像素 · 四步工作流 |
| `screenshots-{en,zh}/published-04-testimonials.png` | 发布产物真实像素 · 客户评价 + CTA + 行业带 + 页脚 |

> `published-*` 四张是**同一份画布的发布产物**，用来直接回答「编辑器做出来的页面长什么样」。
> 它们不是效果图，是 `codegen` 真实产物（`web-craft-preview/<sceneId>/static-html/index.html`）的像素。

### ⚠️ 隐私铁律（务必遵守）

**绝不使用用户真实数据做截图。** 截图内容全部来自 `tools/build_demo_scene.py`
生成的**合成演示场景**（导航栏 / 主视觉 / 数据条 / 特性矩阵 / 工作流 / 四步卡 /
客户评价 / CTA / 行业带 / 页脚 共 10 个区块，文案全部是生成的营销文案），
以及只有一张演示卡片的站点管理页。

- 真实 dev 库 `src-tauri/.data/dev/webcraft.db` 在截图期间被**移出**，
  跑在一个空库上；截完**必须原样移回**（md5 校验）。
- 早期版本曾用真实场景截图（泄漏了站点名、真实磁盘路径、部署域名），
  那批文件已全部删除，不再保留在仓库里。
- 素材里出现的一切文字（站点名、路径、域名、统计数字）都是生成的。
- `websites.png` 拍的是应用真实窗口（站点管理页读的是**真实库**），因此额外走一道
  `tools/redact_store_screens.py`：把真实项目名（`腾讯云端已经部署` / `测试`）与本机
  绝对路径（`/Volumes/HPFX900固态盘/web_test`）替换成 `Demo Website` / `Starter Site` /
  `/Sites/demo-website`。改库、重抓图之后**必须重跑这个脚本**，否则会带出隐私。

## Logo / 海报 / 磁贴

由 `tools/make_store_images.py` 从 `src-tauri/icons/icon.png`（512×512）生成：
品牌渐变背景 + 蓝图网格 + 应用图标 + 产品名。

**合规要点（按微软官方文档逐条落实）**：

| 规则 | 官方要求 | 我们的做法 |
|---|---|---|
| Store logo / Box art 内容 | 不得含营销文案或卖点列表 | 只留 `AI-WebCraft`，**副标题已删** |
| 名称可读性 | 含名称时对比度 ≥ 4.5:1 | 白字压深蓝底板 `rgb(10,28,50)`，实测 **17.14:1**（脚本每次生成会自检） |
| 底部 1/3 | 可能被商店叠文字/渐变 | 名称块止于画面 65%，下方留空 |
| Super hero art | 不得含产品名或任何文字 | 纯抽象网格光效，无字、无 logo、无界面 |
| App tile icon | 图标内不宜有文字 | 纯图形，300/150/71 三档 |
| Xbox 三图 | 仅上架 Xbox 时需要 | 全部跳过 |

| 字段 | 规格 | 文件（每语言一套） |
|---|---|---|
| 9:16 Poster art（Win10/11 主 Logo，强烈建议） | 720×1080 | `store-assets/logos/{lang}/poster-9x16-720x1080.png` |
| 1:1 Box art | 1080×1080 | `store-assets/logos/{lang}/boxart-1x1-1080x1080.png` |
| 16:9 Super hero art | 1920×1080 | `store-assets/logos/{lang}/hero-16x9-1920x1080.png` |
| 1:1 App tile icon | 300×300 / 150×150 / 71×71 | `store-assets/logos/{lang}/tile-*.png` |
| Xbox 三张图 / Trailer | — | 不上传（暂不上 Xbox，无视频） |

## 文本字段对照

见 `en-US/store-listing.md` 与 `zh-CN/store-listing.md`，每份都按 Partner Center 字段分节：
Product name / Description / What's new / Product features / Short title / Voice title / Short description / Keywords / Copyright / Developed by。

## 复现截图（无需改动产品源码）

截图链路依赖四件「不改产品代码」的外部手段：

1. **窗口放大**：用 `TAURI_CONFIG` 环境变量覆盖窗口尺寸（不修改 `tauri.conf.json`）：
   ```bash
   TAURI_CONFIG='{"app":{"windows":[{"title":"WebCraft","width":1920,"height":1000,"minWidth":800,"minHeight":600,"resizable":true,"fullscreen":false,"decorations":true,"transparent":false,"dragDropEnabled":false,"devtools":true,"center":true,"x":0,"y":25}]}}' \
     ./target/debug/web-craft
   ```
   > 窗口宽 1920 → 画布容器变宽 → 编辑器缩放从 16% 提升到 32%，截图才看得清站点。
2. **语言 / 路由注入**：`vite.shot.config.ts`（仓库根，独立配置文件，不改 `vite.config.ts`）：
   - `/` 请求 302 跳到 `/?shot=<route>#<route>` → 直接落到目标页面
   - 注入脚本写 `localStorage` 的 `webcraft-locale` + `webcraft-settings.language`（并强制 `theme=dark`）
   - 语言与路由读自 `/tmp/wc-shot/{lang,route}.txt`，改文件即可切换，**无需重启 Vite**
3. **按窗口 ID 抓图**：`screencapture -x -l<windowID>` 可抓被遮挡窗口的真实像素；窗口 ID 由 `/tmp/wc-listwin`（Swift + CGWindowList）枚举。
4. **发布产物整页截图**：`tools/capture_page.py` 把 `window.innerHeight` 钉成 64 再截，绕开「页脚被推出折叠线」的死循环（见下）。

### 完整重跑流程（含数据隔离）

```bash
ROOT=/Volumes/HPFX900固态盘/GITHUB_PRO/web-craft
DEV=$ROOT/src-tauri/.data/dev

# 1) 隔离真实数据库 —— 移出，跑空库
pkill -f "target/debug/web-craft"; sleep 3
mkdir -p /tmp/wc-db-orig && cp -p $DEV/webcraft.db /tmp/wc-db-orig/
md5 -q $DEV/webcraft.db > /tmp/wc-db-md5.txt
rm -f $DEV/webcraft.db{,-wal,-shm}

# 2) 起 harness（常驻）
cd $ROOT && npx vite --config vite.shot.config.ts &

# 3) 起应用（受管后台，agent-api 才有前端消费者）
TAURI_CONFIG='{"app":{"windows":[{"title":"WebCraft","width":1920,"height":1000,"minWidth":800,"minHeight":600,"resizable":true,"fullscreen":false,"decorations":true,"transparent":false,"dragDropEnabled":false,"devtools":true,"center":true,"x":0,"y":25}]}}' \
  ./target/debug/web-craft &

# 4) 建合成演示场景 + 自动配平（每种语言一次）
WC_DEMO_MANIFEST=/tmp/wc-demo-manifest.json python3 docs/store-listing/tools/build_demo_scene.py zh
python3 docs/store-listing/tools/refit_layout.py --max-passes 3

# 5) 发布产物四帧
D="$HOME/Library/Application Support/BURRS.AI-WebCraft/web-craft-preview/<sceneId>/static-html"
python3 docs/store-listing/tools/make_published_screens.py zh "$D/index.html" \
  docs/store-listing/store-assets/screenshots-zh /tmp/wc-demo-manifest.json

# 6) 应用界面两张（会重启应用，库内容保留）
bash docs/store-listing/tools/capture_app.sh zh-CN /editor    editor   docs/store-listing/store-assets/screenshots-zh
bash docs/store-listing/tools/capture_app.sh zh-CN /websites websites docs/store-listing/store-assets/screenshots-zh

# 7) 统一尺寸
python3 docs/store-listing/tools/normalize_store_images.py docs/store-listing/store-assets

# 8) ★ 还原真实数据库
pkill -f "target/debug/web-craft"; sleep 3
rm -f $DEV/webcraft.db{,-wal,-shm}
mv /tmp/wc-db-orig/webcraft.db $DEV/webcraft.db
md5 -q $DEV/webcraft.db   # 与 /tmp/wc-db-md5.txt 比对
```

## 已知坑（本次踩过）

### 画布与页脚高度（发布端 / 编辑端两套语义）

- 区块组件（hero-band / feature-cards / stat-band …）是**绝对定位 + 显式高度**。
  高度给小了 → 内容被裁；给大了 → 留一段空洞。**必须实测**，不能拍脑袋。
  `tools/measure_layout.py` 用无头 Chrome 把每个组件根节点临时置 `height:auto`
  量自然高度，`tools/refit_layout.py` 据此回写高度并重排 y 偏移，迭代到收敛。
- `site-footer` 是**贴底**语义（`src/editor/renderers/siteFooterShared.ts`）：
  编辑区贴**画布底**、发布端贴 **.page 底**；发布端还会把页脚条**累加**进页面总高。
  → **画布高必须等于「内容底」（不含页脚）**，否则页脚上方会多出整整一条空洞。
  为了让编辑端与发布端都不重叠，末尾用一条真实的 `logo-marquee` 带把页脚条那段高度填满：
  编辑端页脚正好覆盖它，发布端它是内容、页脚紧随其后。
- 发布产物页面高 = `max(画布高, 视口高) + 页脚高`（`src/codegen/viewport.ts`）。
  **视口越高，页面越高，页脚越被推出折叠线** —— 整页截图会变成死循环。
  `tools/capture_page.py` 先把 `window.innerHeight` 钉成 64，页面高就与抓图窗口无关了。
- 测量副本必须写在**原目录**（`__wc_measure_tmp.html`），否则相对路径的
  `assets/css|js` 全部失效，`.page` 塌成 0 高 —— 量出来的数全是错的。

### Agent API / 数据一致性

- **workspace 的 cargo target 目录在仓库根 `target/`**，不是 `src-tauri/target/`。后者是 8 月的旧产物（`SCHEMA_VERSION=2`），跑起来打不开 v24 的库，会静默回落到空库 `~/.webcraft/webcraft.db` → 画布空白。务必用 `target/debug/web-craft`。
- 外部盘 mtime 缓存会让 cargo 跳过重编，必要时 `touch src/infra/storage/migrations.rs` 或 `cargo clean -p web-craft`。
- Agent API 端口 18755 常被同机其它项目占用（如 `idaq-craft` 抢 18756），本项目会顺延。调用前必须核对 `/health` 的 `serviceName == 'web-craft'`（注意 `idaq-craft` 的 health 用 `product` 字段，且 `serviceName` 缺失时容易误判），**不要在探测失败时回落到固定端口**。
- Agent API 的写动作必须带顶层 `target: "main"`；`scene_delete` / `component_batch_remove` 等破坏性动作需 `confirm: true`。
- `component_list` / `scene_read` 返回的是**缓存快照**，与真实库可能不一致；编辑器内存态的真值是 `scene_inspect {detail:"full"}`。
  库里还可能残留前端已不认识的**孤儿组件**（照样渲染、与新组件重叠，但 `component_batch_remove` 会以 `WC_CANVAS_NOT_FOUND` 整批中止）→
  清场要「API 删前端可见的 + 直连 SQLite 删孤儿 + 以 DB 为准校验」。
- `component_batch_remove` 的参数名是 `ids`（不是 `componentIds`）。
- `canvas_set` 是**增量 patch**，`canvas.background` 必须是对象 `{"type":"solid","color":"#..."}`，
  传字符串被静默丢弃 → 画布回落白色；也不能把画布基线宽改窄（app 默认 1920）。
- 组件字段契约（实测）：`navbar-horizontal` 的 `menuItems` 是 **JSON 字符串**，项用
  `label` / `icon` / `color` / `fontSize` / `isDivider` / `children`（**没有品牌位**，
  品牌要自己做成一个菜单项）；`hero-band` 有 `badgeText → 渐变标题 → 副标题 → 描述 → ctaItems`；
  `feature-cards` 是 `items[].{icon,title,desc}` + `columns`；`section-band` **没有** `ctaItems`（放按钮要用 `hero-band`）；
  `stat-band` / `testimonial-wall` 是 `items[].{value,label}` / `items[].{text,name,role}`；
  `logo-marquee` 是 `items[].{name}`。
- 应用每次用空库启动都会自动新建默认场景（`My Website`），跑演示脚本前先用 `scene_delete`（参数名是 `id` 不是 `sceneId`，且需 `confirm: true`）删掉多余场景，否则站点管理页会出现多张卡。
- `preview_screenshot` 带 `windowLabel` 仍可能抓到主窗口，直接用 OS 窗口 ID 抓更可靠。
- macOS 辅助功能权限被拒（System Events -10004）→ 不能靠点击/按键驱动 UI，故改走「配置注入 + 窗口 ID 抓图」路线。
- 用 `&` 起的后台进程会随工具调用结束被回收 → 应用和 Vite 必须用受管后台任务启动。
- 语言注入只写 `localStorage`；若应用窗口停在 `/agent` 之类非编辑器路由，Agent API 会返回
  `WC_CANVAS_NO_EDITOR`（没有前端消费者）→ 截图前确保路由是 `/editor`。
