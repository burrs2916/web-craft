import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, PALETTE, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import { applyAxisCfg } from "./chartAxisConfig";
import { applySeriesAnnotation, ANNOTATION_DIM_INDEX } from "./chartAnnotationConfig";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** 箱线图 */
export function BoxplotChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-boxplot"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const categories = (config.categories as string[]) || ["A", "B", "C", "D", "E"];
  const data = (config.data as number[][]) || [
    [655, 850, 940, 980, 1070], [760, 800, 845, 885, 960],
    [620, 750, 810, 870, 950], [670, 780, 830, 910, 990],
    [730, 850, 920, 960, 1020],
  ];
  const outliers = (config.outliers as number[][]) || [];
  // 2026-10-29 箱线图专属项（与发布端 echart-boxplot 分支逐 key 同构，缺省 = 原行为）
  const boxColor = (config.boxColor as string) || "rgba(0,193,222,0.25)";
  // ECharts 箱线语义：上半箱体 color / 下半箱体 color0。留空 = 与上半同色（原行为）。
  const boxColor0 = (config.boxColor0 as string) || "";
  const boxWidthCfg = (config.boxWidth as string) || "";
  const boxMaxWidthCfg = config.boxMaxWidth as number | string | undefined;
  const boxBorderColor = (config.boxBorderColor as string) || PALETTE.primary;
  const boxBorderWidth = (config.boxBorderWidth as number) ?? 2;
  const outlierColor = (config.outlierColor as string) || "#F57474";
  const outlierSymbol = (config.outlierSymbol as string) || "circle";
  const outlierSizeCfg = config.outlierSize as number | undefined;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    grid: { left: "8%", right: "5%", top: "15%", bottom: "12%", containLabel: true },
    xAxis: {
      type: "category", data: categories,
      axisLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.12)" : "#ccc" } },
      axisTick: { show: false },
      axisLabel: { color: isDark ? "rgba(255,255,255,0.5)" : "#666", fontSize: fs.axisLabel },
    },
    yAxis: {
      type: "value",
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { color: isDark ? "rgba(255,255,255,0.4)" : "#999", fontSize: fs.axisLabelSmall },
      splitLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" as const } },
    },
    series: [
      {
        name: i18n.t("editor:BoxplotChartRenderer.name_1"), type: "boxplot", data,
        ...(boxWidthCfg ? { barWidth: boxWidthCfg } : {}),
        ...(boxMaxWidthCfg != null && boxMaxWidthCfg !== "" && Number(boxMaxWidthCfg) > 0 ? { barMaxWidth: Number(boxMaxWidthCfg) } : {}),
        itemStyle: {
          color: boxColor, color0: boxColor0 || boxColor,
          borderColor: boxBorderColor, borderWidth: boxBorderWidth,
          ...(isDark ? { shadowColor: PALETTE.primary, shadowBlur: 4 } : {}),
        },
      },
      ...(outliers.length > 0 ? [{
        name: i18n.t("editor:BoxplotChartRenderer.name_2"), type: "scatter", data: outliers,
        symbol: outlierSymbol,
        symbolSize: outlierSizeCfg != null ? outlierSizeCfg : Math.max(4, Math.round(8 * scale)),
        itemStyle: { color: outlierColor, ...(isDark ? { shadowColor: outlierColor, shadowBlur: 6 } : {}) },
      }] : []),
    ],
  };

  // 坐标系组（与发布端 applyAxisCfg 同构）
  applyAxisCfg(config as Record<string, unknown>, baseOption, "cat-value");
  // 数值标注（markPoint 体系；箱体系列本身没有原生 label —— 见 echart-label-ssr C 条）。
  // 缺省 showAnnotation 未写 = 一个键都不加；与发布端 echart-boxplot 分支同门控同构造。
  applySeriesAnnotation(config as Record<string, unknown>, (baseOption.series as Record<string, unknown>[])[0], {
    dims: ANNOTATION_DIM_INDEX.box,
    defaultDim: "median",
    defaultColor: isDark ? "rgba(255,255,255,0.85)" : "#333",
    defaultFontSize: fs.label,
  });

  const option = useEchartOptions(config, baseOption, scale);

  return (
    <ChartApiFrame overlay={overlay} status={status}>
    <Box sx={CHART_BOX_SX}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      </Box>
    </ChartApiFrame>
  );
}
