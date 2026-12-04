/**
 * 事件与动作注册表
 * 定义组件可用的默认事件和可执行动作
 */
import type { ParamValueSource } from "../data/componentActionValues";
import i18n from "../../core/i18n";

export interface EventInfo {
  name: string;
  label: string;
  description: string;
}

export interface ActionInfo {
  name: string;
  label: string;
  description: string;
  /** 该动作需要的参数定义 */
  paramsSchema?: ParamField[];
  /**
   * 动作作用域（P1-10 甲 · 组件级动作机制）：
   * - `builtin`（缺省）= 系统级动作，与目标组件类型无关，任何组件都能当目标。
   * - `component` = 组件动作，只对 `componentTypes` 里列出的组件类型成立。
   *   两者必须分开：把组件动作混进系统动作表 = 让 Agent 往普通文本框上「打开弹窗」。
   */
  scope?: "builtin" | "component";
  /** 组件动作适用的组件类型（scope==="component" 时有值） */
  componentTypes?: string[];
}

export interface ParamField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'boolean' | 'json' | 'scene' | 'view';
  options?: { label: string; value: string }[];
  placeholder?: string;
  required?: boolean;
  /**
   * 取值来源说明（P1-10 甲 · 组件动作）。
   * 组件动作的参数往往不是自由文本，而是**目标组件配置里的某个 id**
   * （弹窗的 modalId 来自 config.modals[].id、标签的 tabId 来自 config.tabs[].id）。
   * 不说清楚来源，外部 Agent 只能瞎编一个 id —— 编错的表现是「动作没反应」，极难自查。
   */
  source?: string;
  /**
   * 机读取值来源（层 3 V2）：把上面那句人话变成可执行枚举。
   * `event_actions_doc` 会按它从**当前场景的目标组件实例** config 里算出候选 id 列表，
   * 外部 Agent 不必瞎编 `modalId` / `tabId`。取值实现见 `editor/data/componentActionValues.ts`。
   * 必填参数必须声明 —— `componentActions.test.ts` 会逐个检查。
   */
  valuesFrom?: ParamValueSource;
}

/** 所有组件通用的默认事件 */
export const DEFAULT_EVENTS: EventInfo[] = [
  { name: 'onClick', label: i18n.t("editor:eventActionRegistry.label_1"), description: i18n.t("editor:eventActionRegistry.description_2") },
  { name: 'onDblClick', label: i18n.t("editor:eventActionRegistry.label_3"), description: i18n.t("editor:eventActionRegistry.description_4") },
  { name: 'onMouseEnter', label: i18n.t("editor:eventActionRegistry.label_5"), description: i18n.t("editor:eventActionRegistry.description_6") },
  { name: 'onMouseLeave', label: i18n.t("editor:eventActionRegistry.label_7"), description: i18n.t("editor:eventActionRegistry.description_8") },
];

/** 数据驱动事件类型（triggerSource='data'/'threshold'/'timer' 时使用） */
export const DATA_DRIVEN_EVENTS: EventInfo[] = [
  { name: 'onDataChange', label: i18n.t("editor:eventActionRegistry.label_9"), description: i18n.t("editor:eventActionRegistry.description_10") },
  { name: 'onThreshold', label: i18n.t("editor:eventActionRegistry.label_11"), description: i18n.t("editor:eventActionRegistry.description_12") },
  { name: 'onTimer', label: i18n.t("editor:eventActionRegistry.label_13"), description: i18n.t("editor:eventActionRegistry.description_14") },
  { name: 'onStateChange', label: i18n.t("editor:eventActionRegistry.label_15"), description: i18n.t("editor:eventActionRegistry.description_16") },
];

/** 输入类组件额外提供的源事件（事件名与发布端 mapEventName 直接对应，输入事件会冒泡到组件容器） */
export const FORM_INPUT_EVENTS: EventInfo[] = [
  { name: 'input', label: i18n.t("editor:eventActionRegistry.label_17"), description: i18n.t("editor:eventActionRegistry.description_18") },
  { name: 'change', label: i18n.t("editor:eventActionRegistry.label_19"), description: i18n.t("editor:eventActionRegistry.description_20") },
  { name: 'focus', label: i18n.t("editor:eventActionRegistry.label_21"), description: i18n.t("editor:eventActionRegistry.description_22") },
  { name: 'blur', label: i18n.t("editor:eventActionRegistry.label_23"), description: i18n.t("editor:eventActionRegistry.description_24") },
  { name: 'keyup', label: i18n.t("editor:eventActionRegistry.label_25"), description: i18n.t("editor:eventActionRegistry.description_26") },
];

