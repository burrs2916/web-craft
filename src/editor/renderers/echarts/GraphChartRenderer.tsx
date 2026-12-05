import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { applySeriesLabel } from "./chartLabelConfig";
import { applyLinkStyle } from "./chartLinkStyleConfig";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** 关系图 */
export function GraphChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-graph"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const nodes = (config.nodes as GraphNode[]) || [
    { name: "Node 1", symbolSize: 40, category: 0 },
    { name: "Node 2", symbolSize: 30, category: 1 },
    { name: "Node 3", symbolSize: 30, category: 1 },
    { name: "Node 4", symbolSize: 25, category: 2 },
    { name: "Node 5", symbolSize: 25, category: 2 },
  ];
  const links = (config.links as { source: string; target: string }[]) || [
    { source: "Node 1", target: "Node 2" }, { source: "Node 1", target: "Node 3" },
    { source: "Node 2", target: "Node 4" }, { source: "Node 3", target: "Node 5" },
    { source: "Node 4", target: "Node 5" },
  ];
  const categories = (config.categories as { name: string }[]) || [
    { name: i18n.t("editor:GraphChartRenderer.name_1") }, { name: i18n.t("editor:GraphChartRenderer.name_2") }, { name: i18n.t("editor:GraphChartRenderer.name_3") },
  ];
  const layout = (config.layout as string) || "force";
  const roam = (config.roam as boolean) ?? true;
  // 2026-10-29 关系图专属项（与发布端 echart-graph 分支逐 key 同构，缺省 = 原行为）
  const lineCurveness = config.lineCurveness as number | undefined;
  const forceRepulsion = config.forceRepulsion as number | undefined;
  const forceEdgeLength = config.forceEdgeLength as number | undefined;
  const forceGravity = config.forceGravity as number | undefined;
  const legendUntouched = config.showLegend == null && config.legendPosition == null;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    ...(legendUntouched ? {
      legend: {
        data: categories.map((c) => c.name),
        bottom: 0,
        // 图例样式（2026-10-30 全家族通用）：非空才覆盖缺省值，缺省 = 原写死值（老实例零变化）。
        textStyle: { color: (config.legendColor as string) || (isDark ? "rgba(255,255,255,0.7)" : "#666"), fontSize: config.legendFontSize != null && config.legendFontSize !== "" ? Number(config.legendFontSize) : fs.legend },
      },
    } : {}),
    series: [{
      type: "graph",
      layout, data: nodes.map(n => ({ ...n, symbolSize: Math.max(10, Math.round((n.symbolSize ?? 30) * scale)) })), links, categories, roam,
      draggable: true,
      // 标签缺省显示 + 右侧（原观感零变化）；四项由 applySeriesLabel 按面板真值施加
      label: { show: true, position: "right", color: isDark ? "#fff" : "#333", fontSize: fs.label },
      force: layout === "force" ? {
        repulsion: forceRepulsion ?? Math.max(60, Math.round(120 * scale)),
        edgeLength: forceEdgeLength ?? Math.max(40, Math.round(80 * scale)),
        gravity: forceGravity ?? 0.1,
      } : undefined,
      lineStyle: { color: "source", curveness: lineCurveness ?? 0.3, opacity: isDark ? 0.5 : 0.4 },
      itemStyle: {
        ...(isDark ? { shadowColor: "rgba(0,193,222,0.3)", shadowBlur: 8 } : {}),
      },
      emphasis: {
        focus: "adjacency" as const,
        lineStyle: { width: 4 },
        itemStyle: { shadowBlur: 16, shadowColor: "rgba(0,193,222,0.4)" },
      },
    }],
  };

  // 数值标签（2026-10-30）：节点文字四向 + 点内，与发布端 echart-graph 分支同一函数
  applySeriesLabel(config as Record<string, unknown>, baseOption.series, { positions: ["top", "bottom", "left", "right", "inside"] });

  // 连线配色（2026-10-30 按柱状图规格补齐）：取色方式（起点色 / 终点色）、统一色、粗细、透明度。
  // 出厂仍是「source + 暗 0.5 / 亮 0.4」；本图节点色由分类色板决定 → 不开 nodeColor（面板同样不给这一项）。
  // 曲率仍由本分支按原口径读（lineCurveness ?? 0.3），不在这里重复消费。
  applyLinkStyle(config as Record<string, unknown>, baseOption.series, {
    mode: config.edgeColorMode as string, modes: ["source", "target"],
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

interface GraphNode { name: string; symbolSize?: number; category?: number; x?: number; y?: number; }
