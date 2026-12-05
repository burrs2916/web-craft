import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFields } from "../dataSourceFields";
import { chartLabelFields, CHART_LABEL_CONTENTS, CHART_LABEL_POSITIONS } from "./chartCommonFields";
import { PIE_ITEM_COLORS, FALLBACK_PALETTE } from "./chartPalettes";

export function registerPieScatterRadarCharts(): void {
  // ─── 饼图 ───
  componentRegistry.register({
    type: "echart-pie",
    name: i18n.t("editor:pieScatterRadarCharts.name_饼图_347"),
    icon: "pie_chart",
    description: i18n.t("editor:pieScatterRadarCharts.description_ECharts_饼图_支持南丁格尔玫_344"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 350, height: 300 },
    // 2026-10-29 按柱状图规格全量化：默认值必须与两端真实渲染兜底一致（否则新实例视觉漂移）。
    // 历史 radius/center/data 三键从默认值退役，改由拆分后的可编辑键承接，等价换算：
    //   radius ["35%","65%"] → radiusOuter 65 / radiusInner 35；center ["50%","50%"] → centerX/centerY；
    //   data [{name,value}] → categories + values（渲染层合成同一条数据）。
    // 老实例仍带旧键 → 渲染层「旧键优先」，逐字节零变化。
    defaultConfig: {
      theme: "dark",
      categories: ["A", "B", "C", "D", "E"],
      values: [1048, 735, 580, 484, 300],
      roseType: false,
      radiusInner: 35,
      radiusOuter: 65,
      centerX: 50,
      centerY: 50,
      showLabel: true,
      labelPosition: "outside",
      borderRadius: 6,
      borderWidth: 2,
      // 图例/提示/动画默认开 = 既有渲染行为（饼图图例缺省落底部居中，与柱状图不同，见 legendPosition）
      showLegend: true,
      legendPosition: "bottom-center",
      showTooltip: true,
      showAnimation: true,
      titlePosition: "top-center",
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/PieChartRenderer").then(m => ({ default: m.PieChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:pieScatterRadarCharts.name_点击_348") }],
    actions: [{ id: "updateData", name: i18n.t("editor:pieScatterRadarCharts.name_更新数据_349") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      {
        key: "chartApiMapper",
        label: i18n.t("editor:pieScatterRadarCharts.label_接口数据映射_1"),
        type: "chart-api-mapper",
        group: i18n.t("editor:pieScatterRadarCharts.group_数据源_217"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: i18n.t("editor:pieScatterRadarCharts.help_把后端任意返回的_JSON_对应到图_356"),
      },
      // ─── 数据：名称 + 数值（饼图每一项 = 一个扇区）。可视化成对编辑，无需手写 JSON ───
      { key: "pieData", label: i18n.t("editor:pieScatterRadarCharts.label_扇区数据_2"), type: "category-values", group: i18n.t("editor:pieScatterRadarCharts.group_数据_218"), hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values", colors: "itemColors" }, labelsLabel: i18n.t("editor:pieScatterRadarCharts.labelsLabel_名称_370"), valuesLabel: i18n.t("editor:pieScatterRadarCharts.valuesLabel_数值_373"), colorGlobalKey: "pieColor", colorFallbacks: PIE_ITEM_COLORS },
      // ─── 形态：饼图专属几何（对应 ECharts 原生 knob，全部缺省 = 原行为）───
      // roseType「关闭」的值必须是布尔 false（不能是字符串 "false"）：见 auth-tri-state 契约测试
      { key: "roseType", label: i18n.t("editor:pieScatterRadarCharts.label_玫瑰图_3"), type: "select", options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_关闭_4"), value: false }, { label: i18n.t("editor:pieScatterRadarCharts.label_半径_差异小时更直观_5"), value: "radius" }, { label: i18n.t("editor:pieScatterRadarCharts.label_面积_6"), value: "area" }], group: i18n.t("editor:pieScatterRadarCharts.group_形态_219") },
      { key: "radiusInner", label: i18n.t("editor:pieScatterRadarCharts.label_内半径_7"), type: "number", min: 0, max: 100, group: i18n.t("editor:pieScatterRadarCharts.group_形态_220"), help: i18n.t("editor:pieScatterRadarCharts.help_0_实心饼_0_环形图_357") },
      { key: "radiusOuter", label: i18n.t("editor:pieScatterRadarCharts.label_外半径_8"), type: "number", min: 1, max: 100, group: i18n.t("editor:pieScatterRadarCharts.group_形态_221") },
      { key: "centerX", label: i18n.t("editor:pieScatterRadarCharts.label_圆心横向_9"), type: "number", min: 0, max: 100, group: i18n.t("editor:pieScatterRadarCharts.group_形态_222") },
      { key: "centerY", label: i18n.t("editor:pieScatterRadarCharts.label_圆心纵向_10"), type: "number", min: 0, max: 100, group: i18n.t("editor:pieScatterRadarCharts.group_形态_223") },
      { key: "startAngle", label: i18n.t("editor:pieScatterRadarCharts.label_起始角度_11"), type: "number", min: 0, max: 360, group: i18n.t("editor:pieScatterRadarCharts.group_形态_224"), help: i18n.t("editor:pieScatterRadarCharts.help_第一块扇区的起始角_默认_90_正上_358") },
      { key: "minAngle", label: i18n.t("editor:pieScatterRadarCharts.label_最小扇区角度_12"), type: "number", min: 0, max: 90, group: i18n.t("editor:pieScatterRadarCharts.group_形态_225"), help: i18n.t("editor:pieScatterRadarCharts.help_数值很小的项也不会被压成看不见的一条_359") },
      { key: "padAngle", label: i18n.t("editor:pieScatterRadarCharts.label_扇区间隙角度_13"), type: "number", min: 0, max: 30, group: i18n.t("editor:pieScatterRadarCharts.group_形态_226") },
      { key: "selectedMode", label: i18n.t("editor:pieScatterRadarCharts.label_点击分离扇区_14"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_形态_227") },
      { key: "selectedOffset", label: i18n.t("editor:pieScatterRadarCharts.label_分离距离_px_15"), type: "number", min: 0, max: 60, group: i18n.t("editor:pieScatterRadarCharts.group_形态_228"), hidden: (c) => c.selectedMode !== true },
      // ─── 视觉样式：扇区外观 ───
      { key: "pieColor", label: i18n.t("editor:pieScatterRadarCharts.label_统一扇区颜色_16"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_229"), help: i18n.t("editor:pieScatterRadarCharts.help_给所有扇区上同一个颜色_留色_按工业_360") },
      { key: "borderRadius", label: i18n.t("editor:pieScatterRadarCharts.label_扇区圆角_17"), type: "number", min: 0, group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_230") },
      { key: "borderWidth", label: i18n.t("editor:pieScatterRadarCharts.label_扇区描边宽度_18"), type: "number", min: 0, max: 20, group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_231") },
      { key: "borderColor", label: i18n.t("editor:pieScatterRadarCharts.label_扇区描边颜色_19"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_232") },
      { key: "shadowBlur", label: i18n.t("editor:pieScatterRadarCharts.label_扇区阴影模糊_20"), type: "number", min: 0, max: 40, group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_233"), help: i18n.t("editor:pieScatterRadarCharts.help_0_无阴影_留空_暗色_10_亮色_361") },
      { key: "shadowColor", label: i18n.t("editor:pieScatterRadarCharts.label_扇区阴影颜色_21"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_234"), hidden: (c) => c.shadowBlur == null || c.shadowBlur === "" },
      // ─── 视觉样式：标签 ───
      { key: "showLabel", label: i18n.t("editor:pieScatterRadarCharts.label_显示标签_22"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_235") },
      { key: "labelPosition", label: i18n.t("editor:pieScatterRadarCharts.label_标签位置_23"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_236"), hidden: (c) => c.showLabel === false,
        options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_外部_24"), value: "outside" }, { label: i18n.t("editor:pieScatterRadarCharts.label_内部_25"), value: "inside" }, { label: i18n.t("editor:pieScatterRadarCharts.label_居中_26"), value: "center" }] },
      { key: "labelFormatter", label: i18n.t("editor:pieScatterRadarCharts.label_标签内容_27"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_237"), hidden: (c) => c.showLabel === false,
        options: [
          { label: i18n.t("editor:pieScatterRadarCharts.label_默认_名称_百分比_28"), value: "" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_仅名称_29"), value: "name" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_名称_百分比_30"), value: "name_percent" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_名称_数值_31"), value: "name_value" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_名称_数值_百分比_32"), value: "name_value_percent" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_仅数值_33"), value: "value" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_仅百分比_34"), value: "percent" },
        ] },
      { key: "labelColor", label: i18n.t("editor:pieScatterRadarCharts.label_标签颜色_35"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_238"), hidden: (c) => c.showLabel === false },
      { key: "labelFontSize", label: i18n.t("editor:pieScatterRadarCharts.label_标签字号_36"), type: "number", min: 8, max: 40, group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_239"), hidden: (c) => c.showLabel === false },
      { key: "showLabelLine", label: i18n.t("editor:pieScatterRadarCharts.label_显示标签引导线_37"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_240"), hidden: (c) => c.showLabel === false },
      { key: "labelLineColor", label: i18n.t("editor:pieScatterRadarCharts.label_引导线颜色_38"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_241"), hidden: (c) => c.showLabel === false || c.showLabelLine === false },
      { key: "labelLineLength", label: i18n.t("editor:pieScatterRadarCharts.label_引导线第一段_39"), type: "number", min: 0, max: 100, group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_242"), hidden: (c) => c.showLabel === false || c.showLabelLine === false },
      { key: "labelLineLength2", label: i18n.t("editor:pieScatterRadarCharts.label_引导线第二段_40"), type: "number", min: 0, max: 100, group: i18n.t("editor:pieScatterRadarCharts.group_视觉样式_243"), hidden: (c) => c.showLabel === false || c.showLabelLine === false },
      // ─── 辅助元素：标题 / 图例 / 提示框 ───
      { key: "title", label: i18n.t("editor:pieScatterRadarCharts.label_标题_41"), type: "text", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_244") },
      { key: "showTitle", label: i18n.t("editor:pieScatterRadarCharts.label_显示标题_42"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_245") },
      { key: "titlePosition", label: i18n.t("editor:pieScatterRadarCharts.label_标题位置_43"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_246"),
        options: [
          { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居中_44"), value: "top-center" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居左_45"), value: "top-left" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居右_46"), value: "top-right" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_底部居中_47"), value: "bottom-center" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_底部居左_48"), value: "bottom-left" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_底部居右_49"), value: "bottom-right" },
        ] },
      { key: "titleColor", label: i18n.t("editor:pieScatterRadarCharts.label_标题颜色_50"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_247") },
      { key: "titleFontSize", label: i18n.t("editor:pieScatterRadarCharts.label_标题字号_51"), type: "number", min: 8, max: 40, group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_248") },
      { key: "showLegend", label: i18n.t("editor:pieScatterRadarCharts.label_显示图例_52"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_249") },
      { key: "legendPosition", label: i18n.t("editor:pieScatterRadarCharts.label_图例位置_53"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_250"), hidden: (c) => c.showLegend === false,
        options: [
          { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居中_54"), value: "top-center" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居左_55"), value: "top-left" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居右_56"), value: "top-right" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_底部居中_57"), value: "bottom-center" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_底部居左_58"), value: "bottom-left" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_底部居右_59"), value: "bottom-right" },
        ] },
      { key: "legendColor", label: i18n.t("editor:pieScatterRadarCharts.label_图例颜色_60"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_251"), hidden: (c) => c.showLegend === false },
      { key: "legendFontSize", label: i18n.t("editor:pieScatterRadarCharts.label_图例字号_61"), type: "number", min: 8, max: 40, group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_252"), hidden: (c) => c.showLegend === false },
      { key: "showTooltip", label: i18n.t("editor:pieScatterRadarCharts.label_显示提示框_62"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_253") },
      { key: "tooltipTrigger", label: i18n.t("editor:pieScatterRadarCharts.label_触发方式_63"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_254"), hidden: (c) => c.showTooltip === false,
        options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_数据项_64"), value: "item" }, { label: i18n.t("editor:pieScatterRadarCharts.label_坐标轴_65"), value: "axis" }] },
      // ─── 主题与动效 ───
      { key: "theme", label: i18n.t("editor:pieScatterRadarCharts.label_主题_66"), type: "select", options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_暗色_67"), value: "dark" }, { label: i18n.t("editor:pieScatterRadarCharts.label_亮色_68"), value: "light" }], group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_255") },
      { key: "backgroundColor", label: i18n.t("editor:pieScatterRadarCharts.label_背景色_69"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_256") },
      { key: "showAnimation", label: i18n.t("editor:pieScatterRadarCharts.label_开启动画_70"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_257") },
      { key: "animationDuration", label: i18n.t("editor:pieScatterRadarCharts.label_动画时长_ms_71"), type: "number", min: 0, max: 5000, step: 100, group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_258"), hidden: (c) => c.showAnimation === false },
      // ─── 高级：自定义 ECharts option（JSON 逃生舱）───
      { key: "option", label: i18n.t("editor:pieScatterRadarCharts.label_自定义配置_72"), type: "json", group: i18n.t("editor:pieScatterRadarCharts.group_高级_259") },
    ],
  });

  // ─── 散点图 ───
  componentRegistry.register({
    type: "echart-scatter",
    name: i18n.t("editor:pieScatterRadarCharts.name_散点图_350"),
    icon: "scatter_plot",
    description: i18n.t("editor:pieScatterRadarCharts.description_ECharts_散点图_用于数据分布_345"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    // 默认值 = 两端真实渲染兜底（旧 data 二维数组退役，改由 categories/values 配对编辑承接，
    // 等价换算成同一组 [x,y] 点；老实例仍带 data 键 → 回落旧键，零变化）
    defaultConfig: {
      theme: "dark",
      categories: [10, 8, 13, 9, 11, 14, 6, 4, 12, 7],
      values: [8.04, 6.95, 7.58, 8.81, 8.33, 9.96, 7.24, 4.26, 10.84, 4.82],
      seriesName: i18n.t("editor:pieScatterRadarCharts.seriesName_散点_2"),
      symbolSize: 10,
      symbolType: "circle",
      xAxisType: "value",
      yAxisType: "value",
      showXAxis: true,
      showYAxis: true,
      showSplitLine: true,
      showTooltip: true,
      showAnimation: true,
      titlePosition: "top-center",
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/ScatterChartRenderer").then(m => ({ default: m.ScatterChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:pieScatterRadarCharts.name_点击_351") }],
    actions: [{ id: "updateData", name: i18n.t("editor:pieScatterRadarCharts.name_更新数据_352") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      {
        key: "chartApiMapper",
        label: i18n.t("editor:pieScatterRadarCharts.label_接口数据映射_73"),
        type: "chart-api-mapper",
        group: i18n.t("editor:pieScatterRadarCharts.group_数据源_260"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: i18n.t("editor:pieScatterRadarCharts.help_把后端任意返回的_JSON_对应到图_362"),
      },
      // ─── 数据：X / Y 成对可视化编辑（接口映射产出的 categories/values 同键直接吃）───
      { key: "scatterData", label: i18n.t("editor:pieScatterRadarCharts.label_散点数据_74"), type: "category-values", group: i18n.t("editor:pieScatterRadarCharts.group_数据_261"), hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values" }, labelsLabel: i18n.t("editor:pieScatterRadarCharts.labelsLabel_X_坐标_371"), valuesLabel: i18n.t("editor:pieScatterRadarCharts.valuesLabel_Y_坐标_374") },
      { key: "seriesName", label: i18n.t("editor:pieScatterRadarCharts.label_系列名_75"), type: "text", group: i18n.t("editor:pieScatterRadarCharts.group_数据_262") },
      // ─── 坐标系：散点是双数值轴图表，两轴各自可配 ───
      { key: "xAxisType", label: i18n.t("editor:pieScatterRadarCharts.label_X_轴类型_76"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_263"),
        options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_数值轴_77"), value: "value" }, { label: i18n.t("editor:pieScatterRadarCharts.label_类目轴_78"), value: "category" }, { label: i18n.t("editor:pieScatterRadarCharts.label_时间轴_79"), value: "time" }, { label: i18n.t("editor:pieScatterRadarCharts.label_对数轴_80"), value: "log" }] },
      // 类目轴刻度标签去 JSON 化（2026-10-29）：原来是裸 JSON 文本框，用户要为几个刻度标签
      // 手写 '["低","中","高"]'（还得记得引号和逗号）。改成逐条编辑，**存储仍是 string[]**
      // （itemSerialize 写回原形态）→ 散点渲染器与发布端 toArr(cfg.xAxisData) 一行都不用改。
      { key: "xAxisData", label: i18n.t("editor:pieScatterRadarCharts.label_类目轴刻度标签_81"), type: "list-editor", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_264"),
        hidden: (c) => c.xAxisType !== "category" && c.yAxisType !== "category",
        itemLabelKey: "v", addItemLabel: i18n.t("editor:pieScatterRadarCharts.addItemLabel_添加刻度_1"),
        itemFields: [{ key: "v", label: i18n.t("editor:pieScatterRadarCharts.label_刻度标签_82"), type: "text", defaultValue: "" }],
        help: i18n.t("editor:pieScatterRadarCharts.help_任一轴切成_类目轴_时按顺序作为该轴_363"),
        itemNormalize: (raw): Record<string, unknown>[] => {
          const arr = Array.isArray(raw) ? raw
            : (typeof raw === "string" && raw.trim() !== "" ? (() => { try { const p = JSON.parse(raw as string); return Array.isArray(p) ? p : []; } catch { return []; } })() : []);
          return (arr as unknown[]).map((x) => ({ v: x == null ? "" : String(x) }));
        },
        itemSerialize: (items) => items.map((it) => String(it.v ?? "")) },
      { key: "xAxisName", label: i18n.t("editor:pieScatterRadarCharts.label_X_轴名称_83"), type: "text", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_265") },
      { key: "showXAxis", label: i18n.t("editor:pieScatterRadarCharts.label_显示_X_轴_84"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_266") },
      { key: "xAxisMin", label: i18n.t("editor:pieScatterRadarCharts.label_X_轴最小值_85"), type: "number", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_267") },
      { key: "xAxisMax", label: i18n.t("editor:pieScatterRadarCharts.label_X_轴最大值_86"), type: "number", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_268") },
      { key: "xAxisLabelColor", label: i18n.t("editor:pieScatterRadarCharts.label_X_轴标签颜色_87"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_269") },
      { key: "axisLabelRotate", label: i18n.t("editor:pieScatterRadarCharts.label_X_轴标签旋转_88"), type: "number", min: 0, max: 90, group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_270") },
      { key: "yAxisType", label: i18n.t("editor:pieScatterRadarCharts.label_Y_轴类型_89"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_271"),
        options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_数值轴_90"), value: "value" }, { label: i18n.t("editor:pieScatterRadarCharts.label_类目轴_91"), value: "category" }, { label: i18n.t("editor:pieScatterRadarCharts.label_对数轴_92"), value: "log" }] },
      { key: "yAxisName", label: i18n.t("editor:pieScatterRadarCharts.label_Y_轴名称_93"), type: "text", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_272") },
      { key: "showYAxis", label: i18n.t("editor:pieScatterRadarCharts.label_显示_Y_轴_94"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_273") },
      { key: "yAxisMin", label: i18n.t("editor:pieScatterRadarCharts.label_Y_轴最小值_95"), type: "number", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_274") },
      { key: "yAxisMax", label: i18n.t("editor:pieScatterRadarCharts.label_Y_轴最大值_96"), type: "number", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_275") },
      { key: "yAxisLabelColor", label: i18n.t("editor:pieScatterRadarCharts.label_Y_轴标签颜色_97"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_276") },
      { key: "showSplitLine", label: i18n.t("editor:pieScatterRadarCharts.label_显示分隔线_网格_98"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_坐标系_277") },
      // ─── 符号：散点图的视觉主体 ───
      { key: "symbolType", label: i18n.t("editor:pieScatterRadarCharts.label_点形状_99"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_符号_278"),
        options: [
          { label: i18n.t("editor:pieScatterRadarCharts.label_圆形_100"), value: "circle" }, { label: i18n.t("editor:pieScatterRadarCharts.label_矩形_101"), value: "rect" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_圆角矩形_102"), value: "roundRect" }, { label: i18n.t("editor:pieScatterRadarCharts.label_三角形_103"), value: "triangle" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_菱形_104"), value: "diamond" }, { label: i18n.t("editor:pieScatterRadarCharts.label_水滴形_105"), value: "pin" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_箭头_106"), value: "arrow" }, { label: i18n.t("editor:pieScatterRadarCharts.label_无_107"), value: "none" },
        ] },
      { key: "symbolSize", label: i18n.t("editor:pieScatterRadarCharts.label_点大小_108"), type: "number", min: 1, max: 80, group: i18n.t("editor:pieScatterRadarCharts.group_符号_279"), hidden: (c) => c.sizeFromValue === true },
      // 散点图特征能力：第三维度 → 点大小（数据每项第 3 位数值驱动）
      { key: "sizeFromValue", label: i18n.t("editor:pieScatterRadarCharts.label_按数值缩放点大小_气泡_109"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_符号_280"), help: i18n.t("editor:pieScatterRadarCharts.help_开_数据每项第_3_位数值决定点大小_364") },
      { key: "bubbleFactor", label: i18n.t("editor:pieScatterRadarCharts.label_气泡缩放倍率_110"), type: "number", min: 0.1, max: 100, group: i18n.t("editor:pieScatterRadarCharts.group_符号_281"), hidden: (c) => c.sizeFromValue !== true },
      { key: "itemColor", label: i18n.t("editor:pieScatterRadarCharts.label_点填充色_111"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_符号_282"), help: i18n.t("editor:pieScatterRadarCharts.help_留空_主题主色_365") },
      // defaultValue = 样式层回落：未写该键时两端都不产 opacity（ECharts 出厂全不透明），
      // 面板显示值必须等于实际生效值，否则滑块在未写过的老实例上显示 0 = 对画面撒谎。
      { key: "itemOpacity", label: i18n.t("editor:pieScatterRadarCharts.label_点透明度_112"), type: "slider", min: 0, max: 1, step: 0.05, group: i18n.t("editor:pieScatterRadarCharts.group_符号_283"), defaultValue: 1 },
      { key: "itemBorderWidth", label: i18n.t("editor:pieScatterRadarCharts.label_点描边宽度_113"), type: "number", min: 0, max: 10, group: i18n.t("editor:pieScatterRadarCharts.group_符号_284") },
      { key: "itemBorderColor", label: i18n.t("editor:pieScatterRadarCharts.label_点描边颜色_114"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_符号_285"), hidden: (c) => c.itemBorderWidth == null },
      // ─── 视觉样式：数值标签（2026-10-30 按柱状图规格接入，散点是「多维数据项」图形 → 带内容档）───
      // 散点一个数据项是 [x,y] 两个数，裸开标签 ECharts 打的是 Y 值（SSR 实测），所以内容档
      // 第一档就是「纵坐标数值」= 用户只开开关时看到的画面；位置给点位五档（与折线/涟漪散点同档）。
      // 不给「点位名称」档：成对编辑器只产 [x,y]，没有名称可标，给了就是选了没反应的假控件。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point, contents: CHART_LABEL_CONTENTS.xy }),
      // ─── 辅助元素：标题 / 图例 / 提示框 / 缩放 ───
      { key: "title", label: i18n.t("editor:pieScatterRadarCharts.label_标题_115"), type: "text", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_286") },
      { key: "showTitle", label: i18n.t("editor:pieScatterRadarCharts.label_显示标题_116"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_287") },
      { key: "titlePosition", label: i18n.t("editor:pieScatterRadarCharts.label_标题位置_117"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_288"),
        options: [
          { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居中_118"), value: "top-center" }, { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居左_119"), value: "top-left" }, { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居右_120"), value: "top-right" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_底部居中_121"), value: "bottom-center" }, { label: i18n.t("editor:pieScatterRadarCharts.label_底部居左_122"), value: "bottom-left" }, { label: i18n.t("editor:pieScatterRadarCharts.label_底部居右_123"), value: "bottom-right" },
        ] },
      { key: "titleColor", label: i18n.t("editor:pieScatterRadarCharts.label_标题颜色_124"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_289") },
      { key: "titleFontSize", label: i18n.t("editor:pieScatterRadarCharts.label_标题字号_125"), type: "number", min: 8, max: 40, group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_290") },
      { key: "showLegend", label: i18n.t("editor:pieScatterRadarCharts.label_显示图例_126"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_291") },
      { key: "legendPosition", label: i18n.t("editor:pieScatterRadarCharts.label_图例位置_127"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_292"), hidden: (c) => c.showLegend !== true,
        options: [
          { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居中_128"), value: "top-center" }, { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居左_129"), value: "top-left" }, { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居右_130"), value: "top-right" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_底部居中_131"), value: "bottom-center" }, { label: i18n.t("editor:pieScatterRadarCharts.label_底部居左_132"), value: "bottom-left" }, { label: i18n.t("editor:pieScatterRadarCharts.label_底部居右_133"), value: "bottom-right" },
        ] },
      { key: "showTooltip", label: i18n.t("editor:pieScatterRadarCharts.label_显示提示框_134"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_293") },
      { key: "tooltipTrigger", label: i18n.t("editor:pieScatterRadarCharts.label_触发方式_135"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_294"), hidden: (c) => c.showTooltip === false,
        options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_数据项_136"), value: "item" }, { label: i18n.t("editor:pieScatterRadarCharts.label_坐标轴_137"), value: "axis" }] },
      // 图例样式（2026-10-30 推广为全家族通用项，与饼图同判据）：散点可有双系列，图例文字可调。
      { key: "legendColor", label: i18n.t("editor:pieScatterRadarCharts.label_图例颜色_138"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_295"), hidden: (c) => c.showLegend !== true },
      { key: "legendFontSize", label: i18n.t("editor:pieScatterRadarCharts.label_图例字号_139"), type: "number", min: 8, max: 40, group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_296"), hidden: (c) => c.showLegend !== true },
      { key: "showDataZoom", label: i18n.t("editor:pieScatterRadarCharts.label_数据缩放_140"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_297") },
      { key: "dataZoomType", label: i18n.t("editor:pieScatterRadarCharts.label_缩放方式_141"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_298"), hidden: (c) => c.showDataZoom !== true,
        options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_滑块_142"), value: "slider" }, { label: i18n.t("editor:pieScatterRadarCharts.label_拖拽缩放_143"), value: "inside" }] },
      // ─── 主题与动效 ───
      { key: "theme", label: i18n.t("editor:pieScatterRadarCharts.label_主题_144"), type: "select", options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_暗色_145"), value: "dark" }, { label: i18n.t("editor:pieScatterRadarCharts.label_亮色_146"), value: "light" }], group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_299") },
      { key: "backgroundColor", label: i18n.t("editor:pieScatterRadarCharts.label_背景色_147"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_300") },
      { key: "showAnimation", label: i18n.t("editor:pieScatterRadarCharts.label_开启动画_148"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_301") },
      { key: "animationDuration", label: i18n.t("editor:pieScatterRadarCharts.label_动画时长_ms_149"), type: "number", min: 0, max: 5000, step: 100, group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_302"), hidden: (c) => c.showAnimation === false },
      // ─── 高级：自定义 ECharts option（JSON 逃生舱；气泡数据 [x,y,size] 也在此写）───
      { key: "option", label: i18n.t("editor:pieScatterRadarCharts.label_自定义配置_150"), type: "json", group: i18n.t("editor:pieScatterRadarCharts.group_高级_303") },
    ],
  });

  // ─── 雷达图 ───
  componentRegistry.register({
    type: "echart-radar",
    name: i18n.t("editor:pieScatterRadarCharts.name_雷达图_353"),
    icon: "radar",
    description: i18n.t("editor:pieScatterRadarCharts.description_ECharts_雷达图_多维度指标对_346"),
    category: "ccat_chart",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 350, height: 300 },
    // 2026-10-29：数据键收敛到与柱状图/折线图同一份图表契约（categories=指标名、values=各系列取值、
    // seriesName=系列名），「图表数据」可视化编辑器一次编辑出图，接口映射同键直用。
    // 历史 indicator / seriesData 从默认值退役（渲染层仍作回落兼容，老实例零变化）。
    defaultConfig: {
      theme: "dark",
      categories: ["Sales", "Admin", "Tech", "Support", "Dev", "Marketing"],
      values: [
        [80, 70, 90, 60, 85, 75],
        [60, 80, 65, 90, 70, 85],
      ],
      seriesName: [i18n.t("editor:pieScatterRadarCharts.seriesName_预算_376"), i18n.t("editor:pieScatterRadarCharts.seriesName_实际_377")],
      radarIndicatorMax: 100,
      radarShape: "polygon",
      splitNumber: 5,
      radarRadius: 65,
      centerX: 50,
      centerY: 48,
      showSplitLine: true,
      showSplitArea: true,
      showRadarAxisLine: true,
      showArea: true,
      showSymbol: true,
      showLegend: true,
      showTooltip: true,
      showAnimation: true,
      titlePosition: "top-center",
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/echarts/RadarChartRenderer").then(m => ({ default: m.RadarChartRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:pieScatterRadarCharts.name_点击_354") }],
    actions: [{ id: "updateData", name: i18n.t("editor:pieScatterRadarCharts.name_更新数据_355") }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      {
        key: "chartApiMapper",
        label: i18n.t("editor:pieScatterRadarCharts.label_接口数据映射_151"),
        type: "chart-api-mapper",
        group: i18n.t("editor:pieScatterRadarCharts.group_数据源_304"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: i18n.t("editor:pieScatterRadarCharts.help_把后端任意返回的_JSON_对应到图_366"),
      },
      // ─── 数据：一行 = 一个指标（类目），一列 = 一个系列 ───
      // colorFallbacks（2026-10-30）：本图无「全局系列色」入口，色块缺省值 = 两端写死的
      // THEME_COLORS 循环（同一张表 = chartPalettes.FALLBACK_PALETTE），不再让面板显示柱图那套工业五色。
      { key: "multiSeries", label: i18n.t("editor:pieScatterRadarCharts.label_图表数据_152"), type: "series-values", group: i18n.t("editor:pieScatterRadarCharts.group_数据_305"), hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", seriesKeys: { categories: "categories", values: "values", names: "seriesName", colors: "seriesColors" }, colorFallbacks: FALLBACK_PALETTE, labelsLabel: i18n.t("editor:pieScatterRadarCharts.labelsLabel_指标名称_372"), valuesLabel: i18n.t("editor:pieScatterRadarCharts.valuesLabel_各系列取值_375") },
      { key: "radarIndicatorMax", label: i18n.t("editor:pieScatterRadarCharts.label_指标上限_153"), type: "number", min: 1, group: i18n.t("editor:pieScatterRadarCharts.group_数据_306"), help: i18n.t("editor:pieScatterRadarCharts.help_所有指标共用同一上限_历史_JSON_367") },
      // ─── 形态：雷达图的几何特征 ───
      { key: "radarShape", label: i18n.t("editor:pieScatterRadarCharts.label_雷达形状_154"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_形态_307"),
        options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_多边形_155"), value: "polygon" }, { label: i18n.t("editor:pieScatterRadarCharts.label_圆形_156"), value: "circle" }] },
      { key: "splitNumber", label: i18n.t("editor:pieScatterRadarCharts.label_网格层数_157"), type: "number", min: 1, max: 20, group: i18n.t("editor:pieScatterRadarCharts.group_形态_308") },
      { key: "radarRadius", label: i18n.t("editor:pieScatterRadarCharts.label_半径_158"), type: "number", min: 5, max: 100, group: i18n.t("editor:pieScatterRadarCharts.group_形态_309") },
      { key: "centerX", label: i18n.t("editor:pieScatterRadarCharts.label_圆心横向_159"), type: "number", min: 0, max: 100, group: i18n.t("editor:pieScatterRadarCharts.group_形态_310") },
      { key: "centerY", label: i18n.t("editor:pieScatterRadarCharts.label_圆心纵向_160"), type: "number", min: 0, max: 100, group: i18n.t("editor:pieScatterRadarCharts.group_形态_311") },
      { key: "startAngle", label: i18n.t("editor:pieScatterRadarCharts.label_起始角度_161"), type: "number", min: 0, max: 360, group: i18n.t("editor:pieScatterRadarCharts.group_形态_312"), help: i18n.t("editor:pieScatterRadarCharts.help_第一个指标轴的角度_默认_90_正上_368") },
      // ─── 网格与轴名 ───
      { key: "showRadarAxisLine", label: i18n.t("editor:pieScatterRadarCharts.label_显示辐轴线_162"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_网格与轴名_313") },
      { key: "radarAxisLineColor", label: i18n.t("editor:pieScatterRadarCharts.label_辐轴线颜色_163"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_网格与轴名_314"), hidden: (c) => c.showRadarAxisLine === false },
      { key: "showSplitLine", label: i18n.t("editor:pieScatterRadarCharts.label_显示网格环_164"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_网格与轴名_315") },
      { key: "splitLineColor", label: i18n.t("editor:pieScatterRadarCharts.label_网格环颜色_165"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_网格与轴名_316"), hidden: (c) => c.showSplitLine === false },
      { key: "showSplitArea", label: i18n.t("editor:pieScatterRadarCharts.label_网格交替底色_166"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_网格与轴名_317") },
      { key: "axisNameColor", label: i18n.t("editor:pieScatterRadarCharts.label_指标名颜色_167"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_网格与轴名_318") },
      { key: "axisNameFontSize", label: i18n.t("editor:pieScatterRadarCharts.label_指标名字号_168"), type: "number", min: 8, max: 40, group: i18n.t("editor:pieScatterRadarCharts.group_网格与轴名_319") },
      { key: "axisNameGap", label: i18n.t("editor:pieScatterRadarCharts.label_指标名间距_169"), type: "number", min: 0, max: 60, group: i18n.t("editor:pieScatterRadarCharts.group_网格与轴名_320") },
      // ─── 系列样式 ───
      { key: "radarLineWidth", label: i18n.t("editor:pieScatterRadarCharts.label_线条宽度_170"), type: "number", min: 1, max: 10, group: i18n.t("editor:pieScatterRadarCharts.group_系列样式_321") },
      { key: "radarLineType", label: i18n.t("editor:pieScatterRadarCharts.label_线条类型_171"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_系列样式_322"),
        options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_实线_172"), value: "solid" }, { label: i18n.t("editor:pieScatterRadarCharts.label_虚线_173"), value: "dashed" }, { label: i18n.t("editor:pieScatterRadarCharts.label_点线_174"), value: "dotted" }] },
      { key: "showArea", label: i18n.t("editor:pieScatterRadarCharts.label_面积填充_175"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_系列样式_323") },
      // 2026-10-30 假控件修复：未写该键时暗色主题实际用 0.125、亮色用 0.09（写死缺省），
      // 滑块原先显示 0 等于对画面撒谎；defaultValue 按出厂主题（dark）的实际生效值给，
      // 亮色主题的差值写进 help，不让用户去猜。
      { key: "areaOpacity", label: i18n.t("editor:pieScatterRadarCharts.label_填充透明度_176"), type: "slider", min: 0, max: 1, step: 0.05, group: i18n.t("editor:pieScatterRadarCharts.group_系列样式_324"), defaultValue: 0.125, help: i18n.t("editor:pieScatterRadarCharts.help_暗色主题未调过时的实际缺省_0_12_369"), hidden: (c) => c.showArea === false },
      { key: "showSymbol", label: i18n.t("editor:pieScatterRadarCharts.label_显示数据点_177"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_系列样式_325") },
      { key: "symbolType", label: i18n.t("editor:pieScatterRadarCharts.label_点形状_178"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_系列样式_326"), hidden: (c) => c.showSymbol === false,
        options: [
          { label: i18n.t("editor:pieScatterRadarCharts.label_圆形_179"), value: "circle" }, { label: i18n.t("editor:pieScatterRadarCharts.label_矩形_180"), value: "rect" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_三角形_181"), value: "triangle" }, { label: i18n.t("editor:pieScatterRadarCharts.label_菱形_182"), value: "diamond" },
        ] },
      { key: "symbolSize", label: i18n.t("editor:pieScatterRadarCharts.label_点大小_183"), type: "number", min: 1, max: 30, group: i18n.t("editor:pieScatterRadarCharts.group_系列样式_327"), hidden: (c) => c.showSymbol === false },
      // ─── 视觉样式：数值标签（2026-10-30 按柱状图规格接入）─
      // 雷达的标签落在每个指标顶点上，ECharts 出厂就把该顶点的**单个数值**打出来（SSR 实测：
      // 两项指标 [80,60] → 打出 80 与 60）→ 内容确定，不需要「标签内容」档，与散点/极坐标不同。
      // 也不给位置档：落点由指标轴几何决定，手动改会把数字挤进辐轴线。
      ...chartLabelFields({ toggleLabel: i18n.t("editor:pieScatterRadarCharts.toggleLabel_1"), colorLabel: i18n.t("editor:pieScatterRadarCharts.colorLabel_2"), fontSizeLabel: i18n.t("editor:pieScatterRadarCharts.fontSizeLabel_3") }),
      // ─── 辅助元素：标题 / 图例 / 提示框 ───
      { key: "title", label: i18n.t("editor:pieScatterRadarCharts.label_标题_184"), type: "text", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_328") },
      { key: "showTitle", label: i18n.t("editor:pieScatterRadarCharts.label_显示标题_185"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_329") },
      { key: "titlePosition", label: i18n.t("editor:pieScatterRadarCharts.label_标题位置_186"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_330"),
        options: [
          { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居中_187"), value: "top-center" }, { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居左_188"), value: "top-left" }, { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居右_189"), value: "top-right" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_底部居中_190"), value: "bottom-center" }, { label: i18n.t("editor:pieScatterRadarCharts.label_底部居左_191"), value: "bottom-left" }, { label: i18n.t("editor:pieScatterRadarCharts.label_底部居右_192"), value: "bottom-right" },
        ] },
      { key: "titleColor", label: i18n.t("editor:pieScatterRadarCharts.label_标题颜色_193"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_331") },
      { key: "titleFontSize", label: i18n.t("editor:pieScatterRadarCharts.label_标题字号_194"), type: "number", min: 8, max: 40, group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_332") },
      { key: "showLegend", label: i18n.t("editor:pieScatterRadarCharts.label_显示图例_195"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_333") },
      { key: "legendPosition", label: i18n.t("editor:pieScatterRadarCharts.label_图例位置_196"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_334"), hidden: (c) => c.showLegend === false,
        options: [
          { label: i18n.t("editor:pieScatterRadarCharts.label_底部居中_原样_197"), value: "" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居中_198"), value: "top-center" }, { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居左_199"), value: "top-left" }, { label: i18n.t("editor:pieScatterRadarCharts.label_顶部居右_200"), value: "top-right" },
          { label: i18n.t("editor:pieScatterRadarCharts.label_底部居中_201"), value: "bottom-center" }, { label: i18n.t("editor:pieScatterRadarCharts.label_底部居左_202"), value: "bottom-left" }, { label: i18n.t("editor:pieScatterRadarCharts.label_底部居右_203"), value: "bottom-right" },
        ] },
      // 图例样式（2026-10-30 推广为全家族通用项）：雷达缺省就显示图例，故显隐条件与上面一致用 === false。
      { key: "legendColor", label: i18n.t("editor:pieScatterRadarCharts.label_图例颜色_204"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_335"), hidden: (c) => c.showLegend === false },
      { key: "legendFontSize", label: i18n.t("editor:pieScatterRadarCharts.label_图例字号_205"), type: "number", min: 8, max: 40, group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_336"), hidden: (c) => c.showLegend === false },
      { key: "showTooltip", label: i18n.t("editor:pieScatterRadarCharts.label_显示提示框_206"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_337") },
      { key: "tooltipTrigger", label: i18n.t("editor:pieScatterRadarCharts.label_触发方式_207"), type: "select", group: i18n.t("editor:pieScatterRadarCharts.group_辅助元素_338"), hidden: (c) => c.showTooltip === false,
        options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_数据项_208"), value: "item" }, { label: i18n.t("editor:pieScatterRadarCharts.label_坐标轴_209"), value: "axis" }] },
      // ─── 主题与动效 ───
      { key: "theme", label: i18n.t("editor:pieScatterRadarCharts.label_主题_210"), type: "select", options: [{ label: i18n.t("editor:pieScatterRadarCharts.label_暗色_211"), value: "dark" }, { label: i18n.t("editor:pieScatterRadarCharts.label_亮色_212"), value: "light" }], group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_339") },
      { key: "backgroundColor", label: i18n.t("editor:pieScatterRadarCharts.label_背景色_213"), type: "color", group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_340") },
      { key: "showAnimation", label: i18n.t("editor:pieScatterRadarCharts.label_开启动画_214"), type: "toggle", group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_341") },
      { key: "animationDuration", label: i18n.t("editor:pieScatterRadarCharts.label_动画时长_ms_215"), type: "number", min: 0, max: 5000, step: 100, group: i18n.t("editor:pieScatterRadarCharts.group_主题与动效_342"), hidden: (c) => c.showAnimation === false },
      // ─── 高级：自定义 ECharts option（JSON 逃生舱；逐指标不同上限也在此写 radar.indicator）───
      { key: "option", label: i18n.t("editor:pieScatterRadarCharts.label_自定义配置_216"), type: "json", group: i18n.t("editor:pieScatterRadarCharts.group_高级_343") },
    ],
  });
}
