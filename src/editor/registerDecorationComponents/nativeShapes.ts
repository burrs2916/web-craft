import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { DECOR_BORDER_STYLE_OPTIONS, DECOR_LINE_STYLE_OPTIONS } from "../data/decorationShape";

/**
 * 注册原生装饰形状的第一组：矩形/圆形/线条/箭头/椭圆/三角/多边形/星形/圆环/菱形/十字。
 *
 * 注意：注册顺序与拆分前逐字保持一致 —— 组件面板按注册表的插入顺序展示装饰组件，
 * 因此本文件与 nativeLines / nativePatterns 的调用顺序即面板展示顺序，不可随意调整。
 */
export function registerNativeShapes(): void {
  componentRegistry.register({
    type: "decoration-rect",
    name: i18n.t("editor:nativeShapes.name_矩形_159"),
    icon: "crop_square",
    description: i18n.t("editor:nativeShapes.description_矩形装饰组件_148"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 150 },
    defaultConfig: {
      fill: "rgba(33, 150, 243, 0.3)",
      stroke: "#2196F3",
      strokeWidth: 2,
      borderRadius: 0,
      borderStyle: "solid",
      opacity: 1,
    },
    capabilities: {
      resizable: true,
      rotatable: true,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/RectDecorationRenderer").then(m => ({ default: m.RectDecorationRenderer }))),
    configSchema: [
      { key: "fill", label: i18n.t("editor:nativeShapes.label_填充色_1"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_83") },
      { key: "opacity", label: i18n.t("editor:nativeShapes.label_透明度_2"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeShapes.group_样式_84"), max: 1 },
      { key: "stroke", label: i18n.t("editor:nativeShapes.label_边框色_3"), type: "color", group: i18n.t("editor:nativeShapes.group_边框_85") },
      { key: "strokeWidth", label: i18n.t("editor:nativeShapes.label_边框宽度_4"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_边框_86") },
      { key: "borderStyle", label: i18n.t("editor:nativeShapes.label_边框样式_5"), type: "select", options: DECOR_BORDER_STYLE_OPTIONS, group: i18n.t("editor:nativeShapes.group_边框_87") },
      { key: "borderRadius", label: i18n.t("editor:nativeShapes.label_圆角_6"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_样式_88") },
    ],
  });

  componentRegistry.register({
    type: "decoration-circle",
    name: i18n.t("editor:nativeShapes.name_圆形_160"),
    icon: "circle",
    description: i18n.t("editor:nativeShapes.description_圆形装饰组件_149"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 150, height: 150 },
    defaultConfig: {
      fill: "rgba(33, 150, 243, 0.3)",
      stroke: "#2196F3",
      strokeWidth: 2,
      borderStyle: "solid",
      opacity: 1,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/CircleDecorationRenderer").then(m => ({ default: m.CircleDecorationRenderer }))),
    configSchema: [
      { key: "fill", label: i18n.t("editor:nativeShapes.label_填充色_7"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_89") },
      { key: "opacity", label: i18n.t("editor:nativeShapes.label_透明度_8"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeShapes.group_样式_90"), max: 1 },
      { key: "stroke", label: i18n.t("editor:nativeShapes.label_边框色_9"), type: "color", group: i18n.t("editor:nativeShapes.group_边框_91") },
      { key: "strokeWidth", label: i18n.t("editor:nativeShapes.label_边框宽度_10"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_边框_92") },
      { key: "borderStyle", label: i18n.t("editor:nativeShapes.label_边框样式_11"), type: "select", options: DECOR_BORDER_STYLE_OPTIONS, group: i18n.t("editor:nativeShapes.group_边框_93") },
    ],
  });

  componentRegistry.register({
    type: "decoration-line",
    name: i18n.t("editor:nativeShapes.name_线条_161"),
    icon: "horizontal_rule",
    description: i18n.t("editor:nativeShapes.description_线条装饰组件_150"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 20 },
    defaultConfig: {
      stroke: "#2196F3",
      strokeWidth: 3,
      lineStyle: "solid",
      direction: "horizontal",
      opacity: 1,
    },
    capabilities: {
      resizable: true,
      rotatable: true,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/LineDecorationRenderer").then(m => ({ default: m.LineDecorationRenderer }))),
    configSchema: [
      { key: "stroke", label: i18n.t("editor:nativeShapes.label_颜色_12"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_94") },
      { key: "strokeWidth", label: i18n.t("editor:nativeShapes.label_粗细_13"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_样式_95") },
      { key: "opacity", label: i18n.t("editor:nativeShapes.label_透明度_14"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeShapes.group_样式_96"), max: 1 },
      { key: "lineStyle", label: i18n.t("editor:nativeShapes.label_线型_15"), type: "select", options: DECOR_LINE_STYLE_OPTIONS, group: i18n.t("editor:nativeShapes.group_样式_97") },
      { key: "direction", label: i18n.t("editor:nativeShapes.label_方向_16"), type: "select", options: [
        { label: i18n.t("editor:nativeShapes.label_水平_17"), value: "horizontal" },
        { label: i18n.t("editor:nativeShapes.label_垂直_18"), value: "vertical" },
        { label: i18n.t("editor:nativeShapes.label_左上_右下_19"), value: "diagonal-tl-br" },
        { label: i18n.t("editor:nativeShapes.label_右上_左下_20"), value: "diagonal-tr-bl" },
      ], group: i18n.t("editor:nativeShapes.group_布局_98") },
    ],
  });

  componentRegistry.register({
    type: "decoration-arrow",
    name: i18n.t("editor:nativeShapes.name_箭头_162"),
    icon: "arrow_forward",
    description: i18n.t("editor:nativeShapes.description_箭头装饰组件_151"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 300, height: 60 },
    defaultConfig: {
      color1: "#FF7BAC",
      color2: "#FF99C3",
      strokeWidth: 1,
      direction: "right",
      arrowType: "double",
      arrowSize: 10,
      arrowShape: "diamond",
      arrowCount: 3,
      lineStyle: "solid",
      opacity: 1,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/ArrowDecorationRenderer").then(m => ({ default: m.ArrowDecorationRenderer }))),
    configSchema: [
      { key: "color1", label: i18n.t("editor:nativeShapes.label_主色_21"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_99") },
      /* 「副色」字段已摘除：decorationShape 的 arrow 分支从不消费 color2（诚实性扫描实证） */
      { key: "strokeWidth", label: i18n.t("editor:nativeShapes.label_粗细_22"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_样式_100") },
      { key: "opacity", label: i18n.t("editor:nativeShapes.label_透明度_23"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeShapes.group_样式_101"), max: 1 },
      { key: "lineStyle", label: i18n.t("editor:nativeShapes.label_线条样式_24"), type: "select", options: DECOR_LINE_STYLE_OPTIONS, group: i18n.t("editor:nativeShapes.group_样式_102") },
      { key: "direction", label: i18n.t("editor:nativeShapes.label_方向_25"), type: "select", options: [
        { label: i18n.t("editor:nativeShapes.label_向右_26"), value: "right" },
        { label: i18n.t("editor:nativeShapes.label_向左_27"), value: "left" },
        { label: i18n.t("editor:nativeShapes.label_向上_28"), value: "up" },
        { label: i18n.t("editor:nativeShapes.label_向下_29"), value: "down" },
      ], group: i18n.t("editor:nativeShapes.group_布局_103") },
      { key: "arrowShape", label: i18n.t("editor:nativeShapes.label_箭头形状_30"), type: "select", options: [
        { label: i18n.t("editor:nativeShapes.label_菱形双向_31"), value: "diamond" },
        { label: i18n.t("editor:nativeShapes.label_三角箭头_32"), value: "triangle" },
      ], group: i18n.t("editor:nativeShapes.group_样式_104") },
      { key: "arrowType", label: i18n.t("editor:nativeShapes.label_箭头类型_33"), type: "select", options: [
        { label: i18n.t("editor:nativeShapes.label_单向_34"), value: "single" },
        { label: i18n.t("editor:nativeShapes.label_双向_35"), value: "double" },
        { label: i18n.t("editor:nativeShapes.label_连续_36"), value: "chain" },
      ], group: i18n.t("editor:nativeShapes.group_样式_105") },
      { key: "arrowSize", label: i18n.t("editor:nativeShapes.label_箭头大小_37"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_样式_106") },
      /* 箭头数量只在「连续」类型下参与排布（单/双向恒为 1 个箭头） */
      { key: "arrowCount", label: i18n.t("editor:nativeShapes.label_箭头数量_38"), type: "number", min: 1, max: 10, group: i18n.t("editor:nativeShapes.group_布局_107"),
        hidden: (c) => c.arrowType !== "chain" },
    ],
  });

  componentRegistry.register({
    type: "decoration-ellipse",
    name: i18n.t("editor:nativeShapes.name_椭圆_163"),
    icon: "panorama_fish_eye",
    description: i18n.t("editor:nativeShapes.description_椭圆装饰组件_152"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 120 },
    defaultConfig: {
      fill: "rgba(33, 150, 243, 0.3)",
      stroke: "#2196F3",
      strokeWidth: 2,
      borderStyle: "solid",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: true, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/EllipseDecorationRenderer").then(m => ({ default: m.EllipseDecorationRenderer }))),
    configSchema: [
      { key: "fill", label: i18n.t("editor:nativeShapes.label_填充色_39"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_108") },
      { key: "opacity", label: i18n.t("editor:nativeShapes.label_透明度_40"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeShapes.group_样式_109"), max: 1 },
      { key: "stroke", label: i18n.t("editor:nativeShapes.label_边框色_41"), type: "color", group: i18n.t("editor:nativeShapes.group_边框_110") },
      { key: "strokeWidth", label: i18n.t("editor:nativeShapes.label_边框宽度_42"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_边框_111") },
      { key: "borderStyle", label: i18n.t("editor:nativeShapes.label_边框样式_43"), type: "select", options: DECOR_BORDER_STYLE_OPTIONS, group: i18n.t("editor:nativeShapes.group_边框_112") },
    ],
  });

  componentRegistry.register({
    type: "decoration-triangle",
    name: i18n.t("editor:nativeShapes.name_三角形_164"),
    icon: "change_history",
    description: i18n.t("editor:nativeShapes.description_三角形装饰组件_153"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 150, height: 130 },
    defaultConfig: {
      fill: "rgba(33, 150, 243, 0.3)",
      stroke: "#2196F3",
      strokeWidth: 2,
      direction: "up",
      borderStyle: "solid",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: true, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/TriangleDecorationRenderer").then(m => ({ default: m.TriangleDecorationRenderer }))),
    configSchema: [
      { key: "fill", label: i18n.t("editor:nativeShapes.label_填充色_44"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_113") },
      { key: "opacity", label: i18n.t("editor:nativeShapes.label_透明度_45"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeShapes.group_样式_114"), max: 1 },
      { key: "stroke", label: i18n.t("editor:nativeShapes.label_边框色_46"), type: "color", group: i18n.t("editor:nativeShapes.group_边框_115") },
      { key: "strokeWidth", label: i18n.t("editor:nativeShapes.label_边框宽度_47"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_边框_116") },
      { key: "borderStyle", label: i18n.t("editor:nativeShapes.label_边框样式_48"), type: "select", options: DECOR_BORDER_STYLE_OPTIONS, group: i18n.t("editor:nativeShapes.group_边框_117") },
      { key: "direction", label: i18n.t("editor:nativeShapes.label_方向_49"), type: "select", options: [
        { label: i18n.t("editor:nativeShapes.label_向上_50"), value: "up" },
        { label: i18n.t("editor:nativeShapes.label_向下_51"), value: "down" },
        { label: i18n.t("editor:nativeShapes.label_向左_52"), value: "left" },
        { label: i18n.t("editor:nativeShapes.label_向右_53"), value: "right" },
      ], group: i18n.t("editor:nativeShapes.group_布局_118") },
    ],
  });

  componentRegistry.register({
    type: "decoration-polygon",
    name: i18n.t("editor:nativeShapes.name_多边形_165"),
    icon: "hexagon",
    description: i18n.t("editor:nativeShapes.description_多边形装饰组件_154"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 150, height: 150 },
    defaultConfig: {
      fill: "rgba(33, 150, 243, 0.3)",
      stroke: "#2196F3",
      strokeWidth: 2,
      sides: 6,
      borderStyle: "solid",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: true, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/PolygonDecorationRenderer").then(m => ({ default: m.PolygonDecorationRenderer }))),
    configSchema: [
      { key: "fill", label: i18n.t("editor:nativeShapes.label_填充色_54"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_119") },
      { key: "opacity", label: i18n.t("editor:nativeShapes.label_透明度_55"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeShapes.group_样式_120"), max: 1 },
      { key: "stroke", label: i18n.t("editor:nativeShapes.label_边框色_56"), type: "color", group: i18n.t("editor:nativeShapes.group_边框_121") },
      { key: "strokeWidth", label: i18n.t("editor:nativeShapes.label_边框宽度_57"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_边框_122") },
      { key: "borderStyle", label: i18n.t("editor:nativeShapes.label_边框样式_58"), type: "select", options: DECOR_BORDER_STYLE_OPTIONS, group: i18n.t("editor:nativeShapes.group_边框_123") },
      { key: "sides", label: i18n.t("editor:nativeShapes.label_边数_59"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_布局_124") },
    ],
  });

  componentRegistry.register({
    type: "decoration-star",
    name: i18n.t("editor:nativeShapes.name_星形_166"),
    icon: "star",
    description: i18n.t("editor:nativeShapes.description_星形装饰组件_155"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 150, height: 150 },
    defaultConfig: {
      fill: "rgba(255, 193, 7, 0.4)",
      stroke: "#FFC107",
      strokeWidth: 2,
      points: 5,
      innerRatio: 0.4,
      borderStyle: "solid",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: true, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/StarDecorationRenderer").then(m => ({ default: m.StarDecorationRenderer }))),
    configSchema: [
      { key: "fill", label: i18n.t("editor:nativeShapes.label_填充色_60"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_125") },
      { key: "opacity", label: i18n.t("editor:nativeShapes.label_透明度_61"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeShapes.group_样式_126"), max: 1 },
      { key: "stroke", label: i18n.t("editor:nativeShapes.label_边框色_62"), type: "color", group: i18n.t("editor:nativeShapes.group_边框_127") },
      { key: "strokeWidth", label: i18n.t("editor:nativeShapes.label_边框宽度_63"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_边框_128") },
      { key: "borderStyle", label: i18n.t("editor:nativeShapes.label_边框样式_64"), type: "select", options: DECOR_BORDER_STYLE_OPTIONS, group: i18n.t("editor:nativeShapes.group_边框_129") },
      { key: "points", label: i18n.t("editor:nativeShapes.label_角数_65"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_布局_130") },
      { key: "innerRatio", label: i18n.t("editor:nativeShapes.label_内径比_66"), type: "slider", min: 0.1, max: 0.9, step: 0.05, group: i18n.t("editor:nativeShapes.group_布局_131") },
    ],
  });

  componentRegistry.register({
    type: "decoration-ring",
    name: i18n.t("editor:nativeShapes.name_圆环_167"),
    icon: "trip_origin",
    description: i18n.t("editor:nativeShapes.description_圆环装饰组件_156"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 120, height: 120 },
    defaultConfig: {
      stroke: "#2196F3",
      ringWidth: 6,
      strokeWidth: 0,
      borderStyle: "solid",
      fill: "none",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/RingDecorationRenderer").then(m => ({ default: m.RingDecorationRenderer }))),
    configSchema: [
      { key: "stroke", label: i18n.t("editor:nativeShapes.label_颜色_67"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_132") },
      { key: "ringWidth", label: i18n.t("editor:nativeShapes.label_环宽_68"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_样式_133") },
      /* 外环粗细：几何本来就消费它（`if (strokeWidth > 0)` 时在环外侧再画一圈半透明细边），
         但面板上没有入口 → 这个能力一直不可达。默认 0 = 与历史产物逐字一致。 */
      { key: "strokeWidth", label: i18n.t("editor:nativeShapes.label_外环粗细_69"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_样式_134"),
        help: i18n.t("editor:nativeShapes.help_大于_0_时在环外侧再描一圈半透明细_170") },
      { key: "fill", label: i18n.t("editor:nativeShapes.label_填充色_70"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_135") },
      { key: "opacity", label: i18n.t("editor:nativeShapes.label_透明度_71"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeShapes.group_样式_136"), max: 1 },
      /* 圆环的 `borderStyle` 只驱动"虚线节奏"，不控制有无描边（环本身就是描边，
         所以这里用不含「无边框」的那张表 —— 给它一个「无边框」选项就是假控件）。 */
      { key: "borderStyle", label: i18n.t("editor:nativeShapes.label_线型_72"), type: "select", options: DECOR_LINE_STYLE_OPTIONS, group: i18n.t("editor:nativeShapes.group_样式_137") },
    ],
  });

  componentRegistry.register({
    type: "decoration-diamond",
    name: i18n.t("editor:nativeShapes.name_菱形_168"),
    icon: "diamond",
    description: i18n.t("editor:nativeShapes.description_菱形装饰组件_157"),
    category: "ccat_decoration",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 150, height: 150 },
    defaultConfig: {
      fill: "rgba(33, 150, 243, 0.3)",
      stroke: "#2196F3",
      strokeWidth: 2,
      borderStyle: "solid",
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: true, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/DiamondDecorationRenderer").then(m => ({ default: m.DiamondDecorationRenderer }))),
    configSchema: [
      { key: "fill", label: i18n.t("editor:nativeShapes.label_填充色_73"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_138") },
      { key: "opacity", label: i18n.t("editor:nativeShapes.label_透明度_74"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeShapes.group_样式_139"), max: 1 },
      { key: "stroke", label: i18n.t("editor:nativeShapes.label_边框色_75"), type: "color", group: i18n.t("editor:nativeShapes.group_边框_140") },
      { key: "strokeWidth", label: i18n.t("editor:nativeShapes.label_边框宽度_76"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_边框_141") },
      { key: "borderStyle", label: i18n.t("editor:nativeShapes.label_边框样式_77"), type: "select", options: DECOR_BORDER_STYLE_OPTIONS, group: i18n.t("editor:nativeShapes.group_边框_142") },
    ],
  });

  componentRegistry.register({
    type: "decoration-cross",
    name: i18n.t("editor:nativeShapes.name_十字_169"),
    icon: "add",
    description: i18n.t("editor:nativeShapes.description_十字_加号装饰组件_158"),
    category: "ccat_decoration",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 100, height: 100 },
    defaultConfig: {
      fill: "#2196F3",
      stroke: "transparent",
      strokeWidth: 0,
      thickness: 10,
      opacity: 1,
    },
    capabilities: { resizable: true, rotatable: true, draggable: true, connectable: false, embeddable: false },
    renderer: lazy(() => import("../renderers/CrossDecorationRenderer").then(m => ({ default: m.CrossDecorationRenderer }))),
    configSchema: [
      { key: "fill", label: i18n.t("editor:nativeShapes.label_填充色_78"), type: "color", group: i18n.t("editor:nativeShapes.group_样式_143") },
      { key: "thickness", label: i18n.t("editor:nativeShapes.label_粗细_79"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_样式_144") },
      { key: "opacity", label: i18n.t("editor:nativeShapes.label_透明度_80"), type: "slider", min: 0, step: 0.1, group: i18n.t("editor:nativeShapes.group_样式_145"), max: 1 },
      { key: "stroke", label: i18n.t("editor:nativeShapes.label_边框色_81"), type: "color", group: i18n.t("editor:nativeShapes.group_边框_146") },
      { key: "strokeWidth", label: i18n.t("editor:nativeShapes.label_边框宽度_82"), type: "number", min: 0, group: i18n.t("editor:nativeShapes.group_边框_147") },
    ],
  });
}