import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, PALETTE, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { applyAxisStyleColors } from "./chartLinkStyleConfig";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** 平行坐标图 */
export function ParallelChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-parallel"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const parallelAxis = (config.parallelAxis as { dim: number; name: string; min?: number; max?: number; type?: string; data?: string[] }[]) || [
    { dim: 0, name: "Price" }, { dim: 1, name: "Net Weight" },
    { dim: 2, name: "Amount" }, { dim: 3, name: "Score", min: 0, max: 100 },
  ];
  const data = (config.data as number[][]) || [
    [12.99, 100, 82, 77], [9.99, 80, 77, 69], [20, 120, 60, 85],
    [15, 110, 71, 72], [30, 150, 90, 88],
  ];

  // 2026-10-29 平行坐标专属项（与发布端 echart-parallel 分支逐 key 同构，缺省 = 原行为）
  const smoothLine = (config.smooth as boolean) ?? true;
  const paLineWidth = config.lineWidth as number | undefined;
  const paLineOpacity = config.lineOpacity as number | undefined;
  const paLineColor = (config.lineColor as string) || PALETTE.primary;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    parallel: {
      left: "8%", right: "5%", top: Math.round(30 * scale), bottom: Math.round(30 * scale),
      parallelAxisDefault: {
        axisLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.12)" : "#ddd" } },
        axisLabel: { color: isDark ? "rgba(255,255,255,0.5)" : "#999", fontSize: fs.axisLabel },
        axisTick: { lineStyle: { color: isDark ? "rgba(255,255,255,0.12)" : "#ddd" } },
        name: { textStyle: { color: isDark ? "rgba(255,255,255,0.6)" : "#666", fontSize: fs.axisLabelSmall } },
      },
    },
    series: [{
      type: "parallel",
      lineStyle: { width: paLineWidth ?? Math.max(1, Math.round(2 * scale)), opacity: paLineOpacity ?? 0.6, color: paLineColor },
      data,
      emphasis: { lineStyle: { width: Math.max(2, Math.round(4 * scale)), shadowColor: PALETTE.primary, shadowBlur: Math.round(8 * scale) } },
      smooth: smoothLine,
    }],
    parallelAxis,
  };

  // 维度轴样式三键（2026-10-30 按柱状图规格补齐）：轴线 / 刻度标签 / 维度名称的颜色的确都是
  // parallelAxisDefault 一处的属性（一根 = 全部根），与「坐标系」组那十项不是同一形态 —— 本图没有
  // xAxis/yAxis，套 applyAxisCfg 会得到一堆改了没反应的轴量程假控件，所以另给这三项。
  {
    const paParallel = baseOption.parallel as Record<string, unknown>;
    applyAxisStyleColors(config as Record<string, unknown>, paParallel.parallelAxisDefault);
  }

  const option = useEchartOptions(config, baseOption, scale);

  return (
    <ChartApiFrame overlay={overlay} status={status}>
    <Box sx={CHART_BOX_SX}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      </Box>
    </ChartApiFrame>
  );
}
