import { componentRegistry, lazy } from "../registryCore";
import { CHECK_ITEM_LIMIT } from "../renderers/checkListShared";

/**
 * 特性清单（刀 K · r235 · 内容站桥接第十一词，对账表区块层顺位 12）。
 *
 * 为什么是它（对账表 §4 裁决）：区块层剩余唯一「**有真机证据 + 低成本**」行 ——
 * r220 参考站解析实测 biosphere-static 项目详情页 `.feature-list` 命中（现形目标，
 * 非想象需求），list 变体 = 三处同构成本最低档。本件一次吃掉「通栏色带 + 标题/引导语 +
 * 字形条目阵列」整块形态（现落 feature-grid/list 角色被摊平成 text 碎片堆）。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项**单文字槽 `{ text }`**：前置字形（✓/✔/✅）是 text 的组成部分
 *   （参考站 DOM 终态实证 `<li>✓ 智能终端</li>`）；text 空 ⇒ 整条诚实丢弃（幽灵行防线）；
 *   icon/mark/done 键零立（双字形互撞 / 无生产者死键 / form-checkbox 输入化词表，
 *   裁决全文见 checkListShared 头注与对账表 r235 回写）。
 * - **链接 / 渐变 / hover / 动画 / 列与行面键零携带**（宁缺勿造，锁测有零命中判据）。
 * - 版式键 bgKind/bgColor/align/contentMaxWidth/paddingY/paddingX 与 band 族逐字同名
 *   （resolveBandLook 单源）；标题/引导语槽同名同尺 ⇒ 顶层 schema 键集与
 *   testimonial-wall 逐字同名等值（band 族第九次复用，锁测判据）。
 */
export function registerCheckList(): void {
  componentRegistry.register({
    type: "check-list",
    name: "特性清单",
    icon: "checklist",
    description:
      "内容站特性清单：通栏色带 + 标题/引导语槽 + 条目阵列（每条 = 一段文字，前置字形随文字原文；auto-fit 响应网格；条目不是链接 —— 入口由色带/卡片件承接）",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 420 },
    minSize: { width: 640, height: 200 },
    defaultConfig: {
      title: "核心功能",
      titleFontSize: 30,
      lead: "",
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      items: [
        { text: "✓ 多模式截屏（全屏 / 区域 / 长截图）" },
        { text: "✓ 系统级 OCR 文字识别" },
        { text: "✓ 全局快捷键与历史记录" },
      ],
      bgKind: "color",
      bgColor: "",
      align: "center",
      contentMaxWidth: 1000,
      paddingY: 64,
      paddingX: 48,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/CheckListRenderer").then(m => ({ default: m.CheckListRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "title", label: "标题", type: "text", group: "内容", help: "留空 = 不渲染标题槽" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 12, max: 96, group: "内容" },
      { key: "lead", label: "引导语", type: "textarea", group: "内容", help: "留空 = 不渲染；换行按原样呈现" },
      { key: "leadFontSize", label: "引导语字号", type: "number", min: 10, max: 40, group: "内容" },
      { key: "titleColor", label: "标题色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-heading)" },
      { key: "leadColor", label: "引导语色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-body)" },
      { key: "items", label: "清单条目", type: "list-editor", group: "内容",
        itemLabelKey: "text", addItemLabel: "添加条目", maxItems: CHECK_ITEM_LIMIT,
        itemFields: [
          { key: "text", label: "条目文字", type: "text", defaultValue: "✓ 一条特性",
            help: "条目原文（换行按原样呈现）；前置字形（✓/✔/✅）直接写进文字 —— 字形是文字的一部分，本件不另设图标字段；留空 = 该行不渲染（幽灵行 = 假行，诚实丢弃）" },
        ],
        help: "每条 = 一行带描边条目（格内恒左排、宽自适应排网格、窄屏自动折行）；条目不可点（特性清单是展示文字不是入口）" },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: "背景", type: "select", group: "色带",
        options: [
          { label: "无底（透出页面背景）", value: "none" },
          { label: "色带", value: "color" },
        ],
        help: "渐变底不立词（刀 B 同判据：页面级渐变归主题背景层）" },
      { key: "bgColor", label: "色带底色", type: "color", group: "色带", hidden: (c) => c.bgKind !== "color",
        help: "留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5)" },
      // —— 版式（与 band 族同尺；align 只 govern 标题/引导语行，条目行恒左排）——
      { key: "align", label: "内容对齐", type: "select", group: "版式",
        options: [
          { label: "居中", value: "center" },
          { label: "左", value: "left" },
        ],
        help: "标题/引导语的水平位置；清单条目恒左排（长文阅读方向，随 shared 口径）" },
      { key: "contentMaxWidth", label: "内容限宽", type: "number", min: 320, max: 3840, group: "版式",
        help: "与 section-band 同尺：通栏摆放、内容居中限宽（参考站清单常收窄到 ~700 = 填这个键，不另立列数键）" },
      { key: "paddingY", label: "上下内边距", type: "number", min: 0, max: 480, group: "版式" },
      { key: "paddingX", label: "左右内边距", type: "number", min: 0, max: 240, group: "版式" },
    ],
  });
}
