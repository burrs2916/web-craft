import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, PALETTE, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import { applySeriesLabel } from "./chartLabelConfig";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** 线图(航线) */
export function LinesChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-lines"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const mapName = (config.mapName as string) || "china";
  const linesData = (config.linesData as { coords: [number, number][] }[]) || [
    { coords: [[116.46, 39.92], [121.48, 31.22]] },
    { coords: [[116.46, 39.92], [104.06, 30.67]] },
    { coords: [[121.48, 31.22], [113.23, 23.16]] },
  ];
  const pointsData = (config.pointsData as { name: string; value: [number, number] }[]) || [
    { name: i18n.t("editor:LinesChartRenderer.name_1"), value: [116.46, 39.92] }, { name: i18n.t("editor:LinesChartRenderer.name_2"), value: [121.48, 31.22] },
    { name: i18n.t("editor:LinesChartRenderer.name_3"), value: [104.06, 30.67] }, { name: i18n.t("editor:LinesChartRenderer.name_4"), value: [113.23, 23.16] },
  ];
  const effectShow = (config.effectShow as boolean) ?? true;
  // 2026-10-29 航线图专属项（与发布端 echart-lines 分支逐 key 同构，缺省 = 原行为）
  const lineColor = (config.lineColor as string) || PALETTE.primary;
  const lineW = config.lineWidth as number | undefined;
  const lineCurveness = config.lineCurveness as number | undefined;
  const effectPeriod = (config.effectPeriod as number) ?? 6;
  const effectTrail = (config.effectTrail as number) ?? 0.5;
  const effectSymbol = (config.effectSymbol as string) || "arrow";
  const pointSymbolSize = config.pointSymbolSize as number | undefined;
  const showPointLabel = (config.showPointLabel as boolean) ?? true;
  const roamGeo = (config.roam as boolean) ?? true;
  // 2026-10-30 按柱状图「视觉样式组齐全」补齐的四组配色（与发布端 echart-lines 分支逐 key 同构）：
  // 底图区域色 / 边界色 / 高亮色沿用地图已定稿的三个键名；端点色与形状此前固定「同航线色 + 圆点」。
  // 全部「留空 = 原写死值」，因此历史实例画面零变化。
  const pointColor = (config.pointColor as string) || lineColor;
  const pointSymbol = config.pointSymbol ? String(config.pointSymbol) : "";
  const lineOpacityLn = config.lineOpacity != null && config.lineOpacity !== ""
    ? Number(config.lineOpacity)
    // 两端异形修复：编辑区此前恒为 0.6，发布端按主题分叉（暗 0.6 / 亮 0.5）→ 亮色主题下
    // 同一实例画布比发布产物更实一档。统一到发布端口径（暗色实例一字不变）。
    : (isDark ? 0.6 : 0.5);

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    geo: {
      map: mapName, roam: roamGeo,
      label: { fontSize: fs.label },
      itemStyle: {
        areaColor: (config.areaColor as string) || (isDark ? "rgba(0,193,222,0.06)" : "#eee"),
        borderColor: (config.areaBorderColor as string) || (isDark ? "rgba(0,193,222,0.3)" : "#999"),
        ...(isDark ? { shadowColor: "rgba(0,193,222,0.1)", shadowBlur: Math.round(4 * scale) } : {}),
      },
      emphasis: { itemStyle: { areaColor: (config.emphasisColor as string) || "rgba(0,193,222,0.2)" } },
    },
    series: [
      {
        type: "lines", coordinateSystem: "geo", data: linesData,
        lineStyle: { color: lineColor, width: lineW ?? Math.max(1, Math.round(1.5 * scale)), curveness: lineCurveness ?? 0.3, opacity: lineOpacityLn },
        ...(effectShow ? {
          effect: {
            show: true, period: effectPeriod, trailLength: effectTrail,
            symbol: effectSymbol, symbolSize: Math.max(4, Math.round(6 * scale)), color: lineColor,
          },
        } : {}),
      },
      {
        type: "scatter", coordinateSystem: "geo", data: pointsData,
        ...(pointSymbol ? { symbol: pointSymbol } : {}),
        symbolSize: pointSymbolSize ?? Math.max(6, Math.round(10 * scale)),
        itemStyle: { color: pointColor, ...(isDark ? { shadowColor: pointColor, shadowBlur: Math.round(8 * scale) } : {}) },
        label: { show: showPointLabel, position: "right", formatter: "{b}", color: isDark ? "#fff" : "#333", fontSize: fs.label },
      },
    ],
  };

  // 节点标签四项（2026-10-30 按柱状图规格接入，发布端 lines 分支同位置同函数）：
  // 显隐仍由历史键 showPointLabel 在上方构造处决定（两端「显式 false 才关」，这里不碰 show）；
  // 位置/颜色/字号写了哪个才覆盖哪个，一个没写 = 上方写死值（老实例画面零变化）。
  // 施加对象是第 2 条系列（geo 散点节点），航线系列本就没有可标的点标签。
  applySeriesLabel(config as Record<string, unknown>, (baseOption.series as Record<string, unknown>[])[1], {
    positions: ["top", "bottom", "left", "right", "inside"],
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
