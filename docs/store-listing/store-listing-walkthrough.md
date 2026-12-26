# Microsoft Store 商店页填写指南（中文简体 / zh-CN）

> 对应页面：**Partner Center → 提交 → Store listings → 中文（简体）**
> 文案源文件：`zh-CN/store-listing.md`（英文页用 `en-US/store-listing.md`，字段一一对应）
> 图片素材：`store-assets/`
> 英文页填完后，**两种语言的图片要各上传一遍**（微软按语言分别存放，图一样也要分别传）。

---

## 0. 字段速查表

| # | 页面字段 | 必填 | 微软上限 | 本次填什么 | 字数 |
|---|---|---|---|---|---|
| 1 | Product name | ✅ | 已保留名 | AI-WebCraft（下拉选，不手改） | 11 |
| 2 | Description | ✅ | 10,000 | 见 §1.2 | 693 |
| 3 | What's new in this version | ⭕ | 1,500 | 见 §1.3 | 226 |
| 4 | Product features | ⭕ | 20 条，每条 ≤200 | 见 §1.4 | 11 条 |
| 5 | Screenshots | ✅ | ≥1 张，最多 30 | 6 张，见 §2.1 | — |
| 6 | Store logos → 9:16 Poster art | ⭕ | 720×1080 | `logos/zh-CN/poster-9x16-720x1080.png` | — |
| 7 | Store logos → 1:1 Box art | ⭕ | 1080×1080 | `logos/zh-CN/boxart-1x1-1080x1080.png` | — |
| 8 | Store display images → App tile icon | ✅ | 300×300 / 150×150 / 71×71 | `logos/zh-CN/tile-*.png` | — |
| 9 | Windows and Xbox image → Super hero art | ⭕ | 1920×1080 | `logos/zh-CN/hero-16x9-1920x1080.png`（无预告片可不传） | — |
| 10 | Xbox images（3 项） | ❌ | — | **不上架 Xbox，全部跳过** | — |
| 11 | Short title | ⭕ | — | AI-WebCraft | 11 |
| 12 | Voice title | ⭕ | — | AI WebCraft | 11 |
| 13 | Short description | ⭕ | 建议 ≤270 | 见 §1.5 | 52 |
| 14 | Keywords | ⭕ | 7 个 / 每个 ≤40 字 / 共 ≤21 词 | 见 §1.8 | 7 个 |
| 15 | Copyright and trademark info | ⭕ | 200 | 见 §1.9 | 44 |
| 16 | Additional license terms | ⭕ | 10,000 | **留空**（用标准应用许可条款） | 0 |
| 17 | Developed by | ⭕ | 255 | BURRS | 5 |

---

## 1. 文本字段（从上往下逐个粘贴）

### 1.1 Product name（必填）

下拉选择已保留名 **AI-WebCraft**。不要手改、两种语言保持一致（改名字要重新保留名）。

### 1.2 Description（必填，空会直接报错）

粘贴以下内容（693 字符 / 上限 10,000）：

```text
AI-WebCraft 是一款桌面端网站编辑器，将可视化拖拽编辑与内置 AI 助手结合——所有功能均在你的 Windows 电脑本地运行。

可视化网站编辑
• 拖拽式编辑，内置丰富组件库：布局、文本、图片、表格、日历、树形、表单、卡片、导航栏等
• 字体、颜色、渐变、间距、边框逐像素级控制
• 画布背景支持纯色、渐变、图片与视频
• 实时预览与编辑画布完全一致

多框架代码生成
• 一键将设计导出为干净的静态 HTML、React、Vue 或 Angular 代码
• 各框架产物样式一致，开箱即可发布
• 生成产物一键预览

AI 智能辅助
• 内置 AI Copilot 与 AI Agent，可代你接管编辑器操作
• Agent API 将编辑器能力开放给外部 AI Agent
• AI 反推工作室：基于参考页面、结合视觉反馈重建网站

专业工具集
• 内置代码工作台：文件树 + 多标签编辑
• SFTP 客户端，上传与同步已发布的站点
• 集成终端，覆盖日常开发操作
• 自动化任务：串联 SFTP 传输与 Agent 步骤
• 站点绑定，统一管理多项目与部署

本地优先，隐私无忧
• 所有项目、配置与数据仅存储在本机
• 无需注册账号，无遥测，不收集任何数据

Pro 功能（AI Copilot 与 Agent 对话、SFTP 上传与站点部署、本地 Agent API 与外部 Agent 绑定及反推工作站）仅需一次买断即可永久解锁，无订阅。可视化编辑器、组件库、代码导出、预览与本地代码工作台始终可用。

下载 AI-WebCraft，更快构建你的下一个网站。
```

