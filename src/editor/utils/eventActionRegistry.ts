/**
 * 事件与动作注册表
 * 定义组件可用的默认事件和可执行动作
 */
import type { ParamValueSource } from "../data/componentActionValues";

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
  { name: 'onClick', label: '点击', description: '组件被点击时触发' },
  { name: 'onDblClick', label: '双击', description: '组件被双击时触发' },
  { name: 'onMouseEnter', label: '鼠标进入', description: '鼠标进入组件区域时触发' },
  { name: 'onMouseLeave', label: '鼠标离开', description: '鼠标离开组件区域时触发' },
];

/** 数据驱动事件类型（triggerSource='data'/'threshold'/'timer' 时使用） */
export const DATA_DRIVEN_EVENTS: EventInfo[] = [
  { name: 'onDataChange', label: '数据变化', description: '监听的数据字段发生变化时触发' },
  { name: 'onThreshold', label: '阈值越限', description: '数据值越过设定阈值时触发' },
  { name: 'onTimer', label: '定时触发', description: '按设定的时间间隔自动触发' },
  { name: 'onStateChange', label: '状态切换', description: '组件状态发生变化时触发' },
];

/** 输入类组件额外提供的源事件（事件名与发布端 mapEventName 直接对应，输入事件会冒泡到组件容器） */
export const FORM_INPUT_EVENTS: EventInfo[] = [
  { name: 'input', label: '输入中', description: '输入框内容每次变化时触发' },
  { name: 'change', label: '值变更', description: '输入框内容提交（失焦）变更时触发' },
  { name: 'focus', label: '聚焦', description: '输入框获得焦点时触发' },
  { name: 'blur', label: '失焦', description: '输入框失去焦点时触发' },
  { name: 'keyup', label: '键盘抬起', description: '输入框内按键抬起时触发' },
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
    label: '节点点击',
    description: '点击任意树节点时触发，载荷含节点 label / value / key / href / nodeAction',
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
  "状态切换（state）触发源尚未实现：绑定后不会触发。改用数据变化 / 阈值越限 / 定时触发，或用交互触发 + setVariable 动作组合表达状态逻辑";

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
    label: '跳转到场景',
    description: '导航到指定场景，可携带变量参数',
    paramsSchema: [
      { key: 'sceneId', label: '目标场景', type: 'scene', required: true },
      { key: 'viewId', label: '目标视图', type: 'view' },
      {
        key: 'openMode',
        label: '打开方式',
        type: 'select',
        options: [
          { label: '替换当前窗口', value: 'replace' },
          { label: '新窗口', value: 'newWindow' },
          { label: '弹窗', value: 'dialog' },
        ],
      },
      { key: 'variables', label: '传递变量', type: 'json', placeholder: '{"key": "value"}' },
    ],
  },
  {
    name: 'navigate',
    label: '打开链接',
    description: '在新标签页打开外部 URL',
    paramsSchema: [
      { key: 'url', label: 'URL 地址', type: 'text', required: true, placeholder: 'https://...' },
    ],
  },
  {
    name: 'highlight',
    label: '高亮',
    description: '高亮目标组件',
    paramsSchema: [
      { key: 'value', label: '高亮值', type: 'boolean' },
    ],
  },
  {
    name: 'hide',
    label: '隐藏',
    description: '隐藏目标组件',
  },
  {
    name: 'show',
    label: '显示',
    description: '显示目标组件',
  },
  {
    name: 'toggleVisible',
    label: '切换可见性',
    description: '切换目标组件的显示/隐藏状态',
  },
  {
    name: 'setData',
    label: '设置数据',
    description: '向目标组件设置数据',
    paramsSchema: [
      { key: 'property', label: '属性名', type: 'text', required: true },
      { key: 'value', label: '值', type: 'text', required: true },
    ],
  },
  {
    name: 'toggleData',
    label: '切换数据',
    description: '在两个值之间切换目标组件属性',
    paramsSchema: [
      { key: 'property', label: '属性名', type: 'text', required: true },
      { key: 'valueA', label: '值 A', type: 'text', required: true },
      { key: 'valueB', label: '值 B', type: 'text', required: true },
    ],
  },
  {
    name: 'setVariable',
    label: '设置变量',
    description: '设置场景变量的值',
    paramsSchema: [
      { key: 'variableName', label: '变量名', type: 'text', required: true },
      { key: 'value', label: '值', type: 'text', required: true },
    ],
  },
  {
    name: 'switchView',
    label: '切换视图',
    description: '切换到当前场景的指定视图',
    paramsSchema: [
      { key: 'viewId', label: '目标视图', type: 'view', required: true },
    ],
  },
  {
    name: 'playSound',
    label: '播放声音',
    description: '播放指定的声音文件或内置告警音',
    paramsSchema: [
      { key: 'sound', label: '声音类型', type: 'select', options: [
        { label: '告警蜂鸣', value: 'alarm' },
        { label: '提示音', value: 'beep' },
        { label: '成功', value: 'success' },
        { label: '错误', value: 'error' },
      ] },
    ],
  },
  {
    name: 'openDialog',
    label: '打开对话框',
    description: '以模态对话框形式打开目标场景',
    paramsSchema: [
      { key: 'sceneId', label: '目标场景', type: 'scene', required: true },
      { key: 'title', label: '对话框标题', type: 'text' },
      { key: 'width', label: '宽度(px)', type: 'number', placeholder: '800' },
      { key: 'height', label: '高度(px)', type: 'number', placeholder: '600' },
    ],
  },
  {
    name: 'closeDialog',
    label: '关闭对话框',
    description: '关闭当前打开的模态对话框',
  },
  {
    name: 'callApi',
    label: '调用接口',
    description: '发送 HTTP 请求到指定 URL；成功后可写场景变量（供 text bindVar 等直读），支持响应取值路径与变量持久化',
    paramsSchema: [
      // url / dataSourceId 二选一（引用优先）：url 之下是 dataSourceId 的兜底，所以 url 不再标必填，
      // 联合校验由 gateEventBinding 裁决（闸门有 ctx，能复核引用存在性）
      { key: 'dataSourceId', label: '接口定义引用', type: 'text', placeholder: 'datasource_list 中 dataMode=api 的 id（引用优先，地址/方式随定义）' },
      { key: 'url', label: '接口地址', type: 'text', placeholder: 'https://...（未引用接口定义时必填）' },
      { key: 'method', label: '请求方法', type: 'select', options: [
        { label: 'GET', value: 'GET' },
        { label: 'POST', value: 'POST' },
        { label: 'PUT', value: 'PUT' },
        { label: 'DELETE', value: 'DELETE' },
      ] },
      { key: 'body', label: '请求体(JSON)', type: 'json', placeholder: '{"key": "value"}' },
      { key: 'headers', label: '请求头(JSON)', type: 'json', placeholder: '{"X-Tenant": "acme"}' },
      { key: 'responsePath', label: '响应取值路径', type: 'text', placeholder: '如 data.list（留空取整个响应）' },
      { key: 'onSuccessWriteVar', label: '成功写入场景变量', type: 'text', placeholder: '变量名，如 currentUser（text 组件 bindVar 直读展示）' },
      { key: 'onSuccessVarPersist', label: '变量持久化', type: 'select', options: [
        { label: '不持久化（默认）', value: '' },
        { label: '本地存储 localStorage', value: 'localStorage' },
        { label: '会话存储 sessionStorage', value: 'sessionStorage' },
      ] },
    ],
  },
  {
    name: 'showToast',
    label: '显示提示',
    description: '在屏幕上显示一个轻量级 Toast 提示（API 成功/失败反馈、表单保存确认等）',
    paramsSchema: [
      { key: 'message', label: '提示内容', type: 'text', required: true, placeholder: '保存成功！' },
      {
        key: 'type',
        label: '提示类型',
        type: 'select',
        options: [
          { label: '信息（默认）', value: 'info' },
          { label: '成功', value: 'success' },
          { label: '警告', value: 'warning' },
          { label: '错误', value: 'error' },
        ],
      },
      { key: 'duration', label: '显示时长(ms)', type: 'number', placeholder: '3000' },
    ],
  },
  {
    name: 'executeScript',
    label: '执行脚本',
    description: '执行自定义 JavaScript 脚本（沙箱环境）',
    paramsSchema: [
      { key: 'script', label: '脚本代码', type: 'text', required: true, placeholder: '// payload 为事件数据\nreturn payload.value;' },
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
    label: "打开弹窗",
    description: "显示目标弹窗组件（content-modal）里的指定弹窗：遮罩淡入 + 内容框展开",
    componentTypes: ["content-modal"],
    paramsSchema: [
      { key: "modalId", label: "弹窗 ID", type: "text", required: true, source: "config.modals[].id", valuesFrom: "modalIds" },
    ],
  },
  {
    name: "closeModal",
    label: "关闭弹窗",
    description: "隐藏目标弹窗组件（content-modal）里的指定弹窗",
    componentTypes: ["content-modal"],
    paramsSchema: [
      { key: "modalId", label: "弹窗 ID", type: "text", required: true, source: "config.modals[].id", valuesFrom: "modalIds" },
    ],
  },
  {
    name: "openDrawer",
    label: "打开抽屉",
    description: "让目标抽屉组件（content-drawer）里的指定抽屉按配置方向滑出",
    componentTypes: ["content-drawer"],
    paramsSchema: [
      { key: "drawerId", label: "抽屉 ID", type: "text", required: true, source: "config.modals[].id", valuesFrom: "drawerIds" },
    ],
  },
  {
    name: "closeDrawer",
    label: "关闭抽屉",
    description: "收回目标抽屉组件（content-drawer）里的指定抽屉",
    componentTypes: ["content-drawer"],
    paramsSchema: [
      { key: "drawerId", label: "抽屉 ID", type: "text", required: true, source: "config.modals[].id", valuesFrom: "drawerIds" },
    ],
  },
  {
    name: "switchTab",
    label: "切换标签",
    description: "把标签页（tabs）切到指定标签",
    componentTypes: ["tabs"],
    paramsSchema: [
      { key: "tabId", label: "标签 ID", type: "text", required: true, source: "config.tabs[].id", valuesFrom: "tabIds" },
    ],
  },
];

/** 组件动作名与内置动作名不许重名 —— 重名会让闸门分不清该用哪张 schema 表 */
const BUILTIN_ACTION_NAMES = new Set(BUILTIN_ACTIONS.map((a) => a.name));
for (const spec of COMPONENT_ACTIONS) {
  if (BUILTIN_ACTION_NAMES.has(spec.name)) {
    throw new Error(`[eventActionRegistry] 组件动作 "${spec.name}" 与内置动作重名`);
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
