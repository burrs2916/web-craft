import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import {
  FEATURE_CARD_ITEM_LIMIT,
  FEATURE_COLUMN_MODES,
} from "../renderers/featureCardsShared";
import { BAND_CTA_HOVERS } from "../renderers/sectionBandShared";
import { CARD_LINK_FIELDS } from "../data/cardLink";

/** 悬停词表 = BAND_CTA_HOVERS 真源（link-button 四值），此处只贴中文标签 */
const HOVER_LABELS: Record<string, string> = {
  none: i18n.t("editor:featureCards.none_1"),
  lift: i18n.t("editor:featureCards.lift_2"),
  glow: i18n.t("editor:featureCards.glow_3"),
  liftGlow: i18n.t("editor:featureCards.liftGlow_4"),
};
const HOVER_OPTIONS = BAND_CTA_HOVERS.map((v) => ({
  label: HOVER_LABELS[v] ?? v,
  value: v,
}));
const COLUMN_MODE_LABELS: Record<string, string> = {
  auto: i18n.t("editor:featureCards.auto_5"),
  fixed: i18n.t("editor:featureCards.fixed_6"),
};
const COLUMN_MODE_OPTIONS = FEATURE_COLUMN_MODES.map((v) => ({
  label: COLUMN_MODE_LABELS[v] ?? v,
  value: v,
}));

/**
 * 内容卡网格（刀 C · r225 · 内容站桥接第四词）。
 *
 * 为什么是它（r220 设计单 #3 / 对账表区块层顺位 2）：role=feature-grid/pricing 现只有
 * list/container 薄承，参考站价值卡×3、ProjectCard 产品卡网格全被拆成 text 碎片堆。
 * 本件一次吃掉「数据驱动卡片网格 + 整卡可点」，hero-band 的 ctaItems 已把条目级
 * 链接契约跑通，items 是同一模式的网格版。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项 `link/linkTarget(_self|_blank)`（照 image / hero-band ctaItems 先例）；
 *   有链 ⇒ 整卡 <a> 可点，无链 ⇒ 诚实 <div> 不造假 href。
 * - 本件不携渐变键（标题不做渐变字；四键唯一语境在 text/hero-band/section-band，
 *   此处携带只会制造第二套语境 ⇒ 违例，锁测试有 /gradient/ 零命中判据）。
 * - 色带背景不归本件（刀 B 分工：section-band 管色带版式）；卡片底/描边留空 ⇒ 主题令牌回落。
 * - 逐卡 badge/meta/accentColor/嵌 CTA 本刀不立词（对账表 r225 裁决：宁缺勿造，
 *   pill-badge 落档或真机撞出再开；整卡可点已承入口语义）。
 */
