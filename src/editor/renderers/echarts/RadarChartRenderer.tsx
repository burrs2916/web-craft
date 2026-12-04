import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, THEME_COLORS, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartData } from "./useChartData";
import { resolveChartApiOverlay, ChartApiOverlay } from "./chartApiEmptyState";
import { applySeriesLabel } from "./chartLabelConfig";
import { colorAt, resolveSeriesColor } from "../../chart/chartPalettes";

/**
 * 雷达图 — 对标 sprayv2 工业风格 + 响应式字体
 *
 * 2026-10-29 按柱状图技术规格全量化（与发布端 echarts.ts echart-radar 分支逐 key 同构）：
 * - 数据：**收敛到与柱状图/折线图同一份图表契约** —— categories = 指标名、
 *   values = number[][]（每系列在各指标上的取值）、seriesName = 各系列名、seriesColors = 逐系列色。
 *   「图表数据」可视化编辑器一次编辑出图；接口映射（applyChartMapping）产出同键，直接可画。
 *   历史 indicator / seriesData 仍兼容（canonical 键缺位时回落，老实例零变化）。
 * - 形态：形状（多边形/圆）、网格层数、半径、圆心、起始角、指标上限。
 * - 网格：轴线 / 网格环 / 交替底色 / 轴名颜色字号间距 各自可配。
 * - 系列：线宽、线型、面积填充及透明度、数据点开关。
 *
 * 全部新键「缺省 = 原行为」门控。
 */

/** 内置示例（与历史写死值一致，老实例不受影响） */
const RADAR_SAMPLE_INDICATORS = ["Sales", "Admin", "Tech", "Support", "Dev", "Marketing"];
const RADAR_SAMPLE_VALUES: number[][] = [
  [80, 70, 90, 60, 85, 75],
  [60, 80, 65, 90, 70, 85],
];
const RADAR_SAMPLE_NAMES = [i18n.t("editor:RadarChartRenderer.s_1"), i18n.t("editor:RadarChartRenderer.s_2")];

/**
 * 归一雷达数据集（两端同源规则）：
 *   指标名  = categories > 历史 indicator[].name > 示例
 *   系列值  = values(number[] 归一为 [number[]]) > 历史 seriesData[].value > 示例
 *   系列名  = seriesName(string|string[]) > 历史 seriesData[].name > 示例
 *   指标上限 = 历史 indicator[].max > radarIndicatorMax > 100
 */
export interface RadarDataset {
  indicatorNames: string[];
  maxes: number[];
  seriesValues: number[][];
  seriesNames: string[];
}

export function buildRadarDataset(config: Record<string, unknown>): RadarDataset {
  const legacyIndicator = Array.isArray(config.indicator) ? (config.indicator as { name?: unknown; max?: unknown }[]) : null;
  const legacySeries = Array.isArray(config.seriesData) ? (config.seriesData as { value?: unknown; name?: unknown }[]) : null;

  let indicatorNames: string[];
  if (Array.isArray(config.categories) && (config.categories as unknown[]).length > 0) {
    indicatorNames = (config.categories as unknown[]).map((n) => String(n ?? ""));
  } else if (legacyIndicator) {
    indicatorNames = legacyIndicator.map((it) => String(it?.name ?? ""));
  } else {
    indicatorNames = RADAR_SAMPLE_INDICATORS.slice();
  }

  const defMax = config.radarIndicatorMax != null && config.radarIndicatorMax !== "" ? Number(config.radarIndicatorMax) : 100;
  const maxes = indicatorNames.map((_, i) => {
    const legacyMax = legacyIndicator?.[i]?.max;
    return legacyMax != null && !Number.isNaN(Number(legacyMax)) ? Number(legacyMax) : defMax;
  });

  let seriesValues: number[][];
  // cfg.data = 接口「无映射」时数组响应的落点（见 useChartData.normalizeApi），优先级最高
  const arrData = Array.isArray(config.data) ? (config.data as unknown[]) : null;
  const rawVals = arrData != null ? arrData : (config.values != null && Array.isArray(config.values) ? (config.values as unknown[]) : null);
  if (rawVals != null && rawVals.length > 0) {
    seriesValues = (Array.isArray(rawVals[0]) ? rawVals : [rawVals]) as number[][];
  } else if (legacySeries) {
    seriesValues = legacySeries.map((s) => (Array.isArray(s?.value) ? (s.value as unknown[]).map((n) => Number(n) || 0) : []));
  } else {
    seriesValues = RADAR_SAMPLE_VALUES;
  }

  let seriesNames: string[];
  if (Array.isArray(config.seriesName) && (config.seriesName as unknown[]).length > 0) {
    seriesNames = (config.seriesName as unknown[]).map((n) => String(n ?? ""));
  } else if (typeof config.seriesName === "string" && config.seriesName !== "") {
    seriesNames = [config.seriesName];
  } else if (legacySeries) {
    seriesNames = legacySeries.map((s) => String(s?.name ?? ""));
  } else {
    seriesNames = RADAR_SAMPLE_NAMES.slice();
  }
  return { indicatorNames, maxes, seriesValues, seriesNames };
}

