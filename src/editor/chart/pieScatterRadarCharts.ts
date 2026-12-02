import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFields } from "../dataSourceFields";
import { chartLabelFields, CHART_LABEL_CONTENTS, CHART_LABEL_POSITIONS } from "./chartCommonFields";
import { PIE_ITEM_COLORS, FALLBACK_PALETTE } from "./chartPalettes";

export function registerPieScatterRadarCharts(): void {
  // ─── 饼图 ───
  componentRegistry.register({
    type: "echart-pie",
    name: "饼图",
    icon: "pie_chart",
    description: "ECharts 饼图，支持南丁格尔玫瑰图、环形图",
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
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      {
        key: "chartApiMapper",
        label: "接口数据映射",
        type: "chart-api-mapper",
        group: "数据源",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: "把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改",
      },
      // ─── 数据：名称 + 数值（饼图每一项 = 一个扇区）。可视化成对编辑，无需手写 JSON ───
      { key: "pieData", label: "扇区数据", type: "category-values", group: "数据", hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values", colors: "itemColors" }, labelsLabel: "名称", valuesLabel: "数值", colorGlobalKey: "pieColor", colorFallbacks: PIE_ITEM_COLORS },
      // ─── 形态：饼图专属几何（对应 ECharts 原生 knob，全部缺省 = 原行为）───
      // roseType「关闭」的值必须是布尔 false（不能是字符串 "false"）：见 auth-tri-state 契约测试
      { key: "roseType", label: "玫瑰图", type: "select", options: [{ label: "关闭", value: false }, { label: "半径(差异小时更直观)", value: "radius" }, { label: "面积", value: "area" }], group: "形态" },
      { key: "radiusInner", label: "内半径(%)", type: "number", min: 0, max: 100, group: "形态", help: "0 = 实心饼；>0 = 环形图" },
      { key: "radiusOuter", label: "外半径(%)", type: "number", min: 1, max: 100, group: "形态" },
      { key: "centerX", label: "圆心横向(%)", type: "number", min: 0, max: 100, group: "形态" },
      { key: "centerY", label: "圆心纵向(%)", type: "number", min: 0, max: 100, group: "形态" },
      { key: "startAngle", label: "起始角度", type: "number", min: 0, max: 360, group: "形态", help: "第一块扇区的起始角，默认 90（正上方顺时针）" },
      { key: "minAngle", label: "最小扇区角度", type: "number", min: 0, max: 90, group: "形态", help: "数值很小的项也不会被压成看不见的一条线" },
      { key: "padAngle", label: "扇区间隙角度", type: "number", min: 0, max: 30, group: "形态" },
      { key: "selectedMode", label: "点击分离扇区", type: "toggle", group: "形态" },
      { key: "selectedOffset", label: "分离距离(px)", type: "number", min: 0, max: 60, group: "形态", hidden: (c) => c.selectedMode !== true },
      // ─── 视觉样式：扇区外观 ───
      { key: "pieColor", label: "统一扇区颜色", type: "color", group: "视觉样式", help: "给所有扇区上同一个颜色；留色 = 按工业色板逐扇区循环。「扇区数据」里单独选过色的扇区以那一色为准" },
      { key: "borderRadius", label: "扇区圆角", type: "number", min: 0, group: "视觉样式" },
      { key: "borderWidth", label: "扇区描边宽度", type: "number", min: 0, max: 20, group: "视觉样式" },
      { key: "borderColor", label: "扇区描边颜色", type: "color", group: "视觉样式" },
      { key: "shadowBlur", label: "扇区阴影模糊", type: "number", min: 0, max: 40, group: "视觉样式", help: "0 = 无阴影；留空 = 暗色 10 / 亮色 4" },
      { key: "shadowColor", label: "扇区阴影颜色", type: "color", group: "视觉样式", hidden: (c) => c.shadowBlur == null || c.shadowBlur === "" },
      // ─── 视觉样式：标签 ───
      { key: "showLabel", label: "显示标签", type: "toggle", group: "视觉样式" },
      { key: "labelPosition", label: "标签位置", type: "select", group: "视觉样式", hidden: (c) => c.showLabel === false,
        options: [{ label: "外部", value: "outside" }, { label: "内部", value: "inside" }, { label: "居中", value: "center" }] },
      { key: "labelFormatter", label: "标签内容", type: "select", group: "视觉样式", hidden: (c) => c.showLabel === false,
        options: [
          { label: "默认（名称 + 百分比）", value: "" },
          { label: "仅名称", value: "name" },
          { label: "名称 + 百分比", value: "name_percent" },
          { label: "名称 + 数值", value: "name_value" },
          { label: "名称 + 数值 + 百分比", value: "name_value_percent" },
          { label: "仅数值", value: "value" },
          { label: "仅百分比", value: "percent" },
        ] },
      { key: "labelColor", label: "标签颜色", type: "color", group: "视觉样式", hidden: (c) => c.showLabel === false },
      { key: "labelFontSize", label: "标签字号", type: "number", min: 8, max: 40, group: "视觉样式", hidden: (c) => c.showLabel === false },
      { key: "showLabelLine", label: "显示标签引导线", type: "toggle", group: "视觉样式", hidden: (c) => c.showLabel === false },
      { key: "labelLineColor", label: "引导线颜色", type: "color", group: "视觉样式", hidden: (c) => c.showLabel === false || c.showLabelLine === false },
      { key: "labelLineLength", label: "引导线第一段", type: "number", min: 0, max: 100, group: "视觉样式", hidden: (c) => c.showLabel === false || c.showLabelLine === false },
      { key: "labelLineLength2", label: "引导线第二段", type: "number", min: 0, max: 100, group: "视觉样式", hidden: (c) => c.showLabel === false || c.showLabelLine === false },
      // ─── 辅助元素：标题 / 图例 / 提示框 ───
      { key: "title", label: "标题", type: "text", group: "辅助元素" },
      { key: "showTitle", label: "显示标题", type: "toggle", group: "辅助元素" },
      { key: "titlePosition", label: "标题位置", type: "select", group: "辅助元素",
        options: [
          { label: "顶部居中", value: "top-center" },
          { label: "顶部居左", value: "top-left" },
          { label: "顶部居右", value: "top-right" },
          { label: "底部居中", value: "bottom-center" },
          { label: "底部居左", value: "bottom-left" },
          { label: "底部居右", value: "bottom-right" },
        ] },
      { key: "titleColor", label: "标题颜色", type: "color", group: "辅助元素" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 8, max: 40, group: "辅助元素" },
      { key: "showLegend", label: "显示图例", type: "toggle", group: "辅助元素" },
      { key: "legendPosition", label: "图例位置", type: "select", group: "辅助元素", hidden: (c) => c.showLegend === false,
        options: [
          { label: "顶部居中", value: "top-center" },
          { label: "顶部居左", value: "top-left" },
          { label: "顶部居右", value: "top-right" },
          { label: "底部居中", value: "bottom-center" },
          { label: "底部居左", value: "bottom-left" },
          { label: "底部居右", value: "bottom-right" },
        ] },
      { key: "legendColor", label: "图例颜色", type: "color", group: "辅助元素", hidden: (c) => c.showLegend === false },
      { key: "legendFontSize", label: "图例字号", type: "number", min: 8, max: 40, group: "辅助元素", hidden: (c) => c.showLegend === false },
      { key: "showTooltip", label: "显示提示框", type: "toggle", group: "辅助元素" },
      { key: "tooltipTrigger", label: "触发方式", type: "select", group: "辅助元素", hidden: (c) => c.showTooltip === false,
        options: [{ label: "数据项", value: "item" }, { label: "坐标轴", value: "axis" }] },
      // ─── 主题与动效 ───
      { key: "theme", label: "主题", type: "select", options: [{ label: "暗色", value: "dark" }, { label: "亮色", value: "light" }], group: "主题与动效" },
      { key: "backgroundColor", label: "背景色", type: "color", group: "主题与动效" },
      { key: "showAnimation", label: "开启动画", type: "toggle", group: "主题与动效" },
      { key: "animationDuration", label: "动画时长(ms)", type: "number", min: 0, max: 5000, step: 100, group: "主题与动效", hidden: (c) => c.showAnimation === false },
      // ─── 高级：自定义 ECharts option（JSON 逃生舱）───
      { key: "option", label: "自定义配置", type: "json", group: "高级" },
    ],
  });

  // ─── 散点图 ───
  componentRegistry.register({
    type: "echart-scatter",
    name: "散点图",
    icon: "scatter_plot",
    description: "ECharts 散点图，用于数据分布与相关性分析；支持第三维度气泡大小",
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
      seriesName: "散点",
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
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      {
        key: "chartApiMapper",
        label: "接口数据映射",
        type: "chart-api-mapper",
        group: "数据源",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: "把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改",
      },
      // ─── 数据：X / Y 成对可视化编辑（接口映射产出的 categories/values 同键直接吃）───
      { key: "scatterData", label: "散点数据", type: "category-values", group: "数据", hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", pairKeys: { labels: "categories", values: "values" }, labelsLabel: "X 坐标", valuesLabel: "Y 坐标" },
      { key: "seriesName", label: "系列名", type: "text", group: "数据" },
      // ─── 坐标系：散点是双数值轴图表，两轴各自可配 ───
      { key: "xAxisType", label: "X 轴类型", type: "select", group: "坐标系",
        options: [{ label: "数值轴", value: "value" }, { label: "类目轴", value: "category" }, { label: "时间轴", value: "time" }, { label: "对数轴", value: "log" }] },
      // 类目轴刻度标签去 JSON 化（2026-10-29）：原来是裸 JSON 文本框，用户要为几个刻度标签
      // 手写 '["低","中","高"]'（还得记得引号和逗号）。改成逐条编辑，**存储仍是 string[]**
      // （itemSerialize 写回原形态）→ 散点渲染器与发布端 toArr(cfg.xAxisData) 一行都不用改。
      { key: "xAxisData", label: "类目轴刻度标签", type: "list-editor", group: "坐标系",
        hidden: (c) => c.xAxisType !== "category" && c.yAxisType !== "category",
        itemLabelKey: "v", addItemLabel: "添加刻度",
        itemFields: [{ key: "v", label: "刻度标签", type: "text", defaultValue: "" }],
        help: "任一轴切成「类目轴」时按顺序作为该轴的刻度标签；老写法是 JSON 数组，一样读得出来",
        itemNormalize: (raw): Record<string, unknown>[] => {
          const arr = Array.isArray(raw) ? raw
            : (typeof raw === "string" && raw.trim() !== "" ? (() => { try { const p = JSON.parse(raw as string); return Array.isArray(p) ? p : []; } catch { return []; } })() : []);
          return (arr as unknown[]).map((x) => ({ v: x == null ? "" : String(x) }));
        },
        itemSerialize: (items) => items.map((it) => String(it.v ?? "")) },
      { key: "xAxisName", label: "X 轴名称", type: "text", group: "坐标系" },
      { key: "showXAxis", label: "显示 X 轴", type: "toggle", group: "坐标系" },
      { key: "xAxisMin", label: "X 轴最小值", type: "number", group: "坐标系" },
      { key: "xAxisMax", label: "X 轴最大值", type: "number", group: "坐标系" },
      { key: "xAxisLabelColor", label: "X 轴标签颜色", type: "color", group: "坐标系" },
      { key: "axisLabelRotate", label: "X 轴标签旋转", type: "number", min: 0, max: 90, group: "坐标系" },
      { key: "yAxisType", label: "Y 轴类型", type: "select", group: "坐标系",
        options: [{ label: "数值轴", value: "value" }, { label: "类目轴", value: "category" }, { label: "对数轴", value: "log" }] },
      { key: "yAxisName", label: "Y 轴名称", type: "text", group: "坐标系" },
      { key: "showYAxis", label: "显示 Y 轴", type: "toggle", group: "坐标系" },
      { key: "yAxisMin", label: "Y 轴最小值", type: "number", group: "坐标系" },
      { key: "yAxisMax", label: "Y 轴最大值", type: "number", group: "坐标系" },
      { key: "yAxisLabelColor", label: "Y 轴标签颜色", type: "color", group: "坐标系" },
      { key: "showSplitLine", label: "显示分隔线（网格）", type: "toggle", group: "坐标系" },
      // ─── 符号：散点图的视觉主体 ───
      { key: "symbolType", label: "点形状", type: "select", group: "符号",
        options: [
          { label: "圆形", value: "circle" }, { label: "矩形", value: "rect" },
          { label: "圆角矩形", value: "roundRect" }, { label: "三角形", value: "triangle" },
          { label: "菱形", value: "diamond" }, { label: "水滴形", value: "pin" },
          { label: "箭头", value: "arrow" }, { label: "无", value: "none" },
        ] },
      { key: "symbolSize", label: "点大小", type: "number", min: 1, max: 80, group: "符号", hidden: (c) => c.sizeFromValue === true },
      // 散点图特征能力：第三维度 → 点大小（数据每项第 3 位数值驱动）
      { key: "sizeFromValue", label: "按数值缩放点大小（气泡）", type: "toggle", group: "符号", help: "开：数据每项第 3 位数值决定点大小（需在数据 JSON 里写 [x,y,数值]）" },
      { key: "bubbleFactor", label: "气泡缩放倍率", type: "number", min: 0.1, max: 100, group: "符号", hidden: (c) => c.sizeFromValue !== true },
      { key: "itemColor", label: "点填充色", type: "color", group: "符号", help: "留空 = 主题主色" },
      // defaultValue = 样式层回落：未写该键时两端都不产 opacity（ECharts 出厂全不透明），
      // 面板显示值必须等于实际生效值，否则滑块在未写过的老实例上显示 0 = 对画面撒谎。
      { key: "itemOpacity", label: "点透明度", type: "slider", min: 0, max: 1, step: 0.05, group: "符号", defaultValue: 1 },
      { key: "itemBorderWidth", label: "点描边宽度", type: "number", min: 0, max: 10, group: "符号" },
      { key: "itemBorderColor", label: "点描边颜色", type: "color", group: "符号", hidden: (c) => c.itemBorderWidth == null },
      // ─── 视觉样式：数值标签（2026-10-30 按柱状图规格接入，散点是「多维数据项」图形 → 带内容档）───
      // 散点一个数据项是 [x,y] 两个数，裸开标签 ECharts 打的是 Y 值（SSR 实测），所以内容档
      // 第一档就是「纵坐标数值」= 用户只开开关时看到的画面；位置给点位五档（与折线/涟漪散点同档）。
      // 不给「点位名称」档：成对编辑器只产 [x,y]，没有名称可标，给了就是选了没反应的假控件。
      ...chartLabelFields({ positions: CHART_LABEL_POSITIONS.point, contents: CHART_LABEL_CONTENTS.xy }),
      // ─── 辅助元素：标题 / 图例 / 提示框 / 缩放 ───
      { key: "title", label: "标题", type: "text", group: "辅助元素" },
      { key: "showTitle", label: "显示标题", type: "toggle", group: "辅助元素" },
      { key: "titlePosition", label: "标题位置", type: "select", group: "辅助元素",
        options: [
          { label: "顶部居中", value: "top-center" }, { label: "顶部居左", value: "top-left" }, { label: "顶部居右", value: "top-right" },
          { label: "底部居中", value: "bottom-center" }, { label: "底部居左", value: "bottom-left" }, { label: "底部居右", value: "bottom-right" },
        ] },
      { key: "titleColor", label: "标题颜色", type: "color", group: "辅助元素" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 8, max: 40, group: "辅助元素" },
      { key: "showLegend", label: "显示图例", type: "toggle", group: "辅助元素" },
      { key: "legendPosition", label: "图例位置", type: "select", group: "辅助元素", hidden: (c) => c.showLegend !== true,
        options: [
          { label: "顶部居中", value: "top-center" }, { label: "顶部居左", value: "top-left" }, { label: "顶部居右", value: "top-right" },
          { label: "底部居中", value: "bottom-center" }, { label: "底部居左", value: "bottom-left" }, { label: "底部居右", value: "bottom-right" },
        ] },
      { key: "showTooltip", label: "显示提示框", type: "toggle", group: "辅助元素" },
      { key: "tooltipTrigger", label: "触发方式", type: "select", group: "辅助元素", hidden: (c) => c.showTooltip === false,
        options: [{ label: "数据项", value: "item" }, { label: "坐标轴", value: "axis" }] },
      // 图例样式（2026-10-30 推广为全家族通用项，与饼图同判据）：散点可有双系列，图例文字可调。
      { key: "legendColor", label: "图例颜色", type: "color", group: "辅助元素", hidden: (c) => c.showLegend !== true },
      { key: "legendFontSize", label: "图例字号", type: "number", min: 8, max: 40, group: "辅助元素", hidden: (c) => c.showLegend !== true },
      { key: "showDataZoom", label: "数据缩放", type: "toggle", group: "辅助元素" },
      { key: "dataZoomType", label: "缩放方式", type: "select", group: "辅助元素", hidden: (c) => c.showDataZoom !== true,
        options: [{ label: "滑块", value: "slider" }, { label: "拖拽缩放", value: "inside" }] },
      // ─── 主题与动效 ───
      { key: "theme", label: "主题", type: "select", options: [{ label: "暗色", value: "dark" }, { label: "亮色", value: "light" }], group: "主题与动效" },
      { key: "backgroundColor", label: "背景色", type: "color", group: "主题与动效" },
      { key: "showAnimation", label: "开启动画", type: "toggle", group: "主题与动效" },
      { key: "animationDuration", label: "动画时长(ms)", type: "number", min: 0, max: 5000, step: 100, group: "主题与动效", hidden: (c) => c.showAnimation === false },
      // ─── 高级：自定义 ECharts option（JSON 逃生舱；气泡数据 [x,y,size] 也在此写）───
      { key: "option", label: "自定义配置", type: "json", group: "高级" },
    ],
  });

  // ─── 雷达图 ───
  componentRegistry.register({
    type: "echart-radar",
    name: "雷达图",
    icon: "radar",
    description: "ECharts 雷达图，多维度指标对比",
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
      seriesName: ["预算", "实际"],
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
    events: [{ id: "click", name: "点击" }],
    actions: [{ id: "updateData", name: "更新数据" }],
    dataSchema: { sourceType: "static", staticData: {} },
    configSchema: [
      // —— 数据源（共享字段组）——
      ...dataSourceSchemaFields,
      {
        key: "chartApiMapper",
        label: "接口数据映射",
        type: "chart-api-mapper",
        group: "数据源",
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: "把后端任意返回的 JSON 对应到图表：拉回来自动认，看一眼预览对不对，不对再点两下改",
      },
      // ─── 数据：一行 = 一个指标（类目），一列 = 一个系列 ───
      // colorFallbacks（2026-10-30）：本图无「全局系列色」入口，色块缺省值 = 两端写死的
      // THEME_COLORS 循环（同一张表 = chartPalettes.FALLBACK_PALETTE），不再让面板显示柱图那套工业五色。
      { key: "multiSeries", label: "图表数据", type: "series-values", group: "数据", hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "static", seriesKeys: { categories: "categories", values: "values", names: "seriesName", colors: "seriesColors" }, colorFallbacks: FALLBACK_PALETTE, labelsLabel: "指标名称", valuesLabel: "各系列取值" },
      { key: "radarIndicatorMax", label: "指标上限", type: "number", min: 1, group: "数据", help: "所有指标共用同一上限（历史 JSON indicator 里逐项写的 max 优先）" },
      // ─── 形态：雷达图的几何特征 ───
      { key: "radarShape", label: "雷达形状", type: "select", group: "形态",
        options: [{ label: "多边形", value: "polygon" }, { label: "圆形", value: "circle" }] },
      { key: "splitNumber", label: "网格层数", type: "number", min: 1, max: 20, group: "形态" },
      { key: "radarRadius", label: "半径(%)", type: "number", min: 5, max: 100, group: "形态" },
      { key: "centerX", label: "圆心横向(%)", type: "number", min: 0, max: 100, group: "形态" },
      { key: "centerY", label: "圆心纵向(%)", type: "number", min: 0, max: 100, group: "形态" },
      { key: "startAngle", label: "起始角度", type: "number", min: 0, max: 360, group: "形态", help: "第一个指标轴的角度，默认 90（正上方）" },
      // ─── 网格与轴名 ───
      { key: "showRadarAxisLine", label: "显示辐轴线", type: "toggle", group: "网格与轴名" },
      { key: "radarAxisLineColor", label: "辐轴线颜色", type: "color", group: "网格与轴名", hidden: (c) => c.showRadarAxisLine === false },
      { key: "showSplitLine", label: "显示网格环", type: "toggle", group: "网格与轴名" },
      { key: "splitLineColor", label: "网格环颜色", type: "color", group: "网格与轴名", hidden: (c) => c.showSplitLine === false },
      { key: "showSplitArea", label: "网格交替底色", type: "toggle", group: "网格与轴名" },
      { key: "axisNameColor", label: "指标名颜色", type: "color", group: "网格与轴名" },
      { key: "axisNameFontSize", label: "指标名字号", type: "number", min: 8, max: 40, group: "网格与轴名" },
      { key: "axisNameGap", label: "指标名间距", type: "number", min: 0, max: 60, group: "网格与轴名" },
      // ─── 系列样式 ───
      { key: "radarLineWidth", label: "线条宽度", type: "number", min: 1, max: 10, group: "系列样式" },
      { key: "radarLineType", label: "线条类型", type: "select", group: "系列样式",
        options: [{ label: "实线", value: "solid" }, { label: "虚线", value: "dashed" }, { label: "点线", value: "dotted" }] },
      { key: "showArea", label: "面积填充", type: "toggle", group: "系列样式" },
      // 2026-10-30 假控件修复：未写该键时暗色主题实际用 0.125、亮色用 0.09（写死缺省），
      // 滑块原先显示 0 等于对画面撒谎；defaultValue 按出厂主题（dark）的实际生效值给，
      // 亮色主题的差值写进 help，不让用户去猜。
      { key: "areaOpacity", label: "填充透明度", type: "slider", min: 0, max: 1, step: 0.05, group: "系列样式", defaultValue: 0.125, help: "暗色主题未调过时的实际缺省 0.125、亮色 0.09；拖过之后对所有系列生效", hidden: (c) => c.showArea === false },
      { key: "showSymbol", label: "显示数据点", type: "toggle", group: "系列样式" },
      { key: "symbolType", label: "点形状", type: "select", group: "系列样式", hidden: (c) => c.showSymbol === false,
        options: [
          { label: "圆形", value: "circle" }, { label: "矩形", value: "rect" },
          { label: "三角形", value: "triangle" }, { label: "菱形", value: "diamond" },
        ] },
      { key: "symbolSize", label: "点大小", type: "number", min: 1, max: 30, group: "系列样式", hidden: (c) => c.showSymbol === false },
      // ─── 视觉样式：数值标签（2026-10-30 按柱状图规格接入）─
      // 雷达的标签落在每个指标顶点上，ECharts 出厂就把该顶点的**单个数值**打出来（SSR 实测：
      // 两项指标 [80,60] → 打出 80 与 60）→ 内容确定，不需要「标签内容」档，与散点/极坐标不同。
      // 也不给位置档：落点由指标轴几何决定，手动改会把数字挤进辐轴线。
      ...chartLabelFields({ toggleLabel: "显示各指标数值", colorLabel: "数值颜色", fontSizeLabel: "数值字号" }),
      // ─── 辅助元素：标题 / 图例 / 提示框 ───
      { key: "title", label: "标题", type: "text", group: "辅助元素" },
      { key: "showTitle", label: "显示标题", type: "toggle", group: "辅助元素" },
      { key: "titlePosition", label: "标题位置", type: "select", group: "辅助元素",
        options: [
          { label: "顶部居中", value: "top-center" }, { label: "顶部居左", value: "top-left" }, { label: "顶部居右", value: "top-right" },
          { label: "底部居中", value: "bottom-center" }, { label: "底部居左", value: "bottom-left" }, { label: "底部居右", value: "bottom-right" },
        ] },
      { key: "titleColor", label: "标题颜色", type: "color", group: "辅助元素" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 8, max: 40, group: "辅助元素" },
      { key: "showLegend", label: "显示图例", type: "toggle", group: "辅助元素" },
      { key: "legendPosition", label: "图例位置", type: "select", group: "辅助元素", hidden: (c) => c.showLegend === false,
        options: [
          { label: "底部居中（原样）", value: "" },
          { label: "顶部居中", value: "top-center" }, { label: "顶部居左", value: "top-left" }, { label: "顶部居右", value: "top-right" },
          { label: "底部居中", value: "bottom-center" }, { label: "底部居左", value: "bottom-left" }, { label: "底部居右", value: "bottom-right" },
        ] },
      // 图例样式（2026-10-30 推广为全家族通用项）：雷达缺省就显示图例，故显隐条件与上面一致用 === false。
      { key: "legendColor", label: "图例颜色", type: "color", group: "辅助元素", hidden: (c) => c.showLegend === false },
      { key: "legendFontSize", label: "图例字号", type: "number", min: 8, max: 40, group: "辅助元素", hidden: (c) => c.showLegend === false },
      { key: "showTooltip", label: "显示提示框", type: "toggle", group: "辅助元素" },
      { key: "tooltipTrigger", label: "触发方式", type: "select", group: "辅助元素", hidden: (c) => c.showTooltip === false,
        options: [{ label: "数据项", value: "item" }, { label: "坐标轴", value: "axis" }] },
      // ─── 主题与动效 ───
      { key: "theme", label: "主题", type: "select", options: [{ label: "暗色", value: "dark" }, { label: "亮色", value: "light" }], group: "主题与动效" },
      { key: "backgroundColor", label: "背景色", type: "color", group: "主题与动效" },
      { key: "showAnimation", label: "开启动画", type: "toggle", group: "主题与动效" },
      { key: "animationDuration", label: "动画时长(ms)", type: "number", min: 0, max: 5000, step: 100, group: "主题与动效", hidden: (c) => c.showAnimation === false },
      // ─── 高级：自定义 ECharts option（JSON 逃生舱；逐指标不同上限也在此写 radar.indicator）───
      { key: "option", label: "自定义配置", type: "json", group: "高级" },
    ],
  });
}
