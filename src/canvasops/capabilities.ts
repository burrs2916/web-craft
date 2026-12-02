/**
 * Single source of truth for every canvas_ops capability (architecture Phase 2).
 *
 * This module is a LEAF: it imports nothing from the editor, the store, the
 * executor or the Rust side. Everything that used to be spread across
 *   - executor.ts CANVAS_OPS_ACTION_LIST (vocabulary)
 *   - executor.ts PLAN_FORBIDDEN (batch policy)
 *   - host.tsx WRITE_ACTIONS / ORCHESTRATED_ACTIONS (routing policy)
 *   - apiSpec.ts ACTION_META (human metadata)
 *   - actionArgs.ts ACTION_ARGS (argument contracts)
 *   - canvas_ops_tool.rs CANVAS_OPS_ACTIONS / is_read_action (Rust vocabulary)
 * is now derived from this table. The Rust side receives the same table at
 * compile time through agent-api/actions.json -> build.rs -> include!().
 *
 * Vocabulary ORDER is frozen: appending is the only allowed mutation. The
 * Rust and TS vocabularies are compared item-by-item (vocabParity).
 */

export const CAPABILITY_ORDER = [
  "overview",
  "window_list",
  "component_schema",
  "component_list",
  "component_get",
  "layer_tree",
  "component_add",
  "component_update",
  "component_remove",
  "canvas_get",
  "canvas_set",
  "theme_get",
  "theme_set",
  "checkpoint_save",
  "checkpoint_list",
  "checkpoint_restore",
  "view_list",
  "view_add",
  "view_remove",
  "view_switch",
  "view_rename",
  "view_set_path",
  "api_get",
  "api_set",
  "datasource_list",
  "datasource_add",
  "datasource_update",
  "datasource_remove",
  "plan_apply",
  "component_catalog",
  "field_types",
  "event_actions_doc",
  "event_list",
  "event_bind",
  "event_update",
  "event_unbind",
  "scene_list",
  "scene_open",
  "asset_import",
  "action_invoke",
  "layer_add",
  "layer_update",
  "layer_move",
  "layer_remove",
  "component_move_to_layer",
  "component_align",
  "component_style_set",
  "component_bind",
  "component_unbind",
  "preview_snapshot",
  "preview_screenshot",
  // Architecture Phase 3: Rust-native control plane. Appended (never inserted)
  // to keep the two vocabularies item-by-item comparable.
  "capabilities",
  "scene_read",
  "stage_editor",
  "audit_read",
  // Architecture Phase 5: layout as deterministic placement computation.
  "layout_get",
  "layout_set",
  // Architecture Phase 6: self-service visual verification. Appended last so
  // the frozen prefix stays byte-identical for the TS/Rust vocab parity lock.
  "preview_open",
  // Architecture Phase 7: real-time whole-canvas awareness + residue cleanup.
  // An external agent must be able to see every view in full and remove stale
  // ones BEFORE it starts reproducing a reference site. Appended, never
  // inserted, to preserve the frozen prefix.
  "scene_inspect",
  "scene_reset",
  "contract_sync",
  // Architecture Phase 8: full editor self-description + published-end parity
  // auditing. Read-only, additive, and deliberately does NOT touch any
  // renderer, codegen or drag implementation.
  "editor_introspect",
  "parity_audit",
  // Architecture Phase 8 (continuation): component clone. Appended last — never
  // inserted — so the frozen prefix stays byte-identical for the TS/Rust vocab
  // parity lock. Reuses the store's native duplicateComponent (recursive subtree
  // clone + +20/+20 offset + history push), no renderer/codegen/drag touched.
  "component_duplicate",
  // Architecture Phase 8 (continuation 2): native undo/redo. Appended last —
  // never inserted — so the frozen prefix stays byte-identical for the TS/Rust
  // vocab parity lock. Reuses the store's native undo()/redo() (snapshot-level
  // revert of components/layers/canvasConfig), no renderer/codegen/drag touched.
  "editor_undo",
  "editor_redo",
  // Architecture Phase 9 (P0-A): expose the existing reverse pipeline to
  // external agents. Appended last — never inserted — so the frozen prefix
  // stays byte-identical for the TS/Rust vocab parity lock. Both actions are
  // host-orchestrated: the pipeline needs Tauri capture commands and the
  // registry adapters, neither of which belongs in the sync executor.
  "reverse_inspect",
  "reverse_from_dir",
  // 2026-11-10 · 全量打通 · 层 2：结构化写入（整键 patch + 删键 / 字段内路径写入）。
  // Appended last — never inserted — so the frozen prefix stays byte-identical
  // for the TS/Rust vocab parity lock.
  "component_config_set",
  "component_field_set",
  // 2026-11-11 · Agent API 黑盒补齐：字段有效性回读 + 发布/部署出口。
  // Appended last — never inserted — to keep the frozen TS/Rust vocab prefix byte-identical.
  "field_state",
  "site_list",
  "site_deploy_check",
  "deployment_list",
  "site_deploy",
  // 2026-11-11 · Phase 9 P1: deterministic read-back of the published HTML.
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "preview_dom",
  "preview_computed",
  // 2026-11-13 · 反推 Stage 3 显式重映射：对已有作业「不重采、不重问、只重放」。
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "reverse_remap",
  // 2026-11-14 · 轻量窗口改造后补上「草稿落库」的外部 Agent 显式入口。
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "reverse_apply",
  // 2026-11-17 · 组件重挂父级（reparent）：改父 + 坐标换算 + children 双向维护 + 环检测。
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "component_reparent",
  // 2026-11-18 · 第十九轮：视图与画布设计规范暴露 + 推进记忆目录。
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "design_guide",
  "memory_read",
  "memory_write",
  // 2026-11-24 · P0 场景生命周期：让外部 Agent 从零开始（先建场景再装配）。
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "scene_create",
  "scene_rename",
  "scene_delete",
  // 2026-11-24 · P0 响应式断点：安全切换画布操作的写侧默认断点。
  // 不调 store.setActiveBreakpoint（那个会改画布宽度 + 拉回基线 x），
  // 只改 canvasops executor 内部的写侧默认断点，画布基线不变。
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "breakpoint_list",
  "breakpoint_get",
  "breakpoint_switch",
  // 2026-11-24 · P0 画布场景发布闭环（第二段）：把当前 scene 打包成静态产物写磁盘。
  // 复用 generateHTML → write_publish_file（和 preview_open 同一条 codegen 链，零分叉）。
  // 纯 orchestrated：前端编排，不新写任何代码生成逻辑。
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "codegen_publish",
  // 2026-11-24 · P1: 批量移除组件（比 plan_apply 语义更清晰 + 不占批处理额度）。
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "component_batch_remove",
  // 2026-11-24 · P2: 图标库查询（外部 Agent 选 icon 字段值前先查有什么）。
  // Rust native 桥接 list_custom_icons + list_icon_groups（只读，不暴露 upload/delete —— 那两个需要文件二进制或破坏性操作）。
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "icon_list",
  // 2026-11-24 · 高频实用：复制一个现有场景（外部 Agent 经常需要"复制后再改"）。
  // 纯 Rust-native：读 DB → 深拷贝 → 新 id → insert_new。非破坏性。
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "scene_duplicate",
  // 2026-11-27 · 「先定义、再绑定」的事件链接：站点级事件定义 CRUD + 关联查询。
  // 定义属当前网站（SceneDSL.eventDefinitions），绑定属组件实例（EventBinding.definitionId）；
  // 同网站内定义可被多个实例/视图复用，绝不跨网站。
  // Appended last — never inserted — to keep the frozen prefix byte-identical.
  "event_definition_list",
  "event_definition_add",
  "event_definition_update",
  "event_definition_remove",
  "event_definition_refs",
  // 2026-11-28 · 检查点安全机制强化：分池保留（agent 50 / user 20 / anchor 30）+
  // 锚点（pin:true 显式创建）+ 按 id 删除检查点。checkpoint_delete 压轴 ——
  // 检查点删除入口（Appended last — never inserted）。
  "checkpoint_delete",
  // 2026-11-30 · 即时撤销：scene_undo {} 无参数回滚最近一次 AI 写动作，回包
  // 不含 payload —— 危险操作后的即时回滚通路，token 开销 ≈ 一次普通调用。
  "scene_undo",
] as const;

