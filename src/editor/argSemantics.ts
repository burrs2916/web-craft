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
  "站内 URL 路径（不是完整 URL、不是文件名）。合法示例：'/'、'/projects'、'/zh/about/'。" +
  "净化规则 normalizeViewPath：去首尾空白 → 剥掉 ?query 与 #hash → 无前导 / 时自动补 → 合并连续 / → 裁掉结尾 /（根 '/' 保留）。" +
  "拒收并返回 WC_CANVAS_BAD_PATH：http(s):/mailto: 等任何带 scheme 的外链、'//' 开头的协议相对地址、" +
  "含 '..' 回溯段、含反斜杠、含控制字符、非字符串。" +
  "归一结果参与静态 HTML 文件名 / 脚手架路由 / 菜单 data-href 的派生；与其他视图 path 冲突时默认拒绝（确需复用须携带 confirm:true 强制写入）。" +
  "传空串或 null = 清除 path，产物文件名回到 slugify(view.name) 的 legacy 规则。";

/** 结构化字段逐项写入的路径语法（外部 Agent 为卡组/菜单设置外链的依据）。 */
export const FIELD_PATH_RULES =
  "条目内路径，**必填**，用点号 + 数字下标定位，如 '0.link'、'1.href'、'2.children.0.href'。" +
  "外层字段名由 field 参数给出（如 field:'items' + path:'0.link'）。" +
  "本动作只写结构化字段的某一项；组件顶层的标量 config 键（如 card.link / card.linkType）" +
  "应改用 component_config_set {id, patch:{...}}；缺省 path 会被 WC_CANVAS_BAD_ARGS 拒绝。" +
  "存储形态与属性面板一致：结构化字段可能是 JSON 字符串或数组，闸门按注册表保持原存储形态回写，调用方不应自行反序列化整包。";

