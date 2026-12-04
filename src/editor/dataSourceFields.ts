import type { ConfigField } from "../types/editor";
import i18n from "../core/i18n";
import { authEnabledField } from "./data/authMode";
import { describeDataMode } from "./data/apiMode";

/* ──────────────────────────────────────────────
 * 显隐条件（多字段共享，避免重复手写）
 * ────────────────────────────────────────────── */

/** 是否绑定了某个全局数据源（绑定后隐藏本组件自带数据配置） */
const isBoundToGlobal = (c: Record<string, unknown>) => Boolean(c.dataSourceId);

/** 本地 API 字段是否隐藏：绑定全局源，或当前非 API 模式 */
const isLocalApiHidden = (c: Record<string, unknown>) =>
  isBoundToGlobal(c) || (c.dataMode ?? "static") !== "api";

/** 静态数据字段是否隐藏：绑定全局源，或当前非静态模式 */
const isLocalStaticHidden = (c: Record<string, unknown>) =>
  isBoundToGlobal(c) || (c.dataMode ?? "static") !== "static";

/* ──────────────────────────────────────────────
 * 公共字段
 * ────────────────────────────────────────────── */

/** 全局数据源绑定字段（组件通过它绑定场景级数据源，绑定后忽略自带数据） */
const globalDataSourceField: ConfigField = {
  key: "dataSourceId",
  label: i18n.t("editor:dataSourceFields.label_1"),
  type: "global-datasource",
  group: i18n.t("editor:dataSourceFields.group_2"),
  help: i18n.t("editor:dataSourceFields.help_3"),
};

/** 数据模式字段（绑定全局源后隐藏） */
const dataModeField: ConfigField = {
  key: "dataMode",
  label: i18n.t("editor:dataSourceFields.label_4"),
  type: "select",
  group: i18n.t("editor:dataSourceFields.group_5"),
  options: [
    { label: i18n.t("editor:dataSourceFields.label_6"), value: "static" },
    { label: i18n.t("editor:dataSourceFields.label_7"), value: "api" },
  ],
  hidden: isBoundToGlobal,
  // 选了「接口读取」就得让用户立刻看见它够不够得着（地址没配 → 其实还在按静态渲染）。
  // 口径与画布提示条同源（data/apiMode.describeDataMode），勿在此另写文案。
  diagnose: (c) => describeDataMode(c),
};

/**
 * 接口取数字段组（apiUrl/apiPath/apiMethod/apiDataPath/apiHeaders/apiBody/apiInterval/authEnabled）。
 * 供"展示数据型"与"条目型"组件复用；每个字段仅在未绑定全局源且处于 API 模式时暴露。
 */
