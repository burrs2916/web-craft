/**
 * 折线图配置生成函数
 * 根据 LineChartConfig 生成 ECharts option，3种模式独立处理
 */

import type { EChartsOption } from "echarts";
import type { AuxiliaryConfig, LineChartConfig } from "./LineChartConfig";

// ─── 工具函数 ───────────────────────────────────────────────────────────────

/** 判断模式优先级 */
export function detectMode(config: LineChartConfig): "polar" | "sparkline" | "normal" {
  if (config.coordinate.polarEnable) return "polar";
  if (config.coordinate.sparklineGrids?.length) return "sparkline";
  return "normal";
}

/** Dataset 数据自动推断系列 */
export function inferSeriesFromDataset(source: (string | number)[][], seriesStyle: LineChartConfig["seriesStyle"]) {
  const firstRow = source[0];
  const isHeader = Array.isArray(firstRow) && firstRow.every(c => typeof c === "string");
  const headers = isHeader ? firstRow as string[] : [];
  const dataRows = isHeader ? source.slice(1) : source;
  
  // 找出数值列索引
  const numericColIndices: number[] = [];
  for (let col = 1; col < headers.length; col++) {
    const allNumeric = dataRows.length > 0 && dataRows.every(row =>
      typeof (row as unknown[])[col] === "number"
    );
    if (allNumeric) numericColIndices.push(col);
  }
  
  // 生成系列配置
  return numericColIndices.map(col => ({
    name: headers[col] || `系列${col}`,
    type: "line",
    datasetIndex: 0,
    seriesLayoutBy: "column",
    encode: { x: 0, y: col },
    smooth: seriesStyle.smooth ?? false,
    symbol: seriesStyle.symbol ?? "circle",
    symbolSize: seriesStyle.symbolSize ?? 6,
    lineStyle: seriesStyle.lineStyle ?? { width: 2 },
    areaStyle: seriesStyle.areaStyle ?? false,
    stack: seriesStyle.stack,
    step: seriesStyle.step,
  }));
}

// ─── 标题 / 图例 二维位置解码（与发布端 echarts.ts applyCommonOptions 同源）───
type VPos = "top" | "bottom";
type HPos = "left" | "center" | "right";

function decodeTitlePosition(pos?: string): { v: VPos; h: HPos } {
  const p = pos ?? "";
  const v: VPos = p.indexOf("bottom") === 0 ? "bottom" : "top";
  const seg = p.split("-")[1];
  const h: HPos = seg === "left" || seg === "right" || seg === "center" ? seg : "center";
  return { v, h };
}

function decodeLegendPosition(pos?: string): { v: VPos; h: HPos } {
  const p = pos ?? "";
  let v: VPos = "top";
  let h: HPos = "center";
  if (p.indexOf("bottom") === 0) v = "bottom";
  else if (p === "left" || p === "right") { v = "top"; h = p; }
  const seg = p.split("-")[1];
  if (seg === "left" || seg === "right" || seg === "center") h = seg;
  return { v, h };
}

function buildTitleBlock(aux: AuxiliaryConfig | undefined, isDark: boolean, scale: number): Record<string, unknown> {
  if (!aux || aux.showTitle === false || !aux.title) return {};
  const { v, h } = decodeTitlePosition(aux.titlePosition);
  const tObj: Record<string, unknown> = {
    text: String(aux.title),
    textStyle: {
      color: aux.titleColor ? String(aux.titleColor) : (isDark ? "#fff" : "#333"),
      fontSize: aux.titleFontSize != null ? Math.round(aux.titleFontSize) : Math.round(14 * scale),
      fontWeight: 600,
    },
  };
  if (v === "bottom") tObj.bottom = 8; else tObj.top = 8;
  if (h === "center") tObj.left = "center";
  else if (h === "right") tObj.right = 0;
  else tObj.left = 0;
  return { title: tObj };
}

