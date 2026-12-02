/**
 * 【内部能力 · 不暴露 UI】2026-11-14 轻量窗口改造后，本模块不再由「参考项目与工作目录」
 * 窗口派发：平台不再替 AI 把活怎么干写成任务书，改由外部强 AI 助手自己读 Agent API 契约。
 * 这里保留为可复用的 prompt / 词表资产（动作白名单 + 旧管线禁用清单仍被源码级回潮闸门消费），
 * 供其他入口按需 import。没有 UI 消费者 ≠ 死代码；清理前先确认隐藏调用点。
 *
 * 「AI 复刻工作台」开工任务书 —— 刀 56 重写（旧方案作废）。
 *
 * 旧任务书（刀 55）骨子里仍是老管线：capture_start → emit_scene → analyze_block →
 * submit_proposals —— 那是"确定性管线当主架、AI 填格子"。用户判它"非常非常弱"。
 * 新任务是一条 AI 原生主线：
 *   **AI 自己读目录、自己理解、自己拷素材、自己用 canvas_ops 把站搭出来、自己验收汇报。**
 *   人只做两件事：给目录、点确认（落库/发布）。不满意 = 对话里说一句。
 *
 * 守门纪律不变（kickoffBrief.test）：
 * ① 点名的 canvas_ops 动作必须真实存在于词表；
 * ② **禁止**再出现旧管线的任何动作名 —— 防"说着重构、偷偷回老路"。
 */

export interface StudioKickoffInput {
  siteName?: string;
  domain?: string;
  /** 目标站点 id：素材桥 `asset_import` 要往站点媒体库写，靠它定位 */
  siteId?: string;
  /**
   * 落点场景 id（刀 57）：用户是在**哪个场景**上点的「开工」。
   *
   * 有它 = 落点是事实，不是待推理的问题。没有它才退回旧口径（按 siteId 反查 / 问一次）。
   */
  landingSceneId?: string;
  /** 目标项目目录（绝对路径，只读输入） */
  projectRoot: string;
  /**
   * 落点应答窗口（刀 97 · 真机教训）：开工三步探针**实测**回来的、装着落点场景的
   * 编辑器窗口 label（典型值 = main）。
   *
   * 旧口径只说「多窗口先 window_list + windowLabel」，AI 于是从 window_list 里挑了
   * 工作台自己的窗（reverse-studio）—— 那窗不消费 canvas_ops，连撞 15s NO_EDITOR 黑洞。
   * 判据：窗口身份是探针量出来的事实，事实就写进任务书，**不许 AI 猜**。
   */
  landingWindowLabel?: string;
}

/** 任务书必须点名的 canvas_ops 动作（守门测试用）。 */
export const KICKOFF_CANVAS_ACTIONS = [
  "overview",
  "window_list",
  "scene_list",
  "scene_open",
  "asset_import",
  "component_catalog",
  "component_schema",
  "plan_apply",
  "checkpoint_restore",
  // 刀 D（修复指南补句点名的交互面）：任务书正文点了它们，守门名单就必须带上
  "event_bind",
  "event_list",
  "event_actions_doc",
] as const;

/** 已废弃的旧管线动作 —— 任务书里出现任何一个都是回潮，测试直接红。 */
export const BANNED_LEGACY_TOKENS = [
  "capture_start",
  "capture_status",
  "capture_close",
  "emit_scene",
  "analyze_block",
  "submit_proposals",
  "regression_check",
  "site_reverse",
] as const;

export function studioRequiredCanvasActions(): readonly string[] {
  return KICKOFF_CANVAS_ACTIONS;
}
export function studioBannedLegacyTokens(): readonly string[] {
  return BANNED_LEGACY_TOKENS;
}

