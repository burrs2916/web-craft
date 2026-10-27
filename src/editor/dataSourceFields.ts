import type { ConfigField } from "../types/editor";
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
  label: "全局数据源",
  type: "global-datasource",
  group: "数据源",
  help: "绑定后本组件数据来自该全局数据源，忽略下方自带静态/接口配置",
};

/** 数据模式字段（绑定全局源后隐藏） */
const dataModeField: ConfigField = {
  key: "dataMode",
  label: "数据模式",
  type: "select",
  group: "数据源",
  options: [
    { label: "静态数据", value: "static" },
    { label: "接口读取", value: "api" },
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
      label: "API 地址",
      type: "text",
      group: "数据源",
      hidden,
      placeholder: "https://api.example.com/metrics",
      help: "完整地址直连；相对路径自动拼接全局 baseUrl",
    },
    {
      key: "apiPath",
      label: "接口路径",
      type: "text",
      group: "数据源",
      hidden,
      placeholder: "metrics/summary",
      help: "与全局 baseUrl 拼接；填写完整 API 地址时可留空",
    },
    {
      key: "apiMethod",
      label: "请求方式",
      type: "select",
      group: "数据源",
      hidden,
      options: [
        { label: "GET", value: "GET" },
        { label: "POST", value: "POST" },
      ],
    },
    {
      key: "apiDataPath",
      label: "数据路径",
      type: "text",
      group: "数据源",
      hidden,
      placeholder: "data.list 或 items",
      help: "从接口响应取值，支持点路径",
    },
    {
      key: "apiHeaders",
      label: "请求头",
      type: "map-editor",
      group: "数据源",
      hidden,
      placeholder: "Header 名",
    },
    {
      key: "apiBody",
      label: "请求体",
      type: "map-editor",
      group: "数据源",
      hidden,
      placeholder: "字段名",
    },
    {
      key: "apiInterval",
      label: "轮询间隔(秒)",
      type: "number",
      min: 0,
      group: "数据源",
      hidden,
      help: "0 表示仅加载一次，大于 0 则周期性刷新",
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
    label: "静态数据",
    type: "json-data",
    group: "数据源",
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
      label: "标签字段名",
      type: "text",
      group: "数据源",
      hidden,
      placeholder: "如 name（默认 label|title|text|name）",
      help: "接口返回里「节点显示名」的字段名；留空回落默认别名",
    },
    {
      key: "apiValueField",
      label: "值字段名",
      type: "text",
      group: "数据源",
      hidden,
      placeholder: "如 id（默认取 value）",
      help: "节点业务主键字段名；留空用 rec.value",
    },
    {
      key: "apiChildrenField",
      label: "子节点字段名",
      type: "text",
      group: "数据源",
      hidden,
      placeholder: "如 subItems（默认 children|nodes|items）",
      help: "子节点数组字段名；留空回落默认别名",
    },
    {
      key: "apiLeafField",
      label: "叶子判定字段名",
      type: "text",
      group: "数据源",
      hidden,
      placeholder: "如 leaf（默认 isLeaf）",
      help: "声明节点是否为叶子的字段名；留空用 rec.isLeaf",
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
      label: "虚拟滚动",
      type: "toggle",
      group: "虚拟化",
      help: "开启后只渲染可视窗口内的行，上万个节点也不卡；行高将固定，且节点连接线不可用（窗口化按独立行渲染，画不出跨行连续线）",
    },
    {
      key: "virtualRowHeight",
      label: "行高",
      type: "number",
      min: 16,
      max: 80,
      group: "虚拟化",
      hidden: hideRowHeight,
      help: "虚拟滚动必须固定行高才能算位置；改动会影响所有行的位置",
    },
    {
      key: "overscan",
      label: "缓冲行数",
      type: "number",
      min: 0,
      max: 20,
      group: "虚拟化",
      hidden: noVirtual,
      help: "视口上下各多渲染几行，快速滚动不易白屏；越大越吃性能",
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
      label: "子节点接口地址",
      type: "text",
      group: "懒加载",
      placeholder: "如 /api/tree/children?value={value}",
      help: "开启懒加载：展开节点时才按此地址拉它的子层。支持占位符 {key}=节点键路径、{value}=节点值、{label}=节点标签，自动 URL 编码；留空则整棵树一次性取完",
    },
    {
      key: "lazyMethod",
      label: "请求方法",
      type: "select",
      group: "懒加载",
      hidden: hasLazy,
      options: [
        { label: "GET", value: "GET" },
        { label: "POST", value: "POST" },
      ],
    },
    {
      key: "lazyHeaders",
      label: "请求头",
      type: "map-editor",
      group: "懒加载",
      hidden: hasLazy,
      placeholder: "Header 名",
      help: "逐行填写请求头名与值，无需手写 JSON；留空则不附加额外请求头",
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
      label: "拖拽写回接口",
      type: "text",
      group: "拖拽写回",
      hidden: apiOff,
      placeholder: "如 /api/tree/move",
      help: "接口模式下拖拽节点后，把移动增量同步到此接口（{action:\"move\", nodeId, parentId, index}，节点用业务主键）；留空 = 只改前端显示，不回写服务器",
      // 本字段带 placeholder → 面板不渲染 help ⓘ（白名单排除），diagnose 是唯一常驻可见通道。
      // 故把"写回契约"以 info 级在此常驻说明：替代被抑制的 help，避免用户踩 200 契约 / 编辑区预览盲区。
      diagnose: (c) => {
        if ((c.dataMode ?? "static") !== "api") return null;
        return {
          level: "info",
          text: "写回仅在发布/预览生效，编辑区拖拽只改本地预览不回写；认证复用「数据源」组鉴权开关；后端须先落库再返 200（200 即视为成功）。",
          detail: "留空 = 纯前端拖拽不回写。节点以业务主键（value）发送，根层 parentId 为空串；请求体见下方「请求体模板」。",
        };
      },
    },
    {
      key: "apiSaveMethod",
      label: "请求方法",
      type: "select",
      group: "拖拽写回",
      hidden: (c) => apiOff(c) || noSave(c),
      options: [
        { label: "POST", value: "POST" },
        { label: "PUT", value: "PUT" },
        { label: "PATCH", value: "PATCH" },
      ],
      help: "默认 POST",
    },
    {
      key: "apiSaveBody",
      label: "请求体模板",
      type: "textarea",
      group: "拖拽写回",
      hidden: (c) => apiOff(c) || noSave(c),
      placeholder: '{"action":"move","nodeId":"{nodeId}","parentId":"{parentId}","index":{index}}',
      help: "留空 = 用默认增量体（开箱即用）。自定义模板支持占位符 {nodeId}/{parentId}/{index}（新位置）；解析失败自动回落默认体",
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
            text: "请求体模板不是合法 JSON，拖拽写回将回落默认增量体",
            detail: "占位符 {nodeId}/{parentId}/{index} 等替换后再 JSON.parse。默认体：{\"action\":\"move\",\"nodeId\":\"{nodeId}\",\"parentId\":\"{parentId}\",\"index\":{index}}",
          };
        }
      },
    },
    // P2-4：写回认证与取数认证解耦（2026-10-17 审计）。默认 null = 跟随站点全局开关
    // （与取数认证同口径）；显式 true/false 独立控制写回请求的 Token 注入。
    // 用例：公开读 + 认证写（或反之）现在可分设，不必再被取数认证绑架。
    authEnabledField({
      key: "apiSaveAuth",
      label: "写回认证",
      group: "拖拽写回",
      hidden: (c) => apiOff(c) || noSave(c),
      help: "写回请求（拖拽同步服务器）的 Token 注入策略；默认跟随站点全局，与上方「数据源」组的取数认证互不干扰，可单独设为强制注入或不注入",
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
    label: "显隐模式",
    type: "select",
    group: "数据感知",
    options: [
      { label: "始终显示", value: "always" },
      { label: "接口驱动", value: "api" },
    ],
    help: "接口驱动：轮询下方接口，按结果自动显示/隐藏本组件",
  },
  {
    key: "bindUrl",
    label: "探测接口地址",
    type: "text",
    group: "数据感知",
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    placeholder: "https://api.example.com/status",
    help: "完整地址直连；相对路径自动拼接全局 baseUrl",
  },
  {
    key: "bindMethod",
    label: "请求方式",
    type: "select",
    group: "数据感知",
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    options: [
      { label: "GET", value: "GET" },
      { label: "POST", value: "POST" },
    ],
  },
  {
    key: "bindHeaders",
    label: "请求头(JSON)",
    type: "text",
    group: "数据感知",
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    placeholder: '{"X-Org":"demo"}',
  },
  {
    key: "bindBody",
    label: "请求体(JSON)",
    type: "text",
    group: "数据感知",
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    placeholder: '{"id":1}',
  },
  {
    key: "bindInterval",
    label: "轮询间隔(秒)",
    type: "number",
    min: 0,
    group: "数据感知",
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    help: "0 = 仅探测一次，大于 0 则周期性刷新显隐状态",
  },
  // 认证接入三态（与内容数据源同一份选项与解析函数，见 data/authMode.ts）：
  // 此前这里是两态 toggle，缺省渲染成 OFF，而运行时把 `undefined` 当"不带 Token" ——
  // 面板无法表达"跟随站点全局"这一最常用意图，站点全局开启时两边观感还会相反。
  authEnabledField({
    key: "bindAuthEnabled",
    group: "数据感知",
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    help: "与内容数据源同一口径：跟随站点全局 / 强制注入 / 公开接口明确不带",
  }),
];

