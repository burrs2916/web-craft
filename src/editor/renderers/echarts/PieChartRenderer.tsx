import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, CHART_BOX_SX, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartData } from "./useChartData";
import { resolveChartApiOverlay, ChartApiOverlay } from "./chartApiEmptyState";
import { PIE_ITEM_COLORS as PIE_INDUSTRIAL_COLORS, resolveItemColor } from "../../chart/chartPalettes";

/**
 * 饼图 — 对标 sprayv2 工业风格 + 响应式字体
 *
 * 2026-10-29 按柱状图技术规格全量化（与发布端 echarts.ts echart-pie 分支逐 key 同构）：
 * - 数据：新增「名称 / 数值」可视化编辑（categories + values），开接口映射时直接吃
 *   applyChartMapping 的产出；历史 `data: [{name,value}]` 仍优先兼容（老实例零变化）。
 * - 形态：内/外半径、圆心、起始角、最小扇区角、扇区间隙、点击分离 —— 饼图专属可配项。
 * - 视觉：扇区色/描边色宽/圆角/阴影可配。
 * - 标签：格式化模板、颜色字号、引导线开关与样式。
 * - 辅助：图例显隐/位置/颜色/字号（饼图缺省底部居中，与柱状图不同源，故本渲染器自带图例，
 *   不走 useEchartOptions 的缺省图例分支）；标题/提示框/动画走 useEchartOptions 通用层。
 * - API 空态：选了「接口读取」却没拿到真实数据时居中提示，并压制示例兜底数据。
 *
 * 全部新键「缺省 = 原行为」门控：无该键的历史实例渲染结果零变化。
 */

/** 标签格式化预设 → ECharts formatter（两端同源常量表，契约测试锁发布端镜像） */
export const PIE_LABEL_FORMATTERS: Record<string, string> = {
  name: "{b}",
  name_percent: "{b}: {d}%",
  name_value: "{b}: {c}",
  name_value_percent: "{b} : {c}\n({d}%)",
  value: "{c}",
  percent: "{d}%",
};

/**
 * sprayv2 工业色板（饼图逐扇区循环）。
 * 2026-10-30 移到 `editor/chart/chartPalettes.ts`：属性面板「扇区数据」的色块要显示
 * 「这一项不选色时实际会拿到的颜色」，与渲染端必须同源；注册侧不能 import 本文件
 * （本文件 import echarts），故两边共读那份纯常量模块。值一字未改。
 */

/** 内置示例（config.data 与 categories/values 都缺位时的兜底，与历史写死值一致） */
const PIE_SAMPLE: { name: string; value: number }[] = [
  { name: "A", value: 1048 },
  { name: "B", value: 735 },
  { name: "C", value: 580 },
  { name: "D", value: 484 },
  { name: "E", value: 300 },
];

/**
 * 图例二维位置（垂直 上/下 × 水平 左/中/右）；饼图缺省底部居中 = 原写死 bottom:0 + 水平自动居中。
 * ⚠ 必须认「top-center」这类带段后缀的值（面板选项就是这种格式）—— 只认裸 "top" 会让
 *   面板的「顶部居左/居中/居右」三项全部失效（2026-10-29 产物执行测试抓出）。
 */
function resolveLegendPos(raw: string | undefined): { vertical: "top" | "bottom"; horizontal: "left" | "center" | "right" } {
  const v = raw || "";
  const vertical: "top" | "bottom" = v.indexOf("bottom") === 0 ? "bottom" : v.indexOf("top") === 0 ? "top" : "bottom";
  const seg = v.split("-")[1];
  const horizontal = seg === "left" || seg === "right" || seg === "center"
    ? seg
    : (v === "left" || v === "right" ? v : "center");
  return { vertical, horizontal };
}