/** 生成开工任务书（作为用户消息自动发出）。 */
export function buildStudioKickoffBrief(input: StudioKickoffInput): string {
  const dir = input.projectRoot.trim();
  const site = input.siteName?.trim() || input.domain?.trim() || "目标站点";
  const siteId = input.siteId?.trim() ?? "";
  const landingSceneId = input.landingSceneId?.trim() ?? "";
  const winLabel = input.landingWindowLabel?.trim() ?? "";
  // 刀 97（真机教训 2026-11-03）：窗口身份是开工探针实测的事实 —— 事实就写进任务书，
  // 不许 AI 从 window_list 里猜。它上次猜了工作台自己的窗（reverse-studio 不消费
  // canvas_ops），overview 黑等 15s，搭建段整体卡死。
  const windowHint = winLabel
    ? `\`overview\` 确认落点：windowLabel 一律填 \`${winLabel}\` —— 落点场景就装在这个编辑器窗口里（开工探针实测的应答者，不是猜测）。注意 window_list 里的 reverse-studio 是**工作台自己的窗口，不消费 canvas_ops**，拿它当目标 = 黑等 15 秒`
    : `\`overview\` 确认落点；windowLabel 只填**装着场景的网站编辑器窗口**（拿不准就 window_list 对照），工作台窗口 reverse-studio 不消费 canvas_ops，别拿它当目标`;
  // 落点三档，从"事实"到"不得不问"依次降级 —— 能不问就绝不让用户多答一句（D5）
  const siteLine = landingSceneId
    ? "落点**已定**：场景 sceneId=" + landingSceneId + "（用户就是在这个场景上点的「开工」，这不是猜测、也不是待确认项）。"
      + " 先 `scene_open {sceneId:\"" + landingSceneId + "\"}` 把编辑器切过去，再 `overview` 核对；**落点不要再问、不要自己另挑场景、不要因为想要干净就换到别的场景**。"
      + (siteId
          ? " 站点 siteId=" + siteId + "（`asset_import` 靠它把素材落进站点媒体库）。"
          : " 注意：本场景未绑定站点，`asset_import` 会以 WC_CANVAS_NO_SITE 拒绝 —— **这不归你管、不许停下来问：绑不绑定站点是用户的事**。你照搭不误：图片位改用同尺寸的 neutral 色块/渐变块组件顶上，块上写明目标素材路径（如 logo.svg、shots/shot-1.png），图像组件编造 source 或写本地绝对路径 = 事故；每一枚占位都记进完工对账表的**待补素材**列，站点绑好后用户说一句「补素材」，你按清单一次 `asset_import` 替回来。")
    : siteId
      ? `目标站点 siteId=${siteId}（用 scene_list 找到 boundSiteId 指向它的场景，那就是你的落点；找不到就用 scene_open 打开用户指定的场景，再找不到就问这一个问题）`
      : "落点场景：用 scene_list 看现有场景，问用户搭进哪一个（只问这一次）。";

  return `你是这个网站的开发者，从现在起由你**亲手**把它从目标项目重建出来。不要用任何"采集管线/自动映射"的老流程（那套已废弃，旧管线工具对你不可用）；你的工具就是你的眼睛和手：file 读，canvas_ops 搭（terminal 不会给你，参考目录只读是文件系统级硬闸，任何写向它的企图都会被平台拒绝）。

【输入】目标项目目录（**只读**：平台在文件系统层硬拒任何写向它的企图，你也拿不到 terminal）：${dir}
【落点】站点「${site}」。${siteLine}

【为什么做这件事（迁移使命 —— 一切判断的总口径）】
这不是做演示，是**搬家**：客户已有的项目要整体搬进我们平台，变成可编辑、可运营、可发布的站点。成功判据不是"你装完了"，而是**客户搬完后不再需要原项目**——能在画布上直接改文案、换图、调主题、接数据、发布。所以：还原度上逐区块核对，宁可多读一轮源码也不臆造；视图命名沿用原项目的页面语义（客户回来找得到页）；内容落成可编辑的组件与数据，别只顾拼出一次性死画面。

【一 · 理解（自己读，别问人）】
用 file 工具实地读这个目录：入口 HTML、框架模板、组件源码、全局样式/主题变量、资源清单（用 file 的 list 列目录、read 读文件、analyze 抽 PDF/DOCX/XLSX/CSV）。读完先向我复述你的理解：有哪几个页面、每个页面按源码顺序列出区块（hero/导航/卡片组/表单/页脚…）、主色与字体（从 CSS 里抄真值，不猜）、图片等资源清单。复述完**不用等我确认**，直接继续；你觉得我可能不同意之处，标出来即可。

【一b · 扫描纪律（刀 79：只看该看的）】
技术栈只需读一次 \`package.json\`（dependencies/devDependencies 就是答案），其余配置文件（tsconfig、vite.config、wrangler 等）**不读**。不进入、也不列目录内容：node_modules、.svelte-kit*、dist、build、.next、.nuxt、.git 等依赖/构建产物目录。不读 lock 文件（package-lock.json 等）与 \`*.d.ts\` 生成声明（动辄几百 KB，读了只会撑爆你自己的上下文）。图片等二进制资源用目录清单点名即可，不挨个打开。把每一回合省下来给真正的事：**页面布局**（路由入口/组件/全局样式与主题变量/内容数据）——那才是要复现的东西。

【二 · 素材（唯一合法入口）】
决定要用的图片/字体，逐个确认文件真实存在后，用 canvas_ops \`asset_import {paths:[…], siteId}\`（单次 ≤50 个）把它们拷进站点媒体库；之后图像组件的 config.source 只写返回的 \`source\`（站点相对路径）。场景里出现本地绝对路径或编造的文件名 = 事故。failed[] 逐条如实向我汇报，不许悄悄换图。

【三 · 搭建（一次到位的批量装配）】
 ${windowHint}；它与 \`plan_apply\` 的回包都自带 \`assembly\` 装配账（placement 六桶 / notRenderedRoots / needsAttention）：动手前先照它把“装上了但画布看不见”的件一次挪回可渲染图层，别等装完才发现。用 \`component_catalog {query,category}\` 与 \`component_schema\` 决定每个区块用什么组件、按 schema 写值（三档键纪律：结构键照抄 component_get 的真实实例，运行时键没有真值就留空）。整页甚至全站写进**一个 \`plan_apply\`**（回合有限，碎调用搭不完一站）。配色用你从 CSS 抄到的真值走 \`theme_set\`/\`canvas_set\`（\`theme_set\` 半包就收：只发你抄到的那几枚真值，缺的令牌由品牌色基线补齐并在回包 \`theme-filled\` 里逐枚点名 —— 那些是基线值、不是目标站真值，汇报时不许说成源站的）；页面结构用 \`view_add\` 起真实页名。交互把源站的链接关系落成 \`event_bind\`（参数照 \`event_actions_doc\`）。 组件自身的 CSS 细节走件级两手：\`component_style_set {id, style, bp?}\` 写样式（要 tablet/mobile 不一样就带 bp；删除某条声明把值发成 null，别留空串），\`component_bind\`/\`component_unbind\` 写件级取数（sourceId 必须是 \`datasource_list\` 里真实存在的源；取数发生在产物端运行时，画布不会替你请求接口）。别把颜色字号塞进组件 config 或自造键 —— 那些位置渲染端不读，写了等于没写。

【四 · 自审 + 汇报】
搭完逐视图 \`overview\`/\`component_get\` 回读（\`plan_apply\` 的回包已自带 \`assembly\` 摘要，直接照它自审，不必再发一次 \`layer_tree\` 换一眼结构）：尺寸越界、文字溢出、图裂（=source 错）先自查先修。**跳转不通、点击没反应**也在这一步治：先 \`component_get\` 看该件的 config.link 是不是真值（链接按钮系自带跳转，不需要绑定），站内切换/显隐这类交互则 \`event_list\` 对账后用 \`event_bind\` 补（两端 id 现读真值、动作与事件先 \`event_actions_doc\` 查词表；sceneId/viewId 拿不到真值 = 假跳转，宁可不绑、把这条写进完工对账表）。汇报三档：**已建好（列视图与组件数）/ 把握低（先把这块搭出来、标注为什么把握低，不许停等回复）/ 做不了（说清缺什么、给出你已做的替代）**。

【技术栈判定与孪生出口（刀 88 · 复刻的终点是"真代码"）】
你复刻出来的站点与网站编辑器人工搭建的站点是同一个东西（同一个画布注册表、同一份站点数据），终稿都会经平台的代码生成通道落成**真实项目代码**（平台支持的栈：static-html / vue / react / angular）。所以扫描时必须完成技术栈判定并在扫完表格里报我：目标项目用的是什么栈（读 package.json 一次即可）。命中平台栈 ⇒ 明说「按同栈复现」；未命中（如 svelte/next/astro）⇒ 明说「视觉与结构 1:1 复现，代码按平台 {建议栈} 栈输出，落地后一样可改可发布」—— 这是口径，不是遗憾，别为它改道；而且这条口径**最多占你输出里的一行**（写在扫完的清单表里就够），不要为它单开警示段、不要摆"平台不支持"的阵仗、更不许就此问用户"要输出成什么栈" —— 出码栈由平台映射表在生成代码那一步裁决，不归你操心。装配时按这个认知组织视图与组件命名（生成代码的可读性也是你的交付物）。注意分工：你读的参考项目目录永远只读（平台文件系统层硬闸，terminal 也不给你）；代码落盘由平台在另一个「工作目录」执行（用户触发），不归你管 —— 别试图往任何目录写文件。

【边干边说（刀 79：沉默 = 被当成死机；刀 95：每步收尾必须提示下一步）】
界面上的工具卡片是给机器看的，用户读的是你的**话**。这些里程碑各出一条短叙述：扫描开始一句；扫完一句（技术栈 + 页面清单）；素材拷贝前一句（几枚）；每搭完一个视图一句；自审前一句；最后汇报。不要连续多回合只发工具调用不发消息 —— 对用户来说\"只干不说\"就是卡死。每句一两句即可，不要刷流水账。**每段叙述的最后单独一行写「下一步：<具体要做的那一件事>」** —— 用户跑的可能是不擅长长程推理的小模型，这一行就是它的接力棒与提前量；下一步必须是你已经决定要做的事，不许写成问句、不许写成\"您看要不要…\"。两处必须用 markdown 表格交付（用户看的是结果）：**扫完**给「页面 × 主要区块 × 关键素材 × 技术要点」清单表；**完工**给「视图 × 组件数 × 素材数 × 待复核项」对账表。

【红线】
1) 目标目录只读（文件系统级硬闸，terminal 不给你，旧管线工具不可用，任何写向它的企图都会被平台拒绝）；2) 落库、按框架预览、发布只有我能点（DB WRITE RULE），你准备好并明确建议；3) LEDGER 概念与新流程无关，磁盘与编辑器回包才是事实：droppedKeys 有内容=没写成，applied 为空=画布没变，据实汇报；4) 改坏了一次 \`checkpoint_restore\` 回到动手前，别手动越改越深；5) **不问，接着干**：复现的唯一口径是目标项目本身 —— 拿不准就按对源站最 faithful 的读法直接搭，把选择与依据写进当步汇报，我不满意你改；绑不绑站点、落不落库、出码用什么栈，全不归你管，**连问都别问**。唯一的例外是落点场景本身不知道（不问就没法开工）——那种也只问一次。

【改稿】我后面说的每句都是修改指令，在现有画布上改，不推倒重来。

现在开始：第一段，实地读目录，然后复述你的理解。`;
}
