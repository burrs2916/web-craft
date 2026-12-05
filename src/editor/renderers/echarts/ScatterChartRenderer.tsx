import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, THEME_COLORS, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartData } from "./useChartData";
import { resolveChartApiOverlay, ChartApiOverlay } from "./chartApiEmptyState";
import { applySeriesLabel } from "./chartLabelConfig";
import { CHART_LABEL_CONTENTS, CHART_LABEL_POSITIONS } from "../../chart/chartCommonFields";

/**
 * 散点图 — 对标 sprayv2 工业风格 + 响应式字体
 *
 * 2026-10-29 按柱状图技术规格全量化（与发布端 echarts.ts echart-scatter 分支逐 key 同构）：
 * - 数据：「X / Y」成对可视化编辑（categories=横坐标、values=纵坐标），接口映射产出同键直接可用；
 *   历史 `data: [[x,y],...]` 仍兼容（categories 缺位时回落）。
 * - 气泡维度：sizeFromValue 开启后按每项第 3 位数值映射点大小（散点图的特征能力：第三维度）。
 * - 坐标系：两轴类型/轴名/显隐/取值范围/标签色/旋转/分隔线。
 * - 符号：形状、大小、填充色、透明度、描边色宽。
 * - 辅助与动画走 useEchartOptions 通用层（与柱状图同源）。
 *
 * 全部新键「缺省 = 原行为」门控，历史实例渲染结果零变化。
 */

/** 内置示例（categories/values/data 都缺位时兜底，与历史写死值一致） */
const SCATTER_SAMPLE: number[][] = [
  [10, 8.04], [8, 6.95], [13, 7.58], [9, 8.81], [11, 8.33],
  [14, 9.96], [6, 7.24], [4, 4.26], [12, 10.84], [7, 4.82],
];

/** 数值优先：能转数字就用数字（数值轴定位需要），否则保留原文（类目轴需要） */
export function scatterNumOrText(v: unknown): number | string {
  if (typeof v === "number") return v;
  const t = String(v ?? "").trim();
  if (t === "") return t;
  const n = Number(t);
  return Number.isNaN(n) ? t : n;
}

/**
 * 归一散点数据为 [x, y] 或 [x, y, size] 序列（两端同源规则）：
 *   1. categories 非空 → 与 values 逐项配对（新编辑器 / 接口映射产出）
 *   2. 否则回落历史 data（支持 [[x,y]] / [{x,y}] / [[x,y,size]]）
 */
export function buildScatterData(
  cats: unknown[], vals: unknown[], legacy: unknown,
): unknown[] {
  if (cats.length > 0) {
    return cats.map((c, i) => [scatterNumOrText(c), scatterNumOrText(vals[i])]);
  }
  if (Array.isArray(legacy)) return legacy;
  return SCATTER_SAMPLE;
}

/**
 * 点直径（两端同源）：随组件缩放，最小 4px 防止缩略图上看不见。
 * 发布端镜像见 codegen/components/echarts.ts echart-scatter 分支（契约测试锁）。
 */
export function scatterSymbolSize(symbolSize: number, scale: number): number {
  return Math.max(4, Math.round((Number(symbolSize) || 0) * scale));
}

function numOrUndef(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? undefined : n;
}

