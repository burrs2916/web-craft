# AI 复刻工作台 — 需求规格

> 本文档是 web-craft 中「AI 复刻工作台」功能的**权威需求**，取代此前散落在 `docs/` 的探索期笔记与每日记忆流水。代码标识符仍沿用 `reverse` / `反推`（见 §7）。

## 1. 定位与目标
- 拿一个**已有的项目**（任何技术栈：Vue / React / Angular / 原生 / SvelteKit 等）→ AI 调用我们自己的接口（`canvas_ops`）→ 在我们的**网站编辑器**里把它重建成可识别、可复现的网站。
- 复刻效果 **≥ 原版**（不比原版差，应更智能、更好）。
- 这是"正经重建一份你能继续改的网站"，不是逆向破解——因此改名「复刻」而非「反推」。

## 2. 核心流程（一条主线）
```
已有项目（只读源） ──读取──▶ AI ──canvas_ops──▶ 网站编辑器画布重建 ──▶ 网站编辑器可识别 / 可复现的站点 DSL
```

## 3. 两个关键目录（复刻设置页）
| 目录 | 角色 | 读写 | 说明 |
|---|---|---|---|
| ① 参考项目（源） | 用户已有的项目根 | **只读** | AI 要复刻的对象，**全程只读取，绝不修改** |
| ② 输出目录（工作目录） | 复刻产物落点 | 可写 | 生成的网站编辑器代码落到这里；参考项目本身**不会被写入** |

## 4. 复刻设置页要求
- 顶部一句话讲清主线："把一个已有的项目交给 AI，它会读取并在我们的网站编辑器里把它重建成可复现的网站（效果不比原版差）。"
- **① 参考项目（源 · 只读）**：常驻身份标识（🔒 图标 + 用途说明），空 / 填两态都显示身份；提供"更换参考项目"按钮；明确"只读取、不改它"。
- **② 输出目录（工作目录）**：说明"复刻生成代码落到这里，参考项目只读不写"。
- 指定输出目录时**默认把 Agent API 契约写入该目录**（见 §5），并在界面说明用途。
- 开工按钮文案："让 AI 开工（复刻整站）"。

## 5. Agent API 契约（`agent-api/`）
- 指定输出目录（手填失焦 / 浏览选择 / 开工兜底，三处**幂等**）即自动把契约三联落到 `<输出目录>/agent-api/`：
  - `actions.json`（canvas_ops 动作清单；**数量以本文件与 `capabilities` 回包为准**，不要在需求文档里写死数字，动作增删会立刻漂移）
  - `openapi.json`（OpenAPI 3.1 描述）
  - `README.md`（调用说明 + 端点 + 安全模型）
- **用途**：本机 Cursor / Claude Desktop 等**外部 AI 工具**读它即可直接调用本软件接口（`127.0.0.1:18755`），智能地配置网站。
- **参考项目（只读源）绝不落契约**——契约只进可写的工作目录。
- 写入失败**不静默**：界面给出诚实状态（橙字"⚠ 尚未写入…重新设置输出目录即可重试"）；**重设目录即重新生成**。
- 另一落点：站点接管绑定（`bindProject`）也会把契约落进被绑定项目根。

## 6. Agent API 运行态（调用方须知）
- 端点 **`127.0.0.1:18755`**（仅本机回环，不暴露 LAN）；端口被占用时自动 +1… +10。
- 传输层：`POST /canvas-ops`（HTTP 原生）+ `POST /mcp`（MCP JSON-RPC）+ `GET /health` + `GET /openapi.json`。
- 可选 `WEBCRAFT_AGENT_TOKEN` Bearer 鉴权；端口 `WEBCRAFT_AGENT_PORT` 默认 18755。
- **端点活在 WebCraft 应用进程内**：应用须运行、且编辑器加载场景后，外部工具才调得动。远程 SaaS Agent 打不到本机回环。
- **与内置 AI 助手解耦**：外部端点不读内置助手的 provider / api_key / baseurl，运行时完全独立；共享的派发内核住在 `src-tauri/src/canvas_ops/`，不再挂在 `plugins/ai_agent/` 下。两条入口共用同一份审计流水，检查点 `source` 区分 `agent-api` / `in-app-ai`。
- **只读源边界**：内置助手有文件系统级硬闸（不暴露 terminal、file 可写根收窄）；外部 Agent 是独立进程，不受该硬闸约束，「参考项目只读」对它只是契约约束，需调用方自行保证。
- 动作面（`canvas_ops`）按 `executor` 分三类（frontend / rust / orchestrated），动作数以 `agent-api/actions.json` 与 `capabilities` 回包为准：
  - **读**：`overview` / `component_list` / `component_get` / `component_catalog` / `component_schema` / `layer_tree` / `theme_get` / `scene_list` …
  - **写**：`scene_open` / `view_add` / `component_add` / `component_update` / `component_remove` / `component_style_set` / `theme_set` …
  - **验证**：`preview_screenshot` / `preview_snapshot` —— **编辑器自截图回传**，供第三方核对复刻效果（无需截桌面窗口）。

## 7. 命名规范（显示名 ≠ 代码名）
- **用户可见文案**：统一 **AI 复刻工作台**（工作台标题、开工按钮、Navbar / Tooltip、助理名"复刻工作站助手"、作业看板"复刻作业看板"、保真度报告"复刻保真度报告"、导入默认名"复刻导入网站"等）。
- **代码标识符 / 文件名 / 模块名 / 注释**：保持 `reverse` / `反推` 不动（`ReverseStudioPage`、`reverse/` 模块、`ReverseJobBoardCard`、`STUDIO_ASSISTANT_ID`、`metadata.reverse` 等）——避免大规模回归，且用户不可见。

## 8. 范围纪律
- 严格范围：仅本次点名需求；非侵入式集成，无回归。
- 永不自动 `git commit`；改动保持未提交，等批准。
- 三关验证：`env -u NODE_OPTIONS npx tsc --noEmit` → `npx vitest run` → `env -u NODE_OPTIONS npx vite build --emptyOutDir`。

## 9. 验证清单
- [ ] 复刻设置页两项目录身份清晰，只读源带 🔒 且空/填两态都显示。
- [ ] 设输出目录后 `agent-api/` 三联自动落盘；失败有诚实提示；重设目录即重生成。
- [ ] 外部工具读契约可调用 `127.0.0.1:18755`（应用运行时）。
- [ ] 复刻效果 ≥ 原版（`preview_screenshot` 截图核对）。
