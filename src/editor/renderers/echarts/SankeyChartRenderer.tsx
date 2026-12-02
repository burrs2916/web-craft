import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { applySeriesLabel } from "./chartLabelConfig";
import { applyLinkStyle } from "./chartLinkStyleConfig";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** 桑基图 */
export function SankeyChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-sankey"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const nodes = (config.nodes as { name: string }[]) || [
    { name: "a" }, { name: "b" }, { name: "c" }, { name: "d" }, { name: "e" },
  ];
  const links = (config.links as { source: string; target: string; value: number }[]) || [
    { source: "a", target: "b", value: 5 }, { source: "a", target: "c", value: 3 },
    { source: "b", target: "d", value: 4 }, { source: "c", target: "d", value: 2 },
    { source: "c", target: "e", value: 1 }, { source: "b", target: "e", value: 1 },
  ];
  const orient = (config.orient as string) || "horizontal";
  const draggable = (config.draggable as boolean) ?? true;
  // 2026-10-29 桑基图专属项（与发布端 echart-sankey 分支逐 key 同构）：
  // nodeWidth/nodeGap 未配置时两端都交给 ECharts 自带默认（20/8），配置后才注入 → 老实例零变化。
  const nodeWidth = config.nodeWidth as number | undefined;
  const nodeGap = config.nodeGap as number | undefined;
  const nodeAlign = (config.nodeAlign as string) || "";
  const layoutIterations = config.layoutIterations as number | undefined;
  const lineCurveness = config.lineCurveness as number | undefined;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    series: [{
      type: "sankey",
      data: nodes,
      links,
      orient,
      draggable,
      emphasis: { focus: "adjacency" as const },
      nodeAlign: (nodeAlign || "justify") as "justify" | "left" | "right" | "inner",
      ...(nodeWidth != null ? { nodeWidth } : {}),
      ...(nodeGap != null ? { nodeGap } : {}),
      ...(layoutIterations != null ? { layoutIterations } : {}),
      lineStyle: { color: "gradient", curveness: lineCurveness ?? 0.5, opacity: isDark ? 0.4 : 0.3 },
      itemStyle: {
        borderWidth: 1,
        borderColor: isDark ? "rgba(0,193,222,0.3)" : "#ddd",
        ...(isDark ? { shadowColor: "rgba(0,193,222,0.2)", shadowBlur: 6 } : {}),
      },
      // 标签缺省显示、贴节点右侧（= ECharts 缺省位置，原观感零变化）；四项由 applySeriesLabel 按面板真值施加
      label: { show: true, position: "right", color: isDark ? "rgba(255,255,255,0.8)" : "#333", fontSize: fs.label },
    }],
  };

  // 数值标签（2026-10-30）：位置只有左/右两档真实（桑基节点没有上下档位）
  applySeriesLabel(config as Record<string, unknown>, baseOption.series, { positions: ["right", "left"] });

  // 连线配色（2026-10-30 按柱状图规格补齐）：流带取色方式（渐变 / 起点色 / 终点色）、统一色、透明度。
  // 出厂仍是「渐变 + 暗 0.4 / 亮 0.3」；三键没写时上方构造的 lineStyle 一字不改。
  // 曲率仍由本分支按原口径读（lineCurveness ?? 0.5），不在这里重复消费。
  applyLinkStyle(config as Record<string, unknown>, baseOption.series, {
    mode: config.linkColorMode as string, modes: ["gradient", "source", "target"],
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
