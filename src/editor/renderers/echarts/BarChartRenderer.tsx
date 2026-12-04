import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, PALETTE, CHART_BOX_SX, createBarGradient, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartData } from "./useChartData";
import { resolveChartApiOverlay, ChartApiOverlay } from "./chartApiEmptyState";
import { SERIES_PALETTE, resolveSeriesColor } from "../../chart/chartPalettes";
import i18n from "../../../core/i18n";

/**
 * 柱状图 — 对标 sprayv2 工业风格 + 响应式字体
 *
 * sprayv2 双层横向条形图特征：
 * - 数据条：barWidth 10, barBorderRadius 20, 多色 ['#1089E7','#F57474','#56D0E3','#F8B448','#8B78F6']
 * - 外框条：barGap '-100%', barWidth 15, color 'none', borderColor '#00c1de', borderWidth 3, barBorderRadius 15
 * - Y轴反转，rich 文本编号圆点 backgroundColor '#339911'
 * - grid: top '0%', left '25%', right '25%'
 * - xAxis: show false
 */
export function BarChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: mergedCfg, loading, error, isApi, blocked, apiData } = useChartData(config);
  config = mergedCfg;
  const isDark = (config.theme as string) !== "light";
  const orientation = (config.orientation as string) || "vertical";
  // API 模式空态：选了「接口读取」却还没拿到真实数据时，居中提示（对齐树组件「中间提示」），
  // 并抑制下面两组写死的示例兜底，避免画布上出现假柱状图骗自己。
  const dataMode = String(config.dataMode ?? "static");
  const hasStaticData = typeof config.staticData === "string" ? config.staticData.trim() !== "" : Boolean(config.staticData);
  const apiOverlay = resolveChartApiOverlay({ dataMode, isApi, loading, error, blocked, apiData, hasStaticData });
  const showApiEmpty = apiOverlay != null;
  const categories = showApiEmpty
    ? []
    : (config.categories as string[]) || ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const values = showApiEmpty
    ? []
    : (config.values as number[] | number[][]) || [120, 200, 150, 80, 70, 110, 130];
  const seriesName = (config.seriesName as string | string[]) || i18n.t("editor:BarChartRenderer.s_1");
  // seriesColors 不在此处预处理：取色统一走 chartPalettes.resolveSeriesColor（见下方柱体颜色），
  // 它认 null / 洞 为「未写」，与属性面板色块、发布端孪生三处同一个判据。
  const borderRadius = (config.borderRadius as number) ?? 4;
  const showLabel = (config.showLabel as boolean) ?? false;
  const gradient = (config.gradient as boolean) ?? true;
  const showBorder = (config.showBorder as boolean) ?? false;
  const borderWidth = (config.borderWidth as number) ?? 14;
  const borderColor = (config.borderColor as string) ?? PALETTE.primary;
  const style = (config.barStyle as string) ?? "default"; // default | industrial

  // 2026-10-27 柱状图属性栏全量化：bar 专属可配项（与发布端 echarts.ts echart-bar 分支逐 key 同构）。
  // 全部「缺省 = 原行为」门控，老实例渲染结果零变化。
  const barWidthCfg = (config.barWidth as string) || "";
  const barGapCfg = (config.barGap as string) || "";
  const barCategoryGapCfg = (config.barCategoryGap as string) || "";
  const barColorCfg = (config.barColor as string) || "";
  const showBackground = (config.showBackground as boolean) ?? false;
  const barBgColor = (config.barBgColor as string) || "";
  const labelPositionCfg = (config.labelPosition as string) || "";
  const labelColorCfg = (config.labelColor as string) || "";
  const labelFontSizeCfg = config.labelFontSize as number | string | undefined;
  const showXAxis = config.showXAxis as boolean | undefined;
  const showYAxis = config.showYAxis as boolean | undefined;
  const xAxisNameCfg = (config.xAxisName as string) || "";
  const yAxisNameCfg = (config.yAxisName as string) || "";
  const axisLabelRotateCfg = config.axisLabelRotate as number | string | undefined;
  const axisLabelColorCfg = (config.axisLabelColor as string) || ""; // 历史遗留共享键：两轴回退仍认（老实例零回归）
  const catLabelColorCfg = (config.catLabelColor as string) || "";
  const valueLabelColorCfg = (config.valueLabelColor as string) || "";
  const showSplitLine = config.showSplitLine as boolean | undefined;
  const yAxisMinRaw = config.yAxisMin as number | string | undefined;
  const yAxisMaxRaw = config.yAxisMax as number | string | undefined;
  const yAxisMinNum = yAxisMinRaw == null || yAxisMinRaw === "" ? undefined : Number(yAxisMinRaw);
  const yAxisMaxNum = yAxisMaxRaw == null || yAxisMaxRaw === "" ? undefined : Number(yAxisMaxRaw);

  // 响应式字体缩放
  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  // sprayv2 工业风多色（= chartPalettes.SERIES_PALETTE，与属性面板系列色块缺省值同一张表，
  // 三方一致性由 codegen/__test__/echart-series-colors.test.ts 锁）
  const industrialColors = SERIES_PALETTE;

  // 多系列归一化
  const isMultiSeries = Array.isArray(values) && values.length > 0 && Array.isArray((values as number[][])[0]);
  const seriesData: number[][] = isMultiSeries ? (values as number[][]) : [values as number[]];
  const seriesNames: string[] = Array.isArray(seriesName) ? seriesName : [seriesName as string];

  // 布局方式（取代隐藏的「堆叠标识」文本）：分组并排 / 堆叠 / 百分比堆叠。
  // 缺省 undefined = 分组并排（与旧无 stack 行为一致）；遗留 config.stack 仍兼容视为堆叠。
  const layout = (config.barLayout as string) || ((config.stack as string) ? "stacked" : "grouped");
  const isStacked = layout === "stacked" || layout === "percent";
  const isPercent = layout === "percent";
  // 百分比堆叠：按类目把各系列数值归一为 100（仅渲染层缩放，不改存值）
  let displaySeries = seriesData;
  if (isPercent) {
    const catSums = (seriesData[0] || []).map((_, ci) => {
      let s = 0;
      for (const d of seriesData) s += Number(d[ci]) || 0;
      return s || 1;
    });
    displaySeries = seriesData.map((d) => d.map((v, ci) => ((Number(v) || 0) / catSums[ci]) * 100));
  }
  const isIndustrial = style === "industrial";
  const isHorizontal = orientation === "horizontal";

  // 分组并排多系列：自适应柱宽，杜绝 N×固定宽度溢出/重叠（堆叠每类目单柱无需）。
  // 单系列沿用 45% 观感；多系列按可用带宽均分（含柱间/类目间隙），并受 barWidth 上限约束防止重叠。
  let barWidthVal: string;
  let barGapVal: string | undefined;
  let barCatGapVal: string | undefined;
  if (isIndustrial) {
    barWidthVal = "30%";
  } else if (isStacked) {
    barWidthVal = barWidthCfg || "45%";
  } else {
    const nS = displaySeries.length;
    if (nS <= 1) {
      barWidthVal = barWidthCfg || "45%";
    } else {
      const catGap = 20;
      const bandUsable = 100 - catGap;
      const gapRatio = 0.25;
      let fit = ((1 - gapRatio) * bandUsable) / nS;
      let gap = (gapRatio * bandUsable) / (nS - 1);
      const cap = parseFloat(barWidthCfg) || 45;
      let eff = Math.min(cap, fit);
      if (gap < 1) gap = 1;
      if (eff < 2) eff = 2;
      barWidthVal = eff + "%";
      barGapVal = gap.toFixed(1) + "%";
      barCatGapVal = catGap + "%";
    }
  }

  // 缩放后的柱体尺寸
  const scaledBarWidth = isIndustrial && isHorizontal ? Math.max(6, Math.round(10 * scale)) : undefined;
  const scaledBorderBarWidth = isIndustrial && isHorizontal ? Math.max(8, Math.round(15 * scale)) : undefined;

  // ── 构造系列 ──
  const series: Record<string, unknown>[] = [];

  if (isIndustrial && isHorizontal) {
    // sprayv2 双层横向条形图模式
    const data = seriesData[0];
    const maxVal = Math.max(...data, 1);

    // 数据条
    series.push({
      name: seriesNames[0] || i18n.t("editor:BarChartRenderer.s_2"),
      type: "bar",
      yAxisIndex: 0,
      data,
      barWidth: scaledBarWidth,
      label: {
        show: true,
        position: "right",
        formatter: "{c}%",
        color: isDark ? "rgba(255,255,255,0.8)" : "#666",
        fontSize: fs.label,
      },
      itemStyle: {
        barBorderRadius: Math.max(10, Math.round(20 * scale)),
        color: (params: { dataIndex: number }) => industrialColors[params.dataIndex % industrialColors.length],
      },
    });

    // 外框条
    series.push({
      name: i18n.t("editor:BarChartRenderer.name_框_4"),
      type: "bar",
      yAxisIndex: 1,
      barGap: "-100%",
      data: data.map(() => maxVal * 1.2),
      barWidth: scaledBorderBarWidth,
      itemStyle: {
        color: "none",
        borderColor: "#00c1de",
        borderWidth: Math.max(1, Math.round(3 * scale)),
        barBorderRadius: Math.max(8, Math.round(15 * scale)),
      },
      silent: true,
      tooltip: { show: false },
    });
  } else {
    // 通用模式
    displaySeries.forEach((data, i) => {
      // 柱体颜色可配：系列独立色 > 全局柱体色(barColor) > 工业五色循环。
      // 2026-10-30 换成共享判据 resolveSeriesColor：洞 / null / "null" 都算「没写」（面板色块同一函数）
      const color = resolveSeriesColor(config.seriesColors, i, barColorCfg, SERIES_PALETTE);
      const barGrad = gradient
        ? createBarGradient(color, `${color}33`, orientation as "vertical" | "horizontal")
        : color;

      const mainBar: Record<string, unknown> = {
        name: seriesNames[i] || i18n.t("editor:BarChartRenderer.t_3", { p0: i + 1 }),
        type: "bar",
        data,
        barWidth: barWidthVal,
        ...(barGapCfg ? { barGap: barGapCfg } : (barGapVal ? { barGap: barGapVal } : {})),
        ...(barCategoryGapCfg ? { barCategoryGap: barCategoryGapCfg } : (barCatGapVal ? { barCategoryGap: barCatGapVal } : {})),
        ...(isStacked ? { stack: "total" } : {}),
        label: {
          show: showLabel,
          position: labelPositionCfg || (isHorizontal ? "right" : "top"),
          color: labelColorCfg || (isDark ? "rgba(255,255,255,0.7)" : "#666"),
          fontSize: labelFontSizeCfg != null && labelFontSizeCfg !== "" ? Number(labelFontSizeCfg) : fs.label,
        },
        itemStyle: {
          borderRadius: isHorizontal
            ? [0, borderRadius, borderRadius, 0]
            : [borderRadius, borderRadius, 0, 0],
          color: barGrad,
          ...(isDark && gradient ? {
            shadowColor: color,
            shadowBlur: 6,
          } : {}),
        },
        ...(showBackground ? {
          showBackground: true,
          backgroundStyle: { color: barBgColor || (isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)") },
        } : {}),
        emphasis: {
          itemStyle: {
            shadowBlur: 12,
            shadowColor: color,
          },
        },
      };
      series.push(mainBar);

      // 双层边框条
      if (showBorder) {
        const borderBar: Record<string, unknown> = {
          name: i18n.t("editor:BarChartRenderer.t_5", {
            p0: seriesNames[i] || i18n.t("editor:BarChartRenderer.t_3", { p0: i + 1 }),
          }),
          type: "bar",
          barGap: "-100%",
          barWidth: `${borderWidth}px`,
          data: data.map(() => Math.max(...data) * 1.2),
          itemStyle: {
            color: "none",
            borderColor,
            borderWidth: 2,
            borderRadius: isHorizontal
              ? [0, borderRadius + 2, borderRadius + 2, 0]
              : [borderRadius + 2, borderRadius + 2, 0, 0],
          },
          silent: true,
          tooltip: { show: false },
        };
        series.push(borderBar);
      }
    });
  }

  // ── 坐标轴 ──
  const axisCategory: Record<string, unknown> = {
    type: "category",
    data: categories,
    axisLine: { lineStyle: { color: isDark ? "rgba(255,255,255,0.12)" : "#ccc" } },
    axisTick: { show: false },
    axisLabel: {
      color: catLabelColorCfg || axisLabelColorCfg || (isDark ? "rgba(255,255,255,0.6)" : "#666"),
      fontSize: fs.axisLabel,
      ...(axisLabelRotateCfg != null && axisLabelRotateCfg !== "" && Number(axisLabelRotateCfg) !== 0
        ? { rotate: Number(axisLabelRotateCfg) }
        : {}),
    },
  };
  const axisValue: Record<string, unknown> = {
    type: "value",
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: {
      color: valueLabelColorCfg || axisLabelColorCfg || (isDark ? "rgba(255,255,255,0.4)" : "#999"),
      fontSize: fs.axisLabelSmall,
    },
    splitLine: {
      ...(showSplitLine === false ? { show: false } : {}),
      lineStyle: {
        color: isDark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)",
        type: "dashed" as const,
      },
    },
    ...(yAxisMinNum != null ? { min: yAxisMinNum } : {}),
    ...(yAxisMaxNum != null ? { max: yAxisMaxNum } : {}),
  };

  // 轴门控按槽位（xAxis/yAxis）施加，与 orientation 解耦；industrial 横向保持原专属构造。
  const commonXAxis = isHorizontal ? axisValue : axisCategory;
  const commonYAxis = isHorizontal ? axisCategory : axisValue;

  // sprayv2 工业横向模式: 双 Y 轴
  const yAxisConfig = isIndustrial && isHorizontal ? [
    {
      ...axisCategory,
      inverse: true,
      axisLine: { show: false },
      splitLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: "#fff",
        fontSize: fs.axisLabel,
        formatter: (value: string, index: number) => {
          return `{lg|${index + 1}}  {title|${value}}`;
        },
        rich: {
          lg: {
            backgroundColor: "#339911",
            color: "#fff",
            borderRadius: 15,
            align: "center",
            width: Math.max(10, Math.round(15 * scale)),
            height: Math.max(10, Math.round(15 * scale)),
            fontSize: fs.subtitle,
          },
          title: {
            color: "#fff",
            fontSize: fs.axisLabel,
          },
        },
      },
    },
    {
      type: "value" as const,
      inverse: true,
      axisLine: { show: false },
      splitLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        fontSize: fs.axisLabel,
        color: "#fff",
      },
    },
  ] : undefined;

  // 2026-10-27：轴显隐/轴名按槽位门控（与 orientation 解耦），industrial 横向保持原专属构造。
  const baseOption: Record<string, unknown> = {
    grid: isIndustrial && isHorizontal
      ? { top: "0%", left: "25%", right: "25%", bottom: "5%" }
      : { left: "8%", right: "5%", top: showBorder ? "12%" : "15%", bottom: "12%", containLabel: true },
    ...(isIndustrial && isHorizontal
      ? { xAxis: { show: false }, yAxis: yAxisConfig }
      : {
          xAxis: {
            ...commonXAxis,
            ...(showXAxis === false ? { show: false } : {}),
            ...(xAxisNameCfg ? { name: xAxisNameCfg } : {}),
          },
          yAxis: {
            ...commonYAxis,
            ...(showYAxis === false ? { show: false } : {}),
            ...(yAxisNameCfg ? { name: yAxisNameCfg } : {}),
          },
        }),
    series,
  };

  const option = useEchartOptions(config, baseOption, scale);

  // 接口取数状态条：直接回答「我设置的接口有没有生效」。
  // API 模式激活时显示一个小角标 —— 加载中（蓝）/ 失败（红）/ 静态模式停用（橙）/ 成功接入（绿）。
  // 居中空态覆盖层已显示更醒目的提示时，这里让位不重复（避免「加载中」既在中间又在左下角）。
  const dataStatus = showApiEmpty
    ? null
    : !isApi
      ? null
      : loading
        ? { label: i18n.t("editor:BarChartRenderer.label_数据加载中_1"), color: "rgba(33,150,243,0.92)" }
        : error
          ? { label: i18n.t("editor:BarChartRenderer.t_7", { p0: error }), color: "rgba(211,47,47,0.92)" }
          : blocked
            ? { label: i18n.t("editor:BarChartRenderer.label_静态模式_接口已停用_2"), color: "rgba(237,108,2,0.92)" }
            : { label: i18n.t("editor:BarChartRenderer.label_接口数据已接入_3"), color: "rgba(46,160,67,0.92)" };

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
            position: "absolute",
            left: 8,
            bottom: 8,
            px: 1,
            py: 0.25,
            borderRadius: 1,
            fontSize: 11,
            lineHeight: 1.4,
            color: "#fff",
            bgcolor: dataStatus.color,
            display: "flex",
            alignItems: "center",
            gap: 0.5,
            pointerEvents: "none",
            zIndex: 2,
            maxWidth: "92%",
          }}
        >
          {loading && <CircularProgress size={12} sx={{ color: "#fff" }} />}
          <span>{dataStatus.label}</span>
        </Box>
      )}
    </Box>
  );
}
