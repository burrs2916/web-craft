import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { LOGO_MARQUEE_ITEM_LIMIT, LOGO_MARQUEE_DIRECTIONS } from "../renderers/logoMarqueeShared";

const DIRECTION_LABELS: Record<string, string> = {
  left: i18n.t("editor:logoMarquee.left_1"),
  right: i18n.t("editor:logoMarquee.right_2"),
};
const DIRECTION_OPTIONS = LOGO_MARQUEE_DIRECTIONS.map((v) => ({
  label: DIRECTION_LABELS[v] ?? v,
  value: v,
}));

/**
 * 品牌跑马灯（刀 G · r231 · 内容站桥接第七词，对账表区块层顺位 5）。
 *
 * 为什么是它（对账表 §4 裁决）：营销站「合作伙伴/客户 logo 带」高频，但 role 词表无
 * marquee 专席 ⇒ 现落 section 摊平成 section-band/container + image/text 碎片，
 * 逐枚摆不成带（无组标题槽、无色带、动画更无处表达）。本件一次吃掉「通栏色带 +
 * 标题/引导语 + logo 无缝循环带」的整块形态，版式与 band 族同尺同名（AI 已在
 * hero/section/footer/stat 上学过这套键，零新词汇负担）。
 *
 * 动画出码口径先例（词表第一枚「动画即终态组成部分」的件）：跑马灯不跑 = 没复现，
 * 与 countUp「终态静息」判据相反 ⇒ codegen 必出 @keyframes <style>（纯 CSS 无缝循环，
 * 零 JS 零 pageScripts；对账表 r231 裁决回写）。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项 `{ name, source, link, linkTarget }`：source 与 image 顶层键逐字同名
 *   （留空 = 文字 wordmark 形态，双空 = 整条诚实丢弃）；link/linkTarget 与
 *   image / hero-band ctaItems / feature-cards items 四方逐字同名，无链不出 <a>。
 * - 版式键 bgKind/bgColor/align/contentMaxWidth/paddingY/paddingX 与 band 族逐字同名
 *   （resolveBandLook 单源）；标题/引导语槽与 section-band/feature-cards/stat-band 同名。
 * - 渐变零携带 / BAND_CTA_HOVERS 词表零携带（刀 C 同判据，锁测有零命中判据）；
 *   pauseOnHover = 携链可达性必需（非 hover 装饰词汇，裁决见 shared 头注）。
 */
