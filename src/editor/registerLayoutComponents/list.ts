import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFields } from "../dataSourceFields";

export function registerList(): void {
  // ─── 列表 ───
  componentRegistry.register({
    type: "list",
    name: i18n.t("editor:list.name_列表_65"),
    icon: "list",
    description: i18n.t("editor:list.description_通用列表组件_支持图标_头像_副标题_61"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 300, height: 240 },
    minSize: { width: 180, height: 120 },
    defaultConfig: {
      items: [
        { text: i18n.t("editor:list.text_列表项一_62"), subtext: "", icon: "star", avatarUrl: "", badge: "" },
        { text: i18n.t("editor:list.text_列表项二_63"), subtext: "", icon: "info", avatarUrl: "", badge: "" },
        { text: i18n.t("editor:list.text_列表项三_64"), subtext: "", icon: "check_circle", avatarUrl: "", badge: "" },
      ],
      layout: "vertical",
      showDivider: true,
      showIcon: true,
      itemHeight: 48,
      textColor: "rgba(255,255,255,0.85)",
      textFontSize: 14,
      textFontWeight: "normal",
      subtextColor: "rgba(255,255,255,0.45)",
      subtextFontSize: 12,
      dividerColor: "rgba(255,255,255,0.08)",
      bgColor: "transparent",
      itemBgColor: "transparent",
      itemHoverColor: "rgba(255,255,255,0.04)",
      badgeColor: "#FF9800",
      badgeBgColor: "rgba(255,152,0,0.15)",
      borderEnabled: false,
      borderColor: "rgba(255,255,255,0.1)",
      borderWidth: 1,
      borderRadius: 6,
      paddingX: 0,
      paddingY: 0,
      gap: 0,
      iconSize: 20,
      avatarSize: 36,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/ListRenderer").then(m => ({ default: m.ListRenderer }))),
    configSchema: [
      // —— 数据 ——
      { key: "items", label: i18n.t("editor:list.label_列表数据_1"), type: "list-editor", group: i18n.t("editor:list.group_数据源_36"),
        itemLabelKey: "text",
        addItemLabel: i18n.t("editor:list.addItemLabel_添加列表项_67"),
        help: i18n.t("editor:list.help_逐条添加列表项_填写文本_副标题_徽_66"),
        itemFields: [
          { key: "text", label: i18n.t("editor:list.label_文本_2"), type: "text" },
          { key: "subtext", label: i18n.t("editor:list.label_副标题_3"), type: "text" },
          { key: "badge", label: i18n.t("editor:list.label_徽章_4"), type: "text" },
          { key: "icon", label: i18n.t("editor:list.label_图标_5"), type: "icon-picker" },
          { key: "avatarUrl", label: i18n.t("editor:list.label_头像图片地址_6"), type: "text" },
        ] },
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      // —— 布局 ——
      { key: "layout", label: i18n.t("editor:list.label_排列方向_7"), type: "select", group: i18n.t("editor:list.group_布局_37"),
        options: [
          { label: i18n.t("editor:list.label_垂直_8"), value: "vertical" },
          { label: i18n.t("editor:list.label_水平_9"), value: "horizontal" },
        ] },
      { key: "showDivider", label: i18n.t("editor:list.label_分隔线_10"), type: "toggle", group: i18n.t("editor:list.group_布局_38") },
      { key: "showIcon", label: i18n.t("editor:list.label_显示图标_11"), type: "toggle", group: i18n.t("editor:list.group_布局_39") },
      { key: "itemHeight", label: i18n.t("editor:list.label_项高度_12"), type: "number", min: 32, max: 100, group: i18n.t("editor:list.group_布局_40") },
      { key: "gap", label: i18n.t("editor:list.label_项间距_13"), type: "number", min: 0, max: 20, group: i18n.t("editor:list.group_布局_41") },
      { key: "borderRadius", label: i18n.t("editor:list.label_圆角_14"), type: "number", min: 0, max: 30, group: i18n.t("editor:list.group_布局_42") },
      { key: "paddingX", label: i18n.t("editor:list.label_水平内边距_15"), type: "number", min: 0, max: 40, group: i18n.t("editor:list.group_布局_43") },
      { key: "paddingY", label: i18n.t("editor:list.label_垂直内边距_16"), type: "number", min: 0, max: 40, group: i18n.t("editor:list.group_布局_44") },
      // —— 文字 ——
      { key: "textColor", label: i18n.t("editor:list.label_文字颜色_17"), type: "color", group: i18n.t("editor:list.group_文字_45") },
      { key: "textFontSize", label: i18n.t("editor:list.label_文字字号_18"), type: "number", min: 10, max: 24, group: i18n.t("editor:list.group_文字_46") },
      { key: "textFontWeight", label: i18n.t("editor:list.label_文字字重_19"), type: "select", group: i18n.t("editor:list.group_文字_47"),
        options: [
          { label: i18n.t("editor:list.label_常规_20"), value: "normal" },
          { label: i18n.t("editor:list.label_中等_21"), value: "medium" },
          { label: i18n.t("editor:list.label_加粗_22"), value: "bold" },
        ] },
      { key: "subtextColor", label: i18n.t("editor:list.label_副标题颜色_23"), type: "color", group: i18n.t("editor:list.group_文字_48") },
      { key: "subtextFontSize", label: i18n.t("editor:list.label_副标题字号_24"), type: "number", min: 10, max: 20, group: i18n.t("editor:list.group_文字_49") },
      // —— 颜色 ——
      { key: "bgColor", label: i18n.t("editor:list.label_背景色_25"), type: "color", group: i18n.t("editor:list.group_颜色_50") },
      { key: "itemBgColor", label: i18n.t("editor:list.label_项背景色_26"), type: "color", group: i18n.t("editor:list.group_颜色_51") },
      { key: "itemHoverColor", label: i18n.t("editor:list.label_悬停色_27"), type: "color", group: i18n.t("editor:list.group_颜色_52") },
      { key: "dividerColor", label: i18n.t("editor:list.label_分隔线颜色_28"), type: "color", group: i18n.t("editor:list.group_颜色_53") },
      // —— 徽章 ——
      { key: "badgeColor", label: i18n.t("editor:list.label_徽章文字色_29"), type: "color", group: i18n.t("editor:list.group_徽章_54") },
      { key: "badgeBgColor", label: i18n.t("editor:list.label_徽章背景色_30"), type: "color", group: i18n.t("editor:list.group_徽章_55") },
      // —— 图标 ——
      { key: "iconSize", label: i18n.t("editor:list.label_图标大小_31"), type: "number", min: 12, max: 40, group: i18n.t("editor:list.group_图标_56") },
      { key: "avatarSize", label: i18n.t("editor:list.label_头像大小_32"), type: "number", min: 24, max: 64, group: i18n.t("editor:list.group_图标_57") },
      // —— 边框 ——
      { key: "borderEnabled", label: i18n.t("editor:list.label_边框_33"), type: "toggle", group: i18n.t("editor:list.group_边框_58") },
      { key: "borderColor", label: i18n.t("editor:list.label_边框颜色_34"), type: "color", group: i18n.t("editor:list.group_边框_59"), hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:list.label_边框宽度_35"), type: "number", min: 0, max: 5, group: i18n.t("editor:list.group_边框_60"), hidden: (c) => !c.borderEnabled },
    ],
  });
}
