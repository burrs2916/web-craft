/**
 * editor/apiSpec —— 「外部 AI Agent 操控说明书」生成器（第三阶段 · Path A）。
 *
 * 为什么存在：用户希望把本编辑器（网站编辑器 / 视图画布）的组件接口——属性设计、视图画布
 * 属性、以及"外部智能体（如 ChatGPT / 其他 AI Agent）如何直接操控它们"——写成一份
 * 完整、机器可读的文档。本文件是那份文档的**唯一真源生成器**：
 *
 *   ① 把组件注册表（`componentRegistry`）序列化成纯 JSON（剥离一切函数 / 代码加载器）；
 *   ② 把 100 个 `canvas_ops` 动作整理成带「副作用 / 是否禁止批处理」元信息的词表；
 *   ③ 把视图画布的数据模型（SceneComponent / EventBinding / LayerNode / 断点 …）写成字段表；
 *   ④ 把调用约定（请求/回包形状、闸门纪律、批处理）写成可对外公开的协议说明；
 *   ⑤ 渲染成 Markdown 手册（人类可读）与 JSON（机器可读）。
 *
 * 重要纪律（与反推闸门同源）：
 *   - 本文件 **纯函数 + 零 React + 零 store 依赖**，只 import 类型、`registryCatalog`
 *     （后者只 import types/editor，无副作用）与 `reverse/ruleVersion` 纯常量。
 *     因此可在 vitest 下直接跑，也可被未来的 MCP / HTTP 桥接进程 import 而不必启动整个编辑器。
 *   - 外部智能体**只能**经已闸门的 `canvas_ops` 动作面（`CanvasOpsRequest{action,args}`）
 *     操控组件，绝不允许直连 Rust 命令或任意代码执行——本说明书也是这条边界的契约。
 *
 * 与 `registryCatalog.ts` 的关系：`registryCatalog` 是给"内部反推链"用的轻量目录
 * （一行一组件、键分三档）；本文件是给"外部智能体"用的**完整接口说明书**（全量 schema +
 * 动作词表 + 数据模型 + 调用约定），二者口径一致（共用 `FIELD_TYPE_DOCS` / `fieldTypeOf`）。
 */

import type {
  ComponentDefinition,
  ConfigField,
} from "../types/editor";
import { CATEGORY_LABELS, BREAKPOINTS, DEFAULT_EVENT_BY_SOURCE } from "../types/editor";
import { argsHintOf, argsSchemaOf } from "./actionArgs";
import {
  BUILTIN_ACTIONS,
  DATA_DRIVEN_EVENTS,
  DEFAULT_EVENTS,
  getAllActions,
  getActionsForTarget,
  getEventsForComponent,
} from "./utils/eventActionRegistry";
import { CAPABILITY_REGISTRY, capabilityOf } from "../canvasops/capabilities";
import {
  FIELD_TYPE_DOCS,
  fieldTypeOf,
  type FieldKind,
  type FieldTypeDoc,
} from "../canvasops/registryCatalog";
import { configKeySurfaceOf } from "./data/configKeySurface";
import { navigationOf } from "./data/navigationContract";
import { nestingOf } from "./data/nestingContract";
import { RULE_VERSION } from "../reverse/ruleVersion";

// ─────────────────────────────────────────────────────────────
// 1. 字段序列化（剥离一切函数 / 不可 JSON 化的键）
// ─────────────────────────────────────────────────────────────

/** ConfigField 上已知是函数的键——JSON 化时必须丢弃，否则会泄漏代码或崩序列化。 */
const FUNCTION_KEYS = new Set([
  "hidden",
  "diagnose",
  "dynamicOptions",
  "itemNormalize",
  "itemSerialize",
  "suggestionsOf",
  "onPickSuggestion",
  "legacyParse",
]);

/**
 * 把一个 ConfigField 序列化成纯 JSON 安全对象：
 * - 丢弃所有函数键（见 FUNCTION_KEYS）与任何残留函数；
 * - 递归处理 `fields` / `itemFields`（它们也是 ConfigField[]）；
 * - 额外注入 `kind`（来自 registryCatalog 的字段档位），便于外部智能体判断"能不能盲写"。
 */
export function serializeConfigField(f: ConfigField): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (FUNCTION_KEYS.has(k)) continue;
    if (typeof v === "function") continue; // 兜底：任何函数都不进产物
    if (k === "fields" && Array.isArray(v)) {
      out.fields = v.map((c) => serializeConfigField(c as ConfigField));
    } else if (k === "itemFields" && Array.isArray(v)) {
      out.itemFields = v.map((c) => serializeConfigField(c as ConfigField));
    } else {
      out[k] = v;
    }
  }
  const { doc } = fieldTypeOf(f);
  out.kind = doc.kind;
  // `hidden` is a TS function and is stripped by FUNCTION_KEYS above. Expose its
  // EXISTENCE as plain data so a black-box agent knows the field is conditional
  // and must call `field_state` to learn whether it is effective for its config.
  // The function body never leaves this process — no source code is leaked.
  if (typeof f.hidden === "function") out.hasHiddenCondition = true;
  return out;
}

/** 序列化一个组件定义（含全量 configSchema；刻意剔除 `renderer` 代码加载器）。 */
// 「声明式跳转」探测已收敛到 `editor/data/navigationContract.ts`：静态契约与运行期
// `component_schema` 共用同一份裁决。此前这里只扫 configSchema 顶层，导致两个卡组的
// `items[].link/linkType` 与导航栏 `menuItems[].href/linkType` 明明存在却标 clickable:false
// —— 编辑器/发布端都支持，缺陷在对外自描述（2026-11-14 黑盒复检）。

export function serializeComponent(def: ComponentDefinition): Record<string, unknown> {
  // 层 1（2026-11-10 · 全量打通）：可写 config 键表 = defaultConfig ∪ schema ∪ 复合配对键
  // ∪ 图表映射硬编码键（不含虚拟字段键）。
  // 没有它，外部智能体只能按 configSchema 推测键名 —— 而复合字段的配对键与 chartMap* 族
  // 在 schema 里根本不以键名出现（仅存在于 pairKeys/seriesKeys/matrixKeys 与形状表）。
  const surface = configKeySurfaceOf(def.type, def.configSchema, def.defaultConfig);
  return {
    type: def.type,
    name: def.name,
    icon: def.icon,
    description: typeof def.description === "string" && def.description.trim() ? def.description.trim() : null,
    category: def.category,
    categoryLabel: CATEGORY_LABELS[def.category] ?? def.category,
    version: def.version,
    defaultSize: def.defaultSize ?? null,
    minSize: def.minSize ?? null,
    defaultConfig: def.defaultConfig ?? {},
    /** 闸门实际放行的 config 键全集（外部智能体按此写入可避免被丢弃） */
    writableConfigKeys: surface.keys,
    /** 可写但**不以字段名出现在 configSchema 里**的键（复合配对键 + 接口映射硬编码键） */
    extraConfigKeys: Array.from(new Set([...surface.expanded, ...surface.hardcoded])),
    /** 虚拟字段键：面板字段名 ≠ config 键，写入后无任何消费点 */
    virtualConfigKeys: surface.virtual,
    capabilities: def.capabilities ?? {
      resizable: false,
      rotatable: false,
      draggable: false,
      connectable: false,
      embeddable: false,
    },
    configSchema: (def.configSchema ?? []).map(serializeConfigField),
    // Tier A（2026-11-14）：把「声明式可点击跳转」作为一等语义暴露给外部 Agent，
    // 否则 link 只是普通 text 字段，Agent 无法识别它是导航通道（与 executor.component_schema 同名 facet 同口径）。
    navigation: navigationOf(def),
    // Tier B（2026-11-16）：把「能不能当父容器 / 子件怎么建」作为一等语义暴露，
    // 否则外部 Agent 仅知 parentId 是一个 id，无法判断哪些组件会将子件渲染进产物。
    nesting: nestingOf(def),
    // 事件/动作词表以 eventActionRegistry（写侧闸门同源）为准：
    // 组件定义里的 events/actions 只有部分组件有，且用的是 click/dblclick 旧名，
    // 直接导出会让离线 Agent 绑了就被闸门拒。
    events: getEventsForComponent(def.type).map((e) => ({ name: e.name, label: e.label, description: e.description })),
    actions: getActionsForTarget(def.type)
      .filter((a) => a.scope === "component")
      .map((a) => ({ name: a.name, label: a.label, description: a.description })),
    dataSchema: def.dataSchema ?? null,
    dataConfigMixin: Boolean(def.dataConfigMixin),
    // 后端依赖声明（siteMode × 后端依赖组件闸门）：null = 纯前端组件；
    // 有值 = 该组件在 siteMode=static 站被 component_add 拒收（WC_SITE_MODE_COMPONENT_BLOCKED）。
    backendRequirement: def.backendRequirement ?? null,
    layerType: def.layerType ?? null,
    requiresInteraction: Boolean(def.requiresInteraction),
    defaultChildren: def.defaultChildren ?? null,
    // 注意：renderer 含 () => import(...) 代码加载器，对外部智能体无意义且不可序列化，已剔除。
  };
}

