import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { DECOR_LINE_STYLE_OPTIONS } from "../data/decorationShape";

/**
 * 注册图案/标记类原生装饰形状的第三组：渐变块/角标/标记点/网格/斜线/点阵。
 *
 * 注册顺序与拆分前逐字保持一致（面板按注册表插入顺序展示），见 nativeShapes 的说明。
 */
export function registerNativePatternShapes(): void {
  componentRegistry.register({
    type: "decoration-gradient",
    name: i18n.t("editor:nativePatternShapes.name_渐变块_101"),
    icon: "gradient",
    description: i18n.t("editor:nativePatternShapes.description_渐变色块装饰_95"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 150 },
    defaultConfig: {
      gradientFrom: "#2196F3",
      gradientTo: "#FF9800",
      direction: "to-right",
      borderRadius: 0,
      stroke: "none",
      strokeWidth: 0,
      animated: false,
      speed: 3000,
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: true, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/GradientDecorationRenderer").then(m => ({ default: m.GradientDecorationRenderer }))),
    configSchema: [
      { key: "gradientFrom", label: i18n.t("editor:nativePatternShapes.label_起始色_1"), type: "color", group: i18n.t("editor:nativePatternShapes.group_颜色_59") },
      { key: "gradientTo", label: i18n.t("editor:nativePatternShapes.label_终止色_2"), type: "color", group: i18n.t("editor:nativePatternShapes.group_颜色_60") },
      { key: "direction", label: i18n.t("editor:nativePatternShapes.label_方向_3"), type: "select", options: [
        { label: i18n.t("editor:nativePatternShapes.label_从左到右_4"), value: "to-right" },
        { label: i18n.t("editor:nativePatternShapes.label_从右到左_5"), value: "to-left" },
        { label: i18n.t("editor:nativePatternShapes.label_从上到下_6"), value: "to-bottom" },
        { label: i18n.t("editor:nativePatternShapes.label_从下到上_7"), value: "to-top" },
        { label: i18n.t("editor:nativePatternShapes.label_左上到右下_8"), value: "to-right-bottom" },
        { label: i18n.t("editor:nativePatternShapes.label_径向_9"), value: "radial" },
      ], group: i18n.t("editor:nativePatternShapes.group_布局_61") },
      { key: "opacity", label: i18n.t("editor:nativePatternShapes.label_透明度_10"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativePatternShapes.group_样式_62"), max: 1 },
      { key: "borderRadius", label: i18n.t("editor:nativePatternShapes.label_圆角_11"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_样式_63") },
      { key: "stroke", label: i18n.t("editor:nativePatternShapes.label_边框色_12"), type: "color", group: i18n.t("editor:nativePatternShapes.group_边框_64") },
      { key: "strokeWidth", label: i18n.t("editor:nativePatternShapes.label_边框宽度_13"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_边框_65") },
      { key: "animated", label: i18n.t("editor:nativePatternShapes.label_渐变动画_14"), type: "toggle", group: i18n.t("editor:nativePatternShapes.group_动画_66") },
      /* 动画速度只在渐变动画开启时参与产物 */
      { key: "speed", label: i18n.t("editor:nativePatternShapes.label_动画速度_15"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_动画_67"),
        hidden: (c) => c.animated !== true },
    ],
  });

  componentRegistry.register({
    type: "decoration-corner",
    name: i18n.t("editor:nativePatternShapes.name_角标_102"),
    icon: "crop_free",
    description: i18n.t("editor:nativePatternShapes.description_四角装饰标记_96"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 150 },
    defaultConfig: {
      stroke: "#2196F3",
      size: 15,
      strokeWidth: 2,
      position: "all",
      style: "bracket",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: true, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/CornerDecorationRenderer").then(m => ({ default: m.CornerDecorationRenderer }))),
    configSchema: [
      { key: "stroke", label: i18n.t("editor:nativePatternShapes.label_颜色_16"), type: "color", group: i18n.t("editor:nativePatternShapes.group_样式_68") },
      { key: "strokeWidth", label: i18n.t("editor:nativePatternShapes.label_粗细_17"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_样式_69") },
      { key: "opacity", label: i18n.t("editor:nativePatternShapes.label_透明度_18"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativePatternShapes.group_样式_70"), max: 1 },
      { key: "style", label: i18n.t("editor:nativePatternShapes.label_样式_19"), type: "select", options: [
        { label: i18n.t("editor:nativePatternShapes.label_方括号_20"), value: "bracket" },
        { label: i18n.t("editor:nativePatternShapes.label_L形_21"), value: "l-shape" },
      ], group: i18n.t("editor:nativePatternShapes.group_布局_71") },
      { key: "size", label: i18n.t("editor:nativePatternShapes.label_角标长度_22"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_布局_72") },
      { key: "position", label: i18n.t("editor:nativePatternShapes.label_位置_23"), type: "select", options: [
        { label: i18n.t("editor:nativePatternShapes.label_四角_24"), value: "all" },
        { label: i18n.t("editor:nativePatternShapes.label_左上_25"), value: "top-left" },
        { label: i18n.t("editor:nativePatternShapes.label_右上_26"), value: "top-right" },
        { label: i18n.t("editor:nativePatternShapes.label_左下_27"), value: "bottom-left" },
        { label: i18n.t("editor:nativePatternShapes.label_右下_28"), value: "bottom-right" },
      ], group: i18n.t("editor:nativePatternShapes.group_布局_73") },
    ],
  });

  componentRegistry.register({
    type: "decoration-dot",
    name: i18n.t("editor:nativePatternShapes.name_标记点_103"),
    icon: "fiber_manual_record",
    description: i18n.t("editor:nativePatternShapes.description_装饰性标记点_支持多种形状_97"),
    category: "ccat_decoration",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 30, height: 30 },
    defaultConfig: {
      fill: "#2196F3",
      stroke: "transparent",
      strokeWidth: 0,
      shape: "circle",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/DotDecorationRenderer").then(m => ({ default: m.DotDecorationRenderer }))),
    configSchema: [
      { key: "shape", label: i18n.t("editor:nativePatternShapes.label_形状_29"), type: "select", options: [
        { label: i18n.t("editor:nativePatternShapes.label_圆形_30"), value: "circle" },
        { label: i18n.t("editor:nativePatternShapes.label_方形_31"), value: "square" },
        { label: i18n.t("editor:nativePatternShapes.label_三角形_32"), value: "triangle" },
        { label: i18n.t("editor:nativePatternShapes.label_菱形_33"), value: "diamond" },
        { label: i18n.t("editor:nativePatternShapes.label_十字_34"), value: "cross" },
        { label: i18n.t("editor:nativePatternShapes.label_星形_35"), value: "star" },
      ], group: i18n.t("editor:nativePatternShapes.group_样式_74") },
      { key: "fill", label: i18n.t("editor:nativePatternShapes.label_填充色_36"), type: "color", group: i18n.t("editor:nativePatternShapes.group_样式_75") },
      { key: "opacity", label: i18n.t("editor:nativePatternShapes.label_透明度_37"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativePatternShapes.group_样式_76"), max: 1 },
      { key: "stroke", label: i18n.t("editor:nativePatternShapes.label_边框色_38"), type: "color", group: i18n.t("editor:nativePatternShapes.group_边框_77") },
      { key: "strokeWidth", label: i18n.t("editor:nativePatternShapes.label_边框宽度_39"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_边框_78") },
    ],
  });

  componentRegistry.register({
    type: "decoration-grid",
    name: i18n.t("editor:nativePatternShapes.name_网格背景_104"),
    icon: "grid_on",
    description: i18n.t("editor:nativePatternShapes.description_网格图案背景_98"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 200 },
    defaultConfig: {
      stroke: "rgba(255,255,255,0.1)",
      strokeWidth: 1,
      spacing: 20,
      lineStyle: "solid",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/GridDecorationRenderer").then(m => ({ default: m.GridDecorationRenderer }))),
    configSchema: [
      { key: "stroke", label: i18n.t("editor:nativePatternShapes.label_网格色_40"), type: "color", group: i18n.t("editor:nativePatternShapes.group_样式_79") },
      { key: "strokeWidth", label: i18n.t("editor:nativePatternShapes.label_线宽_41"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_样式_80") },
      { key: "lineStyle", label: i18n.t("editor:nativePatternShapes.label_线条样式_42"), type: "select", options: DECOR_LINE_STYLE_OPTIONS, group: i18n.t("editor:nativePatternShapes.group_样式_81") },
      { key: "opacity", label: i18n.t("editor:nativePatternShapes.label_透明度_43"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativePatternShapes.group_样式_82"), max: 1 },
      { key: "spacing", label: i18n.t("editor:nativePatternShapes.label_间距_44"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_布局_83") },
    ],
  });

  componentRegistry.register({
    type: "decoration-diagonal",
    name: i18n.t("editor:nativePatternShapes.name_斜线背景_105"),
    icon: "line_style",
    description: i18n.t("editor:nativePatternShapes.description_斜线填充图案_99"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 200 },
    defaultConfig: {
      stroke: "rgba(255,255,255,0.1)",
      strokeWidth: 1,
      spacing: 10,
      angle: 45,
      lineStyle: "solid",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/DiagonalDecorationRenderer").then(m => ({ default: m.DiagonalDecorationRenderer }))),
    configSchema: [
      { key: "stroke", label: i18n.t("editor:nativePatternShapes.label_线条色_45"), type: "color", group: i18n.t("editor:nativePatternShapes.group_样式_84") },
      { key: "strokeWidth", label: i18n.t("editor:nativePatternShapes.label_线宽_46"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_样式_85") },
      { key: "lineStyle", label: i18n.t("editor:nativePatternShapes.label_线条样式_47"), type: "select", options: DECOR_LINE_STYLE_OPTIONS, group: i18n.t("editor:nativePatternShapes.group_样式_86") },
      { key: "opacity", label: i18n.t("editor:nativePatternShapes.label_透明度_48"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativePatternShapes.group_样式_87"), max: 1 },
      { key: "spacing", label: i18n.t("editor:nativePatternShapes.label_间距_49"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_布局_88") },
      { key: "angle", label: i18n.t("editor:nativePatternShapes.label_角度_50"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_布局_89") },
    ],
  });

  componentRegistry.register({
    type: "decoration-dots-pattern",
    name: i18n.t("editor:nativePatternShapes.name_点阵背景_106"),
    icon: "blur_on",
    description: i18n.t("editor:nativePatternShapes.description_点阵填充图案_100"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 200 },
    defaultConfig: {
      fill: "rgba(255,255,255,0.15)",
      dotSize: 2,
      spacing: 12,
      shape: "circle",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/DotsPatternDecorationRenderer").then(m => ({ default: m.DotsPatternDecorationRenderer }))),
    configSchema: [
      { key: "fill", label: i18n.t("editor:nativePatternShapes.label_点色_51"), type: "color", group: i18n.t("editor:nativePatternShapes.group_样式_90") },
      { key: "shape", label: i18n.t("editor:nativePatternShapes.label_形状_52"), type: "select", options: [
        { label: i18n.t("editor:nativePatternShapes.label_圆形_53"), value: "circle" },
        { label: i18n.t("editor:nativePatternShapes.label_方形_54"), value: "square" },
        { label: i18n.t("editor:nativePatternShapes.label_菱形_55"), value: "diamond" },
      ], group: i18n.t("editor:nativePatternShapes.group_样式_91") },
      { key: "opacity", label: i18n.t("editor:nativePatternShapes.label_透明度_56"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativePatternShapes.group_样式_92"), max: 1 },
      { key: "dotSize", label: i18n.t("editor:nativePatternShapes.label_点大小_57"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_布局_93") },
      { key: "spacing", label: i18n.t("editor:nativePatternShapes.label_间距_58"), type: "number", min: 0, group: i18n.t("editor:nativePatternShapes.group_布局_94") },
    ],
  });

  // ── Title Frame Components removed (industrial, not needed for website editor) ──
}