### 1.3 What's new in this version（可选）

官方口径是「首次提交留空」。我们填的是**首发功能清单**——属于可选内容，不影响合规，留给转化更好。要严格照官方建议就跳过本项。

```text
AI-WebCraft 首次登陆 Microsoft Store。
• 可视化拖拽网站编辑器，内置 40+ 组件
• 多框架代码生成（静态 HTML / React / Vue / Angular）
• AI Copilot 与 AI Agent，支持接管编辑器
• AI 反推工作室，基于参考页面重建站点
• 内置代码工作台、SFTP 客户端与终端
• 自动化任务，支持 SFTP 传输与 Agent 步骤
• Pro 功能一次买断，永久解锁，无订阅
```

### 1.4 Product features（最多 20 条）

**一行一条，不要自己加项目符号**——Store 会自动渲染成 bulleted list，手写 `•` 会出现双层符号。

```text
可视化拖拽网站编辑器
多框架代码导出：HTML / React / Vue / Angular
内置 AI Copilot 与 AI Agent
AI 反推工作室：从参考页面重建网站
代码工作台：文件树 + 多标签编辑
SFTP 客户端，站点上传与同步
集成终端
自动化任务部署流水线
实时预览与编辑画布一致
本地优先：数据不出设备
Pro 一次买断，无订阅
```

### 1.5 Short description（建议 ≤270 字符）

```text
AI-WebCraft：本地优先的可视化网站编辑器，内置 AI 助手、多框架代码导出、SFTP 与终端。
```

### 1.6 Short title

```text
AI-WebCraft
```

### 1.7 Voice title（朗读名，头显/语音场景用，不带连字符更好读）

```text
AI WebCraft
```

### 1.8 Keywords（按 Enter 逐个添加，7 个）

```text
网页设计
可视化编辑
建站工具
低代码
网站编辑器
AI助手
HTML编辑
```

### 1.9 Copyright and trademark info

```text
Copyright © 2026 BURRS. All rights reserved.
```

### 1.10 Additional license terms

**留空。** 留空 = 适用微软标准应用许可条款；如果填了内容，会覆盖标准条款，容易出纠纷。

### 1.11 Developed by

```text
BURRS
```

---

## 2. 图片怎么用（本页共 4 个上传位 + 1 组 Xbox 跳过）

### 2.1 Screenshots（必填，至少 1 张，本页上限 30 张）

要求：`.png`、≥1366×768、支持 4K、单张 <50MB、横向纵向都行。**本批 6 张全部是 1920×1080 PNG**，直接整份传。

上传顺序（拖拽可调序，第一张就是商店页封面大图）：

| 序 | 文件 | 画面内容 | 建议图注（≤200 字符，每语言单独写） |
|---|---|---|---|
| 1 | `store-assets/screenshots-zh/editor.png` | 编辑器画布上放着完整演示站（左侧组件库 / 中间画布 / 右侧属性面板） | 可视化拖拽编辑器：在 1920px 画布上用 40+ 组件搭页面，随后可导出为 HTML、React、Vue 或 Angular。 |
| 2 | `store-assets/screenshots-zh/websites.png` | 我的网站：站点管理、发布与部署入口 | 我的网站：集中管理项目与已发布站点，绑定 SFTP 服务器后可直接从应用内完成部署。 |
| 3 | `store-assets/screenshots-zh/published-01-hero.png` | 发布产物首屏（品牌区 + 数据带） | 发布产物首屏：生成的站点与编辑画布所见完全一致。 |
| 4 | `store-assets/screenshots-zh/published-02-features.png` | 发布产物的特性矩阵区 | 发布产物的特性矩阵区：卡片、图标与逐像素排版一次成型。 |
| 5 | `store-assets/screenshots-zh/published-03-workflow.png` | 四步工作流区 | 四步工作流区：从草图、AI 辅助、导出到上线，一个编辑器走完全程。 |
| 6 | `store-assets/screenshots-zh/published-04-testimonials.png` | 客户评价 + 结尾行动号召 + 页脚 | 客户评价与结尾行动号召区，含站点页脚与深色响应式主题。 |

英文页用同位置的 `store-assets/screenshots-en/*.png`，图注换成：

