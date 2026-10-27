# WebCraft 架构文档

> 版本：基于代码现状（2026-09-30 核对），非 PRD 愿景稿
> 目的：锁定真实架构边界，作为后续重构/分包/拆分的依据
> 配套：PRD.md（产品愿景，部分已落后于代码，见末节）

---

## 1. 一句话定位

**本地运行的 Tauri 2 桌面应用，单一进程内承载四套产品面，共享一套 Rust 后端 + React 前端。**

可视化建站器是主航道；AI Agent、CMS/SSG、运维终端栈是从 terminal-app 继承/并行的功能域。

---

## 2. 四套子系统（真实边界）

| 子系统 | 分类 | 关键代码 | 与核心耦合 |
|--------|------|----------|------------|
| **可视化建站器** | 核心 / 主航道 | `src/editor/*`（SceneEditor、canvas、panels）、`src/codegen/*`（双端生成引擎）、`src/components/*`（约 140 组件 / 10 组） | 自身即核心 |
| **AI Agent 系统** | 增值 / 自成体系 | `src-tauri/src/.../agent`（engine、tools、permission、memory）、`src/features/agent/*` | 低，经命令层调用 |
| **CMS + SSG 引擎** | 增值 / 已实现 | `src-tauri/src/ssg/*`（builder/cache/feeds/blocks/theme/markdown）、`cms_service.rs`、`ssg_service.rs` | 低，独立 Rust 服务 |
| **运维终端栈** | 遗产 / 低优先级 | `src/features/terminal/*`、`src/features/sftp/*`、`src/editor/cad/*`（CAD 查看器）、`VncViewer.tsx` | 低，功能域局部 |

**含义**：四套系统通过 Tauri 命令层（`src-tauri/src/interface/commands/*`）与 Rust 服务层通信，前端彼此独立。重构任一子系统时，只要不动命令契约，不影响其他三者。

---

## 3. 技术栈

- 桌面框架：Tauri v2（Rust + WebView，非 Web 服务 / 非 SaaS）
- 后端：Rust（235 个 `.rs` 文件，不含 target）+ SQLite（rusqlite）+ Tokio
- 前端：React 18 + TypeScript + MUI v9 + Zustand v5 + emotion
- 编辑器：TipTap 3（富文本）、react-moveable + @scena/react-ruler（画布拖拽/标尺）
- 可视化：echarts 6（图表）、three（CAD/Globe 渲染）、maplibre-gl（地图）、@jiaminghi/data-view-react（大屏）
- 终端：@xterm/xterm、portable-pty；VNC：@novnc/novnc
- 构建：Vite 6 + esnext target（WebView 原生支持）

---

## 4. 头号架构约束：codegen 双端一致性

**建站器的编辑区渲染与发布端产物必须逐像素同形。** 这是项目最硬的隐性约束，任何组件改动都受它掣肘。

落地防护（已在代码中）：
- 诚实性锁 `panel-honesty-scan`：142 组件 × 标量字段换值，比全量产物（html + pageStyles + pageScripts）。
- `toString()` 内联不变量：源码不得含反引号或 `${`，须 `esbuild --bundle --minify` 复核。
- 缩放机制：`zoom`（viewport.ts）；画布 `overflow:visible` 白名单。
- 属性面板 `renderToStaticMarkup(<EditorPropertyPanelContent/>)` 在 node 直渲（SSR 式 harness，依赖 zustand v5 取 `getInitialState()`，须 mock store）。

**⚠️ 对重构的约束**：懒加载 / 分包只能加在**路由/功能入口层**，绝不能加在 codegen 消费的组件定义层——否则 node 直渲 harness 会因 `React.lazy` + `Suspense` 不兼容 SSR 而崩。每次涉及 editor/codegen 的改动，必须跑 codegen 一致性测试。

---

## 5. 构建与分包现状

`vite.config.ts` 的 `manualChunks` 现状（2026-09-30 已补全）：

| 已分包（vendor） | 说明 |
|--------|------|
| react-vendor、phosphor、xterm、tiptap、katex | 基础/终端/富文本 |
| echarts、three、maplibre、novnc、moveable、markdown、dataview | 2026-09-30 新增，按功能域隔离 |

**路由级分包早已存在**：构建产物含 `WebsiteEditorPage` / `ContentEditorPage` / `TerminalPage` / `SftpManager` / `AgentPage` / `RemoteDesktopPage` / `CADMapRenderer` 等独立页级 chunk（react-router 动态 import，非 `React.lazy` 关键字）。因此上述重依赖 vendor chunk **仅在打开对应功能页时按需加载，不进首屏主块**——首屏主块为 `index`(~586KB) + `react-vendor`(~611KB)。

> 结论：**① 构建/加载架构优化已完成**。原"全仓库无 lazy、重依赖启动即全量加载"的判断不成立，路由分包本就存在，补 vendor 分包后达成按需加载。

---

## 6. 已知技术债

- **巨型文件**：64 个源文件 > 600 行（最大 `ChatComponents.tsx` 1128、`websiteAuthStore.ts` 1113、`InteractionController.ts` 1109）。已做 44 个"拆分巨型文件"commit，仍在继续。
- **文档落后代码**：PRD 写 SSG"完全缺失需新建"，实际 `ssg/*` 已落地；PRD 定位偏 CMS 工作站，实际核心是建站器。
- **未推送提交**：`main` 领先远程 81 个 commit，本地无远程备份（数据安全项，需网络可用时由人工推送）。

---

## 7. 重构红线（所有架构改动必须遵守）

1. 不动 Tauri 命令契约，则不波及跨子系统。
2. 涉及 editor/codegen 改动 → 跑 codegen 一致性 + 诚实性锁测试。
3. 每刀改动 → `tsc --noEmit` → `npx vitest run` → `npx vite build` 三关。
4. 懒加载/分包只加在路由/功能入口层，不加在 codegen 组件定义层。
5. AI 不自动 commit/push。

---

## 8. 与 PRD 的对齐说明

PRD.md 是产品愿景稿，决策记录已拍板（纯静态 SSG、Tera 模板、免费版手动 SFTP）。但代码现实是：建站器（可视化拖拽 + codegen）反而是当前最活跃的迭代面，SSG 引擎也已实现。后续若对外讲产品，建议以"可视化建站器为主、AI 助手与运维终端为增值"的统一叙事替换 PRD 中偏 CMS 工作站的旧表述。
