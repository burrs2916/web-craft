import { componentRegistry, lazy } from "../registryCore";
import { FOOTER_LINK_ITEM_LIMIT, FOOTER_COLUMN_LIMIT } from "../renderers/siteFooterShared";

/**
 * 品牌字重选项词表（组件级品牌行专用；无 0 哨兵——品牌行必须给显式字重，缺省 800）。
 */
const BRAND_WEIGHT_OPTIONS = [
  { label: "常规 400", value: "400" },
  { label: "中等 500", value: "500" },
  { label: "半粗 600", value: "600" },
  { label: "加粗 700", value: "700" },
  { label: "特粗 800", value: "800" },
];

/**
 * 字重选项词表（组件级/列级/行级共用；"0" = 继承哨兵仅供条目级使用，
 * 组件级 filter 掉——组件级必须给显式值，缺省 700）。
 */
const FOOTER_WEIGHT_OPTIONS = [
  { label: "跟随组件设置", value: "0" },
  { label: "细体 300", value: "300" },
  { label: "常规 400", value: "400" },
  { label: "中等 500", value: "500" },
  { label: "半粗 600", value: "600" },
  { label: "加粗 700", value: "700" },
  { label: "特粗 800", value: "800" },
];

/**
 * 页脚（刀 E · r229 · 内容站桥接第五词，对账表区块层顺位 3）。
 *
 * 为什么是它（r220 设计单 P1 / 对账表 §4 裁决）：role=footer 现只有 container/text/
 * list/link-button 薄承 —— 链接拍平灰字已被 link-button 止血，但「页脚不成栏」仍是
 * r221 验收口径（"页脚成栏"）的欠账。本件一次吃掉「品牌 + 分栏链接 + 版权」的通栏
 * 页脚形态，链接契约与 image/hero-band/feature-cards 四方逐字同名。
 *
 * 契约口径（2026-11-20 列×行底层重构 + 2026-11-21 层级样式属性化后）：
 * - columns 两级 list-editor：外层列（title/icon/fontSize/fontWeight/color + 嵌套 links），
 *   行级（text/icon/fontSize/fontWeight/color/link/linkType/linkTarget/sourceUrl）；
 *   行×列视图与发布端分栏渲染一一对应；层级样式继承链 = 条目级（0/空 = 继承）→
 *   组件级 groupFontSize/groupFontWeight/groupColor → 主题令牌，缺省与历史产物逐字节等价；
 * - 版式键与 band 族同名复用（bgKind/bgColor/align/contentMaxWidth/paddingY/paddingX
 *   → resolveBandLook 单源）；顶分隔线 topBorderColor/topBorderWidth（0 ⇒ 不画）；
 * - 渐变零携带 / hover 词表零携带 / logo 媒体槽零携带（宁缺勿造，
 *   锁测有 /gradient/ 与 hover 键零命中判据）。
 */