| 序 | 图注（英文） |
|---|---|
| 1 | Visual drag-and-drop editor: build pages on a 1920px canvas with 40+ components, then export to HTML, React, Vue or Angular. |
| 2 | My Websites: manage projects, publish sites, and bind SFTP servers to deploy straight from the app. |
| 3 | Published output, first screen — the generated site renders exactly as it looked in the editor canvas. |
| 4 | Feature matrix section of the published site, laid out with cards, icons and pixel-level typography. |
| 5 | The four-step workflow section: sketch, AI assist, export, then ship — one editor from idea to live site. |
| 6 | Testimonials and the closing call-to-action, with the site footer and the dark responsive theme. |

> 第 2 张截图里的站点名与本地路径已做脱敏处理（真实项目名、本机绝对路径都替换成通用文案），公开页面不会出现你本机的任何信息。

### 2.2 Store logos（海报图 + 封面图）

| 上传位 | 文件 | 尺寸 | 用途 |
|---|---|---|---|
| 9:16 Poster art | `store-assets/logos/zh-CN/poster-9x16-720x1080.png` | 720×1080 | Windows 10/11 的主 logo，搜索结果、编辑精选也会用它。Xbox 场景是必需项，我们不上架 Xbox → 可选但建议传 |
| 1:1 Box art | `store-assets/logos/zh-CN/boxart-1x1-1080x1080.png` | 1080×1080 | 方形版封面；**没传 Poster art 时它会被当主 logo**，所以两张都传最稳 |

**这一栏的微软红线（最容易被打回的地方）：**

- 只能有**产品名**，不能有营销文案、卖点列表、副标题 → 之前版本带过「AI 可视化网站编辑器」这句副标题，**已经删掉并重做**。
- 名称文字对比度需 ≥ 4.5:1 → 现在是白字压在深蓝底板上，实测 **17.14:1**。
- **底部 1/3 不能放文字或关键内容**（商店会在那层叠文字/渐变）→ 名称块止于画面 65%。
- 不能出现发行商/开发者 logo、分级图标、奖项图标。

英文页用 `logos/en-US/` 下的同名文件（两张图内容一致，产品名不随语言变）。

### 2.3 Store display images（App tile icon，三档都要传）

| 上传位 | 文件 | 尺寸 |
|---|---|---|
| 1:1 App tile icon | `store-assets/logos/zh-CN/tile-300x300.png` | 300×300 |
| 1:1 | `store-assets/logos/zh-CN/tile-150x150.png` | 150×150 |
| 1:1 | `store-assets/logos/zh-CN/tile-71x71.png` | 71×71 |

- 单张 <5MB，PNG，1:1。
- 传了就**优先于安装包里的图标**，不传商店就用包内图标。
- 图标里**不要带文字**（微软明确说：图标小到看不清字，Windows 也会在旁边显示应用名）。我们这三张是纯图形，达标。
- 71×71 那张在屏幕上只有几十像素，细节必须极简。

### 2.4 Windows and Xbox image → 16:9 Super hero art

| 上传位 | 文件 | 尺寸 | 要不要传 |
|---|---|---|---|
| 16:9 Super hero art | `store-assets/logos/zh-CN/hero-16x9-1920x1080.png` | 1920×1080 | **没预告片可以不传**；要传就必须是「不含产品名、不含任何文字、不是应用界面」的纯插画 |

我们没有预告片 → 传不传都不影响提交；要传就用现成这张（已重做成纯抽象网格光效，无字无 logo）。

### 2.5 Xbox images（Branded key art / Titled hero art / Featured promotional square art）

**全部跳过。** 这三项只在产品上架 Xbox 时才是推荐/必需项，我们是 Windows 桌面应用，**不要传**——传了反而会引入「必须含标题」「不得含标题」等额外校验。

---

## 3. 一照着传就完事的清单

| 上传位 | 文件（相对 `docs/store-listing/`） | 尺寸 | 必填 |
|---|---|---|---|
| Screenshot 1 | `store-assets/screenshots-zh/editor.png` | 1920×1080 | ✅ |
| Screenshot 2 | `store-assets/screenshots-zh/websites.png` | 1920×1080 | ✅ |
| Screenshot 3 | `store-assets/screenshots-zh/published-01-hero.png` | 1920×1080 | ✅ |
| Screenshot 4 | `store-assets/screenshots-zh/published-02-features.png` | 1920×1080 | ✅ |
| Screenshot 5 | `store-assets/screenshots-zh/published-03-workflow.png` | 1920×1080 | ✅ |
| Screenshot 6 | `store-assets/screenshots-zh/published-04-testimonials.png` | 1920×1080 | ✅ |
| 9:16 Poster art | `store-assets/logos/zh-CN/poster-9x16-720x1080.png` | 720×1080 | ⭕ 建议 |
| 1:1 Box art | `store-assets/logos/zh-CN/boxart-1x1-1080x1080.png` | 1080×1080 | ⭕ 建议 |
| App tile icon | `store-assets/logos/zh-CN/tile-300x300.png` | 300×300 | ✅ |
| App tile icon | `store-assets/logos/zh-CN/tile-150x150.png` | 150×150 | ✅ |
| App tile icon | `store-assets/logos/zh-CN/tile-71x71.png` | 71×71 | ✅ |
| 16:9 Super hero art | `store-assets/logos/zh-CN/hero-16x9-1920x1080.png` | 1920×1080 | ⭕ 可选 |
| Xbox 三项 | — | — | ❌ 跳过 |

