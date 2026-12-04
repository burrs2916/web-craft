import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import {
  FEATURE_CARD_ITEM_LIMIT,
  FEATURE_COLUMN_MODES,
} from "../renderers/featureCardsShared";
import { BAND_CTA_HOVERS } from "../renderers/sectionBandShared";
import { CARD_LINK_FIELDS } from "../data/cardLink";

/** 悬停词表 = BAND_CTA_HOVERS 真源（link-button 四值），此处只贴中文标签（feature-cards 同款） */
const HOVER_LABELS: Record<string, string> = {
  none: i18n.t("editor:articleListCard.none_1"),
  lift: i18n.t("editor:articleListCard.lift_2"),
  glow: i18n.t("editor:articleListCard.glow_3"),
  liftGlow: i18n.t("editor:articleListCard.liftGlow_4"),
};
const HOVER_OPTIONS = BAND_CTA_HOVERS.map((v) => ({
  label: HOVER_LABELS[v] ?? v,
  value: v,
}));
const COLUMN_MODE_LABELS: Record<string, string> = {
  auto: i18n.t("editor:articleListCard.auto_5"),
  fixed: i18n.t("editor:articleListCard.fixed_6"),
};
const COLUMN_MODE_OPTIONS = FEATURE_COLUMN_MODES.map((v) => ({
  label: COLUMN_MODE_LABELS[v] ?? v,
  value: v,
}));

/**
 * 文章列表卡（刀 I · r233 · 内容站桥接第九词）。
 *
 * 为什么是它（对账表区块层顺位 9）：role=list 专席现裸承（list/table 无卡语义），
 * 博客/资讯页的文章卡阵列（标题+摘要+日期/标签+入口）被拆成 text 碎片堆。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项 `{ title, excerpt, date, tag, link, linkTarget }`：
 *   有链 ⇒ 整卡 <a> 可点（文章卡→详情页 = 站内导航的 DOM 终态稳定事实，feature-cards
 *   同判据）；无链 ⇒ 诚实 <div> 不造假 href。date 文字原文直出（不拆键、不 datetime 化）。
 * - **版式/卡片键与 feature-cards 逐字同名**（同一把尺：columnMode/columns/cardMinWidth/
 *   gap/cardBg/cardRadius/cardPadding/cardBorderColor/cardBorderWidth/cardHoverEffect +
 *   align/contentMaxWidth/paddingY/paddingX + 标题/引导语六槽），外观裁决复用
 *   featureCardsShared，零第二把尺；色带背景不归本件（刀 B 分工：section-band 地盘）。
 * - 本件不立：卡面图槽（预判契约 = 卡面文字槽 + 链接；媒体由 image 件单摆，r224/r229
 *   同判据）；多标签/胶囊形态（pill-badge 地盘）；作者/头像/分页（真机撞出再开）。
 */