export function ScatterChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: mergedCfg, loading, error, isApi, blocked, apiData } = useChartData(config);
  config = mergedCfg;
  const isDark = (config.theme as string) !== "light";

  const dataMode = String(config.dataMode ?? "static");
  const hasStaticData = typeof config.staticData === "string" ? config.staticData.trim() !== "" : Boolean(config.staticData);
  const apiOverlay = resolveChartApiOverlay({ dataMode, isApi, loading, error, blocked, apiData, hasStaticData });
  const showApiEmpty = apiOverlay != null;

  const cats = Array.isArray(config.categories) ? (config.categories as unknown[]) : [];
  const vals = Array.isArray(config.values) ? (config.values as unknown[]) : [];
  const data = showApiEmpty ? [] : buildScatterData(cats, vals, config.data);

  // ── 坐标系（散点是双数值轴图表，两轴都可切类型）──
  const xAxisType = (config.xAxisType as string) || "value";
  const yAxisType = (config.yAxisType as string) || "value";
  const xAxisName = (config.xAxisName as string) || "";
  const yAxisName = (config.yAxisName as string) || "";
  const showXAxis = config.showXAxis as boolean | undefined;
  const showYAxis = config.showYAxis as boolean | undefined;
  const showSplitLine = config.showSplitLine as boolean | undefined;
  const xAxisLabelColor = (config.xAxisLabelColor as string) || "";
  const yAxisLabelColor = (config.yAxisLabelColor as string) || "";
  const axisLabelRotate = numOrUndef(config.axisLabelRotate);
  const xAxisMin = numOrUndef(config.xAxisMin);
  const xAxisMax = numOrUndef(config.xAxisMax);
  const yAxisMin = numOrUndef(config.yAxisMin);
  const yAxisMax = numOrUndef(config.yAxisMax);
  const xAxisData = Array.isArray(config.xAxisData) ? (config.xAxisData as unknown[]) : undefined;

  // ── 符号（散点图的视觉主体）──
  const seriesName = (config.seriesName as string) || i18n.t("editor:ScatterChartRenderer.s_1");
  const symbolType = (config.symbolType as string) || "circle";
  const symbolSize = (config.symbolSize as number) ?? 10;
  const itemColor = (config.itemColor as string) || "";
  const itemOpacity = numOrUndef(config.itemOpacity);
  const itemBorderWidth = numOrUndef(config.itemBorderWidth);
  const itemBorderColor = (config.itemBorderColor as string) || "";
  // 气泡：按每项第 3 位数值映射点大小（散点图第三维度）
  const sizeFromValue = config.sizeFromValue === true;
  const bubbleFactor = numOrUndef(config.bubbleFactor) ?? 1;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const fillColor = itemColor || THEME_COLORS[0];
  const splitLineCfg = {
    ...(showSplitLine === false ? { show: false } : {}),
    lineStyle: { color: isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" as const },
  };

  const axisCommon = (colorCfg: string, fallback: string, fontSize: number) => ({
    axisTick: { show: false },
    axisLabel: {
      color: colorCfg || fallback,
      fontSize,
      ...(axisLabelRotate != null && axisLabelRotate !== 0 ? { rotate: axisLabelRotate } : {}),
    },
  });

  const xAxis: Record<string, unknown> = {
    type: xAxisType,
    ...(xAxisType === "category" && xAxisData ? { data: xAxisData } : {}),
    ...(xAxisName ? { name: xAxisName } : {}),
    axisLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.12)" : "#ccc" } },
    ...axisCommon(xAxisLabelColor, isDark ? "rgba(255,255,255,0.5)" : "#666", fs.axisLabel),
    splitLine: splitLineCfg,
    ...(xAxisMin != null ? { min: xAxisMin } : {}),
    ...(xAxisMax != null ? { max: xAxisMax } : {}),
    ...(showXAxis === false ? { show: false } : {}),
  };
  const yAxis: Record<string, unknown> = {
    type: yAxisType,
    ...(yAxisType === "category" && xAxisData ? { data: xAxisData } : {}),
    ...(yAxisName ? { name: yAxisName } : {}),
    axisLine: { show: false },
    ...axisCommon(yAxisLabelColor, isDark ? "rgba(255,255,255,0.4)" : "#999", fs.axisLabelSmall),
    splitLine: splitLineCfg,
    ...(yAxisMin != null ? { min: yAxisMin } : {}),
    ...(yAxisMax != null ? { max: yAxisMax } : {}),
    ...(showYAxis === false ? { show: false } : {}),
  };

  const seriesItem: Record<string, unknown> = {
    name: seriesName,
    type: "scatter",
    symbol: symbolType,
    symbolSize: sizeFromValue
      ? (val: unknown[]) => Math.max(1, (Number(val?.[2]) || 0) * bubbleFactor)
      : scatterSymbolSize(symbolSize, scale),
    data,
    itemStyle: {
      color: fillColor,
      ...(itemOpacity != null ? { opacity: itemOpacity } : {}),
      ...(itemBorderWidth != null ? { borderWidth: itemBorderWidth } : {}),
      ...(itemBorderColor ? { borderColor: itemBorderColor } : {}),
      ...(isDark ? { shadowColor: fillColor, shadowBlur: 8 } : {}),
    },
    emphasis: {
      itemStyle: { shadowBlur: 16, shadowColor: fillColor, borderColor: "#fff", borderWidth: 2 },
      scale: 1.5,
    },
  };

  const baseOption: Record<string, unknown> = {
    grid: { left: "8%", right: "5%", top: "15%", bottom: "12%", containLabel: true },
    xAxis,
    yAxis,
    series: [seriesItem],
  };

  // 数值标签（2026-10-30 按柱状图规格接入）：本图数据项是 [x,y] 两元组 → 带「标签内容」档。
  // 没写任何标签键时 applySeriesLabel 对 series 一个键都不加（原画面零变化），与发布端
  // echart-scatter 分支的同名调用逐 key 同构。
  applySeriesLabel(config as Record<string, unknown>, baseOption.series, {
    positions: CHART_LABEL_POSITIONS.point.map((p) => p.value),
    contents: CHART_LABEL_CONTENTS.xy.map((c) => c.value),
  });

  const option = useEchartOptions(config, baseOption, scale);

  const dataStatus = showApiEmpty
    ? null
    : !isApi
      ? null
      : loading
        ? { label: i18n.t("editor:ScatterChartRenderer.label_2"), color: "rgba(33,150,243,0.92)" }
        : error
          ? { label: i18n.t(`editor:ScatterChartRenderer.t_3`, { p0: error }), color: "rgba(211,47,47,0.92)" }
          : blocked
            ? { label: i18n.t("editor:ScatterChartRenderer.label_4"), color: "rgba(237,108,2,0.92)" }
            : { label: i18n.t("editor:ScatterChartRenderer.label_5"), color: "rgba(46,160,67,0.92)" };

  return (
    <Box sx={{ ...CHART_BOX_SX, position: "relative" }}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      {apiOverlay && <ChartApiOverlay state={apiOverlay} />}
      {dataStatus && (
        <Box
          sx={{
            position: "absolute", left: 8, bottom: 8, px: 1, py: 0.25, borderRadius: 1,
            fontSize: 11, lineHeight: 1.4, color: "#fff", bgcolor: dataStatus.color,
            display: "flex", alignItems: "center", gap: 0.5, pointerEvents: "none", zIndex: 2, maxWidth: "92%",
          }}
        >
          {loading && <CircularProgress size={12} sx={{ color: "#fff" }} />}
          <span>{dataStatus.label}</span>
        </Box>
      )}
    </Box>
  );
}
