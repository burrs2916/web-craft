# Notes for Certification — AI-WebCraft

> Partner Center → Submission → **Notes for certification** 字段。
> 下面给出中英两版，直接粘贴对应语言版本（商店页语言是 en-US 与 zh-CN 两个 listing，
> certification notes 是**整包一份**，不是按语言分开，所以用英文正文即可，中文版作为参考）。
> 字段有 2000 字符上限，下方英文版约 1450 字符，安全。

---

## English (paste this)

```
AI-WebCraft is a local-first desktop website editor for Windows 10/11.

TRIAL AND MONETIZATION
- All features are unlocked during a 14-day free trial from first launch.
- After the trial, a one-time in-app purchase unlocks Pro permanently (add-on ID: AI-WebCraft-Pro). No subscription or auto-renewal; payment is handled by Microsoft Store. Restoring a purchase is supported.
- Pro gates three groups: (1) AI Copilot & Agent chat; (2) SFTP transfer, site deployment, terminal remote-shell actions; (3) local Agent API, agent binding, AI Reverse Studio.
- The visual editor, component library, code export, local preview and code workbench are NOT gated and stay usable after the trial; gated pages show an "Upgrade to Pro" prompt.

PRIVACY AND NETWORK
- No account registration, no telemetry, no analytics, no crash-reporting SDK. On startup the app makes exactly one network request: a Store licensing query carrying no usage or content data.
- Projects, AI endpoint settings, credentials and chat history live in a local SQLite database in the app's data folder. This never leaves the device.
- No cloud AI provider is built in. The user adds their own endpoint in Settings > AI (e.g. local Ollama or a self-hosted gateway); requests go from the device to that endpoint, and the user is responsible for its output.
- Outbound connections occur only on explicit user action: to the AI endpoint the user configured, to SFTP hosts the user entered, to reference URLs given to the Reverse Studio, and to the Store licensing API.
- The local Agent API binds only to 127.0.0.1, so it is unreachable from the LAN or the internet.

SYSTEM
- Keyboard and mouse required; no touch or game-controller input. UI: English (en-US) and Simplified Chinese (zh-CN).
- Needs local project and publish folder access, plus network only to the endpoints above. No camera, microphone, GPS, contacts or clipboard-read permission.

Privacy policy: <PASTE_PRIVACY_POLICY_URL>
Support: <PASTE_SUPPORT_EMAIL>
```

**提交前必须替换两个占位符**：
- `<PASTE_PRIVACY_POLICY_URL>` → 已公开托管的隐私政策 URL
- `<PASTE_SUPPORT_EMAIL>` → 支持邮箱

---

## 中文参考版

```
AI-WebCraft 是一款面向 Windows 10/11 的本地优先桌面网站编辑器。

试用与付费
- 全部功能在 14 天免费试用期内开放，试用期从用户首次启动应用开始计算。
- 试用结束后，可通过一次性应用内购买永久解锁 Pro（加载项 ID：AI-WebCraft-Pro）。无订阅、无自动续费、无周期性扣费，交易完全由 Microsoft Store 处理。
- Pro 功能按三组门禁控制，与代码实现一致：(1) AI Copilot 与 Agent 对话；(2) SFTP 文件传输、站点部署，以及终端中的远程 shell 操作；(3) 本地 Agent API、外部 Agent 工作区绑定，以及 AI 反推工作站。可视化编辑器、组件库、多框架代码导出、本地预览与本地代码工作台**不在门禁内**，试用结束后仍可使用。
- 应用通过 Microsoft Store 授权接口校验权益，并支持恢复购买。试用期结束不会导致应用本身无法使用。

隐私与网络
- 无需注册账号，无遥测、无统计分析、无崩溃上报 SDK。应用启动时仅发起一次网络请求——向 Microsoft Store 授权接口校验 Pro 权益，不附带任何使用数据或内容数据；在用户主动操作前不联系任何其它服务器。
- 所有项目、AI 端点配置、凭据与对话历史均存于应用自有数据目录下的本地 SQLite 数据库（%LOCALAPPDATA%\Packages\BURRS.AI-WebCraft_hmy5qjbzt03ba\LocalCache\Local\BURRS.AI-WebCraft\），绝不离开设备。
- 应用不内置任何云端 AI 服务商，用户须在「设置 > AI」自行添加服务商/端点（例如本机 Ollama 或自建网关）。AI 请求由设备直连该用户配置的端点。
- 对外连接仅发生于用户明确操作：连往用户配置的 AI 端点、用户填写的 SFTP 主机、用户提供的反推参考 URL，以及 Microsoft Store 授权接口。
- 本地 Agent API 供外部 AI Agent 驱动编辑器：仅绑定 127.0.0.1（局域网与公网均不可达），具备 Host/Origin 校验以拦截 DNS rebinding 与跨站请求，可配置强制校验 token，所有调用均经过应用自身权限闸门，从不连接远程服务器。

AI 内容
- 应用本身不生成内容。AI 输出仅在用户已自行配置 AI 端点并明确调用 AI 功能时产生，内容由用户所选端点返回，用户自行负责。
- 应用不包含、不托管、不审核用户生成内容，也没有用户间通信功能。

无障碍与系统要求
- 需要键盘与鼠标（不支持触摸或手柄输入）。
- 作为桌面开发工具：需要访问本地项目与发布目录，并仅向上述端点发起网络访问。不使用摄像头、麦克风、GPS、通讯录或读取剪贴板权限。
- 界面支持英文（en-US）与简体中文（zh-CN）。

完整隐私政策：<PASTE_PRIVACY_POLICY_URL>
支持邮箱：<PASTE_SUPPORT_EMAIL>
```