export const ARG_SEMANTICS: Record<string, ArgSemantic> = {
  // —— 实体 id / 名称 ——
  id: S("目标实体 id。多数动作指组件 id（component_get/update/remove/style_set/duplicate/config_set/field_set/field_state）；checkpoint_restore 指检查点 id，datasource_* 指数据源 id，event_* 指事件绑定 id，layout_* 指布局 id。先经对应 list/read 动作获取真实 id，不得编造。"),
  componentId: S("目标组件 id（不是组件类型名）。用 component_list / scene_read 取真 id。"),
  ids: A("多个目标实体 id（批量动作）。component_batch_remove 必填数组元素都是组件 id，空白会被滤掉；至少 1 条才放行。", { items: { type: "string" } }),
  componentIds: A("组件 id 数组，批量操作用；单项也用数组。", { items: { type: "string" } }),
  sourceComponentId: S("事件源组件 id（绑 onClick 的那一方）。"),
  targetComponentId: S("事件目标组件 id（组件级动作的接收方，如 content-modal / tabs）。"),
  bindingId: S("事件绑定 id，event_update / event_unbind / event_definition_refs 用。"),
  definitionId: S("站点级事件定义 id（SceneDSL.eventDefinitions[].id）。event_bind 传它即为「先定义、再绑定」：绑定只需再给 sourceComponentId，触发/动作字段从定义继承（绑定显式给的字段优先）。定义属**当前网站**，不跨网站共享；经 event_definition_list 获取真实 id，不得编造。"),
  definition: O("站点级事件定义对象（event_definition_add / event_definition_update 用）。键：name（必填，展示名）/ description / triggerSource（interaction/data/threshold/timer/state）/ sourceEvent / targetComponentId / targetAction / params / actions[] / condition / throttle / debounce / dataTrigger / thresholdTrigger / timerTrigger。定义是网站级资产，可被同一网站的多个组件实例、多个视图通过 definitionId 复用。"),
  layerId: S("图层 id。组件必须挂到存在的 layerId 上，component_add 传不存在的 layerId 会被明确拒绝。"),
  parentId: S("父组件 id（component_add 用）；null/省略表示挂到根。父组件必须是 nestable=true 的容器（card / container / grid / columns / tabs / form-container / auth-guard）—— 用 component_catalog 的 nestable 或 component_schema 的 nesting.canNestChildren 核对，否则回 parent-not-container 警告且发布产物不渲染子件；子件 transform 的 x/y 相对父组件内容盒左上角。component_update 明确拒收 parentId。"),
  viewId: S("视图 id（如 'view_home'、反推导入的 'view_<slug>'）。用 view_list / scene_read 取真 id。"),
  sceneId: S("场景 id。用 scene_list / scene_read 取真 id。"),
  siteId: S("站点 id。用 site_list 取真 id。"),
  jobId: S("反推作业 id，形如 'agent-reverse-v3'。经 reverse_inspect 枚举已有作业，不得猜测。"),
  name: S("显示名 / 新实体名。空白名会被闸门如实拒绝而不是静默忽略。"),
  createNew: B("reverse_apply 专用（冗余站点卡治理）：缺省 false = 落库前按绑定目录匹配现有场景原地更新（唯一命中→更新该站点，多命中→拒绝，零命中→拒绝）；仅当确需新建独立站点卡时才显式传 true。非布尔值会被闸门拒绝。"),
  label: S("显示标签文字。"),
  pin: B("checkpoint_save 专用：true = 创建锚点 —— 检查点进入 anchor 池（分池裁剪中不被 agent/user 池挤占，上限 30）。发布成功 / 用户显式保存会自动创建锚点；需标记「已知良好状态」时才传 true。非布尔值会被闸门拒绝。"),
  source: S("checkpoint_list 专用：按检查点来源过滤（agent / user / anchor）。省略 = 全部池。用 checkpoint_list 回包 policy 核对分池额度。"),
  newViewName: S("导入场景时给新视图起的名字。"),
  type: S("目标值。多数动作是组件类型名（如 'feature-cards'）；component_add 必填，component_schema 必填；editor_introspect 另可指 detail 类别。用 component_catalog 查合法类型名。"),
  componentType: S("组件类型名，用于筛选 / 查询，不是组件实例 id。"),
  category: S("类别过滤值。component_catalog 用注册表类别；editor_introspect 用 section 名。"),
  categories: A("类别名数组，批量过滤用。", { items: { type: "string" } }),
  categoryId: S("场景分类 id。scene_create 用来把新场景挂到指定分类；null 或不传 = 无分类。"),
  siteMode: S("站点性质声明（scene_create 用）：static=纯静态站（数据内联，无需配置 baseUrl，事件中 callApi/数据触发不可用）；dynamic=动态站（依赖 API 取数，装配后必须 api_set 配置 baseUrl）；auto 或不传 = 按组件内容自动判定。"),
  description: S("描述 / 备注文字。scene_create / scene_rename 用。"),
  kind: S("子类别 / 细分类别：field_types 指字段类型分组，layer_add 指图层种类。"),
  detail: S("返回详略档位（多态）。scene_read / scene_inspect / editor_introspect / parity_audit / reverse_inspect 各自定义合法取值字符串；component_list 里 true=附带 config+binding+responsiveOverrides+computedTransform；'breakpoints'=额外展开多断点 override 摘要 + 顶层 breakpointContext + nextActionTip。缺省仅返回简短摘要（回包体积最小）。"),
  query: S("搜索关键字（模糊匹配）。"),

  // —— 数值 / 布尔 ——
  confirm: B("破坏性或有冲突风险的写操作必须显式 true 才放行；不带或 false 会收到明确拒绝回包。"),
  limit: N("返回条数上限，防止一次回包过大。", { minimum: 1 }),
  offset: N("分页偏移（从 0 起）。", { minimum: 0 }),
  steps: N("scene_undo 专用：一次撤销最近 N 个 AI 写动作。缺省 1，上限 10；需回到更早的版本时使用 checkpoint_restore。", { minimum: 1, maximum: 10 }),
  order: N("排序序号 / 图层顺序值。"),
  zIndex: N("层级顺序数值。"),
  locked: B("组件是否锁定；锁定件的写操作会被拒绝。"),
  visible: B("组件是否可见。"),
  atomic: B("批量执行是否作为原子事务；false 时逐条执行并如实回报失败项。"),
  includeConfig: B("回包是否附带组件 config 全量；缺省省略以减小回包体积。component_list/detail=true 模式下自动展开多断点信息。"),
  includeComponents: B("回包是否附带组件清单。"),
  fields: B("component_catalog 是否附带可写键名单；默认 false（选型阶段无需附带）。"),
  fieldsIncluded: B("同上的只读镜像字段。"),
  apply: B("是否立即应用；false 时只回预览/计划，不改场景。"),
  clearKeptComponents: B("导入时是否清掉保留视图里的旧组件。"),
  clearGlobals: B("导入时是否清掉全局配置。"),
  keepViewIds: B("导入时是否沿用草稿里的视图 id（false = 重新分配，避免与既有 id 冲突）。"),
  forceRuleRemap: B("仅接受布尔值 true：忽略磁盘上陈旧的 blocks.map.json，强制重放规则版映射。字符串 'true' 不视为有效真值。"),
  force: B("仅接受布尔值 true（preview_open 测试态 / codegen_publish 覆盖）：强制清空 foreign 模板目录（非空、无 manifest 的历史目录）后再生成，或覆盖已存在文件。默认 false，受 WC_FOREIGN_DIR 写保护与 adopted 冲突保护；编辑器手动预览从不携带此参数。字符串 'true' 不视为有效真值。"),
  preview: B("是否预览态（codegen_publish）：true = 不 minify HTML、利于调试；false（默认）= minifyHTML 压缩发布产物。"),
  waitSecs: N("等待秒数（预览/采集类动作）。", { minimum: 0 }),
  maxNodes: N("回包 DOM 节点数上限。", { minimum: 1 }),
  opacity: N("不透明度，0–1 浮点。", { minimum: 0, maximum: 1 }),
  gap: N("间距（像素）。"),
  equalSize: B("对齐时是否统一尺寸。"),
  color: S("颜色值，接受 hex / rgb() / rgba()。"),

  // —— 复合对象 / 数组 ——
  config: O("组件 config 键值对。只写该组件 writableConfigKeys 里的键；越界键会被丢弃并在 droppedKeys 里如实上报。写前先经 component_schema + field_state 查询键集与显隐。"),
  patch: O("component_config_set 的局部 config 补丁对象（只覆盖给出的键，不整包替换；值为 null = 删键）。顶层标量链接就用它一次写齐：{link, linkType, linkTarget}。键白名单 = 注册表可写键表，越界键丢弃并记名。"),
  transform: O("几何对象 {x, y, width, height, rotation?}，单位像素；width/height 以画布 width 为基准。"),
  responsiveOverrides: O("断点覆盖对象，形如 {tablet:{transform:{...},style:{...}}}。"),
  theme: O("主题配置对象，键见 theme_get 回包。"),
  api: O("全局接口配置对象，合法键见 api_get 回包。"),
  canvas: O("画布配置对象（width/height/background/fitMode 等）。完整嵌套 schema 由 canvasContract 提供，见 canvas_get。"),
  binding: O("事件绑定对象（sourceComponentId / sourceEvent / targetAction / params 等）。"),
  dataSource: O("数据源配置对象，键见 datasource_list 回包。"),
  params: O("组件级动作 / 事件参数对象（如 modalId / tabId）。条目 id 必须取自目标组件实例，用 event_actions_doc.componentActionTargets 取真值。"),
  ops: A("批量动作数组，每项 {action, args}；PLAN_FORBIDDEN 的动作不能进批量。", { items: { type: "object" } }),
  actions: A("动作序列（binding.actions[]），取值见 event_actions_doc.allActions。", { items: { type: "string" } }),
  paths: A("本地资源路径数组（asset_import）。", { items: { type: "string" } }),
  urls: A("URL 数组（采集 / 预览类动作）。", { items: { type: "string" } }),
  keys: A("要读的属性名数组（preview_computed 的 CSS 属性键）。", { items: { type: "string" } }),
  viewports: A("视口尺寸数组，形如 [{width, height}]。", { items: { type: "object" } }),

  // —— 写入定位 ——
  field: S("组件 config 的字段名。顶层标量直接写字段名（如 'link'）；结构化条目写外层字段名（如 'items' / 'menuItems'），再用 path 定位条目。用 component_schema 查合法字段名。"),
  path: S("含义随动作不同：view_set_path = 站内视图路由路径；component_field_set = 结构化条目内路径。两者的完整拼写规则见 ARG_ACTION_OVERRIDES（本表按动作覆盖），未读取规则前不得猜测。"),
  value: { type: ANY, description: "要写入的值。类型须与该字段 configSchema 一致：text/select 传字符串、toggle 传 boolean、number 传数字；结构化字段的逐项值按原存储形态写入，不得序列化为整包字符串。" },
  selector: S("CSS 选择器（preview_dom / preview_computed 用），如 '.wc-card' 或 '#id'。"),
  targetProperty: S("目标属性名（动画 / 数据触发类动作）。"),
  target: S("预览目标窗口标识；缺省用当前活动窗口。"),
  sourceEvent: S("源事件名，如 'onClick' / 'onChange'，取自组件 events 声明。"),
  targetAction: S("目标动作名：系统动作或组件级动作（见 event_actions_doc.allActions / componentActions）。"),
  triggerSource: S("触发来源标识。"),
  condition: S("触发条件表达式 / 条件描述，见 event_actions_doc。"),
  style: O("件级样式对象（CSS 属性键值对），见 componentCanvasStyle。"),
  layout: O("布局配置对象，合法键见 layout_get 回包与 LAYOUT_CONFIG_KEYS。"),
  breakpoint: S("断点名（desktop / tablet / mobile），写侧几何的基准。"),
  bp: S("断点名简写，同 breakpoint。"),
  align: S("对齐方式（left/center/right/top/middle/bottom 等，见该动作 purpose）。"),
  distribute: S("分布方式（horizontal / vertical）。"),
  sizeRef: S("对齐时的尺寸参照（first / largest / smallest 等）。"),
  windowLabel: S("目标窗口标签，用 window_list 取真值；多窗口写操作必须指定 target。"),
  dir: S("目录绝对路径。workDir / referenceDir 的完整值从 agent-api/project.json 读取，不得拼凑猜测。"),
  entry: S("入口文件路径（相对项目根或绝对路径，见 project.json.paths）。"),
  referenceDir: S("参考项目（只读源）目录的绝对路径。从 project.json.referenceDir 读；写绑定时用此字段传给绑定命令。"),
  framework: S("产物框架名（react / vue / angular / svelte；static-html 仅存量兜底）。网站模板在新建时一次定死：已锁定模板的场景传入不一致值会被 WC_PREVIEW_FRAMEWORK_LOCKED 拒收，省略即按锁定模板生成。仅存量未锁定场景可把本参数作为首次选择。"),
  action: S("要即时直调的动作名（action_invoke），必须在 event_actions_doc.allActions 里。"),
  content: S("memory_write 的记忆正文：本轮完成内容、变更的视图/画布/组件、对照参考项目的结论、下一步计划。应记录事实与结论，不写过程性口号。"),
  tag: S("memory_write 的单行短词标签（canvas / navbar / assets / review 等），进条目头 '## #序号 时间 · tag'。"),
  date: S("YYYY-MM-DD（memory_write/memory_read 的记忆档日期）。缺省 = 今天；严格校验，非法直接拒绝。"),
  latestOnly: S("boolean（memory_read）：true 仅返回最新一档记忆——每轮作业开始前先调用 memory_read {latestOnly:true} 以接续上次进度。"),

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
    "结构化字段的外层字段名，配 path 逐项写入。设外链时：" +
    "feature-cards / article-list-card 写 field:'items' + path:'0.link'，" +
    "navbar-horizontal / sidebar-menu 写 field:'menuItems' + path:'0.href'。" +
    "card / link-button / container 的顶层 link 不适用本动作，应经 component_config_set 的 patch 写入。" +
    "同一条目的 linkType 须一并写入（外链 = 'url'）；linkTarget:'_blank' 表示在新窗口打开。",
    { examples: ["items", "menuItems"] },
  ),
  "component_field_set.value": {
    type: ANY,
    description: "条目内该路径的值。外链示例 'https://apps.microsoft.com/detail/9NN9316C8F8K'（同条目的 linkType 须另行写入 'url'）；站内页面填视图 id 且 linkType 设 'page'。协议白名单仅收 http/https/mailto/tel/data 与相对路径。",
    examples: ["https://apps.microsoft.com/detail/9NN9316C8F8K", "url", "view_projects"],
  },
  "component_config_set.patch": O(
    "给组件顶层 config 键整批写值。设整卡外链的标准写法：" +
    "{link:'https://apps.microsoft.com/detail/9NN9316C8F8K', linkType:'url', linkTarget:'_blank', sourceUrl:'https://apps.microsoft.com/detail/9NN9316C8F8K'}。" +
    "三种 scope 中仅 config 型（card / link-button / container）适用本动作；" +
    "items[i] 与 menuItems[i] 型必须经 component_field_set 的逐项路径写入。",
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
    { type: "string", description: `参数 ${key}（该动作运行期闸门消费；语义见本动作 purpose 与 README）` };
  const out: Record<string, unknown> = { type: sem.type, description: sem.description };
  if (sem.enum) out.enum = sem.enum;
  if (sem.examples) out.examples = sem.examples;
  if (sem.pattern) out.pattern = sem.pattern;
  if (sem.minimum !== undefined) out.minimum = sem.minimum;
  if (sem.maximum !== undefined) out.maximum = sem.maximum;
  if (sem.items) out.items = sem.items;
  return out;
}