// ─────────────────────────────────────────────────────────────
// 2. 动作词表（51 个 canvas_ops 动作，附元信息）
// ─────────────────────────────────────────────────────────────
//
// 这份 ACTION_META 是「策划好的」人类可读元数据；真实动作集合的**完整性**由契约测试保证
// （测试会断言 `Object.keys(ACTION_META)` 覆盖 `CANVAS_OPS_ACTION_LIST` 的每一个动作）。
// 因此未来向 executor 新增动作而未同步此处时，CI 将失败，而不是让外部智能体依据残缺词表猜测。

export type ActionSideEffect = "read" | "write" | "none";

export interface ActionMeta {
  /** 业务分组（用于说明书里按抽屉组织） */
  category: string;
  /** 该动作做什么（中文，产品面向中文用户） */
  purpose: string;
  /** 副作用：read = 只读；write = 会改变编辑器状态；none = 纯元信息 */
  sideEffect: ActionSideEffect;
  /** 是否禁止出现在 plan_apply 批处理清单里（破坏性 / 异步 DB / 运行期副作用） */
  planForbidden: boolean;
  /** 关键入参提示（高层描述，精确形状以运行期执行器闸门为准） */
  argsHint?: string;
  /** 一个最小可参考的入参示例（仅核心动作给出） */
  example?: Record<string, unknown>;
}

/**
 * 人类可读动作元数据 —— 由 Capability Registry 派生（architecture Phase 2）。
 * 以前这里是 356 行手写字面量，与词表 / Rust / 文档各持一份；现在所有字段
 * （含 MCP description、护栏位、入参契约）都只有一个来源。
 * 完整性仍由 `actionArgsParity.test.ts` 逐一回扫运行期闸门来锁。
 */
export const ACTION_META: Record<string, ActionMeta> = Object.fromEntries(
  CAPABILITY_REGISTRY.map((c) => [
    c.name,
    {
      category: c.category,
      purpose: c.purpose,
      sideEffect: c.sideEffect,
      planForbidden: c.planForbidden,
      ...(c.example ? { example: c.example } : {}),
    },
  ]),
);

// ─────────────────────────────────────────────────────────────
// 3. 数据模型（视图画布属性的字段表）
// ─────────────────────────────────────────────────────────────

  /** 视图画布核心数据模型的字段→类型说明（外部智能体「属性设计」参考）。 */
export const DATA_MODEL: Record<string, Record<string, string>> = {
  SceneComponent: {
    id: "string — 组件实例唯一 ID",
    type: "string — 组件类型，必须 ∈ components[] 的 type",
    name: "string — 显示名",
    transform: "{ x, y, width, height, rotation, scale:{x,y} } — 几何与定位",
    layerId: "string — 所属图层 ID",
    zIndex: "number — 层内叠放次序",
    locked: "boolean — 锁定后拒绝被写/删",
    visible: "boolean — 是否可见",
    config: "Record<string,unknown> — 组件属性（键集 ⊆ 该组件 configSchema + defaultConfig）",
    style: "Record<string,unknown>? — 组件级样式（覆盖层）",
    responsiveOverrides: "{ tablet?, mobile? }? — 响应式断点覆盖（仅存与桌面不同的 transform/style）",
    bindings: "DataBinding[]? — 数据绑定",
    events: "EventBinding[]? — 事件绑定",
    children: "string[]? — 容器类组件子组件 ID 列表",
    parentId: "string | null — 父组件 ID",
    metadata: "Record<string,unknown>? — 增量元信息（如反推 provenance）",
  },
  Transform: {
    x: "number",
    y: "number",
    width: "number",
    height: "number",
    rotation: "number — 角度",
    scale: "{ x: number, y: number }",
  },
  ComponentCapabilities: {
    resizable: "boolean",
    rotatable: "boolean",
    draggable: "boolean",
    connectable: "boolean",
    embeddable: "boolean",
  },
  EventBinding: {
    id: "string",
    sourceComponentId: "string — 触发方组件",
    sourceEvent: "string — 事件名（如 onClick）",
    targetComponentId: "string — 接收方组件",
    targetAction: "string — 动作名",
    params: "Record<string,unknown>? — 动作参数（支持 {{value}} 占位符）",
    condition: "string? — 触发条件表达式",
    actions: "EventActionStep[]? — 动作序列（优先于单动作路径）",
    enabled: "boolean? — 是否启用（默认 true）",
    throttle: "number? — 节流间隔 ms",
    debounce: "number? — 防抖延迟 ms",
    triggerSource: "'interaction'|'data'|'threshold'|'timer'? — 触发源（默认 interaction）。state 尚未实现会被拒绝",
    dataTrigger: "DataTriggerConfig? — 数据变化触发配置",
    thresholdTrigger: "ThresholdTriggerConfig? — 阈值触发配置",
    timerTrigger: "TimerTriggerConfig? — 定时触发配置",
  },
  DataBinding: {
    id: "string",
    sourceId: "string — 数据源/组件 ID",
    field: "string — 监听字段路径",
    targetProperty: "string — 绑定到目标组件的属性",
    transform: "string? — 转换表达式",
    type: "'value'|'style'|'visibility'|'action' — 绑定类型",
  },
  DataSchema: {
    sourceType: "'static'|'api'|'websocket'|'database'",
    staticData: "unknown? — 静态数据",
    apiConfig: "{ url, method, headers?, body?, refreshInterval? }? — 接口配置",
    websocketConfig: "{ url, protocols? }? — WebSocket 配置",
    transform: "string? — 数据转换表达式",
  },
  LayerNode: {
    id: "string",
    name: "string",
    type: "'layer'|'group'",
    visible: "boolean",
    locked: "boolean",
    opacity: "number — 0~1",
    blendMode: "string?",
    parentId: "string | null",
    children: "string[] — 子节点 ID",
    order: "number",
    expanded: "boolean",
    color: "string?",
    isDefault: "boolean?",
    isBackground: "boolean?",
    background: "CanvasBackground?",
  },
  CanvasBackground: {
    type: "'solid'|'gradient'|'image'|'video'",
    color: "string",
    gradient: "{ direction, colors:[string,string] }",
    imageUrl: "string",
    imageFit: "'cover'|'contain'|'fill'|'none'",
    videoUrl: "string",
    videoAutoplay: "boolean",
    videoMuted: "boolean",
    videoLoop: "boolean",
  },
};

// ─────────────────────────────────────────────────────────────
// 4. 调用约定（对外协议说明）
// ─────────────────────────────────────────────────────────────