export function registerSiteFooter(): void {
  componentRegistry.register({
    type: "site-footer",
    name: "站点页脚",
    icon: "deployed_code",
    description:
      "内容站页脚：品牌名 + 分栏链接（行×列结构：每列有列标题，列下挂各自的链接行，每行带跳转/打开方式，无链诚实不可点）+ 版权行，通栏色带随主题令牌。【层级样式】列=分类、行=子项：组件级 groupFontSize/groupFontWeight/groupColor 定基调，列/行条目可逐条覆盖（fontSize/fontWeight/color，0/空 = 继承上级）—— 拉开分类与子项的视觉层级。【选型引导】只要做站点页脚/底部版权栏/© 版权信息，一律用本组件（把文案填 copyright/band 键），不要用 text 手写版权行——用 text 拼的页脚坐标各异、三视图对不齐、长页会跑中间。【贴底】本组件恒定贴页面最底部、不覆盖上方内容（页面高度自动为页脚让位），reveal 控制展示方式：always 常驻 / hover 悬浮弹出 / on-scroll 滚动到底显示；hover/on-scroll 收起后只保留一条窄条，显示什么由 peekMode 自由选择（版权行文字 / 链接条目任选一条 / 空白）、水平位置由 peekAlign 左/中/右动态调；展开态内容超出组件盒时可在页脚上滚动鼠标查看全量（overflow-y:auto，不写死裁切）；位置由 bottom:0 语义决定、不可拖动，无需设置 y 坐标。",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 320 },
    minSize: { width: 640, height: 120 },
    defaultConfig: {
      brand: "站点品牌",
      copyright: "© 2026 站点品牌. 保留所有权利。",
      columns: [
        {
          title: "产品",
          links: [
            { text: "功能概览", link: "/features", linkType: "url", linkTarget: "_self", sourceUrl: "" },
            { text: "定价", link: "/pricing", linkType: "url", linkTarget: "_self", sourceUrl: "" },
          ],
        },
        {
          title: "资源",
          links: [
            { text: "文档", link: "/docs", linkType: "url", linkTarget: "_self", sourceUrl: "" },
            { text: "博客", link: "/blog", linkType: "url", linkTarget: "_blank", sourceUrl: "" },
          ],
        },
      ],
      bgKind: "color",
      bgColor: "",
      topBorderColor: "",
      topBorderWidth: 1,
      align: "left",
      contentMaxWidth: 1000,
      paddingY: 48,
      paddingX: 48,
      groupFontSize: 13,
      groupFontWeight: 700,
      groupColor: "",
      iconSize: 16,
      brandFontSize: 17,
      brandFontWeight: 800,
      brandColor: "",
      copyrightFontSize: 12,
      copyrightColor: "",
      columnMode: "auto",
      columnCount: 3,
      columnGap: 24,
      linkGap: 8,
      copyrightGap: 14,
      reveal: "always",
      peekMode: "copyright",
      peekLinkIndex: 0,
      peekAlign: "center",
    } as Record<string, unknown>,
    capabilities: {
      // 贴底页脚：位置由 bottom:0 语义决定，禁止拖动避免偏移（与编辑画布/发布端同尺）。
      resizable: true, rotatable: false, draggable: false, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/SiteFooterRenderer").then(m => ({ default: m.SiteFooterRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "brand", label: "品牌名", type: "text", group: "内容",
        help: "留空 = 不渲染品牌行；logo 图像槽暂未开放（撞了再立词，画布可单摆 image 件）" },
      { key: "brandFontSize", label: "品牌字号", type: "number", min: 12, max: 40, group: "内容",
        help: "品牌名文字大小（12–40，默认 17）" },
      { key: "brandFontWeight", label: "品牌字重", type: "select", group: "内容",
        options: BRAND_WEIGHT_OPTIONS, defaultValue: "800",
        help: "品牌名的字重，默认 800 特粗（品牌语义）" },
      { key: "brandColor", label: "品牌颜色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-heading)" },
      { key: "copyrightFontSize", label: "版权字号", type: "number", min: 10, max: 24, group: "内容",
        help: "版权行（及收起窄条）文字大小（10–24，默认 12）" },
      { key: "copyrightColor", label: "版权颜色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-muted)（弱化灰）" },
      {
        // 行×列结构（2026-11-20 底层重构）：外层 list-editor = 列（列标题 title），
        // 每列的 links = 嵌套 list-editor（行 = 链接条目）——编辑视图与发布端分栏渲染
        // 一一对应。历史扁平 links 由 parseFooterColumnsFromConfig 读取时自动迁移，
        // 属性栏编辑后写回 columns 新形态（旧 links 键保留在 raw 中不再被消费）。
        key: "columns", label: "链接条目", type: "list-editor", group: "内容",
        itemLabelKey: "title", addItemLabel: "添加列", maxItems: FOOTER_COLUMN_LIMIT,
        itemFields: [
          { key: "title", label: "列标题", type: "text", defaultValue: "",
            help: "这一栏的标题（如「产品」「资源」）；发布端按列分栏渲染，同列链接共享此标题" },
          { key: "icon", label: "列图标", type: "icon-picker", defaultValue: "",
            help: "列标题前的小图标（可选）；留空 = 不显示" },
          { key: "iconSize", label: "图标尺寸", type: "number", min: 0, max: 48, defaultValue: 0,
            help: "列标题图标尺寸（12–48）；0 = 跟随「图标尺寸」组件属性（默认 16）" },
          { key: "fontSize", label: "列标题字号", type: "number", min: 0, max: 40, defaultValue: 0,
            help: "列标题（分类名）字号，与链接行区分层级；0 = 跟随「列标题字号」组件属性（默认 13）" },
          { key: "fontWeight", label: "列标题字重", type: "select", defaultValue: "0",
            options: FOOTER_WEIGHT_OPTIONS,
            help: "列标题（分类名）的字重，与链接行拉开层级；0 = 跟随「列标题字重」组件属性（默认 700 加粗）" },
          { key: "color", label: "列标题颜色", type: "color", defaultValue: "",
            help: "留空 = 跟随「列标题颜色」组件属性（默认随主题令牌）；链接行默认弱化灰 —— 选更深/更亮的色可拉开层级" },
          {
            key: "links", label: "本列链接", type: "list-editor", group: "本列链接",
            itemLabelKey: "text", addItemLabel: "添加链接", maxItems: FOOTER_LINK_ITEM_LIMIT,
            itemFields: [
              { key: "text", label: "链接文字", type: "text", defaultValue: "链接",
                help: "留空 = 该行整行不渲染（幽灵链接 = 假可点，诚实丢弃）" },
              { key: "icon", label: "图标", type: "icon-picker", defaultValue: "",
                help: "链接文字前的小图标（可选）；留空 = 不显示" },
              { key: "iconSize", label: "图标尺寸", type: "number", min: 0, max: 48, defaultValue: 0,
                help: "这一行图标的尺寸（12–48）；0 = 跟随「图标尺寸」组件属性（默认 16）" },
              { key: "fontSize", label: "文字大小", type: "number", min: 0, max: 40, defaultValue: 0,
                help: "这一行的字号；0 = 默认 13px —— 行是分类下的子项，通常不大于列标题" },
              { key: "fontWeight", label: "文字字重", type: "select", defaultValue: "0",
                options: FOOTER_WEIGHT_OPTIONS,
                help: "这一行的字重；0 = 默认常规（400）—— 行是分类下的子项，通常不比列标题粗" },
              { key: "color", label: "文字颜色", type: "color", defaultValue: "",
                help: "留空 = 默认弱化灰（随主题令牌）；逐行可覆盖" },
              { key: "link", label: "跳转链接", type: "text", defaultValue: "",
                help: "站内页填路径（如 /about）；外链填完整地址；留空 = 该行不可点（诚实外观）" },
              { key: "linkTarget", label: "打开方式", type: "select", defaultValue: "_self",
                options: [
                  { label: "当前页", value: "_self" },
                  { label: "新窗口", value: "_blank" },
                ] },
              // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
              { key: "linkType", label: "链接类型", type: "select", defaultValue: "url", options: [
                { label: "站内页面（切视图）", value: "page" },
                { label: "外部链接", value: "url" },
                { label: "锚点滚动", value: "anchor" },
              ] },
              { key: "sourceUrl", label: "源站 URL", type: "text", defaultValue: "", hidden: () => true,
                help: "反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址" },
            ],
            help: "这一列下的链接行（每行：图标 + 文字 + 跳转 + 打开方式）",
          },
        ],
        help: "按列组织：每列有列标题，列下挂各自的链接行；发布端按列分栏渲染" },
      // 历史扁平形态（旧 raw 里的 links 键）只读兼容：面板不再提供编辑入口，
      // parseFooterColumnsFromConfig 读取时自动迁移到 columns 展示。
      { key: "copyright", label: "版权行", type: "text", group: "内容",
        help: "留空 = 不渲染版权行" },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: "背景", type: "select", group: "色带",
        options: [
          { label: "无底（透出页面背景）", value: "none" },
          { label: "色带", value: "color" },
        ],
        help: "渐变底不立词（刀 B 同判据：页面级渐变归主题背景层）" },
      { key: "bgColor", label: "色带底色", type: "color", group: "色带", hidden: (c) => c.bgKind !== "color",
        help: "留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5)" },
      { key: "topBorderColor", label: "顶分隔线色", type: "color", group: "色带",
        hidden: (c) => Number(c.topBorderWidth ?? 1) <= 0,
        help: "留空随主题令牌 var(--wc-border)" },
      { key: "topBorderWidth", label: "顶分隔线宽", type: "number", min: 0, max: 8, group: "色带",
        help: "0 = 不画顶分隔线" },
      // —— 版式（与 band 族同尺；品牌/版权随行对齐，链接列内容恒左排）——
      { key: "align", label: "内容对齐", type: "select", group: "版式",
        options: [
          { label: "左", value: "left" },
          { label: "居中", value: "center" },
        ],
        help: "品牌行/版权行的水平位置；链接列内文字恒左排（页脚惯例）" },
      { key: "contentMaxWidth", label: "内容限宽", type: "number", min: 320, max: 3840, group: "版式",
        help: "与 section-band 同尺：通栏摆放、内容居中限宽" },
      { key: "paddingY", label: "上下内边距", type: "number", min: 0, max: 480, group: "版式" },
      { key: "paddingX", label: "左右内边距", type: "number", min: 0, max: 240, group: "版式" },
      // 列头（分类标题）视觉层级（2026-11-21 属性化）：列 = 分类、行 = 子项，靠字号/颜色区分
      { key: "groupFontSize", label: "列标题字号", type: "number", min: 10, max: 32, group: "版式",
        help: "列标题（分类名，如「产品」「资源」）的字号；链接行恒为 13px —— 拉大即可与子项拉开层级" },
      { key: "groupFontWeight", label: "列标题字重", type: "select", group: "版式",
        options: FOOTER_WEIGHT_OPTIONS.filter((o) => o.value !== "0"),
        defaultValue: "700",
        help: "列标题（分类名）的字重，与链接行拉开层级；默认 700 加粗（分类语义），链接行默认常规 400" },
      { key: "groupColor", label: "列标题颜色", type: "color", group: "版式",
        help: "留空随主题令牌 var(--wc-text-body)；链接行用弱化灰（var(--wc-text-muted)）—— 选更深/更亮的色可与子项区分" },
      { key: "iconSize", label: "图标尺寸", type: "number", min: 12, max: 48, group: "版式",
        help: "列头/链接行小图标的统一尺寸（12–48，默认 16）；列/行条目 iconSize 可逐条覆盖" },
      { key: "copyrightGap", label: "版权行间距", type: "number", min: 0, max: 120, group: "版式",
        help: "版权行（常驻底部）与上方最后一行链接的距离；高度自适应会跟随此间距，不会挨在一起（默认 14）" },
      { key: "columnMode", label: "分栏模式", type: "select", group: "版式",
        options: [
          { label: "自动折行（推荐）", value: "auto" },
          { label: "固定列数", value: "fixed" },
        ],
        help: "auto = 按内容自动折行（页脚惯例）；fixed = 固定列数（定价三列类惯例），列数由「分栏列数」决定" },
      { key: "columnCount", label: "分栏列数", type: "number", min: 1, max: 8, group: "版式",
        defaultValue: 3, hidden: (c) => String(c.columnMode ?? "auto") !== "fixed",
        help: "分栏模式=固定列数时生效（1–8）" },
      { key: "columnGap", label: "列间距", type: "number", min: 4, max: 96, group: "版式",
        help: "链接列与列之间的水平间距（4–96，默认 24）" },
      { key: "linkGap", label: "行间距", type: "number", min: 2, max: 48, group: "版式",
        help: "列内链接行与行的垂直间距（2–48，默认 8）" },
      // 贴底 + 展示方式（三端同尺：编辑区/发布/预览都从 siteFooterShared 裁决）
      { key: "reveal", label: "展示方式", type: "select", group: "版式",
        options: [
          { label: "常驻（始终在底部）", value: "always" },
          { label: "悬浮弹出（鼠标移入展开）", value: "hover" },
          { label: "滚动到底显示", value: "on-scroll" },
        ],
        help: "页脚恒定贴页面最底部、不随其它区域高度偏移。always=常驻；hover=收成窄条移入展开；on-scroll=滚到页底才展开" },
      // 收起后保留行（公用属性 · 无侵入：显示什么/在哪自由选择，裁决单源 resolveFooterPeek）
      { key: "peekMode", label: "收起后显示内容", type: "select", group: "版式",
        options: [
          { label: "版权行文字（默认）", value: "copyright" },
          { label: "链接条目（自选一条）", value: "link" },
          { label: "无（空白窄条）", value: "none" },
        ],
        help: "鼠标移开后页脚收成一条窄条，保留的那一行显示什么：版权行文字 / 从链接条目里选一条 / 空白。仅 hover 与 on-scroll 生效（always 常驻不收起）" },
      { key: "peekLinkIndex", label: "收起后显示第几条链接", type: "number", min: 0, max: 23, group: "版式",
        help: "收起后显示内容=链接条目时生效：取全部列展开后的链接行序（第 0 列自上而下，再第 1 列…，从 0 开始数）；越界或该行无文字时回退显示版权行" },
      { key: "peekAlign", label: "版权行对齐（收起后）", type: "select", group: "版式",
        options: [
          { label: "居左", value: "left" },
          { label: "居中（默认）", value: "center" },
          { label: "居右", value: "right" },
        ],
        help: "收起后窄条里版权行（或所选链接）文字的水平位置：左/中/右动态可调，不写死" },
    ],
  });
}
