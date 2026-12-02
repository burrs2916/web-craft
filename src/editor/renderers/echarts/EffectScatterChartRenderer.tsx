import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, PALETTE, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import { applyAxisCfg } from "./chartAxisConfig";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { applySeriesLabel } from "./chartLabelConfig";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";
import { CHART_LABEL_CONTENTS } from "../../chart/chartCommonFields";
import { scatterNumOrText } from "./ScatterChartRenderer";

/** 涟漪散点图 */
export function EffectScatterChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-effectscatter"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  // 数据优先级（与发布端 echart-effectscatter 分支逐行同构，散点图同门控）：
  // categories+values（X/Y 成对编辑器 / 接口映射）> 历史 data [{name,value:[x,y,z]}] > 内置示例。
  // 数值优先规则复用散点图 scatterNumOrText（数值轴定位需要 number，类目文字保留原文）。
  const EFFECT_SAMPLE: (number | string)[][] = [[10, 20], [30, 40], [50, 60], [70, 30]];
  const cats = Array.isArray(config.categories) ? (config.categories as unknown[]) : [];
  const vals = Array.isArray(config.values) ? (config.values as unknown[]) : [];
  const legacyData = Array.isArray(config.data) ? (config.data as unknown[]) : null;
  let data: unknown[];
  if (cats.length > 0) {
    data = cats.map((c, i) => [scatterNumOrText(c), scatterNumOrText(vals[i])]);
  } else if (legacyData && legacyData.length > 0) data = legacyData;
  else if (config.data != null || config.categories != null) data = []; // 显式清空/空态：不回落示例
  else data = EFFECT_SAMPLE;
  // 系列名（图例/提示框用）：缺省不设 = 原行为
  const seriesName = String(Array.isArray(config.seriesName) ? (config.seriesName[0] ?? "") : (config.seriesName ?? "") || "");
  const symbolSize = (config.symbolSize as number) ?? 15;
  const showEffect = (config.showEffect as boolean) ?? true;
  const rippleBrushType = (config.rippleBrushType as string) || "stroke";
  // 2026-10-29 涟漪散点专属项（与发布端 echart-effectscatter 分支逐 key 同构，缺省 = 原行为）
  const symbolType = (config.symbolType as string) || "circle";
  const rippleScale = (config.rippleScale as number) ?? 3;
  const ripplePeriod = (config.ripplePeriod as number) ?? 4;
  const itemColor = (config.itemColor as string) || PALETTE.primary;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    grid: { left: "8%", right: "5%", top: "15%", bottom: "12%", containLabel: true },
    xAxis: {
      type: "value",
      axisLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.12)" : "#ccc" } },
      axisTick: { show: false },
      axisLabel: { color: isDark ? "rgba(255,255,255,0.4)" : "#999", fontSize: fs.axisLabelSmall },
      splitLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" as const } },
    },
    yAxis: {
      type: "value",
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { color: isDark ? "rgba(255,255,255,0.4)" : "#999", fontSize: fs.axisLabelSmall },
      splitLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" as const } },
    },
    series: [{
      type: "effectScatter", data, symbol: symbolType, symbolSize: Math.max(4, Math.round(symbolSize * scale)),
      ...(seriesName ? { name: seriesName } : {}),
      showEffectOn: showEffect ? "render" : "emphasis",
      rippleEffect: { brushType: rippleBrushType, scale: rippleScale, period: ripplePeriod },
      // 标签缺省显示 + 右侧 + 响应式字号（原观感零变化）；四项由 applySeriesLabel 施加
      label: {
        show: true, formatter: "{b}", position: "right",
        color: isDark ? "rgba(255,255,255,0.7)" : "#666",
        fontSize: fs.label,
      },
      itemStyle: { color: itemColor, shadowBlur: 10, shadowColor: isDark ? `${itemColor}80` : "rgba(0,193,222,0.3)" },
    }],
  };

  // 数值标签（2026-10-30）：点位名称的五档位置此前两端写死 right，现按面板真值施加；
  // 同日第二批补「标签内容」档 —— 本图出厂写的是点名称（上面 formatter: "{b}"），内容档
  // 第一档就是名称 → 只开开关的画面与原图一字不差。
  applySeriesLabel(config as Record<string, unknown>, baseOption.series, {
    positions: ["top", "bottom", "left", "right", "inside"],
    contents: CHART_LABEL_CONTENTS.namedPoint.map((c) => c.value),
  });

  // 坐标系组（双数值轴：两轴各自量程 / 标签色 / 分隔线）：与发布端 applyAxisCfg 同构
  applyAxisCfg(config as Record<string, unknown>, baseOption, "dual-value");

  const option = useEchartOptions(config, baseOption, scale);

  return (
    <ChartApiFrame overlay={overlay} status={status}>
    <Box sx={CHART_BOX_SX}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      </Box>
    </ChartApiFrame>
  );
}
