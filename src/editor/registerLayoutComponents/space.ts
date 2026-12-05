import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";

export function registerSpace(): void {
  // ─── 间距 ───
  componentRegistry.register({
    type: "space",
    name: i18n.t("editor:space.name_间距_48"),
    icon: "height",
    description: i18n.t("editor:space.description_间距组件_支持空白留白和分隔线两种类_47"),
    category: "ccat_layout",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 40 },
    minSize: { width: 1, height: 1 },
    defaultConfig: {
      // 类型
      type: "blank",
      // 背景色
      bgEnabled: false,
      bgColor: "rgba(255,255,255,0.04)",
      // 边框
      borderEnabled: false,
      borderStyle: "dashed",
      borderColor: "rgba(255,255,255,0.15)",
      borderWidth: 1,
      // 圆角
      radius: 0,
      // 占位提示
      showPlaceholder: false,
      placeholderText: i18n.t("editor:space.placeholderText_1"),
      placeholderColor: "rgba(255,255,255,0.3)",
      placeholderFontSize: 12,
      placeholderBgColor: "rgba(255,255,255,0.08)",
      // 分隔线
      orientation: "horizontal",
      label: "",
      labelAlign: "center",
      labelColor: "rgba(255,255,255,0.5)",
      labelFontSize: 12,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/SpaceRenderer").then(m => ({ default: m.SpaceRenderer }))),
    configSchema: [
      // —— 类型 ——
      { key: "type", label: i18n.t("editor:space.label_类型_1"), type: "select", group: i18n.t("editor:space.group_类型_29"),
        options: [
          { label: i18n.t("editor:space.label_空白_2"), value: "blank" },
          { label: i18n.t("editor:space.label_分隔线_3"), value: "divider" },
        ],
      },
      // —— 背景 ——
      { key: "bgEnabled", label: i18n.t("editor:space.label_背景色_4"), type: "toggle", group: i18n.t("editor:space.group_背景_30"), hidden: (c) => c.type === "divider" },
      { key: "bgColor", label: i18n.t("editor:space.label_背景颜色_5"), type: "color", group: i18n.t("editor:space.group_背景_31"), hidden: (c) => c.type === "divider" || !c.bgEnabled },
      // —— 边框 ——
      { key: "borderEnabled", label: i18n.t("editor:space.label_边框_6"), type: "toggle", group: i18n.t("editor:space.group_边框_32"), hidden: (c) => c.type === "divider" },
      { key: "borderStyle", label: i18n.t("editor:space.label_边框样式_7"), type: "select", group: i18n.t("editor:space.group_边框_33"),
        options: [
          { label: i18n.t("editor:space.label_虚线_8"), value: "dashed" },
          { label: i18n.t("editor:space.label_实线_9"), value: "solid" },
          { label: i18n.t("editor:space.label_点线_10"), value: "dotted" },
        ],
        hidden: (c) => c.type !== "divider" && !c.borderEnabled },
      { key: "borderColor", label: i18n.t("editor:space.label_边框颜色_11"), type: "color", group: i18n.t("editor:space.group_边框_34"), hidden: (c) => c.type !== "divider" && !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:space.label_边框粗细_12"), type: "number", min: 1, max: 10, group: i18n.t("editor:space.group_边框_35"), hidden: (c) => c.type !== "divider" && !c.borderEnabled },
      // —— 圆角 ——
      { key: "radius", label: i18n.t("editor:space.label_圆角_13"), type: "number", min: 0, max: 50, group: i18n.t("editor:space.group_圆角_36"), hidden: (c) => c.type === "divider" },
      // —— 占位提示 ——
      { key: "showPlaceholder", label: i18n.t("editor:space.label_显示占位_14"), type: "toggle", group: i18n.t("editor:space.group_占位提示_37"), hidden: (c) => c.type === "divider" },
      { key: "placeholderText", label: i18n.t("editor:space.label_占位文字_15"), type: "text", group: i18n.t("editor:space.group_占位提示_38"), hidden: (c) => c.type === "divider" || !c.showPlaceholder },
      { key: "placeholderColor", label: i18n.t("editor:space.label_文字颜色_16"), type: "color", group: i18n.t("editor:space.group_占位提示_39"), hidden: (c) => c.type === "divider" || !c.showPlaceholder },
      { key: "placeholderFontSize", label: i18n.t("editor:space.label_文字字号_17"), type: "number", min: 8, max: 32, group: i18n.t("editor:space.group_占位提示_40"), hidden: (c) => c.type === "divider" || !c.showPlaceholder },
      { key: "placeholderBgColor", label: i18n.t("editor:space.label_占位背景色_18"), type: "color", group: i18n.t("editor:space.group_占位提示_41"), hidden: (c) => c.type === "divider" || !c.showPlaceholder },
      // —— 分隔线 ——
      { key: "orientation", label: i18n.t("editor:space.label_方向_19"), type: "select", group: i18n.t("editor:space.group_分隔线_42"),
        options: [
          { label: i18n.t("editor:space.label_水平_20"), value: "horizontal" },
          { label: i18n.t("editor:space.label_垂直_21"), value: "vertical" },
        ],
        hidden: (c) => c.type !== "divider" },
      { key: "label", label: i18n.t("editor:space.label_标签文字_22"), type: "text", group: i18n.t("editor:space.group_分隔线_43"), hidden: (c) => c.type !== "divider" },
      { key: "labelAlign", label: i18n.t("editor:space.label_标签对齐_23"), type: "select", group: i18n.t("editor:space.group_分隔线_44"),
        options: [
          { label: i18n.t("editor:space.label_居左_24"), value: "left" },
          { label: i18n.t("editor:space.label_居中_25"), value: "center" },
          { label: i18n.t("editor:space.label_居右_26"), value: "right" },
        ],
        hidden: (c) => c.type !== "divider" },
      { key: "labelColor", label: i18n.t("editor:space.label_标签颜色_27"), type: "color", group: i18n.t("editor:space.group_分隔线_45"), hidden: (c) => c.type !== "divider" },
      { key: "labelFontSize", label: i18n.t("editor:space.label_标签字号_28"), type: "number", min: 8, max: 32, group: i18n.t("editor:space.group_分隔线_46"), hidden: (c) => c.type !== "divider" },
    ],
  });
}