function buildLegendBlock(
  aux: AuxiliaryConfig | undefined,
  seriesNames: string[] | undefined,
  isDark: boolean,
  scale: number,
): Record<string, unknown> {
  if (!aux || aux.showLegend !== true) return {};
  const { v: lv, h: lh } = decodeLegendPosition(aux.legendPosition);
  const legendC: Record<string, unknown> = {
    show: true,
    data: seriesNames,
    type: "scroll",
    textStyle: { color: isDark ? "rgba(255,255,255,0.7)" : "#4a5568", fontSize: Math.round(11 * scale) },
  };
  if (lv === "bottom") legendC.bottom = 0; else legendC.top = 0;
  if (lh === "center") legendC.left = "center";
  else if (lh === "right") legendC.right = 0;
  else legendC.left = 0;
  // 与标题落同一条垂直边时，图例水平推到对侧，避免文字重叠（镜像发布端 applyCommonOptions）
  const { v: tv } = decodeTitlePosition(aux.titlePosition);
  if (aux.showTitle !== false && aux.title && lv === tv) {
    delete legendC.left;
    legendC.right = 0;
  }
  return { legend: legendC };
}

// ─── Normal 模式配置生成 ───────────────────────────────────────────────────────

export function buildNormalModeConfig(
  config: LineChartConfig,
  isDark: boolean,
  scale: number
): EChartsOption {
  const { data, axis, seriesStyle, auxiliary } = config;
  
  // 轴样式配置（工业主题）
  const axisLineStyle = { color: isDark ? "#4a5568" : "#cbd5e0", width: 1 };
  const splitLineStyle = { color: isDark ? "#2d3748" : "#e2e8f0", type: "dashed" as const };
  const axisLabelStyle = {
    color: isDark ? "#a0aec0" : "#4a5568",
    fontSize: Math.round(12 * scale),
  };
  
  // ─── Dataset 模式 ────────────────────────────────────────
  if (data.datasetSource) {
    return {
      dataset: {
        source: data.datasetSource,
        transform: data.datasetTransform,
      },
      grid: {
        left: Math.round(30 * scale),
        right: Math.round(10 * scale),
        top: Math.round(45 * scale),
        bottom: auxiliary?.showDataZoom ? "22%" : Math.round(25 * scale),
        borderWidth: 1,
        borderColor: isDark ? "#2d3748" : "#e2e8f0",
      },
      xAxis: [{
        type: "category" as const,
        boundaryGap: false,
        axisLine: { lineStyle: axisLineStyle },
        axisTick: { show: false },
        axisLabel: axisLabelStyle,
      }],
      yAxis: [{
        type: "value" as const,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { ...axisLabelStyle, fontSize: Math.round(10 * scale) },
        splitLine: { lineStyle: splitLineStyle },
      }],
      series: inferSeriesFromDataset(data.datasetSource, seriesStyle) as unknown as EChartsOption["series"],
      ...(auxiliary?.showTooltip ? { tooltip: { trigger: "axis" } } : {}),
      ...(auxiliary?.showLegend ? { legend: { show: true } } : {}),
      ...(auxiliary?.showDataZoom ? {
        dataZoom: [{ type: auxiliary.dataZoomType ?? "slider", xAxisIndex: 0 }],
      } : {}),
    };
  }
  
  // ─── 直接数据模式 ────────────────────────────────────────
  const xAxisType = axis?.xAxisType ?? "category";
  const yAxisType = axis?.yAxisType ?? "value";
  // 百分比堆叠（2026-10-29）：stack="percent" → 按类目把各系列数值归一为 100（仅渲染层缩放，不改存值），
  // 出图 stack 用 "total"；与柱状图 BarChartRenderer isPercent 同公式，发布端镜像见 codegen line-stacked isPercentL。
  // 其余 stack 值 = 原行为，老实例零变化。
  const isPercent = seriesStyle.stack === "percent";
  const stackOut = isPercent ? "total" : seriesStyle.stack;
  let displaySeries = data.seriesData ?? [];
  if (isPercent) {
    const catSums = (displaySeries[0] ?? []).map((_, ci) => {
      let s = 0;
      for (const d of displaySeries) s += Number(d[ci]) || 0;
      return s || 1;
    });
    displaySeries = displaySeries.map((d) => d.map((v, ci) => ((Number(v) || 0) / catSums[ci]) * 100));
  }
  // 2026-10-29 面板补齐（与柱状图同键）：类目标签色（catLabelColor 非空覆盖主题默认，再叠 rotate）、
  // 数值轴标签色（valueLabelColor）。缺省 = 同一 axisLabelStyle 引用，对象形状与原实现一致，零回归。
  const catBaseLabel = axis?.catLabelColor ? { ...axisLabelStyle, color: String(axis.catLabelColor) } : axisLabelStyle;
  const catAxisLabel = axis?.xAxisLabelRotate ? { ...catBaseLabel, rotate: axis.xAxisLabelRotate } : catBaseLabel;
  const valLabelStyle = axis?.valueLabelColor ? { ...axisLabelStyle, color: String(axis.valueLabelColor) } : axisLabelStyle;
  
  return {
    grid: {
      left: Math.round(30 * scale),
      right: Math.round(10 * scale),
      top: Math.round(45 * scale),
      bottom: auxiliary?.showDataZoom ? "22%" : Math.round(25 * scale),
      borderWidth: 1,
      borderColor: isDark ? "#2d3748" : "#e2e8f0",
    },
    xAxis: [{
      type: xAxisType as "category" | "value" | "time" | "log",
      // time 和 value 类型不需要 data 属性（由 series 的二维数据驱动）
      ...(xAxisType === "category" ? { data: data.xAxisData } : {}),
      name: axis?.xAxisName,
      nameLocation: "middle" as const,
      nameGap: 30,
      nameTextStyle: { color: isDark ? "#a0aec0" : "#4a5568", fontSize: Math.round(11 * scale) },
      ...(xAxisType === "time" && axis?.xAxisFormat ? { axisLabel: { formatter: axis.xAxisFormat } } : {}),
      ...(axis?.xAxisBreaks?.length && (xAxisType === "value" || xAxisType === "time") ? {
        breaks: axis.xAxisBreaks,
        breakArea: { show: true },
      } : {}),
      boundaryGap: false,
      ...(axis?.showXAxis === false ? { show: false } : {}), // 轴显隐（面板补齐）：缺省 = 原行为
      axisLine: { lineStyle: axisLineStyle },
      axisTick: { show: false },
      // 2026-10-29 诚实性修复：原 rotate 走条件展开后被本行静态 axisLabel 同名键覆盖（死代码），
      // 编辑区不转、发布端（codegen rotate IIFE）转 → 两端不同形。改为合并进最终 axisLabel；
      // 阶段3 再叠 catLabelColor（catAxisLabel 预组合：默认色 → 标签色 → rotate）。缺省 = 原对象形状。
      axisLabel: catAxisLabel,
    }] as unknown as EChartsOption["xAxis"],
    yAxis: (axis?.secondYAxis ? [
      {
        type: yAxisType as "value" | "log" | "category",
        position: "left" as const,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { ...axisLabelStyle, fontSize: Math.round(10 * scale) },
        splitLine: { lineStyle: splitLineStyle },
      },
      {
        type: axis.secondYAxis.type as "value" | "log",
        name: axis.secondYAxis.name,
        position: axis.secondYAxis.position ?? "right" as const,
        axisLine: { show: true, lineStyle: axisLineStyle },
        axisTick: { show: false },
        axisLabel: { ...axisLabelStyle, fontSize: Math.round(10 * scale) },
        splitLine: { show: false },
      },
    ] : [{
      type: yAxisType as "value" | "log" | "category",
      data: yAxisType === "category" ? axis?.yAxisCategoryData ?? data.xAxisData : undefined,
      name: axis?.yAxisName,
      nameLocation: "middle" as const,
      nameGap: 40,
      nameTextStyle: { color: isDark ? "#a0aec0" : "#4a5568", fontSize: Math.round(11 * scale) },
      min: axis?.yAxisMin,
      max: axis?.yAxisMax,
      ...(axis?.yAxisFormat ? { axisLabel: { formatter: axis.yAxisFormat } } : {}),
      inverse: yAxisType === "category",
      ...(axis?.yAxisBreaks?.length && (yAxisType === "value" || yAxisType === "log") ? {
        breaks: axis.yAxisBreaks,
        breakArea: { show: true },
      } : {}),
      ...(axis?.showYAxis === false ? { show: false } : {}), // 轴显隐（面板补齐）：缺省 = 原行为
      axisLine: { show: yAxisType === "category" },
      axisTick: { show: yAxisType === "category" },
      axisLabel: { ...valLabelStyle, fontSize: Math.round(10 * scale) },
      splitLine: { show: yAxisType !== "category" && axis?.showSplitLine !== false, lineStyle: splitLineStyle },
    }]) as unknown as EChartsOption["yAxis"],
    series: displaySeries.map((seriesData, i) => {
      // 2026-10-29 逐系列配色：seriesColors[i] 非空 → 覆盖该系列线/点/面积色；
      // 空/缺省 → 全局 lineStyle.lineColor → 默认调色板（老实例零变化）。发布端镜像见 codegen line-stacked。
      const scRaw = (seriesStyle.seriesColors ?? [])[i];
      const sc = scRaw != null && scRaw !== "" ? String(scRaw) : undefined;
      const baseLine = seriesStyle.lineStyle ?? { width: 2 };
      const baseArea = seriesStyle.areaStyle ?? false;
      const areaVal = !baseArea ? false
        : !sc ? baseArea
        : { ...(typeof baseArea === "object" ? baseArea : { opacity: 0.25 }), color: sc };
      return {
      name: data.seriesNames?.[i] ?? `系列${i + 1}`,
      type: "line" as const,
      data: seriesData,
      smooth: seriesStyle.smooth ?? false,
      symbol: seriesStyle.symbol ?? "circle",
      symbolSize: seriesStyle.symbolSize ?? 6,
      lineStyle: sc ? { ...baseLine, color: sc } : baseLine,
      itemStyle: sc ? { color: sc } : undefined,
      areaStyle: areaVal,
      stack: stackOut,
      step: seriesStyle.step,
      connectNulls: seriesStyle.connectNulls ?? false,
      ...(seriesStyle.showEndLabel ? {
        endLabel: {
          show: true,
          formatter: "{a}",
          color: isDark ? "#fff" : "#333",
          fontSize: Math.round(11 * scale),
        },
      } : {}),
      xAxisIndex: 0,
      yAxisIndex: axis?.secondYAxis ? (i === 0 ? 0 : 1) : 0,
      // markLines 只加到第一个 series
      ...(i === 0 && auxiliary?.markLines?.length ? {
        markLine: {
          data: auxiliary.markLines.map(m => ({
            name: m.name,
            yAxis: m.yAxis,
            xAxis: m.xAxis,
            type: m.type,
          })),
        },
      } : {}),
      };
    }) as unknown as EChartsOption["series"],
    ...(auxiliary?.showTooltip ? {
      tooltip: {
        trigger: auxiliary.tooltipTrigger ?? "axis",
        backgroundColor: isDark ? "rgba(10,20,40,0.92)" : "rgba(255,255,255,0.95)",
        borderColor: isDark ? "rgba(0,193,222,0.35)" : "#e2e8f0",
        textStyle: { color: isDark ? "#fff" : "#333", fontSize: Math.round(12 * scale) },
      },
    } : {}),
    ...buildTitleBlock(auxiliary, isDark, scale),
    ...buildLegendBlock(auxiliary, data.seriesNames, isDark, scale),
    ...(auxiliary?.showDataZoom ? {
      dataZoom: [{ type: auxiliary.dataZoomType ?? "slider", xAxisIndex: 0 }],
    } : {}),
    ...(auxiliary?.animation === false ? { animation: false } : {}),
    // 动画时长（2026-10-29 面板补齐）：非空生效，与 useEchartOptions/codegen 通用块同门控；缺省 = 原行为
    ...(auxiliary?.animationDuration != null && auxiliary?.animationDuration !== "" ? { animationDuration: Number(auxiliary.animationDuration) } : {}),
    ...(auxiliary?.visualMapPieces ? {
      visualMap: {
        show: false,
        pieces: auxiliary.visualMapPieces,
        seriesIndex: 0,
      },
    } : {}),
  };
}

