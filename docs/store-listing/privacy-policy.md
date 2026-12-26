# Privacy Policy / 隐私政策

**AI-WebCraft** — Microsoft Store 版本
发布者 / Publisher: **BURRS**
适用版本 / Applies to: Microsoft Store 版 AI-WebCraft（Windows 10 / Windows 11）

> 本文件是提交微软商店所需的隐私政策正文。
> 中英双语并列，两种语言具有同等效力；如有不一致，以英文版为准。
> **A hosted URL is required before submission.** 部署方式见文末「如何发布这份政策」。

---

## English

### 1. Summary

AI-WebCraft is a **local-first** desktop website editor. It does not require an account, does not collect personal information, and does not include advertising, telemetry, analytics, or crash-reporting SDKs. Everything you create stays on your device unless you explicitly export, publish, or connect the app to a service you configured yourself.

### 2. Data we do NOT collect

We do **not** collect, transmit, sell, or share:

- Your name, email address, phone number, or any Microsoft account information
- Files, images, code, or website content you edit, import, or generate
- Browsing history, keystrokes, clipboard contents, or screenshots
- Usage analytics, session recordings, or crash telemetry
- Advertising identifiers or cross-app tracking data
- Precise or coarse location

AI-WebCraft has **no telemetry, no analytics SDK, no ad SDK, and no automatic update check** that phones home.

On startup the app makes exactly one kind of network request: it asks the Microsoft Store licensing API whether you own the Pro add-on, so your entitlement is correct. It sends no usage or content data with that query. It contacts nothing else until you trigger an action described in §4.

### 3. Data stored on your device

The following is stored **locally only**, in the application's own data folder on your PC. It never leaves your device unless you choose to send it somewhere:

