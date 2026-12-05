import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import { applyAxisCfg } from "./chartAxisConfig";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** 热力图 */
export function HeatmapChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-heatmap"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const xAxisData = (config.xAxisData as string[]) || ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const yAxisData = (config.yAxisData as string[]) || ["Morn", "Noon", "Eve", "Night"];
  const data = (config.data as number[][]) || generateDemoHeatmapData(xAxisData.length, yAxisData.length);
  const min = (config.min as number) ?? 0;
  const max = (config.max as number) ?? 100;
  // 2026-10-29 热力图专属项（与发布端 echart-heatmap 分支逐 key 同构）：
  // 缺省 = 原行为（色标尺默认竖排右侧显示、单元格默认无描边无数字）。
  const showVisualMap = (config.showVisualMap as boolean) ?? true;
  const visualMapOrient = (config.visualMapOrient as string) === "horizontal" ? "horizontal" : "vertical";
  const visualMapColors = String(config.visualMapColors || "")
    .split(",").map((s) => s.trim()).filter((s) => s !== "");
  const showValueLabel = (config.showValueLabel as boolean) ?? false;
  const showSplitArea = (config.showSplitArea as boolean) ?? true;
  const cellBorderWidth = config.cellBorderWidth as number | undefined;
  const cellBorderColor = config.cellBorderColor as string | undefined;
  // 2026-10-29 按柱状图规格补齐：格内数值可配色/字号、单元格可配圆角（此前只有开关 + 描边两项，
  // 深色底上白色小字看不清、方块太硬是用户反馈的两个点）。缺省 = 原行为。
  const cellLabelColor = (config.cellLabelColor as string) || "";
  const cellLabelFontSizeCfg = config.cellLabelFontSize as number | string | undefined;
  const cellBorderRadius = config.cellBorderRadius as number | undefined;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const splitAreaStyle = { show: showSplitArea, areaStyle: { color: isDark ? ["rgba(255,255,255,0.02)", "rgba(255,255,255,0.04)"] : ["rgba(0,0,0,0.02)", "rgba(0,0,0,0.04)"] } };
  const baseOption: Record<string, unknown> = {
    grid: { left: "12%", right: "15%", top: "10%", bottom: "12%" },
    xAxis: {
      type: "category", data: xAxisData,
      axisLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.12)" : "#ccc" } },
      axisTick: { show: false },
      axisLabel: { color: isDark ? "rgba(255,255,255,0.5)" : "#666", fontSize: fs.axisLabel },
      splitArea: splitAreaStyle,
    },
    yAxis: {
      type: "category", data: yAxisData,
      axisLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.12)" : "#ccc" } },
      axisTick: { show: false },
      axisLabel: { color: isDark ? "rgba(255,255,255,0.5)" : "#666", fontSize: fs.axisLabel },
      splitArea: splitAreaStyle,
    },
    visualMap: {
      min, max, calculable: (config.visualMapCalculable as boolean) ?? true,
      orient: visualMapOrient,
      right: 8, top: "center",
      ...(visualMapOrient === "horizontal" ? { left: "center", bottom: 4 } : {}),
      inRange: { color: visualMapColors.length ? visualMapColors : ["#313695", "#4575b4", "#74add1", "#abd9e9", "#e0f3f8", "#ffffbf", "#fee090", "#fdae61", "#f46d43", "#d73027", "#a50026"] },
      textStyle: { color: isDark ? "rgba(255,255,255,0.6)" : "#666", fontSize: fs.subtitle },
    },
    series: [{
      name: i18n.t("editor:HeatmapChartRenderer.name_1"),
      type: "heatmap",
      data,
      label: {
        show: showValueLabel,
        color: cellLabelColor || (isDark ? "rgba(255,255,255,0.7)" : "#333"),
        fontSize: cellLabelFontSizeCfg != null && cellLabelFontSizeCfg !== "" ? Number(cellLabelFontSizeCfg) : fs.label,
      },
      itemStyle: {
        borderWidth: cellBorderWidth ?? 0,
        borderColor: cellBorderColor || "transparent",
        borderRadius: cellBorderRadius ?? 0,
      },
      emphasis: {
        itemStyle: { shadowBlur: 12, shadowColor: isDark ? "rgba(0,193,222,0.4)" : "rgba(0,0,0,0.5)" },
      },
    }],
  };
  // 色标尺可整条关掉（数据本身已带数值标签时，色标尺是多余噪声）
  if (!showVisualMap) delete baseOption.visualMap;
  // 坐标系组（轴显隐 / 轴名 / 类目轴标签色 / 旋转 / 分隔线）：与发布端 applyAxisCfg 同构
  applyAxisCfg(config as Record<string, unknown>, baseOption, "dual-cat");

  const option = useEchartOptions(config, baseOption, scale);

  return (
    <ChartApiFrame overlay={overlay} status={status}>
    <Box sx={CHART_BOX_SX}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      </Box>
    </ChartApiFrame>
  );
}

function generateDemoHeatmapData(xLen: number, yLen: number): number[][] {
  const data: number[][] = [];
  for (let i = 0; i < xLen; i++) {
    for (let j = 0; j < yLen; j++) {
      data.push([i, j, Math.round(Math.random() * 100)]);
    }
  }
  return data;
}
