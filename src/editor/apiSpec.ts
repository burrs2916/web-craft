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

import i18n from "../core/i18n";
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
    // 类型固定编号（锚点表终身不变）：外部智能体拿静态契约也能把用户报的
    // "02 号组件" 反查成 type 字符串，与运行期 component_catalog/component_schema 同源
    typeNo: typeof def.typeNo === "number" ? def.typeNo : null,
    name: def.name,
    icon: def.icon,
    description: typeof def.description === "string" && def.description.trim() ? def.description.trim() : null,
    category: def.category,
    categoryLabel: i18n.t(`editor:category.${def.category}`, {
      defaultValue: CATEGORY_LABELS[def.category] ?? def.category,
    }),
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
    id: i18n.t("editor:apiSpec.id_1"),
    type: i18n.t("editor:apiSpec.type_2"),
    name: i18n.t("editor:apiSpec.name_string_显示名_27"),
    transform: i18n.t("editor:apiSpec.transform_3"),
    layerId: i18n.t("editor:apiSpec.layerId_4"),
    zIndex: i18n.t("editor:apiSpec.zIndex_5"),
    locked: i18n.t("editor:apiSpec.locked_6"),
    visible: i18n.t("editor:apiSpec.visible_7"),
    config: i18n.t("editor:apiSpec.config_8"),
    style: i18n.t("editor:apiSpec.style_9"),
    responsiveOverrides: i18n.t("editor:apiSpec.responsiveOverrides_10"),
    bindings: i18n.t("editor:apiSpec.bindings_11"),
    events: i18n.t("editor:apiSpec.events_12"),
    children: i18n.t("editor:apiSpec.children_13"),
    parentId: i18n.t("editor:apiSpec.parentId_14"),
    metadata: i18n.t("editor:apiSpec.metadata_15"),
  },
  Transform: {
    x: "number",
    y: "number",
    width: "number",
    height: "number",
    rotation: i18n.t("editor:apiSpec.rotation_16"),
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
    sourceComponentId: i18n.t("editor:apiSpec.sourceComponentId_17"),
    sourceEvent: i18n.t("editor:apiSpec.sourceEvent_18"),
    targetComponentId: i18n.t("editor:apiSpec.targetComponentId_19"),
    targetAction: i18n.t("editor:apiSpec.targetAction_20"),
    params: i18n.t("editor:apiSpec.params_21"),
    condition: i18n.t("editor:apiSpec.condition_22"),
    actions: i18n.t("editor:apiSpec.actions_23"),
    enabled: i18n.t("editor:apiSpec.enabled_24"),
    throttle: i18n.t("editor:apiSpec.throttle_25"),
    debounce: i18n.t("editor:apiSpec.debounce_26"),
    triggerSource: i18n.t("editor:apiSpec.triggerSource_27"),
    dataTrigger: i18n.t("editor:apiSpec.dataTrigger_28"),
    thresholdTrigger: i18n.t("editor:apiSpec.thresholdTrigger_29"),
    timerTrigger: i18n.t("editor:apiSpec.timerTrigger_30"),
  },
  DataBinding: {
    id: "string",
    sourceId: i18n.t("editor:apiSpec.sourceId_31"),
    field: i18n.t("editor:apiSpec.field_32"),
    targetProperty: i18n.t("editor:apiSpec.targetProperty_33"),
    transform: i18n.t("editor:apiSpec.transform_34"),
    type: i18n.t("editor:apiSpec.type_35"),
  },
  DataSchema: {
    sourceType: "'static'|'api'|'websocket'|'database'",
    staticData: i18n.t("editor:apiSpec.staticData_36"),
    apiConfig: i18n.t("editor:apiSpec.apiConfig_37"),
    websocketConfig: i18n.t("editor:apiSpec.websocketConfig_38"),
    transform: i18n.t("editor:apiSpec.transform_39"),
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
    children: i18n.t("editor:apiSpec.children_40"),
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
    requestId: i18n.t("editor:apiSpec.requestId_41"),
    action: i18n.t("editor:apiSpec.action_42"),
    args: i18n.t("editor:apiSpec.args_43"),
  },
  replyShape: {
    requestId: i18n.t("editor:apiSpec.requestId_44"),
    ok: i18n.t("editor:apiSpec.ok_45"),
    data: i18n.t("editor:apiSpec.data_46"),
    error: i18n.t("editor:apiSpec.error_47"),
  },
  conventions: [
    i18n.t("editor:apiSpec.s_48"),
    i18n.t("editor:apiSpec.s_49"),
    i18n.t("editor:apiSpec.s_50"),
    i18n.t("editor:apiSpec.s_51"),
    i18n.t("editor:apiSpec.s_52"),
    i18n.t("editor:apiSpec.s_53"),
    i18n.t("editor:apiSpec.s_54"),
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
      title: i18n.t("editor:apiSpec.title_组件接口与外部操控说明书_1"),
      description: i18n.t("editor:apiSpec.description_本说明书描述网站编辑器_视图画布_的_2"),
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
    i18n.t("editor:apiSpec.s_55"),
    i18n.t("editor:apiSpec.s_56"),
    i18n.t("editor:apiSpec.s_57"),
    i18n.t("editor:apiSpec.s_58"),
  ],
  text: [
    i18n.t("editor:apiSpec.s_59"),
    i18n.t("editor:apiSpec.s_60"),
  ],
  container: [
    i18n.t("editor:apiSpec.s_61"),
    i18n.t("editor:apiSpec.s_62"),
  ],
  card: [
    i18n.t("editor:apiSpec.s_63"),
  ],
  "feature-cards": [
    i18n.t("editor:apiSpec.s_64"),
  ],
  "article-list-card": [
    i18n.t("editor:apiSpec.s_65"),
  ],
  "navbar-horizontal": [
    i18n.t("editor:apiSpec.s_66"),
  ],
  "site-footer": [
    i18n.t("editor:apiSpec.s_67"),
    i18n.t("editor:apiSpec.s_68"),
    i18n.t("editor:apiSpec.s_69"),
    i18n.t("editor:apiSpec.s_70"),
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
  interaction: i18n.t("editor:apiSpec.interaction_71"),
  data: i18n.t("editor:apiSpec.data_72"),
  threshold: i18n.t("editor:apiSpec.threshold_73"),
  timer: i18n.t("editor:apiSpec.timer_74"),
  state: i18n.t("editor:apiSpec.state_75"),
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
      i18n.t("editor:apiSpec.s_76"),
    eventLinks: {
      model:
        i18n.t("editor:apiSpec.s_77"),
      scope:
        i18n.t("editor:apiSpec.s_78"),
      definitionFields: {
        id: i18n.t("editor:apiSpec.id_79"),
        name: i18n.t("editor:apiSpec.name_string_必填_展示名_28"),
        description: "string?",
        triggerSource: i18n.t(`editor:apiSpec.t_80`),
        sourceEvent: i18n.t("editor:apiSpec.sourceEvent_81"),
        targetComponentId: i18n.t("editor:apiSpec.targetComponentId_82"),
        targetAction: i18n.t("editor:apiSpec.targetAction_83"),
        params: i18n.t("editor:apiSpec.params_84"),
        actions: i18n.t("editor:apiSpec.actions_85"),
        condition: i18n.t("editor:apiSpec.condition_86"),
        throttle: i18n.t("editor:apiSpec.throttle_87"),
        debounce: i18n.t("editor:apiSpec.debounce_88"),
        dataTrigger: "DataTriggerConfig?（triggerSource=data）",
        thresholdTrigger: "ThresholdTriggerConfig?（triggerSource=threshold）",
        timerTrigger: "TimerTriggerConfig?（triggerSource=timer）",
      },
      bindingFields: {
        id: i18n.t("editor:apiSpec.id_89"),
        definitionId: i18n.t("editor:apiSpec.definitionId_90"),
        sourceComponentId: i18n.t("editor:apiSpec.sourceComponentId_91"),
        sourceEvent: i18n.t("editor:apiSpec.sourceEvent_92"),
        targetComponentId: i18n.t("editor:apiSpec.targetComponentId_93"),
        targetAction: i18n.t("editor:apiSpec.targetAction_94"),
        params: "Record<string, unknown>?",
        actions: "EventActionStep[]?",
        condition: "string?",
        enabled: i18n.t("editor:apiSpec.enabled_95"),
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
        // 类型号（锚点表终身心定，与 serializeComponent / component_catalog 同源）：
        // 冷启动 Agent 拿用户报的 "02 号组件" 直接反查 type，不必再发一次 component_catalog。
        typeNo: typeof c.typeNo === "number" ? c.typeNo : null,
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
      description: i18n.t("editor:apiSpec.description_网站编辑器的本地智能体操控接口_外部_3"),
    },
    servers: [
      {
        url: "http://127.0.0.1:18755",
        description: i18n.t("editor:apiSpec.description_本地编辑器_agent_端点_仅_1_4"),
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
          summary: i18n.t("editor:apiSpec.summary_96"),
          description: i18n.t("editor:apiSpec.description_把请求透传到编辑器前端的_canva_5"),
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
              description: i18n.t("editor:apiSpec.description_执行结果_ok_false_时_er_6"),
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/CanvasOpsReply" },
                },
              },
            },
            "401": {
              description: i18n.t("editor:apiSpec.description_未通过_token_鉴权_配了_WE_7"),
            },
            "403": {
              description: i18n.t("editor:apiSpec.description_来源边界拒绝_WC_AGENT_FO_8"),
            },
          },
        },
      },
      "/mcp": {
        post: {
          tags: ["mcp"],
          summary: i18n.t("editor:apiSpec.summary_97"),
          description: i18n.t("editor:apiSpec.description_实现_MCP_协议的最小_JSON_9"),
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
              description: i18n.t("editor:apiSpec.description_JSON_RPC_响应_10"),
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/JsonRpcResponse" },
                },
              },
            },
            "401": {
              description: i18n.t("editor:apiSpec.description_未通过_token_鉴权_配了_WE_11"),
            },
            "403": {
              description: i18n.t("editor:apiSpec.description_来源边界拒绝_WC_AGENT_FO_12"),
            },
          },
        },
      },
      "/health": {
        get: {
          tags: ["meta"],
          summary: i18n.t("editor:apiSpec.summary_98"),
          responses: {
            "200": {
              description: i18n.t("editor:apiSpec.description_服务存活_不依赖编辑器窗口_13"),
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
          summary: i18n.t("editor:apiSpec.summary_99"),
          responses: { "200": { description: i18n.t("editor:apiSpec.description_OpenAPI_文档_14") } },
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
              description: i18n.t("editor:apiSpec.description_调用方自生成的追踪_ID_原样回传_15"),
            },
            action: {
              type: "string",
              enum: actionNames,
              description: i18n.t("editor:apiSpec.description_动作名_必须_x_agent_act_16"),
            },
            args: {
              type: "object",
              description: i18n.t("editor:apiSpec.description_动作入参_精确形状以运行期闸门为准_17"),
            },
            target: {
              type: "string",
              description: i18n.t("editor:apiSpec.description_指定投递的编辑器窗口_label_省_18"),
            },
            waitSecs: {
              type: "integer",
              default: 30,
              description: i18n.t("editor:apiSpec.description_等待前端应答的超时秒数_19"),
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
              description: i18n.t("editor:apiSpec.description_成功返回体_读动作有内容_写动作多为_20"),
            },
            error: { type: "string", description: i18n.t("editor:apiSpec.description_失败时的错误码_描述_21") },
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
              description: i18n.t("editor:apiSpec.description_实际监听端口_端口被占用时会_1_1_22"),
            },
            authRequired: {
              type: "boolean",
              description: i18n.t("editor:apiSpec.description_写端点是否必须带_token_配了_23"),
            },
            allowAnon: {
              type: "boolean",
              description: i18n.t("editor:apiSpec.description_是否显式降级为免鉴权_WEBCRAF_24"),
            },
            protection: {
              type: "array",
              items: { type: "string" },
              description: i18n.t("editor:apiSpec.description_当前保护边界的可读说明_以服务端返回_25"),
            },
            endpoints: {
              type: "object",
              description: i18n.t("editor:apiSpec.description_可用端点清单_26"),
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
    scalar: i18n.t("editor:apiSpec.scalar_100"),
    json: i18n.t("editor:apiSpec.json_101"),
    structured: i18n.t("editor:apiSpec.structured_102"),
    runtime: i18n.t("editor:apiSpec.runtime_103"),
    action: i18n.t("editor:apiSpec.action_104"),
    identifier: i18n.t("editor:apiSpec.identifier_105"),
  };
  return map[kind] ?? kind;
}

function renderSchemaTable(fields: Record<string, unknown>[]): string {
  if (fields.length === 0) return i18n.t("editor:apiSpec.s_106");
  const lines: string[] = [];
  lines.push(i18n.t("editor:apiSpec.s_107"));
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
/**
 * 组件编号速查段（typeNo ↔ type ↔ 名称）——**唯一渲染真源**（2026-12-07）。
 *
 * 两处消费，缺一即漂移：
 * ① `renderApiSpecMarkdown` → COMPONENT_API.md（仓库根全量说明书）；
 * ② `gen:api` 落盘步 → README.md 的 `<!-- GEN:component-numbering -->` 标记区间
 *    （工作目录五件套里的手册；README 正文是手工长文，唯独这段归生成规则管 ——
 *     事故教训：绕过本函数用脚本手工塞段落，截取边界失控把 COMPONENT_API
 *     整章误带进 README，章节编号出现两个「二」「三」）。
 * 改词条或表格格式：只改这里 + i18n 词表，重跑 `npm run gen:api` 同步两份。
 */
export function renderNumberingSection(spec: ComponentApiSpec): string[] {
  const lines: string[] = [];
  const L = (s = "") => lines.push(s);
  L(i18n.t(`editor:apiSpec.t_191`));
  L();
  L(i18n.t(`editor:apiSpec.s_192`));
  L();
  L(i18n.t(`editor:apiSpec.s_193`));
  L();
  L(i18n.t(`editor:apiSpec.s_194`));
  L("| --- | --- | --- | --- |");
  for (const c of [...spec.components]
    .filter((c) => typeof c.typeNo === "number")
    .sort((a, b) => (a.typeNo as number) - (b.typeNo as number))) {
    L(
      `| ${String(c.typeNo).padStart(2, "0")} | \`${mdCell(String(c.type))}\` | ${mdCell(String(c.name))} | ${mdCell(String(c.categoryLabel ?? c.category ?? ""))} |`,
    );
  }
  L();
  return lines;
}

export function renderApiSpecMarkdown(spec: ComponentApiSpec): string {
  const out: string[] = [];
  const L = (s = "") => out.push(s);

  L(`# ${spec.meta.title}`);
  L();
  L(i18n.t(`editor:apiSpec.t_108`, { p0: spec.meta.specVersion, p1: spec.meta.generatedAt, p2: spec.meta.contractDigest, p3: spec.meta.generator }));
  L();
  L(i18n.t(`editor:apiSpec.t_109`));
  L();
  L(spec.meta.description);
  L();
  L(i18n.t(`editor:apiSpec.t_110`, { p0: spec.stats.componentCount, p1: spec.stats.categoryCount, p2: spec.stats.actionCount, p3: spec.stats.fieldTypeCount, p4: spec.stats.breakpointCount }));
  L();

  // ── 调用约定 ──
  L(i18n.t(`editor:apiSpec.t_111`));
  L();
  L(i18n.t(`editor:apiSpec.t_112`));
  L();
  L("```ts");
  L(i18n.t("editor:apiSpec.s_113"));
  L(JSON.stringify(spec.transport.requestShape, null, 2));
  L(i18n.t("editor:apiSpec.s_114"));
  L(JSON.stringify(spec.transport.replyShape, null, 2));
  L("```");
  L();
  for (const c of spec.transport.conventions) {
    L(`- ${c}`);
  }
  L();

  // ── 组件编号速查（真源 renderNumberingSection；README 标记区间与本段同源）──
  for (const line of renderNumberingSection(spec)) L(line);

  // ── 动作词表 ──
  L(i18n.t(`editor:apiSpec.t_115`, { p0: spec.stats.actionCount }));
  L();
  L(i18n.t("editor:apiSpec.s_116"));
  L("| --- | --- | --- | --- | --- | --- | --- |");
  for (const a of spec.actions) {
    L(
      `| \`${mdCell(a.action)}\` | ${mdCell(a.category)} | ${mdCell(a.executor)} | ${mdCell(a.sideEffect)} | ${
        a.planForbidden ? "✅" : "—"
      } | ${
        a.destructive ? i18n.t("editor:apiSpec.s_117") : "—"
      } | ${mdCell(a.purpose)} |`,
    );
  }
  L();
  L(i18n.t("editor:apiSpec.s_118"));
  L(i18n.t("editor:apiSpec.s_119"));
  L();
  L(
    i18n.t("editor:apiSpec.s_120"),
  );
  L(
    i18n.t("editor:apiSpec.s_121"),
  );
  L();
  L(i18n.t("editor:apiSpec.s_122"));
  L(
    i18n.t("editor:apiSpec.s_123"),
  );
  L(
    i18n.t("editor:apiSpec.s_124"),
  );
  L(
    i18n.t("editor:apiSpec.s_125"),
  );
  L(
    i18n.t("editor:apiSpec.s_126"),
  );
  L(
    i18n.t("editor:apiSpec.s_127"),
  );
  L();
  L(i18n.t("editor:apiSpec.s_128"));
  for (const a of spec.actions) {
    if (a.argsHint) {
      L(i18n.t(`editor:apiSpec.t_1`, { p0: mdCell(a.action), p1: mdCell(a.argsHint) }));
      if (a.example) {
        L("  ```json");
        L(JSON.stringify(a.example, null, 2));
        L("  ```");
      }
    }
  }
  L();

  // ── 数据模型 ──
  L(i18n.t(`editor:apiSpec.t_129`));
  L();
  for (const [model, fields] of Object.entries(spec.dataModel)) {
    L(`### ${model}`);
    L();
    L(i18n.t("editor:apiSpec.s_130"));
    L("| --- | --- |");
    for (const [k, v] of Object.entries(fields)) {
      L(`| \`${mdCell(k)}\` | ${mdCell(v)} |`);
    }
    L();
  }
  L(i18n.t(`editor:apiSpec.t_131`));
  L();
  L(i18n.t("editor:apiSpec.s_132"));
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
  L(i18n.t(`editor:apiSpec.t_133`, { p0: spec.stats.fieldTypeCount }));
  L();
  L(i18n.t("editor:apiSpec.s_134"));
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
  L(i18n.t(`editor:apiSpec.t_135`, { p0: spec.stats.componentCount }));
  L();
  L(i18n.t("editor:apiSpec.s_136"));
  L();

  const byCategory = new Map<string, Record<string, unknown>[]>();
  for (const c of spec.components) {
    const cat = String(c.category);
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat)!.push(c);
  }

  for (const [cat, comps] of byCategory) {
    L(i18n.t(`editor:apiSpec.t_137`, { p0: mdCell(cat), p1: comps.length }));
    L();
    for (const c of comps) {
      const name = mdCell(c.name);
      const type = mdCell(c.type);
      const desc = mdCell(c.description ?? i18n.t("editor:apiSpec.s_138"));
      const size = c.defaultSize as { width?: number; height?: number } | null;
      const sizeStr = size ? `${size.width} × ${size.height}` : "—";
      const caps = c.capabilities as Record<string, boolean>;
      const capStr = Object.entries(caps)
        .filter(([, v]) => v)
        .map(([k]) => k)
        .join("/") || i18n.t("editor:apiSpec.s_139");
      L(`#### ${name} \`${type}\``);
      L();
      L(i18n.t(`editor:apiSpec.t_140`, { p0: mdCell(c.categoryLabel ?? cat) }));
      L(i18n.t(`editor:apiSpec.t_141`, { p0: desc }));
      L(i18n.t(`editor:apiSpec.t_142`, { p0: sizeStr }));
      L(i18n.t(`editor:apiSpec.t_143`, { p0: capStr }));
      if (c.dataConfigMixin) L(i18n.t(`editor:apiSpec.t_144`));
      L();
      L(i18n.t(`editor:apiSpec.t_145`));
      L();
      L(renderSchemaTable((c.configSchema as Record<string, unknown>[]) ?? []));
      // 层 1：面板字段名 ≠ config 键的地方必须写清楚，否则外部智能体会照字段名写一个没人读的键
      const extraKeys = (c.extraConfigKeys as string[]) ?? [];
      const virtualKeys = (c.virtualConfigKeys as string[]) ?? [];
      if (extraKeys.length || virtualKeys.length) {
        L();
        if (extraKeys.length) {
          L(i18n.t("editor:apiSpec.t_extra_keys", { keys: extraKeys.map((k) => `\`${k}\``).join("、") }));
          L();
        }
        if (virtualKeys.length) {
          L(i18n.t("editor:apiSpec.t_virtual_keys", { keys: virtualKeys.map((k) => `\`${k}\``).join("、") }));
          L();
        }
      }
      const events = (c.events as Array<{ name: string; description?: string }>) ?? [];
      const actions = (c.actions as Array<{ name: string; description?: string }>) ?? [];
      if (events.length || actions.length) {
        L(i18n.t("editor:apiSpec.t_events_line", { list: events.map((e) => `\`${mdCell(e.name)}\``).join("、") || i18n.t("editor:apiSpec.s_146") }));
        L(i18n.t("editor:apiSpec.t_actions_line", { list: actions.map((a) => `\`${mdCell(a.name)}\``).join("、") || i18n.t("editor:apiSpec.s_147") }));
        L();
      }
      const dc = JSON.stringify(c.defaultConfig ?? {});
      if (dc.length <= 1200) {
        L(i18n.t(`editor:apiSpec.t_148`));
        L();
        L("```json");
        L(dc);
        L("```");
        L();
      } else {
        L(i18n.t(`editor:apiSpec.t_149`, { p0: dc.length }));
        L();
      }
    }
  }

  // ── API 数据集成（三层分离架构） ──
  L(i18n.t(`editor:apiSpec.t_150`));
  L();
  L(i18n.t(`editor:apiSpec.t_151`));
  L();
  L(i18n.t("editor:apiSpec.s_152"));
  L("| --- | --- | --- | --- |");
  L(i18n.t("editor:apiSpec.s_153"));
  L(i18n.t("editor:apiSpec.s_154"));
  L(i18n.t("editor:apiSpec.s_155"));
  L();
  L(i18n.t(`editor:apiSpec.t_156`));
  L();
  L(i18n.t("editor:apiSpec.s_157"));
  L("| --- | --- | --- |");
  L(i18n.t("editor:apiSpec.s_158"));
  L(i18n.t("editor:apiSpec.s_159"));
  L(i18n.t("editor:apiSpec.s_160"));
  L(i18n.t("editor:apiSpec.s_161"));
  L();
  L(i18n.t(`editor:apiSpec.t_162`));
  L();
  L(i18n.t("editor:apiSpec.s_163"));
  L("| --- | --- | --- |");
  L(i18n.t("editor:apiSpec.s_164"));
  L(i18n.t("editor:apiSpec.s_165"));
  L(i18n.t("editor:apiSpec.s_166"));
  L(i18n.t("editor:apiSpec.s_167"));
  L(i18n.t("editor:apiSpec.s_168"));
  L(i18n.t("editor:apiSpec.s_169"));
  L(i18n.t("editor:apiSpec.s_170"));
  L(i18n.t("editor:apiSpec.s_171"));
  L(i18n.t("editor:apiSpec.s_172"));
  L();
  L(i18n.t(`editor:apiSpec.t_173`));
  L();
  L(i18n.t(`editor:apiSpec.t_174`));
  L(i18n.t(`editor:apiSpec.t_175`));
  L();
  L(i18n.t(`editor:apiSpec.t_176`));
  L();
  L(i18n.t(`editor:apiSpec.t_177`));
  L(i18n.t(`editor:apiSpec.t_178`));
  L(i18n.t(`editor:apiSpec.t_179`));
  L(i18n.t(`editor:apiSpec.t_180`));
  L(i18n.t(`editor:apiSpec.t_181`));
  L(i18n.t(`editor:apiSpec.t_182`));
  L(i18n.t(`editor:apiSpec.t_183`));
  L(i18n.t(`editor:apiSpec.t_184`));
  L(i18n.t(`editor:apiSpec.t_185`));
  L();
  L(i18n.t(`editor:apiSpec.t_186`));
  L();
  L(i18n.t(`editor:apiSpec.t_187`));
  L(i18n.t(`editor:apiSpec.t_188`));
  L(i18n.t(`editor:apiSpec.t_189`));
  L();

  L(`---`);
  L(i18n.t(`editor:apiSpec.t_190`, { p0: spec.meta.generator }));

  return out.join("\n");
}
