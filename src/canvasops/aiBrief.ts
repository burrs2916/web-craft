import i18n from "../core/i18n";
/**
 * 「AI 搭建」任务书（刀 53）。
 *
 * 为什么单独成文件：该指令是用户点击按钮时发出的**唯一**提示文本，
 * 它决定 AI 首先执行任务还是提出多项反问。写成纯函数是为了可测——
 * 一旦词表里有的动作被漏写、或写进了还没实现的动作，测试就会红。
 *
 * 铁律：只写 canvas_ops 词表里真实存在的动作（词表单一事实源在
 * executor.ts 的 CANVAS_OPS_ACTION_LIST / Rust 的 CANVAS_OPS_ACTIONS）。
 * 任务书里出现不存在的动作，会导致 AI 调用必然失败。
 */

export interface SiteBuildBriefInput {
  /** 当前载入的场景 id（编辑器已打开的那份） */
  sceneId: string;
  sceneName?: string;
  viewCount?: number;
  componentCount?: number;
  /** 目标项目目录（绝对路径）。不传则任务书限定 AI 仅可询问此项 */
  sourceDir?: string | null;
}

/** 任务书必须点名的动作（缺失任一项即视为词表漂移）。 */
const REQUIRED_ACTIONS = [
  "overview",
  "window_list",
  "component_catalog",
  "field_types",
  "component_schema",
  "component_get",
  "component_add",
  "component_update",
  // 刀 93（决策项 ㉑ 第一段）：件级样式与件级数据绑定 —— 任务书未点名时，AI 只会用 config 拼凑样式
  "component_style_set",
  "component_bind",
  "component_unbind",
  "canvas_set",
  "theme_set",
  "view_add",
  "view_switch",
  "api_set",
  "datasource_add",
  "event_bind",
  "plan_apply",
  "checkpoint_list",
  "checkpoint_restore",
  "scene_list",
  "scene_open",
] as const;

export function siteBuildRequiredActions(): readonly string[] {
  return REQUIRED_ACTIONS;
}

/**
 * 组装任务书。返回的文本会作为用户消息直接进对话并自动发出。
 */
export function buildSiteBuildBrief(input: SiteBuildBriefInput): string {
  const name = input.sceneName?.trim() || i18n.t("canvasops:aiBrief.s_1");
  const dir = input.sourceDir?.trim();

  const state = [
    i18n.t(`canvasops:aiBrief.t_2`, { p0: input.sceneId }),
    input.viewCount != null ? i18n.t(`canvasops:aiBrief.t_3`, { p0: input.viewCount }) : "",
    input.componentCount != null ? i18n.t(`canvasops:aiBrief.t_4`, { p0: input.componentCount }) : "",
  ]
    .filter(Boolean)
    .join("；");

  const source = dir
    ? `目标项目目录（**只读**，严禁写入任何内容）：${dir}
使用 file 工具读取其 HTML、文案、图片清单与结构（read/list/exists/analyze），不得使用 terminal，也不得使用 site_reverse 等旧管线工具；目录内容由你自行理解，不得反向询问用户网站外观。`
    : i18n.t(`canvasops:aiBrief.t_5`);

  return `你现在的身份是本网站的开发者兼决策者。编辑器已打开，你可直接执行操作，无需他人代为点击。

【目标场景】${name}。${state}
${source}

【工具与顺序】编辑器能力集中于 canvas_ops 单一门面（action + args）。以下顺序不得跳过：
1. \`{action:"overview"}\` —— 确认当前场景与上述目标一致；回包自带 \`assembly\` 装配核对（placement 六桶 / notRenderedRoots / needsAttention）：先据其将“已装配但画布不可见”的组件一次性迁移回可渲染图层；若 \`window_list\` 显示多个窗口，先用 windowLabel 指定目标窗口再继续。
2. 选型与取值依据文档：\`component_catalog {query,category}\` 挑选组件（其输出将每个组件的键分为 scalarKeys / trickyKeys / avoidKeys 三档）、\`field_types\` 查看各类型值的写法；确定后用 \`component_schema {type}\` 或 \`component_get\` 获取真实形状。**页脚/底部版权栏一律使用 \`site-footer\` 组件**（版权文字填 \`copyright\`，品牌填 \`brand\`），每个视图必须各有一个；添加后将其宽度改为画布宽度（component_update transform.width = canvasConfig.width）并置 x=0，以实现通栏。严禁用 \`text\` 手写 © 版权行——各视图坐标不一致且长页中版权行会偏离底部。site-footer 恒定贴页面最底部、不偏移，无需设置 y 坐标（位置由 bottom:0 语义决定、不可拖动）；用 \`reveal\` 选择展示方式：always 常驻 / hover 鼠标移入显示 / on-scroll 滚动到底显示。
3. 装配一次到位：整页乃至整站写入**一个** \`plan_apply\` 批量（预检不通过则整批不执行，硬失败默认整批回滚）；不得逐组件单次调用——回合数有限，零散调用无法完成整站。
4. 结构之外写入真实值：画布背景/尺寸用 \`canvas_set\`，配色令牌用 \`theme_set\`，多页用 \`view_add\`/\`view_switch\`，接口与数据用 \`api_set\`+\`datasource_add\`，交互用 \`event_bind\`（参数依据 \`event_actions_doc\`）。源站的 CSS 细节不得写入 config 或自造键：件级样式用 \`component_style_set {id, style, bp?}\`（值为 null = 删除该条声明；位置/尺寸/显隐/层序仍归 \`component_update\` 的 transform/visible/zIndex）；件级取数用 \`component_bind\`/\`component_unbind\`（sourceId 必须是真实存在的数据源；绑定由产物端运行时取数，画布不会代为请求接口）。

【强制约束】
- 不得虚构取值。avoidKeys/trickyKeys 等结构键必须照抄 \`component_get\` 返回的真实实例；设备、数据表、数据源、媒体等运行时键，无真实值时**留空**，不得以虚构 id 占位。
- 不得谎报结果。每次写入均返回写后真值：droppedKeys 有内容 = 对应键未生效；applied 为空 = 画布未变化；声称i18n.t("canvasops:aiBrief.s_6")之前必须核对回包。
- 不得代替用户操作。发布、按框架预览、反推草稿落库均为用户按钮，你不代点。目标目录是输入，只允许写入编辑器。

【错误恢复】系统在你首次改动本场景前已自动创建检查点。\`checkpoint_list\` 可查询、\`checkpoint_restore\` 可恢复。注意：组件与画布的改动可通过 Ctrl+Z 撤销，**视图与数据层的改动会清空历史栈、只能依靠检查点恢复**；主题令牌无法通过 Ctrl+Z 撤销，修改前先 \`theme_get\` 留存旧值。

【交付要求】完成后直接汇报：创建了哪些视图、各视图组件数量、使用的组件类型、把握不足的区块（逐条列出，用户将逐块给出修改意见）。用户后续每条消息均为修改指令——在现有画布上修改，不得推倒重建。`;
}
