import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";

export function registerColumns(): void {
  // ─── 分栏 ───
  componentRegistry.register({
    type: "columns",
    name: i18n.t("editor:columns.name_分栏_110"),
    icon: "view_column",
    description: i18n.t("editor:columns.description_水平分栏布局_每栏可独立设置宽度_比_109"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 480, height: 240 },
    minSize: { width: 60, height: 40 },
    defaultConfig: {
      // 基础
      count: 3,
      gap: 12,
      alignItems: "stretch",
      // 每栏配置（最多 6 栏）
      col1Type: "fr", col1Value: 1,
      col2Type: "fr", col2Value: 1,
      col3Type: "fr", col3Value: 1,
      col4Type: "fr", col4Value: 1,
      col5Type: "fr", col5Value: 1,
      col6Type: "fr", col6Value: 1,
      // 栏线
      showLines: true,
      lineColor: "rgba(255,255,255,0.12)",
      lineStyle: "dashed",
      lineWidth: 1,
      // 栏背景
      showCellBg: false,
      cellBg: "rgba(255,255,255,0.03)",
      // 背景
      backgroundEnabled: false,
      backgroundColor: "rgba(255,255,255,0.02)",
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
    renderer: lazy(() => import("../renderers/ColumnsRenderer").then(m => ({ default: m.ColumnsRenderer }))),
    configSchema: [
      // —— 基础 ——
      { key: "count", label: i18n.t("editor:columns.label_栏数_1"), type: "number", min: 1, max: 6, group: i18n.t("editor:columns.group_基础_71") },
      { key: "gap", label: i18n.t("editor:columns.label_栏间距_2"), type: "number", min: 0, max: 100, group: i18n.t("editor:columns.group_基础_72") },
      { key: "alignItems", label: i18n.t("editor:columns.label_垂直对齐_3"), type: "select", options: [
        { label: i18n.t("editor:columns.label_拉伸_4"), value: "stretch" },
        { label: i18n.t("editor:columns.label_顶部_5"), value: "flex-start" },
        { label: i18n.t("editor:columns.label_居中_6"), value: "center" },
        { label: i18n.t("editor:columns.label_底部_7"), value: "flex-end" },
      ], group: i18n.t("editor:columns.group_基础_73") },
      // —— 第 1 栏 ——
      { key: "col1Type", label: i18n.t("editor:columns.label_第_1_栏_8"), type: "select", options: [
        { label: i18n.t("editor:columns.label_比例_fr_9"), value: "fr" },
        { label: i18n.t("editor:columns.label_固定像素_px_10"), value: "px" },
        { label: i18n.t("editor:columns.label_内容自适应_11"), value: "auto" },
      ], group: i18n.t("editor:columns.group_栏宽设置_74") },
      { key: "col1Value", label: i18n.t("editor:columns.label_第_1_栏数值_12"), type: "number", min: 1, max: 2000, step: 1,
        group: i18n.t("editor:columns.group_栏宽设置_75"), hidden: (c) => c.col1Type === "auto" || (c.count as number) < 1 },
      // —— 第 2 栏 ——
      { key: "col2Type", label: i18n.t("editor:columns.label_第_2_栏_13"), type: "select", options: [
        { label: i18n.t("editor:columns.label_比例_fr_14"), value: "fr" },
        { label: i18n.t("editor:columns.label_固定像素_px_15"), value: "px" },
        { label: i18n.t("editor:columns.label_内容自适应_16"), value: "auto" },
      ], group: i18n.t("editor:columns.group_栏宽设置_76"), hidden: (c) => (c.count as number) < 2 },
      { key: "col2Value", label: i18n.t("editor:columns.label_第_2_栏数值_17"), type: "number", min: 1, max: 2000, step: 1,
        group: i18n.t("editor:columns.group_栏宽设置_77"), hidden: (c) => c.col2Type === "auto" || (c.count as number) < 2 },
      // —— 第 3 栏 ——
      { key: "col3Type", label: i18n.t("editor:columns.label_第_3_栏_18"), type: "select", options: [
        { label: i18n.t("editor:columns.label_比例_fr_19"), value: "fr" },
        { label: i18n.t("editor:columns.label_固定像素_px_20"), value: "px" },
        { label: i18n.t("editor:columns.label_内容自适应_21"), value: "auto" },
      ], group: i18n.t("editor:columns.group_栏宽设置_78"), hidden: (c) => (c.count as number) < 3 },
      { key: "col3Value", label: i18n.t("editor:columns.label_第_3_栏数值_22"), type: "number", min: 1, max: 2000, step: 1,
        group: i18n.t("editor:columns.group_栏宽设置_79"), hidden: (c) => c.col3Type === "auto" || (c.count as number) < 3 },
      // —— 第 4 栏 ——
      { key: "col4Type", label: i18n.t("editor:columns.label_第_4_栏_23"), type: "select", options: [
        { label: i18n.t("editor:columns.label_比例_fr_24"), value: "fr" },
        { label: i18n.t("editor:columns.label_固定像素_px_25"), value: "px" },
        { label: i18n.t("editor:columns.label_内容自适应_26"), value: "auto" },
      ], group: i18n.t("editor:columns.group_栏宽设置_80"), hidden: (c) => (c.count as number) < 4 },
      { key: "col4Value", label: i18n.t("editor:columns.label_第_4_栏数值_27"), type: "number", min: 1, max: 2000, step: 1,
        group: i18n.t("editor:columns.group_栏宽设置_81"), hidden: (c) => c.col4Type === "auto" || (c.count as number) < 4 },
      // —— 第 5 栏 ——
      { key: "col5Type", label: i18n.t("editor:columns.label_第_5_栏_28"), type: "select", options: [
        { label: i18n.t("editor:columns.label_比例_fr_29"), value: "fr" },
        { label: i18n.t("editor:columns.label_固定像素_px_30"), value: "px" },
        { label: i18n.t("editor:columns.label_内容自适应_31"), value: "auto" },
      ], group: i18n.t("editor:columns.group_栏宽设置_82"), hidden: (c) => (c.count as number) < 5 },
      { key: "col5Value", label: i18n.t("editor:columns.label_第_5_栏数值_32"), type: "number", min: 1, max: 2000, step: 1,
        group: i18n.t("editor:columns.group_栏宽设置_83"), hidden: (c) => c.col5Type === "auto" || (c.count as number) < 5 },
      // —— 第 6 栏 ——
      { key: "col6Type", label: i18n.t("editor:columns.label_第_6_栏_33"), type: "select", options: [
        { label: i18n.t("editor:columns.label_比例_fr_34"), value: "fr" },
        { label: i18n.t("editor:columns.label_固定像素_px_35"), value: "px" },
        { label: i18n.t("editor:columns.label_内容自适应_36"), value: "auto" },
      ], group: i18n.t("editor:columns.group_栏宽设置_84"), hidden: (c) => (c.count as number) < 6 },
      { key: "col6Value", label: i18n.t("editor:columns.label_第_6_栏数值_37"), type: "number", min: 1, max: 2000, step: 1,
        group: i18n.t("editor:columns.group_栏宽设置_85"), hidden: (c) => c.col6Type === "auto" || (c.count as number) < 6 },
      // —— 栏线 ——
      { key: "showLines", label: i18n.t("editor:columns.label_显示栏线_38"), type: "toggle", group: i18n.t("editor:columns.group_栏线_86") },
      { key: "lineColor", label: i18n.t("editor:columns.label_栏线颜色_39"), type: "color", group: i18n.t("editor:columns.group_栏线_87"), hidden: (c) => !c.showLines },
      { key: "lineStyle", label: i18n.t("editor:columns.label_栏线样式_40"), type: "select", options: [
        { label: i18n.t("editor:columns.label_实线_41"), value: "solid" },
        { label: i18n.t("editor:columns.label_虚线_42"), value: "dashed" },
        { label: i18n.t("editor:columns.label_点线_43"), value: "dotted" },
      ], group: i18n.t("editor:columns.group_栏线_88"), hidden: (c) => !c.showLines },
      { key: "lineWidth", label: i18n.t("editor:columns.label_栏线粗细_44"), type: "number", min: 1, max: 10, group: i18n.t("editor:columns.group_栏线_89"), hidden: (c) => !c.showLines },
      // —— 外观 ——
      { key: "showCellBg", label: i18n.t("editor:columns.label_栏背景_45"), type: "toggle", group: i18n.t("editor:columns.group_外观_90") },
      { key: "cellBg", label: i18n.t("editor:columns.label_栏背景色_46"), type: "color", group: i18n.t("editor:columns.group_外观_91"), hidden: (c) => !c.showCellBg },
      { key: "borderRadius", label: i18n.t("editor:columns.label_圆角_47"), type: "number", min: 0, max: 50, group: i18n.t("editor:columns.group_外观_92") },
      { key: "paddingX", label: i18n.t("editor:columns.label_水平内边距_48"), type: "number", min: 0, max: 200, group: i18n.t("editor:columns.group_外观_93") },
      { key: "paddingY", label: i18n.t("editor:columns.label_垂直内边距_49"), type: "number", min: 0, max: 200, group: i18n.t("editor:columns.group_外观_94") },
      { key: "overflow", label: i18n.t("editor:columns.label_内容溢出_50"), type: "select", options: [
        { label: i18n.t("editor:columns.label_隐藏_51"), value: "hidden" },
        { label: i18n.t("editor:columns.label_滚动_52"), value: "scroll" },
        { label: i18n.t("editor:columns.label_自动_53"), value: "auto" },
        { label: i18n.t("editor:columns.label_显示_54"), value: "visible" },
      ], group: i18n.t("editor:columns.group_外观_95") },
      // —— 背景 ——
      { key: "backgroundEnabled", label: i18n.t("editor:columns.label_背景_55"), type: "toggle", group: i18n.t("editor:columns.group_背景_96") },
      { key: "backgroundColor", label: i18n.t("editor:columns.label_背景色_56"), type: "color", group: i18n.t("editor:columns.group_背景_97"), hidden: (c) => !c.backgroundEnabled },
      { key: "backgroundOpacity", label: i18n.t("editor:columns.label_背景透明度_57"), type: "slider", min: 0, max: 100, step: 5, group: i18n.t("editor:columns.group_背景_98"), hidden: (c) => !c.backgroundEnabled },
      // —— 边框 ——
      { key: "borderEnabled", label: i18n.t("editor:columns.label_边框_58"), type: "toggle", group: i18n.t("editor:columns.group_边框_99") },
      { key: "borderColor", label: i18n.t("editor:columns.label_边框颜色_59"), type: "color", group: i18n.t("editor:columns.group_边框_100"), hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:columns.label_边框宽度_60"), type: "number", min: 0, max: 20, group: i18n.t("editor:columns.group_边框_101"), hidden: (c) => !c.borderEnabled },
      { key: "borderStyle", label: i18n.t("editor:columns.label_边框样式_61"), type: "select", options: [
        { label: i18n.t("editor:columns.label_实线_62"), value: "solid" },
        { label: i18n.t("editor:columns.label_虚线_63"), value: "dashed" },
        { label: i18n.t("editor:columns.label_点线_64"), value: "dotted" },
      ], group: i18n.t("editor:columns.group_边框_102"), hidden: (c) => !c.borderEnabled },
      // —— 阴影 ——
      { key: "shadowEnabled", label: i18n.t("editor:columns.label_阴影_65"), type: "toggle", group: i18n.t("editor:columns.group_阴影_103") },
      { key: "shadowOffsetX", label: i18n.t("editor:columns.label_水平偏移_66"), type: "number", min: -60, max: 60, group: i18n.t("editor:columns.group_阴影_104"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowOffsetY", label: i18n.t("editor:columns.label_垂直偏移_67"), type: "number", min: -60, max: 60, group: i18n.t("editor:columns.group_阴影_105"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowBlur", label: i18n.t("editor:columns.label_模糊半径_68"), type: "number", min: 0, max: 60, group: i18n.t("editor:columns.group_阴影_106"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowSpread", label: i18n.t("editor:columns.label_扩散范围_69"), type: "number", min: -60, max: 60, group: i18n.t("editor:columns.group_阴影_107"), hidden: (c) => !c.shadowEnabled },
      { key: "shadowColor", label: i18n.t("editor:columns.label_阴影颜色_70"), type: "color", group: i18n.t("editor:columns.group_阴影_108"), hidden: (c) => !c.shadowEnabled },
    ],
  });
}