> `logos/<lang>/2x/` 里是印刷母版（1440×2160、2160×2160），**不上传**，留着做印刷物料。
> 英文页把 `zh-CN` 换成 `en-US`、截图换成 `screenshots-en/`，再走一遍同样流程。

---

## 4. 提交前自检

- [ ] Description 非空（页面会直接提示 "Description cannot be empty"）
- [ ] Product features 一行一条，没有手写 `•`
- [ ] Keywords 7 个、每个 ≤40 字符、总数 ≤21 词
- [ ] Additional license terms 留空
- [ ] 截图 ≥1 张（我们 6 张），PNG、1920×1080、每张 <50MB
- [ ] 海报图/封面图上**只有产品名**，没有副标题、卖点、发行商 logo
- [ ] App tile icon 三档都传，且图里没有文字
- [ ] 没有误传 Xbox images
- [ ] Super hero art（如果传）里没有产品名和任何文字
- [ ] 两种语言各自单独上传了一遍图片

## 5. 常见打回原因（对照自查）

| 症状 | 原因 | 对策 |
|---|---|---|
| 海报图/封面图被拒 | 带营销文案或副标题 | 只留产品名（已重做） |
| 名称看不清 | 对比度不足 4.5:1 | 深色底板 + 白字（现 17.14:1） |
| 商店页主图被文字盖住 | 文字落在底部 1/3 | 名称块上移（已到 65%） |
| 商店页排版怪 | 两张 logo 只传一张 | Poster art + Box art 都传 |
| 键盘/辅助功能不通过 | 图标里带字 | 用纯图形 tile |
| 商店里找不到 | 关键字太少/太泛 | 7 个关键词已覆盖中英常见搜法 |

---

# English store listing (en-US)

> Same page, English language. Field order is **identical** to the Chinese page.
> Copy source: `en-US/store-listing.md` · Images: `store-assets/screenshots-en/`, `store-assets/logos/en-US/`
> ⚠️ Upload the images **again on the English page** — the Store stores assets per language.

## 1. Text fields (paste them one by one, top to bottom)

### 1.1 Product name (required)

Pick the reserved name **AI-WebCraft** from the dropdown. Don't retype it, and keep it identical in both languages (changing the name means reserving a new one).

### 1.2 Description (required — the page errors out if it is empty)

Paste the following (1,845 characters / 10,000 limit):

```text
AI-WebCraft is a desktop website editor that combines a visual, drag-and-drop builder with a built-in AI assistant — everything runs locally on your Windows PC.

VISUAL WEBSITE EDITOR
• Drag-and-drop editing with a rich component library: layouts, text, images, tables, calendars, trees, forms, cards, navigation bars and more
• Pixel-level control over typography, colors, gradients, spacing and borders
• Canvas backgrounds with solid, gradient, image and video options
• Real-time preview that matches the editing canvas exactly

MULTI-FRAMEWORK CODE GENERATION
• Export your design to clean static HTML, React, Vue or Angular code
• Publish-ready output with consistent styling across every framework
• One-click preview of the generated product

AI-POWERED ASSISTANCE
• Built-in AI Copilot and Agent that can take over the editor on your behalf
• Agent API exposes editor capabilities to external AI agents
• AI Reverse Studio: reconstruct a website from a reference page with visual feedback

PROFESSIONAL TOOLING
• Built-in code workbench with file tree and multi-tab editing
• SFTP client for uploading and syncing your published sites
• Integrated terminal for everyday development tasks
• Automation tasks that chain SFTP transfers and agent steps
• Site binding to manage multiple projects and deployments

LOCAL-FIRST & PRIVATE
• All projects, settings and data are stored locally on your device
• No account required, no telemetry, no data collection

Pro features — AI Copilot & Agent chat, SFTP upload and deployment, and the local Agent API, external agent binding and Reverse Studio — can be unlocked once with a single lifetime purchase, no subscription. The visual editor, component library, code export, preview and the local code workbench stay available either way.

Download AI-WebCraft and build your next website faster.
```