function apiFields(hidden: (c: Record<string, unknown>) => boolean): ConfigField[] {
  return [
    {
      key: "apiUrl",
      label: i18n.t("editor:dataSourceFields.label_8"),
      type: "text",
      group: i18n.t("editor:dataSourceFields.group_9"),
      hidden,
      placeholder: "https://api.example.com/metrics",
      help: i18n.t("editor:dataSourceFields.help_10"),
    },
    {
      key: "apiPath",
      label: i18n.t("editor:dataSourceFields.label_11"),
      type: "text",
      group: i18n.t("editor:dataSourceFields.group_12"),
      hidden,
      placeholder: "metrics/summary",
      help: i18n.t("editor:dataSourceFields.help_13"),
    },
    {
      key: "apiMethod",
      label: i18n.t("editor:dataSourceFields.label_14"),
      type: "select",
      group: i18n.t("editor:dataSourceFields.group_15"),
      hidden,
      options: [
        { label: "GET", value: "GET" },
        { label: "POST", value: "POST" },
      ],
    },
    {
      key: "apiDataPath",
      label: i18n.t("editor:dataSourceFields.label_16"),
      type: "text",
      group: i18n.t("editor:dataSourceFields.group_17"),
      hidden,
      placeholder: i18n.t("editor:dataSourceFields.placeholder_18"),
      help: i18n.t("editor:dataSourceFields.help_19"),
    },
    {
      key: "apiHeaders",
      label: i18n.t("editor:dataSourceFields.label_20"),
      type: "map-editor",
      group: i18n.t("editor:dataSourceFields.group_21"),
      hidden,
      placeholder: i18n.t("editor:dataSourceFields.placeholder_22"),
    },
    {
      key: "apiBody",
      label: i18n.t("editor:dataSourceFields.label_23"),
      type: "map-editor",
      group: i18n.t("editor:dataSourceFields.group_24"),
      hidden,
      placeholder: i18n.t("editor:dataSourceFields.placeholder_25"),
    },
    {
      key: "apiInterval",
      label: i18n.t("editor:dataSourceFields.label_26"),
      type: "number",
      min: 0,
      group: i18n.t("editor:dataSourceFields.group_27"),
      hidden,
      help: i18n.t("editor:dataSourceFields.help_28"),
    },
    // 认证接入三态：跟随站点全局 / 强制注入 / 明确不注入（口径见 data/authMode.ts）
    authEnabledField({ hidden }),
  ];
}

/**
 * 共享的数据源字段组：静态/接口两种模式，与 useApiDataFetch 运行时能力对应。
 * 供表格/列表/树等"展示数据型"组件复用，避免各组件重复维护。
 * 使用：在组件 configSchema 里展开 ...dataSourceSchemaFields
 */
export const dataSourceSchemaFields: ConfigField[] = [
  globalDataSourceField,
  dataModeField,
  {
    key: "staticData",
    label: i18n.t("editor:dataSourceFields.label_29"),
    type: "json-data",
    group: i18n.t("editor:dataSourceFields.group_30"),
    hidden: isLocalStaticHidden,
  },
  ...apiFields(isLocalApiHidden),
];

/**
 * 树家族专属「接口字段映射」字段组（apiLabelField / apiValueField / apiChildrenField / apiLeafField）。
 *
 * 解决痛点：后端接口返回的树节点字段名千奇百怪（name vs label、subItems vs children、
 * leaf vs isLeaf…），过去只能用别名兼容（label|title|text|name、children|nodes|items），
 * 遇到不在这套别名里的字段就丢。这四个映射键让树组件能吃**任意形状**的后端返回。
 *
 * 设计铁律（与 panel-honesty 一致）：
 *  - 全部可选；全空 → buildTreeFieldMap 返回 undefined → 回落既有别名兼容（零影响）。
 *  - 仅在 API 模式且未绑定全局源时暴露（静态树由树编辑器产出规范键，无需映射）。
 *  - 仅树家族用（表格靠列定义 + apiDataPath 已能消费任意形状，不引入）。
 */
export const treeApiFieldMapFields: ConfigField[] = (() => {
  const hidden = (c: Record<string, unknown>) =>
    isBoundToGlobal(c) || (c.dataMode ?? "static") !== "api";
  return [
    {
      key: "apiLabelField",
      label: i18n.t("editor:dataSourceFields.label_31"),
      type: "text",
      group: i18n.t("editor:dataSourceFields.group_32"),
      hidden,
      placeholder: i18n.t("editor:dataSourceFields.placeholder_33"),
      help: i18n.t("editor:dataSourceFields.help_34"),
    },
    {
      key: "apiValueField",
      label: i18n.t("editor:dataSourceFields.label_35"),
      type: "text",
      group: i18n.t("editor:dataSourceFields.group_36"),
      hidden,
      placeholder: i18n.t("editor:dataSourceFields.placeholder_37"),
      help: i18n.t("editor:dataSourceFields.help_38"),
    },
    {
      key: "apiChildrenField",
      label: i18n.t("editor:dataSourceFields.label_39"),
      type: "text",
      group: i18n.t("editor:dataSourceFields.group_40"),
      hidden,
      placeholder: i18n.t("editor:dataSourceFields.placeholder_41"),
      help: i18n.t("editor:dataSourceFields.help_42"),
    },
    {
      key: "apiLeafField",
      label: i18n.t("editor:dataSourceFields.label_43"),
      type: "text",
      group: i18n.t("editor:dataSourceFields.group_44"),
      hidden,
      placeholder: i18n.t("editor:dataSourceFields.placeholder_45"),
      help: i18n.t("editor:dataSourceFields.help_46"),
    },
  ];
})();

