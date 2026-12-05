import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import { applyAxisCfg } from "./chartAxisConfig";
import { applySeriesAnnotation, ANNOTATION_DIM_INDEX } from "./chartAnnotationConfig";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** K线图 */
export function CandlestickChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-candlestick"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const xAxisData = (config.xAxisData as string[]) || ["2024-01", "2024-02", "2024-03", "2024-04", "2024-05", "2024-06", "2024-07"];
  const data = (config.data as number[][]) || [
    [2320, 2420, 2280, 2385], [2385, 2450, 2320, 2400],
    [2400, 2480, 2350, 2420], [2420, 2460, 2380, 2405],
    [2405, 2490, 2390, 2470], [2470, 2520, 2440, 2490],
    [2490, 2550, 2460, 2510],
  ];
  const showDataZoom = (config.showDataZoom as boolean) ?? true;
  // 2026-10-29 K 线专属项（与发布端 echart-candlestick 分支逐 key 同构）：涨/跌四色此前两端各写死一套。
  const riseColor = (config.riseColor as string) || "#f64e56";
  const fallColor = (config.fallColor as string) || "#54ea92";
  const barMaxWidth = config.barMaxWidth as number | undefined;
  // 缩放方式（2026-10-29 收进通用组）：K 线此前只有「有没有缩放」一个开关，现在能选
  // 只要滑块 / 只要拖拽 / 两个都要（缺省 both = 原行为：滑块 + 拖拽同时挂）。
  const dzType = (config.dataZoomType as string) || "both";
  const dzSlider = showDataZoom && dzType !== "inside";
  const dzInside = showDataZoom && dzType !== "slider";
  // 阳线空心：ECharts 用 color:'none' + borderColor 实现「只描边不填充」（缺省关 = 原实心）
  const hollowRise = (config.hollowRise as boolean) ?? false;
  const showAvgLine = (config.showAvgLine as boolean) ?? false;
  const avgLineColor = (config.avgLineColor as string) || (isDark ? "#F5B041" : "#e67e00");

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    // 只有挂了滑块才需要给底部留位（只要拖拽缩放时留 22% 是一段空白）
    grid: { left: "8%", right: "5%", top: "10%", bottom: dzSlider ? "22%" : "10%", containLabel: true },
    xAxis: {
      type: "category", data: xAxisData,
      axisLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.12)" : "#ccc" } },
      axisTick: { show: false },
      axisLabel: { color: isDark ? "rgba(255,255,255,0.5)" : "#666", fontSize: fs.axisLabel },
    },
    yAxis: {
      type: "value", scale: true,
      axisLine: { show: false }, axisTick: { show: false },
      axisLabel: { color: isDark ? "rgba(255,255,255,0.4)" : "#999", fontSize: fs.axisLabelSmall },
      splitLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" as const } },
    },
    ...(showDataZoom ? {
      dataZoom: [
        ...(dzInside ? [{ type: "inside", start: 50, end: 100 }] : []),
        ...(dzSlider ? [{
          type: "slider", start: 50, end: 100, height: Math.max(12, Math.round(20 * scale)), bottom: 6,
          borderColor: isDark ? "rgba(0,193,222,0.2)" : "#ddd",
          fillerColor: isDark ? "rgba(0,193,222,0.15)" : "rgba(0,0,0,0.05)",
          textStyle: { fontSize: fs.subtitle },
        }] : []),
      ],
    } : {}),
    series: [{
      type: "candlestick", data,
      ...(barMaxWidth ? { barMaxWidth } : {}),
      itemStyle: {
        // 阳线空心：填充改 none，只留上涨色描边（缺省 false = 原实心四色）
        color: hollowRise ? "none" : riseColor, color0: fallColor,
        borderColor: riseColor, borderColor0: fallColor,
      },
      ...(showAvgLine ? {
        // markLine type=average 是纯声明式能力（不依赖函数），因此可以两端同构
        markLine: {
          silent: true, symbol: "none",
          lineStyle: { color: avgLineColor, type: "dashed" as const, width: 1 },
          label: { formatter: i18n.t("editor:CandlestickChartRenderer.formatter_1"), color: avgLineColor, fontSize: fs.label },
          data: [{ type: "average", name: i18n.t("editor:CandlestickChartRenderer.name_2") }],
        },
      } : {}),
    }],
  };

  // 坐标系组（轴显隐 / 轴名 / 类目标签旋转与颜色 / 数值轴量程 / 分隔线）：与发布端同构
  applyAxisCfg(config as Record<string, unknown>, baseOption, "cat-value");
  // 数值标注（markPoint 体系；蜡烛系列本身没有原生 label —— 见 echart-label-ssr C 条）。
  // 第一档 close = 只开开关时逐根标收盘价；与发布端 echart-candlestick 分支同门控同构造。
  applySeriesAnnotation(config as Record<string, unknown>, (baseOption.series as Record<string, unknown>[])[0], {
    dims: ANNOTATION_DIM_INDEX.candle,
    defaultDim: "close",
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