export function RadarChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: mergedCfg, loading, error, isApi, blocked, apiData } = useChartData(config);
  config = mergedCfg;
  const isDark = (config.theme as string) !== "light";

  const dataMode = String(config.dataMode ?? "static");
  const hasStaticData = typeof config.staticData === "string" ? config.staticData.trim() !== "" : Boolean(config.staticData);
  const apiOverlay = resolveChartApiOverlay({ dataMode, isApi, loading, error, blocked, apiData, hasStaticData });
  const showApiEmpty = apiOverlay != null;

  const ds = showApiEmpty ? { indicatorNames: [], maxes: [], seriesValues: [], seriesNames: [] } : buildRadarDataset(config);
  // 逐系列配色不在此预处理：判据统一在 chartPalettes.resolveSeriesColor / colorAt
  //（旧实现 `.map(String)` 会把稀疏数组的洞变成颜色字符串 "null" → 该系列线/面/点全变黑）

  // ── 形态 ──
  const radarShape = (config.radarShape as string) === "circle" ? "circle" : "polygon";
  const splitNumber = config.splitNumber != null && config.splitNumber !== "" ? Number(config.splitNumber) : 5;
  const radiusRaw = config.radarRadius as number | string | undefined;
  const radius = radiusRaw != null && radiusRaw !== "" ? `${Number(radiusRaw)}%` : "65%";
  const centerX = config.centerX != null && config.centerX !== "" ? Number(config.centerX) : 50;
  const centerY = config.centerY != null && config.centerY !== "" ? Number(config.centerY) : 48;
  const startAngle = config.startAngle != null && config.startAngle !== "" ? Number(config.startAngle) : undefined;
  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  const axisNameColor = (config.axisNameColor as string) || (isDark ? "rgba(255,255,255,0.6)" : "#666");
  const axisNameFontSize = config.axisNameFontSize != null && config.axisNameFontSize !== "" ? Number(config.axisNameFontSize) : fs.label;
  const axisNameGap = config.axisNameGap != null && config.axisNameGap !== "" ? Number(config.axisNameGap) : undefined;
  const splitLineColor = (config.splitLineColor as string) || (isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)");
  const axisLineColor = (config.radarAxisLineColor as string) || (isDark ? "rgba(0,193,222,0.15)" : "rgba(0,0,0,0.12)");

  const radarCfg: Record<string, unknown> = {
    indicator: ds.indicatorNames.map((n, i) => ({ name: n, max: ds.maxes[i] })),
    shape: radarShape,
    splitNumber,
    center: [`${centerX}%`, `${centerY}%`],
    radius,
    axisName: {
      color: axisNameColor,
      fontSize: axisNameFontSize,
      ...(axisNameGap != null ? { gap: axisNameGap } : {}),
    },
    splitLine: { show: config.showSplitLine !== false, lineStyle: { color: splitLineColor } },
    splitArea: { show: config.showSplitArea !== false, areaStyle: { color: isDark ? ["rgba(0,193,222,0.02)", "rgba(0,193,222,0.05)"] : ["rgba(0,0,0,0.02)", "rgba(0,0,0,0.04)"] } },
    axisLine: { show: config.showRadarAxisLine !== false, lineStyle: { color: axisLineColor } },
    ...(startAngle != null ? { startAngle } : {}),
  };

  // ── 系列样式 ──
  const lineWidth = config.radarLineWidth != null && config.radarLineWidth !== "" ? Number(config.radarLineWidth) : undefined;
  const lineType = (config.radarLineType as string) || "";
  const showSymbol = config.showSymbol !== false;
  const symbolSize = config.symbolSize != null && config.symbolSize !== "" ? Number(config.symbolSize) : undefined;
  const showArea = config.showArea !== false;
  // 2026-10-30 假控件修复：areaOpacity 原先只在「该系列配过自定义颜色」(override) 时才参与着色，
  // 面板却无条件承诺「填充透明度」→ 出厂状态下拖动它画面毫无反应（运行时差分实测：改 0.1 / 0.9 产物一字不变）。
  // 现在：写过就对**所有**系列生效；没写过逐字走原缺省（覆盖色系按 isDark?0.125:0.09 换算、默认色系用写死 "20"/"15"）
  // → 老实例画面与发布产物零变化。
  const areaOpacitySet = config.areaOpacity != null && config.areaOpacity !== "";
  const areaOpacity = areaOpacitySet ? Number(config.areaOpacity) : (isDark ? 0.125 : 0.09);
  const areaAlphaHex = (a: number) => Math.round(a * 255).toString(16).padStart(2, "0");

  const data = ds.seriesValues.map((value, i) => {
    // override 只决定「面积填充色要不要按 areaOpacity 换算」这一历史差异，取色本身走共享判据
    const override = colorAt(config.seriesColors, i) !== "";
    const color = resolveSeriesColor(config.seriesColors, i, "", THEME_COLORS);
    const item: Record<string, unknown> = {
      value,
      name: ds.seriesNames[i] != null ? ds.seriesNames[i] : i18n.t(`editor:RadarChartRenderer.t_3`, { p0: i + 1 }),
      symbol: showSymbol ? ((config.symbolType as string) || "circle") : "none",
      symbolSize: symbolSize != null ? symbolSize : Math.max(3, Math.round(5 * scale)),
      lineStyle: {
        color,
        width: lineWidth != null ? lineWidth : Math.max(1, Math.round(2 * scale)),
        ...(lineType ? { type: lineType } : {}),
        shadowColor: isDark ? color : "transparent",
        shadowBlur: isDark ? 6 : 0,
      },
      itemStyle: { color, borderWidth: Math.max(1, Math.round(2 * scale)), borderColor: isDark ? "rgba(0,0,0,0.3)" : "#fff" },
    };
    if (showArea) item.areaStyle = { color: `${color}${areaOpacitySet || override ? areaAlphaHex(areaOpacity) : (isDark ? "20" : "15")}` };
    return item;
  });

  // 图例：雷达是多系列对比图，缺省底部居中显示（原行为），showLegend === false 才关
  const legend: Record<string, unknown> = {
    bottom: 0,
    show: config.showLegend !== false,
    data: ds.seriesNames,
    // 图例样式（2026-10-30 全家族通用）：雷达自建图例（通用层只补不存在的 legend）→ 在此消费，
    // 非空才覆盖，缺省 = 原写死值。与发布端 echart-radar 分支的 legendR 同判据。
    textStyle: {
      color: (config.legendColor as string) || (isDark ? "rgba(255,255,255,0.7)" : "#666"),
      fontSize: config.legendFontSize != null && config.legendFontSize !== ""
        ? Number(config.legendFontSize)
        : fs.legend,
    },
  };
  const legendPosition = config.legendPosition as string | undefined;
  if (legendPosition) {
    const isBottom = legendPosition.indexOf("bottom") === 0;
    const seg = legendPosition.split("-")[1];
    delete legend.bottom;
    if (isBottom) legend.bottom = 0; else legend.top = 0;
    if (seg === "left") legend.left = 0;
    else if (seg === "right") legend.right = 0;
    else legend.left = "center";
    if (isBottom && String(config.titlePosition || "").indexOf("bottom") === 0 && config.showTitle !== false && config.title) {
      delete legend.left; legend.right = 0;
    }
  }

  const baseOption: Record<string, unknown> = {
    legend,
    radar: radarCfg,
    series: [{ type: "radar", data, emphasis: { lineStyle: { width: Math.max(2, Math.round(3 * scale)) } } }],
  };

  // 数值标签（2026-10-30 按柱状图规格接入）：标签落在各指标顶点上，ECharts 出厂就打该顶点的
  // 单数值（SSR 实测）→ 不给内容档、不给位置档（落点由指标轴几何决定），只给显隐 / 颜色 / 字号。
  // 施加在 series 上（雷达一个 series、data 里一项一个系列），与发布端 echart-radar 分支同位置同函数。
  applySeriesLabel(config as Record<string, unknown>, baseOption.series);

  const option = useEchartOptions(config, baseOption, scale);

  const dataStatus = showApiEmpty
    ? null
    : !isApi
      ? null
      : loading
        ? { label: i18n.t("editor:RadarChartRenderer.label_4"), color: "rgba(33,150,243,0.92)" }
        : error
          ? { label: i18n.t(`editor:RadarChartRenderer.t_5`, { p0: error }), color: "rgba(211,47,47,0.92)" }
          : blocked
            ? { label: i18n.t("editor:RadarChartRenderer.label_6"), color: "rgba(237,108,2,0.92)" }
            : { label: i18n.t("editor:RadarChartRenderer.label_7"), color: "rgba(46,160,67,0.92)" };

  return (
    <Box sx={{ ...CHART_BOX_SX, position: "relative" }}>
      <ReactEChartsCore echarts={echarts} option={option} theme={isDark ? "industrial-dark" : undefined} notMerge lazyUpdate opts={{ devicePixelRatio: dpr }} style={{ width: "100%", height: "100%" }} />
      {apiOverlay && <ChartApiOverlay state={apiOverlay} />}
      {dataStatus && (
        <Box
          sx={{
            position: "absolute", left: 8, bottom: 8, px: 1, py: 0.25, borderRadius: 1,
            fontSize: 11, lineHeight: 1.4, color: "#fff", bgcolor: dataStatus.color,
            display: "flex", alignItems: "center", gap: 0.5, pointerEvents: "none", zIndex: 2, maxWidth: "92%",
          }}
        >
          {loading && <CircularProgress size={12} sx={{ color: "#fff" }} />}
          <span>{dataStatus.label}</span>
        </Box>
      )}
    </Box>
  );
}