/**
 * 树家族专属「虚拟滚动」字段组（virtual / virtualRowHeight / overscan）。
 *
 * 2026-10-19 虚拟化下沉：虚拟滚动不再是独立组件（tree-virtual）的特权，
 * 而是树家族各变体可按需开启的**渲染层能力**（参照 ExtJS BufferedRenderer：
 * grid/tree 全共享一层缓冲渲染，而非单列组件）。
 *
 * 设计铁律（与 panel-honesty 一致）：
 *  - `virtual` 是主开关，常显；行高/缓冲行数仅在开启后出现（渐进显隐，避免铺一排用不到的配置）；
 *  - `rowHeightAlways` 变体：行高本就是该组件常驻配置的（tree-table 行高不随虚拟化消亡），
 *    行高字段常显、仅缓冲行数随开关显隐；
 *  - **字段不先于能力落地**：只有渲染层真消费 virtual 的组件才挂本组，
 *    未挂的组件（tree-draggable 放置测距 / tree-transfer 双栏场景）不出现该组，杜绝假控件。
 *
 * 交叉约束（由各组件注册处另行处理）：virtual 开启时，
 *  - 树族 rowHeight（0=自适应）字段隐藏——虚拟化强制固定行高，两个行高字段同屏即假控件；
 *  - showLine/lineColor 隐藏——连续连接线跨行绘制与「只渲染可视窗口」冲突。
 */
export function treeVirtualFields(opts?: { rowHeightAlways?: boolean }): ConfigField[] {
  const noVirtual = (c: Record<string, unknown>) => c.virtual !== true;
  // rowHeightAlways：行高常显（tree-table 语义：行高是常驻配置，与虚拟化开关无关）
  const hideRowHeight = opts?.rowHeightAlways ? () => false : noVirtual;
  return [
    {
      key: "virtual",
      label: i18n.t("editor:dataSourceFields.label_47"),
      type: "toggle",
      group: i18n.t("editor:dataSourceFields.group_48"),
      help: i18n.t("editor:dataSourceFields.help_49"),
    },
    {
      key: "virtualRowHeight",
      label: i18n.t("editor:dataSourceFields.label_50"),
      type: "number",
      min: 16,
      max: 80,
      group: i18n.t("editor:dataSourceFields.group_51"),
      hidden: hideRowHeight,
      help: i18n.t("editor:dataSourceFields.help_52"),
    },
    {
      key: "overscan",
      label: i18n.t("editor:dataSourceFields.label_53"),
      type: "number",
      min: 0,
      max: 20,
      group: i18n.t("editor:dataSourceFields.group_54"),
      hidden: noVirtual,
      help: i18n.t("editor:dataSourceFields.help_55"),
    },
  ];
}

/**
 * 树家族专属「懒加载」字段组（lazyUrl / lazyMethod / lazyHeaders）。
 *
 * 让任意树变体都能按需拉子层（此前只有 tree-async 内置）。字段语义与 tree-async 完全一致：
 *  - lazyUrl 非空 → 该树开启懒加载；展开「无 children 且非 isLeaf」的节点时按模板请求子层。
 *  - 支持 {key}/{value}/{label} 占位符，自动 URL 编码。
 *
 * 易用性（渐进显隐）：lazyUrl 是主开关，常显；lazyMethod / lazyHeaders 仅在 lazyUrl 非空时才出现，
 * 避免一上来就铺一排用不到的配置项。
 */
