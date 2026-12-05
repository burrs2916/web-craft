import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { DEFAULT_CARD_LINK, cardLinkFieldsWithGroup } from "../data/cardLink";

export function registerCard(): void {
  // ─── 卡片 ───
  componentRegistry.register({
    type: "card",
    name: i18n.t("editor:card.name_卡片_104"),
    icon: "dashboard",
    description: i18n.t("editor:card.description_内容卡片_支持标题_副标题_正文_图_103"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 320, height: 360 },
    minSize: { width: 120, height: 100 },
    defaultConfig: {
      title: i18n.t("editor:card.title_卡片标题_102"),
      subtitle: i18n.t("editor:card.subtitle_1"),
      content: i18n.t("editor:card.content_这里是卡片正文内容_可以放置描述信息_106"),
      titleIcon: "",
      titleFontWeight: "bold",
      gap: 6,
      contentVerticalAlign: "top",
      titleLineClamp: 0,
      contentOverflow: "hidden",
      contentBgEnabled: false,
      contentBgColor: "rgba(255,255,255,0.06)",
      dividerEnabled: false,
      dividerColor: "rgba(255,255,255,0.12)",
      dividerStyle: "solid",
      imageSource: "",
      imagePosition: "top",
      imageHeight: 120,
      imageRadius: 0,
      backgroundColor: "rgba(40,40,60,0.8)",
      backgroundOpacity: 100,
      titleColor: "#ffffff",
      titleFontSize: 16,
      subtitleColor: "rgba(255,255,255,0.55)",
      subtitleFontSize: 12,
      contentColor: "rgba(255,255,255,0.75)",
      contentFontSize: 13,
      padding: 16,
      borderRadius: 12,
      borderEnabled: false,
      borderStyle: "solid",
      borderColor: "rgba(255,255,255,0.12)",
      borderWidth: 1,
      shadowEnabled: true,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      shadowBlur: 16,
      shadowSpread: 0,
      shadowColor: "rgba(0,0,0,0.4)",
      textAlign: "left",
      // Whole-card link: SAME four keys as container / link-button. Empty link
      // keeps every existing card byte-identical to the historical <div>.
      ...DEFAULT_CARD_LINK,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      // 卡片是容器：可在卡内放 CTA 按钮。发布端 cardCodegen 消费
      // childrenByParent，编辑区由 EditorCanvasComponent 递归叠加子件；
      // hitTestContainer 也据此允许把组件拖进卡片。
      embeddable: true,
    },
    renderer: lazy(() => import("../renderers/CardRenderer").then(m => ({ default: m.CardRenderer }))),
    configSchema: [
      { key: "title", label: i18n.t("editor:card.label_标题_1"), type: "text", group: i18n.t("editor:card.group_内容_63") },
      { key: "subtitle", label: i18n.t("editor:card.label_副标题_2"), type: "text", group: i18n.t("editor:card.group_内容_64") },
      { key: "content", label: i18n.t("editor:card.label_正文_3"), type: "textarea", group: i18n.t("editor:card.group_内容_65") },
      { key: "titleIcon", label: i18n.t("editor:card.label_标题图标_4"), type: "icon-picker", group: i18n.t("editor:card.group_内容_66") },
      { key: "gap", label: i18n.t("editor:card.label_元素间距_5"), type: "number", min: 0, max: 40, group: i18n.t("editor:card.group_内容_67") },
      { key: "contentVerticalAlign", label: i18n.t("editor:card.label_垂直对齐_6"), type: "select", group: i18n.t("editor:card.group_内容_68"),
        options: [
          { label: i18n.t("editor:card.label_顶部_7"), value: "top" },
          { label: i18n.t("editor:card.label_居中_8"), value: "center" },
          { label: i18n.t("editor:card.label_底部_9"), value: "bottom" },
        ] },
      { key: "textAlign", label: i18n.t("editor:card.label_文字对齐_10"), type: "select", options: [
        { label: i18n.t("editor:card.label_左对齐_11"), value: "left" },
        { label: i18n.t("editor:card.label_居中_12"), value: "center" },
        { label: i18n.t("editor:card.label_右对齐_13"), value: "right" },
      ], group: i18n.t("editor:card.group_内容_69") },
      { key: "titleLineClamp", label: i18n.t("editor:card.label_标题行数限制_14"), type: "number", min: 0, max: 5, group: i18n.t("editor:card.group_内容_70"),
        help: i18n.t("editor:card.help_0_不限制_105") },
      { key: "contentOverflow", label: i18n.t("editor:card.label_正文溢出_15"), type: "select", group: i18n.t("editor:card.group_内容_71"),
        options: [
          { label: i18n.t("editor:card.label_隐藏_16"), value: "hidden" },
          { label: i18n.t("editor:card.label_省略号_17"), value: "ellipsis" },
          { label: i18n.t("editor:card.label_滚动_18"), value: "scroll" },
        ] },
      // —— 内容区背景 ——
      { key: "contentBgEnabled", label: i18n.t("editor:card.label_内容区背景_19"), type: "toggle", group: i18n.t("editor:card.group_内容区_72") },
      { key: "contentBgColor", label: i18n.t("editor:card.label_背景颜色_20"), type: "color", group: i18n.t("editor:card.group_内容区_73"), hidden: (c) => !c.contentBgEnabled },
      // —— 内容区分隔线 ——
      { key: "dividerEnabled", label: i18n.t("editor:card.label_分隔线_21"), type: "toggle", group: i18n.t("editor:card.group_分隔线_74") },
      { key: "dividerStyle", label: i18n.t("editor:card.label_分隔线样式_22"), type: "select", group: i18n.t("editor:card.group_分隔线_75"),
        options: [
          { label: i18n.t("editor:card.label_实线_23"), value: "solid" },
          { label: i18n.t("editor:card.label_虚线_24"), value: "dashed" },
          { label: i18n.t("editor:card.label_点线_25"), value: "dotted" },
        ],
        hidden: (c) => !c.dividerEnabled },
      { key: "dividerColor", label: i18n.t("editor:card.label_分隔线颜色_26"), type: "color", group: i18n.t("editor:card.group_分隔线_76"), hidden: (c) => !c.dividerEnabled },
      // —— 图片 ——
      { key: "imageSource", label: i18n.t("editor:card.label_图片地址_27"), type: "text", group: i18n.t("editor:card.group_图片_77") },
      { key: "imagePosition", label: i18n.t("editor:card.label_图片位置_28"), type: "select", options: [
        { label: i18n.t("editor:card.label_顶部_29"), value: "top" },
        { label: i18n.t("editor:card.label_底部_30"), value: "bottom" },
        { label: i18n.t("editor:card.label_左侧_31"), value: "left" },
        { label: i18n.t("editor:card.label_右侧_32"), value: "right" },
      ], group: i18n.t("editor:card.group_图片_78"), hidden: (c) => !c.imageSource },
      { key: "imageHeight", label: i18n.t("editor:card.label_图片高度_33"), type: "number", min: 20, max: 400, group: i18n.t("editor:card.group_图片_79"), hidden: (c) => !c.imageSource },
      { key: "imageRadius", label: i18n.t("editor:card.label_图片圆角_34"), type: "number", min: 0, max: 30, group: i18n.t("editor:card.group_图片_80"), hidden: (c) => !c.imageSource },
      // —— 样式 ——
      { key: "backgroundColor", label: i18n.t("editor:card.label_背景色_35"), type: "color", group: i18n.t("editor:card.group_样式_81") },
      { key: "backgroundOpacity", label: i18n.t("editor:card.label_背景透明度_36"), type: "slider", min: 0, max: 100, step: 5, group: i18n.t("editor:card.group_样式_82") },
      { key: "borderRadius", label: i18n.t("editor:card.label_圆角_37"), type: "number", min: 0, max: 50, group: i18n.t("editor:card.group_样式_83") },
      { key: "padding", label: i18n.t("editor:card.label_内边距_38"), type: "number", min: 0, max: 60, group: i18n.t("editor:card.group_样式_84") },
      // —— 边框 ——
      { key: "borderEnabled", label: i18n.t("editor:card.label_边框_39"), type: "toggle", group: i18n.t("editor:card.group_边框_85") },
      { key: "borderStyle", label: i18n.t("editor:card.label_边框样式_40"), type: "select", group: i18n.t("editor:card.group_边框_86"),
        options: [
          { label: i18n.t("editor:card.label_实线_41"), value: "solid" },
          { label: i18n.t("editor:card.label_虚线_42"), value: "dashed" },
          { label: i18n.t("editor:card.label_点线_43"), value: "dotted" },
        ],
        hidden: (c) => !c.borderEnabled },
      { key: "borderColor", label: i18n.t("editor:card.label_边框颜色_44"), type: "color", group: i18n.t("editor:card.group_边框_87"), hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:card.label_边框宽度_45"), type: "number", min: 0, max: 10, group: i18n.t("editor:card.group_边框_88"), hidden: (c) => !c.borderEnabled },
      // —— 阴影 ——
      { key: "shadowEnabled", label: i18n.t("editor:card.label_阴影_46"), type: "toggle", group: i18n.t("editor:card.group_阴影_89") },
      { key: "shadowOffsetX", label: i18n.t("editor:card.label_水平偏移_47"), type: "number", min: -30, max: 30, group: i18n.t("editor:card.group_阴影_90"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowOffsetY", label: i18n.t("editor:card.label_垂直偏移_48"), type: "number", min: -30, max: 30, group: i18n.t("editor:card.group_阴影_91"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowBlur", label: i18n.t("editor:card.label_阴影模糊_49"), type: "number", min: 0, max: 60, group: i18n.t("editor:card.group_阴影_92"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowSpread", label: i18n.t("editor:card.label_阴影扩展_50"), type: "number", min: -20, max: 20, group: i18n.t("editor:card.group_阴影_93"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowColor", label: i18n.t("editor:card.label_阴影颜色_51"), type: "color", group: i18n.t("editor:card.group_阴影_94"), hidden: (c) => !c.shadowEnabled },
      // —— 文字 ——
      { key: "titleColor", label: i18n.t("editor:card.label_标题颜色_52"), type: "color", group: i18n.t("editor:card.group_文字_95") },
      { key: "titleFontSize", label: i18n.t("editor:card.label_标题字号_53"), type: "number", min: 10, max: 40, group: i18n.t("editor:card.group_文字_96") },
      { key: "titleFontWeight", label: i18n.t("editor:card.label_标题字重_54"), type: "select", group: i18n.t("editor:card.group_文字_97"),
        options: [
          { label: i18n.t("editor:card.label_细体_55"), value: "lighter" },
          { label: i18n.t("editor:card.label_常规_56"), value: "normal" },
          { label: i18n.t("editor:card.label_中等_57"), value: "medium" },
          { label: i18n.t("editor:card.label_加粗_58"), value: "bold" },
        ] },
      { key: "subtitleColor", label: i18n.t("editor:card.label_副标题颜色_59"), type: "color", group: i18n.t("editor:card.group_文字_98") },
      { key: "subtitleFontSize", label: i18n.t("editor:card.label_副标题字号_60"), type: "number", min: 10, max: 30, group: i18n.t("editor:card.group_文字_99") },
      { key: "contentColor", label: i18n.t("editor:card.label_正文颜色_61"), type: "color", group: i18n.t("editor:card.group_文字_100") },
      { key: "contentFontSize", label: i18n.t("editor:card.label_正文字号_62"), type: "number", min: 10, max: 30, group: i18n.t("editor:card.group_文字_101") },
      // —— 整卡链接（与 container / link-button 逐字同词汇）——
      ...cardLinkFieldsWithGroup(i18n.t("editor:card.s_2")),
    ],
  });
}
