import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, THEME_COLORS, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartApiView, ChartApiFrame } from "./chartApiEmptyState";
import { applySeriesLabel } from "./chartLabelConfig";
import { applyBorderStyle } from "./chartLinkStyleConfig";
import { CHART_API_DATA_KEYS } from "../../chart/chartApiState";
import { resolveItemColor } from "../../chart/chartPalettes";

/** 漏斗图 */
export function FunnelChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: apiView, overlay, status } = useChartApiView(config, {
    dataKeys: CHART_API_DATA_KEYS["echart-funnel"],
  });
  config = apiView;
  const isDark = (config.theme as string) !== "light";
  // 数据优先级（与发布端 echart-funnel 分支逐行同构，饼图同门控）：
  // categories+values（成对编辑器 / 接口映射）> 历史 data [{name,value}] > 内置示例。
  // 空态时 useChartApiView 已按 CHART_API_DATA_KEYS 把三键清空 → 不再回落示例。
  const FUNNEL_SAMPLE = [
    { name: i18n.t("editor:FunnelChartRenderer.name_1"), value: 100 }, { name: i18n.t("editor:FunnelChartRenderer.name_2"), value: 80 },
    { name: i18n.t("editor:FunnelChartRenderer.name_3"), value: 60 }, { name: i18n.t("editor:FunnelChartRenderer.name_4"), value: 40 },
    { name: i18n.t("editor:FunnelChartRenderer.name_5"), value: 20 },
  ];
  const cats = Array.isArray(config.categories) ? (config.categories as unknown[]) : [];
  const vals = Array.isArray(config.values) ? (config.values as unknown[]) : [];
  const legacyData = Array.isArray(config.data) ? (config.data as { name: string; value: number }[]) : null;
  let data: { name: string; value: number }[];
  if (cats.length > 0) {
    data = cats.map((n, i) => ({ name: String(n ?? ""), value: Number(vals[i]) || 0 }));
  } else if (legacyData && legacyData.length > 0) data = legacyData;
  else if (config.data != null || config.categories != null) data = []; // 显式清空/空态：不回落示例
  else data = FUNNEL_SAMPLE;
  const sort = (config.sort as string) || "descending";
  const orient = (config.orient as string) || "vertical";
  const funnelAlign = (config.funnelAlign as string) || "center";
  // 2026-10-29 漏斗图专属项（与发布端 echart-funnel 分支逐 key 同构，缺省 = 原行为）
  const gap = (config.gap as number) ?? 0;
  const minSize = config.minSize as string | number | undefined;
  const maxSize = config.maxSize as string | number | undefined;
  // 图例 honesty：面板显式设置 showLegend/legendPosition 时交给通用层（位置才真的可调）；
  // 用户没表达过偏好则保持原「底部图例」，老实例画面零变化。
  const legendUntouched = config.showLegend == null && config.legendPosition == null;

  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const baseOption: Record<string, unknown> = {
    ...(legendUntouched ? {
      // 图例样式（2026-10-30 全家族通用）：非空才覆盖缺省值；只改颜色/字号不改显隐与位置时
      // 仍走这条自建分支，所以必须在这里消费，否则面板给了框、画面不动（假控件）。
      legend: { bottom: 0, textStyle: { color: (config.legendColor as string) || (isDark ? "rgba(255,255,255,0.7)" : "#666"), fontSize: config.legendFontSize != null && config.legendFontSize !== "" ? Number(config.legendFontSize) : fs.legend } },
    } : {}),
    series: [{
      type: "funnel",
      left: "10%", top: 20, bottom: 40, width: "80%",
      sort, orient, funnelAlign, gap,
      ...(minSize != null && minSize !== "" ? { minSize } : {}),
      ...(maxSize != null && maxSize !== "" ? { maxSize } : {}),
      // 逐阶段配色（2026-10-30 补齐柱状图同款能力）：阶段自己选过色 > 主题色板循环
      // （漏斗没有「统一颜色」这一档，故 globalColor 传空串）。缺位/空串 = 原观感，零变化。
      data: data.map((d, i) => ({ ...d, itemStyle: { color: resolveItemColor(config.itemColors, i, "", THEME_COLORS) } })),
      // 标签缺省显示 + 带内（原观感零变化）；四项由 applySeriesLabel 按面板真值施加
      label: {
        show: true, position: "inside",
        color: isDark ? "#fff" : "#333", fontSize: fs.label,
      },
      itemStyle: {
        borderWidth: 2,
        borderColor: isDark ? "rgba(0,0,0,0.3)" : "#fff",
        ...(isDark ? { shadowColor: "rgba(0,193,222,0.15)", shadowBlur: 8 } : {}),
      },
      emphasis: {
        label: { fontSize: Math.max(10, Math.round(14 * scale)) },
        itemStyle: { shadowBlur: 16, shadowColor: "rgba(0,193,222,0.3)" },
      },
    }],
  };

  // 数值标签（2026-10-30）：档位含漏斗专属的 leftRight（两侧交错），与发布端同一函数
  applySeriesLabel(config as Record<string, unknown>, baseOption.series,
    { positions: ["inside", "left", "right", "top", "bottom", "leftRight"] });

  // 阶段描边两键（2026-10-30 按柱状图规格补齐）：出厂写死 2px（暗色半透黑 / 亮色白），
  // 两键都没写 → 对 itemStyle 一个键都不加，老实例画面零变化。逐阶段色在 data[i].itemStyle.color 上，
  // 与本处的系列级描边互不覆盖（ECharts 数据项 itemStyle 只覆盖它写过的属性）。
  applyBorderStyle(config as Record<string, unknown>, baseOption.series);

  const option = useEchartOptions(config, baseOption, scale);

  return (
    <ChartApiFrame overlay={overlay} status={status}>
    <Box sx={CHART_BOX_SX}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      </Box>
    </ChartApiFrame>
  );
}