export const treeLazyFields: ConfigField[] = (() => {
  const hasLazy = (c: Record<string, unknown>) => String(c.lazyUrl ?? "").trim().length === 0;
  return [
    {
      key: "lazyUrl",
      label: i18n.t("editor:dataSourceFields.label_56"),
      type: "text",
      group: i18n.t("editor:dataSourceFields.group_57"),
      placeholder: i18n.t("editor:dataSourceFields.placeholder_58"),
      help: i18n.t("editor:dataSourceFields.help_59"),
    },
    {
      key: "lazyMethod",
      label: i18n.t("editor:dataSourceFields.label_60"),
      type: "select",
      group: i18n.t("editor:dataSourceFields.group_61"),
      hidden: hasLazy,
      options: [
        { label: "GET", value: "GET" },
        { label: "POST", value: "POST" },
      ],
    },
    {
      key: "lazyHeaders",
      label: i18n.t("editor:dataSourceFields.label_62"),
      type: "map-editor",
      group: i18n.t("editor:dataSourceFields.group_63"),
      hidden: hasLazy,
      placeholder: i18n.t("editor:dataSourceFields.placeholder_64"),
      help: i18n.t("editor:dataSourceFields.help_65"),
    },
  ];
})();

/**
 * 树家族专属「拖拽写回」字段组（apiSaveUrl / apiSaveMethod / apiSaveBody）。
 *
 * 仅 tree-draggable（拖拽树）消费：接口模式下拖拽调整结构后，把移动增量同步回服务器
 * （约定 {action:"move", nodeId, parentId, index}，nodeId/parentId 发节点稳定 id value）。
 *
 * 易用性（与 treeLazyFields 同范式）：apiSaveUrl 是主开关，常显；Method / Body 仅在
 * apiSaveUrl 非空时才出现。apiSaveUrl 留空 = 纯本地拖拽不报错（默认行为，零回归）。
 * 仅接口模式暴露：静态模式数据不出浏览器，写回无落点。
 */