// ─── Polar 模式配置生成 ───────────────────────────────────────────────────────

export function buildPolarModeConfig(
  config: LineChartConfig,
  isDark: boolean,
  scale: number
): EChartsOption {
  const { data, seriesStyle, coordinate, auxiliary } = config;
  
  const axisLineStyle = { color: isDark ? "#4a5568" : "#cbd5e0", width: 1 };
  const splitLineStyle = { color: isDark ? "#2d3748" : "#e2e8f0", type: "dashed" as const };
  const axisLabelStyle = {
    color: isDark ? "#a0aec0" : "#4a5568",
    fontSize: Math.round(12 * scale),
  };
  
  return {
    polar: {
      center: ["50%", "50%"],
      radius: coordinate.polarRadius ?? ["0%", "75%"],
    },
    angleAxis: {
      type: "value" as const,
      startAngle: 0,
      splitLine: { lineStyle: splitLineStyle },
      axisLine: { lineStyle: axisLineStyle },
      axisLabel: axisLabelStyle,
    },
    radiusAxis: {
      type: "value" as const,
      splitLine: { lineStyle: splitLineStyle },
      axisLine: { lineStyle: axisLineStyle },
      axisLabel: axisLabelStyle,
    },
    series: (data.seriesData ?? []).map((seriesData, i) => ({
      name: data.seriesNames?.[i] ?? `系列${i + 1}`,
      type: "line" as const,
      coordinateSystem: "polar" as const,
      data: seriesData as (number | [number, number])[],
      smooth: seriesStyle.smooth ?? false,
      symbol: seriesStyle.symbol ?? "circle",
      symbolSize: seriesStyle.symbolSize ?? 6,
      lineStyle: seriesStyle.lineStyle ?? { width: 2 },
      areaStyle: seriesStyle.areaStyle ?? false,
      stack: seriesStyle.stack,
      step: seriesStyle.step,
    })) as unknown as EChartsOption["series"],
    ...buildTitleBlock(auxiliary, isDark, scale),
    ...(auxiliary?.showTooltip ? { tooltip: { trigger: "axis" } } : {}),
    ...buildLegendBlock(auxiliary, data.seriesNames, isDark, scale),
  };
}

