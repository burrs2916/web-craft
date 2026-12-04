import i18n from "../../../core/i18n";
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
  // 图例样式（2026-10-30 由饼图定稿口径推广到全家族）：非空才覆盖，缺省 = 原写死值（老实例零变化）。
  // 与发布端 applyCommonOptions 的 legend 分支逐 key 同构。
  const legendColor = config.legendColor as string | undefined;
  const legendFontSize = config.legendFontSize as number | string | undefined;
  const showTooltip = config.showTooltip as boolean | undefined;
  // 触发方式（2026-10-29 诚实性修复）：面板早已声明 tooltipTrigger，但两端都写死 trigger:"item"
  // → 面板承诺了却改不动画面的假控件。非空才生效，缺省 = 原 "item"（老实例零变化）。
  const tooltipTrigger = config.tooltipTrigger as string | undefined;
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
        trigger: tooltipTrigger === "axis" ? "axis" : "item",
        backgroundColor: isDark ? "rgba(20,30,50,0.9)" : "rgba(255,255,255,0.95)",
        borderColor: isDark ? "rgba(0,193,222,0.3)" : "#ddd",
        textStyle: { color: isDark ? "#fff" : "#333", fontSize: scaleFont(12, fontScale) },
      };
    }

    // 图例（二维位置：垂直 上/下 × 水平 左/中/右；缺省顶部居中 = 原行为）
    // 与标题落在同一条垂直边时，图例水平推到对侧，避免文字重叠（仅图例无标题则保持用户设定）
    const multiSeriesValues = Array.isArray(config.values) && Array.isArray((config.values as unknown[][])?.[0]);
    if ((showLegend === true || (multiSeriesValues && showLegend !== false)) && !merged.legend) {
      merged.legend = buildCommonLegend(
        { legendPosition, legendColor, legendFontSize, showTitle, title: titleText, titleVPos },
        isDark,
        fontScale,
      );
    }
    // 图例项补名（2026-10-30）：ECharts 的图例项来自 series.name，系列没名字时 legend 对象照样
    // 建好、画布上却一个图例项都不出 —— 面板的「显示图例」于是在 14 张单系列图上变成假控件
    //（实测锁 echart-legend-real.test.ts）。这里只在**图例已经打开且本图没自己指定 legend.data**
    // 时按图形补一个真实名称：图例关着 = 一个键都不加（老实例零变化）。
    nameSeriesForLegend(merged);

    // 数据缩放（默认关）
    // dataZoomType=both：滑块 + 拖拽两条同时挂（K 线/时序类既要拖拽平移又要滑块选段）。
    // 与发布端 applyCommonOptions 同构；旧值 slider/inside 行为零变化。
    if (showDataZoom === true && !merged.dataZoom) {
      const dzType = dataZoomType === "both" ? ["inside", "slider"] : [dataZoomType || "slider"];
      merged.dataZoom = dzType.map((t) => ({ type: t, xAxisIndex: 0 }));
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
    showLegend, legendPosition, legendColor, legendFontSize, showTooltip, tooltipTrigger, showDataZoom, dataZoomType, showAnimation,
    animationDuration, backgroundColor, fontScale]);
}

export interface CommonLegendCfg {
  legendPosition?: string;
  legendColor?: string;
  legendFontSize?: number | string;
  showTitle?: boolean;
  title?: string;
  /** 标题落在哪条垂直边：图例与标题同边时把图例水平推到对侧，避免文字重叠 */
  titleVPos?: "top" | "bottom";
}

/**
 * 通用层图例构造 —— 编辑区唯一本体（2026-10-30 从 useEchartOptions 的图例分支原样抽出）。
 *
 * 抽出来的理由与 chartAxisConfig.applyAxisCfg 同一条：契约测试要能跑**真管线**，而不是在测试里
 * 把判据重抄一遍（重抄的锁只证明测试和自己的抄本一致）。发布端 applyCommonOptions 的 legend
 * 分支是它的孪生实现，两端逐字段等价由 chart-legend-style.test.ts 锁。
 *
 * 缺省 = 原行为：legendColor / legendFontSize 未写时，沿用暗/亮两套写死色与响应式字号 11。
 */