/** 外部智能体必须遵守的调用约定（写入说明书，作为边界契约）。 */
export const TRANSPORT = {
  requestShape: {
    requestId: "string? — 调用方自生成的幂等/追踪 ID，原样回传",
    action: "string — 动作名，必须 ∈ 下方动作词表",
    args: "Record<string,unknown>? — 该动作的入参",
  },
  replyShape: {
    requestId: "string? — 回传请求 ID",
    ok: "boolean — 是否成功",
    data: "unknown? — 成功时的返回体（读动作有内容，写动作多为确认）",
    error: "string? — 失败时的错误码/描述",
  },
  conventions: [
    "外部智能体只能通过已闸门的 canvas_ops 动作面（CanvasOpsRequest{action,args}）操控组件与画布，绝不直接调用 Rust 命令或任意代码执行。",
    "键闸门：config 只接受该组件 defaultConfig ∪ configSchema[].key 之内的键，越界键一律丢弃并在返回里如实上报（droppedKeys）。",
    "值形状：transform 只认 x/y/width/height/rotation 且必须是有限数值；config 值必须是纯 JSON（深度 ≤ 12），函数/类实例/循环引用一律拒收。",
    "锁定即拒写：locked=true 的组件，写与删均被拒绝（对应用户明确的「不要改动」指令）。",
    "批处理：将多步装配经 plan_apply 的 ops[] 一次性原子提交（单批上限 500），便于回读画布复核；plan_apply 自身及 checkpoint_*/window_list/action_invoke/layer_remove 禁止进入批处理。",
    "读动作（sideEffect=read，如 component_get / preview_snapshot / component_schema）无副作用，可自由探查；写动作会改变编辑器状态，请在调用前确认意图。",
    "精确入参形状以运行期执行器闸门为准；调用前优先经 component_schema / field_types / component_catalog 获取最新口径，不得凭记忆填写。",
  ],
} as const;

// ─────────────────────────────────────────────────────────────
// 5. 组装完整 spec
// ─────────────────────────────────────────────────────────────

export interface ComponentApiSpec {
  meta: {
    title: string;
    description: string;
    specVersion: string;
    generatedAt: string;
    generator: string;
    /** Stable digest of the semantic contract payload (excludes generatedAt). */
    contractDigest: string;
  };
  transport: typeof TRANSPORT;
  dataModel: typeof DATA_MODEL;
  fieldTypeDocs: Record<string, FieldTypeDoc>;
  actions: Array<{
    action: string;
    category: string;
    purpose: string;
    sideEffect: ActionSideEffect;
    planForbidden: boolean;
    /** 谁应答：frontend / rust / orchestrated */
    executor: string;
    /** 破坏性动作：外部 Agent 走「快照 + 确认 + 审计」护栏 */
    destructive: boolean;
    confirmRequired: boolean;
    sceneWrite: boolean;
    argsHint?: string;
    /** Machine-readable argument schema, generated from ACTION_ARGS. */
    argsSchema?: Record<string, unknown>;
    example?: Record<string, unknown>;
  }>;
  components: Record<string, unknown>[];
  stats: {
    componentCount: number;
    categoryCount: number;
    actionCount: number;
    fieldTypeCount: number;
    breakpointCount: number;
  };
  breakpoints: typeof BREAKPOINTS;
}

export interface BuildSpecOptions {
  /** 生成时间戳；测试可传固定值以保持确定性 */
  generatedAt?: string;
  /** spec 版本号（与说明书迭代绑定） */
  specVersion?: string;
}

const SPEC_VERSION = "1.1.0";

/**
 * FNV-1a over the stable JSON of the contract's semantic payload.
 * `generatedAt` is deliberately excluded: two exports of the SAME contract
 * must produce the SAME digest, while any action/schema/field change must not.
 * A black-box agent compares this value with the binary's compiled-in digest
 * (from actions.json -> build.rs) to detect a stale on-disk contract.
 */
export function contractDigestOf(payload: unknown): string {
  const text = JSON.stringify(payload);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `fnv1a-${(h >>> 0).toString(16).padStart(8, "0")}`;
}

/**
 * 由组件定义数组构建完整接口说明书。纯函数：同一输入恒得同一输出（generatedAt 除外）。
 */
export function buildComponentApiSpec(
  components: ComponentDefinition[],
  opts: BuildSpecOptions = {},
): ComponentApiSpec {
  const generatedAt = opts.generatedAt ?? new Date().toISOString();
  const specVersion = opts.specVersion ?? SPEC_VERSION;

  const categories = new Set(components.map((c) => c.category));
  const serializedComponents = components.map(serializeComponent);

  const actions = Object.entries(ACTION_META).map(([action, m]) => ({
    action,
    category: m.category,
    purpose: m.purpose,
    sideEffect: m.sideEffect,
    planForbidden: m.planForbidden,
    executor: capabilityOf(action)?.executor ?? "frontend",
    destructive: capabilityOf(action)?.destructive ?? false,
    confirmRequired: capabilityOf(action)?.confirmRequired ?? false,
    sceneWrite: capabilityOf(action)?.sceneWrite ?? false,
    // Architecture Phase 1: hand-written hints were drifting from the runtime gate
    // (componentId vs id, type vs kind, ...). Both hint and schema now come from
    // the single source of truth in actionArgs.ts.
    argsHint: argsHintOf(action),
    argsSchema: argsSchemaOf(action),
    example: m.example,
  }));

  const stats = {
    componentCount: components.length,
    categoryCount: categories.size,
    actionCount: actions.length,
    fieldTypeCount: Object.keys(FIELD_TYPE_DOCS).length,
    breakpointCount: BREAKPOINTS.length,
  };
  // Excludes meta.generatedAt on purpose: the digest identifies WHAT the
  // binary implements, not WHEN the files were written.
  const contractDigest = contractDigestOf({
    specVersion,
    actions,
    components: serializedComponents,
    fieldTypeDocs: FIELD_TYPE_DOCS,
    dataModel: DATA_MODEL,
    transport: TRANSPORT,
    breakpoints: BREAKPOINTS,
    stats,
  });

  return {
    meta: {
      title: "组件接口与外部操控说明书",
      description:
        "本说明书描述网站编辑器（视图画布）的组件属性设计、视图画布属性，以及外部 AI 智能体如何经已闸门的 canvas_ops 动作面直接操控它们。机器可读（JSON）+ 人类可读（Markdown）同源生成。",
      specVersion,
      generatedAt,
      generator: "src/editor/apiSpec.ts",
      contractDigest,
    },
    transport: TRANSPORT,
    dataModel: DATA_MODEL,
    fieldTypeDocs: FIELD_TYPE_DOCS,
    actions,
    components: serializedComponents,
    stats,
    breakpoints: BREAKPOINTS,
  };
}

// ─────────────────────────────────────────────────────────────
// 5b. 导出给 Rust build.rs 的「动作清单」（防漂移：Rust 端零硬编码）
// ─────────────────────────────────────────────────────────────

/**
 * 给 Rust `build.rs` 消费的精简动作清单（只含 MCP 工具表 + 契约校验需要的字段）。
 * 与 `buildComponentApiSpec` 同源（都来自 ACTION_META），因此 Rust 端的动作名、
 * 分组、副作用、planForbidden 永远不会和 TS 真相源漂开——`build.rs` 把它编译成
 * `&'static str` 常量，连 `dispatch_canvas_op` 需要的 `&'static str` action 都直接从这里取。
 */
export interface ActionsManifest {
  version: string;
  generatedAt: string;
  /** Same digest as component-api.json; compiled into the Rust binary. */
  contractDigest: string;
  actions: Array<{
    action: string;
    category: string;
    sideEffect: ActionSideEffect;
    planForbidden: boolean;
    purpose: string;
    executor: string;
    destructive: boolean;
    confirmRequired: boolean;
    sceneWrite: boolean;
    argsHint: string;
    /** JSON Schema of args; compiled into Rust ActionEntry for MCP tools/list. */
    argsSchema: Record<string, unknown>;
  }>;
}

export function buildActionsManifest(spec: ComponentApiSpec): ActionsManifest {
  return {
    version: spec.meta.specVersion,
    generatedAt: spec.meta.generatedAt,
    contractDigest: spec.meta.contractDigest,
    actions: spec.actions.map((a) => ({
      action: a.action,
      category: a.category,
      sideEffect: a.sideEffect,
      planForbidden: a.planForbidden,
      purpose: a.purpose,
      executor: a.executor,
      destructive: a.destructive,
      confirmRequired: a.confirmRequired,
      sceneWrite: a.sceneWrite,
      argsHint: a.argsHint ?? argsHintOf(a.action),
      argsSchema: a.argsSchema ?? argsSchemaOf(a.action),
    })),
  };
}

// ─────────────────────────────────────────────────────────────
// 5b-2. 工作目录轻量组件摘要（外部 Agent 冷启动必读）
// ─────────────────────────────────────────────────────────────

