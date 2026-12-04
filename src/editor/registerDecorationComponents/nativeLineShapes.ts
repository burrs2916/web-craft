import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { DECOR_LINE_STYLE_OPTIONS } from "../data/decorationShape";

/**
 * 注册线性装饰形状的第二组：分隔线/波浪线/虚线框。
 *
 * 注册顺序与拆分前逐字保持一致（面板按注册表插入顺序展示），见 nativeShapes 的说明。
 */
export function registerNativeLineShapes(): void {
  componentRegistry.register({
    type: "decoration-divider",
    name: i18n.t("editor:nativeLineShapes.name_分隔线_47"),
    icon: "remove",
    description: i18n.t("editor:nativeLineShapes.description_装饰性分隔线_44"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 20 },
    defaultConfig: {
      stroke: "#2196F3",
      strokeWidth: 2,
      style: "single",
      gap: 3,
      lineStyle: "solid",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/DividerDecorationRenderer").then(m => ({ default: m.DividerDecorationRenderer }))),
    configSchema: [
      { key: "stroke", label: i18n.t("editor:nativeLineShapes.label_颜色_1"), type: "color", group: i18n.t("editor:nativeLineShapes.group_样式_24") },
      { key: "strokeWidth", label: i18n.t("editor:nativeLineShapes.label_粗细_2"), type: "number", min: 0, group: i18n.t("editor:nativeLineShapes.group_样式_25") },
      { key: "opacity", label: i18n.t("editor:nativeLineShapes.label_透明度_3"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeLineShapes.group_样式_26"), max: 1 },
      { key: "lineStyle", label: i18n.t("editor:nativeLineShapes.label_线条样式_4"), type: "select", options: DECOR_LINE_STYLE_OPTIONS, group: i18n.t("editor:nativeLineShapes.group_样式_27") },
      { key: "style", label: i18n.t("editor:nativeLineShapes.label_样式_5"), type: "select", options: [
        { label: i18n.t("editor:nativeLineShapes.label_单线_6"), value: "single" },
        { label: i18n.t("editor:nativeLineShapes.label_双线_7"), value: "double" },
        { label: i18n.t("editor:nativeLineShapes.label_渐变_8"), value: "gradient" },
      ], group: i18n.t("editor:nativeLineShapes.group_样式_28") },
      { key: "gap", label: i18n.t("editor:nativeLineShapes.label_双线间距_9"), type: "number", min: 0, group: i18n.t("editor:nativeLineShapes.group_样式_29"), hidden: (c) => c.style !== "double" },
    ],
  });

  componentRegistry.register({
    type: "decoration-wave",
    name: i18n.t("editor:nativeLineShapes.name_波浪线_48"),
    icon: "waves",
    description: i18n.t("editor:nativeLineShapes.description_装饰性波浪线_45"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 40 },
    defaultConfig: {
      stroke: "#2196F3",
      strokeWidth: 2,
      amplitude: 10,
      wavelength: 30,
      lineStyle: "solid",
      fill: "none",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/WaveDecorationRenderer").then(m => ({ default: m.WaveDecorationRenderer }))),
    configSchema: [
      { key: "stroke", label: i18n.t("editor:nativeLineShapes.label_颜色_10"), type: "color", group: i18n.t("editor:nativeLineShapes.group_样式_30") },
      { key: "strokeWidth", label: i18n.t("editor:nativeLineShapes.label_粗细_11"), type: "number", min: 0, group: i18n.t("editor:nativeLineShapes.group_样式_31") },
      { key: "lineStyle", label: i18n.t("editor:nativeLineShapes.label_线条样式_12"), type: "select", options: DECOR_LINE_STYLE_OPTIONS, group: i18n.t("editor:nativeLineShapes.group_样式_32") },
      { key: "fill", label: i18n.t("editor:nativeLineShapes.label_填充色_13"), type: "color", group: i18n.t("editor:nativeLineShapes.group_样式_33") },
      { key: "opacity", label: i18n.t("editor:nativeLineShapes.label_透明度_14"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeLineShapes.group_样式_34"), max: 1 },
      { key: "amplitude", label: i18n.t("editor:nativeLineShapes.label_振幅_15"), type: "number", min: 0, group: i18n.t("editor:nativeLineShapes.group_布局_35") },
      { key: "wavelength", label: i18n.t("editor:nativeLineShapes.label_波长_16"), type: "number", min: 0, group: i18n.t("editor:nativeLineShapes.group_布局_36") },
    ],
  });

  componentRegistry.register({
    type: "decoration-dashed-box",
    name: i18n.t("editor:nativeLineShapes.name_虚线框_49"),
    icon: "check_box_outline_blank",
    description: i18n.t("editor:nativeLineShapes.description_虚线边框区域_46"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 150 },
    defaultConfig: {
      stroke: "#2196F3",
      strokeWidth: 2,
      dashLength: 8,
      gapLength: 4,
      borderRadius: 0,
      fill: "none",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: true, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/DashedBoxDecorationRenderer").then(m => ({ default: m.DashedBoxDecorationRenderer }))),
    configSchema: [
      { key: "stroke", label: i18n.t("editor:nativeLineShapes.label_边框色_17"), type: "color", group: i18n.t("editor:nativeLineShapes.group_样式_37") },
      { key: "strokeWidth", label: i18n.t("editor:nativeLineShapes.label_边框宽度_18"), type: "number", min: 0, group: i18n.t("editor:nativeLineShapes.group_样式_38") },
      { key: "fill", label: i18n.t("editor:nativeLineShapes.label_填充色_19"), type: "color", group: i18n.t("editor:nativeLineShapes.group_样式_39") },
      { key: "opacity", label: i18n.t("editor:nativeLineShapes.label_透明度_20"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeLineShapes.group_样式_40"), max: 1 },
      { key: "dashLength", label: i18n.t("editor:nativeLineShapes.label_线段长度_21"), type: "number", min: 0, group: i18n.t("editor:nativeLineShapes.group_样式_41") },
      { key: "gapLength", label: i18n.t("editor:nativeLineShapes.label_间距_22"), type: "number", min: 0, group: i18n.t("editor:nativeLineShapes.group_样式_42") },
      { key: "borderRadius", label: i18n.t("editor:nativeLineShapes.label_圆角_23"), type: "number", min: 0, group: i18n.t("editor:nativeLineShapes.group_样式_43") },
    ],
  });
}