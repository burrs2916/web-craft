import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";

export function registerGrid(): void {
  // ─── 栅格 ───
  componentRegistry.register({
    type: "grid",
    name: i18n.t("editor:grid.name_栅格_111"),
    icon: "grid_view",
    description: i18n.t("editor:grid.description_CSS_Grid_栅格布局_支持多列_110"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 480, height: 320 },
    minSize: { width: 60, height: 60 },
    defaultConfig: {
      // 列
      columnMode: "equal",
      columns: 3,
      columnWidth: 120,
      columnMinWidth: 100,
      // 行
      rowMode: "equal",
      rows: 2,
      rowHeight: 80,
      // 间距
      columnGap: 8,
      rowGap: 8,
      // 对齐
      justifyItems: "stretch",
      alignItems: "stretch",
      justifyContent: "start",
      alignContent: "start",
      // 网格线
      showLines: true,
      lineColor: "rgba(255,255,255,0.15)",
      lineStyle: "dashed",
      lineWidth: 1,
      // 单元格背景
      showCellBg: false,
      cellBg: "rgba(255,255,255,0.02)",
      // 背景
      backgroundEnabled: false,
      backgroundColor: "rgba(255,255,255,0.03)",
      backgroundOpacity: 100,
      // 边框
      borderEnabled: false,
      borderColor: "rgba(255,255,255,0.1)",
      borderWidth: 1,
      borderStyle: "solid",
      // 外观
      borderRadius: 0,
      paddingX: 0,
      paddingY: 0,
      // 阴影
      shadowEnabled: false,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      shadowBlur: 12,
      shadowSpread: 0,
      shadowColor: "rgba(0,0,0,0.3)",
      // 溢出
      overflow: "hidden",
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: true,
    },
    renderer: lazy(() => import("../renderers/GridRenderer").then(m => ({ default: m.GridRenderer }))),
    configSchema: [
      // —— 列 ——
      { key: "columnMode", label: i18n.t("editor:grid.label_列模式_1"), type: "select", options: [
        { label: i18n.t("editor:grid.label_等分_2"), value: "equal" },
        { label: i18n.t("editor:grid.label_固定宽度_3"), value: "fixed" },
        { label: i18n.t("editor:grid.label_自适应填充_4"), value: "auto-fill" },
        { label: i18n.t("editor:grid.label_自适应拟合_5"), value: "auto-fit" },
      ], group: i18n.t("editor:grid.group_列_74") },
      { key: "columns", label: i18n.t("editor:grid.label_列数_6"), type: "number", min: 1, max: 12, group: i18n.t("editor:grid.group_列_75"),
        hidden: (c) => c.columnMode === "auto-fill" || c.columnMode === "auto-fit" },
      { key: "columnWidth", label: i18n.t("editor:grid.label_列宽_px_7"), type: "number", min: 20, max: 1000, group: i18n.t("editor:grid.group_列_76"),
        hidden: (c) => c.columnMode !== "fixed" },
      { key: "columnMinWidth", label: i18n.t("editor:grid.label_最小列宽_px_8"), type: "number", min: 20, max: 1000, group: i18n.t("editor:grid.group_列_77"),
        hidden: (c) => c.columnMode !== "auto-fill" && c.columnMode !== "auto-fit" },
      // —— 行 ——
      { key: "rowMode", label: i18n.t("editor:grid.label_行模式_9"), type: "select", options: [
        { label: i18n.t("editor:grid.label_等分_10"), value: "equal" },
        { label: i18n.t("editor:grid.label_固定高度_11"), value: "fixed" },
        { label: i18n.t("editor:grid.label_内容自适应_12"), value: "auto" },
      ], group: i18n.t("editor:grid.group_行_78") },
      { key: "rows", label: i18n.t("editor:grid.label_行数_13"), type: "number", min: 1, max: 12, group: i18n.t("editor:grid.group_行_79"),
        hidden: (c) => c.rowMode === "auto" },
      { key: "rowHeight", label: i18n.t("editor:grid.label_行高_px_14"), type: "number", min: 20, max: 1000, group: i18n.t("editor:grid.group_行_80"),
        hidden: (c) => c.rowMode !== "fixed" },
      // —— 间距 ——
      { key: "columnGap", label: i18n.t("editor:grid.label_列间距_15"), type: "number", min: 0, max: 100, group: i18n.t("editor:grid.group_间距_81") },
      { key: "rowGap", label: i18n.t("editor:grid.label_行间距_16"), type: "number", min: 0, max: 100, group: i18n.t("editor:grid.group_间距_82") },
      // —— 对齐 ——
      { key: "justifyItems", label: i18n.t("editor:grid.label_单元格水平对齐_17"), type: "select", options: [
        { label: i18n.t("editor:grid.label_拉伸_18"), value: "stretch" },
        { label: i18n.t("editor:grid.label_起始_19"), value: "start" },
        { label: i18n.t("editor:grid.label_居中_20"), value: "center" },
        { label: i18n.t("editor:grid.label_结束_21"), value: "end" },
      ], group: i18n.t("editor:grid.group_对齐_83") },
      { key: "alignItems", label: i18n.t("editor:grid.label_单元格垂直对齐_22"), type: "select", options: [
        { label: i18n.t("editor:grid.label_拉伸_23"), value: "stretch" },
        { label: i18n.t("editor:grid.label_起始_24"), value: "start" },
        { label: i18n.t("editor:grid.label_居中_25"), value: "center" },
        { label: i18n.t("editor:grid.label_结束_26"), value: "end" },
      ], group: i18n.t("editor:grid.group_对齐_84") },
      { key: "justifyContent", label: i18n.t("editor:grid.label_整体水平对齐_27"), type: "select", options: [
        { label: i18n.t("editor:grid.label_起始_28"), value: "start" },
        { label: i18n.t("editor:grid.label_居中_29"), value: "center" },
        { label: i18n.t("editor:grid.label_结束_30"), value: "end" },
        { label: i18n.t("editor:grid.label_两端对齐_31"), value: "space-between" },
        { label: i18n.t("editor:grid.label_均匀分布_32"), value: "space-around" },
        { label: i18n.t("editor:grid.label_均等分布_33"), value: "space-evenly" },
      ], group: i18n.t("editor:grid.group_对齐_85") },
      { key: "alignContent", label: i18n.t("editor:grid.label_整体垂直对齐_34"), type: "select", options: [
        { label: i18n.t("editor:grid.label_起始_35"), value: "start" },
        { label: i18n.t("editor:grid.label_居中_36"), value: "center" },
        { label: i18n.t("editor:grid.label_结束_37"), value: "end" },
        { label: i18n.t("editor:grid.label_两端对齐_38"), value: "space-between" },
        { label: i18n.t("editor:grid.label_均匀分布_39"), value: "space-around" },
        { label: i18n.t("editor:grid.label_均等分布_40"), value: "space-evenly" },
      ], group: i18n.t("editor:grid.group_对齐_86") },
      // —— 网格线 ——
      { key: "showLines", label: i18n.t("editor:grid.label_显示网格线_41"), type: "toggle", group: i18n.t("editor:grid.group_网格线_87") },
      { key: "lineColor", label: i18n.t("editor:grid.label_线条颜色_42"), type: "color", group: i18n.t("editor:grid.group_网格线_88"), hidden: (c) => !c.showLines },
      { key: "lineStyle", label: i18n.t("editor:grid.label_线条样式_43"), type: "select", options: [
        { label: i18n.t("editor:grid.label_实线_44"), value: "solid" },
        { label: i18n.t("editor:grid.label_虚线_45"), value: "dashed" },
        { label: i18n.t("editor:grid.label_点线_46"), value: "dotted" },
      ], group: i18n.t("editor:grid.group_网格线_89"), hidden: (c) => !c.showLines },
      { key: "lineWidth", label: i18n.t("editor:grid.label_线条粗细_47"), type: "number", min: 1, max: 10, group: i18n.t("editor:grid.group_网格线_90"), hidden: (c) => !c.showLines },
      // —— 外观 ——
      { key: "showCellBg", label: i18n.t("editor:grid.label_单元格背景_48"), type: "toggle", group: i18n.t("editor:grid.group_外观_91") },
      { key: "cellBg", label: i18n.t("editor:grid.label_单元格背景色_49"), type: "color", group: i18n.t("editor:grid.group_外观_92"), hidden: (c) => !c.showCellBg },
      { key: "borderRadius", label: i18n.t("editor:grid.label_圆角_50"), type: "number", min: 0, max: 50, group: i18n.t("editor:grid.group_外观_93") },
      { key: "paddingX", label: i18n.t("editor:grid.label_水平内边距_51"), type: "number", min: 0, max: 200, group: i18n.t("editor:grid.group_外观_94") },
      { key: "paddingY", label: i18n.t("editor:grid.label_垂直内边距_52"), type: "number", min: 0, max: 200, group: i18n.t("editor:grid.group_外观_95") },
      { key: "overflow", label: i18n.t("editor:grid.label_内容溢出_53"), type: "select", options: [
        { label: i18n.t("editor:grid.label_隐藏_54"), value: "hidden" },
        { label: i18n.t("editor:grid.label_滚动_55"), value: "scroll" },
        { label: i18n.t("editor:grid.label_自动_56"), value: "auto" },
        { label: i18n.t("editor:grid.label_显示_57"), value: "visible" },
      ], group: i18n.t("editor:grid.group_外观_96") },
      // —— 背景 ——
      { key: "backgroundEnabled", label: i18n.t("editor:grid.label_背景_58"), type: "toggle", group: i18n.t("editor:grid.group_背景_97") },
      { key: "backgroundColor", label: i18n.t("editor:grid.label_背景色_59"), type: "color", group: i18n.t("editor:grid.group_背景_98"), hidden: (c) => !c.backgroundEnabled },
      { key: "backgroundOpacity", label: i18n.t("editor:grid.label_背景透明度_60"), type: "slider", min: 0, max: 100, step: 5, group: i18n.t("editor:grid.group_背景_99"), hidden: (c) => !c.backgroundEnabled },
      // —— 边框 ——
      { key: "borderEnabled", label: i18n.t("editor:grid.label_边框_61"), type: "toggle", group: i18n.t("editor:grid.group_边框_100") },
      { key: "borderColor", label: i18n.t("editor:grid.label_边框颜色_62"), type: "color", group: i18n.t("editor:grid.group_边框_101"), hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:grid.label_边框宽度_63"), type: "number", min: 0, max: 20, group: i18n.t("editor:grid.group_边框_102"), hidden: (c) => !c.borderEnabled },
      { key: "borderStyle", label: i18n.t("editor:grid.label_边框样式_64"), type: "select", options: [
        { label: i18n.t("editor:grid.label_实线_65"), value: "solid" },
        { label: i18n.t("editor:grid.label_虚线_66"), value: "dashed" },
        { label: i18n.t("editor:grid.label_点线_67"), value: "dotted" },
      ], group: i18n.t("editor:grid.group_边框_103"), hidden: (c) => !c.borderEnabled },
      // —— 阴影 ——
      { key: "shadowEnabled", label: i18n.t("editor:grid.label_阴影_68"), type: "toggle", group: i18n.t("editor:grid.group_阴影_104") },
      { key: "shadowOffsetX", label: i18n.t("editor:grid.label_水平偏移_69"), type: "number", min: -60, max: 60, group: i18n.t("editor:grid.group_阴影_105"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowOffsetY", label: i18n.t("editor:grid.label_垂直偏移_70"), type: "number", min: -60, max: 60, group: i18n.t("editor:grid.group_阴影_106"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowBlur", label: i18n.t("editor:grid.label_模糊半径_71"), type: "number", min: 0, max: 60, group: i18n.t("editor:grid.group_阴影_107"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowSpread", label: i18n.t("editor:grid.label_扩散范围_72"), type: "number", min: -60, max: 60, group: i18n.t("editor:grid.group_阴影_108"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowColor", label: i18n.t("editor:grid.label_阴影颜色_73"), type: "color", group: i18n.t("editor:grid.group_阴影_109"), hidden: (c) => !c.shadowEnabled },
    ],
  });
}
