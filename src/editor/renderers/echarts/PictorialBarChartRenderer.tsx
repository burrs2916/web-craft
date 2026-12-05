import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, PALETTE, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import { applyAxisCfg } from "./chartAxisConfig";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** 象形柱图 */
export function PictorialBarChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-pictorialbar"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const categories = (config.categories as string[]) || ["A", "B", "C", "D", "E"];
  const values = (config.values as number[]) || [60, 80, 45, 90, 70];
  // 系列名（成对编辑器 / 接口映射产出的 seriesName 可为数组，取首项）：缺省 = 原写死「数据」
  const seriesName = String(Array.isArray(config.seriesName) ? (config.seriesName[0] ?? "") : (config.seriesName ?? "") || "") || i18n.t("editor:PictorialBarChartRenderer.s_1");
  const max = (config.max as number) ?? 100;
  const symbol = (config.symbol as string) || "rect";
  const symbolRepeat = (config.symbolRepeat as boolean) ?? true;
  // 图形尺寸（2026-10-29 去 JSON 化）：新两键 symbolSizeW/H 优先，历史 symbolSize 数组回落，
  // 两者都没有才用内置默认 [12,6] —— 老实例仍走旧键，画面零变化。
  const legacySymbolSize = Array.isArray(config.symbolSize) ? (config.symbolSize as [number, number]) : null;
  const numOr = (v: unknown, d: number): number => (v == null || v === "" ? d : Number(v));
  const symbolSizeW = numOr(config.symbolSizeW, legacySymbolSize ? Number(legacySymbolSize[0]) : 12);
  const symbolSizeH = numOr(config.symbolSizeH, legacySymbolSize ? Number(legacySymbolSize[1]) : 6);
  const symbolSize: [number, number] = [symbolSizeW, symbolSizeH];
  const symbolMargin = (config.symbolMargin as number) ?? 2;
  // 2026-10-29 象形柱专属项（与发布端 echart-pictorialbar 分支逐 key 同构，缺省 = 原行为）
  const showBackground = (config.showBackground as boolean) ?? true;
  const barBgColor = (config.barBgColor as string) || (isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)");
  const barColor = (config.barColor as string) || PALETTE.primary;
  const symbolClip = (config.symbolClip as boolean) ?? true;
  const showLabel = (config.showLabel as boolean) ?? true;
  const labelPosition = (config.labelPosition as string) || "top";
  const labelColor = (config.labelColor as string) || "";
  const labelFontSizeCfg = config.labelFontSize as number | string | undefined;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const scaledSymbolSize: [number, number] = [
    Math.max(4, Math.round(symbolSize[0] * scale)),
    Math.max(2, Math.round(symbolSize[1] * scale)),
  ];

  const baseOption: Record<string, unknown> = {
    grid: { left: "8%", right: "5%", top: "15%", bottom: "12%", containLabel: true },
    xAxis: {
      type: "category", data: categories,
      axisLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.12)" : "#ccc" } },
      axisTick: { show: false },
      axisLabel: { color: isDark ? "rgba(255,255,255,0.5)" : "#666", fontSize: fs.axisLabel },
    },
    yAxis: {
      type: "value", max,
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { color: isDark ? "rgba(255,255,255,0.4)" : "#999", fontSize: fs.axisLabelSmall },
      splitLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" as const } },
    },
    series: [
      {
        name: i18n.t("editor:PictorialBarChartRenderer.name_2"), type: "pictorialBar", symbol, symbolSize: scaledSymbolSize, symbolBoundingData: max,
        itemStyle: { color: barBgColor },
        data: categories.map(() => max), z: -1,
      },
      {
        name: seriesName, type: "pictorialBar", symbol, symbolRepeat, symbolSize: scaledSymbolSize, symbolMargin, symbolClip,
        itemStyle: {
          color: barColor,
          ...(isDark ? { shadowColor: PALETTE.primary, shadowBlur: 4 } : {}),
        },
        data: values,
        label: {
          show: showLabel, position: labelPosition,
          color: labelColor || (isDark ? "rgba(255,255,255,0.7)" : "#666"),
          fontSize: labelFontSizeCfg != null && labelFontSizeCfg !== "" ? Number(labelFontSizeCfg) : fs.label,
        },
      },
    ].filter((_series, i) => (showBackground || i !== 0)),
  };

  // 坐标系组（类目轴 X + 数值轴 Y，与柱状图同十个键）：与发布端 applyAxisCfg 同构
  applyAxisCfg(config as Record<string, unknown>, baseOption, "cat-value");

  const option = useEchartOptions(config, baseOption, scale);

  return (
    <ChartApiFrame overlay={overlay} status={status}>
    <Box sx={CHART_BOX_SX}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      </Box>
    </ChartApiFrame>
  );
}