| What | Where | Notes |
|---|---|---|
| Projects, views, components, canvas state | Local SQLite database (`%LOCALAPPDATA%\Packages\BURRS.AI-WebCraft_hmy5qjbzt03ba\LocalCache\Local\BURRS.AI-WebCraft\`) | Your website designs |
| AI provider / endpoint / model configuration | Same local database | Includes the API keys you enter. **Stored in plain text** — see §3.1 |
| AI conversation history and tool-call logs | Same local database | |
| Terminal and SFTP connection profiles (host, port, user, password) | Same local database | Credentials are stored locally. Use strong, per-site credentials |
| Automation tasks and run history | Same local database | |
| Application settings and UI preferences | Same local database | |
| Third-party fonts / icon packs you install | Your icon folder | |

Deleting the application's data folder, or using the in-app "reset / clear" actions, permanently erases this data.

**3.1 API keys and credentials.** API keys for the AI endpoint you configure, and passwords for the SFTP hosts you enter, are stored **unencrypted** in this local database so the app can use them. They are protected only by the access controls of your operating system account. Do not use a shared Windows account, and use a dedicated, revocable key for AI endpoints rather than a key you also use elsewhere.

### 4. Network connections — only when you ask for them

AI-WebCraft never connects to a server on its own. It connects **only** when you explicitly trigger an action, and then only to a destination **you** configured:

1. **AI features (Copilot, Agent, Reverse Studio)**
   AI-WebCraft ships with **no built-in cloud AI provider and no vendor endpoint**. You must add your own provider and endpoint in Settings → AI (e.g. a local Ollama instance at `http://localhost:11434/v1/`, a self-hosted gateway, or a commercial API you hold a key for).
   When you use an AI feature, the prompts and context needed for that request are sent **from your device directly to the endpoint you configured**. That endpoint's operator — including Microsoft, if you happen to point it at an Azure-hosted service — receives that data under **their** privacy policy, not ours. We never proxy, log, or inspect that traffic, and we never store it on any server we control.

2. **AI Reverse Studio**
   When you give it a reference page, the app fetches that page **from your device** to analyse its structure, and sends the captured structure to your configured AI endpoint. The referenced site sees your IP address as any normal HTTP client would.

3. **SFTP client and site deployment**
   The app connects to the SFTP/SSH servers **you** enter, to upload and sync published sites. Those servers receive your published output and see your IP address.

4. **Microsoft Store licensing**
   If you purchase the Pro unlock, the transaction is handled by the Microsoft Store. The app queries the Microsoft Store licensing API to verify your entitlement. Microsoft processes the purchase; we receive no payment details.

5. **Local Agent API**
   The app runs a local HTTP endpoint so external AI agents (such as a local assistant or IDE plugin) can drive the editor. It binds **only to `127.0.0.1`** (loopback) and is therefore unreachable from the local network or the internet. It is protected by host/origin checks that block DNS rebinding and cross-site requests, and it can be configured to require a token. All calls still pass through the app's own permission gates. It never contacts a remote server.

### 5. Permissions

AI-WebCraft is a desktop app and does not request broad device permissions. It uses:

- **Local file system access** — to your project folders, the site folders you publish to, and its own data folder
- **Network access** — only for the destinations described in §4
- **No camera, microphone, GPS, contacts, or clipboard-read permission** is required for any feature

### 6. Children

AI-WebCraft is a general-audience developer tool and is not directed at children under 13. We do not knowingly collect personal information from anyone, including children.

### 7. Third-party services

The app can connect to third-party services **only at your direction** (your AI endpoint, your SFTP hosts, your reference URLs, the Microsoft Store). We do not control those services and are not responsible for their privacy practices. Review the policies of any service you configure.

### 8. Your rights and data deletion

Because we collect no personal data, there is generally nothing for us to export or delete on request. To erase everything the app has stored, close the app and delete its data folder:

```
%LOCALAPPDATA%\Packages\BURRS.AI-WebCraft_hmy5qjbzt03ba\LocalCache\Local\BURRS.AI-WebCraft\
```

If you have an account with a third-party AI provider or SFTP host, delete that data with that provider directly — we do not hold copies.

### 9. Data retention

No data is retained by us, because no data is transmitted to us. On your device, data persists until you delete it, reset the app, or uninstall it.

### 10. Changes to this policy

If this policy changes, the updated version will be published at the URL above, and the store listing will be updated. Material changes will be noted in the app's release notes.

### 11. Contact

**BURRS**
Privacy enquiries: use the support email listed in the Microsoft Store listing for AI-WebCraft.

---

## 简体中文

### 1. 摘要

AI-WebCraft 是一款**本地优先**的桌面网站编辑器。应用不需要注册账号，不收集个人信息，也不包含广告、遥测、统计分析或崩溃上报 SDK。除非你主动导出、发布，或把应用连到你自行配置的服务，你创作的一切都留在你自己的设备上。

### 2. 我们不收集的数据

我们**不**收集、不传输、不出售、不共享：

- 你的姓名、邮箱、电话或任何 Microsoft 账号信息
- 你编辑、导入或生成的任何文件、图片、代码或网站内容
- 浏览历史、按键记录、剪贴板内容或屏幕截图
- 使用统计、会话录制或崩溃遥测
- 广告标识符或跨应用跟踪数据
- 精确或粗略位置信息

AI-WebCraft **不含遥测、不含分析 SDK、不含广告 SDK，也没有自动更新检查**去回传数据。

应用启动时只发起一类网络请求：向 Microsoft Store 授权接口查询你是否已拥有 Pro 加载项，以确保权益状态准确。该查询不附带任何使用数据或内容数据。除此之外，直到你触发第 4 节所述的操作前，应用不联系任何服务器。

### 3. 存储在你设备上的数据

以下数据**仅存本地**，位于应用自己的数据目录，绝不离开你的设备，除非你自己把它发出去：

| 内容 | 位置 | 说明 |
|---|---|---|
| 项目、视图、组件、画布状态 | 本地 SQLite 数据库（`%LOCALAPPDATA%\Packages\BURRS.AI-WebCraft_hmy5qjbzt03ba\LocalCache\Local\BURRS.AI-WebCraft\`） | 你的网站设计稿 |
| AI 服务商 / 端点 / 模型配置 | 同一本地数据库 | 含你填写的 API Key，**明文存储**（见 3.1 节） |
| AI 对话记录与工具调用日志 | 同一本地数据库 | |
| 终端与 SFTP 连接配置（主机、端口、账号、密码） | 同一本地数据库 | 凭据存于本地，请使用强口令并按站点隔离 |
| 自动化任务与执行历史 | 同一本地数据库 | |
| 应用设置与界面偏好 | 同一本地数据库 | |
| 你自行安装的第三方字体 / 图标包 | 你的图标目录 | |

删除应用数据目录，或使用应用内的「重置 / 清除」操作，即可永久清除这些数据。

**3.1 API Key 与凭据。** 你配置的 AI 端点所需的 API Key，以及你填写的 SFTP 主机密码，均以**未加密**形式存放在该本地数据库中，以便应用直接使用；它们仅受你操作系统账号的访问权限保护。请勿在多人共用的 Windows 账号下使用本应用；AI 端点请使用专门且可随时吊销的密钥，不要复用你在其它场合使用过的密钥。

### 4. 网络连接 —— 只在你主动要求时发生

AI-WebCraft 从不主动连接任何服务器。只有在你明确触发某个操作时才会连接，且**只会连到你配置的目的地**：

1. **AI 功能（Copilot、Agent、反推工作站）**
   AI-WebCraft **不内置任何云端 AI 服务商，也不内置厂商端点**。你必须在「设置 → AI」里自行添加服务商与端点（例如本机 Ollama `http://localhost:11434/v1/`、自建网关，或你持有密钥的商业 API）。
   使用 AI 功能时，完成该次请求所需的提示词与上下文，会**由你的设备直接发往你配置的端点**。该端点的运营方——包括你恰好指向 Azure 托管服务时的微软——会依据**他们**的隐私政策接收这些数据。我们不代理、不记录、不审查这条流量，也不在我们控制的任何服务器上留存它。

2. **AI 反推工作站**
   你给它一个参考页面时，应用会**从你的设备**抓取该页面以分析结构，并把抓到的结构发给你配置的 AI 端点。被参考的站点会像面对任何普通 HTTP 客户端一样看到你的 IP 地址。

3. **SFTP 客户端与站点部署**
   应用会连接**你**填写的 SFTP/SSH 服务器，用于上传与同步已发布站点。这些服务器会收到你发布的产物，并看到你的 IP 地址。

4. **Microsoft Store 授权**
   如果你购买 Pro 解锁，交易由 Microsoft Store 处理。应用会查询 Microsoft Store 授权接口以校验你的权益。支付信息由微软处理，我们不接触任何支付数据。

5. **本地 Agent API**
   应用会运行一个本地 HTTP 端点，供外部 AI Agent（例如本地助手或 IDE 插件）驱动编辑器。该端点**只绑定 `127.0.0.1`**（环回地址），因此本机局域网与互联网均无法访问。它具备 Host/Origin 来源校验，可拦截 DNS rebinding 与跨站请求，也可配置为强制校验 token；所有调用仍会经过应用自身的权限闸门。它从不连接任何远程服务器。

### 5. 权限

AI-WebCraft 是桌面应用，不申请宽泛的设备权限。它使用：

- **本地文件系统访问** —— 你的项目目录、你要发布到的站点目录，以及应用自己的数据目录
- **网络访问** —— 仅用于第 4 节所述的目的地
- **任何功能都不需要摄像头、麦克风、GPS、通讯录或读取剪贴板权限**

### 6. 未成年人

AI-WebCraft 是面向一般开发者的通用工具，不针对 13 周岁以下儿童。我们不会有意收集任何人的个人信息，包括儿童。

### 7. 第三方服务

应用只会**按你的指示**连接第三方服务（你的 AI 端点、你的 SFTP 主机、你填的参考 URL、Microsoft Store）。我们不控制这些服务，也不对其隐私实践负责。请自行查阅你所配置服务的政策。

### 8. 你的权利与数据删除

由于我们不收集个人数据，通常不存在需要我们导出或删除的信息。如需清除应用存储的全部内容，请关闭应用并删除其数据目录：

```
%LOCALAPPDATA%\Packages\BURRS.AI-WebCraft_hmy5qjbzt03ba\LocalCache\Local\BURRS.AI-WebCraft\
```

若你在第三方 AI 服务商或 SFTP 主机处有数据，请直接向该服务商删除——我们不持有副本。

### 9. 数据保留

我们不保留任何数据，因为我们不接收任何数据。在你的设备上，数据会一直存在，直到你手动删除、重置应用或卸载。

### 10. 政策变更

本政策如有变更，将在上方 URL 发布新版，并同步更新商店页面。重大变更会在应用的更新日志中说明。

### 11. 联系方式

**BURRS**
隐私相关咨询：请使用 Microsoft Store 上 AI-WebCraft 条目所列的支持邮箱。

---

## 如何发布这份政策 / How to host this policy

微软要求提供一个**可公开访问的 URL**。三选一：

1. **GitHub Pages（最快）** —— 把本文件改名为 `privacy-policy.md` 或 `privacy-policy.html` 放进一个公开仓库的 `docs/` 或仓库根目录，启用 Pages 后用 `https://<user>.github.io/<repo>/privacy-policy.html`。本项目仓库是 `burrs2916/web-craft`。
2. **应用内静态页** —— 把本页 HTML 放进 `public/` 目录随应用分发，再由某个已部署的站点托管该文件。
3. **自有站点** —— `burrs.cloud` 或你的任一已发布站点上放一个 `privacy.html`。

> 提交时把该 URL 填入 Partner Center → Store listings → Privacy policy URL。
> 注意：**不要**把本文件放进 `docs/store-listing/` 就算完成——那个目录只在仓库里，不构成公开可访问的地址。