export type CapabilityName = (typeof CAPABILITY_ORDER)[number];
export type ActionSideEffect = "read" | "write" | "none";
/** Who actually answers this action; drives host/agent-api routing. */
export type CapabilityExecutor = "frontend" | "rust" | "orchestrated";

export interface Capability {
  name: CapabilityName;
  /** Business group used to organise the external handbook. */
  category: string;
  /** What the action does; shipped as the MCP tool description. */
  purpose: string;
  sideEffect: ActionSideEffect;
  planForbidden: boolean;
  /** Mutates the scene; host must checkpoint before running it. */
  sceneWrite: boolean;
  /** Destructive (cascade delete / overwrite); guardrails apply. */
  destructive: boolean;
  /** Requires an explicit confirm:true from an external agent. */
  confirmRequired: boolean;
  executor: CapabilityExecutor;
  /** Every argument key the runtime gate consumes. */
  argsKeys: string[];
  /** Missing one of these is rejected by the runtime gate. */
  argsRequired: string[];
  example?: Record<string, unknown>;
}

export const CAPABILITY_REGISTRY: readonly Capability[] = [
  {
    name: "overview", category: "会话/概览",
    purpose: "返回当前编辑会话的概览（组件数、视图、主题、画布尺寸等），供智能体先掌握全局。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "window_list", category: "会话/概览",
    purpose: "列出当前可操控的窗口（由 Rust 侧应答，前端不处理）。",
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "component_schema", category: "组件查询",
    purpose: "读取某个组件类型的完整属性 schema（configSchema 全量），外部智能体据此确定该组件可配置的键集。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["type"], argsRequired: ["type"],
  },
  {
    name: "component_list", category: "组件查询",
    purpose: "列出组件（type / id / name / layerId / transform 摘要）。detail=true 附带 config、binding、responsiveOverrides 与当前断点 computedTransform；detail='breakpoints' 额外展开多断点 override 摘要与断点上下文。可选 viewId 指定目标视图（缺省为当前活动视图），回包 listedViewId / listedViewActive 回显实际所列视图。写动作始终作用于当前活动视图，不支持跨视图写入。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["detail", "includeConfig", "layerId", "limit", "offset", "type", "viewId"], argsRequired: [],
  },
  {
    name: "component_get", category: "组件查询",
    purpose: "读取某个组件的完整实例（config + transform + style + 绑定）。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["id"], argsRequired: ["id"],
  },
  {
    name: "layer_tree", category: "视图结构",
    purpose: "读取图层树（含分组、可见/锁定/不透明度/背景），外部智能体据此理解画布层次。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["includeComponents", "layerId"], argsRequired: [],
  },
  {
    name: "component_add", category: "组件写",
    purpose: "在画布上新增一个组件（按类型取 defaultConfig 初始化）。坐标为画布**绝对定位**（transform.x/y）；layerId 缺省归入默认图层，传入不存在的图层 id 会被拒收，不会静默改派；挂载至容器经 parentId（子件坐标换算为相对父件）。认证组件组（ccat_auth）整组声明了 backendRequirement，在 siteMode=static 站拒收（错误码 WC_SITE_MODE_COMPONENT_BLOCKED）：改判 dynamic（api_set 配 baseUrl）或换纯前端组件。form-container 不受限（收集/校验/GET 跳转纯前端），仅静态站的写提交在产物端降级为告警",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["config", "layerId", "name", "parentId", "transform", "type"], argsRequired: ["type"],
    example: {"type": "text", "name": "标题文本", "transform": {"x": 120, "y": 80}},
  },
  {
    name: "component_update", category: "组件写",
    purpose: "修改组件：config（经键闸门过滤）、transform（含 scale）、responsiveOverrides（断点 transform 覆盖，tablet/mobile）、breakpoint（本次 transform 写入的基准断点 desktop|tablet|mobile；省略 = 跟随编辑器当前断点，与 responsiveOverrides 不能同时给）、name、visible、locked 等。组件自身或任一祖先（所属图层 / 父组件）被锁定即拒绝写。parentId 本动作不受理：传入会被记名拒绝，不会静默忽略；父子关系变更经 component_reparent {id, parentId}（自动坐标换算），图层归属调整经 component_move_to_layer。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["breakpoint", "config", "id", "locked", "name", "parentId", "responsiveOverrides", "transform", "visible", "zIndex"], argsRequired: ["id"],
    example: {"id": "comp_xxx", "config": {"content": "新文案"}, "transform": {"width": 320, "scale": {"x": 1, "y": 1}}, "breakpoint": "desktop"},
  },
  {
    name: "component_remove", category: "组件写",
    purpose: "删除一个组件；锁定组件拒绝删除。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["confirm", "id"], argsRequired: ["id"],
  },
  {
    name: "canvas_get", category: "画布/主题",
    purpose: "布局前第一动作。读取画布完整契约：当前 canvasConfig + 全部字段语义 + canvas_set 的 JSON Schema + 四类背景设置配方 + 编辑区/预览/发布的宽高口径与已知冲突。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "canvas_set", category: "画布/主题",
    purpose: "增量设置当前视图的画布：width/height 设计稿尺寸、minHeight、background(solid/gradient/image/video，各类型配方见 canvas_get.backgroundGuide)、padding、fontFamily、maxWidth、metadata、fitMode(contain/width-fill)。画布属于视图、逐视图设置；width 是全站统一基准（主视口 1440，改宽 = 全站重排，**组件装配前定稿**），height 按内容自适应。只写要改的键；未知键与越界值逐名拒收在 droppedKeys，回包 canvasConfig 为落库真值。完整字段见 actions.json 的 argsSchema.properties.canvas。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["canvas"], argsRequired: [],
  },
  {
    name: "theme_get", category: "画布/主题",
    purpose: "读取当前主题。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "theme_set", category: "画布/主题",
    purpose: "切换主题（light / dark 等）。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["theme"], argsRequired: [],
  },
  {
    name: "checkpoint_save", category: "检查点",
    purpose: "保存检查点（host 编排写库）。pin=true 创建锚点：进入 anchor 池（独立保留额度 30，不受其他池裁剪影响）；发布成功与用户显式保存时系统自动创建锚点。快照纪律：写前快照由系统强制创建，调用方不得跳过；评估后续操作风险较高时，应在操作前显式创建锚点。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["label", "pin"], argsRequired: [],
  },
  {
    name: "checkpoint_list", category: "检查点",
    purpose: "列出检查点元数据（不含 payload）。可选 source 过滤（agent / user / anchor）；回包 policy 描述分池保留额度（agent 50 / user 20 / anchor 30），场景绑定工作目录时附带 snapshotDir。恢复流程：撤销最近写动作用 scene_undo；恢复指定版本用 checkpoint_restore。",
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["limit", "source"], argsRequired: [],
  },
  {
    name: "checkpoint_restore", category: "检查点",
    purpose: "恢复某个检查点（写 DB）。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "orchestrated",
    argsKeys: ["confirm", "id"], argsRequired: ["id"],
  },
  {
    name: "view_list", category: "视图",
    purpose: "列出站点下的所有视图（页面）。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "view_add", category: "视图",
    purpose: "新增一个视图（页面），站点地图新增一页；创建会清空 undo 栈，变更前建议先 checkpoint_save。创建后先 view_switch 切至该视图，再 canvas_set 设定画布，随后装配组件",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["name"], argsRequired: ["name"],
  },
  {
    name: "view_remove", category: "视图",
    purpose: "删除一个视图。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["confirm", "viewId"], argsRequired: ["viewId"],
  },
  {
    name: "view_switch", category: "视图",
    purpose: "切换当前正在编辑的视图。component_* / layer_* / canvas_* 的作用域均为**当前活动视图**：修改其它视图前必须先切换，否则写入会落在当前视图上，形成难以察觉的误改。切换会清空 undo 栈，变更前建议先 checkpoint_save",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["viewId"], argsRequired: ["viewId"],
  },
  {
    name: "view_rename", category: "视图",
    purpose: "重命名一个视图。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["name", "viewId"], argsRequired: ["name", "viewId"],
  },
  {
    name: "view_set_path", category: "视图",
    purpose: "设置视图的路由路径。path 与其它视图重复时默认拒绝（产物文件名会互相覆盖），确需复用时带 confirm:true 强制写入。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["confirm", "path", "viewId"], argsRequired: ["path", "viewId"],
  },
  {
    name: "api_get", category: "接口/数据源",
    purpose: "读取全局接口配置（baseUrl / authEnabled / defaultHeaders / timeout / siteMode / loadingFeedback / cacheTtl / credentials）。该配置在三层分离架构中是 L1 传输层 http.ts 的运行时输入——发布产物会生成 window.__WC_API_BASE / __WC_AUTH_ENABLED / __WC_TOKEN_* / __WC_CACHE_TTL / __WC_CREDENTIALS 全局注入脚本，http.ts 启动时读取这些值。另回 effectiveSiteMode（static/dynamic）与 siteModeSource（explicit/inferred）：siteMode=auto 时按场景内容自动判定，纯静态站点 baseUrl 可留空。Rust 原生（直读 SQLite），无需编辑器窗口；sceneId 必填，用 scene_read detail=list 获取。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["sceneId"], argsRequired: ["sceneId"],
  },
  {
    name: "api_set", category: "接口/数据源",
    purpose: "设置全局接口配置（baseUrl / authEnabled / defaultHeaders / timeout / siteMode / loadingFeedback / cacheTtl / credentials）。cacheTtl=响应缓存 TTL 秒数（0=不缓存，仅 GET 生效，双端同语义内存缓存）；credentials=凭证模式 omit/same-origin/include（跨域第三方 API 用 cookie 会话时选 include）。Rust 原生（直写 SQLite 并刷新磁盘投影），无需编辑器窗口；sceneId 必填。写后广播事件，编辑器若开着该场景会自动重载 apiConfig。新值将在下次 preview_open / codegen_publish 时下发到 L1 http.ts 的 window.__WC_* 全局注入脚本。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["api", "sceneId"], argsRequired: ["api", "sceneId"],
  },
  {
    name: "datasource_list", category: "接口/数据源",
    purpose: "列出数据源（静态/接口/WebSocket/数据库）。每个 api 数据源的 apiUrl / apiPath / apiMethod 会自动纳入三层分离 L2 层 src/api/index.* 的业务 API 生成（按 path 首段分组为 MetricsApi / ChartApi 等）。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "datasource_add", category: "接口/数据源",
    purpose: "新增一个数据源。dataMode 选 api 时必须提供 apiUrl 或 apiPath（二选一），可选 apiMethod（默认 GET）/apiHeaders/apiBody/apiDataPath/apiInterval/authEnabled/responseMapping。responseMapping 是响应字段映射 [{sourcePath:\"响应路径\",targetKey:\"组件字段名\"}]：第三方返回字段名与组件约定不一致时做别名对齐（仅追加别名，不删除原始键），绑定组件两端自动生效。新增后自动纳入 L2 src/api/index.* 的业务 API 扫描，无需手动声明。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["dataSource", "name"], argsRequired: ["name"],
  },
  {
    name: "datasource_update", category: "接口/数据源",
    purpose: "修改一个数据源。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["dataSource", "id"], argsRequired: ["id"],
  },
  {
    name: "datasource_remove", category: "接口/数据源",
    purpose: "删除一个数据源。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["confirm", "id"], argsRequired: ["id"],
  },
  {
    name: "plan_apply", category: "计划",
    purpose: "原子地批量应用一组动作（单批上限 500）；用于将单个页面的多步装配一次性提交，便于回读复核。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["atomic", "confirm", "ops"], argsRequired: ["ops"],
  },
  {
    name: "component_catalog", category: "组件查询",
    purpose: "轻量组件目录（一行一组件：类型/中文名/分类/默认尺寸/可写键分档），供装配前选型。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["categories", "category", "fields", "fieldsIncluded", "limit", "offset", "query"], argsRequired: [],
  },
  {
    name: "field_types", category: "组件查询",
    purpose: "返回所有字段类型的档位说明（标量/JSON/结构化/运行时/动作/标识符），即本说明书的「字段类型说明」段。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["kind"], argsRequired: [],
  },
  {
    name: "event_actions_doc", category: "事件",
    purpose: "返回事件系统文档：系统内置动作（targetAction 词表）、组件动作词表（componentActions，只对特定组件类型成立，如 openModal 只对 content-modal）、组件动作参数的实例级候选值（componentActionTargets，按当前场景每个组件实例的 config 现算 modalId/drawerId/tabId 可选值，避免外部 Agent 凭空推断 id）、完整动作词表（allActions，供动作序列 binding.actions[] 使用）、源事件按「触发源 × 组件类型」的完整矩阵（sourceEventsByTriggerSource）、哪些组件类型带特有事件（componentTypeExtras）、绑定字段含义。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["componentType"], argsRequired: [],
  },
  {
    name: "event_list", category: "事件",
    purpose: "列出当前所有事件绑定。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "event_bind", category: "事件",
    purpose: "绑定一个事件到动作（支持动作序列、节流/防抖、触发源扩展：交互/数据/阈值/定时/状态）。两种写法：① 内联绑定，直接给 sourceComponentId/sourceEvent/targetAction/targetComponentId；② 先定义、再绑定 —— 传 definitionId + sourceComponentId，其余触发/动作字段从该网站的事件定义继承（定义由 event_definition_add 创建，绑定显式字段优先）。argsRequired 里的四项是**最终绑定必须齐备**的字段（可由定义提供），并非要求调用方逐项手写。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["actions", "binding", "condition", "definitionId", "params", "sourceComponentId", "sourceEvent", "targetAction", "targetComponentId", "triggerSource"], argsRequired: ["sourceComponentId", "sourceEvent", "targetAction", "targetComponentId"],
  },
  {
    name: "event_update", category: "事件",
    purpose: "修改一条事件绑定。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["binding", "id"], argsRequired: ["id"],
  },
  {
    name: "event_unbind", category: "事件",
    purpose: "解除一条事件绑定。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["confirm", "id"], argsRequired: ["id"],
  },
  {
    name: "scene_list", category: "场景",
    purpose: "列出站点下的场景（项目快照）。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "scene_open", category: "场景",
    purpose: "打开一个场景到编辑器。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["sceneId"], argsRequired: ["sceneId"],
  },
  {
    name: "asset_import", category: "资源",
    purpose: "把素材导入站点媒体库（图片/媒体等）。两种来源至少提供一种：paths = 本机绝对路径数组（≤50，来自目标项目目录的真实文件，不得虚构）；urls = 远程素材地址数组（http/https，公网地址，内网/环回/云元数据地址会被安全拦截）。siteId = 目标站点（缺省取当前场景的 metadata.boundSiteId，未绑定站点时报 WC_CANVAS_NO_SITE）。导入后返回 assetId + storage_path，应将组件的图片字段指向 storage_path。（注：kind / source 是旧契约中从未实现的键，当前动作不受理。）",
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["paths", "siteId", "urls"], argsRequired: [],
  },
  {
    name: "action_invoke", category: "运行期",
    purpose: "运行期直调组件动作（如 show/hide/play），由事件引擎按事件触发同一条动作链执行；不进入批处理，不产生场景写入副作用。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["action", "componentId", "params"], argsRequired: ["action", "componentId"],
  },
  {
    name: "layer_add", category: "图层写",
    purpose: "新增一个图层或分组。图层只管理组件的层级（z 序）/可见/锁定/分组，**不决定组件坐标**——坐标为画布绝对定位，坐标修改经 component_update.transform。按区块建层（导航层/内容层/页脚层），不应逐组件建层",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["color", "kind", "name", "order", "parentId"], argsRequired: ["name"],
  },
  {
    name: "layer_update", category: "图层写",
    purpose: "修改图层属性（名称/可见/锁定/不透明度/颜色/背景）。作用于**当前视图**的图层；这些属性影响其下所有组件的呈现，不改组件的 config 与坐标",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["color", "layerId", "locked", "name", "opacity", "order", "visible"], argsRequired: ["layerId"],
  },
  {
    name: "layer_move", category: "图层写",
    purpose: "调整图层顺序（order）。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["layerId", "order", "parentId"], argsRequired: ["layerId", "order"],
  },
  {
    name: "layer_remove", category: "图层写",
    purpose: "删除图层（连带删除其下组件，破坏性动作，禁止批处理）。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["confirm", "layerId"], argsRequired: ["layerId"],
  },
  {
    name: "component_move_to_layer", category: "组件写",
    purpose: "把一个组件移动到另一个图层。**只改归属**（层级/可见/锁定随新图层），不改几何坐标、不改父子关系——坐标修改经 component_update.transform，父子关系变更经 component_reparent",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["componentId", "componentIds", "layerId"], argsRequired: ["layerId"],
  },
  {
    name: "component_align", category: "组件写",
    purpose: "批量几何操作：等宽 / 等间距 / 一排对齐（最多 100 个）。breakpoint 指定本次对齐的基准断点（desktop|tablet|mobile）：tablet/mobile 时按该断点的有效几何（基线 + 覆盖）算目标并写进该断点覆盖，桌面坐标不动；省略 = 跟随编辑器当前断点。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["align", "breakpoint", "componentIds", "distribute", "equalSize", "gap", "sizeRef"], argsRequired: ["componentIds"],
  },
  {
    name: "component_style_set", category: "组件写",
    purpose: "设置组件级样式（覆盖 config 之外的件级 style 层）。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["bp", "breakpoint", "id", "style"], argsRequired: ["id", "style"],
  },
  {
    name: "component_bind", category: "组件写",
    purpose: "建立组件数据绑定（值/样式/可见性/动作 四种绑定类型）。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["binding", "bindingId", "id"], argsRequired: ["binding", "id"],
  },
  {
    name: "component_unbind", category: "组件写",
    purpose: "解除组件的数据绑定（写入与解绑须分开调用，避免残留无法移除的绑定）。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["bindingId", "confirm", "id", "targetProperty", "type"], argsRequired: ["id"],
  },
  {
    name: "preview_snapshot", category: "视觉回读",
    purpose: "结构化画布快照（组件树 + 几何 + 关键样式），供智能体核对已装配的结构；只读、无副作用。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "preview_screenshot", category: "视觉回读",
    purpose: "像素级截图（供视觉模型消费）。target 可置于 args.target / args.windowLabel 或请求体顶层 target；省略时自动选择 preview-*/live-* 窗口。无法捕获像素时返回结构化快照，并显式携带 fallback:true、captureError 与 howToFix，不以成功状态伪装。只读、无副作用。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["target", "windowLabel"], argsRequired: [],
  },
  {
    name: "capabilities", category: "会话/概览",
    purpose: "返回完整能力注册表：每个动作的用途、分组、应答方、副作用、护栏等级与逐键入参 schema，供外部 Agent 自描述。",
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "scene_read", category: "会话/概览",
    purpose: "无需编辑器窗口，直接从持久化真源读场景列表；指定 sceneId 与 detail=full 可读到视图/组件/图层/事件/API/数据源全貌。",
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["detail", "sceneId"], argsRequired: [],
  },
  {
    name: "stage_editor", category: "会话/控制",
    purpose: "在主窗口的网站编辑器中自助打开指定场景（不依赖既有 CanvasOpsHost，补足 scene_open 的前置依赖）；回包 ack 表示受理，随后用 overview 确认 host 就绪。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["sceneId"], argsRequired: ["sceneId"],
  },

  {
    name: "audit_read", category: "会话/概览",
    purpose: "读取破坏性动作的审计日志（时间、来源、动作、确认状态、自动快照 ID、执行结果），用于事后追溯与恢复回退。",
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["limit"], argsRequired: [],
  },

  {
    name: "layout_get", category: "布局",
    purpose: "读取容器的布局规格与全部子件几何（容器尺寸、子件 transform、锁定状态），供调整布局前掌握现状。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["id"], argsRequired: ["id"],
  },
  {
    name: "layout_set", category: "布局",
    purpose: "给容器设置布局并自动重排子件：grid/row/column/stack 四种模式，支持列数、间距、行距、内边距、对齐、强制项宽高。布局是确定性坐标计算（规格存 config，子件 transform 真正改写），编辑器与发布产物两端同形；锁定子件会跳过并如实上报；排布超出容器时 warnings 会给出溢出量与修正建议。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["apply", "id", "layout"], argsRequired: ["id", "layout"],
  },

  {
    name: "preview_open", category: "视觉回读",
    purpose: "自助生成站点预览产物并打开 preview-* 窗口（Rust 原生调度 + 前端 codegen），回包给出 windowLabel 与 previewUrl；随后 preview_screenshot 才能捕获发布产物的真实像素。省略 sceneId 则使用当前活动场景。模板在新建网站时一次性锁定（react/vue/angular/svelte 四选一；static-html 仅存量兼容），产物目录 = {workDir}/{英文工程名}/（工程名取 metadata.projectSlug → 场景名归一化，目录名不含模板名；历史布局的 {workDir}/{framework}/ 目录会在生成前自动改名迁移），只写本次生成对应的那一个产物目录，不得修改其余目录。framework 参数只在场景未锁定模板（存量老场景）时作为首次选择生效；与锁定模板不一致会被 WC_PREVIEW_FRAMEWORK_LOCKED 拒收，省略即按锁定模板生成，无需读取标记来选择模板。回包的 activeFramework 是本次生成实际采用的模板（= 锁定模板），仅作产物核对。force=true 是测试态专用：切换到 foreign 目录（非空、无 manifest 的历史模板目录）默认被 WC_FOREIGN_DIR 写保护拒绝，显式 force=true 才强制清空该目录再生成；默认 false 守护写保护，编辑器手动预览从不携带 force。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["framework", "sceneId", "viewId", "force"], argsRequired: [],
  },

  {
    name: "scene_inspect", category: "全景回读",
    purpose: "实时读取编辑器内存态的整站全貌（不是 SQLite 持久化快照）：所有视图 + 每视图全部组件全字段（config/style/bindings/几何/层级/锁定）+ 图层 + 事件绑定 + 画布配置，以及全局主题/API/数据源；回包带稳定 digest 供清理前后比对；附带 viewIntegrity 视图完整性校验（反推指纹与所在视图对账，检测多页内容并入单一视图、同一组件重复充当多页内容的问题，异常时给出 view_add + component_reparent 修正指引）。用于复刻前盘点残留。省略 detail 默认 full；detail=ids 只回 id 清单。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["detail"], argsRequired: [],
  },
  {
    name: "scene_reset", category: "原子清理",
    purpose: "一次调用清掉与参考项目不符的残留视图/画布/组件：keepViewIds 指定要保留的视图，其余视图连同组件、图层、事件一起删除；不传 keepViewIds 则新建一个空白视图并删除全部旧视图（从零复刻）。clearKeptComponents=true 连保留视图内的组件也清空；clearGlobals=true 清主题与数据源。破坏性动作：外部调用必须带 confirm=true，执行前自动快照并写审计。回包带 before/after 全貌摘要。时机语义按装配路径定死：路径②（旧场景手工搭建）必须先 reset 再实施（先清理后装配）——残留旧视图会进 preview.html 的 hash 合并页污染像素对照；路径①（reverse_apply 落库成场景：按绑定目录原地更新或新建）在装配后清残留（先 overview 核对再决定）。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["keepViewIds", "clearKeptComponents", "clearGlobals", "newViewName", "confirm"], argsRequired: [],
  },
  {
    name: "contract_sync", category: "契约自助",
    purpose: "把当前二进制内嵌的最新 Agent API 契约（actions.json / openapi.json / README.md）写入工作目录的 agent-api/ 子目录，解决外部客户端读到旧版契约的问题；同时从 SQLite 现读重建 project.json（项目目录上下文：workDir / referenceDir 参考网站只读源 / site / scenes / sceneFile / contractDir 的完整绝对路径，外部 Agent 据此定位项目，无需猜测路径）。省略 dir 时从已绑定场景的 localWorkDir 自动推断；回包带刷新前后动作数比对、stale 判定与 projectContextWritten。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["dir", "sceneId"], argsRequired: [],
  },

  {
    name: "editor_introspect", category: "全景回读",
    purpose: "运行时获取编辑器的全量元数据：169 个组件的全量定义（configSchema 全字段含分组/选项/取值范围、capabilities 含 draggable、events、actions、defaultChildren、requiresInteraction、dataSchema）、49 种属性字段类型、完整事件与内置动作词表（含参数 schema）、链接/跳转类型与 data-* 委托属性、编辑器 UI 功能↔API 动作覆盖矩阵（如实标注缺口）、发布端交互模块与 20 份两端同形契约测试清单。detail 可分级取 overview/components/fields/events/links/coverage/parity/full，避免单次响应超出上下文容量；components 支持 type 或 category 过滤。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["detail", "type", "category", "limit", "offset"], argsRequired: [],
  },
  {
    name: "parity_audit", category: "两端一致性",
    purpose: "对当前场景逐组件审计「编辑区 ↔ 预览/发布产物」交互一致性：requiresInteraction 交互保活、capabilities.draggable 拖动能力、组件事件/动作、事件绑定引用的内置动作、菜单/树节点链接类型，再与发布端交互模块清单和 parity 契约测试比对，输出 covered / unverified / gaps 与逐件明细。只读，不改任何渲染或拖动实现。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["viewId", "detail"], argsRequired: [],
  },

  {
    name: "component_duplicate", category: "组件写",
    purpose: "克隆一个组件（含其全部子组件子树），自动 +20/+20 偏移并落撤销栈，与编辑器右键「复制」完全同形。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["id"], argsRequired: ["id"],
    example: {"id": "comp_xxx"},
  },

  {
    name: "editor_undo", category: "历史/撤销",
    purpose: "撤销上一步编辑（组件/图层/画布配置的快照级回退），与编辑器 Ctrl+Z 完全同形。每步写动作已自动入撤销栈，故外部 Agent 连续改动后可单步回退（比 checkpoint_save/restore 的整快照回退更细粒度）。栈底时 no-op，如实回 canUndo:false。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "editor_redo", category: "历史/撤销",
    purpose: "重做被撤销的一步，与编辑器 Ctrl+Y 完全同形。栈顶（无后续可重做）时 no-op，如实回 canRedo:false。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },

  {
    name: "reverse_inspect", category: "反推/侦察",
    purpose: "只读反推侦察：探测本地参考项目目录（框架/包管理器/HTML 入口/静态产物候选）、列出已有反推作业；传入 jobId 时把该作业的 site.ir.json / scene.draft.json / report.md / fidelity.json 解析成外部 Agent 可直接消费的事实——页面清单与 SEO、viewPlan 视图规划建议草案（name/id/path/source/status，仅转述源站事实、不作推断）、每视图背景与 fitMode、全站链接目标、图片/logo 资源、主题色、未识别项。fidelity 是结构化保真度账本（needsReview 逐条带 view/code/severity/raw + needsReviewByCode + droppedKeys + styleless + ruleVersion），不依赖 detail 就顶层回传；ruleStale 判定作业是否旧规则产物（版本不符或 report 含废弃文案），stale=true 时按 howToRefresh 先 reverse_remap {jobId, forceRuleRemap:true}。detail:'full' 附产物原文（IR 里 block.provenance.sourceRect 是布局实测坐标的唯一真源）。绝不改动当前场景与数据库。",
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["referenceDir", "jobId", "detail"], argsRequired: [],
    example: { referenceDir: "/abs/path/to/reference-site" },
  },
  {
    name: "reverse_from_dir", category: "反推/执行",
    purpose: "从本地参考项目目录触发反推，按五步流程分步执行：① 动态取绑定（referenceDir = project.json 的绑定参考项目，只读源）→ ② 采集（起 loopback 静态服务 + 隐藏窗口按视口采 DOM/样式；页级完成判定只认主视口 1440，次视口尽力采集）→ ③ 主视口对账补采 + 统一画布（各视图画布宽全站统一 = 1440，高度按各视图内容自适应；缺主视口的页补采、仍失败则占位承接）→ ④ 确定性管线（buildSiteIr → roleRules → materialize：视图清单/视图间链接关联/主题/图片全从源站事实推导）→ ⑤ 落盘回包（jobId、产物清单、IR 摘要、SceneDSL 草稿摘要、report.md 与结构化 fidelity.json：needsReview 逐条 + ruleVersion）。产物只落反推作业目录，绝不自动创建场景或写入编辑器（DB WRITE RULE）。装配草稿二选一：reverse_apply {jobId} 落库为可编辑场景（推荐），或全程使用 canvas_ops 按源码事实直接构建站点；plan_apply 不是反推草稿的装配入口。旧作业先用 reverse_remap {jobId, forceRuleRemap:true} 按当前规则重放，再读新 fidelity.json。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["referenceDir", "entry", "viewports", "waitSecs", "jobId"], argsRequired: ["referenceDir"],
    example: { referenceDir: "/abs/path/to/reference-site", waitSecs: 90 },
  },
  // 2026-11-10 · 全量打通 · 层 2：结构化写入。追加在末尾（never inserted）——
  // CAPABILITY_REGISTRY 的顺序必须与 CAPABILITY_ORDER 逐项一致（Rust 编译期词表按此序生成）。
  {
    name: "component_config_set", category: "组件写",
    purpose: "按 config 键整批写：{id, patch:{键:值}}。值为 null 表示**删除该键**（此前 config 侧仅支持新增/修改，无法删除）。键白名单与 component_update 一致（注册表可写键表，含复合字段配对键与接口映射键）；越界键丢弃并记名。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["id", "patch"], argsRequired: ["id", "patch"],
    example: {"id": "comp_xxx", "patch": {"brandText": "ACME", "apiUrl": null}},
  },
  {
    name: "component_field_set", category: "组件写",
    purpose: "结构化字段的**字段内路径写入**：{id, field, path, value}，如把导航栏第 2 个菜单项的链接改成站内页面 → {field:\"menuItems\", path:\"1.href\", value:\"view_xxx\"}。读-改-写全程与属性面板共用同一实现（菜单项用 parseMenuItems/serializeMenuItems，树数据用树编辑器的三种写回形态），写入结果的存储形态与用户在面板中修改的结果完全一致。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["field", "id", "path", "value"], argsRequired: ["id", "field", "path"],
    example: {"id": "comp_xxx", "field": "menuItems", "path": "1.href", "value": "view_about"},
  },
  {
    name: "field_state", category: "组件查询",
    purpose: "只读回读「字段有效性」：用注册表真实的 hidden 条件对指定组件（或指定 type+config）求值，返回当前 config 下哪些字段真正有效、哪些被显隐条件屏蔽、每个被屏蔽字段依赖哪些开关键。函数体不导出，只导出求值结果，零源码泄漏。消除静态契约剥离 hidden 条件后「写入键返回 ok:true 但预览不变」的盲区。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["id", "type", "config"], argsRequired: [],
    example: {"type": "navbar-horizontal"},
  },
  {
    name: "site_list", category: "站点/部署",
    purpose: "只读列出已配置的可部署站点（id / 名称 / 域名 / 绑定场景 / 上次部署时间），供外部 Agent 在发布前确定 siteId，无需猜测。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "site_deploy_check", category: "站点/部署",
    purpose: "只读部署前就绪检查：结构化返回阻断项（未绑定服务器 / 产物缺失 / 配置不全等），外部 Agent 据此判断能否发布，不会盲目触发部署。注意：它只检查 dist 是否存在，**不校验 dist 是否过期于场景改动**——场景刚修改时 dist 可能已陈旧，部署不会重建产物，需先经编辑器发布/预览刷新产物。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["siteId"], argsRequired: ["siteId"],
  },
  {
    name: "deployment_list", category: "站点/部署",
    purpose: "只读列出指定站点的部署历史（状态 / 时间 / 触发来源），供外部 Agent 验证自己发起的部署是否成功。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["siteId"], argsRequired: ["siteId"],
  },
  {
    name: "site_deploy", category: "站点/部署",
    purpose: "执行站点部署：把本地现成的产物 dist/（{workDir}/{英文工程名}/dist/，历史布局 {workDir}/{framework}/dist/ 同样兼容）上传到远端（蓝绿切换 + Nginx）。⚠️ 本动作**不重新构建产物**——场景改动后必须先用编辑器发布/预览（preview_open 会刷新根目录产物）并完成构建，dist 才与场景一致；直接部署会把旧 dist 发上线（2026-11-21 实测确认）。破坏性动作：必须带 args.confirm=true，执行前自动存检查点并写 audit.jsonl；强烈建议先调用 site_deploy_check 确认 dist 存在且为最新。不写场景内容（sceneWrite=false）。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "orchestrated",
    argsKeys: ["siteId", "confirm"], argsRequired: ["siteId"],
  },
  {
    name: "preview_dom", category: "视觉回读",
    purpose: "只读回读发布产物 HTML 的 DOM 结构：与 previewScene 走同一条 codegen 链生成（不写盘、不开窗口），返回 htmlDigest/htmlBytes/元素总数/style 与 script 块数，以及按 selector 匹配的元素（tag/id/class/文本/inline style/属性）。method=static-html，不代表运行时实时 DOM；用 htmlDigest 可比对配置修改前后产物是否实际变化。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["selector", "maxNodes", "framework"], argsRequired: [],
  },
  {
    name: "preview_computed", category: "视觉回读",
    purpose: "只读回读发布产物 HTML 的样式真值：按 selector + keys 返回 inline style、命中的 <style> 规则、注入变量与逐属性解析值（未命中返回 null，不做推断）。method=static-html-cascade，不是 window.getComputedStyle，不反映加载后 JS 动态改写的样式；适用于「修改 menuColor 后产物 color 是否变化」这类确定性问题；真实像素渲染请用 preview_screenshot。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["selector", "keys", "framework"], argsRequired: [],
  },
  {
    name: "reverse_remap", category: "反推/重放",
    purpose: "对**已有反推作业**重跑确定性管线，不重采、不重问、不落库：{jobId, forceRuleRemap?}。默认 forceRuleRemap=true —— 忽略磁盘上陈旧的 blocks.map.json，用当前规则版 Mapper 重新生成 Stage 3 提案并重放闸门与物化，用于 Mapper/采集内核升级后使旧作业获得新规则修复；显式传 false 则仅按磁盘现有提案重放（等价 regen）。规则档映射会覆盖落盘，LLM 作者档（source=llm/mixed）绝不回写、仅内存生效。回包含 pipeline 判读事实（pages/views/accepted/degraded/ruleRemapApplied/usedDiskBlocksMap/artifactsWritten）、IR 与草稿摘要、report.md 原文与重放后的结构化 fidelity.json（新 ruleVersion，可再给 reverse_inspect 核对 ruleStale 已消除）。产物只落 {workDir}/.webcraft/reverse/<jobId>/，绝不改当前场景与数据库（DB WRITE RULE）；作业未采齐页面会明确报错而不是静默产空草稿。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["jobId", "forceRuleRemap"], argsRequired: ["jobId"],
    example: { jobId: "agent-reverse-1000", forceRuleRemap: true },
  },
  {
    name: "reverse_apply", category: "反推/落库",
    purpose: "把**已有反推作业**的 scene.draft.json 显式落库（DB WRITE）：{jobId, name?, createNew?}。落库语义按绑定目录分流（2026-11-20 冗余卡片治理）：默认 createNew 缺省 = 按 metadata.localWorkDir 匹配现有场景——唯一命中则**原地更新该网站**（保留 id/name/绑定/发布状态/分类标签，替换 views/组件/主题/画布等内容字段，审计链刷新为本次导入），**绝不新建卡片**；多命中回 WC_REVERSE_IMPORT_AMBIGUOUS 拒绝（先在「我的网站」清理重复卡片）；零命中回 WC_REVERSE_IMPORT_NO_TARGET 拒绝——目录没有已绑定的网站卡，落库无目标，默认语义绝不新建。只有用户明确要求新建网站时才显式传 createNew:true（唯一的新建通道：新建场景继承当前活动场景的 boundSiteId / localWorkDir 并设为活动场景；目录已被其它场景占用时会被 WC_SCENE_WORKDIR_TAKEN 拒绝——一目录一活场景）。复用向导同一条 parseSceneDraftJson → prepareImportedScene 落库通道，落库前全量普查组件类型（未知 type 原地降级 container + importNotes 留痕）。产物缺失、草稿缺 views、落库抛错一律回 ok:false + howToContinue，绝不将空草稿包装为成功响应。调用本动作即视为用户已授权本次落库；reverse_from_dir / reverse_remap 仍只产磁盘草稿、绝不自动建场景。落库后用 scene_list 看 id、scene_open 切过去、overview 核对装配。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["jobId", "name", "createNew"], argsRequired: ["jobId"],
    example: { jobId: "agent-reverse-1000" },
  },
  {
    name: "component_reparent", category: "组件写",
    purpose: "改组件的父容器（重挂父级）：parentId 给容器组件 id 时将组件挂载至该容器，给 null/空串移回画布根级。坐标自动换算（保持视觉位置不变：按祖先链原点累加差值改写 x/y），layerId 自动继承新父所在层，新旧父的 children 登记双向维护。环检测：新父不能是组件自己或它的子孙（记名拒绝）。父组件须是 nestable=true 的容器（container/grid/columns/tabs/form-container/auth-guard/card），挂载至非容器父级时仅编辑区可见、发布产物不渲染（返回警告）。tablet/mobile 断点覆盖不自动换算（返回警告提示需重新调整）。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["id", "parentId"], argsRequired: ["id", "parentId"],
    example: {"id": "comp_btn", "parentId": "comp_card_1"},
  },
  // 2026-11-18 · 第十九轮：视图与画布设计规范 + 推进记忆。追加在末尾（never inserted）。
  {
    name: "design_guide", category: "反推/侦察",
    purpose: "只读设计规范速查：全站复刻实施前应首先调用，一次性获取完整方法论——①七阶段流程（1 绑定+记忆；2 分析参考项目；3 规划视图清单并 view_add 建视图；4 定画布；5 组件组合与布局=结构期不做联动；6 联动与跳转=结构齐才开始；7 验收与修正回路），每阶段带完成判据；②画布规则（宽全站统一=主视口 1440，高按各视图内容自适应，navbar 置顶/footer 收底，背景色取自 reverse_inspect.backgrounds，四配方 solid/gradient/image/video 经 canvas_get）；③视图推导法（views.derive）与建议草案来源（reverse_inspect.viewPlan）；④组件六类组合模式、按区块建层、布局两步法（实测坐标取 IR 的 block.provenance.sourceRect）、嵌套经 component_reparent；⑤review 反馈映射表（颜色/大小/位置/内容/联动/组件定位失败/整站风格 → locate 定位动作 → fix 修正动作）；⑥推进记忆机制（{workDir}/agent-memory/，由 Agent 每阶段自行 memory_write，平台不代写）。同时带当前场景的视图/画布现状摘要，绝不改动场景。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "memory_read", category: "推进记忆",
    purpose: "只读推进记忆：读 {workDir}/agent-memory/ 下的按日分档 markdown（agent-memory/YYYY-MM-DD.md）。缺省全量（按日期升序、最新在最后）；latestOnly:true 仅返回最新一档——**每轮作业开始前先调用**，以接续上次进度；date 参数可查指定一天。回包带每档条目数与原文。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["date", "latestOnly"], argsRequired: [],
    example: { latestOnly: true },
  },
  {
    name: "memory_write", category: "推进记忆",
    purpose: "追加一条推进记忆（append-only，平台盖戳）：写入 {workDir}/agent-memory/{今天}.md，条目格式为 '## #序号 HH:MM:SS · tag' + 正文。**每完成一轮设计/装配/修正必须写一条**：完成内容、变更的视图/画布/组件、对照参考项目的偏差结论、下一步计划。序号 = 当日推进频率，由平台按档内已有条目数自动递增，顺序无法伪造；tag 单行短词（如 canvas / navbar / assets / review）。内容应为事实与结论，而非过程口号。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["content", "tag", "date"], argsRequired: ["content"],
    example: { content: "已把 en-about 画布从 768 统一为 1440（宽全站一致），高度 1567 按内容；下一步补 navbar 菜单联动", tag: "canvas" },
  },
  {
    name: "scene_create", category: "场景",
    purpose: "创建一个新的空白场景（纯 Rust-native，无需编辑器窗口）。可选 siteMode 声明站点性质：static=纯静态（数据内联，无需配置 baseUrl，事件中 callApi/数据触发不可用）；dynamic=依赖 API 取数（装配后必须 api_set 配置 baseUrl）；auto/不传=按组件内容自动判定。创建后 scene_read detail=list 可取新 id，再 stage_editor 拉起编辑器。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["name", "categoryId", "description", "siteMode"], argsRequired: ["name"],
    example: { name: "我的新站点", description: "这是一个空白起点", siteMode: "static" },
  },
  {
    name: "scene_rename", category: "场景",
    purpose: "重命名/改描述一个场景（纯 Rust-native，无需编辑器窗口）。先 get_by_id 再 update_row（update-only，防 delete-revival）。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["id", "name", "description"], argsRequired: ["id", "name"],
    example: { id: "scene_xxx", name: "更新后的站点名" },
  },
  {
    name: "scene_delete", category: "场景",
    purpose: "删除一个场景（纯 Rust-native，无需编辑器窗口）。破坏性动作：外部调用必须带 confirm=true。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "rust",
    argsKeys: ["id", "confirm"], argsRequired: ["id"],
    example: { id: "scene_xxx", confirm: true },
  },
  {
    name: "breakpoint_list", category: "响应式断点",
    purpose: "列出所有可用断点及其画布宽度（desktop=1920、tablet=768、mobile=393），只读。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
    example: {},
  },
  {
    name: "breakpoint_get", category: "响应式断点",
    purpose: "查询当前 canvasops 写侧默认断点（executor 内部状态），只读。默认是 desktop；scene_open 后自动重置为 desktop。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
    example: {},
  },
  {
    name: "breakpoint_switch", category: "响应式断点",
    purpose: "切换 canvasops 写侧默认断点（desktop|tablet|mobile）。**只改 executor 内部的写侧默认断点，不调 store.setActiveBreakpoint**——后者会修改画布宽度并复位超出基线的组件 x 坐标。画布基线（canvasConfig.width + 组件 transform.x）完全不变。component_update / component_align 等几何动作若未显式传 breakpoint 参数，将默认写到当前断点的 responsiveOverrides 上（tablet/mobile）或基线 transform 上（desktop）。",
    sideEffect: "none", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["breakpoint"], argsRequired: ["breakpoint"],
    example: { breakpoint: "tablet" },
  },
  {
    name: "codegen_publish", category: "发布与部署",
    purpose: "把当前编辑器打开的场景打包成项目产物写入 outputDir。复用 generateProjectScaffold → write_publish_file，与 preview_open 共用同一条 codegen 链（零分叉）。**纯产物生成，不做 nginx 部署、不绑站点**——site_deploy 是 CMS 站点实体的部署，那是 Phase 9 已暴露的另一条链。本动作写入磁盘后即返回，回包带产物清单（文件列表、总字节、输出目录）。framework 必填四选一（vue/react/angular/svelte），static-html 已退役，不再对用户暴露。preview=true 时不执行 minify、利于调试；false 时执行 minify。force=true 允许覆盖已存在文件（adopted 写回保护将以冲突拒绝）。三层分离架构：生成的产物自带 L1 传输层（src/api/http.*）、L2 业务 API（src/api/index.* 自动从数据源扫描）、L3 数据/事件脚本（走 window.__wc_http.request）。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "orchestrated",
    argsKeys: ["dir", "framework", "preview", "force", "confirm"], argsRequired: ["dir"],
    example: { dir: "/tmp/my-site", framework: "vue", force: true, confirm: true },
  },
  {
    name: "component_batch_remove", category: "组件写",
    purpose: "批量移除多个组件（ids 数组）。atomic=true（默认）遇首个失败即停止；atomic=false 逐条执行并如实回报成功/失败项。每个组件复用 component_remove 的闸门（locked 拒写 + 子孙级联删除）。plan_apply 亦可实现同类操作，但本动作语义更明确、不占用批处理额度、护栏集中。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["ids", "atomic", "confirm"], argsRequired: ["ids"],
    example: { ids: ["comp_1", "comp_2", "comp_3"], confirm: true },
  },
  {
    name: "icon_list", category: "资源与资产",
    purpose: "列出图标库（分组 + 图标条目）。link-button / backtop 等组件的 icon 字段写值前先查可用图标。纯只读 Rust native 桥接（list_custom_icons + list_icon_groups），不暴露 upload/delete —— 二者需要文件二进制或属于破坏性操作。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: [], argsRequired: [],
    example: {},
  },
  {
    name: "scene_duplicate", category: "场景",
    purpose: "复制一个现有场景并保存为新记录（Rust-native：读 DB → 深拷贝 → 新 id → insert_new）。适用于外部 Agent 先复制再修改的工作流，较从零创建更高效。新场景名字默认 `<原名> 副本`（可通过 name 参数覆盖），categoryId 跟随原场景。非破坏性（不删除原场景、也不覆盖目标）。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["id", "name", "categoryId"], argsRequired: ["id"],
    example: { id: "scene_abc", name: "我的副本" },
  },
  {
    name: "event_definition_list", category: "事件",
    purpose: "列出当前网站的站点级事件定义（「先定义、再绑定」的定义侧）。定义是**网站级**资产：同一网站内可被多个组件实例 / 多个视图通过 EventBinding.definitionId 复用，不跨网站共享。返回每条定义的 id / name / sourceEvent / triggerSource / 动作目标与引用计数。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
    example: {},
  },
  {
    name: "event_definition_add", category: "事件",
    purpose: "新增一条站点级事件定义（事件链接的定义侧）。必填 name；可选 triggerSource（interaction/data/threshold/timer/state）、sourceEvent、targetComponentId、targetAction、params、actions[]（动作序列）、condition、throttle、debounce 及数据/阈值/定时触发配置。定义先建好，再用 event_bind 传 definitionId 绑定到具体组件实例；定义里给出的触发/动作字段会作为绑定默认值。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["definition", "name"],
    argsRequired: ["name"],
    example: { definition: { name: "打开详情弹窗", sourceEvent: "onClick", targetComponentId: "comp_modal", targetAction: "openModal", params: { modalId: "detail" } } },
  },
  {
    name: "event_definition_update", category: "事件",
    purpose: "局部修改一条站点级事件定义。注意口径：event_bind 在绑定时已把定义里的触发/动作字段**继承进绑定实例**，因此改定义只影响之后的新绑定；已建绑定需同步变更时，用 event_update 修改对应绑定，或 event_unbind 后按新定义重绑。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["definition", "id"],
    argsRequired: ["id"],
    example: { id: "evt_def_abc", definition: { targetAction: "openDrawer" } },
  },
  {
    name: "event_definition_remove", category: "事件",
    purpose: "删除一条站点级事件定义。仍被任何视图的绑定引用时（EventBinding.definitionId 指向它）默认拒绝，防止悬空引用；仅当用户明确要求删除时才带 confirm:true（删除后相关绑定失去定义，需自行改绑或重建）。删前可经 event_definition_refs 查询引用。",
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["confirm", "id"],
    argsRequired: ["id"],
    example: { id: "evt_def_abc", confirm: true },
  },
  {
    name: "event_definition_refs", category: "事件",
    purpose: "定义↔绑定的关联查询（全网站，不只看活动视图）。给 definitionId：反查所有引用它的绑定（含所属视图 viewId/viewName、绑定摘要）；给 bindingId：正查该绑定引用的定义；都不给：列出全部定义及各自引用计数。",
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["bindingId", "definitionId"],
    argsRequired: [],
    example: { definitionId: "evt_def_abc" },
  },
  {
    name: "checkpoint_delete", category: "检查点",
    purpose: "按 id 删除检查点（锚点清理或误存版本清理）。destructive=false，不创建执行前快照；删除后该版本不可恢复，执行前应通过 checkpoint_list 确认 id。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["id"], argsRequired: ["id"],
    example: { id: "cp-1795858869394-1784c670" },
  },
  {
    name: "scene_undo", category: "检查点",
    purpose: "撤销最近 N 个 AI 写动作（steps 缺省 1，上限 10）：回滚至对应写动作执行前的自动快照。恢复前自动创建快照，撤销操作本身可再撤销（checkpoint_restore）。回包不含 payload，无需先 checkpoint_list 查询 id；撤销栈为空时自动回退至检查点池中最近的写前快照。",
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["steps"], argsRequired: [],
  },
];

export const CAPABILITY_BY_NAME: Readonly<Record<string, Capability>> = Object.fromEntries(
  CAPABILITY_REGISTRY.map((c) => [c.name, c]),
);

export function capabilityOf(name: string): Capability | undefined {
  return CAPABILITY_BY_NAME[name];
}

/** Read-only actions never need a confirmation gate (same answer on both sides). */
export function isReadAction(name: string): boolean {
  const c = CAPABILITY_BY_NAME[name];
  return c ? c.sideEffect === "read" : false;
}

export const PLAN_FORBIDDEN_ACTIONS: readonly string[] = CAPABILITY_REGISTRY
  .filter((c) => c.planForbidden).map((c) => c.name);
export const SCENE_WRITE_ACTIONS: readonly string[] = CAPABILITY_REGISTRY
  .filter((c) => c.sceneWrite).map((c) => c.name);
export const ORCHESTRATED_ACTIONS: readonly string[] = CAPABILITY_REGISTRY
  .filter((c) => c.executor === "orchestrated").map((c) => c.name);
export const RUST_NATIVE_ACTIONS: readonly string[] = CAPABILITY_REGISTRY
  .filter((c) => c.executor === "rust").map((c) => c.name);
export const DESTRUCTIVE_ACTIONS: readonly string[] = CAPABILITY_REGISTRY
  .filter((c) => c.destructive).map((c) => c.name);

/** Argument contract kept as a separate facet for the generator and tests. */
export const ACTION_ARGS: Readonly<Record<string, { keys: string[]; required: string[] }>> =
  Object.fromEntries(CAPABILITY_REGISTRY.map((c) => [
    c.name, { keys: c.argsKeys, required: c.argsRequired },
  ]));

