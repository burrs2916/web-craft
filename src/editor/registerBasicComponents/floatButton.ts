import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { FLOAT_SHAPE_VALUES } from "../renderers/floatButtonShared";

/**
 * 悬浮按钮（刀 L · r236 · 原子层 A1 首例，对账表 §3 FloatButton/Fab/SpeedDial 差集行）。
 *
 * 为什么是它（对账表 §4 刀 L 裁决）：区块层 19 行静态裁决完毕，原子层闸门按约开门；
 * A1 = 差集表头名建档在先 —— 营销站悬浮咨询/悬浮客服/回顶变体高频，官方四库
 * （antd FloatButton · MUI Fab · Semi · Naive）有而我方只有 backtop（只回顶的行为件，
 * 形态词表被回顶语义绑死）。本件补的是**通用悬浮动作形态**：固定视觉位置的小钮 +
 * 单内容槽 + 链接契约。
 *
 * 契约口径（键名零新词，锁测有先例旁证判据）：
 * - link/linkTarget(_self|_blank) 与 image/hero-band/feature-cards/site-footer/
 *   logo-marquee/article-list-card/gallery-grid **七方逐字同名**（悬浮客服→咨询链接是
 *   `<a class="float-btn" href>` DOM 终态稳定事实 = 携链判据族，与 stat/testimonial
 *   零携带相反两面）；
 * - 钮面外观（variant/customBg/customColor/gradient 四键/borderColor/borderWidth/
 *   fontSize/hoverEffect）逐字照 link-button —— resolveFloatButtonLook 内部复用
 *   resolveLinkButtonLook 单源；渐变四键与 link-button **同语境**（钮底渐变），合规携带；
 * - 面形 shape/size/borderRadius 逐字照 backtop（枚举 circle|square|rounded、
 *   size 32–80 默认 44、borderRadius 0–40 —— 零新数值尺）；
 * - **text 单内容槽原文直出**（emoji/文字都走这里，icon 键零立 = check-list 字形判据 +
 *   feature-cards icon 即 text 两先例合流）；
 * - **零携带**：scrollTarget/progressRing/ring 族/hoverScale/iconColor/bgColor 族
 *   （backtop 行为与配色词域）、sticky/fixed/position 键（Affix 判据：悬浮位置语义 =
 *   画布框坐标，滚动跟随走 canvas_ops event_bind 修复通道 r228 口径）、动画键、badge、
 *   SpeedDial 多钮组（运行时交互形态）；阴影恒画零键（FLOAT_SHADOW = backtop 在码同值串）。
 */
