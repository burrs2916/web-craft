# WebCraft 安全机制强化：检查点分池保留 + 跨视图盲区消除 + 历史版本面板

## Context（为什么做）

外部 AI Agent 通过 canvasops 误改/误删了用户生产站点组件，恢复时 `checkpoint_restore` 报 `WC_CP_NOT_FOUND`：`scene_checkpoints` 每场景只保留 20 条环形裁剪，长会话中"破坏前原始状态"被挤出 DB，最终只能靠 `sqlite3 .recover` 法医式恢复，且恢复结果难保原样。

调研结论（已核实的现状）：
- 外部入口已有破坏性护栏（`guardrails.rs`：confirm=true + 执行前自动存版 + audit），**但只有"删除类"动作触发**；add/update/view_add 不存版
- 前端 `host.tsx` 每场景每会话只拍一次"AI 动手前"快照
- **所有来源的检查点共享 20 条环形裁剪池**（guard/user/恢复前版互相挤占）——事故元凶
- `component_list` 只返回当前激活视图（`realCtx.ts` `listComponents` 取 `st().components`）——跨视图盲区
- 写动作响应不回显目标视图——Agent 无法核对落点
- 检查点基础设施本身健全：全量 payload、只追加、`checkpoint_restore` 已走 DB

用户决策：**底层 + Agent API + 编辑器 UI 面板**都做；**不加批量删除熔断**（只靠快照兜底）。

## 核心设计决策

**DB 无需 schema 迁移**。`scene_checkpoints.source` 列已存在，分池裁剪 = prune 按 `source IN (...)` 分池执行；anchor 用 `source='anchor'` 新值承载（池归属 + 不可被其他池裁剪两种语义一体）；触发原因写进现有 `label`。不走"加 pinned 列"方案（两套重叠机制，无增益）。

## 第一步：Rust 仓储层（分池 prune + anchor 保护）

文件：`src-tauri/src/infra/storage/checkpoint_repo.rs`
- 常量替换 L18 `KEEP_PER_SCENE=20` → `KEEP_AGENT=50`（池含 agent/agent-api/in-app-ai/probe）、`KEEP_USER=20`、`KEEP_ANCHOR=30`
- 新增 `prune_pool(db, scene_id, sources: &[&str], keep)`：DELETE 按 source 池内滚动裁剪（动态拼 `?n` 占位符）
- 保留 `prune(db, scene_id, keep)` 旧签名，改为依次跑三池
- `save()` 插入后依次裁三池；**anchor 不在 agent/user 池 WHERE 里 = 天然不被挤占**
- `list()` 加 `source: Option<&str>` 过滤参数
- 测试：改写 `prune_keeps_newest...`（必红）；新增 anchor 不被挤占回归锁、各池上限、source 过滤用例

文件：`src-tauri/src/interface/commands/scene_checkpoint.rs`
- source 白名单（L60-63）加 `"anchor"`
- `scene_checkpoint_list` 加 `source: Option<String>` 透传；**limit clamp 从 `clamp(1, KEEP_PER_SCENE)` 改 `clamp(1, 200)`**（隐性坑：池变大后 20 上限会截断列表）
- 不加新命令：打锚 = `scene_checkpoint_save { source: "anchor" }`；删锚 = 已有 `scene_checkpoint_delete`

## 第二步：前端服务与身份层

- `src/core/services/checkpoint.service.ts`：`listCheckpoints(sceneId, limit=50, source?)`
- `src/canvasops/source.ts`：`CheckpointSource` 加 `"anchor"`；`checkpointSourceLabel` 加"锚点"；**`checkpointSourceOf` 严禁映射任何入口到 anchor**（防伪造锚点，注释写明）

## 第三步：host.tsx（中间快照 + 锚点编排 + checkpoint_delete）

文件：`src/canvasops/host.tsx`
- **中间快照**：非编排写动作成功后计数（`writeCount` ref，换场景重置），`n % 20 === 0` 时自动存"AI 中间态"版（失败不阻断回包）；判断逻辑抽纯函数 `shouldTakeMidSnapshot` 放 `src/canvasops/snapshot.ts`（可单测）
- `checkpoint_save` 分支（L761）：`args.pin === true` → source 强制 `"anchor"`（打锚唯一通路）
- `checkpoint_list` 分支：透传 `args.source` 过滤；回包加 `policy: {agent:50, user:20, anchor:30}` 与"误操作恢复流程"文案
- 新增 `checkpoint_delete` 分支：按 id 删检查点，不存在回 `WC_CP_NOT_FOUND`
- **codegen_publish 成功自动打锚**（L579 回包前）：60 秒节流后存 `发布锚点 · {framework}`，回包加 `anchorCheckpointId`

文件：`src/editor/SceneEditor.tsx`
- `handleSave`（L166-174）：显式保存成功后同样节流打锚（"锚点 · 手动保存"）；**1 秒去抖自动保存不打锚**

## 第四步：realCtx.ts + executor.ts（跨视图读取 + writtenViewId）