export const treeSaveFields: ConfigField[] = (() => {
  const noSave = (c: Record<string, unknown>) => String(c.apiSaveUrl ?? "").trim().length === 0;
  const apiOff = (c: Record<string, unknown>) => (c.dataMode ?? "static") !== "api";
  return [
    {
      key: "apiSaveUrl",
      label: i18n.t("editor:dataSourceFields.label_66"),
      type: "text",
      group: i18n.t("editor:dataSourceFields.group_67"),
      hidden: apiOff,
      placeholder: i18n.t("editor:dataSourceFields.placeholder_68"),
      help: i18n.t("editor:dataSourceFields.help_69"),
      // 本字段带 placeholder → 面板不渲染 help ⓘ（白名单排除），diagnose 是唯一常驻可见通道。
      // 故把"写回契约"以 info 级在此常驻说明：替代被抑制的 help，避免用户踩 200 契约 / 编辑区预览盲区。
      diagnose: (c) => {
        if ((c.dataMode ?? "static") !== "api") return null;
        return {
          level: "info",
          text: i18n.t("editor:dataSourceFields.text_71"),
          detail: i18n.t("editor:dataSourceFields.detail_72"),
        };
      },
    },
    {
      key: "apiSaveMethod",
      label: i18n.t("editor:dataSourceFields.label_73"),
      type: "select",
      group: i18n.t("editor:dataSourceFields.group_74"),
      hidden: (c) => apiOff(c) || noSave(c),
      options: [
        { label: "POST", value: "POST" },
        { label: "PUT", value: "PUT" },
        { label: "PATCH", value: "PATCH" },
      ],
      help: i18n.t("editor:dataSourceFields.help_75"),
    },
    {
      key: "apiSaveBody",
      label: i18n.t("editor:dataSourceFields.label_76"),
      type: "textarea",
      group: i18n.t("editor:dataSourceFields.group_77"),
      hidden: (c) => apiOff(c) || noSave(c),
      placeholder: '{"action":"move","nodeId":"{nodeId}","parentId":"{parentId}","index":{index}}',
      help: i18n.t("editor:dataSourceFields.help_78"),
      // 本字段带 placeholder → help ⓘ 不渲染。模板写错会被静默回落默认体（替掉静默降级用 diagnose 说破）：
      // 用占位符裸文本同构替换（与 tree-draggable.ts buildSavePayload 一致）后试 JSON.parse，失败才 warn。
      diagnose: (c) => {
        const raw = String(c.apiSaveBody ?? "").trim();
        if (!raw) return null;
        const sample = raw
          .replace(/\{nodeId\}/g, "NODE")
          .replace(/\{parentId\}/g, "PARENT")
          .replace(/\{index\}/g, "0")
          .replace(/\{fromKey\}/g, "from")
          .replace(/\{toParentKey\}/g, "toparent");
        try {
          JSON.parse(sample);
          return null;
        } catch (e) {
          return {
            level: "warn",
            text: i18n.t("editor:dataSourceFields.text_79"),
            detail: i18n.t("editor:dataSourceFields.detail_80"),
          };
        }
      },
    },
    // P2-4：写回认证与取数认证解耦（2026-10-17 审计）。默认 null = 跟随站点全局开关
    // （与取数认证同口径）；显式 true/false 独立控制写回请求的 Token 注入。
    // 用例：公开读 + 认证写（或反之）现在可分设，不必再被取数认证绑架。
    authEnabledField({
      key: "apiSaveAuth",
      label: i18n.t("editor:dataSourceFields.label_81"),
      group: i18n.t("editor:dataSourceFields.group_82"),
      hidden: (c) => apiOff(c) || noSave(c),
      help: i18n.t("editor:dataSourceFields.help_83"),
    }),
  ];
})();

/**
 * 条目型组件（面包屑/步骤条/时间线等）的数据源字段组：
 * 结构与 dataSourceSchemaFields 一致，但移除「静态数据」泛化表格入口——
 * 这类组件的内容由 itemFields 专用编辑器（如 面包屑项）承载，不再暴露 staticData，
 * 避免与内容组形成两个互相打架的数据入口。同时支持绑定全局数据源：
 * 当绑定全局静态源时，以该源的静态数据驱动条目。
 * 静态数据即"内容组条目"，接口读取时仍走 api* 与认证，语义与复用的 useApiDataFetch 一致。
 */
export const dataSourceSchemaFieldsNoStatic: ConfigField[] = [
  globalDataSourceField,
  dataModeField,
  ...apiFields(isLocalApiHidden),
];

/**
 * 共享的"数据感知显隐"基础字段：组件内容不渲染数据，而是轮询探测一个接口，
 * 据此决定自身显示/隐藏（骨架屏 / 加载动画 / 空态占位）。
 * bind* 前缀区分"探测配置"与内容数据源；URL/请求头/认证/请求体规则与统一取数骨架一致。
 */