export function registerLogoMarquee(): void {
  componentRegistry.register({
    type: "logo-marquee",
    name: i18n.t("editor:logoMarquee.name_品牌跑马灯_54"),
    icon: "brand_metrics",
    description: i18n.t("editor:logoMarquee.description_营销站客户_合作伙伴_logo_跑马_53"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 340 },
    minSize: { width: 640, height: 160 },
    defaultConfig: {
      title: i18n.t("editor:logoMarquee.title_合作伙伴_52"),
      titleFontSize: 30,
      lead: "",
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      items: [
        { name: i18n.t("editor:logoMarquee.name_品牌_A_55"), source: "", link: "", linkTarget: "_self" },
        { name: i18n.t("editor:logoMarquee.name_品牌_B_56"), source: "", link: "", linkTarget: "_self" },
        { name: i18n.t("editor:logoMarquee.name_品牌_C_57"), source: "", link: "", linkTarget: "_self" },
        { name: i18n.t("editor:logoMarquee.name_品牌_D_58"), source: "", link: "", linkTarget: "_self" },
        { name: i18n.t("editor:logoMarquee.name_品牌_E_59"), source: "", link: "", linkTarget: "_self" },
      ],
      direction: "left",
      duration: 30,
      gap: 48,
      logoHeight: 44,
      pauseOnHover: true,
      bgKind: "color",
      bgColor: "",
      align: "center",
      contentMaxWidth: 1000,
      paddingY: 48,
      paddingX: 48,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/LogoMarqueeRenderer").then(m => ({ default: m.LogoMarqueeRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "title", label: i18n.t("editor:logoMarquee.label_标题_1"), type: "text", group: i18n.t("editor:logoMarquee.group_内容_34"), help: i18n.t("editor:logoMarquee.help_留空_不渲染标题槽_60") },
      { key: "titleFontSize", label: i18n.t("editor:logoMarquee.label_标题字号_2"), type: "number", min: 12, max: 96, group: i18n.t("editor:logoMarquee.group_内容_35") },
      { key: "lead", label: i18n.t("editor:logoMarquee.label_引导语_3"), type: "textarea", group: i18n.t("editor:logoMarquee.group_内容_36"), help: i18n.t("editor:logoMarquee.help_留空_不渲染_换行按原样呈现_61") },
      { key: "leadFontSize", label: i18n.t("editor:logoMarquee.label_引导语字号_4"), type: "number", min: 10, max: 40, group: i18n.t("editor:logoMarquee.group_内容_37") },
      { key: "titleColor", label: i18n.t("editor:logoMarquee.label_标题色_5"), type: "color", group: i18n.t("editor:logoMarquee.group_内容_38"),
        help: i18n.t("editor:logoMarquee.help_留空随主题令牌_var_wc_tex_62") },
      { key: "leadColor", label: i18n.t("editor:logoMarquee.label_引导语色_6"), type: "color", group: i18n.t("editor:logoMarquee.group_内容_39"),
        help: i18n.t("editor:logoMarquee.help_留空随主题令牌_var_wc_tex_63") },
      { key: "items", label: i18n.t("editor:logoMarquee.label_品牌条目_7"), type: "list-editor", group: i18n.t("editor:logoMarquee.group_内容_40"),
        itemLabelKey: "name", addItemLabel: i18n.t("editor:logoMarquee.addItemLabel_添加品牌_78"), maxItems: LOGO_MARQUEE_ITEM_LIMIT,
        itemFields: [
          { key: "name", label: i18n.t("editor:logoMarquee.label_品牌名_8"), type: "text", defaultValue: i18n.t("editor:logoMarquee.defaultValue_3"),
            help: i18n.t("editor:logoMarquee.help_无图时作为文字_wordmark_呈_64") },
          { key: "source", label: i18n.t("editor:logoMarquee.label_图片路径_9"), type: "text", defaultValue: "",
            help: i18n.t("editor:logoMarquee.help_与图片件_source_同口径_媒体_65") },
          { key: "link", label: i18n.t("editor:logoMarquee.label_跳转链接_10"), type: "text", defaultValue: "",
            help: i18n.t("editor:logoMarquee.help_站内页填路径_如_partners_66") },
          { key: "linkTarget", label: i18n.t("editor:logoMarquee.label_打开方式_11"), type: "select", defaultValue: "_self",
            options: [
              { label: i18n.t("editor:logoMarquee.label_当前页_12"), value: "_self" },
              { label: i18n.t("editor:logoMarquee.label_新窗口_13"), value: "_blank" },
            ] },
          // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
          { key: "linkType", label: i18n.t("editor:logoMarquee.label_链接类型_14"), type: "select", defaultValue: "url", options: [
            { label: i18n.t("editor:logoMarquee.label_站内页面_切视图_15"), value: "page" },
            { label: i18n.t("editor:logoMarquee.label_外部链接_16"), value: "url" },
            { label: i18n.t("editor:logoMarquee.label_锚点滚动_17"), value: "anchor" },
          ] },
          { key: "sourceUrl", label: i18n.t("editor:logoMarquee.label_源站_URL_18"), type: "text", defaultValue: "", hidden: () => true,
            help: i18n.t("editor:logoMarquee.help_反推溯源字段_面板恒隐藏_目标视图缺_67") },
        ],
        help: i18n.t("editor:logoMarquee.help_每格_logo_图_或品牌名_wor_68") },
      // —— 跑马灯动画（词表首枚动画件；纯 CSS 零 JS）——
      { key: "direction", label: i18n.t("editor:logoMarquee.label_滚动方向_19"), type: "select", group: i18n.t("editor:logoMarquee.group_跑马灯_41"),
        options: DIRECTION_OPTIONS,
        help: i18n.t("editor:logoMarquee.help_右滚_同一份_keyframes_倒_69") },
      { key: "duration", label: i18n.t("editor:logoMarquee.label_循环时长_秒_20"), type: "number", min: 8, max: 120, group: i18n.t("editor:logoMarquee.group_跑马灯_42"),
        help: i18n.t("editor:logoMarquee.help_走完一整份_logo_带的时长_越小_70") },
      { key: "gap", label: i18n.t("editor:logoMarquee.label_logo_间距_21"), type: "number", min: 0, max: 120, group: i18n.t("editor:logoMarquee.group_跑马灯_43"),
        help: i18n.t("editor:logoMarquee.help_落格右外边距_无缝循环的数学前提_轨_71") },
      { key: "logoHeight", label: i18n.t("editor:logoMarquee.label_logo_高度_22"), type: "number", min: 16, max: 120, group: i18n.t("editor:logoMarquee.group_跑马灯_44"),
        help: i18n.t("editor:logoMarquee.help_全带恒定高_宽按比例_合作墙单尺惯例_72") },
      { key: "pauseOnHover", label: i18n.t("editor:logoMarquee.label_悬停暂停_23"), type: "toggle", group: i18n.t("editor:logoMarquee.group_跑马灯_45"),
        help: i18n.t("editor:logoMarquee.help_鼠标移入暂停_带链接时点得到的前提_73") },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: i18n.t("editor:logoMarquee.label_背景_24"), type: "select", group: i18n.t("editor:logoMarquee.group_色带_46"),
        options: [
          { label: i18n.t("editor:logoMarquee.label_无底_透出页面背景_25"), value: "none" },
          { label: i18n.t("editor:logoMarquee.label_色带_26"), value: "color" },
        ],
        help: i18n.t("editor:logoMarquee.help_渐变底不立词_刀_B_同判据_页面级_74") },
      { key: "bgColor", label: i18n.t("editor:logoMarquee.label_色带底色_27"), type: "color", group: i18n.t("editor:logoMarquee.group_色带_47"), hidden: (c) => c.bgKind !== "color",
        help: i18n.t("editor:logoMarquee.help_留空随主题令牌_var_wc_sur_75") },
      // —— 版式（与 band 族同尺；align 只 govern 标题/引导语行，跑马灯带恒满视口宽）——
      { key: "align", label: i18n.t("editor:logoMarquee.label_内容对齐_28"), type: "select", group: i18n.t("editor:logoMarquee.group_版式_48"),
        options: [
          { label: i18n.t("editor:logoMarquee.label_居中_29"), value: "center" },
          { label: i18n.t("editor:logoMarquee.label_左_30"), value: "left" },
        ],
        help: i18n.t("editor:logoMarquee.help_标题_引导语的水平位置_跑马灯带随内_76") },
      { key: "contentMaxWidth", label: i18n.t("editor:logoMarquee.label_内容限宽_31"), type: "number", min: 320, max: 3840, group: i18n.t("editor:logoMarquee.group_版式_49"),
        help: i18n.t("editor:logoMarquee.help_与_section_band_同尺_77") },
      { key: "paddingY", label: i18n.t("editor:logoMarquee.label_上下内边距_32"), type: "number", min: 0, max: 480, group: i18n.t("editor:logoMarquee.group_版式_50") },
      { key: "paddingX", label: i18n.t("editor:logoMarquee.label_左右内边距_33"), type: "number", min: 0, max: 240, group: i18n.t("editor:logoMarquee.group_版式_51") },
    ],
  });
}