---

## 微软审核常见追问预案（问答留档，审核员若回信可照此回复）

| 微软可能问 | 回复要点 |
|---|---|
| 「App 是否有账号/登录？」 | 无。应用不设账号体系，不采集邮箱或任何身份标识。 |
| 「AI 功能用了哪家模型？」 | 应用不内置任何模型或云端服务商。用户在设置里填自己的 Provider/Endpoint/Model（如本地 Ollama 或自建网关），请求由设备直连该端点。 |
| 「试用结束后应用还能用吗？」 | 能。可视化编辑器、组件库、代码导出、预览、本地代码工作台全部可用；仅 AI 对话、SFTP/部署/远程 shell、Agent API 与反推工作站加门禁，且提供明确的购买入口与恢复购买。 |
| 「数据存在哪？」 | 本机 `%LOCALAPPDATA%\Packages\BURRS.AI-WebCraft_hmy5qjbzt03ba\LocalCache\Local\BURRS.AI-WebCraft\` 的 SQLite 数据库。卸载或删除该目录即彻底清除。 |
| 「有崩溃上报/遥测吗？」 | 无任何 SDK。启动时唯一的请求是 Store 授权校验，不带使用数据。 |
| 「为什么需要网络权限？」 | 仅用于：用户配置的 AI 端点、用户填写的 SFTP 主机、反推参考 URL、Microsoft Store 授权校验。 |
| 「Agent API 是否是安全风险？」 | 仅绑定 127.0.0.1 环回地址，局域网与公网不可达；具备 Host/Origin 校验防 DNS rebinding 与跨站请求；可配置强制 token；调用仍过应用权限闸门。 |
| 「是否支持触屏/手柄？」 | 不支持，仅键鼠。已在 System requirements 中标注 Required。 |

---

## Extended version (if the field allows more than 2000 characters)

Some Partner Center builds allow a larger notes field. If the counter in your
Partner Center shows a limit above 2000, you may prefer this fuller wording —
it is the same content with the Agent API and AI-content details expanded.

```
AI-WebCraft is a local-first desktop website editor for Windows 10/11. Everything runs on the user's own PC; the app does not require an account and does not include advertising, telemetry, analytics or crash-reporting SDKs.

TRIAL AND MONETIZATION
- All features are unlocked during a 14-day free trial. The trial clock starts the first time the user launches the app.
- After the trial, a one-time in-app purchase unlocks Pro permanently (add-on ID: AI-WebCraft-Pro). There is no subscription, no auto-renewal and no recurring billing. The purchase is handled entirely by the Microsoft Store.
- Pro gates three groups, matching the in-app license gate: (1) AI Copilot and Agent chat; (2) SFTP file transfer, site deployment and the terminal's remote-shell actions; (3) the local Agent API, external agent workspace binding and the AI Reverse Studio.
- The visual editor, the component library, multi-framework code export, local preview and the local code workbench are NOT gated and remain fully usable after the trial ends. Gated pages show an explicit "Upgrade to Pro" prompt with a purchase button, and restoring a previous purchase is supported.
- The app verifies entitlement through the Microsoft Store licensing API. If the trial ends, the user is never locked out of the app itself.

PRIVACY AND NETWORK
- No account registration, no telemetry, no analytics, no crash-reporting SDK, no advertising identifiers.
- On startup the app makes exactly one kind of network request: it queries the Microsoft Store licensing API to verify the Pro entitlement. That query carries no usage data and no content data. The app contacts nothing else until the user triggers an action.
- All projects, view and component state, AI endpoint configuration, stored credentials and AI conversation history live in a local SQLite database inside the application's own data folder (%LOCALAPPDATA%\Packages\BURRS.AI-WebCraft_hmy5qjbzt03ba\LocalCache\Local\BURRS.AI-WebCraft\). This data never leaves the device. Deleting that folder erases it completely.
- The app ships with NO built-in cloud AI provider and no vendor endpoint. The user must add their own provider, endpoint and model in Settings > AI (for example a local Ollama instance at http://localhost:11434/v1/, a self-hosted gateway, or a commercial API for which they hold a key). When an AI feature is used, the prompts and context required for that request are sent directly from the device to the endpoint the user configured. The user is responsible for the content that endpoint returns.
- Outbound connections occur only at explicit user action: to the AI endpoint the user configured, to the SFTP or SSH hosts the user entered, to reference URLs the user supplied to the Reverse Studio, and to the Microsoft Store licensing API.
- The local Agent API binds only to 127.0.0.1, so it is unreachable from the local network or the internet. It enforces host and origin checks against DNS rebinding and cross-site requests, can be configured to require a token, and routes every call through the app's own permission gates. It never contacts a remote server.
- The app does not host, publish or moderate user-generated content and has no user-to-user communication features.

SYSTEM AND ACCESSIBILITY
- Keyboard and mouse are required. Touch and game-controller input are not supported.
- The app is a desktop developer tool: it needs access to the local folders holding projects and published sites, and network access only to the endpoints listed above. No camera, microphone, GPS, contacts or clipboard-read permission is used for any feature.
- The user interface supports English (en-US) and Simplified Chinese (zh-CN).

Privacy policy: <PASTE_PRIVACY_POLICY_URL>
Support contact: <PASTE_SUPPORT_EMAIL>
```
