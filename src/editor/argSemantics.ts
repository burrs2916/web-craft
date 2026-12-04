import i18n from "../core/i18n";
/**
 * `canvas_ops` 动作参数的对外语义表 —— `actions.json` / `openapi.json` 的单一描述源。
 *
 * 2026-11-14 黑盒复检发现的结构性缺陷：`argsSchemaOf()` 对 180 个参数里的 179 个只写
 * 「运行期闸门消费的键：xxx」，既无 `type` 也无合法值 / 示例 / 拼写规则。
 * 第三方 Agent 在服务未启动时只能依赖 `agent-api/` 的静态契约，
 * `view_set_path.path` 与 `component_field_set.path` 的写法无从查证，
 * 写错的直接后果是「两个商城卡片应跳外链却未设上」。
 *
 * 纪律：
 *  - 只描述**参数**（CanvasOpsRequest.args 的键），不描述组件 config 内部键
 *    （后者在 `component-api.json` 的 `configSchema` / `writableConfigKeys` 里）；
 *  - 同名参数跨动作含义不同时经 `ARG_ACTION_OVERRIDES` 覆盖，不依赖单一总表；
 *  - `ARGS_SCHEMA_OVERRIDES`（目前只有 canvas_set.canvas）优先级最高，保持不变；
 *  - 不确定的语义写「见该动作 purpose / README」，绝不编造闸门不认的取值。
 */

export interface ArgSemantic {
  type: string | string[];
  description: string;
  enum?: string[];
  examples?: unknown[];
  pattern?: string;
  minimum?: number;
  maximum?: number;
  items?: Record<string, unknown>;
}

const S = (description: string, extra: Partial<ArgSemantic> = {}): ArgSemantic => ({ type: "string", description, ...extra });
const N = (description: string, extra: Partial<ArgSemantic> = {}): ArgSemantic => ({ type: "number", description, ...extra });
const B = (description: string, extra: Partial<ArgSemantic> = {}): ArgSemantic => ({ type: "boolean", description, ...extra });
const O = (description: string, extra: Partial<ArgSemantic> = {}): ArgSemantic => ({ type: "object", description, ...extra });
const A = (description: string, extra: Partial<ArgSemantic> = {}): ArgSemantic => ({ type: "array", description, ...extra });
const ANY: string[] = ["string", "number", "boolean", "object", "array", "null"];

/** 站内视图路径的拼写规则。与 `shared/viewFile.ts::normalizeViewPath` 同源（测试锁定两者一致）。 */
export const VIEW_PATH_RULES =
  i18n.t("editor:argSemantics.s_1") +
  i18n.t("editor:argSemantics.s_2") +
  "拒收并返回 WC_CANVAS_BAD_PATH：http(s):/mailto: 等任何带 scheme 的外链、''''//' 开头的协议相对地址、" +
  i18n.t("editor:argSemantics.s_3") +
  i18n.t("editor:argSemantics.s_4") +
  i18n.t("editor:argSemantics.s_5");

/** 结构化字段逐项写入的路径语法（外部 Agent 为卡组/菜单设置外链的依据）。 */
export const FIELD_PATH_RULES =
  i18n.t("editor:argSemantics.s_6") +
  i18n.t("editor:argSemantics.s_7") +
  i18n.t("editor:argSemantics.s_8") +
  i18n.t("editor:argSemantics.s_9") +
  i18n.t("editor:argSemantics.s_10");