export function registerArticleListCard(): void {
  componentRegistry.register({
    type: "article-list-card",
    name: i18n.t("editor:articleListCard.name_文章列表卡_54"),
    icon: "article",
    description: i18n.t("editor:articleListCard.description_内容站博客_资讯文章列表_标题引导语_53"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 520 },
    minSize: { width: 640, height: 200 },
    defaultConfig: {
      title: i18n.t("editor:articleListCard.title_最新文章_49"),
      titleFontSize: 30,
      lead: i18n.t("editor:articleListCard.lead_7"),
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      align: "center",
      contentMaxWidth: 1000,
      paddingY: 24,
      paddingX: 24,
      columnMode: "auto",
      columns: 3,
      cardMinWidth: 260,
      gap: 20,
      cardBg: "",
      cardRadius: 16,
      cardPadding: 20,
      cardBorderColor: "",
      cardBorderWidth: 1,
      cardHoverEffect: "liftGlow",
      items: [
        { title: i18n.t("editor:articleListCard.title_把网站复现成可编辑组件_50"), excerpt: i18n.t("editor:articleListCard.excerpt_8"), date: "2026-11-01", tag: i18n.t("editor:articleListCard.tag_9"), link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
        { title: i18n.t("editor:articleListCard.title_双轨推进的节奏_51"), excerpt: i18n.t("editor:articleListCard.excerpt_10"), date: "2026-10-28", tag: i18n.t("editor:articleListCard.tag_11"), link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
        { title: i18n.t("editor:articleListCard.title_三处同构纪律_52"), excerpt: i18n.t("editor:articleListCard.excerpt_12"), date: "2026-10-20", tag: i18n.t("editor:articleListCard.tag_13"), link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
      ],
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/ArticleListCardRenderer").then(m => ({ default: m.ArticleListCardRenderer }))),
    configSchema: [
      // —— 内容（块标题/引导语照 feature-cards/section-band 同键同名；空槽诚实不渲染）——
      { key: "title", label: i18n.t("editor:articleListCard.label_标题_1"), type: "text", group: i18n.t("editor:articleListCard.group_内容_28"), help: i18n.t("editor:articleListCard.help_留空_不渲染标题槽_55") },
      { key: "titleFontSize", label: i18n.t("editor:articleListCard.label_标题字号_2"), type: "number", min: 12, max: 96, group: i18n.t("editor:articleListCard.group_内容_29") },
      { key: "lead", label: i18n.t("editor:articleListCard.label_引导语_3"), type: "textarea", group: i18n.t("editor:articleListCard.group_内容_30"), help: i18n.t("editor:articleListCard.help_留空_不渲染_换行按原样呈现_56") },
      { key: "leadFontSize", label: i18n.t("editor:articleListCard.label_引导语字号_4"), type: "number", min: 10, max: 40, group: i18n.t("editor:articleListCard.group_内容_31") },
      { key: "titleColor", label: i18n.t("editor:articleListCard.label_标题色_5"), type: "color", group: i18n.t("editor:articleListCard.group_内容_32"),
        help: i18n.t("editor:articleListCard.help_留空随主题令牌_var_wc_tex_57") },
      { key: "leadColor", label: i18n.t("editor:articleListCard.label_引导语色_6"), type: "color", group: i18n.t("editor:articleListCard.group_内容_33"),
        help: i18n.t("editor:articleListCard.help_留空随主题令牌_var_wc_tex_58") },
      { key: "items", label: i18n.t("editor:articleListCard.label_文章条目_7"), type: "list-editor", group: i18n.t("editor:articleListCard.group_内容_34"),
        itemLabelKey: "title", addItemLabel: i18n.t("editor:articleListCard.addItemLabel_添加文章_72"), maxItems: FEATURE_CARD_ITEM_LIMIT,
        itemFields: [
          { key: "title", label: i18n.t("editor:articleListCard.label_文章标题_8"), type: "text", defaultValue: i18n.t("editor:articleListCard.defaultValue_14"),
            help: i18n.t("editor:articleListCard.help_留空_该条整张卡不渲染_幽灵卡_假入_59") },
          { key: "excerpt", label: i18n.t("editor:articleListCard.label_摘要_9"), type: "textarea", defaultValue: "",
            help: i18n.t("editor:articleListCard.help_留空_不渲染摘要段_换行按原样呈现_60") },
          { key: "date", label: i18n.t("editor:articleListCard.label_日期_10"), type: "text", defaultValue: "",
            help: i18n.t("editor:articleListCard.help_文字原文直出_如_2026_11_0_61") },
          { key: "tag", label: i18n.t("editor:articleListCard.label_标签_11"), type: "text", defaultValue: "",
            help: i18n.t("editor:articleListCard.help_分类_标签文字_单段_留空_不显示_62") },
          // Whole-card link: SAME four keys as card / feature-cards / container.
          ...CARD_LINK_FIELDS,
        ],
        help: i18n.t("editor:articleListCard.help_每卡_标题_摘要_标签_日期行_整卡_63") },
      // —— 网格（与 feature-cards 同键同名同尺）——
      { key: "columnMode", label: i18n.t("editor:articleListCard.label_列模式_12"), type: "select", group: i18n.t("editor:articleListCard.group_网格_35"),
        options: COLUMN_MODE_OPTIONS,
        help: i18n.t("editor:articleListCard.help_自动适配_auto_fit_minm_64") },
      { key: "columns", label: i18n.t("editor:articleListCard.label_列数_13"), type: "number", min: 1, max: 8, group: i18n.t("editor:articleListCard.group_网格_36"),
        hidden: (c) => c.columnMode !== "fixed" },
      { key: "cardMinWidth", label: i18n.t("editor:articleListCard.label_卡最小宽_14"), type: "number", min: 200, max: 640, group: i18n.t("editor:articleListCard.group_网格_37"),
        hidden: (c) => c.columnMode !== "auto",
        help: i18n.t("editor:articleListCard.help_与_feature_cards_同尺_65") },
      { key: "gap", label: i18n.t("editor:articleListCard.label_卡片间距_15"), type: "number", min: 0, max: 64, group: i18n.t("editor:articleListCard.group_网格_38") },
      { key: "align", label: i18n.t("editor:articleListCard.label_标题对齐_16"), type: "select", group: i18n.t("editor:articleListCard.group_网格_39"),
        options: [
          { label: i18n.t("editor:articleListCard.label_居中_17"), value: "center" },
          { label: i18n.t("editor:articleListCard.label_左_18"), value: "left" },
        ],
        help: i18n.t("editor:articleListCard.help_标题_引导语位置_卡内文字恒左排_长_66") },
      { key: "contentMaxWidth", label: i18n.t("editor:articleListCard.label_内容限宽_19"), type: "number", min: 320, max: 3840, group: i18n.t("editor:articleListCard.group_网格_40"),
        help: i18n.t("editor:articleListCard.help_与_section_band_fea_67") },
      { key: "paddingY", label: i18n.t("editor:articleListCard.label_上下内边距_20"), type: "number", min: 0, max: 480, group: i18n.t("editor:articleListCard.group_网格_41") },
      { key: "paddingX", label: i18n.t("editor:articleListCard.label_左右内边距_21"), type: "number", min: 0, max: 240, group: i18n.t("editor:articleListCard.group_网格_42") },
      // —— 卡片样式（与 feature-cards 同键同名同尺）——
      { key: "cardBg", label: i18n.t("editor:articleListCard.label_卡片底色_22"), type: "color", group: i18n.t("editor:articleListCard.group_卡片样式_43"),
        help: i18n.t("editor:articleListCard.help_留空随主题令牌_var_wc_sur_68") },
      { key: "cardRadius", label: i18n.t("editor:articleListCard.label_卡片圆角_23"), type: "number", min: 0, max: 48, group: i18n.t("editor:articleListCard.group_卡片样式_44") },
      { key: "cardPadding", label: i18n.t("editor:articleListCard.label_卡片内边距_24"), type: "number", min: 0, max: 64, group: i18n.t("editor:articleListCard.group_卡片样式_45") },
      { key: "cardBorderColor", label: i18n.t("editor:articleListCard.label_卡片描边色_25"), type: "color", group: i18n.t("editor:articleListCard.group_卡片样式_46"),
        hidden: (c) => Number(c.cardBorderWidth ?? 1) <= 0,
        help: i18n.t("editor:articleListCard.help_留空随主题令牌_var_wc_bor_69") },
      { key: "cardBorderWidth", label: i18n.t("editor:articleListCard.label_卡片描边宽_26"), type: "number", min: 0, max: 8, group: i18n.t("editor:articleListCard.group_卡片样式_47"),
        help: i18n.t("editor:articleListCard.help_0_不画描边_70") },
      { key: "cardHoverEffect", label: i18n.t("editor:articleListCard.label_卡片悬停_27"), type: "select", group: i18n.t("editor:articleListCard.group_卡片样式_48"),
        options: HOVER_OPTIONS,
        help: i18n.t("editor:articleListCard.help_发布产物带_CSS_类规则_同_fe_71") },
    ],
  });
}