/** 具备输入类事件的组件类型 */
const INPUT_COMPONENT_TYPES = new Set([
  'form-input',
  'form-textarea',
  'form-select',
  'form-slider',
  'form-rate',
  'auth-username',
  'auth-password',
  // 控制型开关：点击/回读翻转会派发冒泡 change（detail.value = 新状态）
  'switch',
]);

/**
 * 树形控件节点点击源事件。
 * 节点点击会冒泡派发 `node-click`（携带 label/value/key/href/blank/nodeAction），
 * 事件 tab 可集中编排"整棵树按 payload 触发动作"等最强大、最灵活玩法；
 * 节点自身的结构化 `nodeAction` 则走组件内直执行（最易用），两者互补。
 */
export const TREE_NODE_EVENTS: EventInfo[] = [
  {
    name: 'node-click',
    label: i18n.t("editor:eventActionRegistry.label_27"),
    description: i18n.t("editor:eventActionRegistry.description_28"),
  },
];

/** 树形控件类型前缀（13 类 tree-* 共用同一套节点动作语义） */
function isTreeComponent(type?: string): boolean {
  return !!type && type.startsWith('tree');
}

/** 获取事件列表（按触发源类型、组件类型过滤） */
export function getEventsForComponent(componentType?: string, triggerSource?: string): EventInfo[] {
  if (triggerSource && triggerSource !== 'interaction') {
    return [...DATA_DRIVEN_EVENTS];
  }
  if (componentType && INPUT_COMPONENT_TYPES.has(componentType)) {
    return [...DEFAULT_EVENTS, ...FORM_INPUT_EVENTS];
  }
  // 树形控件：在通用 onClick 之外，额外暴露节点级 node-click 源事件
  if (isTreeComponent(componentType)) {
    return [...DEFAULT_EVENTS, ...TREE_NODE_EVENTS];
  }
  return [...DEFAULT_EVENTS];
}

/**
 * 全部触发源 id（P1-10 丙）。
 *
 * 闸门侧（`gateEventBinding`）把 `triggerSource` 缺省当 `interaction`，
 * **非 interaction 的一律取同一张 `DATA_DRIVEN_EVENTS` 表** ⇒ 事件矩阵要如实
 * 反映这一点：四种数据类触发源共用同一批事件，不是各有各的表。
 */
export const TRIGGER_SOURCE_IDS = ['interaction', 'data', 'threshold', 'timer', 'state'] as const;

/**
 * **已实现可绑定**的触发源（UI 下拉 / Agent 词表 / 闸门白名单共用这一份）。
 *
 * `state` 虽在类型词表里，但两端都未接线：编辑端 `EventBindingEngine` 无订阅分支
 *（选了静默失效）、发布端 events.ts 只有注释占位 —— 暴露它就是造假控件。
 * 解锁条件：StateTriggerConfig 类型 + 引擎订阅 deviceStateMachine + 发布端状态通道，
 * 三者齐了才准回到这份名单。
 */
export const IMPLEMENTED_TRIGGER_SOURCE_IDS = ['interaction', 'data', 'threshold', 'timer'] as const;

/** state 触发源的统一拒绝/提示文案（闸门与 doc 共用，避免两处说法不一） */
export const STATE_TRIGGER_UNIMPLEMENTED_NOTE =
  i18n.t("editor:eventActionRegistry.s_29");

/**
 * 某组件类型在**每种触发源**下可用的源事件（P1-10 丙）。
 *
 * 必须复用 `getEventsForComponent` —— doc 与闸门同源，**doc 才不会列出
 * 实际绑不上的事件**（P1-10 的老毛病：传 componentType 时只给交互事件、
 * 不传时又缺表单/树形的特有事件，两种查法都不完整）。
 */
export function eventMatrixForType(componentType?: string): Array<{ triggerSource: string; events: EventInfo[] }> {
  // 只列**已实现**的触发源（doc 与闸门/下拉同源）：state 列进去 Agent/UI 就会去绑，
  // 绑了两端都不触发。类型词表仍在 TRIGGER_SOURCE_IDS，恢复实现时换回即可。
  return IMPLEMENTED_TRIGGER_SOURCE_IDS.map((triggerSource) => ({
    triggerSource,
    events: getEventsForComponent(componentType, triggerSource),
  }));
}

