import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, PALETTE, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { applySeriesLabel } from "./chartLabelConfig";
import { applyLinkStyle } from "./chartLinkStyleConfig";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** 树图 */
export function TreeChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status, dataEmpty } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-tree"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  /**
   * 根节点归一（2026-10-30）：与发布端 echart-tree 分支同判据 ——
   *   数组原样 / 单根对象包一层 / 没有数据就是空。
   * 此前这里是 `config.data || 写死示例`：接口空态下 data 被清掉 → 画布照旧画一棵示例树，
   * 发布端却是空的（两端异形）；层级映射（hierarchy 形状）产出的也正是数组，必须认。
   */
  const rawTree = config.data as TreeNode | TreeNode[] | undefined;
  const DEMO_ROOT: TreeNode = {
    name: i18n.t("editor:TreeChartRenderer.name_1"), children: [
      { name: "A", children: [{ name: "A1" }, { name: "A2" }] },
      { name: "B", children: [{ name: "B1" }, { name: "B2" }] },
    ],
  };
  const treeData: TreeNode[] = Array.isArray(rawTree)
    ? rawTree
    : rawTree && typeof rawTree === "object"
      ? [rawTree]
      : dataEmpty ? [] : [DEMO_ROOT];
  const orient = (config.orient as string) || "LR";
  const edgeShape = (config.edgeShape as string) || "curve";
  const expandAndCollapse = (config.expandAndCollapse as boolean) ?? true;
  const initialTreeDepth = (config.initialTreeDepth as number) ?? 2;
  // 2026-10-29 树图专属项（与发布端 echart-tree 分支逐 key 同构，缺省 = 原行为）
  const edgeForkPosition = (config.edgeForkPosition as string) || "63%";
  const roam = (config.roam as boolean) ?? true;
  const symbolSize = config.symbolSize as number | undefined;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    series: [{
      type: "tree", data: treeData, orient, edgeShape,
      edgeForkPosition, initialTreeDepth,
      roam, expandAndCollapse,
      ...(symbolSize != null ? { symbolSize } : {}),
      // 标签缺省显示、落点由生长方向决定（原观感零变化）；显隐/颜色/字号由 applySeriesLabel 施加
      label: {
        show: true, position: orient === "LR" || orient === "RL" ? "right" : "top",
        verticalAlign: "middle", fontSize: fs.label,
        color: isDark ? "rgba(255,255,255,0.8)" : "#333",
      },
      leaves: { label: { position: orient === "LR" || orient === "RL" ? "left" : "bottom", fontSize: fs.label, color: isDark ? "rgba(255,255,255,0.8)" : "#333" } },
      lineStyle: {
        color: isDark ? "rgba(0,193,222,0.3)" : "#aaa",
        width: Math.max(1, Math.round(1.5 * scale)), curveness: 0.5,
      },
      itemStyle: {
        color: PALETTE.primary, borderColor: PALETTE.primary,
        ...(isDark ? { shadowColor: PALETTE.primary, shadowBlur: 6 } : {}),
      },
      emphasis: {
        focus: "descendant" as const,
        itemStyle: { shadowBlur: 12, shadowColor: PALETTE.primary },
      },
    }],
  };

  // 数值标签（2026-10-30）：同一份设定同时施加到「节点标签」与「叶子标签」两处，
  // 否则改颜色只有非叶子层生效（用户看到的就是一半节点没变）= 假控件。
  {
    const trSeries = (baseOption.series as Record<string, unknown>[])[0];
    applySeriesLabel(config as Record<string, unknown>, [trSeries, trSeries.leaves]);
  }

  // 连线与节点配色（2026-10-30 按柱状图「视觉样式组齐全」补齐）：枝干颜色/粗细/弯曲度与节点色
  // 此前全部写死（暗色半透青 / 亮色灰 + 1.5px×缩放 + 曲率 0.5，节点 = 主题主色）。
  // 三键都没写 → applyLinkStyle 一个键都不加，老实例画面零变化；nodeColorBorder 让节点 fill 与
  // 描边同步改色（出厂两者同色，只改 fill 会留下一圈青边 = 半套控件）。
  applyLinkStyle(config as Record<string, unknown>, baseOption.series, {
    curveness: true, nodeColor: true, nodeColorBorder: true,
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

interface TreeNode { name: string; children?: TreeNode[]; value?: number; }
