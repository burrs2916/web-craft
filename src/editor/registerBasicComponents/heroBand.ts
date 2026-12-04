import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import {
  BAND_CTA_VARIANTS,
  BAND_CTA_HOVERS,
  BAND_GRADIENT_DIRECTION_VALUES,
} from "../renderers/sectionBandShared";

/** 渐变方向：值表来自 sectionBandShared（单一真源），此处只贴中文标签 */
const DIRECTION_LABELS: Record<string, string> = {
  "to-right": i18n.t("editor:heroBand.s_1"),
  "to-left": i18n.t("editor:heroBand.s_2"),
  "to-bottom": i18n.t("editor:heroBand.s_3"),
  "to-top": i18n.t("editor:heroBand.s_4"),
  "to-right-bottom": i18n.t("editor:heroBand.s_5"),
  "to-left-bottom": i18n.t("editor:heroBand.s_6"),
};
const GRADIENT_DIRECTION_OPTIONS = BAND_GRADIENT_DIRECTION_VALUES.map((v) => ({
  label: DIRECTION_LABELS[v] ?? v,
  value: v,
}));

/** CTA 风格词表 = link-button 先例逐字同名（值取 shared 真源，四风格同预设） */
const CTA_VARIANT_LABELS: Record<string, string> = {
  primary: i18n.t("editor:heroBand.primary_7"),
  secondary: i18n.t("editor:heroBand.secondary_8"),
  outline: i18n.t("editor:heroBand.outline_9"),
  ghost: i18n.t("editor:heroBand.ghost_10"),
};
const CTA_VARIANT_OPTIONS = BAND_CTA_VARIANTS.map((v) => ({
  label: CTA_VARIANT_LABELS[v] ?? v,
  value: v,
}));
const CTA_HOVER_LABELS: Record<string, string> = {
  none: i18n.t("editor:heroBand.none_11"),
  lift: i18n.t("editor:heroBand.lift_12"),
  glow: i18n.t("editor:heroBand.glow_13"),
  liftGlow: i18n.t("editor:heroBand.liftGlow_14"),
};
const CTA_HOVER_OPTIONS = BAND_CTA_HOVERS.map((v) => ({
  label: CTA_HOVER_LABELS[v] ?? v,
  value: v,
}));

/**
 * 主视觉段（刀 B · r224 · 内容站桥接第三词，与 section-band 同轮配套）。
 *
 * 为什么是它（r220 设计单 #2）：role=hero 有专席但白名单只有 container/text/image，
 * 参考站首页 hero ≈ 40 行结构 + 详情页 60 行，全部拆成碎片堆。本件一次吃掉
 * badge 胶囊 → 渐变字大标题 → 副标题 → 描述 → CTA 按钮组 的五槽版式。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - ctaItems 每项携带 `link/linkTarget(_self|_blank)`（照 image/link-button 先例），
 *   外观逐条走 resolveLinkButtonLook（刀 107 单源）；无链诚实渲染不可点 span。
 * - 顶层渐变契约键 `gradientEnabled/From/To/Direction` 的唯一语境 = **标题渐变字**
 *   （参考站 hero 签名）；嵌卡 CTA 的逐项渐变、右图/底图槽本刀不立词
 *   （对账表 r224 裁决：等真机撞出证据再开，宁缺勿造）。
 */