/**
 * 哪些组件类型带**额外交互事件**（表单输入类 + 树节点点击）—— P1-10 丙。
 *
 * 不带 componentType 查文档时，光看通用事件表会以为「输入框只有 onClick、
 * 树只有 onClick」⇒ 白白放弃能绑的交互面。
 */
export function componentTypesWithExtraEvents(): Array<{
  type: string;
  scope: 'exact' | 'prefix';
  events: EventInfo[];
}> {
  const out: Array<{ type: string; scope: 'exact' | 'prefix'; events: EventInfo[] }> = [];
  for (const type of [...INPUT_COMPONENT_TYPES].sort()) {
    out.push({ type, scope: 'exact', events: [...FORM_INPUT_EVENTS] });
  }
  out.push({ type: 'tree-*', scope: 'prefix', events: [...TREE_NODE_EVENTS] });
  return out;
}

/** 系统内置的可用动作 */
export const BUILTIN_ACTIONS: ActionInfo[] = [
  {
    name: 'navigateToScene',
    label: i18n.t("editor:eventActionRegistry.label_30"),
    description: i18n.t("editor:eventActionRegistry.description_31"),
    paramsSchema: [
      { key: 'sceneId', label: i18n.t("editor:eventActionRegistry.label_32"), type: 'scene', required: true },
      { key: 'viewId', label: i18n.t("editor:eventActionRegistry.label_33"), type: 'view' },
      {
        key: 'openMode',
        label: i18n.t("editor:eventActionRegistry.label_34"),
        type: 'select',
        options: [
          { label: i18n.t("editor:eventActionRegistry.label_35"), value: 'replace' },
          { label: i18n.t("editor:eventActionRegistry.label_36"), value: 'newWindow' },
          { label: i18n.t("editor:eventActionRegistry.label_37"), value: 'dialog' },
        ],
      },
      { key: 'variables', label: i18n.t("editor:eventActionRegistry.label_38"), type: 'json', placeholder: '{"key": "value"}' },
    ],
  },
  {
    name: 'navigate',
    label: i18n.t("editor:eventActionRegistry.label_39"),
    description: i18n.t("editor:eventActionRegistry.description_40"),
    paramsSchema: [
      { key: 'url', label: i18n.t("editor:eventActionRegistry.label_41"), type: 'text', required: true, placeholder: 'https://...' },
    ],
  },
  {
    name: 'highlight',
    label: i18n.t("editor:eventActionRegistry.label_42"),
    description: i18n.t("editor:eventActionRegistry.description_43"),
    paramsSchema: [
      { key: 'value', label: i18n.t("editor:eventActionRegistry.label_44"), type: 'boolean' },
    ],
  },
  {
    name: 'hide',
    label: i18n.t("editor:eventActionRegistry.label_45"),
    description: i18n.t("editor:eventActionRegistry.description_46"),
  },
  {
    name: 'show',
    label: i18n.t("editor:eventActionRegistry.label_47"),
    description: i18n.t("editor:eventActionRegistry.description_48"),
  },
  {
    name: 'toggleVisible',
    label: i18n.t("editor:eventActionRegistry.label_49"),
    description: i18n.t("editor:eventActionRegistry.description_50"),
  },
  {
    name: 'setData',
    label: i18n.t("editor:eventActionRegistry.label_51"),
    description: i18n.t("editor:eventActionRegistry.description_52"),
    paramsSchema: [
      { key: 'property', label: i18n.t("editor:eventActionRegistry.label_53"), type: 'text', required: true },
      { key: 'value', label: i18n.t("editor:eventActionRegistry.label_54"), type: 'text', required: true },
    ],
  },
  {
    name: 'toggleData',
    label: i18n.t("editor:eventActionRegistry.label_55"),
    description: i18n.t("editor:eventActionRegistry.description_56"),
    paramsSchema: [
      { key: 'property', label: i18n.t("editor:eventActionRegistry.label_57"), type: 'text', required: true },
      { key: 'valueA', label: i18n.t("editor:eventActionRegistry.label_58"), type: 'text', required: true },
      { key: 'valueB', label: i18n.t("editor:eventActionRegistry.label_59"), type: 'text', required: true },
    ],
  },
  {
    name: 'setVariable',
    label: i18n.t("editor:eventActionRegistry.label_60"),
    description: i18n.t("editor:eventActionRegistry.description_61"),
    paramsSchema: [
      { key: 'variableName', label: i18n.t("editor:eventActionRegistry.label_62"), type: 'text', required: true },
      { key: 'value', label: i18n.t("editor:eventActionRegistry.label_63"), type: 'text', required: true },
    ],
  },
  {
    name: 'switchView',
    label: i18n.t("editor:eventActionRegistry.label_64"),
    description: i18n.t("editor:eventActionRegistry.description_65"),
    paramsSchema: [
      { key: 'viewId', label: i18n.t("editor:eventActionRegistry.label_66"), type: 'view', required: true },
    ],
  },
  {
    name: 'playSound',
    label: i18n.t("editor:eventActionRegistry.label_67"),
    description: i18n.t("editor:eventActionRegistry.description_68"),
    paramsSchema: [
      { key: 'sound', label: i18n.t("editor:eventActionRegistry.label_69"), type: 'select', options: [
        { label: i18n.t("editor:eventActionRegistry.label_70"), value: 'alarm' },
        { label: i18n.t("editor:eventActionRegistry.label_71"), value: 'beep' },
        { label: i18n.t("editor:eventActionRegistry.label_72"), value: 'success' },
        { label: i18n.t("editor:eventActionRegistry.label_73"), value: 'error' },
      ] },
    ],
  },
  {
    name: 'openDialog',
    label: i18n.t("editor:eventActionRegistry.label_74"),
    description: i18n.t("editor:eventActionRegistry.description_75"),
    paramsSchema: [
      { key: 'sceneId', label: i18n.t("editor:eventActionRegistry.label_76"), type: 'scene', required: true },
      { key: 'title', label: i18n.t("editor:eventActionRegistry.label_77"), type: 'text' },
      { key: 'width', label: i18n.t("editor:eventActionRegistry.label_78"), type: 'number', placeholder: '800' },
      { key: 'height', label: i18n.t("editor:eventActionRegistry.label_79"), type: 'number', placeholder: '600' },
    ],
  },
  {
    name: 'closeDialog',
    label: i18n.t("editor:eventActionRegistry.label_80"),
    description: i18n.t("editor:eventActionRegistry.description_81"),
  },
  {
    name: 'callApi',
    label: i18n.t("editor:eventActionRegistry.label_82"),
    description: i18n.t("editor:eventActionRegistry.description_83"),
    paramsSchema: [
      // url / dataSourceId 二选一（引用优先）：url 之下是 dataSourceId 的兜底，所以 url 不再标必填，
      // 联合校验由 gateEventBinding 裁决（闸门有 ctx，能复核引用存在性）
      { key: 'dataSourceId', label: i18n.t("editor:eventActionRegistry.label_84"), type: 'text', placeholder: i18n.t("editor:eventActionRegistry.placeholder_85") },
      { key: 'url', label: i18n.t("editor:eventActionRegistry.label_86"), type: 'text', placeholder: i18n.t("editor:eventActionRegistry.placeholder_87") },
      { key: 'method', label: i18n.t("editor:eventActionRegistry.label_88"), type: 'select', options: [
        { label: 'GET', value: 'GET' },
        { label: 'POST', value: 'POST' },
        { label: 'PUT', value: 'PUT' },
        { label: 'DELETE', value: 'DELETE' },
      ] },
      { key: 'body', label: i18n.t("editor:eventActionRegistry.label_89"), type: 'json', placeholder: '{"key": "value"}' },
      { key: 'headers', label: i18n.t("editor:eventActionRegistry.label_90"), type: 'json', placeholder: '{"X-Tenant": "acme"}' },
      { key: 'responsePath', label: i18n.t("editor:eventActionRegistry.label_91"), type: 'text', placeholder: i18n.t("editor:eventActionRegistry.placeholder_92") },
      { key: 'onSuccessWriteVar', label: i18n.t("editor:eventActionRegistry.label_93"), type: 'text', placeholder: i18n.t("editor:eventActionRegistry.placeholder_94") },
      { key: 'onSuccessVarPersist', label: i18n.t("editor:eventActionRegistry.label_95"), type: 'select', options: [
        { label: i18n.t("editor:eventActionRegistry.label_96"), value: '' },
        { label: i18n.t("editor:eventActionRegistry.label_97"), value: 'localStorage' },
        { label: i18n.t("editor:eventActionRegistry.label_98"), value: 'sessionStorage' },
      ] },
    ],
  },
  {
    name: 'showToast',
    label: i18n.t("editor:eventActionRegistry.label_99"),
    description: i18n.t("editor:eventActionRegistry.description_100"),
    paramsSchema: [
      { key: 'message', label: i18n.t("editor:eventActionRegistry.label_101"), type: 'text', required: true, placeholder: i18n.t("editor:eventActionRegistry.placeholder_102") },
      {
        key: 'type',
        label: i18n.t("editor:eventActionRegistry.label_103"),
        type: 'select',
        options: [
          { label: i18n.t("editor:eventActionRegistry.label_104"), value: 'info' },
          { label: i18n.t("editor:eventActionRegistry.label_105"), value: 'success' },
          { label: i18n.t("editor:eventActionRegistry.label_106"), value: 'warning' },
          { label: i18n.t("editor:eventActionRegistry.label_107"), value: 'error' },
        ],
      },
      { key: 'duration', label: i18n.t("editor:eventActionRegistry.label_108"), type: 'number', placeholder: '3000' },
    ],
  },
  {
    name: 'executeScript',
    label: i18n.t("editor:eventActionRegistry.label_109"),
    description: i18n.t("editor:eventActionRegistry.description_110"),
    paramsSchema: [
      { key: 'script', label: i18n.t("editor:eventActionRegistry.label_111"), type: 'text', required: true, placeholder: '// payload 为事件数据\nreturn payload.value;' },
    ],
  },
];

