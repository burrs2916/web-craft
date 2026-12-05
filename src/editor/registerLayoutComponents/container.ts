import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";

export function registerContainer(): void {
  // ─── 容器 ───
  componentRegistry.register({
    type: "container",
    name: i18n.t("editor:container.name_容器_69"),
    icon: "crop_square",
    description: i18n.t("editor:container.description_通用容器_可配置背景_边框_圆角_阴_68"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    minSize: { width: 40, height: 40 },
    defaultConfig: {
      backgroundEnabled: true,
      backgroundColor: "rgba(255,255,255,0.05)",
      backgroundOpacity: 100,
      borderEnabled: false,
      borderColor: "#3a3a5c",
      borderWidth: 1,
      borderStyle: "solid",
      borderRadius: 8,
      paddingX: 16,
      paddingY: 16,
      shadowEnabled: false,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      shadowBlur: 12,
      shadowSpread: 0,
      shadowColor: "rgba(0,0,0,0.3)",
      overflow: "hidden",
      showLabel: false,
      labelText: i18n.t("editor:container.labelText_1"),
      scaleFit: true,
      // 路线 C · 流式栅格：默认 absolute（既有 142 组件逐字不变）；
      // 反推命中规则多列网格时由 materialize 改写为 grid。
      layout: "absolute",
      gridMinColWidth: 240,
      gridRowHeight: 200,
      gridGap: 16,
      // 反推整卡链接：源站卡片本身是 <a href> 时由容器壳承载跳转。
      // 与 link-button 逐字同词汇，留空 = 纯容器（老产物零漂移）。
      link: "",
      linkType: "url",
      sourceUrl: "",
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: true,
    },
    renderer: lazy(() => import("../renderers/ContainerRenderer").then(m => ({ default: m.ContainerRenderer }))),
    configSchema: [
      { key: "backgroundEnabled", label: i18n.t("editor:container.label_背景_1"), type: "toggle", group: i18n.t("editor:container.group_背景_41") },
      { key: "backgroundColor", label: i18n.t("editor:container.label_背景色_2"), type: "color", group: i18n.t("editor:container.group_背景_42"), hidden: (c) => !c.backgroundEnabled },
      { key: "backgroundOpacity", label: i18n.t("editor:container.label_背景透明度_3"), type: "slider", min: 0, max: 100, step: 5, group: i18n.t("editor:container.group_背景_43"), hidden: (c) => !c.backgroundEnabled },
      { key: "borderEnabled", label: i18n.t("editor:container.label_边框_4"), type: "toggle", group: i18n.t("editor:container.group_边框_44") },
      { key: "borderColor", label: i18n.t("editor:container.label_边框颜色_5"), type: "color", group: i18n.t("editor:container.group_边框_45"), hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:container.label_边框宽度_6"), type: "number", min: 0, max: 20, group: i18n.t("editor:container.group_边框_46"), hidden: (c) => !c.borderEnabled },
      { key: "borderStyle", label: i18n.t("editor:container.label_边框样式_7"), type: "select", options: [
        { label: i18n.t("editor:container.label_实线_8"), value: "solid" },
        { label: i18n.t("editor:container.label_虚线_9"), value: "dashed" },
        { label: i18n.t("editor:container.label_点线_10"), value: "dotted" },
      ], group: i18n.t("editor:container.group_边框_47"), hidden: (c) => !c.borderEnabled },
      { key: "borderRadius", label: i18n.t("editor:container.label_圆角_11"), type: "number", min: 0, max: 50, group: i18n.t("editor:container.group_外观_48") },
      { key: "paddingX", label: i18n.t("editor:container.label_水平内边距_12"), type: "number", min: 0, max: 200, group: i18n.t("editor:container.group_外观_49") },
      { key: "paddingY", label: i18n.t("editor:container.label_垂直内边距_13"), type: "number", min: 0, max: 200, group: i18n.t("editor:container.group_外观_50") },
      { key: "shadowEnabled", label: i18n.t("editor:container.label_阴影_14"), type: "toggle", group: i18n.t("editor:container.group_阴影_51") },
      { key: "shadowOffsetX", label: i18n.t("editor:container.label_水平偏移_15"), type: "number", min: -60, max: 60, group: i18n.t("editor:container.group_阴影_52"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowOffsetY", label: i18n.t("editor:container.label_垂直偏移_16"), type: "number", min: -60, max: 60, group: i18n.t("editor:container.group_阴影_53"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowBlur", label: i18n.t("editor:container.label_模糊半径_17"), type: "number", min: 0, max: 60, group: i18n.t("editor:container.group_阴影_54"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowSpread", label: i18n.t("editor:container.label_扩散范围_18"), type: "number", min: -60, max: 60, group: i18n.t("editor:container.group_阴影_55"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowColor", label: i18n.t("editor:container.label_阴影颜色_19"), type: "color", group: i18n.t("editor:container.group_阴影_56"), hidden: (c) => !c.shadowEnabled },
      { key: "overflow", label: i18n.t("editor:container.label_内容溢出_20"), type: "select", options: [
        { label: i18n.t("editor:container.label_隐藏_21"), value: "hidden" },
        { label: i18n.t("editor:container.label_滚动_22"), value: "scroll" },
        { label: i18n.t("editor:container.label_自动_23"), value: "auto" },
        { label: i18n.t("editor:container.label_显示_24"), value: "visible" },
      ], group: i18n.t("editor:container.group_外观_57") },
      { key: "showLabel", label: i18n.t("editor:container.label_显示标签_25"), type: "toggle", group: i18n.t("editor:container.group_辅助_58") },
      { key: "labelText", label: i18n.t("editor:container.label_标签文字_26"), type: "text", group: i18n.t("editor:container.group_辅助_59"), hidden: (c) => !c.showLabel },
      { key: "scaleFit", label: i18n.t("editor:container.label_随框缩放_27"), type: "toggle", group: i18n.t("editor:container.group_外观_60") },
      // —— 路线 C · 流式栅格（与发布端/编辑区同形；默认 absolute 零漂移）——
      { key: "layout", label: i18n.t("editor:container.label_布局方式_28"), type: "select", group: i18n.t("editor:container.group_布局_61"), options: [
        { label: i18n.t("editor:container.label_绝对定位_29"), value: "absolute" },
        { label: i18n.t("editor:container.label_流式栅格_30"), value: "grid" },
      ], help: i18n.t("editor:container.help_流式栅格_子件按_CSS_grid_70") },
      { key: "gridMinColWidth", label: i18n.t("editor:container.label_最小列宽_px_31"), type: "number", min: 20, max: 1000, group: i18n.t("editor:container.group_布局_62"), hidden: (c) => c.layout !== "grid" },
      { key: "gridRowHeight", label: i18n.t("editor:container.label_行高_px_32"), type: "number", min: 20, max: 4000, group: i18n.t("editor:container.group_布局_63"), hidden: (c) => c.layout !== "grid" },
      { key: "gridGap", label: i18n.t("editor:container.label_间距_px_33"), type: "number", min: 0, max: 200, group: i18n.t("editor:container.group_布局_64"), hidden: (c) => c.layout !== "grid" },
      // —— 整卡链接（与 link-button / 导航栏同词汇）——
      { key: "link", label: i18n.t("editor:container.label_跳转链接_34"), type: "text", group: i18n.t("editor:container.group_链接_65"),
        placeholder: i18n.t("editor:container.placeholder_如_view_projects_pr_40"),
        help: i18n.t("editor:container.help_链接类型_站内页面时填视图_id_如_71") },
      { key: "linkType", label: i18n.t("editor:container.label_链接类型_35"), type: "select", group: i18n.t("editor:container.group_链接_66"), hidden: (c) => !String(c.link ?? "").trim(),
        options: [
          { label: i18n.t("editor:container.label_站内页面_切视图_36"), value: "page" },
          { label: i18n.t("editor:container.label_外部链接_37"), value: "url" },
          { label: i18n.t("editor:container.label_锚点滚动_38"), value: "anchor" },
        ],
        help: i18n.t("editor:container.help_反推源站整卡_a_href_时自动落_72") },
      // 反推溯源字段（面板恒隐藏）：发布端目标视图缺失时回退到此真实地址。
      { key: "sourceUrl", label: i18n.t("editor:container.label_源站_URL_39"), type: "text", group: i18n.t("editor:container.group_链接_67"), hidden: () => true,
        help: i18n.t("editor:container.help_反推保留的原始站内地址_目标视图未生_73") },
    ],
  });
}