### 1.3 What's new in this version (optional)

Microsoft's guidance is "leave blank if this is the first submission". We list the launch features instead — that is optional content, it does not affect compliance, and it converts better. Skip this field if you want to follow the official advice strictly.

```text
Initial release of AI-WebCraft on the Microsoft Store.
• Visual drag-and-drop website editor with 40+ components
• Multi-framework code generation (static HTML / React / Vue / Angular)
• AI Copilot & Agent with editor takeover capabilities
• AI Reverse Studio for reference-based site reconstruction
• Built-in code workbench, SFTP client and terminal
• Automation tasks with SFTP transfer and agent steps
• One-time lifetime Pro unlock (no subscription)
```

### 1.4 Product features (max 20)

One per line, and do not type bullet characters yourself — the Store renders the list as a bulleted list automatically, so a typed `•` produces doubled bullets.

```text
Visual drag-and-drop website editor
Multi-framework code export: HTML, React, Vue, Angular
AI Copilot and AI Agent built in
AI Reverse Studio: rebuild sites from references
Code workbench with file tree and multi-tab editing
SFTP client for site upload and sync
Integrated terminal
Automation tasks for deploy pipelines
Real-time preview matching the editor canvas
Local-first: your data never leaves your device
One-time lifetime Pro purchase, no subscription
```

### 1.5 Short description (270 characters or fewer recommended)

```text
AI-WebCraft: a local-first visual website editor with AI Copilot, multi-framework code export, SFTP and terminal built in.
```

### 1.6 Short title

```text
AI-WebCraft
```

### 1.7 Voice title (spoken name, used in headset/voice scenarios — without the hyphen it reads better)

```text
A I Web Craft
```

### 1.8 Keywords (press Enter after each one, 7 in total)

```text
website builder
visual editor
no-code
web design
html editor
ai assistant
cms
```

### 1.9 Copyright and trademark info

```text
Copyright © 2026 BURRS. All rights reserved.
```

### 1.10 Additional license terms

Leave blank. Leaving it blank = the Microsoft Standard Application License Terms apply. Anything you enter here overrides the standard terms, which is an easy way to create a dispute.

### 1.11 Developed by

```text
BURRS
```

## 2. Images for the English page (upload the same set again)

| # | File | Caption (≤200 characters, English) |
|---|---|---|
| 1 | `store-assets/screenshots-en/editor.png` | Visual drag-and-drop editor: build pages on a 1920px canvas with 40+ components, then export to HTML, React, Vue or Angular. |
| 2 | `store-assets/screenshots-en/websites.png` | My Websites: manage projects, publish sites, and bind SFTP servers to deploy straight from the app. |
| 3 | `store-assets/screenshots-en/published-01-hero.png` | Published output, first screen — the generated site renders exactly as it looked in the editor canvas. |
| 4 | `store-assets/screenshots-en/published-02-features.png` | Feature matrix section of the published site, laid out with cards, icons and pixel-level typography. |
| 5 | `store-assets/screenshots-en/published-03-workflow.png` | The four-step workflow section: sketch, AI assist, export, then ship — one editor from idea to live site. |
| 6 | `store-assets/screenshots-en/published-04-testimonials.png` | Testimonials and the closing call-to-action, with the site footer and the dark responsive theme. |

Store logos / display images come from `store-assets/logos/en-US/` (`poster-9x16-720x1080.png`, `boxart-1x1-1080x1080.png`, `tile-300x300.png`, `tile-150x150.png`, `tile-71x71.png`, optional `hero-16x9-1920x1080.png`). The Xbox images are skipped. The rules are identical to the Chinese page — see §2.2–§2.5 above.

## 3. English-page checklist

- [ ] Product name picked from the dropdown, not retyped
- [ ] Description pasted in full (the page errors out if it is empty)
- [ ] Product features = 11 lines, no typed `•`
- [ ] Keywords = 7, each ≤40 characters, ≤21 words in total
- [ ] Additional license terms left blank
- [ ] 6 screenshots uploaded **on the English page** (PNG, 1920×1080, <50MB each)
- [ ] Poster art + Box art uploaded from `logos/en-US/`
- [ ] Tile icons 300/150/71 uploaded, no text inside
- [ ] Xbox images skipped
- [ ] Screenshots show an English UI (they do — `screenshots-en/` was captured with the en-US locale)
