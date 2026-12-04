import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFieldsNoStatic } from "../dataSourceFields";

export function registerTimeline(): void {
  // ─── 时间线 ───
  componentRegistry.register({
    type: "timeline",
    name: i18n.t("editor:timeline.name_时间线_38"),
    icon: "linear_scale",
    description: i18n.t("editor:timeline.description_时间轴组件_支持左侧_右侧_交替三种_37"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 320 },
    minSize: { width: 200, height: 160 },
    defaultConfig: {
      items: [
        { title: i18n.t("editor:timeline.title_事件一_34"), content: i18n.t("editor:timeline.content_这是事件一的内容描述_41"), timestamp: "2024-01-01", color: "" },
        { title: i18n.t("editor:timeline.title_事件二_35"), content: i18n.t("editor:timeline.content_这是事件二的内容描述_42"), timestamp: "2024-03-15", color: "" },
        { title: i18n.t("editor:timeline.title_事件三_36"), content: i18n.t("editor:timeline.content_这是事件三的内容描述_43"), timestamp: "2024-06-30", color: "" },
      ],
      mode: "left",
      dotSize: 12,
      lineColor: "rgba(255,255,255,0.15)",
      dotColor: "#FF9800",
      titleColor: "rgba(255,255,255,0.85)",
      titleFontSize: 14,
      contentColor: "rgba(255,255,255,0.6)",
      contentFontSize: 13,
      timestampColor: "rgba(255,255,255,0.35)",
      timestampFontSize: 12,
      itemGap: 20,
      paddingX: 16,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/TimelineRenderer").then(m => ({ default: m.TimelineRenderer }))),
    configSchema: [
      // —— 数据 ——
      { key: "items", label: i18n.t("editor:timeline.label_时间线数据_1"), type: "list-editor", group: i18n.t("editor:timeline.group_数据源_21"),
        itemLabelKey: "title", addItemLabel: i18n.t("editor:timeline.addItemLabel_添加事件_40"),
        hidden: (c) => (c.dataMode ?? "static") === "api",
        help: i18n.t("editor:timeline.help_逐条添加事件_填写标题_描述_时间_39"),
        itemFields: [
          { key: "title", label: i18n.t("editor:timeline.label_标题_2"), type: "text" },
          { key: "content", label: i18n.t("editor:timeline.label_描述_3"), type: "text" },
          { key: "timestamp", label: i18n.t("editor:timeline.label_时间_4"), type: "text" },
          { key: "color", label: i18n.t("editor:timeline.label_圆点颜色_5"), type: "color" },
        ] },
      // —— 数据源（条目型专用字段组：静态=内容项，接口=API 响应驱动）——
      ...dataSourceSchemaFieldsNoStatic,
      // —— 布局 ——
      { key: "mode", label: i18n.t("editor:timeline.label_布局模式_6"), type: "select", group: i18n.t("editor:timeline.group_布局_22"),
        options: [
          { label: i18n.t("editor:timeline.label_左侧_7"), value: "left" },
          { label: i18n.t("editor:timeline.label_右侧_8"), value: "right" },
          { label: i18n.t("editor:timeline.label_交替_9"), value: "alternate" },
        ] },
      { key: "dotSize", label: i18n.t("editor:timeline.label_圆点大小_10"), type: "number", min: 6, max: 24, group: i18n.t("editor:timeline.group_布局_23") },
      { key: "itemGap", label: i18n.t("editor:timeline.label_项间距_11"), type: "number", min: 8, max: 60, group: i18n.t("editor:timeline.group_布局_24") },
      { key: "paddingX", label: i18n.t("editor:timeline.label_水平内边距_12"), type: "number", min: 0, max: 40, group: i18n.t("editor:timeline.group_布局_25") },
      // —— 颜色 ——
      { key: "dotColor", label: i18n.t("editor:timeline.label_圆点颜色_13"), type: "color", group: i18n.t("editor:timeline.group_颜色_26") },
      { key: "lineColor", label: i18n.t("editor:timeline.label_连线颜色_14"), type: "color", group: i18n.t("editor:timeline.group_颜色_27") },
      { key: "titleColor", label: i18n.t("editor:timeline.label_标题颜色_15"), type: "color", group: i18n.t("editor:timeline.group_颜色_28") },
      { key: "contentColor", label: i18n.t("editor:timeline.label_内容颜色_16"), type: "color", group: i18n.t("editor:timeline.group_颜色_29") },
      { key: "timestampColor", label: i18n.t("editor:timeline.label_时间戳颜色_17"), type: "color", group: i18n.t("editor:timeline.group_颜色_30") },
      // —— 字号 ——
      { key: "titleFontSize", label: i18n.t("editor:timeline.label_标题字号_18"), type: "number", min: 10, max: 24, group: i18n.t("editor:timeline.group_字号_31") },
      { key: "contentFontSize", label: i18n.t("editor:timeline.label_内容字号_19"), type: "number", min: 10, max: 20, group: i18n.t("editor:timeline.group_字号_32") },
      { key: "timestampFontSize", label: i18n.t("editor:timeline.label_时间戳字号_20"), type: "number", min: 10, max: 18, group: i18n.t("editor:timeline.group_字号_33") },
    ],
  });
}