// ─── Sparkline 模式配置生成 ───────────────────────────────────────────────────────

export function buildSparklineModeConfig(
  config: LineChartConfig
): EChartsOption {
  const { data, seriesStyle, coordinate } = config;
  
  const grids = coordinate.sparklineGrids ?? [];
  const seriesData = data.seriesData ?? [];
  
  return {
    grid: grids.map(g => ({
      left: g.left,
      top: g.top,
      width: g.width,
      height: g.height,
      borderWidth: 0,
      containLabel: false,
    })),
    xAxis: grids.map(() => ({
      type: "category" as const,
      show: false,
      data: data.xAxisData,
    })),
    yAxis: grids.map(() => ({
      type: "value" as const,
      show: false,
    })),
    series: seriesData.map((seriesData, i) => ({
      name: data.seriesNames?.[i] ?? `系列${i + 1}`,
      type: "line" as const,
      data: seriesData as number[],
      smooth: seriesStyle.smooth ?? false,
      symbol: "none" as const,
      lineStyle: seriesStyle.lineStyle ?? { width: 1 },
      areaStyle: seriesStyle.areaStyle ?? false,
      xAxisIndex: i,
      yAxisIndex: i,
    })) as unknown as EChartsOption["series"],
  };
}

// ─── 主配置生成函数 ───────────────────────────────────────────────────────────────

export function buildLineChartOption(
  config: LineChartConfig,
  isDark: boolean,
  scale: number
): EChartsOption {
  const mode = detectMode(config);
  
  switch (mode) {
    case "polar":
      return buildPolarModeConfig(config, isDark, scale);
    case "sparkline":
      return buildSparklineModeConfig(config);
    case "normal":
      return buildNormalModeConfig(config, isDark, scale);
  }
}