export function registerHeroBand(): void {
  componentRegistry.register({
    type: "hero-band",
    name: i18n.t("editor:heroBand.name_主视觉段_70"),
    icon: "public",
    description: i18n.t("editor:heroBand.description_内容站首屏主视觉_徽章胶囊_渐变字标_66"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 560 },
    minSize: { width: 640, height: 240 },
    defaultConfig: {
      badgeText: "",
      title: i18n.t("editor:heroBand.title_把创意做成产品_65"),
      titleFontSize: 48,
      subtitleFontSize: 20,
      subtitle: i18n.t("editor:heroBand.subtitle_15"),
      description: i18n.t("editor:heroBand.description_两到三行描述_给谁用_解决什么_凭什_67"),
      descriptionFontSize: 15,
      gradientEnabled: false,
      gradientFrom: "#fbbf24",
      gradientTo: "#ef9f27",
      gradientDirection: "to-right",
      titleColor: "",
      subtitleColor: "",
      descriptionColor: "",
      ctaItems: [
        { text: i18n.t("editor:heroBand.text_开始了解_68"), link: "", linkTarget: "_self", variant: "primary" },
        { text: i18n.t("editor:heroBand.text_查看项目_69"), link: "", linkTarget: "_self", variant: "outline" },
      ],
      ctaGap: 16,
      ctaHoverEffect: "liftGlow",
      bgKind: "none",
      bgColor: "",
      align: "center",
      contentMaxWidth: 1120,
      paddingY: 96,
      paddingX: 48,
      radius: 0,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/HeroBandRenderer").then(m => ({ default: m.HeroBandRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "badgeText", label: i18n.t("editor:heroBand.label_徽章文字_1"), type: "text", group: i18n.t("editor:heroBand.group_内容_41"),
        placeholder: i18n.t("editor:heroBand.placeholder_如_新项目_40"), help: i18n.t("editor:heroBand.help_标题上方的小胶囊_emoji_直接打_71") },
      { key: "title", label: i18n.t("editor:heroBand.label_主标题_2"), type: "text", group: i18n.t("editor:heroBand.group_内容_42"), help: i18n.t("editor:heroBand.help_留空_不渲染标题槽_72") },
      { key: "titleFontSize", label: i18n.t("editor:heroBand.label_主标题字号_3"), type: "number", min: 16, max: 120, group: i18n.t("editor:heroBand.group_内容_43") },
      { key: "subtitle", label: i18n.t("editor:heroBand.label_副标题_4"), type: "text", group: i18n.t("editor:heroBand.group_内容_44"), help: i18n.t("editor:heroBand.help_留空_不渲染_73") },
      { key: "subtitleFontSize", label: i18n.t("editor:heroBand.label_副标题字号_5"), type: "number", min: 12, max: 64, group: i18n.t("editor:heroBand.group_内容_45") },
      { key: "description", label: i18n.t("editor:heroBand.label_描述_6"), type: "textarea", group: i18n.t("editor:heroBand.group_内容_46"), help: i18n.t("editor:heroBand.help_留空_不渲染_换行按原样呈现_74") },
      { key: "descriptionFontSize", label: i18n.t("editor:heroBand.label_描述字号_7"), type: "number", min: 10, max: 40, group: i18n.t("editor:heroBand.group_内容_47") },
      // —— 标题渐变（契约键唯一语境 = 标题渐变字；词表照 text 先例逐字同名）——
      { key: "gradientEnabled", label: i18n.t("editor:heroBand.label_标题渐变字_8"), type: "toggle", group: i18n.t("editor:heroBand.group_标题渐变_48") },
      { key: "gradientFrom", label: i18n.t("editor:heroBand.label_渐变起始色_9"), type: "color", group: i18n.t("editor:heroBand.group_标题渐变_49"), hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientTo", label: i18n.t("editor:heroBand.label_渐变终止色_10"), type: "color", group: i18n.t("editor:heroBand.group_标题渐变_50"), hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientDirection", label: i18n.t("editor:heroBand.label_渐变方向_11"), type: "select", group: i18n.t("editor:heroBand.group_标题渐变_51"), hidden: (c) => c.gradientEnabled !== true,
        options: GRADIENT_DIRECTION_OPTIONS },
      // —— 链接（CTA 组 = 内嵌 link-button，契约键落每项）——
      { key: "ctaItems", label: i18n.t("editor:heroBand.label_CTA_按钮组_12"), type: "list-editor", group: i18n.t("editor:heroBand.group_链接_52"),
        itemLabelKey: "text", addItemLabel: i18n.t("editor:heroBand.addItemLabel_添加按钮_84"), maxItems: 4,
        itemFields: [
          { key: "text", label: i18n.t("editor:heroBand.label_按钮文字_13"), type: "text", defaultValue: i18n.t("editor:heroBand.defaultValue_16") },
          { key: "link", label: i18n.t("editor:heroBand.label_跳转链接_14"), type: "text", defaultValue: "",
            help: i18n.t("editor:heroBand.help_站内页填路径_如_projects_75") },
          { key: "linkTarget", label: i18n.t("editor:heroBand.label_打开方式_15"), type: "select", defaultValue: "_self",
            options: [
              { label: i18n.t("editor:heroBand.label_当前页_16"), value: "_self" },
              { label: i18n.t("editor:heroBand.label_新窗口_17"), value: "_blank" },
            ] },
          // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
          { key: "linkType", label: i18n.t("editor:heroBand.label_链接类型_18"), type: "select", defaultValue: "url", options: [
            { label: i18n.t("editor:heroBand.label_站内页面_切视图_19"), value: "page" },
            { label: i18n.t("editor:heroBand.label_外部链接_20"), value: "url" },
            { label: i18n.t("editor:heroBand.label_锚点滚动_21"), value: "anchor" },
          ] },
          { key: "sourceUrl", label: i18n.t("editor:heroBand.label_源站_URL_22"), type: "text", defaultValue: "", hidden: () => true,
            help: i18n.t("editor:heroBand.help_反推溯源字段_面板恒隐藏_目标视图缺_76") },
          { key: "variant", label: i18n.t("editor:heroBand.label_风格_23"), type: "select", defaultValue: "primary",
            options: CTA_VARIANT_OPTIONS },
        ],
        help: i18n.t("editor:heroBand.help_每钮_一枚内嵌_link_butto_77") },
      { key: "ctaGap", label: i18n.t("editor:heroBand.label_按钮间距_24"), type: "number", min: 0, max: 64, group: i18n.t("editor:heroBand.group_链接_53") },
      { key: "ctaHoverEffect", label: i18n.t("editor:heroBand.label_按钮悬停_25"), type: "select", group: i18n.t("editor:heroBand.group_链接_54"),
        options: CTA_HOVER_OPTIONS,
        help: i18n.t("editor:heroBand.help_发布产物带_CSS_类规则_同_li_78") },
      // —— 颜色（留空 = 随主题令牌联动）——
      { key: "titleColor", label: i18n.t("editor:heroBand.label_主标题色_26"), type: "color", group: i18n.t("editor:heroBand.group_颜色_55"),
        hidden: (c) => c.gradientEnabled === true,
        help: i18n.t("editor:heroBand.help_留空随主题令牌_var_wc_tex_79") },
      { key: "subtitleColor", label: i18n.t("editor:heroBand.label_副标题色_27"), type: "color", group: i18n.t("editor:heroBand.group_颜色_56"),
        help: i18n.t("editor:heroBand.help_留空随主题令牌_var_wc_tex_80") },
      { key: "descriptionColor", label: i18n.t("editor:heroBand.label_描述色_28"), type: "color", group: i18n.t("editor:heroBand.group_颜色_57"),
        help: i18n.t("editor:heroBand.help_留空随主题令牌_var_wc_tex_81") },
      // —— 背景 ——
      { key: "bgKind", label: i18n.t("editor:heroBand.label_背景_29"), type: "select", group: i18n.t("editor:heroBand.group_背景_58"),
        options: [
          { label: i18n.t("editor:heroBand.label_无底_透出页面背景_30"), value: "none" },
          { label: i18n.t("editor:heroBand.label_色带_31"), value: "color" },
        ],
        help: i18n.t("editor:heroBand.help_参考站_hero_常直接坐在页面级深_82") },
      { key: "bgColor", label: i18n.t("editor:heroBand.label_色带底色_32"), type: "color", group: i18n.t("editor:heroBand.group_背景_59"), hidden: (c) => c.bgKind !== "color",
        help: i18n.t("editor:heroBand.help_留空随主题令牌_var_wc_sur_83") },
      // —— 版式（裁决单一事实源 sectionBandShared）——
      { key: "align", label: i18n.t("editor:heroBand.label_内容对齐_33"), type: "select", group: i18n.t("editor:heroBand.group_版式_60"),
        options: [
          { label: i18n.t("editor:heroBand.label_居中_34"), value: "center" },
          { label: i18n.t("editor:heroBand.label_左_35"), value: "left" },
        ] },
      { key: "contentMaxWidth", label: i18n.t("editor:heroBand.label_内容限宽_36"), type: "number", min: 320, max: 3840, group: i18n.t("editor:heroBand.group_版式_61") },
      { key: "paddingY", label: i18n.t("editor:heroBand.label_上下内边距_37"), type: "number", min: 0, max: 480, group: i18n.t("editor:heroBand.group_版式_62") },
      { key: "paddingX", label: i18n.t("editor:heroBand.label_左右内边距_38"), type: "number", min: 0, max: 240, group: i18n.t("editor:heroBand.group_版式_63") },
      { key: "radius", label: i18n.t("editor:heroBand.label_色带圆角_39"), type: "number", min: 0, max: 96, group: i18n.t("editor:heroBand.group_版式_64") },
    ],
  });
}
