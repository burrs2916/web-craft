import { useMemo } from "react";
import { scaleFont } from "./echartsCore";
import type { ComponentRendererProps } from "../../../types/editor";


/**
 * 从组件 config 中提取 ECharts 通用配置
 * - 合并暗色主题
 * - 支持数据绑定模板变量
 * - 响应式字体缩放
 */
export function useEchartOptions(
  config: ComponentRendererProps["config"],
  baseOption: Record<string, unknown>,
  fontScale: number = 1,
) {
  const isDark = (config.theme as string) !== "light";
  const customOption = config.option as Record<string, unknown> | undefined;
  const backgroundColor = config.backgroundColor as string | undefined;
  const showTitle = config.showTitle as boolean;
  const titleText = config.title as string | undefined;
  // 2026-10-27 柱状图属性栏全量化：通用选项可配（位置/颜色/字号/图例/tooltip 门控/缩放/动画）。
  // 全部「缺省 = 原行为」门控（undefined 走原写死值），老实例渲染结果零变化；
  // 发布端 applyCommonOptions 逐 key 同构（契约测试锁）。
  const titlePosition = config.titlePosition as string | undefined;
  const titleColor = config.titleColor as string | undefined;
  const titleFontSize = config.titleFontSize as number | string | undefined;
  const showLegend = config.showLegend as boolean | undefined;
  const legendPosition = config.legendPosition as string | undefined;
  const showTooltip = config.showTooltip as boolean | undefined;
  const showDataZoom = config.showDataZoom as boolean | undefined;
  const dataZoomType = config.dataZoomType as string | undefined;
  const showAnimation = config.showAnimation as boolean | undefined;
  const animationDuration = config.animationDuration as number | string | undefined;

  return useMemo(() => {
    const merged: Record<string, unknown> = { ...baseOption };

    // 标题位置解析（二维：垂直 上/下 × 水平 左/中/右；缺省顶部居中 = 原行为）
    const tpRaw = titlePosition || "";
    const titleVPos: "top" | "bottom" = tpRaw.indexOf("bottom") === 0 ? "bottom" : "top";
    const tpSeg = tpRaw.split("-")[1];
    const titleHPos: "left" | "center" | "right" =
      tpSeg === "left" || tpSeg === "right" || tpSeg === "center" ? tpSeg : "center";

    // 标题
    if (showTitle !== false && titleText) {
      const titleObj: Record<string, unknown> = {
        text: titleText,
        textStyle: {
          color: titleColor || (isDark ? "#fff" : "#333"),
          fontSize: titleFontSize != null && titleFontSize !== "" ? Number(titleFontSize) : scaleFont(14, fontScale),
          fontWeight: 600,
        },
      };
      if (titleVPos === "bottom") titleObj.bottom = 8; else titleObj.top = 8;
      if (titleHPos === "center") titleObj.left = "center";
      else if (titleHPos === "right") titleObj.right = 0;
      else titleObj.left = 0;
      merged.title = titleObj;
    }

    // Tooltip（显式 showTooltip === false 才关；老配置 undefined → 恒显，行为不变）
    if (showTooltip !== false && !merged.tooltip) {
      merged.tooltip = {
        trigger: "item",
        backgroundColor: isDark ? "rgba(20,30,50,0.9)" : "rgba(255,255,255,0.95)",
        borderColor: isDark ? "rgba(0,193,222,0.3)" : "#ddd",
        textStyle: { color: isDark ? "#fff" : "#333", fontSize: scaleFont(12, fontScale) },
      };
    }

    // 图例（二维位置：垂直 上/下 × 水平 左/中/右；缺省顶部居中 = 原行为）
    // 与标题落在同一条垂直边时，图例水平推到对侧，避免文字重叠（仅图例无标题则保持用户设定）
    const multiSeriesValues = Array.isArray(config.values) && Array.isArray((config.values as unknown[][])?.[0]);
    if ((showLegend === true || (multiSeriesValues && showLegend !== false)) && !merged.legend) {
      const lpRaw = legendPosition || "";
      let legendVPos: "top" | "bottom" = "top";
      let legendHPos: "left" | "center" | "right" = "center";
      if (lpRaw.indexOf("bottom") === 0) legendVPos = "bottom";
      else if (lpRaw === "left" || lpRaw === "right") { legendVPos = "top"; legendHPos = lpRaw; }
      const lpSeg = lpRaw.split("-")[1];
      if (lpSeg === "left" || lpSeg === "right" || lpSeg === "center") legendHPos = lpSeg;
      const legend: Record<string, unknown> = {
        type: "scroll",
        textStyle: { color: isDark ? "rgba(255,255,255,0.7)" : "#666", fontSize: scaleFont(11, fontScale) },
      };
      if (legendVPos === "bottom") legend.bottom = 0; else legend.top = 0;
      if (legendHPos === "center") legend.left = "center";
      else if (legendHPos === "right") legend.right = 0;
      else legend.left = 0;
      // 与标题同边 → 图例水平推到对侧，避免重叠
      if (showTitle !== false && titleText && legendVPos === titleVPos) {
        delete legend.left;
        legend.right = 0;
      }
      merged.legend = legend;
    }

    // 数据缩放（默认关）
    if (showDataZoom === true && !merged.dataZoom) {
      merged.dataZoom = [{ type: dataZoomType || "slider", xAxisIndex: 0 }];
    }

    // 背景色
    if (backgroundColor) {
      merged.backgroundColor = backgroundColor;
    }

    // 动画（缺省开 = ECharts 默认；显式 false 才关）
    if (showAnimation === false) {
      merged.animation = false;
    }
    if (animationDuration != null && animationDuration !== "") {
      merged.animationDuration = Number(animationDuration);
    }

    // 用户自定义 option 覆盖（高级模式，最后合并）
    if (customOption && typeof customOption === "object" && Object.keys(customOption).length > 0) {
      deepMerge(merged, customOption);
    }

    return merged;
  }, [baseOption, customOption, isDark, showTitle, titleText, titlePosition, titleColor, titleFontSize,
    showLegend, legendPosition, showTooltip, showDataZoom, dataZoomType, showAnimation,
    animationDuration, backgroundColor, fontScale]);
}

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>) {
  for (const key of Object.keys(source)) {
    if (
      source[key] &&
      typeof source[key] === "object" &&
      !Array.isArray(source[key]) &&
      target[key] &&
      typeof target[key] === "object" &&
      !Array.isArray(target[key])
    ) {
      deepMerge(
        target[key] as Record<string, unknown>,
        source[key] as Record<string, unknown>,
      );
    } else {
      target[key] = source[key];
    }
  }
}

/**
 * 传感器仪表盘预设配置 — 对标 sprayv2 工业配色
 * sprayv2 统一三色分段: #228b22(绿) → #48b(钢蓝) → #ff4500(红)
 * 各传感器 min/max 精确取自 sprayv2 show.js / showzc.js
 */
export const SENSOR_PRESETS: Record<string, {
  min: number; max: number; unit: string; colorStops: [number, string][];
}> = {
  windSpeed: {
    min: 0.4, max: 15, unit: "m/s",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  windPressure: {
    min: 30, max: 110, unit: "Pa",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  co: {
    min: 0, max: 100, unit: "ppm",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  ch4: {
    min: 0, max: 100, unit: "ppm",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  temperature: {
    min: 0, max: 100, unit: "°C",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  dust: {
    min: 0, max: 10, unit: "mg/m³",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
  flowRate: {
    min: 0, max: 100, unit: "m³/h",
    colorStops: [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]],
  },
};
