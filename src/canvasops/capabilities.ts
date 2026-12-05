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

import i18n from "../core/i18n";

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
    name: "overview", category: i18n.t("canvasops:capabilities.category_会话_概览_101"),
    purpose: i18n.t("canvasops:capabilities.purpose_返回当前编辑会话的概览_组件数_视图_1"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "window_list", category: i18n.t("canvasops:capabilities.category_会话_概览_102"),
    purpose: i18n.t("canvasops:capabilities.purpose_列出当前可操控的窗口_由_Rust_2"),
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "component_schema", category: i18n.t("canvasops:capabilities.category_组件查询_103"),
    purpose: i18n.t("canvasops:capabilities.purpose_读取某个组件类型的完整属性_sche_3"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["type"], argsRequired: ["type"],
  },
  {
    name: "component_list", category: i18n.t("canvasops:capabilities.category_组件查询_104"),
    purpose: i18n.t("canvasops:capabilities.purpose_列出组件_type_id_name_4"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["detail", "includeConfig", "layerId", "limit", "offset", "type", "viewId"], argsRequired: [],
  },
  {
    name: "component_get", category: i18n.t("canvasops:capabilities.category_组件查询_105"),
    purpose: i18n.t("canvasops:capabilities.purpose_读取某个组件的完整实例_config_5"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["id"], argsRequired: ["id"],
  },
  {
    name: "layer_tree", category: i18n.t("canvasops:capabilities.category_视图结构_106"),
    purpose: i18n.t("canvasops:capabilities.purpose_读取图层树_含分组_可见_锁定_不透_6"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["includeComponents", "layerId"], argsRequired: [],
  },
  {
    name: "component_add", category: i18n.t("canvasops:capabilities.category_组件写_107"),
    purpose: i18n.t("canvasops:capabilities.purpose_在画布上新增一个组件_按类型取_de_7"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["config", "layerId", "name", "parentId", "transform", "type"], argsRequired: ["type"],
    example: {"type": "text", "name": i18n.t("canvasops:capabilities.s_1"), "transform": {"x": 120, "y": 80}},
  },
  {
    name: "component_update", category: i18n.t("canvasops:capabilities.category_组件写_108"),
    purpose: i18n.t("canvasops:capabilities.purpose_修改组件_config_经键闸门过滤_8"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["breakpoint", "config", "id", "locked", "name", "parentId", "responsiveOverrides", "transform", "visible", "zIndex"], argsRequired: ["id"],
    example: {"id": "comp_xxx", "config": {"content": i18n.t("canvasops:capabilities.s_2")}, "transform": {"width": 320, "scale": {"x": 1, "y": 1}}, "breakpoint": "desktop"},
  },
  {
    name: "component_remove", category: i18n.t("canvasops:capabilities.category_组件写_109"),
    purpose: i18n.t("canvasops:capabilities.purpose_删除一个组件_锁定组件拒绝删除_9"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["confirm", "id"], argsRequired: ["id"],
  },
  {
    name: "canvas_get", category: i18n.t("canvasops:capabilities.category_画布_主题_110"),
    purpose: i18n.t("canvasops:capabilities.purpose_布局前第一动作_读取画布完整契约_当_10"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "canvas_set", category: i18n.t("canvasops:capabilities.category_画布_主题_111"),
    purpose: i18n.t("canvasops:capabilities.purpose_增量设置当前视图的画布_width_11"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["canvas"], argsRequired: [],
  },
  {
    name: "theme_get", category: i18n.t("canvasops:capabilities.category_画布_主题_112"),
    purpose: i18n.t("canvasops:capabilities.purpose_读取当前主题_12"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "theme_set", category: i18n.t("canvasops:capabilities.category_画布_主题_113"),
    purpose: i18n.t("canvasops:capabilities.purpose_切换主题_light_dark_等_13"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["theme"], argsRequired: [],
  },
  {
    name: "checkpoint_save", category: i18n.t("canvasops:capabilities.category_检查点_114"),
    purpose: i18n.t("canvasops:capabilities.purpose_保存检查点_host_编排写库_pi_14"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["label", "pin"], argsRequired: [],
  },
  {
    name: "checkpoint_list", category: i18n.t("canvasops:capabilities.category_检查点_115"),
    purpose: i18n.t("canvasops:capabilities.purpose_列出检查点元数据_不含_payloa_15"),
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["limit", "source"], argsRequired: [],
  },
  {
    name: "checkpoint_restore", category: i18n.t("canvasops:capabilities.category_检查点_116"),
    purpose: i18n.t("canvasops:capabilities.purpose_恢复某个检查点_写_DB_16"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "orchestrated",
    argsKeys: ["confirm", "id"], argsRequired: ["id"],
  },
  {
    name: "view_list", category: i18n.t("canvasops:capabilities.category_视图_117"),
    purpose: i18n.t("canvasops:capabilities.purpose_列出站点下的所有视图_页面_17"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "view_add", category: i18n.t("canvasops:capabilities.category_视图_118"),
    purpose: i18n.t("canvasops:capabilities.purpose_新增一个视图_页面_站点地图新增一页_18"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["name"], argsRequired: ["name"],
  },
  {
    name: "view_remove", category: i18n.t("canvasops:capabilities.category_视图_119"),
    purpose: i18n.t("canvasops:capabilities.purpose_删除一个视图_19"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["confirm", "viewId"], argsRequired: ["viewId"],
  },
  {
    name: "view_switch", category: i18n.t("canvasops:capabilities.category_视图_120"),
    purpose: i18n.t("canvasops:capabilities.purpose_切换当前正在编辑的视图_compon_20"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["viewId"], argsRequired: ["viewId"],
  },
  {
    name: "view_rename", category: i18n.t("canvasops:capabilities.category_视图_121"),
    purpose: i18n.t("canvasops:capabilities.purpose_重命名一个视图_21"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["name", "viewId"], argsRequired: ["name", "viewId"],
  },
  {
    name: "view_set_path", category: i18n.t("canvasops:capabilities.category_视图_122"),
    purpose: i18n.t("canvasops:capabilities.purpose_设置视图的路由路径_path_与其它_22"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["confirm", "path", "viewId"], argsRequired: ["path", "viewId"],
  },
  {
    name: "api_get", category: i18n.t("canvasops:capabilities.category_接口_数据源_123"),
    purpose: i18n.t("canvasops:capabilities.purpose_读取全局接口配置_baseUrl_a_23"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["sceneId"], argsRequired: ["sceneId"],
  },
  {
    name: "api_set", category: i18n.t("canvasops:capabilities.category_接口_数据源_124"),
    purpose: i18n.t("canvasops:capabilities.purpose_设置全局接口配置_baseUrl_a_24"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["api", "sceneId"], argsRequired: ["api", "sceneId"],
  },
  {
    name: "datasource_list", category: i18n.t("canvasops:capabilities.category_接口_数据源_125"),
    purpose: i18n.t("canvasops:capabilities.purpose_列出数据源_静态_接口_WebSoc_25"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "datasource_add", category: i18n.t("canvasops:capabilities.category_接口_数据源_126"),
    purpose: i18n.t("canvasops:capabilities.purpose_add_datasource"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["dataSource", "name"], argsRequired: ["name"],
  },
  {
    name: "datasource_update", category: i18n.t("canvasops:capabilities.category_接口_数据源_127"),
    purpose: i18n.t("canvasops:capabilities.purpose_修改一个数据源_27"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["dataSource", "id"], argsRequired: ["id"],
  },
  {
    name: "datasource_remove", category: i18n.t("canvasops:capabilities.category_接口_数据源_128"),
    purpose: i18n.t("canvasops:capabilities.purpose_删除一个数据源_28"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["confirm", "id"], argsRequired: ["id"],
  },
  {
    name: "plan_apply", category: i18n.t("canvasops:capabilities.category_计划_129"),
    purpose: i18n.t("canvasops:capabilities.purpose_原子地批量应用一组动作_单批上限_5_29"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["atomic", "confirm", "ops"], argsRequired: ["ops"],
  },
  {
    name: "component_catalog", category: i18n.t("canvasops:capabilities.category_组件查询_130"),
    purpose: i18n.t("canvasops:capabilities.purpose_轻量组件目录_一行一组件_类型_中文_30"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["categories", "category", "fields", "fieldsIncluded", "limit", "offset", "query"], argsRequired: [],
  },
  {
    name: "field_types", category: i18n.t("canvasops:capabilities.category_组件查询_131"),
    purpose: i18n.t("canvasops:capabilities.purpose_返回所有字段类型的档位说明_标量_J_31"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["kind"], argsRequired: [],
  },
  {
    name: "event_actions_doc", category: i18n.t("canvasops:capabilities.category_事件_132"),
    purpose: i18n.t("canvasops:capabilities.purpose_返回事件系统文档_系统内置动作_ta_32"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["componentType"], argsRequired: [],
  },
  {
    name: "event_list", category: i18n.t("canvasops:capabilities.category_事件_133"),
    purpose: i18n.t("canvasops:capabilities.purpose_列出当前所有事件绑定_33"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "event_bind", category: i18n.t("canvasops:capabilities.category_事件_134"),
    purpose: i18n.t("canvasops:capabilities.purpose_绑定一个事件到动作_支持动作序列_节_34"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["actions", "binding", "condition", "definitionId", "params", "sourceComponentId", "sourceEvent", "targetAction", "targetComponentId", "triggerSource"], argsRequired: ["sourceComponentId", "sourceEvent", "targetAction", "targetComponentId"],
  },
  {
    name: "event_update", category: i18n.t("canvasops:capabilities.category_事件_135"),
    purpose: i18n.t("canvasops:capabilities.purpose_修改一条事件绑定_35"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["binding", "id"], argsRequired: ["id"],
  },
  {
    name: "event_unbind", category: i18n.t("canvasops:capabilities.category_事件_136"),
    purpose: i18n.t("canvasops:capabilities.purpose_解除一条事件绑定_36"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["confirm", "id"], argsRequired: ["id"],
  },
  {
    name: "scene_list", category: i18n.t("canvasops:capabilities.category_场景_137"),
    purpose: i18n.t("canvasops:capabilities.purpose_列出站点下的场景_项目快照_37"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "scene_open", category: i18n.t("canvasops:capabilities.category_场景_138"),
    purpose: i18n.t("canvasops:capabilities.purpose_打开一个场景到编辑器_38"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["sceneId"], argsRequired: ["sceneId"],
  },
  {
    name: "asset_import", category: i18n.t("canvasops:capabilities.category_资源_139"),
    purpose: i18n.t("canvasops:capabilities.purpose_把素材导入站点媒体库_图片_媒体等_39"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["paths", "siteId", "urls"], argsRequired: [],
  },
  {
    name: "action_invoke", category: i18n.t("canvasops:capabilities.category_运行期_140"),
    purpose: i18n.t("canvasops:capabilities.purpose_运行期直调组件动作_如_show_h_40"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["action", "componentId", "params"], argsRequired: ["action", "componentId"],
  },
  {
    name: "layer_add", category: i18n.t("canvasops:capabilities.category_图层写_141"),
    purpose: i18n.t("canvasops:capabilities.purpose_新增一个图层或分组_图层只管理组件的_41"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["color", "kind", "name", "order", "parentId"], argsRequired: ["name"],
  },
  {
    name: "layer_update", category: i18n.t("canvasops:capabilities.category_图层写_142"),
    purpose: i18n.t("canvasops:capabilities.purpose_修改图层属性_名称_可见_锁定_不透_42"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["color", "layerId", "locked", "name", "opacity", "order", "visible"], argsRequired: ["layerId"],
  },
  {
    name: "layer_move", category: i18n.t("canvasops:capabilities.category_图层写_143"),
    purpose: i18n.t("canvasops:capabilities.purpose_调整图层顺序_order_43"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["layerId", "order", "parentId"], argsRequired: ["layerId", "order"],
  },
  {
    name: "layer_remove", category: i18n.t("canvasops:capabilities.category_图层写_144"),
    purpose: i18n.t("canvasops:capabilities.purpose_删除图层_连带删除其下组件_破坏性动_44"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["confirm", "layerId"], argsRequired: ["layerId"],
  },
  {
    name: "component_move_to_layer", category: i18n.t("canvasops:capabilities.category_组件写_145"),
    purpose: i18n.t("canvasops:capabilities.purpose_把一个组件移动到另一个图层_只改归属_45"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["componentId", "componentIds", "layerId"], argsRequired: ["layerId"],
  },
  {
    name: "component_align", category: i18n.t("canvasops:capabilities.category_组件写_146"),
    purpose: i18n.t("canvasops:capabilities.purpose_批量几何操作_等宽_等间距_一排对齐_46"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["align", "breakpoint", "componentIds", "distribute", "equalSize", "gap", "sizeRef"], argsRequired: ["componentIds"],
  },
  {
    name: "component_style_set", category: i18n.t("canvasops:capabilities.category_组件写_147"),
    purpose: i18n.t("canvasops:capabilities.purpose_设置组件级样式_覆盖_config_47"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["bp", "breakpoint", "id", "style"], argsRequired: ["id", "style"],
  },
  {
    name: "component_bind", category: i18n.t("canvasops:capabilities.category_组件写_148"),
    purpose: i18n.t("canvasops:capabilities.purpose_建立组件数据绑定_值_样式_可见性_48"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["binding", "bindingId", "id"], argsRequired: ["binding", "id"],
  },
  {
    name: "component_unbind", category: i18n.t("canvasops:capabilities.category_组件写_149"),
    purpose: i18n.t("canvasops:capabilities.purpose_解除组件的数据绑定_写入与解绑须分开_49"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["bindingId", "confirm", "id", "targetProperty", "type"], argsRequired: ["id"],
  },
  {
    name: "preview_snapshot", category: i18n.t("canvasops:capabilities.category_视觉回读_150"),
    purpose: i18n.t("canvasops:capabilities.purpose_结构化画布快照_组件树_几何_关键样_50"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "preview_screenshot", category: i18n.t("canvasops:capabilities.category_视觉回读_151"),
    purpose: i18n.t("canvasops:capabilities.purpose_像素级截图_供视觉模型消费_targ_51"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["target", "windowLabel"], argsRequired: [],
  },
  {
    name: "capabilities", category: i18n.t("canvasops:capabilities.category_会话_概览_152"),
    purpose: i18n.t("canvasops:capabilities.purpose_返回完整能力注册表_每个动作的用途_52"),
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "scene_read", category: i18n.t("canvasops:capabilities.category_会话_概览_153"),
    purpose: i18n.t("canvasops:capabilities.purpose_无需编辑器窗口_直接从持久化真源读场_53"),
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["detail", "sceneId"], argsRequired: [],
  },
  {
    name: "stage_editor", category: i18n.t("canvasops:capabilities.category_会话_控制_154"),
    purpose: i18n.t("canvasops:capabilities.purpose_在主窗口的网站编辑器中自助打开指定场_54"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["sceneId"], argsRequired: ["sceneId"],
  },

  {
    name: "audit_read", category: i18n.t("canvasops:capabilities.category_会话_概览_155"),
    purpose: i18n.t("canvasops:capabilities.purpose_读取破坏性动作的审计日志_时间_来源_55"),
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["limit"], argsRequired: [],
  },

  {
    name: "layout_get", category: i18n.t("canvasops:capabilities.category_布局_156"),
    purpose: i18n.t("canvasops:capabilities.purpose_读取容器的布局规格与全部子件几何_容_56"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["id"], argsRequired: ["id"],
  },
  {
    name: "layout_set", category: i18n.t("canvasops:capabilities.category_布局_157"),
    purpose: i18n.t("canvasops:capabilities.purpose_给容器设置布局并自动重排子件_gri_57"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["apply", "id", "layout"], argsRequired: ["id", "layout"],
  },

  {
    name: "preview_open", category: i18n.t("canvasops:capabilities.category_视觉回读_158"),
    purpose: i18n.t("canvasops:capabilities.purpose_自助生成站点预览产物并打开_prev_58"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["framework", "sceneId", "viewId", "force"], argsRequired: [],
  },

  {
    name: "scene_inspect", category: i18n.t("canvasops:capabilities.category_全景回读_159"),
    purpose: i18n.t("canvasops:capabilities.purpose_实时读取编辑器内存态的整站全貌_不是_59"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["detail"], argsRequired: [],
  },
  {
    name: "scene_reset", category: i18n.t("canvasops:capabilities.category_原子清理_160"),
    purpose: i18n.t("canvasops:capabilities.purpose_一次调用清掉与参考项目不符的残留视图_60"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: true,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["keepViewIds", "clearKeptComponents", "clearGlobals", "newViewName", "confirm"], argsRequired: [],
  },
  {
    name: "contract_sync", category: i18n.t("canvasops:capabilities.category_契约自助_161"),
    purpose: i18n.t("canvasops:capabilities.purpose_把当前二进制内嵌的最新_Agent_61"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["dir", "sceneId"], argsRequired: [],
  },

  {
    name: "editor_introspect", category: i18n.t("canvasops:capabilities.category_全景回读_162"),
    purpose: i18n.t("canvasops:capabilities.purpose_运行时获取编辑器的全量元数据_169_62"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["detail", "type", "category", "limit", "offset"], argsRequired: [],
  },
  {
    name: "parity_audit", category: i18n.t("canvasops:capabilities.category_两端一致性_163"),
    purpose: i18n.t("canvasops:capabilities.purpose_对当前场景逐组件审计_编辑区_预览_63"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["viewId", "detail"], argsRequired: [],
  },

  {
    name: "component_duplicate", category: i18n.t("canvasops:capabilities.category_组件写_164"),
    purpose: i18n.t("canvasops:capabilities.purpose_克隆一个组件_含其全部子组件子树_自_64"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["id"], argsRequired: ["id"],
    example: {"id": "comp_xxx"},
  },

  {
    name: "editor_undo", category: i18n.t("canvasops:capabilities.category_历史_撤销_165"),
    purpose: i18n.t("canvasops:capabilities.purpose_撤销上一步编辑_组件_图层_画布配置_65"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "editor_redo", category: i18n.t("canvasops:capabilities.category_历史_撤销_166"),
    purpose: i18n.t("canvasops:capabilities.purpose_重做被撤销的一步_与编辑器_Ctrl_66"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },

  {
    name: "reverse_inspect", category: i18n.t("canvasops:capabilities.category_反推_侦察_167"),
    purpose: i18n.t("canvasops:capabilities.purpose_只读反推侦察_探测本地参考项目目录_67"),
    sideEffect: "read", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["referenceDir", "jobId", "detail"], argsRequired: [],
    example: { referenceDir: "/abs/path/to/reference-site" },
  },
  {
    name: "reverse_from_dir", category: i18n.t("canvasops:capabilities.category_反推_执行_168"),
    purpose: i18n.t("canvasops:capabilities.purpose_从本地参考项目目录触发反推_按五步流_68"),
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
    name: "component_config_set", category: i18n.t("canvasops:capabilities.category_组件写_169"),
    purpose: i18n.t("canvasops:capabilities.purpose_按_config_键整批写_id_p_69"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["id", "patch"], argsRequired: ["id", "patch"],
    example: {"id": "comp_xxx", "patch": {"brandText": "ACME", "apiUrl": null}},
  },
  {
    name: "component_field_set", category: i18n.t("canvasops:capabilities.category_组件写_170"),
    purpose: i18n.t("canvasops:capabilities.purpose_field_path_write"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["field", "id", "path", "value"], argsRequired: ["id", "field", "path"],
    example: {"id": "comp_xxx", "field": "menuItems", "path": "1.href", "value": "view_about"},
  },
  {
    name: "field_state", category: i18n.t("canvasops:capabilities.category_组件查询_171"),
    purpose: i18n.t("canvasops:capabilities.purpose_只读回读_字段有效性_用注册表真实的_71"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["id", "type", "config"], argsRequired: [],
    example: {"type": "navbar-horizontal"},
  },
  {
    name: "site_list", category: i18n.t("canvasops:capabilities.category_站点_部署_172"),
    purpose: i18n.t("canvasops:capabilities.purpose_只读列出已配置的可部署站点_id_名_72"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "site_deploy_check", category: i18n.t("canvasops:capabilities.category_站点_部署_173"),
    purpose: i18n.t("canvasops:capabilities.purpose_只读部署前就绪检查_结构化返回阻断项_73"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["siteId"], argsRequired: ["siteId"],
  },
  {
    name: "deployment_list", category: i18n.t("canvasops:capabilities.category_站点_部署_174"),
    purpose: i18n.t("canvasops:capabilities.purpose_只读列出指定站点的部署历史_状态_时_74"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["siteId"], argsRequired: ["siteId"],
  },
  {
    name: "site_deploy", category: i18n.t("canvasops:capabilities.category_站点_部署_175"),
    purpose: i18n.t("canvasops:capabilities.purpose_执行站点部署_把本地现成的产物_di_75"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "orchestrated",
    argsKeys: ["siteId", "confirm"], argsRequired: ["siteId"],
  },
  {
    name: "preview_dom", category: i18n.t("canvasops:capabilities.category_视觉回读_176"),
    purpose: i18n.t("canvasops:capabilities.purpose_只读回读发布产物_HTML_的_DO_76"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["selector", "maxNodes", "framework"], argsRequired: [],
  },
  {
    name: "preview_computed", category: i18n.t("canvasops:capabilities.category_视觉回读_177"),
    purpose: i18n.t("canvasops:capabilities.purpose_只读回读发布产物_HTML_的样式真_77"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["selector", "keys", "framework"], argsRequired: [],
  },
  {
    name: "reverse_remap", category: i18n.t("canvasops:capabilities.category_反推_重放_178"),
    purpose: i18n.t("canvasops:capabilities.purpose_对_已有反推作业_重跑确定性管线_不_78"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["jobId", "forceRuleRemap"], argsRequired: ["jobId"],
    example: { jobId: "agent-reverse-1000", forceRuleRemap: true },
  },
  {
    name: "reverse_apply", category: i18n.t("canvasops:capabilities.category_反推_落库_179"),
    purpose: i18n.t("canvasops:capabilities.purpose_把_已有反推作业_的_scene_d_79"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["jobId", "name", "createNew"], argsRequired: ["jobId"],
    example: { jobId: "agent-reverse-1000" },
  },
  {
    name: "component_reparent", category: i18n.t("canvasops:capabilities.category_组件写_180"),
    purpose: i18n.t("canvasops:capabilities.purpose_改组件的父容器_重挂父级_paren_80"),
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
    name: "design_guide", category: i18n.t("canvasops:capabilities.category_反推_侦察_181"),
    purpose: i18n.t("canvasops:capabilities.purpose_只读设计规范速查_全站复刻实施前应首_81"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
  },
  {
    name: "memory_read", category: i18n.t("canvasops:capabilities.category_推进记忆_182"),
    purpose: i18n.t("canvasops:capabilities.purpose_只读推进记忆_读_workDir_a_82"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["date", "latestOnly"], argsRequired: [],
    example: { latestOnly: true },
  },
  {
    name: "memory_write", category: i18n.t("canvasops:capabilities.category_推进记忆_183"),
    purpose: i18n.t("canvasops:capabilities.purpose_追加一条推进记忆_append_on_83"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["content", "tag", "date"], argsRequired: ["content"],
    example: { content: i18n.t("canvasops:capabilities.content_已把_en_about_画布从_76_6"), tag: "canvas" },
  },
  {
    name: "scene_create", category: i18n.t("canvasops:capabilities.category_场景_184"),
    purpose: i18n.t("canvasops:capabilities.purpose_创建一个新的空白场景_纯_Rust_84"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["name", "categoryId", "description", "siteMode"], argsRequired: ["name"],
    example: { name: i18n.t("canvasops:capabilities.name_我的新站点_2"), description: i18n.t("canvasops:capabilities.description_这是一个空白起点_1"), siteMode: "static" },
  },
  {
    name: "scene_rename", category: i18n.t("canvasops:capabilities.category_场景_185"),
    purpose: i18n.t("canvasops:capabilities.purpose_重命名_改描述一个场景_纯_Rust_85"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["id", "name", "description"], argsRequired: ["id", "name"],
    example: { id: "scene_xxx", name: i18n.t("canvasops:capabilities.name_更新后的站点名_3") },
  },
  {
    name: "scene_delete", category: i18n.t("canvasops:capabilities.category_场景_186"),
    purpose: i18n.t("canvasops:capabilities.purpose_删除一个场景_纯_Rust_nati_86"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "rust",
    argsKeys: ["id", "confirm"], argsRequired: ["id"],
    example: { id: "scene_xxx", confirm: true },
  },
  {
    name: "breakpoint_list", category: i18n.t("canvasops:capabilities.category_响应式断点_187"),
    purpose: i18n.t("canvasops:capabilities.purpose_列出所有可用断点及其画布宽度_des_87"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
    example: {},
  },
  {
    name: "breakpoint_get", category: i18n.t("canvasops:capabilities.category_响应式断点_188"),
    purpose: i18n.t("canvasops:capabilities.purpose_查询当前_canvasops_写侧默_88"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
    example: {},
  },
  {
    name: "breakpoint_switch", category: i18n.t("canvasops:capabilities.category_响应式断点_189"),
    purpose: i18n.t("canvasops:capabilities.purpose_切换_canvasops_写侧默认断_89"),
    sideEffect: "none", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["breakpoint"], argsRequired: ["breakpoint"],
    example: { breakpoint: "tablet" },
  },
  {
    name: "codegen_publish", category: i18n.t("canvasops:capabilities.category_发布与部署_190"),
    purpose: i18n.t("canvasops:capabilities.purpose_把当前编辑器打开的场景打包成项目产物_90"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "orchestrated",
    argsKeys: ["dir", "framework", "preview", "force", "confirm"], argsRequired: ["dir"],
    example: { dir: "/tmp/my-site", framework: "vue", force: true, confirm: true },
  },
  {
    name: "component_batch_remove", category: i18n.t("canvasops:capabilities.category_组件写_191"),
    purpose: i18n.t("canvasops:capabilities.purpose_批量移除多个组件_ids_数组_at_91"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: true,
    confirmRequired: true,
    executor: "frontend",
    argsKeys: ["ids", "atomic", "confirm"], argsRequired: ["ids"],
    example: { ids: ["comp_1", "comp_2", "comp_3"], confirm: true },
  },
  {
    name: "icon_list", category: i18n.t("canvasops:capabilities.category_资源与资产_192"),
    purpose: i18n.t("canvasops:capabilities.purpose_列出图标库_分组_图标条目_link_92"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: [], argsRequired: [],
    example: {},
  },
  {
    name: "scene_duplicate", category: i18n.t("canvasops:capabilities.category_场景_193"),
    purpose: i18n.t("canvasops:capabilities.purpose_复制一个现有场景并保存为新记录_Ru_93"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "rust",
    argsKeys: ["id", "name", "categoryId"], argsRequired: ["id"],
    example: { id: "scene_abc", name: i18n.t("canvasops:capabilities.name_我的副本_4") },
  },
  {
    name: "event_definition_list", category: i18n.t("canvasops:capabilities.category_事件_194"),
    purpose: i18n.t("canvasops:capabilities.purpose_列出当前网站的站点级事件定义_先定义_94"),
    sideEffect: "read", planForbidden: false,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: [], argsRequired: [],
    example: {},
  },
  {
    name: "event_definition_add", category: i18n.t("canvasops:capabilities.category_事件_195"),
    purpose: i18n.t("canvasops:capabilities.purpose_新增一条站点级事件定义_事件链接的定_95"),
    sideEffect: "write", planForbidden: false,
    sceneWrite: true,
    destructive: false,
    confirmRequired: false,
    executor: "frontend",
    argsKeys: ["definition", "name"],
    argsRequired: ["name"],
    example: { definition: { name: i18n.t("canvasops:capabilities.name_打开详情弹窗_5"), sourceEvent: "onClick", targetComponentId: "comp_modal", targetAction: "openModal", params: { modalId: "detail" } } },
  },
  {
    name: "event_definition_update", category: i18n.t("canvasops:capabilities.category_事件_196"),
    purpose: i18n.t("canvasops:capabilities.purpose_局部修改一条站点级事件定义_注意口径_96"),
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
    name: "event_definition_remove", category: i18n.t("canvasops:capabilities.category_事件_197"),
    purpose: i18n.t("canvasops:capabilities.purpose_删除一条站点级事件定义_仍被任何视图_97"),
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
    name: "event_definition_refs", category: i18n.t("canvasops:capabilities.category_事件_198"),
    purpose: i18n.t("canvasops:capabilities.purpose_定义_绑定的关联查询_全网站_不只看_98"),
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
    name: "checkpoint_delete", category: i18n.t("canvasops:capabilities.category_检查点_199"),
    purpose: i18n.t("canvasops:capabilities.purpose_按_id_删除检查点_锚点清理或误存_99"),
    sideEffect: "write", planForbidden: true,
    sceneWrite: false,
    destructive: false,
    confirmRequired: false,
    executor: "orchestrated",
    argsKeys: ["id"], argsRequired: ["id"],
    example: { id: "cp-1795858869394-1784c670" },
  },
  {
    name: "scene_undo", category: i18n.t("canvasops:capabilities.category_检查点_200"),
    purpose: i18n.t("canvasops:capabilities.purpose_撤销最近_N_个_AI_写动作_st_100"),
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