export function PieChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: mergedCfg, loading, error, isApi, blocked, apiData } = useChartData(config);
  config = mergedCfg;
  const isDark = (config.theme as string) !== "light";

  // ── API 空态判定（与发布端 resolveChartApiState 同源）──
  const dataMode = String(config.dataMode ?? "static");
  const hasStaticData = typeof config.staticData === "string" ? config.staticData.trim() !== "" : Boolean(config.staticData);
  const apiOverlay = resolveChartApiOverlay({ dataMode, isApi, loading, error, blocked, apiData, hasStaticData });
  const showApiEmpty = apiOverlay != null;

  // ── 数据：categories + values（新编辑器 / 接口映射）优先，历史 data 兼容 ──
  const cats = Array.isArray(config.categories) ? (config.categories as unknown[]) : [];
  const vals = Array.isArray(config.values) ? (config.values as unknown[]) : [];
  const legacyData = Array.isArray(config.data) ? (config.data as { name: string; value: number }[]) : null;
  let data: { name: string; value: number }[];
  if (showApiEmpty) data = [];
  else if (cats.length > 0) {
    data = cats.map((n, i) => ({ name: String(n ?? ""), value: Number(vals[i]) || 0 }));
  } else if (legacyData && legacyData.length > 0) data = legacyData;
  else if (Array.isArray(config.data)) data = []; // 显式空数组 = 用户清空，不回落示例
  else data = PIE_SAMPLE;

  // ── 形态 ──
  const roseType: string | false =
    config.roseType === "radius" || config.roseType === "area" ? config.roseType : false;
  // 历史 radius/center 键（JSON 写法）优先；否则用新的内/外半径与圆心百分比（缺省 = 原兜底）
  const legacyRadius = config.radius as string | [string, string] | undefined;
  const legacyCenter = config.center as [string, string] | undefined;
  const radiusInner = config.radiusInner as number | string | undefined;
  const radiusOuter = config.radiusOuter as number | string | undefined;
  const radius = legacyRadius != null
    ? legacyRadius
    : (radiusInner != null && radiusInner !== "" || radiusOuter != null && radiusOuter !== "")
      ? [`${radiusInner != null && radiusInner !== "" ? Number(radiusInner) : 0}%`, `${radiusOuter != null && radiusOuter !== "" ? Number(radiusOuter) : 70}%`]
      : (roseType ? ["20%", "65%"] : ["0%", "55%"]);
  const centerX = config.centerX as number | string | undefined;
  const centerY = config.centerY as number | string | undefined;
  const center = legacyCenter != null
    ? legacyCenter
    : (centerX != null && centerX !== "" || centerY != null && centerY !== "")
      ? [`${centerX != null && centerX !== "" ? Number(centerX) : 50}%`, `${centerY != null && centerY !== "" ? Number(centerY) : 50}%`]
      : ["50%", "60%"];
  const startAngle = config.startAngle as number | undefined;
  const minAngle = config.minAngle as number | undefined;
  const padAngle = config.padAngle as number | undefined;
  const selectedMode = config.selectedMode === true ? "single" : undefined;
  const selectedOffset = config.selectedOffset as number | undefined;
  const style = (config.pieStyle as string) ?? "default"; // default | industrial（历史预设，面板不可达）
  const isIndustrial = style === "industrial";

  // ── 视觉样式 ──
  const borderRadius = (config.borderRadius as number) ?? 6;
  const borderWidth = (config.borderWidth as number) ?? 2;
  const borderColor = (config.borderColor as string) || (isDark ? "rgba(0,0,0,0.4)" : "#fff");
  const pieColor = (config.pieColor as string) || "";
  const shadowBlur = config.shadowBlur as number | string | undefined;
  const shadowColor = (config.shadowColor as string) || "";

  // ── 标签 ──
  const showLabel = (config.showLabel as boolean) ?? true;
  const labelPosition = (config.labelPosition as string) || "outside";
  const labelFormatterKey = (config.labelFormatter as string) || "";
  const labelFormatter = PIE_LABEL_FORMATTERS[labelFormatterKey]
    || (isIndustrial ? "{b} : {c}\n({d}%)" : (roseType ? "{b}: {d}%" : "{b}\n{d}%"));
  const labelColor = (config.labelColor as string) || (isDark ? "rgba(255,255,255,0.8)" : "#333");
  const labelFontSizeCfg = config.labelFontSize as number | string | undefined;

  // ── 图例（本渲染器自带：饼图缺省底部居中，与通用层缺省顶部居中不同）──
  const showLegend = config.showLegend !== false;
  const legendPos = resolveLegendPos(config.legendPosition as string | undefined);
  const legendColor = (config.legendColor as string) || (isDark ? "rgba(255,255,255,0.7)" : "#666");
  const legendFontSizeCfg = config.legendFontSize as number | string | undefined;

  // 响应式字体缩放
  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  // 阴影：显式 shadowBlur 才接管；否则保留原「暗 10 / 亮 4」写死值（老实例零变化）
  const shadow = shadowBlur != null && shadowBlur !== ""
    ? { shadowColor: shadowColor || (isDark ? "rgba(0,193,222,0.2)" : "rgba(0,0,0,0.1)"), shadowBlur: Number(shadowBlur) }
    : (isDark ? { shadowColor: "rgba(0,193,222,0.2)", shadowBlur: 10 } : { shadowColor: "rgba(0,0,0,0.1)", shadowBlur: 4 });

  const seriesItem: Record<string, unknown> = {
    type: "pie",
    radius: isIndustrial ? "55%" : radius,
    center: isIndustrial ? ["50%", "60%"] : center,
    roseType: roseType || undefined,
    selectedMode: isIndustrial ? "single" : selectedMode,
    ...(selectedOffset != null ? { selectedOffset: Number(selectedOffset) } : {}),
    ...(startAngle != null ? { startAngle: Number(startAngle) } : {}),
    ...(minAngle != null ? { minAngle: Number(minAngle) } : {}),
    ...(padAngle != null ? { padAngle: Number(padAngle) } : {}),
    itemStyle: {
      borderRadius,
      borderColor,
      borderWidth,
      ...shadow,
    },
    label: {
      show: showLabel,
      position: labelPosition,
      color: labelColor,
      fontSize: labelFontSizeCfg != null && labelFontSizeCfg !== "" ? Number(labelFontSizeCfg) : fs.label,
      formatter: labelFormatter,
    },
    labelLine: {
      // 缺省跟随 showLabel（原行为）；显式 showLabelLine 才独立控制
      show: config.showLabelLine != null ? config.showLabelLine === true : showLabel,
      length: config.labelLineLength != null ? Number(config.labelLineLength) : Math.max(8, Math.round(12 * scale)),
      length2: config.labelLineLength2 != null ? Number(config.labelLineLength2) : Math.max(10, Math.round(16 * scale)),
      lineStyle: {
        color: (config.labelLineColor as string) || (isDark ? "rgba(255,255,255,0.2)" : "#ccc"),
        width: 1,
      },
    },
    emphasis: {
      label: { show: true, fontSize: Math.max(10, Math.round(14 * scale)), fontWeight: "bold" },
      itemStyle: { shadowBlur: 20, shadowColor: "rgba(0,193,222,0.4)" },
      scaleSize: 8,
    },
    animationType: "scale",
    animationEasing: "elasticOut",
    data: data.map((d, i) => ({
      ...d,
      // 逐扇区配色（2026-10-30 补齐柱状图同款能力）：扇区自己选过色 > 统一扇区颜色 > 工业色板循环。
      // itemColors 缺位 / 该项空串 → 与改动前逐字同色（老实例零变化）。发布端 echart-pie 分支孪生。
      itemStyle: { color: resolveItemColor(config.itemColors, i, pieColor, PIE_INDUSTRIAL_COLORS) },
    })),
  };

  const legend: Record<string, unknown> = {
    show: showLegend,
    textStyle: {
      color: legendColor,
      fontSize: legendFontSizeCfg != null && legendFontSizeCfg !== "" ? Number(legendFontSizeCfg) : fs.legend,
    },
    itemWidth: Math.max(8, Math.round(10 * scale)),
    itemHeight: Math.max(8, Math.round(10 * scale)),
    itemGap: Math.max(6, Math.round(12 * scale)),
    type: "scroll",
  };
  if (legendPos.vertical === "bottom") legend.bottom = 0; else legend.top = 0;
  if (legendPos.horizontal === "center") legend.left = "center";
  else if (legendPos.horizontal === "right") legend.right = 0;
  else legend.left = 0;
  // 与标题落同一条垂直边时推到对侧，避免文字重叠（与通用层同口径）
  if (config.showTitle !== false && config.title && legendPos.vertical === (String(config.titlePosition || "").indexOf("bottom") === 0 ? "bottom" : "top")) {
    delete legend.left;
    legend.right = 0;
  }

  const baseOption: Record<string, unknown> = {
    legend,
    series: [seriesItem],
  };

  const option = useEchartOptions(config, baseOption, scale);

  const dataStatus = showApiEmpty
    ? null
    : !isApi
      ? null
      : loading
        ? { label: i18n.t("editor:PieChartRenderer.label_1"), color: "rgba(33,150,243,0.92)" }
        : error
          ? { label: i18n.t(`editor:PieChartRenderer.t_2`, { p0: error }), color: "rgba(211,47,47,0.92)" }
          : blocked
            ? { label: i18n.t("editor:PieChartRenderer.label_3"), color: "rgba(237,108,2,0.92)" }
            : { label: i18n.t("editor:PieChartRenderer.label_4"), color: "rgba(46,160,67,0.92)" };

  return (
    <Box sx={{ ...CHART_BOX_SX, position: "relative" }}>
      <ReactEChartsCore
        echarts={echarts}
        option={option}
        theme={isDark ? "industrial-dark" : undefined}
        notMerge
        lazyUpdate
        opts={{ devicePixelRatio: dpr }}
        style={{ width: "100%", height: "100%" }}
      />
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