export function registerFloatButton(): void {
  componentRegistry.register({
    type: "float-button",
    name: i18n.t("editor:floatButton.name_悬浮按钮_58"),
    icon: "ads_click",
    description: i18n.t("editor:floatButton.description_营销站悬浮动作件_悬浮咨询_客服_入_56"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 44, height: 44 },
    minSize: { width: 32, height: 32 },
    defaultConfig: {
      text: i18n.t("editor:floatButton.text_咨询_57"),
      link: "",
      linkTarget: "_self",
      shape: "circle",
      size: 44,
      borderRadius: 16,
      variant: "primary",
      customBg: "",
      customColor: "",
      gradientEnabled: false,
      gradientFrom: "#fbbf24",
      gradientTo: "#ef9f27",
      gradientDirection: "135deg",
      borderColor: "rgba(255,255,255,0.28)",
      borderWidth: 0,
      fontSize: 16,
      hoverEffect: "liftGlow",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/FloatButtonRenderer").then(m => ({ default: m.FloatButtonRenderer }))),
    configSchema: [
      // —— 内容（单内容槽；空 ⇒ 不出内文，icon 键零立见头注判据）——
      { key: "text", label: i18n.t("editor:floatButton.label_按钮内容_1"), type: "text", group: i18n.t("editor:floatButton.group_内容_37"),
        help: i18n.t("editor:floatButton.help_文字或_emoji_原文直出_悬浮钮_59") },
      // —— 链接（与 image 等六方先例逐字同契约；留空诚实不可点）——
      { key: "link", label: i18n.t("editor:floatButton.label_跳转链接_2"), type: "text", group: i18n.t("editor:floatButton.group_链接_38"), placeholder: i18n.t("editor:floatButton.placeholder_如_https_或_contact_36"),
        help: i18n.t("editor:floatButton.help_悬浮客服_咨询通常外跳填完整地址_站_60") },
      { key: "linkTarget", label: i18n.t("editor:floatButton.label_打开方式_3"), type: "select", group: i18n.t("editor:floatButton.group_链接_39"), hidden: (c) => !String(c.link ?? "").trim(),
        options: [
          { label: i18n.t("editor:floatButton.label_当前页_4"), value: "_self" },
          { label: i18n.t("editor:floatButton.label_新窗口_5"), value: "_blank" },
        ] },
      // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
      { key: "linkType", label: i18n.t("editor:floatButton.label_链接类型_6"), type: "select", group: i18n.t("editor:floatButton.group_链接_40"), hidden: (c) => !String(c.link ?? "").trim(),
        options: [
          { label: i18n.t("editor:floatButton.label_站内页面_切视图_7"), value: "page" },
          { label: i18n.t("editor:floatButton.label_外部链接_8"), value: "url" },
          { label: i18n.t("editor:floatButton.label_锚点滚动_9"), value: "anchor" },
        ] },
      { key: "sourceUrl", label: i18n.t("editor:floatButton.label_源站_URL_10"), type: "text", group: i18n.t("editor:floatButton.group_链接_41"), defaultValue: "", hidden: () => true,
        help: i18n.t("editor:floatButton.help_反推溯源字段_面板恒隐藏_目标视图缺_61") },
      // —— 面形（键名/值域/夹取逐字照 backtop）——
      { key: "shape", label: i18n.t("editor:floatButton.label_形状_11"), type: "select", group: i18n.t("editor:floatButton.group_面形_42"),
        options: FLOAT_SHAPE_VALUES.map((v) => ({
          label: v === "circle" ? i18n.t("editor:floatButton.s_1") : v === "square" ? i18n.t("editor:floatButton.s_2") : i18n.t("editor:floatButton.s_3"),
          value: v,
        })) },
      { key: "size", label: i18n.t("editor:floatButton.label_按钮大小_12"), type: "number", min: 32, max: 80, group: i18n.t("editor:floatButton.group_面形_43") },
      { key: "borderRadius", label: i18n.t("editor:floatButton.label_圆角_圆角形状_13"), type: "number", min: 0, max: 40, group: i18n.t("editor:floatButton.group_面形_44"), hidden: (c) => c.shape !== "rounded" },
      // —— 钮面（逐字照 link-button 词表，外观裁决复用 resolveLinkButtonLook 单源）——
      { key: "variant", label: i18n.t("editor:floatButton.label_风格_14"), type: "select", group: i18n.t("editor:floatButton.group_钮面_45"),
        options: [
          { label: i18n.t("editor:floatButton.label_实心主色_15"), value: "primary" },
          { label: i18n.t("editor:floatButton.label_浅底强调_16"), value: "secondary" },
          { label: i18n.t("editor:floatButton.label_描边_17"), value: "outline" },
          { label: i18n.t("editor:floatButton.label_幽灵_18"), value: "ghost" },
        ] },
      { key: "customBg", label: i18n.t("editor:floatButton.label_自定义底色_19"), type: "color", group: i18n.t("editor:floatButton.group_钮面_46"), help: i18n.t("editor:floatButton.help_留空用风格预设底_62") },
      { key: "customColor", label: i18n.t("editor:floatButton.label_文字色_20"), type: "color", group: i18n.t("editor:floatButton.group_钮面_47"), help: i18n.t("editor:floatButton.help_留空用风格预设文字色_63") },
      { key: "gradientEnabled", label: i18n.t("editor:floatButton.label_渐变底_21"), type: "toggle", group: i18n.t("editor:floatButton.group_钮面_48") },
      { key: "gradientFrom", label: i18n.t("editor:floatButton.label_渐变起色_22"), type: "color", group: i18n.t("editor:floatButton.group_钮面_49"), hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientTo", label: i18n.t("editor:floatButton.label_渐变止色_23"), type: "color", group: i18n.t("editor:floatButton.group_钮面_50"), hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientDirection", label: i18n.t("editor:floatButton.label_渐变方向_24"), type: "select", group: i18n.t("editor:floatButton.group_钮面_51"), hidden: (c) => c.gradientEnabled !== true,
        options: [
          { label: i18n.t("editor:floatButton.label_135_左上_右下_25"), value: "135deg" },
          { label: i18n.t("editor:floatButton.label_90_左_右_26"), value: "90deg" },
          { label: i18n.t("editor:floatButton.label_180_上_下_27"), value: "180deg" },
        ] },
      { key: "borderColor", label: i18n.t("editor:floatButton.label_描边颜色_28"), type: "color", group: i18n.t("editor:floatButton.group_钮面_52"), help: i18n.t("editor:floatButton.help_描边风格默认用色_粗细_0_无描边_64") },
      { key: "borderWidth", label: i18n.t("editor:floatButton.label_描边粗细_29"), type: "number", min: 0, max: 6, group: i18n.t("editor:floatButton.group_钮面_53") },
      { key: "fontSize", label: i18n.t("editor:floatButton.label_字号_30"), type: "number", min: 8, max: 72, group: i18n.t("editor:floatButton.group_钮面_54") },
      // —— 悬停（发布态类规则，link-button 词表单源；画布内不响应）——
      { key: "hoverEffect", label: i18n.t("editor:floatButton.label_悬停效果_31"), type: "select", group: i18n.t("editor:floatButton.group_悬停_55"),
        help: i18n.t("editor:floatButton.help_发布产物带_CSS_transiti_65"),
        options: [
          { label: i18n.t("editor:floatButton.label_无_32"), value: "none" },
          { label: i18n.t("editor:floatButton.label_上浮_33"), value: "lift" },
          { label: i18n.t("editor:floatButton.label_辉光_34"), value: "glow" },
          { label: i18n.t("editor:floatButton.label_上浮_辉光_35"), value: "liftGlow" },
        ] },
    ],
  });
}