export function buildCommonLegend(
  cfg: CommonLegendCfg,
  isDark: boolean,
  fontScale: number = 1,
): Record<string, unknown> {
  const lpRaw = cfg.legendPosition || "";
  let legendVPos: "top" | "bottom" = "top";
  let legendHPos: "left" | "center" | "right" = "center";
  if (lpRaw.indexOf("bottom") === 0) legendVPos = "bottom";
  else if (lpRaw === "left" || lpRaw === "right") { legendVPos = "top"; legendHPos = lpRaw; }
  const lpSeg = lpRaw.split("-")[1];
  if (lpSeg === "left" || lpSeg === "right" || lpSeg === "center") legendHPos = lpSeg;
  const legend: Record<string, unknown> = {
    type: "scroll",
    textStyle: {
      color: cfg.legendColor || (isDark ? "rgba(255,255,255,0.7)" : "#666"),
      fontSize: cfg.legendFontSize != null && cfg.legendFontSize !== "" ? Number(cfg.legendFontSize) : scaleFont(11, fontScale),
    },
  };
  if (legendVPos === "bottom") legend.bottom = 0; else legend.top = 0;
  if (legendHPos === "center") legend.left = "center";
  else if (legendHPos === "right") legend.right = 0;
  else legend.left = 0;
  // 与标题同边 → 图例水平推到对侧，避免重叠
  if (cfg.showTitle !== false && cfg.title && legendVPos === cfg.titleVPos) {
    delete legend.left;
    legend.right = 0;
  }
  return legend;
}

/**
 * 单系列图形的图例项名称（按 ECharts series.type 取，缺项 = 不补名）。
 *
 * 为什么按 type 而不是按组件：同一个 series.type 在家族里语义一致（gauge 三兄弟都是「指标值」、
 * 树/矩形树/旭日都是「层级」），而组件层已经各有自己的名字体系；发布端
 * `codegen/components/echarts.ts` 有一份同名镜像表，由 echart-legend-real.test.ts 逐键比对，
 * 禁止两端各写一套（否则画布图例写「热力值」、发布出去写别的）。
 *
 * 实测到的已知连带效果（2026-10-30，SSR 实测）：treemap 的面包屑根节点文字取 series.name，
 * 因此**开了图例的**矩形树，面包屑根节点会从缺省文字变成「层级」。图例关着的实例零变化
 *（门控①保证）。要不要把面包屑根节点单独钉死，等产品在应用里看过再定，已记入本轮待办。
 */
export const LEGEND_NAME_BY_SERIES: Record<string, string> = {
  candlestick: i18n.t("editor:useEchartOptions.candlestick_1"),
  boxplot: i18n.t("editor:useEchartOptions.boxplot_2"),
  effectScatter: i18n.t("editor:useEchartOptions.effectScatter_3"),
  scatter: i18n.t("editor:useEchartOptions.scatter_4"),
  gauge: i18n.t("editor:useEchartOptions.gauge_5"),
  heatmap: i18n.t("editor:useEchartOptions.heatmap_6"),
  lines: i18n.t("editor:useEchartOptions.lines_7"),
  map: i18n.t("editor:useEchartOptions.map_8"),
  parallel: i18n.t("editor:useEchartOptions.parallel_9"),
  sankey: i18n.t("editor:useEchartOptions.sankey_10"),
  sunburst: i18n.t("editor:useEchartOptions.sunburst_11"),
  tree: i18n.t("editor:useEchartOptions.tree_12"),
  treemap: i18n.t("editor:useEchartOptions.treemap_13"),
};

/**
 * 图例打开时给没有名字的系列补上真实名称（就地改，与 applyAxisCfg / applySeriesLabel 同款用法）。
 *
 * 三条门控，缺一不可：
 *  ① 画面里根本没有 legend（含图例关着）→ 一个键都不加 → 老实例与出厂产物零变化；
 *  ② 本图已经自己给了 legend.data（饼 / 雷达 / 关系 / 漏斗 / 主题河流这些按数据项名出图例的图）
 *     → 图例项由本图决定，外部不许插手；
 *  ③ 系列已有 name（柱状多系列、各图用户手写）→ 不覆盖。
 */
export function nameSeriesForLegend(option: Record<string, unknown>): void {
  const legend = option.legend;
  if (!legend || typeof legend !== "object" || Array.isArray(legend)) return;
  const lg = legend as Record<string, unknown>;
  if (lg.show === false) return;
  if (lg.data != null) return;
  const list = Array.isArray(option.series) ? option.series : [option.series];
  for (const raw of list) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const s = raw as Record<string, unknown>;
    if (s.name) continue;
    const nm = LEGEND_NAME_BY_SERIES[String(s.type)];
    if (nm) s.name = nm;
  }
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
 * 传感器仪表盘预设配置 —— 已搬到 src/editor/chart/sensorPresets.ts（无 React 依赖，供发布端 codegen 共用）。
 * 此处保留同名转出，编辑区既有 import 路径零改动。
 */
export { SENSOR_PRESETS } from "../../chart/sensorPresets";