export const ARG_SEMANTICS: Record<string, ArgSemantic> = {
  // —— 实体 id / 名称 ——
  id: S(i18n.t("editor:argSemantics.s_11")),
  componentId: S(i18n.t("editor:argSemantics.s_12")),
  ids: A(i18n.t("editor:argSemantics.s_13"), { items: { type: "string" } }),
  componentIds: A(i18n.t("editor:argSemantics.s_14"), { items: { type: "string" } }),
  sourceComponentId: S(i18n.t("editor:argSemantics.s_15")),
  targetComponentId: S(i18n.t("editor:argSemantics.s_16")),
  bindingId: S(i18n.t("editor:argSemantics.s_17")),
  definitionId: S(i18n.t("editor:argSemantics.s_18")),
  definition: O(i18n.t("editor:argSemantics.s_19")),
  layerId: S(i18n.t("editor:argSemantics.s_20")),
  parentId: S(i18n.t("editor:argSemantics.s_21")),
  viewId: S(i18n.t("editor:argSemantics.s_22")),
  sceneId: S(i18n.t("editor:argSemantics.s_23")),
  siteId: S(i18n.t("editor:argSemantics.s_24")),
  jobId: S(i18n.t("editor:argSemantics.s_25")),
  name: S(i18n.t("editor:argSemantics.s_26")),
  createNew: B(i18n.t("editor:argSemantics.s_27")),
  label: S(i18n.t("editor:argSemantics.s_28")),
  pin: B(i18n.t("editor:argSemantics.s_29")),
  source: S(i18n.t("editor:argSemantics.s_30")),
  newViewName: S(i18n.t("editor:argSemantics.s_31")),
  type: S(i18n.t("editor:argSemantics.s_32")),
  componentType: S(i18n.t("editor:argSemantics.s_33")),
  category: S(i18n.t("editor:argSemantics.s_34")),
  categories: A(i18n.t("editor:argSemantics.s_35"), { items: { type: "string" } }),
  categoryId: S(i18n.t("editor:argSemantics.s_36")),
  siteMode: S(i18n.t("editor:argSemantics.s_37")),
  description: S(i18n.t("editor:argSemantics.s_38")),
  kind: S(i18n.t("editor:argSemantics.s_39")),
  detail: S(i18n.t("editor:argSemantics.s_40")),
  query: S(i18n.t("editor:argSemantics.s_41")),

  // —— 数值 / 布尔 ——
  confirm: B(i18n.t("editor:argSemantics.s_42")),
  limit: N(i18n.t("editor:argSemantics.s_43"), { minimum: 1 }),
  offset: N(i18n.t("editor:argSemantics.s_44"), { minimum: 0 }),
  steps: N(i18n.t("editor:argSemantics.s_45"), { minimum: 1, maximum: 10 }),
  order: N(i18n.t("editor:argSemantics.s_46")),
  zIndex: N(i18n.t("editor:argSemantics.s_47")),
  locked: B(i18n.t("editor:argSemantics.s_48")),
  visible: B(i18n.t("editor:argSemantics.s_49")),
  atomic: B(i18n.t("editor:argSemantics.s_50")),
  includeConfig: B(i18n.t("editor:argSemantics.s_51")),
  includeComponents: B(i18n.t("editor:argSemantics.s_52")),
  fields: B(i18n.t("editor:argSemantics.s_53")),
  fieldsIncluded: B(i18n.t("editor:argSemantics.s_54")),
  apply: B(i18n.t("editor:argSemantics.s_55")),
  clearKeptComponents: B(i18n.t("editor:argSemantics.s_56")),
  clearGlobals: B(i18n.t("editor:argSemantics.s_57")),
  keepViewIds: B(i18n.t("editor:argSemantics.s_58")),
  forceRuleRemap: B(i18n.t("editor:argSemantics.s_59")),
  force: B(i18n.t("editor:argSemantics.s_60")),
  preview: B(i18n.t("editor:argSemantics.s_61")),
  waitSecs: N(i18n.t("editor:argSemantics.s_62"), { minimum: 0 }),
  maxNodes: N(i18n.t("editor:argSemantics.s_63"), { minimum: 1 }),
  opacity: N(i18n.t("editor:argSemantics.s_64"), { minimum: 0, maximum: 1 }),
  gap: N(i18n.t("editor:argSemantics.s_65")),
  equalSize: B(i18n.t("editor:argSemantics.s_66")),
  color: S(i18n.t("editor:argSemantics.s_67")),

  // —— 复合对象 / 数组 ——
  config: O(i18n.t("editor:argSemantics.s_68")),
  patch: O(i18n.t("editor:argSemantics.s_69")),
  transform: O(i18n.t("editor:argSemantics.s_70")),
  responsiveOverrides: O(i18n.t("editor:argSemantics.s_71")),
  theme: O(i18n.t("editor:argSemantics.s_72")),
  api: O(i18n.t("editor:argSemantics.s_73")),
  canvas: O(i18n.t("editor:argSemantics.s_74")),
  binding: O(i18n.t("editor:argSemantics.s_75")),
  dataSource: O(i18n.t("editor:argSemantics.s_76")),
  params: O(i18n.t("editor:argSemantics.s_77")),
  ops: A(i18n.t("editor:argSemantics.s_78"), { items: { type: "object" } }),
  actions: A(i18n.t("editor:argSemantics.s_79"), { items: { type: "string" } }),
  paths: A(i18n.t("editor:argSemantics.s_80"), { items: { type: "string" } }),
  urls: A(i18n.t("editor:argSemantics.s_81"), { items: { type: "string" } }),
  keys: A(i18n.t("editor:argSemantics.s_82"), { items: { type: "string" } }),
  viewports: A(i18n.t("editor:argSemantics.s_83"), { items: { type: "object" } }),

  // —— 写入定位 ——
  field: S(i18n.t("editor:argSemantics.s_84")),
  path: S(i18n.t("editor:argSemantics.s_85")),
  value: { type: ANY, description: i18n.t("editor:argSemantics.description_86") },
  selector: S(i18n.t("editor:argSemantics.s_87")),
  targetProperty: S(i18n.t("editor:argSemantics.s_88")),
  target: S(i18n.t("editor:argSemantics.s_89")),
  sourceEvent: S(i18n.t("editor:argSemantics.s_90")),
  targetAction: S(i18n.t("editor:argSemantics.s_91")),
  triggerSource: S(i18n.t("editor:argSemantics.s_92")),
  condition: S(i18n.t("editor:argSemantics.s_93")),
  style: O(i18n.t("editor:argSemantics.s_94")),
  layout: O(i18n.t("editor:argSemantics.s_95")),
  breakpoint: S(i18n.t("editor:argSemantics.s_96")),
  bp: S(i18n.t("editor:argSemantics.s_97")),
  align: S(i18n.t("editor:argSemantics.s_98")),
  distribute: S(i18n.t("editor:argSemantics.s_99")),
  sizeRef: S(i18n.t("editor:argSemantics.s_100")),
  windowLabel: S(i18n.t("editor:argSemantics.s_101")),
  dir: S(i18n.t("editor:argSemantics.s_102")),
  entry: S(i18n.t("editor:argSemantics.s_103")),
  referenceDir: S(i18n.t("editor:argSemantics.s_104")),
  framework: S(i18n.t("editor:argSemantics.s_105")),
  action: S(i18n.t("editor:argSemantics.s_106")),
  content: S(i18n.t("editor:argSemantics.s_107")),
  tag: S(i18n.t("editor:argSemantics.s_108")),
  date: S(i18n.t("editor:argSemantics.s_109")),
  latestOnly: S(i18n.t("editor:argSemantics.s_110")),

};