/**
 * 组件动作（P1-10 甲 · 组件级动作机制）。
 *
 * 「系统级动作」与「组件级动作」是两回事：
 * - 系统级动作（`navigateToScene` / `callApi` / `setVariable`…）改的是**画布之外**的东西，
 *   对目标是哪个组件不敏感 —— 所以对任何组件都能绑。
 * - 组件级动作改的是**目标组件自身**的状态，语义完全由那个组件的实现决定
 *   （弹窗打开、抽屉滑出、标签页切换）。它**只对特定组件类型成立**：
 *   给一个普通文本框绑「打开弹窗」毫无意义 —— 那是假控件。
 *
 * 因此组件动作必须带 `componentTypes`（精确组件类型），闸门按**目标组件类型**放行。
 *
 * 首批这 5 个动作的共同点：**两端（编辑区 / 发布产物）都已经实现了同一套 DOM 操作**，
 * 此前只是被封在各自模块的 IIFE / 局部函数里，外部够不着 —— 现在把入口打开即可：
 * - 编辑区：`src/editor/utils/{modal,drawer,tab}Switcher.ts` 导出的函数。
 * - 发布端：各 `build*SwitcherScript()` 暴露的 `window.__wc*` 全局。
 * 两端的 DOM 寻址口径天然一致（`data-modal-id` / `data-drawer-id` / `data-tabs-id`），
 * 所以「同一个动作名」在两端指的是同一件事。
 *
 * ⚠️ **参数是「条目 id」不是「组件 id」**：一个 content-modal 组件含多个弹窗
 * （config.modals 数组），`data-modal-id` 标的是**弹窗条目**的 id；tabs 同理。
 * 所以这些动作必须带一个必填的 id 参数，并用 `source` 告诉外部 Agent 这个 id 从哪读。
 *
 * ⚠️ **content-panel 的 switchPane 暂不在本表**：编辑区的 ContentPanelRenderer 只渲染
 * 当前活动面板（React state 驱动，**不产 data-pane-id**），而发布端是「全部面板都渲染、
 * 靠 display 切换」—— 两端结构异形，编辑端执行不了。词表里放一个编辑端跑不通的动作
 * 就是假控件，等编辑端也统一成 display 切换后再补。
 */
