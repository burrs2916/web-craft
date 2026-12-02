import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import { applySeriesLabel } from "./chartLabelConfig";
import { applyBorderStyle } from "./chartLinkStyleConfig";
import { resolveLegacyPair } from "./chartLegacyPair";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";

/** 旭日图 */
export function SunburstChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-sunburst"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  const data = (config.data as SunburstNode[]) || [
    { name: "A", value: 40, children: [{ name: "A1", value: 20 }, { name: "A2", value: 20 }] },
    { name: "B", value: 30, children: [{ name: "B1", value: 15 }, { name: "B2", value: 15 }] },
    { name: "C", value: 30, children: [{ name: "C1", value: 10 }, { name: "C2", value: 20 }] },
  ];
  // 环形范围与圆心（2026-10-29 P2 去 JSON 化，口径与饼图/仪表盘一致）：
  // 历史 radius / center 数组**优先**（老实例逐像素零变化），没写过才认四个数字键，
  // 两者皆空才回原写死值 / 交给 ECharts 默认。发布端 echart-sunburst 分支是同一判据的孪生。
  const radius = resolveLegacyPair({
    legacy: config.radius, inner: config.radiusInner, outer: config.radiusOuter,
    defs: [10, 85], fallback: ["10%", "85%"],
  }) ?? ["10%", "85%"];
  const sort = (config.sort as string) || "desc";
  // 2026-10-29 旭日图专属项（与发布端 echart-sunburst 分支逐 key 同构，缺省 = 原行为）
  const center = resolveLegacyPair({
    legacy: config.center, inner: config.centerX, outer: config.centerY,
    defs: [50, 50], fallback: null,
  }) ?? undefined;
  const nodeClick = (config.nodeClick as boolean) ?? true;
  const minAngle = (config.minAngle as number) ?? 0;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    series: [{
      type: "sunburst",
      data, radius, sort,
      ...(center ? { center } : {}),
      nodeClick,
      minAngle,
      emphasis: { focus: "ancestor" as const },
      levels: [{}, {
        r0: "15%", r: "40%",
        itemStyle: { borderWidth: Math.max(1, Math.round(2 * scale)), borderColor: isDark ? "rgba(0,0,0,0.3)" : "#fff", ...(isDark ? { shadowColor: "rgba(0,193,222,0.1)", shadowBlur: Math.round(4 * scale) } : {}) },
        label: { rotate: "tangential", fontSize: fs.label, color: isDark ? "#fff" : "#333" },
      }, {
        r0: "40%", r: "80%",
        label: { align: "right", fontSize: fs.label, color: isDark ? "rgba(255,255,255,0.8)" : "#333" },
        itemStyle: { borderWidth: Math.max(1, Math.round(1 * scale)), borderColor: isDark ? "rgba(0,0,0,0.2)" : "rgba(255,255,255,0.5)" },
      }],
    }],
  };

  // 数值标签（2026-10-30）：旭日图的层名写在 levels 上（外层切向、内层右对齐），
  // 只往 series 上套会被 levels 的写死值盖掉 → 必须逐层施加，且只给真有标签的层
  //（levels[0] 是中心圆，给它造 label 会把根节点名字糊在圆心）。
  {
    const sbLevels = ((baseOption.series as Record<string, unknown>[])[0].levels as Record<string, unknown>[]);
    applySeriesLabel(config as Record<string, unknown>, sbLevels.filter((lv) => lv.label != null), { withRotate: true });
    // 层间描边两键（2026-10-30 按柱状图规格补齐）：描边写在 levels 上（内圈 2×缩放 / 外圈 1×缩放，
    // 颜色一深一浅），只往 series.itemStyle 上套会被 levels 的写死值盖掉 → 与标签同一处置：逐层施加，
    // 且只给真有 itemStyle 的层（levels[0] 是中心圆，给它造描边等于凭空画一圈）。
    applyBorderStyle(config as Record<string, unknown>, sbLevels.filter((lv) => lv.itemStyle != null));
  }

  const option = useEchartOptions(config, baseOption, scale);

  return (
    <ChartApiFrame overlay={overlay} status={status}>
    <Box sx={CHART_BOX_SX}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      </Box>
    </ChartApiFrame>
  );
}

interface SunburstNode { name: string; value?: number; children?: SunburstNode[]; }