export function registerFeatureCards(): void {
  componentRegistry.register({
    type: "feature-cards",
    name: i18n.t("editor:featureCards.name_内容卡网格_53"),
    icon: "grid_view",
    description: i18n.t("editor:featureCards.description_内容站特性_价值_定价卡网格_标题引_52"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 520 },
    minSize: { width: 640, height: 200 },
    defaultConfig: {
      title: i18n.t("editor:featureCards.title_我们能做什么_48"),
      titleFontSize: 30,
      lead: i18n.t("editor:featureCards.lead_7"),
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
        { icon: "⚡", title: i18n.t("editor:featureCards.title_快速起步_49"), desc: i18n.t("editor:featureCards.desc_8"), link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
        { icon: "🧩", title: i18n.t("editor:featureCards.title_模块化区块_50"), desc: i18n.t("editor:featureCards.desc_9"), link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
        { icon: "🚀", title: i18n.t("editor:featureCards.title_一键发布_51"), desc: i18n.t("editor:featureCards.desc_10"), link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
      ],
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/FeatureCardsRenderer").then(m => ({ default: m.FeatureCardsRenderer }))),
    configSchema: [
      // —— 内容（块标题/引导语照 section-band 同键同名；空槽诚实不渲染）——
      { key: "title", label: i18n.t("editor:featureCards.label_标题_1"), type: "text", group: i18n.t("editor:featureCards.group_内容_27"), help: i18n.t("editor:featureCards.help_留空_不渲染标题槽_54") },
      { key: "titleFontSize", label: i18n.t("editor:featureCards.label_标题字号_2"), type: "number", min: 12, max: 96, group: i18n.t("editor:featureCards.group_内容_28") },
      { key: "lead", label: i18n.t("editor:featureCards.label_引导语_3"), type: "textarea", group: i18n.t("editor:featureCards.group_内容_29"), help: i18n.t("editor:featureCards.help_留空_不渲染_换行按原样呈现_55") },
      { key: "leadFontSize", label: i18n.t("editor:featureCards.label_引导语字号_4"), type: "number", min: 10, max: 40, group: i18n.t("editor:featureCards.group_内容_30") },
      { key: "titleColor", label: i18n.t("editor:featureCards.label_标题色_5"), type: "color", group: i18n.t("editor:featureCards.group_内容_31"),
        help: i18n.t("editor:featureCards.help_留空随主题令牌_var_wc_tex_56") },
      { key: "leadColor", label: i18n.t("editor:featureCards.label_引导语色_6"), type: "color", group: i18n.t("editor:featureCards.group_内容_32"),
        help: i18n.t("editor:featureCards.help_留空随主题令牌_var_wc_tex_57") },
      { key: "items", label: i18n.t("editor:featureCards.label_卡片条目_7"), type: "list-editor", group: i18n.t("editor:featureCards.group_内容_33"),
        itemLabelKey: "title", addItemLabel: i18n.t("editor:featureCards.addItemLabel_添加卡片_70"), maxItems: FEATURE_CARD_ITEM_LIMIT,
        itemFields: [
          { key: "icon", label: i18n.t("editor:featureCards.label_图标_emoji_8"), type: "text", defaultValue: "",
            help: i18n.t("editor:featureCards.help_emoji_或单字符直接填入_如_留_58") },
          { key: "title", label: i18n.t("editor:featureCards.label_卡片标题_9"), type: "text", defaultValue: i18n.t("editor:featureCards.defaultValue_11"),
            help: i18n.t("editor:featureCards.help_留空_该条整张卡不渲染_幽灵卡_假占_59") },
          { key: "desc", label: i18n.t("editor:featureCards.label_描述_10"), type: "textarea", defaultValue: "",
            help: i18n.t("editor:featureCards.help_留空_不渲染描述槽_换行按原样呈现_60") },
          // Whole-card link: SAME four keys as card / container / link-button.
          // `hidden` receives the current item, so linkType/target/sourceUrl
          // fold away until a link is actually configured.
          ...CARD_LINK_FIELDS,
        ],
        help: i18n.t("editor:featureCards.help_每卡_icon_标题_描述_整卡可点_61") },
      // —— 网格 ——
      { key: "columnMode", label: i18n.t("editor:featureCards.label_列模式_11"), type: "select", group: i18n.t("editor:featureCards.group_网格_34"),
        options: COLUMN_MODE_OPTIONS,
        help: i18n.t("editor:featureCards.help_自动适配_参考站_auto_fit_62") },
      { key: "columns", label: i18n.t("editor:featureCards.label_列数_12"), type: "number", min: 1, max: 8, group: i18n.t("editor:featureCards.group_网格_35"),
        hidden: (c) => c.columnMode !== "fixed" },
      { key: "cardMinWidth", label: i18n.t("editor:featureCards.label_卡最小宽_13"), type: "number", min: 200, max: 640, group: i18n.t("editor:featureCards.group_网格_36"),
        hidden: (c) => c.columnMode !== "auto",
        help: i18n.t("editor:featureCards.help_参考站_minmax_260px_1_63") },
      { key: "gap", label: i18n.t("editor:featureCards.label_卡片间距_14"), type: "number", min: 0, max: 64, group: i18n.t("editor:featureCards.group_网格_37") },
      { key: "align", label: i18n.t("editor:featureCards.label_标题对齐_15"), type: "select", group: i18n.t("editor:featureCards.group_网格_38"),
        options: [
          { label: i18n.t("editor:featureCards.label_居中_16"), value: "center" },
          { label: i18n.t("editor:featureCards.label_左_17"), value: "left" },
        ],
        help: i18n.t("editor:featureCards.help_标题_引导语位置_卡片内容随其继承_64") },
      { key: "contentMaxWidth", label: i18n.t("editor:featureCards.label_内容限宽_18"), type: "number", min: 320, max: 3840, group: i18n.t("editor:featureCards.group_网格_39"),
        help: i18n.t("editor:featureCards.help_与_section_band_同尺_65") },
      { key: "paddingY", label: i18n.t("editor:featureCards.label_上下内边距_19"), type: "number", min: 0, max: 480, group: i18n.t("editor:featureCards.group_网格_40") },
      { key: "paddingX", label: i18n.t("editor:featureCards.label_左右内边距_20"), type: "number", min: 0, max: 240, group: i18n.t("editor:featureCards.group_网格_41") },
      // —— 卡片样式 ——
      { key: "cardBg", label: i18n.t("editor:featureCards.label_卡片底色_21"), type: "color", group: i18n.t("editor:featureCards.group_卡片样式_42"),
        help: i18n.t("editor:featureCards.help_留空随主题令牌_var_wc_sur_66") },
      { key: "cardRadius", label: i18n.t("editor:featureCards.label_卡片圆角_22"), type: "number", min: 0, max: 48, group: i18n.t("editor:featureCards.group_卡片样式_43") },
      { key: "cardPadding", label: i18n.t("editor:featureCards.label_卡片内边距_23"), type: "number", min: 0, max: 64, group: i18n.t("editor:featureCards.group_卡片样式_44") },
      { key: "cardBorderColor", label: i18n.t("editor:featureCards.label_卡片描边色_24"), type: "color", group: i18n.t("editor:featureCards.group_卡片样式_45"),
        hidden: (c) => Number(c.cardBorderWidth ?? 1) <= 0,
        help: i18n.t("editor:featureCards.help_留空随主题令牌_var_wc_bor_67") },
      { key: "cardBorderWidth", label: i18n.t("editor:featureCards.label_卡片描边宽_25"), type: "number", min: 0, max: 8, group: i18n.t("editor:featureCards.group_卡片样式_46"),
        help: i18n.t("editor:featureCards.help_0_不画描边_68") },
      { key: "cardHoverEffect", label: i18n.t("editor:featureCards.label_卡片悬停_26"), type: "select", group: i18n.t("editor:featureCards.group_卡片样式_47"),
        options: HOVER_OPTIONS,
        help: i18n.t("editor:featureCards.help_发布产物带_CSS_类规则_同_li_69") },
    ],
  });
}