const bindVisibilityBaseFields: ConfigField[] = [
  {
    key: "visibilityMode",
    label: i18n.t("editor:dataSourceFields.label_84"),
    type: "select",
    group: i18n.t("editor:dataSourceFields.group_85"),
    options: [
      { label: i18n.t("editor:dataSourceFields.label_86"), value: "always" },
      { label: i18n.t("editor:dataSourceFields.label_87"), value: "api" },
    ],
    help: i18n.t("editor:dataSourceFields.help_88"),
  },
  {
    key: "bindUrl",
    label: i18n.t("editor:dataSourceFields.label_89"),
    type: "text",
    group: i18n.t("editor:dataSourceFields.group_90"),
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    placeholder: "https://api.example.com/status",
    help: i18n.t("editor:dataSourceFields.help_91"),
  },
  {
    key: "bindMethod",
    label: i18n.t("editor:dataSourceFields.label_92"),
    type: "select",
    group: i18n.t("editor:dataSourceFields.group_93"),
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    options: [
      { label: "GET", value: "GET" },
      { label: "POST", value: "POST" },
    ],
  },
  {
    key: "bindHeaders",
    label: i18n.t("editor:dataSourceFields.label_94"),
    type: "text",
    group: i18n.t("editor:dataSourceFields.group_95"),
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    placeholder: '{"X-Org":"demo"}',
  },
  {
    key: "bindBody",
    label: i18n.t("editor:dataSourceFields.label_96"),
    type: "text",
    group: i18n.t("editor:dataSourceFields.group_97"),
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    placeholder: '{"id":1}',
  },
  {
    key: "bindInterval",
    label: i18n.t("editor:dataSourceFields.label_98"),
    type: "number",
    min: 0,
    group: i18n.t("editor:dataSourceFields.group_99"),
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    help: i18n.t("editor:dataSourceFields.help_100"),
  },
  // 认证接入三态（与内容数据源同一份选项与解析函数，见 data/authMode.ts）：
  // 此前这里是两态 toggle，缺省渲染成 OFF，而运行时把 `undefined` 当"不带 Token" ——
  // 面板无法表达"跟随站点全局"这一最常用意图，站点全局开启时两边观感还会相反。
  authEnabledField({
    key: "bindAuthEnabled",
    group: i18n.t("editor:dataSourceFields.group_101"),
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    help: i18n.t("editor:dataSourceFields.help_102"),
  }),
];

/** 加载感知显隐（骨架屏 / 加载动画）：接口成功返回即隐藏 */
export const bindVisibilitySchemaFields: ConfigField[] = [
  ...bindVisibilityBaseFields,
  {
    key: "hideOnError",
    label: i18n.t("editor:dataSourceFields.label_103"),
    type: "toggle",
    group: i18n.t("editor:dataSourceFields.group_104"),
    defaultValue: false,
    help: i18n.t("editor:dataSourceFields.help_105"),
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
  },
];

/** 空态感知显隐（空态占位）：按判空规则决定显示/隐藏 */
export const bindEmptyStateSchemaFields: ConfigField[] = [
  ...bindVisibilityBaseFields,
  {
    key: "bindDataPath",
    label: i18n.t("editor:dataSourceFields.label_106"),
    type: "text",
    group: i18n.t("editor:dataSourceFields.group_107"),
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    placeholder: "data.list",
    help: i18n.t("editor:dataSourceFields.help_108"),
  },
  {
    key: "emptyWhen",
    label: i18n.t("editor:dataSourceFields.label_109"),
    type: "select",
    group: i18n.t("editor:dataSourceFields.group_110"),
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    options: [
      { label: i18n.t("editor:dataSourceFields.label_111"), value: "emptyValue" },
      { label: i18n.t("editor:dataSourceFields.label_112"), value: "emptyArray" },
      { label: i18n.t("editor:dataSourceFields.label_113"), value: "zero" },
      { label: i18n.t("editor:dataSourceFields.label_114"), value: "falsy" },
    ],
  },
  {
    key: "showWhenEmpty",
    label: i18n.t("editor:dataSourceFields.label_115"),
    type: "toggle",
    group: i18n.t("editor:dataSourceFields.group_116"),
    defaultValue: true,
    help: i18n.t("editor:dataSourceFields.help_117"),
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
  },
  {
    key: "hideOnError",
    label: i18n.t("editor:dataSourceFields.label_118"),
    type: "toggle",
    group: i18n.t("editor:dataSourceFields.group_119"),
    defaultValue: true,
    help: i18n.t("editor:dataSourceFields.help_120"),
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
  },
];