/** 加载感知显隐（骨架屏 / 加载动画）：接口成功返回即隐藏 */
export const bindVisibilitySchemaFields: ConfigField[] = [
  ...bindVisibilityBaseFields,
  {
    key: "hideOnError",
    label: "请求失败隐藏",
    type: "toggle",
    group: "数据感知",
    defaultValue: false,
    help: "开：探测失败时隐藏本组件；关：失败时继续显示",
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
  },
];

/** 空态感知显隐（空态占位）：按判空规则决定显示/隐藏 */
export const bindEmptyStateSchemaFields: ConfigField[] = [
  ...bindVisibilityBaseFields,
  {
    key: "bindDataPath",
    label: "数据路径",
    type: "text",
    group: "数据感知",
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    placeholder: "data.list",
    help: "从接口响应取值用于判空，支持点路径；留空用整个响应",
  },
  {
    key: "emptyWhen",
    label: "判空规则",
    type: "select",
    group: "数据感知",
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
    options: [
      { label: "空值/空对象", value: "emptyValue" },
      { label: "空数组", value: "emptyArray" },
      { label: "等于 0", value: "zero" },
      { label: "为假值", value: "falsy" },
    ],
  },
  {
    key: "showWhenEmpty",
    label: "空值显示",
    type: "toggle",
    group: "数据感知",
    defaultValue: true,
    help: "开：返回值算空则显示占位；关：算空则隐藏",
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
  },
  {
    key: "hideOnError",
    label: "请求失败隐藏",
    type: "toggle",
    group: "数据感知",
    defaultValue: true,
    help: "开：探测失败时隐藏占位；关：失败时继续显示",
    hidden: (c) => (c.visibilityMode ?? "always") !== "api",
  },
];