import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { applySeriesLabel } from "./chartLabelConfig";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** 主题河流图 */
export function ThemeRiverChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-themeriver"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const data = (config.data as [string, number, string][]) || [
    ["2024-01", 10, "A"], ["2024-01", 15, "B"], ["2024-01", 8, "C"],
    ["2024-02", 12, "A"], ["2024-02", 18, "B"], ["2024-02", 10, "C"],
    ["2024-03", 15, "A"], ["2024-03", 12, "B"], ["2024-03", 14, "C"],
    ["2024-04", 18, "A"], ["2024-04", 8, "B"], ["2024-04", 16, "C"],
    ["2024-05", 14, "A"], ["2024-05", 20, "B"], ["2024-05", 12, "C"],
  ];

  // 2026-10-29 主题河流专属项（与发布端 echart-themeriver 分支逐 key 同构，缺省 = 原行为）
  const singleAxisType = (config.singleAxisType as string) || "time";
  const boundaryGap = (config.boundaryGap as boolean) ?? false;
  const legendUntouched = config.showLegend == null && config.legendPosition == null;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    ...(legendUntouched ? {
      legend: {
        bottom: 0,
        // 图例样式（2026-10-30 全家族通用）：非空才覆盖缺省值，缺省 = 原写死值（老实例零变化）。
        textStyle: { color: (config.legendColor as string) || (isDark ? "rgba(255,255,255,0.7)" : "#666"), fontSize: config.legendFontSize != null && config.legendFontSize !== "" ? Number(config.legendFontSize) : fs.legend },
      },
    } : {}),
    singleAxis: {
      type: singleAxisType as "time" | "category",
      ...(singleAxisType === "category" ? { data: Array.from(new Set(data.map((d) => String(d[0])))) } : {}),
      boundaryGap,
      bottom: "12%",
      // 时间轴标签旋转（2026-10-29 两端同形）：发布端 echart-themeriver 分支一直在认
      // cfg.xAxisLabelRotate，编辑区此前写死不转 → 面板该项只有发布页生效、画布没反应。
      // 门控与发布端 mkAxisLabelRotate 同口径：空/undefined → 0 度（原行为）。
      axisLabel: { color: isDark ? "rgba(255,255,255,0.5)" : "#999", fontSize: fs.axisLabelSmall, rotate: config.xAxisLabelRotate == null || config.xAxisLabelRotate === "" ? 0 : Number(config.xAxisLabelRotate) },
      axisLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.12)" : "#ddd" } },
    },
    series: [{
      type: "themeRiver", data,
      emphasis: { itemStyle: { shadowBlur: 20, shadowColor: isDark ? "rgba(0,193,222,0.4)" : "rgba(0,0,0,0.5)" } },
      // 标签缺省关（原行为）；显隐/颜色/字号由下方 applySeriesLabel 按面板真值施加
      label: { show: false },
    }],
  };

  // 数值标签（2026-10-30 按柱状图规格基座化）：与发布端 echart-themeriver 分支同一个 applySeriesLabel
  applySeriesLabel(config as Record<string, unknown>, baseOption.series);

  const option = useEchartOptions(config, baseOption, scale);

  return (
    <ChartApiFrame overlay={overlay} status={status}>
    <Box sx={CHART_BOX_SX}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      </Box>
    </ChartApiFrame>
  );
}