/**
 * 已知能力边界：只写当前版本确实存在、且反推/黑盒 Agent 最容易误判的限制。
 * 这些不是“建议”，是运行时闸门与两端渲染的真实边界；服务起来后仍以
 * `component_schema` / `field_state` 为准。
 */
export const COMPONENT_KNOWN_LIMITATIONS: Record<string, string[]> = {
  "link-button": [
    "hoverEffect 仅支持 none/lift/glow/liftGlow（与 float-button 等复用组件同词表）；悬停换底色/描边色/文字色用独立键 hoverBgColor / hoverBorderColor / hoverTextColor，与 effect 正交——hoverEffect:'none' + hoverBgColor 即「仅换底色、无位移无辉光」。",
    "反推采集已能从 CSSOM 的 :hover 规则读取声明值（字色/底色/描边色；生产 WKWebView 与 headless CDP 同算法）并自动写入三键。跨域样式表、JS 动态切换 class 或 var(--x) 声明无法获取时仍留空并记录 link-hover-flattened，需按源站 CSS 手动补齐。",
    "borderEnabled 不是合法键；关闭描边请写 borderWidth:0。",
    "link/linkType/linkTarget/sourceUrl 为声明式跳转四键；page 跳 view_<slug>，url 走协议白名单。",
  ],
  text: [
    "padding 是四边单值；另有 paddingX / paddingY 两个可选覆盖键（留空沿用 padding，填值 X/Y 优先），可承接源站上下/左右不等的内边距；反推已按采集的 paddingPx 四边数组写分轴值。",
    "content 是纯文本，段内链接不能表达；另有可选 segments 数组（每项 text/color/backgroundColor/borderRadius/paddingX/paddingY）逐段承接源站异色 pill，填值后覆盖 content 并跳过打字机/逐字/逐行/跑马灯/轮播等文字级动画。它不是通用富文本段。",
  ],
  container: [
    "顶层 link/linkType/sourceUrl 可承接整块容器链接；无 linkTarget。",
    "只有 nestable=true 的容器子件会进入发布产物。",
  ],
  card: [
    "顶层 link/linkType/linkTarget/sourceUrl 为整卡链接；有子件时发布端用空覆盖层承接整卡点击。",
  ],
  "feature-cards": [
    "items[] 逐项支持 card link 四键；整组标题/引导语没有源站事实时应显式清空。",
  ],
  "article-list-card": [
    "items[] 逐项支持 card link 四键；不应将整卡链接写成文内链接。",
  ],
  "navbar-horizontal": [
    "menuItems[].href + linkType 才是导航真源；page 值为 view_<slug>。",
  ],
  "site-footer": [
    "columns 是两级 list-editor（列 → 行）：列级 title/icon/fontSize/fontWeight/color + 行级 text/icon/fontSize/fontWeight/color/link/linkType/linkTarget/sourceUrl；写前读取同类实例（行×列嵌套全量见 component_schema 递归展开）。",
    "层级样式继承链：条目级 fontSize/fontWeight/color（0/空 = 继承）→ 组件级 groupFontSize/groupFontWeight/groupColor → 主题令牌；行缺省 13px/常规 400、列头缺省 13px/加粗 700；逐行逐列可覆盖。",
    "版权行常驻底部：对齐恒 = peekAlign（与收起窄条所见即所得）；与上方内容的间距 copyrightGap（0-120，默认 14）；组件高度自适应跟随内容（增行/改字号无需手动调整 height）。",
    "组件恒贴页面底部（bottom:0 语义），draggable=false；位置不可拖动、无需设置 y 坐标。",
  ],
};

export interface ComponentBrief {
  schema: "web-craft/component-brief@1";
  generatedAt: string;
  contractDigest: string;
  specVersion: string;
  /** 当前反推 Mapper 规则行为版本；Agent 对比作业的 fidelity.ruleVersion 判 stale */
  reverseRuleVersion: string;
  stats: ComponentApiSpec["stats"];
  /** Runtime `component_schema` remains authoritative; this is the cold-start map. */
  sourceOfTruth: string;
  /**
   * 事件链接离线词表（「先定义、再绑定」）—— 冷启动没有在线服务时也能知道：
   * 1) 定义落在 `SceneDSL.eventDefinitions`（网站级，不跨网站）；
   * 2) 绑定用 `EventBinding.definitionId` 引用定义；
   * 3) 可用触发源 / 内置动作 / 组件动作词表，与编辑器写侧闸门**同源**。
   */
  eventLinks: {
    model: string;
    scope: string;
    definitionFields: Record<string, string>;
    bindingFields: Record<string, string>;
    triggerSources: Array<{ id: string; label: string; defaultEvent: string }>;
    interactionEvents: string[];
    dataDrivenEvents: string[];
    builtinActions: Array<{ name: string; label: string; description: string }>;
    componentActions: Array<{ name: string; label: string; description: string; componentTypes: string[] }>;
  };
  components: Array<Record<string, unknown>>;
}

const TRIGGER_SOURCE_LABELS: Record<string, string> = {
  interaction: "用户交互",
  data: "数据变化",
  threshold: "阈值越限",
  timer: "定时触发",
  state: "状态切换",
};