export interface ComponentActionSpec {
  /** 动作名（与内置动作同一命名空间，不允许重名） */
  name: string;
  label: string;
  description: string;
  /** 适用组件类型（精确匹配注册表 type） */
  componentTypes: string[];
  /** 参数定义（与内置动作同口径） */
  paramsSchema?: ParamField[];
}

export const COMPONENT_ACTIONS: ComponentActionSpec[] = [
  {
    name: "openModal",
    label: i18n.t("editor:eventActionRegistry.label_112"),
    description: i18n.t("editor:eventActionRegistry.description_113"),
    componentTypes: ["content-modal"],
    paramsSchema: [
      { key: "modalId", label: i18n.t("editor:eventActionRegistry.label_114"), type: "text", required: true, source: "config.modals[].id", valuesFrom: "modalIds" },
    ],
  },
  {
    name: "closeModal",
    label: i18n.t("editor:eventActionRegistry.label_115"),
    description: i18n.t("editor:eventActionRegistry.description_116"),
    componentTypes: ["content-modal"],
    paramsSchema: [
      { key: "modalId", label: i18n.t("editor:eventActionRegistry.label_117"), type: "text", required: true, source: "config.modals[].id", valuesFrom: "modalIds" },
    ],
  },
  {
    name: "openDrawer",
    label: i18n.t("editor:eventActionRegistry.label_118"),
    description: i18n.t("editor:eventActionRegistry.description_119"),
    componentTypes: ["content-drawer"],
    paramsSchema: [
      { key: "drawerId", label: i18n.t("editor:eventActionRegistry.label_120"), type: "text", required: true, source: "config.modals[].id", valuesFrom: "drawerIds" },
    ],
  },
  {
    name: "closeDrawer",
    label: i18n.t("editor:eventActionRegistry.label_121"),
    description: i18n.t("editor:eventActionRegistry.description_122"),
    componentTypes: ["content-drawer"],
    paramsSchema: [
      { key: "drawerId", label: i18n.t("editor:eventActionRegistry.label_123"), type: "text", required: true, source: "config.modals[].id", valuesFrom: "drawerIds" },
    ],
  },
  {
    name: "switchTab",
    label: i18n.t("editor:eventActionRegistry.label_124"),
    description: i18n.t("editor:eventActionRegistry.description_125"),
    componentTypes: ["tabs"],
    paramsSchema: [
      { key: "tabId", label: i18n.t("editor:eventActionRegistry.label_126"), type: "text", required: true, source: "config.tabs[].id", valuesFrom: "tabIds" },
    ],
  },
];

