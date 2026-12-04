import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFieldsNoStatic } from "../dataSourceFields";

export function registerBreadcrumb(): void {
  // ─── 面包屑 ───
  componentRegistry.register({
    type: "breadcrumb",
    name: i18n.t("editor:breadcrumb.name_面包屑_60"),
    icon: "breadcrumbs",
    description: i18n.t("editor:breadcrumb.description_页面导航路径指示器_支持图标_文本分_59"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 48 },
    minSize: { width: 200, height: 32 },
    defaultConfig: {
      items: [
        { label: i18n.t("editor:breadcrumb.label_首页_1"), href: "/", icon: "material:home", newTab: false },
        { label: i18n.t("editor:breadcrumb.label_分类_2"), href: "", icon: "material:folder", newTab: false },
        { label: i18n.t("editor:breadcrumb.label_当前页_3"), href: "", icon: "material:article", newTab: false },
      ],
      separator: "chevron",
      separatorText: "/",
      textColor: "rgba(255,255,255,0.6)",
      activeColor: "#ffffff",
      fontSize: 14,
      fontWeight: "normal",
      iconColor: "rgba(255,255,255,0.3)",
      bgColor: "transparent",
      paddingX: 12,
      paddingY: 8,
      borderRadius: 6,
      borderEnabled: false,
      borderColor: "rgba(255,255,255,0.1)",
      borderWidth: 1,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/BreadcrumbRenderer").then(m => ({ default: m.BreadcrumbRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "items", label: i18n.t("editor:breadcrumb.label_面包屑项_4"), type: "list-editor", group: i18n.t("editor:breadcrumb.group_内容_41"),
        itemLabelKey: "label", addItemLabel: i18n.t("editor:breadcrumb.addItemLabel_添加面包屑_66"),
        hidden: (c) => (c.dataMode ?? "static") === "api",
        help: i18n.t("editor:breadcrumb.help_逐条添加面包屑_图标走选择器_同导航_61"),
        itemFields: [
          { key: "label", label: i18n.t("editor:breadcrumb.label_标签_5"), type: "text", placeholder: i18n.t("editor:breadcrumb.placeholder_如_首页_分类_36") },
          { key: "href", label: i18n.t("editor:breadcrumb.label_链接_6"), type: "text", placeholder: i18n.t("editor:breadcrumb.placeholder_如_或_https_37") },
          { key: "icon", label: i18n.t("editor:breadcrumb.label_图标_7"), type: "icon-picker", defaultValue: "material:folder" },
          { key: "newTab", label: i18n.t("editor:breadcrumb.label_新窗口打开_8"), type: "toggle" },
          // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
          { key: "linkType", label: i18n.t("editor:breadcrumb.label_链接类型_9"), type: "select", defaultValue: "url", options: [
            { label: i18n.t("editor:breadcrumb.label_站内页面_切视图_10"), value: "page" },
            { label: i18n.t("editor:breadcrumb.label_外部链接_11"), value: "url" },
            { label: i18n.t("editor:breadcrumb.label_锚点滚动_12"), value: "anchor" },
          ] },
          { key: "sourceUrl", label: i18n.t("editor:breadcrumb.label_源站_URL_13"), type: "text", defaultValue: "", hidden: () => true,
            help: i18n.t("editor:breadcrumb.help_反推溯源字段_面板恒隐藏_目标视图缺_62") },
        ] },
      // —— 数据源（条目型专用字段组：静态=内容组条目，接口=API 响应驱动）——
      ...dataSourceSchemaFieldsNoStatic,
      // —— 响应字段映射（接口模式）：指定接口项里各字段的真实名称 ——
      { key: "itemLabelField", label: i18n.t("editor:breadcrumb.label_响应_标签字段_14"), type: "text", group: i18n.t("editor:breadcrumb.group_数据源_42"),
        hidden: (c) => (c.dataMode ?? "static") !== "api",
        placeholder: i18n.t("editor:breadcrumb.placeholder_label_默认_38"),
        help: i18n.t("editor:breadcrumb.help_接口每一项里代表标题的字段名_支持点_63") },
      { key: "itemHrefField", label: i18n.t("editor:breadcrumb.label_响应_链接字段_15"), type: "text", group: i18n.t("editor:breadcrumb.group_数据源_43"),
        hidden: (c) => (c.dataMode ?? "static") !== "api",
        placeholder: i18n.t("editor:breadcrumb.placeholder_href_默认_39"),
        help: i18n.t("editor:breadcrumb.help_接口每一项里代表跳转链接的字段名_64") },
      { key: "itemIconField", label: i18n.t("editor:breadcrumb.label_响应_图标字段_16"), type: "text", group: i18n.t("editor:breadcrumb.group_数据源_44"),
        hidden: (c) => (c.dataMode ?? "static") !== "api",
        placeholder: i18n.t("editor:breadcrumb.placeholder_icon_默认_40"),
        help: i18n.t("editor:breadcrumb.help_接口每一项里代表图标的字段名_如_i_65") },
      // —— 分隔符 ——
      { key: "separator", label: i18n.t("editor:breadcrumb.label_分隔符样式_17"), type: "select", group: i18n.t("editor:breadcrumb.group_分隔符_45"),
        options: [
          { label: i18n.t("editor:breadcrumb.label_箭头_18"), value: "chevron" },
          { label: i18n.t("editor:breadcrumb.label_文本_19"), value: "text" },
        ] },
      { key: "separatorText", label: i18n.t("editor:breadcrumb.label_分隔文本_20"), type: "text", group: i18n.t("editor:breadcrumb.group_分隔符_46"), hidden: (c) => c.separator !== "text" },
      // —— 颜色 ——
      { key: "textColor", label: i18n.t("editor:breadcrumb.label_文字颜色_21"), type: "color", group: i18n.t("editor:breadcrumb.group_颜色_47") },
      { key: "activeColor", label: i18n.t("editor:breadcrumb.label_当前项颜色_22"), type: "color", group: i18n.t("editor:breadcrumb.group_颜色_48") },
      { key: "iconColor", label: i18n.t("editor:breadcrumb.label_分隔符颜色_23"), type: "color", group: i18n.t("editor:breadcrumb.group_颜色_49") },
      { key: "bgColor", label: i18n.t("editor:breadcrumb.label_背景色_24"), type: "color", group: i18n.t("editor:breadcrumb.group_颜色_50") },
      // —— 文字 ——
      { key: "fontSize", label: i18n.t("editor:breadcrumb.label_字号_25"), type: "number", min: 10, max: 24, group: i18n.t("editor:breadcrumb.group_文字_51") },
      { key: "fontWeight", label: i18n.t("editor:breadcrumb.label_字重_26"), type: "select", group: i18n.t("editor:breadcrumb.group_文字_52"),
        options: [
          { label: i18n.t("editor:breadcrumb.label_常规_27"), value: "normal" },
          { label: i18n.t("editor:breadcrumb.label_中等_28"), value: "medium" },
          { label: i18n.t("editor:breadcrumb.label_加粗_29"), value: "bold" },
        ] },
      // —— 布局 ——
      { key: "paddingX", label: i18n.t("editor:breadcrumb.label_水平内边距_30"), type: "number", min: 0, max: 40, group: i18n.t("editor:breadcrumb.group_布局_53") },
      { key: "paddingY", label: i18n.t("editor:breadcrumb.label_垂直内边距_31"), type: "number", min: 0, max: 30, group: i18n.t("editor:breadcrumb.group_布局_54") },
      { key: "borderRadius", label: i18n.t("editor:breadcrumb.label_圆角_32"), type: "number", min: 0, max: 30, group: i18n.t("editor:breadcrumb.group_布局_55") },
      { key: "borderEnabled", label: i18n.t("editor:breadcrumb.label_边框_33"), type: "toggle", group: i18n.t("editor:breadcrumb.group_边框_56") },
      { key: "borderColor", label: i18n.t("editor:breadcrumb.label_边框颜色_34"), type: "color", group: i18n.t("editor:breadcrumb.group_边框_57"), hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:breadcrumb.label_边框宽度_35"), type: "number", min: 0, max: 5, group: i18n.t("editor:breadcrumb.group_边框_58"), hidden: (c) => !c.borderEnabled },
    ],
  });
}
