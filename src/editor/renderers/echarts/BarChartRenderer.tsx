import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { echarts, PALETTE, CHART_BOX_SX, createBarGradient, calcFontScale, chartFontSizes, calcDevicePixelRatio } from "./echartsCore";
import { useEchartOptions } from "./useEchartOptions";
import type { ComponentRendererProps } from "../../../types/editor";
import { useChartData } from "./useChartData";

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
  config = useChartData(config);
  const isDark = (config.theme as string) !== "light";
  const orientation = (config.orientation as string) || "vertical";
  const categories = (config.categories as string[]) || ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const values = (config.values as number[] | number[][]) || [120, 200, 150, 80, 70, 110, 130];
  const seriesName = (config.seriesName as string | string[]) || "数据";
  const seriesColors = (config.seriesColors as string[]) || [];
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
  const stackCfg = (config.stack as string) || "";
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
  const axisLabelColorCfg = (config.axisLabelColor as string) || "";
  const showSplitLine = config.showSplitLine as boolean | undefined;
  const yAxisMinRaw = config.yAxisMin as number | string | undefined;
  const yAxisMaxRaw = config.yAxisMax as number | string | undefined;
  const yAxisMinNum = yAxisMinRaw == null || yAxisMinRaw === "" ? undefined : Number(yAxisMinRaw);
  const yAxisMaxNum = yAxisMaxRaw == null || yAxisMaxRaw === "" ? undefined : Number(yAxisMaxRaw);

  // 响应式字体缩放
  const scale = calcFontScale(width, height);
  const fs = chartFontSizes(scale);
  const dpr = calcDevicePixelRatio(width, height);

  // sprayv2 工业风多色
  const industrialColors = ["#1089E7", "#F57474", "#56D0E3", "#F8B448", "#8B78F6"];

  // 多系列归一化
  const isMultiSeries = Array.isArray(values) && values.length > 0 && Array.isArray((values as number[][])[0]);
  const seriesData: number[][] = isMultiSeries ? (values as number[][]) : [values as number[]];
  const seriesNames: string[] = Array.isArray(seriesName) ? seriesName : [seriesName as string];
  const isIndustrial = style === "industrial";
  const isHorizontal = orientation === "horizontal";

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
      name: seriesNames[0] || "数据",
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
      name: "框",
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
    seriesData.forEach((data, i) => {
      // 柱体颜色可配：系列独立色 > 全局柱体色(barColor) > 工业五色循环
      const color = (seriesColors[i] != null && seriesColors[i] !== "")
        ? seriesColors[i]
        : (barColorCfg || industrialColors[i % industrialColors.length]);
      const barGrad = gradient
        ? createBarGradient(color, `${color}33`, orientation as "vertical" | "horizontal")
        : color;

      const mainBar: Record<string, unknown> = {
        name: seriesNames[i] || `系列${i + 1}`,
        type: "bar",
        data,
        barWidth: isIndustrial ? "30%" : (barWidthCfg || "45%"),
        ...(barGapCfg ? { barGap: barGapCfg } : {}),
        ...(barCategoryGapCfg ? { barCategoryGap: barCategoryGapCfg } : {}),
        ...(stackCfg ? { stack: stackCfg } : {}),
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
          name: `${seriesNames[i] || `系列${i + 1}`}框`,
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
      color: axisLabelColorCfg || (isDark ? "rgba(255,255,255,0.6)" : "#666"),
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
      color: axisLabelColorCfg || (isDark ? "rgba(255,255,255,0.4)" : "#999"),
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

  return (
    <Box sx={CHART_BOX_SX}>
      <ReactEChartsCore
        echarts={echarts}
        option={option}
        theme={isDark ? "industrial-dark" : undefined}
        notMerge
        lazyUpdate
        opts={{ devicePixelRatio: dpr }}
        style={{ width: "100%", height: "100%" }}
      />
    </Box>
  );
}
