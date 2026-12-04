import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";

/**
 * 链接按钮（刀 107 · r222）—— 内容站桥接的第一块新词。
 *
 * 为什么是它：biosphere-static 每页 2~7 个 `<a class="btn">`，而 Mapper 的 cta/hero
 * 白名单里没有"可点的件"，链接只能拍平成灰字（roleRules 旧口径 link-target-unmapped）。
 * 本件把 IR 的 link(href/target/sameOrigin) 承接成**可点、可编辑、可出码**的组件。
 *
 * 链接契约照 image 先例逐字同名：`link` + `linkTarget(_self|_blank)` —— AI 学一次全站通用；
 * 渐变词汇照 text 先例逐字同名：gradientEnabled/From/To/Direction（参考站 CTA 全是渐变钮）。
 */
export function registerLinkButton(): void {
  componentRegistry.register({
    type: "link-button",
    name: i18n.t("editor:linkButton.name_链接按钮_76"),
    icon: "link",
    description: i18n.t("editor:linkButton.description_导航型按钮_是链接不是表单控件_四种_74"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 168, height: 48 },
    minSize: { width: 64, height: 28 },
    defaultConfig: {
      text: i18n.t("editor:linkButton.text_开始了解_75"),
      link: "",
      linkType: "url",
      // 反推溯源：升级成 page 前的源站 URL；仅发布端目标视图缺失时作回退，手工件留空零漂移
      sourceUrl: "",
      linkTarget: "_self",
      variant: "primary",
      customBg: "",
      customColor: "",
      gradientEnabled: false,
      gradientFrom: "#fbbf24",
      gradientTo: "#ef9f27",
      gradientDirection: "135deg",
      radius: 12,
      paddingX: 28,
      paddingY: 14,
      fontSize: 16,
      fontWeight: "600",
      borderColor: "rgba(255,255,255,0.28)",
      borderWidth: 1,
      hoverEffect: "liftGlow",
      // 悬停换色：留空 = 不换，历史按钮产物逐字不变；"color" 档 = 纯换色无位移无辉光
      hoverBgColor: "",
      hoverBorderColor: "",
      hoverTextColor: "",
      textAlign: "center",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/LinkButtonRenderer").then(m => ({ default: m.LinkButtonRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "text", label: i18n.t("editor:linkButton.label_按钮文字_1"), type: "text", group: i18n.t("editor:linkButton.group_内容_50") },
      // —— 链接（linkType 与导航栏同词汇：page=站内视图切换 / url=外链 / anchor=锚点）——
      { key: "link", label: i18n.t("editor:linkButton.label_跳转链接_2"), type: "text", group: i18n.t("editor:linkButton.group_链接_51"), placeholder: i18n.t("editor:linkButton.placeholder_如_view_home_projec_49"),
        help: i18n.t("editor:linkButton.help_链接类型_站内页面时填视图_id_如_77") },
      { key: "linkType", label: i18n.t("editor:linkButton.label_链接类型_3"), type: "select", group: i18n.t("editor:linkButton.group_链接_52"), hidden: (c) => !String(c.link ?? "").trim(),
        options: [
          { label: i18n.t("editor:linkButton.label_站内页面_切视图_4"), value: "page" },
          { label: i18n.t("editor:linkButton.label_外部链接_5"), value: "url" },
          { label: i18n.t("editor:linkButton.label_锚点滚动_6"), value: "anchor" },
        ],
        help: i18n.t("editor:linkButton.help_站内页面_点击切换到目标视图_与导航_78") },
      // 反推溯源字段（面板恒隐藏）：defaultConfig⊆configSchema 契约要求登记，
      // 但它不是给用户编辑的能力，只是发布端目标视图缺失时的回退地址。
      { key: "sourceUrl", label: i18n.t("editor:linkButton.label_源站_URL_7"), type: "text", group: i18n.t("editor:linkButton.group_链接_53"), hidden: () => true,
        help: i18n.t("editor:linkButton.help_反推保留的原始站内地址_目标视图未生_79") },
      { key: "linkTarget", label: i18n.t("editor:linkButton.label_打开方式_8"), type: "select", group: i18n.t("editor:linkButton.group_链接_54"), hidden: (c) => !String(c.link ?? "").trim() || String(c.linkType ?? "url") !== "url",
        options: [
          { label: i18n.t("editor:linkButton.label_当前页_9"), value: "_self" },
          { label: i18n.t("editor:linkButton.label_新窗口_10"), value: "_blank" },
        ] },
      // —— 样式 ——
      { key: "variant", label: i18n.t("editor:linkButton.label_风格_11"), type: "select", group: i18n.t("editor:linkButton.group_样式_55"),
        options: [
          { label: i18n.t("editor:linkButton.label_实心主色_12"), value: "primary" },
          { label: i18n.t("editor:linkButton.label_浅底强调_13"), value: "secondary" },
          { label: i18n.t("editor:linkButton.label_描边_14"), value: "outline" },
          { label: i18n.t("editor:linkButton.label_幽灵_15"), value: "ghost" },
        ] },
      { key: "customBg", label: i18n.t("editor:linkButton.label_自定义底色_16"), type: "color", group: i18n.t("editor:linkButton.group_样式_56"), help: i18n.t("editor:linkButton.help_留空用风格预设底_80") },
      { key: "customColor", label: i18n.t("editor:linkButton.label_文字色_17"), type: "color", group: i18n.t("editor:linkButton.group_样式_57"), help: i18n.t("editor:linkButton.help_留空用风格预设文字色_81") },
      { key: "gradientEnabled", label: i18n.t("editor:linkButton.label_渐变底_18"), type: "toggle", group: i18n.t("editor:linkButton.group_样式_58") },
      { key: "gradientFrom", label: i18n.t("editor:linkButton.label_渐变起色_19"), type: "color", group: i18n.t("editor:linkButton.group_样式_59"), hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientTo", label: i18n.t("editor:linkButton.label_渐变止色_20"), type: "color", group: i18n.t("editor:linkButton.group_样式_60"), hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientDirection", label: i18n.t("editor:linkButton.label_渐变方向_21"), type: "select", group: i18n.t("editor:linkButton.group_样式_61"), hidden: (c) => c.gradientEnabled !== true,
        options: [
          { label: i18n.t("editor:linkButton.label_135_左上_右下_22"), value: "135deg" },
          { label: i18n.t("editor:linkButton.label_90_左_右_23"), value: "90deg" },
          { label: i18n.t("editor:linkButton.label_180_上_下_24"), value: "180deg" },
        ] },
      { key: "radius", label: i18n.t("editor:linkButton.label_圆角_25"), type: "number", min: 0, max: 999, group: i18n.t("editor:linkButton.group_样式_62") },
      { key: "paddingX", label: i18n.t("editor:linkButton.label_左右内边距_26"), type: "number", min: 0, max: 96, group: i18n.t("editor:linkButton.group_样式_63") },
      { key: "paddingY", label: i18n.t("editor:linkButton.label_上下内边距_27"), type: "number", min: 0, max: 48, group: i18n.t("editor:linkButton.group_样式_64") },
      { key: "fontSize", label: i18n.t("editor:linkButton.label_字号_28"), type: "number", min: 8, max: 72, group: i18n.t("editor:linkButton.group_样式_65") },
      { key: "fontWeight", label: i18n.t("editor:linkButton.label_字重_29"), type: "select", group: i18n.t("editor:linkButton.group_样式_66"),
        options: [
          { label: i18n.t("editor:linkButton.label_正常_30"), value: "400" },
          { label: i18n.t("editor:linkButton.label_中等_31"), value: "500" },
          { label: i18n.t("editor:linkButton.label_中粗_32"), value: "600" },
          { label: i18n.t("editor:linkButton.label_加粗_33"), value: "700" },
          { label: i18n.t("editor:linkButton.label_特粗_34"), value: "800" },
        ] },
      { key: "borderColor", label: i18n.t("editor:linkButton.label_描边颜色_35"), type: "color", group: i18n.t("editor:linkButton.group_样式_67"), help: i18n.t("editor:linkButton.help_描边风格默认用色_其余风格可不填_82") },
      { key: "borderWidth", label: i18n.t("editor:linkButton.label_描边粗细_36"), type: "number", min: 0, max: 6, group: i18n.t("editor:linkButton.group_样式_68") },
      { key: "textAlign", label: i18n.t("editor:linkButton.label_画布内位置_37"), type: "select", group: i18n.t("editor:linkButton.group_样式_69"),
        options: [
          { label: i18n.t("editor:linkButton.label_居中_38"), value: "center" },
          { label: i18n.t("editor:linkButton.label_左_39"), value: "flex-start" },
          { label: i18n.t("editor:linkButton.label_右_40"), value: "flex-end" },
        ] },
      // —— 悬停 ——
      { key: "hoverEffect", label: i18n.t("editor:linkButton.label_悬停效果_41"), type: "select", group: i18n.t("editor:linkButton.group_悬停_70"),
        help: i18n.t("editor:linkButton.help_内容站惯例_悬停上浮_辉光_发布产物_83"),
        options: [
          { label: i18n.t("editor:linkButton.label_无_42"), value: "none" },
          { label: i18n.t("editor:linkButton.label_上浮_43"), value: "lift" },
          { label: i18n.t("editor:linkButton.label_辉光_44"), value: "glow" },
          { label: i18n.t("editor:linkButton.label_上浮_辉光_45"), value: "liftGlow" },
        ] },
      { key: "hoverBgColor", label: i18n.t("editor:linkButton.label_悬停底色_46"), type: "color", group: i18n.t("editor:linkButton.group_悬停_71"), help: i18n.t("editor:linkButton.help_留空_悬停不换底色_84") },
      { key: "hoverBorderColor", label: i18n.t("editor:linkButton.label_悬停描边色_47"), type: "color", group: i18n.t("editor:linkButton.group_悬停_72"), help: i18n.t("editor:linkButton.help_留空_悬停不换描边色_85") },
      { key: "hoverTextColor", label: i18n.t("editor:linkButton.label_悬停文字色_48"), type: "color", group: i18n.t("editor:linkButton.group_悬停_73"), help: i18n.t("editor:linkButton.help_留空_悬停不换文字色_86") },
    ],
  });
}