- `src/canvasops/realCtx.ts` `listComponents`（L337）改签名 `listComponents(viewId?)`：缺省=当前视图 `st().components`；否则读 `s.views` 中该视图的 `v.components`（分叉逻辑同 L452-477 `inspectViews`）
- `src/canvasops/executor.ts`：
  - `OpsCtx.listComponents(viewId?)`（L166），其余 27 个调用点不传参零改动
  - `component_list`（L3496）：可选 `viewId`，存在性校验（不存在回 `WC_CANVAS_NOT_FOUND`）；data 加 `listedViewId` / `listedViewActive`
  - `component_add`（L3673）/`component_update`/`component_remove`（L5130）data 加 `writtenViewId`（helper `activeViewIdOf(ctx)`）

## 第五步：capabilities.ts 契约变更（digest 变更源头）

- `component_list` argsKeys 加 `"viewId"`；`checkpoint_save` 加 `"pin"`；`checkpoint_list` 加 `"source"`
- 新增 `checkpoint_delete`：`orchestrated`、`sideEffect:"write"`、**`destructive:false`**（否则 run_guarded 会给删检查点拍无意义快照）、`planForbidden:true`
- 不用独立 anchor_save/anchor_delete（source 是身份字段不能开放自选；pin 布尔由 host 裁决）
- `npm run gen:api` 重新生成 actions.json/openapi.json/README → `cargo build` 重编 `CANVAS_OPS_CONTRACT_DIGEST`
- `apiSpec.ts` 与 `agent-api/README.md` 加"误操作恢复流程"段（注意 `capabilityRegistry.test.ts` L294 断言 README 不得写死动作总数）

## 第六步：编辑器 UI 历史版本面板（就地升级）

**不另起新面板**：`SceneEditor.tsx` L517-560 已有检查点入口（HistoryIcon + Menu，cpRows/handleCheckpointRestore 已存在），抽成 `src/editor/panels/CheckpointHistoryMenu.tsx` 并升级：
- 头部文案：分池说明（AI 池 50 · 手动池 20 · 锚点池 30）+ "存一版" + "打锚"两按钮
- 锚点行置顶分组 + "锚点" Chip；**仅锚点行有"删除"**（window.confirm 二次确认 → `deleteCheckpoint`）
- "恢复"沿用现有 `handleCheckpointRestore`（恢复前自动存版语义不变）
- 发布成功 / 手动保存后 `refreshCheckpoints`

## 第七步：测试计划

| 改动点 | 测试 |
|---|---|
| 分池 prune | `checkpoint_repo.rs` 内嵌 tests（改写+新增） |
| source 白名单加 anchor | `vocabParity.test.ts` L153-162 |
| component_list viewId / writtenViewId | `executor.test.ts` 新增（fake ctx views()；不存在 viewId → NOT_FOUND） |
| listComponents(viewId) 真链路 | `realRegistryMultiView.test.ts` 新增 |
| 中间快照纯函数 | `snapshot.test.ts` 新增 |
| 契约键注册 / 新动作接住 | `actionArgsParity.test.ts`、`vocabParity.test.ts` L39-95（自动扫描，漏注册必红） |
| 生成契约对齐 | `canvasContract.test.ts`、`generateComponentApi.test.ts`（gen:api 后自绿）、`agentApiSelfDescription.test.ts`、`capabilityRegistry.test.ts` |

## 第八步：验证流程

1. `cd src-tauri && cargo test`（重点 `cargo test checkpoint`）
2. `npx vitest run` 词表/契约相关测试修红
3. `npm run gen:api` → `cargo build` → `cargo test` 全绿
4. `npx vitest run` 全量回归
5. **端到端演练（复现旧事故验证修复）**：
   - `component_list {viewId:其他视图}` 验证盲区消除；`component_add` 验证 `writtenViewId`
   - 连发 25 个写动作 → `checkpoint_list` 见"AI 中间态"版
   - `component_remove {confirm:true}` 记 `_guard.checkpointId` → 再灌 40+ 写动作挤池 → `checkpoint_restore {id:事故前版}` 成功（旧 KEEP=20 下此步必现 WC_CP_NOT_FOUND）
   - `codegen_publish` → `checkpoint_list {source:"anchor"}` 见发布锚点；连发 60 个 agent 写动作后锚点仍在
   - UI：历史菜单打锚/删锚/一键回滚

## 风险与注意

- **向后兼容**：全部 additive envelope（旧回包字段不动，只加 listedViewId/writtenViewId/policy/anchorCheckpointId）
- **存量裁剪**：无迁移，升级后首次 save 会把存量裁到新上限（agent 50 > 旧 20，只多不少）
- **DB 膨胀**：最坏 100 行/场景（快照实际几百 KB），锚点 60s 节流防连发；不做全局上限（注释写明最坏规模）
- **锚点伪造防线**：TS `checkpointSourceOf` 与 Rust 白名单双向管控，外部只能经 `pin:true`（host 裁决）打锚
- 多窗口：计数器为窗口实例内 ref，无跨窗口共享；target 定投语义不变
- migrations 纪律不受影响（SCHEMA_VERSION 保持，纯代码变更）