/** 从完整组件规范派生轻量工作目录摘要：保真但不含 Markdown/字段类型长文。 */
export function buildComponentBrief(spec: ComponentApiSpec): ComponentBrief {
  const objects = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : [];
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

  /**
   * 点分路径展开 list-editor 嵌套条目键（2026-11-21 补全，用户要求充分暴露编辑功能）：
   * 40/169 组件带嵌套条目（site-footer columns→links、feature-cards items、hero-band
   * ctaItems…），此前 brief 冷启动只有 `columns: "list-editor"` 一个词，行级键
   * （text/link/fontSize/…）完全不可见 —— Agent 写嵌套数据时无键可循。本表给出
   * 「点分路径 → 条目键名数组」的最小事实（全量 itemFields 细节仍留给 component_schema）。
   */
  const collectNestedItemKeys = (
    fields: Record<string, unknown>[],
    out: Record<string, string[]>,
    prefix = "",
  ): void => {
    for (const f of fields) {
      const key = String(f.key ?? "");
      if (!key) continue;
      const path = prefix ? `${prefix}.${key}` : key;
      if (f.type === "list-editor" && Array.isArray(f.itemFields)) {
        const itemFields = f.itemFields as Record<string, unknown>[];
        out[path] = itemFields.map((x) => String(x.key ?? "")).filter(Boolean);
        collectNestedItemKeys(itemFields, out, path);
      }
      if (Array.isArray(f.fields)) collectNestedItemKeys(f.fields as Record<string, unknown>[], out, path);
    }
  };

  return {
    schema: "web-craft/component-brief@1",
    generatedAt: spec.meta.generatedAt,
    contractDigest: spec.meta.contractDigest,
    specVersion: spec.meta.specVersion,
    reverseRuleVersion: RULE_VERSION,
    stats: spec.stats,
    sourceOfTruth:
      "冷启动读取本文件；编辑器服务在线后 component_schema/field_state/component_catalog 返回同一注册表的运行期真值。事件词表以 eventLinks 为准（与写侧闸门同源），不应从 components[].events 反推可用事件名。",
    eventLinks: {
      model:
        "先定义、再绑定：先在网站级 SceneDSL.eventDefinitions 创建定义（触发源 + 源事件 + 动作），再经 EventBinding.definitionId 绑定到具体组件实例。绑定未给出的 sourceEvent 等字段按定义继承，绑定显式字段优先。",
      scope:
        "定义属当前网站（SceneDSL），同网站内可被多个组件实例 / 多个视图复用，绝不跨网站共享；绑定属组件实例（EventBinding）。删除定义前经 event_definition_refs 查询引用，仍被引用时 event_definition_remove 会拒绝（需 confirm:true）。",
      definitionFields: {
        id: "string — 网站内唯一 id（evt_def_*）",
        name: "string — 必填，展示名",
        description: "string?",
        triggerSource: `interaction | data | threshold | timer | state（缺省 interaction）`,
        sourceEvent: "string? — 源事件名，如 onClick / input / node-click / onDataChange",
        targetComponentId: "string? — 目标组件实例 id（可暂缺，绑定时再定）",
        targetAction: "string? — 目标动作名",
        params: "Record<string, unknown>? — 单动作参数",
        actions: "EventActionStep[]? — 动作序列（优先于单动作）",
        condition: "string? — 触发条件表达式",
        throttle: "number? — 节流(ms)",
        debounce: "number? — 防抖(ms)",
        dataTrigger: "DataTriggerConfig?（triggerSource=data）",
        thresholdTrigger: "ThresholdTriggerConfig?（triggerSource=threshold）",
        timerTrigger: "TimerTriggerConfig?（triggerSource=timer）",
      },
      bindingFields: {
        id: "string — 绑定 id",
        definitionId: "string? — 引用网站级事件定义；有值即「先定义、再绑定」",
        sourceComponentId: "string — 触发事件的组件实例",
        sourceEvent: "string — 源事件名（缺省从定义继承）",
        targetComponentId: "string — 目标组件实例（缺省从定义继承）",
        targetAction: "string — 目标动作（缺省从定义继承）",
        params: "Record<string, unknown>?",
        actions: "EventActionStep[]?",
        condition: "string?",
        enabled: "boolean? — 默认 true",
        throttle: "number?",
        debounce: "number?",
        triggerSource: "interaction | data | threshold | timer | state?",
      },
      triggerSources: (Object.keys(DEFAULT_EVENT_BY_SOURCE) as Array<keyof typeof DEFAULT_EVENT_BY_SOURCE>).map((id) => ({
        id,
        label: TRIGGER_SOURCE_LABELS[id] ?? id,
        defaultEvent: DEFAULT_EVENT_BY_SOURCE[id],
      })),
      interactionEvents: DEFAULT_EVENTS.map((e) => e.name),
      dataDrivenEvents: DATA_DRIVEN_EVENTS.map((e) => e.name),
      builtinActions: BUILTIN_ACTIONS.map((a) => ({ name: a.name, label: a.label, description: a.description })),
      componentActions: getAllActions()
        .filter((a) => a.scope === "component")
        .map((a) => ({
          name: a.name,
          label: a.label,
          description: a.description,
          componentTypes: a.componentTypes ?? [],
        })),
    },
    components: spec.components.map((c) => {
      const type = String(c.type ?? "");
      const description = typeof c.description === "string" ? c.description : "";
      // 冷启动只需「键名 → 类型」这张薄表，即可判定 number/string/数组的写法；
      // label / group / options / hasHiddenCondition 是 component_schema 在线时才需要的重字段，
      // 全量带入会使摘要接近全量 spec（实测 1.9MB），失去「轻量」定位。
      const configFieldTypes: Record<string, string> = {};
      for (const f of objects(c.configSchema)) {
        const key = String(f.key ?? "");
        if (key) configFieldTypes[key] = String(f.type ?? "text");
      }
      const nestedItemKeys: Record<string, string[]> = {};
      collectNestedItemKeys(objects(c.configSchema), nestedItemKeys);
      return {
        type,
        name: String(c.name ?? ""),
        category: String(c.category ?? ""),
        categoryLabel: String(c.categoryLabel ?? ""),
        // 2026-11-21：160 → 400。site-footer 的【层级样式】等选型引导段恰在 160 处被
        // 中段截断（实测「…（fontSize/」断口），词表提示对冷启动 Agent 不可见。
        purpose: description ? description.slice(0, 400) : null,
        defaultSize: c.defaultSize ?? null,
        minSize: c.minSize ?? null,
        // nestable 布尔 + capabilities/navigation 就是冷启动全部嵌套/链接事实；
        // 完整 nesting 对象（118KB）与 defaultConfig（110KB）留给 component_schema。
        nestable: Boolean((c.nesting as Record<string, unknown> | undefined)?.canNestChildren),
        capabilities: c.capabilities ?? {},
        navigation: c.navigation ?? null,
        writableConfigKeys: strings(c.writableConfigKeys),
        configFieldTypes,
        nestedItemKeys: Object.keys(nestedItemKeys).length > 0 ? nestedItemKeys : null,
        // 2026-11-27：事件/动作词表改从 eventActionRegistry（写侧闸门同源）生成。
        // 组件定义里的 events/actions 只有 36/169 且用 click/dblclick 等旧名，与闸门
        // 的 onClick/onDblClick 不一致 —— 直接导出会让离线 Agent 绑了就被拒。
        events: getEventsForComponent(type).map((e) => ({ name: e.name, label: e.label, description: e.description })),
        actions: getActionsForTarget(type)
          .filter((a) => a.scope === "component")
          .map((a) => ({ name: a.name, label: a.label, description: a.description })),
        knownLimitations: COMPONENT_KNOWN_LIMITATIONS[type] ?? [],
      };
    }),
  };
}

// ─────────────────────────────────────────────────────────────
// 5c. OpenAPI 3.1 文档（HTTP 原生接口 + MCP 端点说明）
// ─────────────────────────────────────────────────────────────

/**
 * 生成 OpenAPI 3.1 文档，描述本地 agent 服务的 HTTP 接口。主要给 Custom GPT Action /
 * 任意 HTTP 客户端 / 代码生成器消费；`/mcp` 端点本身走 JSON-RPC，这里也给出通用 schema 说明。
 * action 枚举与 `x-agent-actions` 目录都来自 `spec.actions` → 与真相源同源。
 * `x-agent-actions` 是字符串数组（每动作一项，顺序 = CAPABILITY_ORDER，与
 * agent-api/actions.json 的 actions 词表同序同值），外部工具按数组直接解析；
 * 每个动作的用途/副作用等语义由结构化的 `x-capabilities` 承载，不再拼进目录文本。
 */
