import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";

export function registerDivider(): void {
  // ─── 水平分割线 ───
  componentRegistry.register({
    type: "divider",
    name: i18n.t("editor:divider.name_水平分割线_73"),
    icon: "horizontal_rule",
    description: i18n.t("editor:divider.description_水平分割线_支持实线_虚线_点线_渐_71"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 360, height: 48 },
    minSize: { width: 60, height: 24 },
    defaultConfig: {
      variant: "solid",
      color: "rgba(255,255,255,0.12)",
      gradientColor: "rgba(255,255,255,0.12)",
      thickness: 1,
      widthMode: "full",
      widthValue: 320,
      align: "center",
      paddingX: 8,
      paddingY: 0,
      gap: 12,
      text: "",
      textAlign: "center",
      fontSize: 14,
      textColor: "rgba(255,255,255,0.6)",
      textBg: "transparent",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/DividerRenderer").then(m => ({ default: m.DividerRenderer }))),
    configSchema: [
      { key: "variant", label: i18n.t("editor:divider.label_样式_1"), type: "select", group: i18n.t("editor:divider.group_基础_47"),
        options: [
          { label: i18n.t("editor:divider.label_实线_2"), value: "solid" },
          { label: i18n.t("editor:divider.label_虚线_3"), value: "dashed" },
          { label: i18n.t("editor:divider.label_点线_4"), value: "dotted" },
          { label: i18n.t("editor:divider.label_渐变淡出_5"), value: "gradient" },
        ] },
      { key: "color", label: i18n.t("editor:divider.label_颜色_6"), type: "color", group: i18n.t("editor:divider.group_基础_48"), hidden: (c) => c.variant === "gradient" },
      { key: "gradientColor", label: i18n.t("editor:divider.label_渐变主色_7"), type: "color", group: i18n.t("editor:divider.group_基础_49"), hidden: (c) => c.variant !== "gradient" },
      { key: "thickness", label: i18n.t("editor:divider.label_粗细_8"), type: "number", min: 1, max: 10, group: i18n.t("editor:divider.group_基础_50") },
      { key: "widthMode", label: i18n.t("editor:divider.label_宽度_9"), type: "select", group: i18n.t("editor:divider.group_尺寸_51"),
        options: [
          { label: i18n.t("editor:divider.label_占满_10"), value: "full" },
          { label: i18n.t("editor:divider.label_固定宽度_11"), value: "fixed" },
        ] },
      { key: "widthValue", label: i18n.t("editor:divider.label_固定宽度_px_12"), type: "number", min: 40, max: 2000, group: i18n.t("editor:divider.group_尺寸_52"), hidden: (c) => (c.widthMode ?? "full") !== "fixed" },
      { key: "align", label: i18n.t("editor:divider.label_水平对齐_13"), type: "select", group: i18n.t("editor:divider.group_尺寸_53"),
        options: [
          { label: i18n.t("editor:divider.label_左对齐_14"), value: "left" },
          { label: i18n.t("editor:divider.label_居中_15"), value: "center" },
          { label: i18n.t("editor:divider.label_右对齐_16"), value: "right" },
        ] },
      { key: "paddingX", label: i18n.t("editor:divider.label_左右内边距_17"), type: "number", min: 0, max: 40, group: i18n.t("editor:divider.group_尺寸_54") },
      { key: "paddingY", label: i18n.t("editor:divider.label_上下内边距_18"), type: "number", min: 0, max: 40, group: i18n.t("editor:divider.group_尺寸_55") },
      { key: "gap", label: i18n.t("editor:divider.label_文字与线间距_19"), type: "number", min: 0, max: 40, group: i18n.t("editor:divider.group_文字_56"), hidden: (c) => !c.text },
      { key: "text", label: i18n.t("editor:divider.label_文字_20"), type: "text", group: i18n.t("editor:divider.group_文字_57"), placeholder: i18n.t("editor:divider.placeholder_可为空_留空则为纯分割线_46") },
      { key: "textAlign", label: i18n.t("editor:divider.label_文字位置_21"), type: "select", group: i18n.t("editor:divider.group_文字_58"),
        options: [
          { label: i18n.t("editor:divider.label_左_22"), value: "left" },
          { label: i18n.t("editor:divider.label_中_23"), value: "center" },
          { label: i18n.t("editor:divider.label_右_24"), value: "right" },
        ] },
      { key: "fontSize", label: i18n.t("editor:divider.label_文字字号_25"), type: "number", min: 10, max: 24, group: i18n.t("editor:divider.group_文字_59") },
      { key: "textColor", label: i18n.t("editor:divider.label_文字颜色_26"), type: "color", group: i18n.t("editor:divider.group_文字_60") },
      { key: "textBg", label: i18n.t("editor:divider.label_文字背景_27"), type: "color", group: i18n.t("editor:divider.group_文字_61") },
    ],
  });
}

export function registerDividerVertical(): void {
  // ─── 垂直分割线 ───
  componentRegistry.register({
    type: "divider-vertical",
    name: i18n.t("editor:divider.name_垂直分割线_74"),
    icon: "vertical_align_center",
    description: i18n.t("editor:divider.description_垂直分割线_支持实线_虚线_点线_渐_72"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 20, height: 160 },
    minSize: { width: 8, height: 40 },
    defaultConfig: {
      orientation: "vertical",
      variant: "solid",
      color: "rgba(255,255,255,0.12)",
      gradientColor: "rgba(255,255,255,0.12)",
      thickness: 1,
      heightMode: "full",
      heightValue: 120,
      align: "center",
      paddingX: 8,
      paddingY: 0,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/DividerRenderer").then(m => ({ default: m.DividerRenderer }))),
    configSchema: [
      { key: "variant", label: i18n.t("editor:divider.label_样式_28"), type: "select", group: i18n.t("editor:divider.group_基础_62"),
        options: [
          { label: i18n.t("editor:divider.label_实线_29"), value: "solid" },
          { label: i18n.t("editor:divider.label_虚线_30"), value: "dashed" },
          { label: i18n.t("editor:divider.label_点线_31"), value: "dotted" },
          { label: i18n.t("editor:divider.label_渐变淡出_32"), value: "gradient" },
        ] },
      { key: "color", label: i18n.t("editor:divider.label_颜色_33"), type: "color", group: i18n.t("editor:divider.group_基础_63"), hidden: (c) => c.variant === "gradient" },
      { key: "gradientColor", label: i18n.t("editor:divider.label_渐变主色_34"), type: "color", group: i18n.t("editor:divider.group_基础_64"), hidden: (c) => c.variant !== "gradient" },
      { key: "thickness", label: i18n.t("editor:divider.label_粗细_35"), type: "number", min: 1, max: 10, group: i18n.t("editor:divider.group_基础_65") },
      { key: "heightMode", label: i18n.t("editor:divider.label_长度_36"), type: "select", group: i18n.t("editor:divider.group_尺寸_66"),
        options: [
          { label: i18n.t("editor:divider.label_占满_37"), value: "full" },
          { label: i18n.t("editor:divider.label_固定长度_38"), value: "fixed" },
        ] },
      { key: "heightValue", label: i18n.t("editor:divider.label_固定长度_px_39"), type: "number", min: 20, max: 1000, group: i18n.t("editor:divider.group_尺寸_67"), hidden: (c) => (c.heightMode ?? "full") !== "fixed" },
      { key: "align", label: i18n.t("editor:divider.label_垂直对齐_40"), type: "select", group: i18n.t("editor:divider.group_尺寸_68"),
        options: [
          { label: i18n.t("editor:divider.label_顶部_41"), value: "top" },
          { label: i18n.t("editor:divider.label_居中_42"), value: "center" },
          { label: i18n.t("editor:divider.label_底部_43"), value: "bottom" },
        ] },
      { key: "paddingX", label: i18n.t("editor:divider.label_左右内边距_44"), type: "number", min: 0, max: 40, group: i18n.t("editor:divider.group_尺寸_69") },
      { key: "paddingY", label: i18n.t("editor:divider.label_上下内边距_45"), type: "number", min: 0, max: 40, group: i18n.t("editor:divider.group_尺寸_70") },
    ],
  });
}