/**
 * 同名参数在不同动作里含义不同 —— 只在这里覆盖，避免把一张按名字索引的表写歪。
 * `view_set_path.path` 与 `component_field_set.*` 是外部 Agent 最容易写错的两处。
 */
export const ARG_ACTION_OVERRIDES: Record<string, ArgSemantic> = {
  "view_set_path.path": S(VIEW_PATH_RULES, {
    examples: ["/", "/projects", "/zh/about/"],
    pattern: "^[^\\\\\\u0000-\\u001f\\u007f]*$",
  }),
  "component_field_set.path": S(FIELD_PATH_RULES, {
    examples: ["0.link", "1.href", "2.children.0.href"],
  }),
  "component_field_set.field": S(
    i18n.t("editor:argSemantics.s_111") +
    i18n.t("editor:argSemantics.s_112") +
    i18n.t("editor:argSemantics.s_113") +
    i18n.t("editor:argSemantics.s_114") +
    i18n.t("editor:argSemantics.s_115"),
    { examples: ["items", "menuItems"] },
  ),
  "component_field_set.value": {
    type: ANY,
    description: i18n.t("editor:argSemantics.description_116"),
    examples: ["https://apps.microsoft.com/detail/9NN9316C8F8K", "url", "view_projects"],
  },
  "component_config_set.patch": O(
    i18n.t("editor:argSemantics.s_117") +
    "{link:'https://apps.microsoft.com/detail/9NN9316C8F8K', linkType:'url', linkTarget:'_blank', sourceUrl:'https://apps.microsoft.com/detail/9NN9316C8F8K'}。" +
    i18n.t("editor:argSemantics.s_118") +
    i18n.t("editor:argSemantics.s_119"),
    {
      examples: [
        {
          link: "https://apps.microsoft.com/detail/9NN9316C8F8K",
          linkType: "url",
          linkTarget: "_blank",
        },
      ],
    },
  ),
};

/** 未知参数名不该静默变成假语义：如实标注「未收录」，让契约测试能扫出来。 */
export function argSchemaOfKey(action: string, key: string): Record<string, unknown> {
  const sem: ArgSemantic | undefined =
    ARG_ACTION_OVERRIDES[`${action}.${key}`] ??
    ARG_SEMANTICS[key] ??
    { type: "string", description: i18n.t(`editor:argSemantics.t_120`, { p0: key }) };
  const out: Record<string, unknown> = { type: sem.type, description: sem.description };
  if (sem.enum) out.enum = sem.enum;
  if (sem.examples) out.examples = sem.examples;
  if (sem.pattern) out.pattern = sem.pattern;
  if (sem.minimum !== undefined) out.minimum = sem.minimum;
  if (sem.maximum !== undefined) out.maximum = sem.maximum;
  if (sem.items) out.items = sem.items;
  return out;
}