export function buildOpenApi(spec: ComponentApiSpec): Record<string, unknown> {
  const actionNames = spec.actions.map((a) => a.action);

  return {
    openapi: "3.1.0",
    // Machine-readable identity of the CONTRACT this binary was compiled with.
    // Compare with agent-api/actions.json -> contractDigest to detect drift.
    "x-contract-digest": spec.meta.contractDigest,
    info: {
      title: "Agent API",
      version: spec.meta.specVersion,
      description:
        "网站编辑器的本地智能体操控接口。外部 AI 智能体经已闸门的 canvas_ops 动作面操控组件与画布；所有调用由前端执行器把关（键闸门 / 锁定拒写 / plan 批处理限制）。仅监听 127.0.0.1。写端点另有来源边界（Host/Origin 必须为本机，阻断 DNS rebinding）与可选 token 鉴权 —— GET /health 会回当前真实边界。",
    },
    servers: [
      {
        url: "http://127.0.0.1:18755",
        description: "本地编辑器 agent 端点（仅 127.0.0.1，不经过网络）",
      },
    ],
    // Machine-readable per-action argument contracts. Generated from ACTION_ARGS,
    // never hand-maintained; external agents can build typed calls from this alone.
    "x-action-schemas": Object.fromEntries(
      spec.actions.map((a) => [a.action, a.argsSchema ?? argsSchemaOf(a.action)]),
    ),
    // Full capability registry: an external agent can enumerate every action,
    // its routing owner, its guardrail class and its exact argument contract
    // from one structured object instead of parsing a Markdown string.
    "x-capabilities": Object.fromEntries(
      spec.actions.map((a) => [
        a.action,
        {
          category: a.category,
          purpose: a.purpose,
          sideEffect: a.sideEffect,
          executor: a.executor,
          planForbidden: a.planForbidden,
          sceneWrite: a.sceneWrite,
          destructive: a.destructive,
          confirmRequired: a.confirmRequired,
          argsHint: a.argsHint ?? argsHintOf(a.action),
          argsSchema: a.argsSchema ?? argsSchemaOf(a.action),
        },
      ]),
    ),
    tags: [{ name: "canvas-ops" }, { name: "mcp" }, { name: "meta" }],
    paths: {
      "/canvas-ops": {
        post: {
          tags: ["canvas-ops"],
          summary: "执行一个 canvas_ops 动作",
          description:
            "把请求透传到编辑器前端的 canvas_ops 执行器，回包形状与执行器一致。动作名必须 ∈ 下方 x-agent-actions 列表。",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CanvasOpsRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "执行结果（ok=false 时 error 含错误码）",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/CanvasOpsReply" },
                },
              },
            },
            "401": {
              description:
                "未通过 token 鉴权（配了 WEBCRAFT_AGENT_TOKEN 且未带 Authorization: Bearer；默认不接受 ?token= 查询参数）",
            },
            "403": {
              description:
                "来源边界拒绝（WC_AGENT_FORBIDDEN）：Host 标识不是本机地址（阻断 DNS rebinding）、或 Origin 不是本机来源",
            },
          },
        },
      },
      "/mcp": {
        post: {
          tags: ["mcp"],
          summary: "MCP JSON-RPC 端点",
          description:
            "实现 MCP 协议的最小 JSON-RPC 2.0 子集：initialize / tools/list / tools/call / ping。每个 canvas_ops 动作暴露为一个 MCP tool；tools/call 的 arguments = { args, target?, waitSecs? }。",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/JsonRpcRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "JSON-RPC 响应",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/JsonRpcResponse" },
                },
              },
            },
            "401": {
              description:
                "未通过 token 鉴权（配了 WEBCRAFT_AGENT_TOKEN 且未带 Authorization: Bearer；默认不接受 ?token= 查询参数）",
            },
            "403": {
              description:
                "来源边界拒绝（WC_AGENT_FORBIDDEN）：Host 标识不是本机地址（阻断 DNS rebinding）、或 Origin 不是本机来源",
            },
          },
        },
      },
      "/health": {
        get: {
          tags: ["meta"],
          summary: "存活探针",
          responses: {
            "200": {
              description: "服务存活（不依赖编辑器窗口）",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/Health" },
                },
              },
            },
          },
        },
      },
      "/openapi.json": {
        get: {
          tags: ["meta"],
          summary: "本文件",
          responses: { "200": { description: "OpenAPI 文档" } },
        },
      },
    },
    components: {
      schemas: {
        CanvasOpsRequest: {
          type: "object",
          required: ["action"],
          properties: {
            requestId: {
              type: "string",
              description: "调用方自生成的追踪 ID，原样回传",
            },
            action: {
              type: "string",
              enum: actionNames,
              description: "动作名，必须 ∈ x-agent-actions",
            },
            args: {
              type: "object",
              description:
                "动作入参；精确形状以运行期闸门为准，调用前先经 component_schema / field_types / component_catalog 获取最新口径",
            },
            target: {
              type: "string",
              description: "指定投递的编辑器窗口 label；省略则广播至当前已加载场景的窗口",
            },
            waitSecs: {
              type: "integer",
              default: 30,
              description: "等待前端应答的超时秒数",
            },
          },
        },
        CanvasOpsReply: {
          type: "object",
          required: ["ok"],
          properties: {
            requestId: { type: "string" },
            ok: { type: "boolean" },
            data: {
              description: "成功返回体（读动作有内容，写动作多为确认）",
            },
            error: { type: "string", description: "失败时的错误码/描述" },
          },
        },
        JsonRpcRequest: {
          type: "object",
          required: ["jsonrpc", "method"],
          properties: {
            jsonrpc: { type: "string", const: "2.0" },
            id: {},
            method: { type: "string" },
            params: { type: "object" },
          },
        },
        JsonRpcResponse: {
          type: "object",
          properties: {
            jsonrpc: { type: "string", const: "2.0" },
            id: {},
            result: {},
            error: {
              type: "object",
              properties: {
                code: { type: "integer" },
                message: { type: "string" },
              },
            },
          },
        },
        Health: {
          type: "object",
          properties: {
            ok: { type: "boolean" },
            service: { type: "string" },
            version: { type: "string" },
            port: {
              type: "integer",
              description: "实际监听端口（端口被占用时会 +1…+10 递增）",
            },
            authRequired: {
              type: "boolean",
              description:
                "写端点是否必须带 token（配了 WEBCRAFT_AGENT_TOKEN 且未开 WEBCRAFT_AGENT_ALLOW_ANON 时为 true）",
            },
            allowAnon: {
              type: "boolean",
              description: "是否显式降级为免鉴权（WEBCRAFT_AGENT_ALLOW_ANON=1）",
            },
            protection: {
              type: "array",
              items: { type: "string" },
              description: "当前保护边界的可读说明（以服务端返回为准）",
            },
            endpoints: {
              type: "object",
              description: "可用端点清单",
              additionalProperties: { type: "string" },
            },
          },
        },
      },
    },
    "x-agent-actions": actionNames,
  };
}

// ─────────────────────────────────────────────────────────────
// 6. 渲染 Markdown 手册
// ─────────────────────────────────────────────────────────────