/** 组件动作名与内置动作名不许重名 —— 重名会让闸门分不清该用哪张 schema 表 */
const BUILTIN_ACTION_NAMES = new Set(BUILTIN_ACTIONS.map((a) => a.name));
for (const spec of COMPONENT_ACTIONS) {
  if (BUILTIN_ACTION_NAMES.has(spec.name)) {
    throw new Error(i18n.t("editor:eventActionRegistry.t_127", { p0: spec.name }));
  }
}

/** 某组件类型可用的组件动作（按声明顺序） */
export function componentActionsForType(componentType?: string): ComponentActionSpec[] {
  if (!componentType) return [];
  return COMPONENT_ACTIONS.filter((s) => s.componentTypes.includes(componentType));
}

/**
 * 按动作名查组件动作。
 *
 * 给了 `componentType` 时**只在该类型支持的范围内**命中 —— 这正是「组件动作必须
 * 对得上目标组件类型」这条规则的落点：查不到就是不支持，不许蒙混成通用动作。
 */
export function componentActionByName(name: string, componentType?: string): ComponentActionSpec | undefined {
  const spec = COMPONENT_ACTIONS.find((s) => s.name === name);
  if (!spec) return undefined;
  if (componentType && !spec.componentTypes.includes(componentType)) return undefined;
  return spec;
}

/** 组件动作 → 面板/文档用的 ActionInfo 形态 */
function toActionInfo(spec: ComponentActionSpec): ActionInfo {
  return {
    name: spec.name,
    label: spec.label,
    description: spec.description,
    paramsSchema: spec.paramsSchema,
    scope: "component",
    componentTypes: spec.componentTypes,
  };
}

/**
 * 获取指定目标组件可用的动作列表
 * 合并内置动作与组件自定义动作
 */
export function getActionsForTarget(componentType?: string): ActionInfo[] {
  return [...BUILTIN_ACTIONS, ...componentActionsForType(componentType).map(toActionInfo)];
}

/**
 * 全部动作（内置 + 所有组件动作）—— 序列步与词表文档用。
 *
 * 序列步的每一步各有自己的目标组件，所以**不能**在这里按类型过滤；
 * 真正的类型校验落在写侧闸门（`gateEventBinding`）—— 那里才知道每步的目标是谁。
 */
export function getAllActions(): ActionInfo[] {
  return [...BUILTIN_ACTIONS, ...COMPONENT_ACTIONS.map(toActionInfo)];
}
