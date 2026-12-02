import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { FOOTER_LINK_ITEM_LIMIT, FOOTER_COLUMN_LIMIT } from "../renderers/siteFooterShared";

/**
 * 品牌字重选项词表（组件级品牌行专用；无 0 哨兵——品牌行必须给显式字重，缺省 800）。
 */
const BRAND_WEIGHT_OPTIONS = [
  { label: i18n.t("editor:siteFooter.label_常规_400_1"), value: "400" },
  { label: i18n.t("editor:siteFooter.label_中等_500_2"), value: "500" },
  { label: i18n.t("editor:siteFooter.label_半粗_600_3"), value: "600" },
  { label: i18n.t("editor:siteFooter.label_加粗_700_4"), value: "700" },
  { label: i18n.t("editor:siteFooter.label_特粗_800_5"), value: "800" },
];

/**
 * 字重选项词表（组件级/列级/行级共用；"0" = 继承哨兵仅供条目级使用，
 * 组件级 filter 掉——组件级必须给显式值，缺省 700）。
 */
const FOOTER_WEIGHT_OPTIONS = [
  { label: i18n.t("editor:siteFooter.label_跟随组件设置_6"), value: "0" },
  { label: i18n.t("editor:siteFooter.label_细体_300_7"), value: "300" },
  { label: i18n.t("editor:siteFooter.label_常规_400_8"), value: "400" },
  { label: i18n.t("editor:siteFooter.label_中等_500_9"), value: "500" },
  { label: i18n.t("editor:siteFooter.label_半粗_600_10"), value: "600" },
  { label: i18n.t("editor:siteFooter.label_加粗_700_11"), value: "700" },
  { label: i18n.t("editor:siteFooter.label_特粗_800_12"), value: "800" },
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
    name: i18n.t("editor:siteFooter.name_站点页脚_116"),
    icon: "deployed_code",
    description: i18n.t("editor:siteFooter.description_内容站页脚_品牌名_分栏链接_行_列_111"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 320 },
    minSize: { width: 640, height: 120 },
    defaultConfig: {
      brand: i18n.t("editor:siteFooter.brand_站点品牌_1"),
      copyright: i18n.t("editor:siteFooter.copyright_2026_站点品牌_保留所有权利_2"),
      columns: [
        {
          title: i18n.t("editor:siteFooter.title_产品_109"),
          links: [
            { text: i18n.t("editor:siteFooter.text_功能概览_112"), link: "/features", linkType: "url", linkTarget: "_self", sourceUrl: "" },
            { text: i18n.t("editor:siteFooter.text_定价_113"), link: "/pricing", linkType: "url", linkTarget: "_self", sourceUrl: "" },
          ],
        },
        {
          title: i18n.t("editor:siteFooter.title_资源_110"),
          links: [
            { text: i18n.t("editor:siteFooter.text_文档_114"), link: "/docs", linkType: "url", linkTarget: "_self", sourceUrl: "" },
            { text: i18n.t("editor:siteFooter.text_博客_115"), link: "/blog", linkType: "url", linkTarget: "_blank", sourceUrl: "" },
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
      { key: "brand", label: i18n.t("editor:siteFooter.label_品牌名_13"), type: "text", group: i18n.t("editor:siteFooter.group_内容_79"),
        help: i18n.t("editor:siteFooter.help_留空_不渲染品牌行_logo_图像槽_117") },
      { key: "brandFontSize", label: i18n.t("editor:siteFooter.label_品牌字号_14"), type: "number", min: 12, max: 40, group: i18n.t("editor:siteFooter.group_内容_80"),
        help: i18n.t("editor:siteFooter.help_品牌名文字大小_12_40_默认_1_118") },
      { key: "brandFontWeight", label: i18n.t("editor:siteFooter.label_品牌字重_15"), type: "select", group: i18n.t("editor:siteFooter.group_内容_81"),
        options: BRAND_WEIGHT_OPTIONS, defaultValue: "800",
        help: i18n.t("editor:siteFooter.help_品牌名的字重_默认_800_特粗_品_119") },
      { key: "brandColor", label: i18n.t("editor:siteFooter.label_品牌颜色_16"), type: "color", group: i18n.t("editor:siteFooter.group_内容_82"),
        help: i18n.t("editor:siteFooter.help_留空随主题令牌_var_wc_tex_120") },
      { key: "copyrightFontSize", label: i18n.t("editor:siteFooter.label_版权字号_17"), type: "number", min: 10, max: 24, group: i18n.t("editor:siteFooter.group_内容_83"),
        help: i18n.t("editor:siteFooter.help_版权行_及收起窄条_文字大小_10_121") },
      { key: "copyrightColor", label: i18n.t("editor:siteFooter.label_版权颜色_18"), type: "color", group: i18n.t("editor:siteFooter.group_内容_84"),
        help: i18n.t("editor:siteFooter.help_留空随主题令牌_var_wc_tex_122") },
      {
        // 行×列结构（2026-11-20 底层重构）：外层 list-editor = 列（列标题 title），
        // 每列的 links = 嵌套 list-editor（行 = 链接条目）——编辑视图与发布端分栏渲染
        // 一一对应。历史扁平 links 由 parseFooterColumnsFromConfig 读取时自动迁移，
        // 属性栏编辑后写回 columns 新形态（旧 links 键保留在 raw 中不再被消费）。
        key: "columns", label: i18n.t("editor:siteFooter.label_链接条目_19"), type: "list-editor", group: i18n.t("editor:siteFooter.group_内容_85"),
        itemLabelKey: "title", addItemLabel: i18n.t("editor:siteFooter.addItemLabel_添加列_159"), maxItems: FOOTER_COLUMN_LIMIT,
        itemFields: [
          { key: "title", label: i18n.t("editor:siteFooter.label_列标题_20"), type: "text", defaultValue: "",
            help: i18n.t("editor:siteFooter.help_这一栏的标题_如_产品_资源_发布端_123") },
          { key: "icon", label: i18n.t("editor:siteFooter.label_列图标_21"), type: "icon-picker", defaultValue: "",
            help: i18n.t("editor:siteFooter.help_列标题前的小图标_可选_留空_不显示_124") },
          { key: "iconSize", label: i18n.t("editor:siteFooter.label_图标尺寸_22"), type: "number", min: 0, max: 48, defaultValue: 0,
            help: i18n.t("editor:siteFooter.help_列标题图标尺寸_12_48_0_跟随_125") },
          { key: "fontSize", label: i18n.t("editor:siteFooter.label_列标题字号_23"), type: "number", min: 0, max: 40, defaultValue: 0,
            help: i18n.t("editor:siteFooter.help_列标题_分类名_字号_与链接行区分层_126") },
          { key: "fontWeight", label: i18n.t("editor:siteFooter.label_列标题字重_24"), type: "select", defaultValue: "0",
            options: FOOTER_WEIGHT_OPTIONS,
            help: i18n.t("editor:siteFooter.help_列标题_分类名_的字重_与链接行拉开_127") },
          { key: "color", label: i18n.t("editor:siteFooter.label_列标题颜色_25"), type: "color", defaultValue: "",
            help: i18n.t("editor:siteFooter.help_留空_跟随_列标题颜色_组件属性_默_128") },
          {
            key: "links", label: i18n.t("editor:siteFooter.label_本列链接_26"), type: "list-editor", group: i18n.t("editor:siteFooter.group_本列链接_86"),
            itemLabelKey: "text", addItemLabel: i18n.t("editor:siteFooter.addItemLabel_添加链接_160"), maxItems: FOOTER_LINK_ITEM_LIMIT,
            itemFields: [
              { key: "text", label: i18n.t("editor:siteFooter.label_链接文字_27"), type: "text", defaultValue: "链接",
                help: i18n.t("editor:siteFooter.help_留空_该行整行不渲染_幽灵链接_假可_129") },
              { key: "icon", label: i18n.t("editor:siteFooter.label_图标_28"), type: "icon-picker", defaultValue: "",
                help: i18n.t("editor:siteFooter.help_链接文字前的小图标_可选_留空_不显_130") },
              { key: "iconSize", label: i18n.t("editor:siteFooter.label_图标尺寸_29"), type: "number", min: 0, max: 48, defaultValue: 0,
                help: i18n.t("editor:siteFooter.help_这一行图标的尺寸_12_48_0_跟_131") },
              { key: "fontSize", label: i18n.t("editor:siteFooter.label_文字大小_30"), type: "number", min: 0, max: 40, defaultValue: 0,
                help: i18n.t("editor:siteFooter.help_这一行的字号_0_默认_13px_行_132") },
              { key: "fontWeight", label: i18n.t("editor:siteFooter.label_文字字重_31"), type: "select", defaultValue: "0",
                options: FOOTER_WEIGHT_OPTIONS,
                help: i18n.t("editor:siteFooter.help_这一行的字重_0_默认常规_400_133") },
              { key: "color", label: i18n.t("editor:siteFooter.label_文字颜色_32"), type: "color", defaultValue: "",
                help: i18n.t("editor:siteFooter.help_留空_默认弱化灰_随主题令牌_逐行可_134") },
              { key: "link", label: i18n.t("editor:siteFooter.label_跳转链接_33"), type: "text", defaultValue: "",
                help: i18n.t("editor:siteFooter.help_站内页填路径_如_about_外链填_135") },
              { key: "linkTarget", label: i18n.t("editor:siteFooter.label_打开方式_34"), type: "select", defaultValue: "_self",
                options: [
                  { label: i18n.t("editor:siteFooter.label_当前页_35"), value: "_self" },
                  { label: i18n.t("editor:siteFooter.label_新窗口_36"), value: "_blank" },
                ] },
              // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
              { key: "linkType", label: i18n.t("editor:siteFooter.label_链接类型_37"), type: "select", defaultValue: "url", options: [
                { label: i18n.t("editor:siteFooter.label_站内页面_切视图_38"), value: "page" },
                { label: i18n.t("editor:siteFooter.label_外部链接_39"), value: "url" },
                { label: i18n.t("editor:siteFooter.label_锚点滚动_40"), value: "anchor" },
              ] },
              { key: "sourceUrl", label: i18n.t("editor:siteFooter.label_源站_URL_41"), type: "text", defaultValue: "", hidden: () => true,
                help: i18n.t("editor:siteFooter.help_反推溯源字段_面板恒隐藏_目标视图缺_136") },
            ],
            help: i18n.t("editor:siteFooter.help_这一列下的链接行_每行_图标_文字_137"),
          },
        ],
        help: i18n.t("editor:siteFooter.help_按列组织_每列有列标题_列下挂各自的_138") },
      // 历史扁平形态（旧 raw 里的 links 键）只读兼容：面板不再提供编辑入口，
      // parseFooterColumnsFromConfig 读取时自动迁移到 columns 展示。
      { key: "copyright", label: i18n.t("editor:siteFooter.label_版权行_42"), type: "text", group: i18n.t("editor:siteFooter.group_内容_87"),
        help: i18n.t("editor:siteFooter.help_留空_不渲染版权行_139") },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: i18n.t("editor:siteFooter.label_背景_43"), type: "select", group: i18n.t("editor:siteFooter.group_色带_88"),
        options: [
          { label: i18n.t("editor:siteFooter.label_无底_透出页面背景_44"), value: "none" },
          { label: i18n.t("editor:siteFooter.label_色带_45"), value: "color" },
        ],
        help: i18n.t("editor:siteFooter.help_渐变底不立词_刀_B_同判据_页面级_140") },
      { key: "bgColor", label: i18n.t("editor:siteFooter.label_色带底色_46"), type: "color", group: i18n.t("editor:siteFooter.group_色带_89"), hidden: (c) => c.bgKind !== "color",
        help: i18n.t("editor:siteFooter.help_留空随主题令牌_var_wc_sur_141") },
      { key: "topBorderColor", label: i18n.t("editor:siteFooter.label_顶分隔线色_47"), type: "color", group: i18n.t("editor:siteFooter.group_色带_90"),
        hidden: (c) => Number(c.topBorderWidth ?? 1) <= 0,
        help: i18n.t("editor:siteFooter.help_留空随主题令牌_var_wc_bor_142") },
      { key: "topBorderWidth", label: i18n.t("editor:siteFooter.label_顶分隔线宽_48"), type: "number", min: 0, max: 8, group: i18n.t("editor:siteFooter.group_色带_91"),
        help: i18n.t("editor:siteFooter.help_0_不画顶分隔线_143") },
      // —— 版式（与 band 族同尺；品牌/版权随行对齐，链接列内容恒左排）——
      { key: "align", label: i18n.t("editor:siteFooter.label_内容对齐_49"), type: "select", group: i18n.t("editor:siteFooter.group_版式_92"),
        options: [
          { label: i18n.t("editor:siteFooter.label_左_50"), value: "left" },
          { label: i18n.t("editor:siteFooter.label_居中_51"), value: "center" },
        ],
        help: i18n.t("editor:siteFooter.help_品牌行_版权行的水平位置_链接列内文_144") },
      { key: "contentMaxWidth", label: i18n.t("editor:siteFooter.label_内容限宽_52"), type: "number", min: 320, max: 3840, group: i18n.t("editor:siteFooter.group_版式_93"),
        help: i18n.t("editor:siteFooter.help_与_section_band_同尺_145") },
      { key: "paddingY", label: i18n.t("editor:siteFooter.label_上下内边距_53"), type: "number", min: 0, max: 480, group: i18n.t("editor:siteFooter.group_版式_94") },
      { key: "paddingX", label: i18n.t("editor:siteFooter.label_左右内边距_54"), type: "number", min: 0, max: 240, group: i18n.t("editor:siteFooter.group_版式_95") },
      // 列头（分类标题）视觉层级（2026-11-21 属性化）：列 = 分类、行 = 子项，靠字号/颜色区分
      { key: "groupFontSize", label: i18n.t("editor:siteFooter.label_列标题字号_55"), type: "number", min: 10, max: 32, group: i18n.t("editor:siteFooter.group_版式_96"),
        help: i18n.t("editor:siteFooter.help_列标题_分类名_如_产品_资源_的字_146") },
      { key: "groupFontWeight", label: i18n.t("editor:siteFooter.label_列标题字重_56"), type: "select", group: i18n.t("editor:siteFooter.group_版式_97"),
        options: FOOTER_WEIGHT_OPTIONS.filter((o) => o.value !== "0"),
        defaultValue: "700",
        help: i18n.t("editor:siteFooter.help_列标题_分类名_的字重_与链接行拉开_147") },
      { key: "groupColor", label: i18n.t("editor:siteFooter.label_列标题颜色_57"), type: "color", group: i18n.t("editor:siteFooter.group_版式_98"),
        help: i18n.t("editor:siteFooter.help_留空随主题令牌_var_wc_tex_148") },
      { key: "iconSize", label: i18n.t("editor:siteFooter.label_图标尺寸_58"), type: "number", min: 12, max: 48, group: i18n.t("editor:siteFooter.group_版式_99"),
        help: i18n.t("editor:siteFooter.help_列头_链接行小图标的统一尺寸_12_149") },
      { key: "copyrightGap", label: i18n.t("editor:siteFooter.label_版权行间距_59"), type: "number", min: 0, max: 120, group: i18n.t("editor:siteFooter.group_版式_100"),
        help: i18n.t("editor:siteFooter.help_版权行_常驻底部_与上方最后一行链接_150") },
      { key: "columnMode", label: i18n.t("editor:siteFooter.label_分栏模式_60"), type: "select", group: i18n.t("editor:siteFooter.group_版式_101"),
        options: [
          { label: i18n.t("editor:siteFooter.label_自动折行_推荐_61"), value: "auto" },
          { label: i18n.t("editor:siteFooter.label_固定列数_62"), value: "fixed" },
        ],
        help: i18n.t("editor:siteFooter.help_auto_按内容自动折行_页脚惯例_151") },
      { key: "columnCount", label: i18n.t("editor:siteFooter.label_分栏列数_63"), type: "number", min: 1, max: 8, group: i18n.t("editor:siteFooter.group_版式_102"),
        defaultValue: 3, hidden: (c) => String(c.columnMode ?? "auto") !== "fixed",
        help: i18n.t("editor:siteFooter.help_分栏模式_固定列数时生效_1_8_152") },
      { key: "columnGap", label: i18n.t("editor:siteFooter.label_列间距_64"), type: "number", min: 4, max: 96, group: i18n.t("editor:siteFooter.group_版式_103"),
        help: i18n.t("editor:siteFooter.help_链接列与列之间的水平间距_4_96_153") },
      { key: "linkGap", label: i18n.t("editor:siteFooter.label_行间距_65"), type: "number", min: 2, max: 48, group: i18n.t("editor:siteFooter.group_版式_104"),
        help: i18n.t("editor:siteFooter.help_列内链接行与行的垂直间距_2_48_154") },
      // 贴底 + 展示方式（三端同尺：编辑区/发布/预览都从 siteFooterShared 裁决）
      { key: "reveal", label: i18n.t("editor:siteFooter.label_展示方式_66"), type: "select", group: i18n.t("editor:siteFooter.group_版式_105"),
        options: [
          { label: i18n.t("editor:siteFooter.label_常驻_始终在底部_67"), value: "always" },
          { label: i18n.t("editor:siteFooter.label_悬浮弹出_鼠标移入展开_68"), value: "hover" },
          { label: i18n.t("editor:siteFooter.label_滚动到底显示_69"), value: "on-scroll" },
        ],
        help: i18n.t("editor:siteFooter.help_页脚恒定贴页面最底部_不随其它区域高_155") },
      // 收起后保留行（公用属性 · 无侵入：显示什么/在哪自由选择，裁决单源 resolveFooterPeek）
      { key: "peekMode", label: i18n.t("editor:siteFooter.label_收起后显示内容_70"), type: "select", group: i18n.t("editor:siteFooter.group_版式_106"),
        options: [
          { label: i18n.t("editor:siteFooter.label_版权行文字_默认_71"), value: "copyright" },
          { label: i18n.t("editor:siteFooter.label_链接条目_自选一条_72"), value: "link" },
          { label: i18n.t("editor:siteFooter.label_无_空白窄条_73"), value: "none" },
        ],
        help: i18n.t("editor:siteFooter.help_鼠标移开后页脚收成一条窄条_保留的那_156") },
      { key: "peekLinkIndex", label: i18n.t("editor:siteFooter.label_收起后显示第几条链接_74"), type: "number", min: 0, max: 23, group: i18n.t("editor:siteFooter.group_版式_107"),
        help: i18n.t("editor:siteFooter.help_收起后显示内容_链接条目时生效_取全_157") },
      { key: "peekAlign", label: i18n.t("editor:siteFooter.label_版权行对齐_收起后_75"), type: "select", group: i18n.t("editor:siteFooter.group_版式_108"),
        options: [
          { label: i18n.t("editor:siteFooter.label_居左_76"), value: "left" },
          { label: i18n.t("editor:siteFooter.label_居中_默认_77"), value: "center" },
          { label: i18n.t("editor:siteFooter.label_居右_78"), value: "right" },
        ],
        help: i18n.t("editor:siteFooter.help_收起后窄条里版权行_或所选链接_文字_158") },
    ],
  });
}