function mdCell(s: unknown): string {
  return String(s ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim();
}

function kindBadge(kind: FieldKind): string {
  const map: Record<FieldKind, string> = {
    scalar: "可直写",
    json: "写前读实例",
    structured: "写前读实例",
    runtime: "勿凭空构造",
    action: "非数据",
    identifier: "照抄实例",
  };
  return map[kind] ?? kind;
}

function renderSchemaTable(fields: Record<string, unknown>[]): string {
  if (fields.length === 0) return "_（该组件无可配置属性）_\n";
  const lines: string[] = [];
  lines.push("| key | 标签 | 类型 | 档位 | 默认 | 说明 |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  // 递归展开全部嵌套层级（2026-11-21 修复）：此前只展开一层，site-footer 的
  // columns（列）→ links（行）两级 list-editor 的行级字段（text/icon/fontSize/
  // fontWeight/color/link/…）在手册里不可见 —— 外部 Agent 只能靠 component-api.json
  // 深挖或运行时 component_schema 探测，「含嵌套」的文档承诺落空。缩进前缀随深度：
  // 一层 ↳、两层 ↳ ↳，列×行语义可读。
  const emitRow = (f: Record<string, unknown>, depth: number) => {
    const arrow = depth > 0 ? "↳ ".repeat(depth) : "";
    const key = mdCell(f.key);
    const label = mdCell(f.label);
    const type = mdCell(f.type ?? "text");
    const kind = kindBadge((f.kind as FieldKind) ?? "structured");
    const def = mdCell(
      typeof f.defaultValue === "undefined" ? "" : JSON.stringify(f.defaultValue),
    );
    const help = mdCell(f.help ?? "");
    lines.push(`| ${arrow}${key} | ${label} | ${type} | ${kind} | ${def} | ${help} |`);
    const nested = (f.fields as Record<string, unknown>[] | undefined) ??
      (f.itemFields as Record<string, unknown>[] | undefined);
    if (Array.isArray(nested) && nested.length > 0) {
      for (const c of nested) emitRow(c, depth + 1);
    }
  };
  for (const f of fields) emitRow(f, 0);
  return lines.join("\n") + "\n";
}

/** 把完整 spec 渲染成 Markdown 手册（人类可读）。 */
export function renderApiSpecMarkdown(spec: ComponentApiSpec): string {
  const out: string[] = [];
  const L = (s = "") => out.push(s);

  L(`# ${spec.meta.title}`);
  L();
  L(`> spec 版本 **${spec.meta.specVersion}** · 生成时间 ${spec.meta.generatedAt} · 契约指纹 **${spec.meta.contractDigest}** · 生成器 ${spec.meta.generator}`);
  L();
  L(`> \`contractDigest\` 对契约语义内容（动作表 / 组件 schema / 字段类型 / 数据模型 / 断点）取稳定哈希，**不含生成时间**；Rust 编译期把同一值嵌进二进制，\`contract_sync\` 回包会带出来。外部 Agent 以此判断本地目录契约是否对应当前运行的编辑器。`);
  L();
  L(spec.meta.description);
  L();
  L(`**规模一览**：组件 ${spec.stats.componentCount} 个 · 分类 ${spec.stats.categoryCount} 个 · 动作 ${spec.stats.actionCount} 个 · 字段类型 ${spec.stats.fieldTypeCount} 种 · 响应式断点 ${spec.stats.breakpointCount} 个。`);
  L();

  // ── 调用约定 ──
  L(`## 一、调用约定（外部智能体必须遵守）`);
  L();
  L(`所有外部操控都通过已闸门的 \`canvas_ops\` 动作面进行。请求/回包形状：`);
  L();
  L("```ts");
  L("// 请求");
  L(JSON.stringify(spec.transport.requestShape, null, 2));
  L("// 回包");
  L(JSON.stringify(spec.transport.replyShape, null, 2));
  L("```");
  L();
  for (const c of spec.transport.conventions) {
    L(`- ${c}`);
  }
  L();

  // ── 动作词表 ──
  L(`## 二、动作词表（${spec.stats.actionCount} 个）`);
  L();
  L("| 动作 | 分组 | 应答方 | 副作用 | 计划内禁用 | 破坏性护栏 | 用途 |");
  L("| --- | --- | --- | --- | --- | --- | --- |");
  for (const a of spec.actions) {
    L(
      `| \`${mdCell(a.action)}\` | ${mdCell(a.category)} | ${mdCell(a.executor)} | ${mdCell(a.sideEffect)} | ${
        a.planForbidden ? "✅" : "—"
      } | ${
        a.destructive ? "⚠️ 快照 + `confirm:true` + 审计" : "—"
      } | ${mdCell(a.purpose)} |`,
    );
  }
  L();
  L("**副作用说明**：`read` = 只读无副作用；`write` = 会改变编辑器状态；`none` = 纯元信息。");
  L("**应答方说明**：`frontend` = 需要编辑器 host；`rust` = Agent API 原生应答（无需 host）；`orchestrated` = 由 host 异步编排（DB 往返）。");
  L();
  L(
    "**破坏性护栏**：标记 `destructive` 的动作（含 `plan_apply` 批量清单里混有破坏性子动作的情况）必须带 `args.confirm=true`；执行前自动存检查点，回包附 `_guard.checkpointId`，可用 `checkpoint_restore {id}` 即时回退，全过程写审计日志（`audit_read` 可查）。该护栏只作用于外部 HTTP/MCP 通道，编辑器 UI 与应用内 AI 不受影响。",
  );
  L(
    "**完整能力注册表（机器可读）**：`GET /openapi.json` 的 `x-capabilities` 给出每个动作的分组、用途、应答方、副作用、护栏等级与逐键入参 schema（`argsSchema`）；`x-action-schemas` 是同一份 schema 的扁平索引。外部 Agent 应以此为唯一依据构造调用，不应依赖手抄的参数名。",
  );
  L();
  L("**检查点与恢复（snapshot & restore）**：");
  L(
    "- 保留策略：检查点按来源分池滚动保留，各池独立计数、互不影响 —— `agent` 池（写前快照与执行前快照）50 版、`user` 池（手动存版）20 版、`anchor` 池（锚点）30 版。锚点在发布成功与用户显式保存时自动创建，亦可经 `checkpoint_save {pin:true}` 显式创建。",
  );
  L(
    "- 即时撤销：每个写动作执行前系统自动创建写前快照，写动作回包携带 `undo.checkpointId`。`scene_undo {}` 回滚最近一次写动作，`steps` 参数可一次撤销多步（上限 10）。恢复执行前系统自动创建快照，撤销操作本身可回退；回包不含 payload。",
  );
  L(
    "- 指定版本恢复：`checkpoint_list` 检索版本元数据 → `checkpoint_restore {id}`；`checkpoint_delete {id}` 清理锚点或误存版本。场景绑定工作目录时，全部快照同步镜像至 `snapshots/` 统一目录（见 `checkpoint_list` 回包 `snapshotDir`）。",
  );
  L(
    "- 快照纪律：写前快照由系统在每个写动作执行前强制创建，调用方不得以磁盘空间等理由跳过、延迟或停用；评估后续操作风险较高时，应在操作前显式创建锚点。释放磁盘应清理依赖与构建产物（node_modules / dist / .bak 等），而非缩减快照配置。",
  );
  L(
    "- 落点核对：写动作回包携带 `writtenViewId`，`component_list` 回包携带 `listedViewId`；每次调用核对落点视图，防止跨视图误写。",
  );
  L();
  L("**核心动作入参提示**：");
  for (const a of spec.actions) {
    if (a.argsHint) {
      L(`- \`${mdCell(a.action)}\`：${mdCell(a.argsHint)}`);
      if (a.example) {
        L("  ```json");
        L(JSON.stringify(a.example, null, 2));
        L("  ```");
      }
    }
  }
  L();

  // ── 数据模型 ──
  L(`## 三、视图画布数据模型（属性设计）`);
  L();
  for (const [model, fields] of Object.entries(spec.dataModel)) {
    L(`### ${model}`);
    L();
    L("| 字段 | 类型 / 说明 |");
    L("| --- | --- |");
    for (const [k, v] of Object.entries(fields)) {
      L(`| \`${mdCell(k)}\` | ${mdCell(v)} |`);
    }
    L();
  }
  L(`### 响应式断点`);
  L();
  L("| 断点 | 标签 | 画布宽 | 最小宽 | 最大宽 |");
  L("| --- | --- | --- | --- | --- |");
  for (const b of spec.breakpoints) {
    L(
      `| ${mdCell(b.id)} | ${mdCell(b.label)} | ${mdCell(b.canvasWidth)} | ${mdCell(
        b.minWidth,
      )} | ${mdCell(b.maxWidth ?? "")} |`,
    );
  }
  L();

  // ── 字段类型说明 ──
  L(`## 四、字段类型说明（${spec.stats.fieldTypeCount} 种）`);
  L();
  L("| 类型 | 档位 | 值形状 | 提示 |");
  L("| --- | --- | --- | --- |");
  for (const [type, doc] of Object.entries(spec.fieldTypeDocs)) {
    L(
      `| \`${mdCell(type)}\` | ${mdCell(doc.kind)} | ${mdCell(doc.valueShape)} | ${mdCell(
        doc.hint ?? "",
      )} |`,
    );
  }
  L();

  // ── 组件接口 ──
  L(`## 五、组件接口（${spec.stats.componentCount} 个）`);
  L();
  L("> 每个组件给出：分类、说明、默认尺寸、能力、可配置属性表（递归展开全部嵌套层级：↳ 一层、↳ ↳ 两层）、事件/动作、默认配置摘要（完整 defaultConfig 见 companion JSON）。");
  L();

  const byCategory = new Map<string, Record<string, unknown>[]>();
  for (const c of spec.components) {
    const cat = String(c.category);
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat)!.push(c);
  }

  for (const [cat, comps] of byCategory) {
    L(`### 分类：${mdCell(cat)}（${comps.length}）`);
    L();
    for (const c of comps) {
      const name = mdCell(c.name);
      const type = mdCell(c.type);
      const desc = mdCell(c.description ?? "（注册表未提供说明，不应凭空推断用途）");
      const size = c.defaultSize as { width?: number; height?: number } | null;
      const sizeStr = size ? `${size.width} × ${size.height}` : "—";
      const caps = c.capabilities as Record<string, boolean>;
      const capStr = Object.entries(caps)
        .filter(([, v]) => v)
        .map(([k]) => k)
        .join("/") || "无";
      L(`#### ${name} \`${type}\``);
      L();
      L(`- **分类**：${mdCell(c.categoryLabel ?? cat)}`);
      L(`- **说明**：${desc}`);
      L(`- **默认尺寸**：${sizeStr}`);
      L(`- **能力**：${capStr}`);
      if (c.dataConfigMixin) L(`- **通用数据源**：已挂载（dataConfigMixin）`);
      L();
      L(`**可配置属性（configSchema）**`);
      L();
      L(renderSchemaTable((c.configSchema as Record<string, unknown>[]) ?? []));
      // 层 1：面板字段名 ≠ config 键的地方必须写清楚，否则外部智能体会照字段名写一个没人读的键
      const extraKeys = (c.extraConfigKeys as string[]) ?? [];
      const virtualKeys = (c.virtualConfigKeys as string[]) ?? [];
      if (extraKeys.length || virtualKeys.length) {
        L();
        if (extraKeys.length) {
          L(`> **另可直接写这些 config 键**（面板的复合编辑器 / 接口映射写的就是它们，不以字段名出现在上表）：${extraKeys.map((k) => `\`${k}\``).join("、")}`);
          L();
        }
        if (virtualKeys.length) {
          L(`> **下列是面板字段名、不是 config 键**（写入后无任何消费点）：${virtualKeys.map((k) => `\`${k}\``).join("、")}`);
          L();
        }
      }
      const events = (c.events as Array<{ name: string; description?: string }>) ?? [];
      const actions = (c.actions as Array<{ name: string; description?: string }>) ?? [];
      if (events.length || actions.length) {
        L(`**事件**：${events.map((e) => `\`${mdCell(e.name)}\``).join("、") || "无"}`);
        L(`**动作**：${actions.map((a) => `\`${mdCell(a.name)}\``).join("、") || "无"}`);
        L();
      }
      const dc = JSON.stringify(c.defaultConfig ?? {});
      if (dc.length <= 1200) {
        L(`**默认配置（defaultConfig）**`);
        L();
        L("```json");
        L(dc);
        L("```");
        L();
      } else {
        L(`**默认配置**：较长（${dc.length} 字符），见 companion JSON 的 \`components.<type>.defaultConfig\`。`);
        L();
      }
    }
  }

  // ── API 数据集成（三层分离架构） ──
  L(`## 六、API 数据集成（三层分离架构）`);
  L();
  L(`发布产物遵循三层分离（对齐企业级 Vue3 后台模板的组织方式），外部智能体为组件接入数据前必须理解这三层：`);
  L();
  L("| 层 | 产物文件 | 职责 | 由谁生成 |");
  L("| --- | --- | --- | --- |");
  L("| L1 传输层 | \`src/api/http.*\` | 统一 \`window.__wc_http.request()\`：拼 baseUrl、注入 token、JSON 编解码、错误归一。auth 三态（true/false/null=跟随全局） | codegen 自动生成，读全局 apiConfig |");
  L("| L2 业务层 | \`src/api/index.*\` | 按 endpoint 路径首段自动分组（\`/metrics/cpu\` → \`MetricsApi.getCpu\`） | codegen 从数据源 + 组件绑定自动扫描生成 |");
  L("| L3 消费层 | \`pages/*\` + \`scripts/*\` | 组件取数与事件脚本，**只调 L1/L2，绝不裸 fetch** | codegen 自动生成 |");
  L();
  L(`### 推荐工作流（先定义、后关联）`);
  L();
  L("| 步骤 | 动作 | 说明 |");
  L("| --- | --- | --- |");
  L("| 1. 配全局传输 | \`api_set\` | baseUrl / authEnabled / defaultHeaders / timeout / siteMode。siteMode 留 \`auto\`（缺省）时 codegen 会按场景内容自动推断：有 API 绑定 → dynamic，全静态 → static |");
  L("| 2. 定义数据源 | \`datasource_add\` | dataMode=\`api\` 时必须给 apiUrl 或 apiPath（二选一），可带 apiMethod/apiHeaders/apiBody/apiDataPath/apiInterval/authEnabled。**定义后自动进入 L2 扫描，无需手动声明** |");
  L("| 3. 绑定到组件 | \`component_config\` | 给组件 config 写 \`dataSourceId\`（引全局源）——或展示型组件直接写 dataMode:'api' + apiUrl/apiPath（绑定型组件如 metric/progress 用 dataMode 档位切换） |");
  L("| 4. 发布生效 | \`codegen_publish\` | 下次发布时 L1 注入脚本 + L2 业务模块自动生成；\`preview_open\` 同样会带最新配置 |");
  L();
  L(`### 组件 API 绑定键（写进 config）`);
  L();
  L("| 键 | 类型 | 说明 |");
  L("| --- | --- | --- |");
  L("| \`dataMode\` | \`static \\| api \\| datasource\` | 取数模式；绑全局源用 datasource+dataSourceId，直连用 api |");
  L("| \`dataSourceId\` | string | 引用 \`datasource_list\` 里的全局源 id（一处定义多组件复用） |");
  L("| \`apiUrl\` | string | 完整 URL（http/https 开头，跳过 baseUrl 拼接） |");
  L("| \`apiPath\` | string | 相对路径，发布时拼 \`{baseUrl}{apiPath}\` |");
  L("| \`apiMethod\` | \`GET \\| POST \\| PUT \\| DELETE \\| PATCH\` | 缺省 GET |");
  L("| \`apiHeaders\` / \`apiBody\` | object | 请求头 / 请求体 |");
  L("| \`apiDataPath\` | string | 响应 JSON 的点分取值路径（如 \`data.list\`） |");
  L("| \`apiInterval\` | number | 轮询间隔 ms（0=只拉一次） |");
  L("| \`authEnabled\` | boolean | 认证三态；null/缺省=跟随全局 apiConfig.authEnabled |");
  L();
  L(`### 事件联动调用 API`);
  L();
  L(`事件系统的 \`callApi\` 动作（\`event_add\` 的 targetAction）在产物里走 \`window.__wc_http.request()\` 统一通道（不是裸 fetch），支持 \`{{value}}/{{label}}/{{key}}\` 占位符注入事件负载。为按钮/卡片接入「点击调用接口」使用此链路，不得绕开。`);
  L(`优先引用「接口定义」：绑定 params 传 \`dataSourceId\`（取 \`datasource_list\` 中 dataMode=api 的 id），地址/方式随定义解析，不必手填 url/method；引用失效或手填 url 的旧写法仍兼容。`);
  L();
  L(`### 认证组件组（ccat_auth）使用约定`);
  L();
  L(`组件清单（8 个，\`component_catalog\` 的 \`backendRequirement\` 均为 \`auth\`）：\`auth-login-form\`（登录表单）/ \`auth-register-form\`（注册表单）/ \`auth-guard\`（路由守卫）/ \`auth-logout-button\`（退出登录）/ \`auth-oauth-button\`（OAuth 登录）/ \`auth-sso-button\`（SSO 登录）/ \`auth-user-profile\`（用户信息）/ \`auth-api-key-config\`（API Key 配置）。`);
  L(`siteMode=static 站**整组拒收**（\`component_add\` 报 \`WC_SITE_MODE_COMPONENT_BLOCKED\`）——认证的登录/注册/会话语义离了后端都不成立，没有例外，也不要尝试变通（如拖表单代替登录）；静态站交付纯前端页面，需要认证先 \`api_set\` 改判 dynamic。存量场景里的认证组件在静态站产物端整组降级（渲染停用态 + 说明条，不产出认证脚本），发布回执 \`degradedComponents\` 如实列出。`);
  L(`动态站配登录的推荐链路（先定义、后引用，与接口定义同一套引用体系）：`);
  L(`1. \`api_set\` 配 baseUrl（后端根地址）；`);
  L(`2. \`datasource_add\` 定义登录接口（如 POST /auth/login）；`);
  L(`3. \`component_add auth-login-form\`，config.endpoints 每条端点的 \`dataSourceId\` 引用接口定义（地址/方式随定义解析，不手填 path）；短信发送（\`smsDataSourceId\`）与图形验证码（\`captchaDataSourceId\`）端点同理可引用；`);
  L(`4. 需要门禁的页面 \`component_add auth-guard\`（联动同一认证态，无需单独配接口）；`);
  L(`5. \`auth-user-profile\` 直接展示当前登录用户（读认证态）；\`auth-logout-button\` / \`auth-api-key-config\` 按需追加。`);
  L(`表单容器（form-container）**不在**认证组：收集/校验/GET 跳转纯前端，静态站可用；仅"提交到地址"（config.submitUrl）在静态站产物端降级为告警，回执 \`degradedComponents\` 以 \`kind:"submit"\` 标注。`);
  L();
  L(`### 排查提示`);
  L();
  L(`- \`api_get\` 回包只含全局配置；组件级绑定看 \`component_get\` 的 config（dataSourceId/dataMode/apiUrl…）与 \`datasource_list\`。`);
  L(`- 场景无任何 API 数据源时，产物 L2 是一行注释空壳（\`http\` 客户端已就绪）——这是正常形态，不是缺文件。`);
  L(`- 全局源的增删改**不会**自动同步到已绑定它的组件 config；改字段后请自行核对引用它的组件。`);
  L();

  L(`---`);
  L(`*本说明书由 \`${spec.meta.generator}\` 从组件注册表实时生成，与运行期编辑器口径一致。*`);

  return out.join("\n");
}
