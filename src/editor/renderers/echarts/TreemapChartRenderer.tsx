import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { applySeriesLabel } from "./chartLabelConfig";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** 矩形树图 */
export function TreemapChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-treemap"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const data = (config.data as TreemapNode[]) || [
    { name: "A", value: 40, children: [{ name: "A1", value: 20 }, { name: "A2", value: 20 }] },
    { name: "B", value: 30, children: [{ name: "B1", value: 15 }, { name: "B2", value: 15 }] },
    { name: "C", value: 20 }, { name: "D", value: 10 },
  ];
  const breadcrumb = (config.breadcrumb as boolean) ?? true;
  // 2026-10-29 矩形树图专属项（与发布端 echart-treemap 分支逐 key 同构，缺省 = 原行为）
  const roam = (config.roam as boolean) ?? false;
  const nodeClick = (config.nodeClick as boolean) ?? true;
  const gapWidth = (config.gapWidth as number) ?? 2;
  const treemapBorderWidth = (config.borderWidth as number) ?? 2;
  const visibleMin = config.visibleMin as number | undefined;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    series: [{
      type: "treemap",
      data,
      roam,
      nodeClick: nodeClick ? "link" : false,
      breadcrumb: { show: breadcrumb, itemStyle: { color: "rgba(0,193,222,0.6)", textStyle: { color: "#fff", fontSize: fs.subtitle } } },
      // 标签缺省显示（原观感零变化）；四项由 applySeriesLabel 按面板真值施加
      label: { show: true, color: isDark ? "#fff" : "#333", fontSize: fs.label },
      ...(visibleMin != null ? { visibleMin } : {}),
      itemStyle: {
        borderColor: isDark ? "rgba(0,0,0,0.3)" : "#fff",
        borderWidth: treemapBorderWidth, gapWidth,
        ...(config.treemapColor ? { color: config.treemapColor as string } : {}),
        ...(isDark ? { shadowColor: "rgba(0,193,222,0.15)", shadowBlur: 6 } : {}),
      },
      levels: [{
        itemStyle: { borderColor: isDark ? "rgba(0,0,0,0.5)" : "#fff", borderWidth: 0, gapWidth: 4 },
      }, {
        itemStyle: { borderColor: isDark ? "rgba(0,193,222,0.2)" : "#ddd", borderWidth: 1, gapWidth: 2 },
      }],
    }],
  };

  // 数值标签（2026-10-30）：块内文字五档位置 + 颜色 + 字号，与发布端 echart-treemap 分支同一函数
  applySeriesLabel(config as Record<string, unknown>, baseOption.series, { positions: ["top", "bottom", "left", "right", "inside"] });

  const option = useEchartOptions(config, baseOption, scale);

  return (
    <ChartApiFrame overlay={overlay} status={status}>
    <Box sx={CHART_BOX_SX}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      </Box>
    </ChartApiFrame>
  );
}

interface TreemapNode { name: string; value?: number; children?: TreemapNode[]; }
