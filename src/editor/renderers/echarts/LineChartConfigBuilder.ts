/**
 * 折线图配置生成函数
 * 根据 LineChartConfig 生成 ECharts option，3种模式独立处理
 */

import i18n from "../../../core/i18n";
import type { EChartsOption } from "echarts";
import type { AuxiliaryConfig, LineChartConfig } from "./LineChartConfig";
import { classifyDatasetTransforms, applyDatasetSteps } from "./chartDatasetTransform";
import { LINE_SERIES_PALETTE, resolveSeriesColor } from "../../chart/chartPalettes";

// ─── 工具函数 ───────────────────────────────────────────────────────────────

/** 判断模式优先级 */
export function detectMode(config: LineChartConfig): "polar" | "sparkline" | "normal" {
  if (config.coordinate.polarEnable) return "polar";
  if (config.coordinate.sparklineGrids?.length) return "sparkline";
  return "normal";
}

/**
 * 折线族「逐系列显式配色」的唯一取色口径（2026-10-30 家族化）。
 *
 * 为什么极坐标 / 数据集 / 迷你图这三兄弟也要**显式写色**：它们过去不写颜色，
 * 于是画成什么色取决于 `echarts.init` 用没用主题 —— 面板与注册侧声明的家族回落表
 * （LINE_SERIES_PALETTE）根本没人执行，同一实例换一次 init 主题就换一套色。
 * 这与基础折线图 2026-10-30 定稿的「面板缺省值即契约」口径冲突，也和柱状图/雷达不一致。
 *
 * 三条判据与 normal 模式（基础 / 堆叠折线）逐字相同：
 *   ① 系列自己写的色 `seriesColors[i]` > ② 全局 `lineColor` > ③ 家族色板按下标循环；
 *   洞 / null / "null" 算未写（`chartPalettes.colorAt` 负责）；
 *   lineColor 是数组时只可能来自「自定义配置」JSON 逃生舱 → 整条交给 ECharts 自行解析，
 *   本层不注入颜色（passthrough）。
 *
 * ⚠ 但**本函数有意不读 `seriesColors`**（第 ① 档对这三张图不存在）：极坐标 / 数据集 / 迷你图
 * 的面板没有任何逐系列配色入口，读了就是「无处可写却参与取色」的暗键
 * （`echart-series-colors.test.ts` F 组 ② 逐图锁死）。它们的可用链路是 ②>③；
 * 等哪天给这三张图加了色列表，再连同那条锁一起放开，而不是先写消费再补面板。
 */
export function lineSeriesColor(
  seriesStyle: LineChartConfig["seriesStyle"], index: number,
): { color: string; passthrough: boolean } {
  const gRaw = seriesStyle.lineStyle?.color;
  const globalLine = typeof gRaw === "string" ? gRaw : "";
  return {
    color: resolveSeriesColor(undefined, index, globalLine, LINE_SERIES_PALETTE),
    passthrough: Array.isArray(gRaw),
  };
}

/** 施加系列配色：线色 / 点色 / 面积色同一个值（点色在 symbol:"none" 的图上无对象可画，由调用方决定是否要） */
function paintSeries(
  s: Record<string, unknown>, seriesStyle: LineChartConfig["seriesStyle"], index: number, withItemStyle: boolean,
): Record<string, unknown> {
  const { color, passthrough } = lineSeriesColor(seriesStyle, index);
  if (passthrough) return s;
  const baseLine = (s.lineStyle && typeof s.lineStyle === "object" ? s.lineStyle : {}) as Record<string, unknown>;
  s.lineStyle = { ...baseLine, color };
  if (withItemStyle) s.itemStyle = { color };
  const area = s.areaStyle;
  if (area && typeof area === "object") s.areaStyle = { ...(area as Record<string, unknown>), color };
  return s;
}

/** Dataset 数据自动推断系列 */
export function inferSeriesFromDataset(source: (string | number)[][], seriesStyle: LineChartConfig["seriesStyle"]) {
  const firstRow = source[0];
  const isHeader = Array.isArray(firstRow) && firstRow.every(c => typeof c === "string");
  const headers = isHeader ? firstRow as string[] : [];
  const dataRows = isHeader ? source.slice(1) : source;
  
  // 找出数值列索引
  const numericColIndices: number[] = [];
  for (let col = 1; col < headers.length; col++) {
    const allNumeric = dataRows.length > 0 && dataRows.every(row =>
      typeof (row as unknown[])[col] === "number"
    );
    if (allNumeric) numericColIndices.push(col);
  }
  
  // 生成系列配置（配色下标 = 系列在图上的次序，不是数据集列号）
  return numericColIndices.map((col, si) => paintSeries({
    name: headers[col] || i18n.t(`editor:LineChartConfigBuilder.t_1`, { p0: col }),
    type: "line",
    datasetIndex: 0,
    seriesLayoutBy: "column",
    encode: { x: 0, y: col },
    smooth: seriesStyle.smooth ?? false,
    symbol: seriesStyle.symbol ?? "circle",
    symbolSize: seriesStyle.symbolSize ?? 6,
    lineStyle: seriesStyle.lineStyle ?? { width: 2 },
    areaStyle: seriesStyle.areaStyle ?? false,
    stack: seriesStyle.stack,
    step: seriesStyle.step,
  } as Record<string, unknown>, seriesStyle, si, true));
}

/**
 * Dataset 推不出任何系列时的回落（与发布端 echart-line-dataset 分支同款兜底，2026-10-30 补）：
 * 空表或「过滤后一行不剩」时，发布端一直会补一条 y=第1列 的线，而编辑区给出 series:[] →
 * 同配置两端异形。线条样式按面板已配的等价键施加（发布端对兜底线也是同一遍 forEach）。
 */
function datasetSeriesOrFallback(
  inferred: ReturnType<typeof inferSeriesFromDataset>,
  seriesStyle: LineChartConfig["seriesStyle"],
) {
  if (inferred.length) return inferred;
  const s: Record<string, unknown> = { type: "line", datasetIndex: 0, smooth: seriesStyle.smooth ?? false, encode: { x: 0, y: 1 } };
  const ls = seriesStyle.lineStyle ?? {};
  const lsOut: Record<string, unknown> = {};
  if (ls.width != null) lsOut.width = ls.width;
  if (ls.color) lsOut.color = ls.color;
  if (ls.type) lsOut.type = ls.type;
  if (Object.keys(lsOut).length) s.lineStyle = lsOut;
  if (seriesStyle.symbol === "none") {
    s.symbol = "none";
  } else {
    if (seriesStyle.symbol) s.symbol = seriesStyle.symbol;
    if (seriesStyle.symbolSize != null) s.symbolSize = seriesStyle.symbolSize;
  }
  if (seriesStyle.areaStyle) s.areaStyle = seriesStyle.areaStyle;
  return [paintSeries(s, seriesStyle, 0, true)];
}

// ─── 标题 / 图例 二维位置解码（与发布端 echarts.ts applyCommonOptions 同源）───
type VPos = "top" | "bottom";
type HPos = "left" | "center" | "right";

function decodeTitlePosition(pos?: string): { v: VPos; h: HPos } {
  const p = pos ?? "";
  const v: VPos = p.indexOf("bottom") === 0 ? "bottom" : "top";
  const seg = p.split("-")[1];
  const h: HPos = seg === "left" || seg === "right" || seg === "center" ? seg : "center";
  return { v, h };
}

function decodeLegendPosition(pos?: string): { v: VPos; h: HPos } {
  const p = pos ?? "";
  let v: VPos = "top";
  let h: HPos = "center";
  if (p.indexOf("bottom") === 0) v = "bottom";
  else if (p === "left" || p === "right") { v = "top"; h = p; }
  const seg = p.split("-")[1];
  if (seg === "left" || seg === "right" || seg === "center") h = seg;
  return { v, h };
}

function buildTitleBlock(aux: AuxiliaryConfig | undefined, isDark: boolean, scale: number): Record<string, unknown> {
  if (!aux || aux.showTitle === false || !aux.title) return {};
  const { v, h } = decodeTitlePosition(aux.titlePosition);
  const tObj: Record<string, unknown> = {
    text: String(aux.title),
    textStyle: {
      color: aux.titleColor ? String(aux.titleColor) : (isDark ? "#fff" : "#333"),
      fontSize: aux.titleFontSize != null ? Math.round(aux.titleFontSize) : Math.round(14 * scale),
      fontWeight: 600,
    },
  };
  if (v === "bottom") tObj.bottom = 8; else tObj.top = 8;
  if (h === "center") tObj.left = "center";
  else if (h === "right") tObj.right = 0;
  else tObj.left = 0;
  return { title: tObj };
}

function buildLegendBlock(
  aux: AuxiliaryConfig | undefined,
  seriesNames: string[] | undefined,
  isDark: boolean,
  scale: number,
): Record<string, unknown> {
  if (!aux || aux.showLegend !== true) return {};
  const { v: lv, h: lh } = decodeLegendPosition(aux.legendPosition);
  const legendC: Record<string, unknown> = {
    show: true,
    data: seriesNames,
    type: "scroll",
    // 图例样式（2026-10-30 全家族通用）：非空才覆盖，缺省 = 原写死值 → 老实例画面零变化。
    // 与发布端折线分支的 legendL 同判据。
    textStyle: {
      color: aux.legendColor || (isDark ? "rgba(255,255,255,0.7)" : "#4a5568"),
      fontSize: aux.legendFontSize != null && aux.legendFontSize !== "" ? Number(aux.legendFontSize) : Math.round(11 * scale),
    },
  };
  if (lv === "bottom") legendC.bottom = 0; else legendC.top = 0;
  if (lh === "center") legendC.left = "center";
  else if (lh === "right") legendC.right = 0;
  else legendC.left = 0;
  // 与标题落同一条垂直边时，图例水平推到对侧，避免文字重叠（镜像发布端 applyCommonOptions）
  const { v: tv } = decodeTitlePosition(aux.titlePosition);
  if (aux.showTitle !== false && aux.title && lv === tv) {
    delete legendC.left;
    legendC.right = 0;
  }
  return { legend: legendC };
}

/**
 * 提示框块（2026-10-29 两端同形）：
 * 门控从「showTooltip 真值才显示」改为柱状图同款「显式 false 才关」——原门控下编辑区默认
 * 没有提示框，而发布端 applyCommonOptions 是 `showTooltip !== false` 默认有 → 同一实例
 * 画布无 tooltip、发布页面有，属两端分裂。缺省触发方式折线族取 axis（时间序列读整列），
 * 由调用方传入，发布端在 base option 里预置同值，applyCommonOptions 的 !opt.tooltip 门控让位。
 */
function buildTooltipBlock(
  aux: AuxiliaryConfig | undefined,
  isDark: boolean,
  scale: number,
  defaultTrigger: "axis" | "item" = "axis",
): Record<string, unknown> {
  if (aux?.showTooltip === false) return {};
  return {
    tooltip: {
      trigger: aux?.tooltipTrigger ?? defaultTrigger,
      backgroundColor: isDark ? "rgba(10,20,40,0.92)" : "rgba(255,255,255,0.95)",
      borderColor: isDark ? "rgba(0,193,222,0.35)" : "#e2e8f0",
      textStyle: { color: isDark ? "#fff" : "#333", fontSize: Math.round(12 * scale) },
    },
  };
}

/** 背景色 + 动画两项（与发布端 applyCommonOptions 同门控；缺省 = 原行为） */
function buildThemeMotionBlock(aux: AuxiliaryConfig | undefined): Record<string, unknown> {
  return {
    ...(aux?.animation === false ? { animation: false } : {}),
    ...(aux?.animationDuration != null && aux?.animationDuration !== "" ? { animationDuration: Number(aux.animationDuration) } : {}),
    ...(aux?.backgroundColor ? { backgroundColor: aux.backgroundColor } : {}),
  };
}

// ─── Normal 模式配置生成 ───────────────────────────────────────────────────────

export function buildNormalModeConfig(
  config: LineChartConfig,
  isDark: boolean,
  scale: number
): EChartsOption {
  const { data, axis, seriesStyle, auxiliary } = config;
  
  // 轴样式配置（工业主题）
  const axisLineStyle = { color: isDark ? "#4a5568" : "#cbd5e0", width: 1 };
  const splitLineStyle = { color: isDark ? "#2d3748" : "#e2e8f0", type: "dashed" as const };
  const axisLabelStyle = {
    color: isDark ? "#a0aec0" : "#4a5568",
    fontSize: Math.round(12 * scale),
  };
  
  // ─── Dataset 模式 ────────────────────────────────────────
  if (data.datasetSource) {
    // 数据转换去 JSON 化（2026-10-30）：表单可表达的步骤（filter/sort 全档位）直接作用到二维表，
    // 变换后的表再走「本来就已两端同构」的系列推断 —— 此前编辑区把整包 transform 交给 ECharts、
    // 系列却按原始表头推断，发布端只认第一条并退化成单条匿名线，同一配置两端异形；
    // 预应用后异形随路径合一自然消失。含表单表达不了的步骤（组合条件/parser/lookup…）
    // → 整包按旧行为透传，老实例零变化。缺省（无键/空数组）= 对源表一个键都不碰。
    const dsCls = classifyDatasetTransforms(data.datasetTransform);
    const dsSourceApplied = dsCls.passthrough
      ? data.datasetSource
      : (applyDatasetSteps(data.datasetSource, dsCls.steps) as (string | number)[][]);
    const dsSeriesList = datasetSeriesOrFallback(inferSeriesFromDataset(dsSourceApplied, seriesStyle), seriesStyle);
    // 轴改成「单对象」而不是数组：applyAxisCfg 对数组轴（多轴系）整体跳过，而 dataset 模式
    // 就是一张图一对轴 —— 写成数组等于把坐标系组十项全部关在门外（面板加了也不生效的假控件）。
    // 轴的基础样式（轴线色/默认标签/字号）仍由本分支自己决定，共享门控只按用户显式设定加键，
    // 缺省 = 原画面（与发布端 echart-line-dataset 分支同一判据）。
    const dsOpt: Record<string, unknown> = {
      dataset: {
        source: dsSourceApplied,
        transform: dsCls.passthrough ? data.datasetTransform : undefined,
      },
      grid: {
        left: Math.round(30 * scale),
        right: Math.round(10 * scale),
        top: Math.round(45 * scale),
        bottom: auxiliary?.showDataZoom ? "22%" : Math.round(25 * scale),
        borderWidth: 1,
        borderColor: isDark ? "#2d3748" : "#e2e8f0",
      },
      xAxis: {
        type: "category" as const,
        boundaryGap: false,
        axisLine: { lineStyle: axisLineStyle },
        axisTick: { show: false },
        axisLabel: axisLabelStyle,
      },
      yAxis: {
        type: "value" as const,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { ...axisLabelStyle, fontSize: Math.round(10 * scale) },
        splitLine: { lineStyle: splitLineStyle },
      },
      // 与发布端同款回落：一条都推不出来（空表 / 过滤后一行不剩）时补一条 y=第1列 的线，
      // 否则画布 series:[]、发布 [{type:line,…}] —— 同配置两端异形（发布分支 1191 行同款兜底）。
      series: dsSeriesList as unknown as EChartsOption["series"],
      ...buildTooltipBlock(auxiliary, isDark, scale),
      // 图例走全家族同一个 buildLegendBlock（2026-10-30 逐叶子锁补案）：此前 dataset 分支只写
      // {show:true}，而发布端走 applyCommonOptions 的全形图例（scroll/textStyle/位置）——
      // 「图例位置/颜色/字号」在本图画布上是死的、发布页生效，属面板假控件的反向异形。
      ...buildLegendBlock(auxiliary, (dsSeriesList as Array<{ name?: string }>).map((s) => String(s.name ?? "")), isDark, scale),
      ...(auxiliary?.showDataZoom ? {
        dataZoom: [{ type: auxiliary.dataZoomType ?? "slider", xAxisIndex: 0 }],
      } : {}),
      // 背景/动画（补案）：发布端 applyCommonOptions 一直认这两项，编辑区 dataset 分支漏挂
      // buildThemeMotionBlock → 面板开关在画布上是死的。缺省（未写键）= 一个键都不加，老实例零变化。
      ...buildThemeMotionBlock(auxiliary),
  };
    // 坐标系组十项的门控由调用方施加（见 LineChartRenderer 的 applyAxisCfg 调用）：
    // 那一层拿得到原始 config，与发布端「case 内 applyAxisCfg(cfg, opt, "cat-value")」是同一个位置语义。
    return dsOpt as unknown as EChartsOption;
  }
  
  // ─── 直接数据模式 ────────────────────────────────────────
  const xAxisType = axis?.xAxisType ?? "category";
  const yAxisType = axis?.yAxisType ?? "value";
  // 百分比堆叠（2026-10-29）：stack="percent" → 按类目把各系列数值归一为 100（仅渲染层缩放，不改存值），
  // 出图 stack 用 "total"；与柱状图 BarChartRenderer isPercent 同公式，发布端镜像见 codegen line-stacked isPercentL。
  // 其余 stack 值 = 原行为，老实例零变化。
  const isPercent = seriesStyle.stack === "percent";
  const stackOut = isPercent ? "total" : seriesStyle.stack;
  let displaySeries = data.seriesData ?? [];
  if (isPercent) {
    const catSums = (displaySeries[0] ?? []).map((_, ci) => {
      let s = 0;
      for (const d of displaySeries) s += Number(d[ci]) || 0;
      return s || 1;
    });
    displaySeries = displaySeries.map((d) => d.map((v, ci) => ((Number(v) || 0) / catSums[ci]) * 100));
  }
  // 2026-10-29 面板补齐（与柱状图同键）：类目标签色（catLabelColor 非空覆盖主题默认，再叠 rotate）、
  // 数值轴标签色（valueLabelColor）。缺省 = 同一 axisLabelStyle 引用，对象形状与原实现一致，零回归。
  const catBaseLabel = axis?.catLabelColor ? { ...axisLabelStyle, color: String(axis.catLabelColor) } : axisLabelStyle;
  const catAxisLabel = axis?.xAxisLabelRotate ? { ...catBaseLabel, rotate: axis.xAxisLabelRotate } : catBaseLabel;
  const valLabelStyle = axis?.valueLabelColor ? { ...axisLabelStyle, color: String(axis.valueLabelColor) } : axisLabelStyle;
  
  return {
    grid: {
      left: Math.round(30 * scale),
      right: Math.round(10 * scale),
      top: Math.round(45 * scale),
      bottom: auxiliary?.showDataZoom ? "22%" : Math.round(25 * scale),
      borderWidth: 1,
      borderColor: isDark ? "#2d3748" : "#e2e8f0",
    },
    xAxis: [{
      type: xAxisType as "category" | "value" | "time" | "log",
      // time 和 value 类型不需要 data 属性（由 series 的二维数据驱动）
      ...(xAxisType === "category" ? { data: data.xAxisData } : {}),
      name: axis?.xAxisName,
      nameLocation: "middle" as const,
      nameGap: 30,
      nameTextStyle: { color: isDark ? "#a0aec0" : "#4a5568", fontSize: Math.round(11 * scale) },
      ...(xAxisType === "time" && axis?.xAxisFormat ? { axisLabel: { formatter: axis.xAxisFormat } } : {}),
      ...(axis?.xAxisBreaks?.length && (xAxisType === "value" || xAxisType === "time") ? {
        breaks: axis.xAxisBreaks,
        breakArea: { show: true },
      } : {}),
      boundaryGap: false,
      ...(axis?.showXAxis === false ? { show: false } : {}), // 轴显隐（面板补齐）：缺省 = 原行为
      axisLine: { lineStyle: axisLineStyle },
      axisTick: { show: false },
      // 2026-10-29 诚实性修复：原 rotate 走条件展开后被本行静态 axisLabel 同名键覆盖（死代码），
      // 编辑区不转、发布端（codegen rotate IIFE）转 → 两端不同形。改为合并进最终 axisLabel；
      // 阶段3 再叠 catLabelColor（catAxisLabel 预组合：默认色 → 标签色 → rotate）。缺省 = 原对象形状。
      axisLabel: catAxisLabel,
    }] as unknown as EChartsOption["xAxis"],
    yAxis: (axis?.secondYAxis ? [
      {
        type: yAxisType as "value" | "log" | "category",
        position: "left" as const,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { ...axisLabelStyle, fontSize: Math.round(10 * scale) },
        splitLine: { lineStyle: splitLineStyle },
      },
      {
        type: axis.secondYAxis.type as "value" | "log",
        name: axis.secondYAxis.name,
        position: axis.secondYAxis.position ?? "right" as const,
        axisLine: { show: true, lineStyle: axisLineStyle },
        axisTick: { show: false },
        axisLabel: { ...axisLabelStyle, fontSize: Math.round(10 * scale) },
        splitLine: { show: false },
      },
    ] : [{
      type: yAxisType as "value" | "log" | "category",
      data: yAxisType === "category" ? axis?.yAxisCategoryData ?? data.xAxisData : undefined,
      name: axis?.yAxisName,
      nameLocation: "middle" as const,
      nameGap: 40,
      nameTextStyle: { color: isDark ? "#a0aec0" : "#4a5568", fontSize: Math.round(11 * scale) },
      min: axis?.yAxisMin,
      max: axis?.yAxisMax,
      ...(axis?.yAxisFormat ? { axisLabel: { formatter: axis.yAxisFormat } } : {}),
      inverse: yAxisType === "category",
      ...(axis?.yAxisBreaks?.length && (yAxisType === "value" || yAxisType === "log") ? {
        breaks: axis.yAxisBreaks,
        breakArea: { show: true },
      } : {}),
      ...(axis?.showYAxis === false ? { show: false } : {}), // 轴显隐（面板补齐）：缺省 = 原行为
      axisLine: { show: yAxisType === "category" },
      axisTick: { show: yAxisType === "category" },
      axisLabel: { ...valLabelStyle, fontSize: Math.round(10 * scale) },
      splitLine: { show: yAxisType !== "category" && axis?.showSplitLine !== false, lineStyle: splitLineStyle },
    }]) as unknown as EChartsOption["yAxis"],
    series: displaySeries.map((seriesData, i) => {
      // ── 逐系列配色（2026-10-30 修「面板设置的系列颜色与编辑预览对不上」）──────────────
      // 唯一判据 = chartPalettes.resolveSeriesColor：**系列自己写的色 > 全局 lineColor > 家族色板**，
      // 面板色块读的是同一张表、同一个函数（SeriesValuesEditor 直接调用），从此不存在「色块是蓝的、
      // 线是绿的」。三处相对旧实现的变化都是为了让面板那句话说实话：
      //  ① 缺省不再靠「不写颜色 → 吃 ECharts 内置默认调色板」（画布用哪套色取决于 init 主题，面板无从得知，
      //     而它一直在显示工业色）→ 现在把 LINE_SERIES_PALETTE 显式写进每个系列，两端逐字同色、与 init 主题解耦；
      //  ② 全局 lineColor 过去只改 lineStyle.color，数据点与图例仍是色板里的别的色 —— 与面板说明
      //     「填了则覆盖所有没单独配色的线」不符；现在线色/点色/面积色/图例色同一个值；
      //  ③ 稀疏数组的洞与历史存成 null 的项按「未写」处理（旧实现 map(String) 把洞变成颜色字符串 "null"
      //     → 该系列在画布和发布页双双变黑，面板色块却显示正常颜色）。
      // 发布端镜像见 codegen `case "echart-line"` 分支的 resolveItemColorC(…, THEME_COLORS_SC)。
      const gRaw = seriesStyle.lineStyle?.color;
      // lineColor 来自颜色选择器 = 字符串；数组形态只可能来自「自定义配置」JSON 逃生舱，
      // 那种写法交给 ECharts 自己按数据项解析，本层原样透传、不参与逐系列覆盖。
      const globalLine = typeof gRaw === "string" ? gRaw : "";
      const sc = resolveSeriesColor(seriesStyle.seriesColors, i, globalLine, LINE_SERIES_PALETTE);
      const passthrough = Array.isArray(gRaw);
      const baseLine = seriesStyle.lineStyle ?? { width: 2 };
      const baseArea = seriesStyle.areaStyle ?? false;
      const areaVal = !baseArea || passthrough ? false
        : { ...(typeof baseArea === "object" ? baseArea : { opacity: 0.25 }), color: sc };
      return {
      name: data.seriesNames?.[i] ?? i18n.t(`editor:LineChartConfigBuilder.t_2`, { p0: i + 1 }),
      type: "line" as const,
      data: seriesData,
      smooth: seriesStyle.smooth ?? false,
      symbol: seriesStyle.symbol ?? "circle",
      symbolSize: seriesStyle.symbolSize ?? 6,
      lineStyle: passthrough ? baseLine : { ...baseLine, color: sc },
      itemStyle: passthrough ? undefined : { color: sc },
      areaStyle: areaVal,
      stack: stackOut,
      step: seriesStyle.step,
      connectNulls: seriesStyle.connectNulls ?? false,
      ...(seriesStyle.showEndLabel ? {
        endLabel: {
          show: true,
          formatter: "{a}",
          color: isDark ? "#fff" : "#333",
          fontSize: Math.round(11 * scale),
        },
      } : {}),
      xAxisIndex: 0,
      yAxisIndex: axis?.secondYAxis ? (i === 0 ? 0 : 1) : 0,
      // markLines 只加到第一个 series
      ...(i === 0 && auxiliary?.markLines?.length ? {
        markLine: {
          data: auxiliary.markLines.map(m => ({
            name: m.name,
            yAxis: m.yAxis,
            xAxis: m.xAxis,
            type: m.type,
          })),
        },
      } : {}),
      };
    }) as unknown as EChartsOption["series"],
    ...buildTooltipBlock(auxiliary, isDark, scale),
    ...buildTitleBlock(auxiliary, isDark, scale),
    ...buildLegendBlock(auxiliary, data.seriesNames, isDark, scale),
    ...(auxiliary?.showDataZoom ? {
      dataZoom: [{ type: auxiliary.dataZoomType ?? "slider", xAxisIndex: 0 }],
    } : {}),
    // 背景色 + 动画（2026-10-29 两端同形）：此前 normal 模式不消费 backgroundColor，
    // 发布端 applyCommonOptions 却认它 → 面板设了背景色只有发布页有、画布没有。
    ...buildThemeMotionBlock(auxiliary),
    ...(auxiliary?.visualMapPieces ? {
      visualMap: {
        show: false,
        pieces: auxiliary.visualMapPieces,
        seriesIndex: 0,
      },
    } : {}),
  };
}

// ─── Polar 模式配置生成 ───────────────────────────────────────────────────────

export function buildPolarModeConfig(
  config: LineChartConfig,
  isDark: boolean,
  scale: number
): EChartsOption {
  const { data, seriesStyle, coordinate, auxiliary } = config;
  
  const axisLineStyle = { color: isDark ? "#4a5568" : "#cbd5e0", width: 1 };
  const splitLineStyle = { color: isDark ? "#2d3748" : "#e2e8f0", type: "dashed" as const };
  const axisLabelStyle = {
    color: isDark ? "#a0aec0" : "#4a5568",
    fontSize: Math.round(12 * scale),
  };
  
  return {
    polar: {
      center: ["50%", "50%"],
      radius: coordinate.polarRadius ?? ["0%", "75%"],
    },
    angleAxis: {
      type: "value" as const,
      startAngle: 0,
      splitLine: { lineStyle: splitLineStyle },
      axisLine: { lineStyle: axisLineStyle },
      axisLabel: axisLabelStyle,
    },
    radiusAxis: {
      type: "value" as const,
      splitLine: { lineStyle: splitLineStyle },
      axisLine: { lineStyle: axisLineStyle },
      axisLabel: axisLabelStyle,
    },
    // 逐系列显式配色（2026-10-30 家族化）：判据与基础/堆叠折线同一套（线色 = 点色 = 面积色），
    // 极坐标画数据点 → 与 normal 模式一样要写 itemStyle，否则「线是用户选的色、点是色板另一色」。
    series: (data.seriesData ?? []).map((seriesData, i) => paintSeries({
      name: data.seriesNames?.[i] ?? i18n.t(`editor:LineChartConfigBuilder.t_3`, { p0: i + 1 }),
      type: "line",
      coordinateSystem: "polar",
      data: seriesData,
      smooth: seriesStyle.smooth ?? false,
      symbol: seriesStyle.symbol ?? "circle",
      symbolSize: seriesStyle.symbolSize ?? 6,
      lineStyle: seriesStyle.lineStyle ?? { width: 2 },
      areaStyle: seriesStyle.areaStyle ?? false,
      stack: seriesStyle.stack,
      step: seriesStyle.step,
    } as Record<string, unknown>, seriesStyle, i, true)) as unknown as EChartsOption["series"],
    ...buildTitleBlock(auxiliary, isDark, scale),
    ...buildTooltipBlock(auxiliary, isDark, scale),
    ...buildLegendBlock(auxiliary, data.seriesNames, isDark, scale),
    ...buildThemeMotionBlock(auxiliary),
  };
}

// ─── Sparkline 模式配置生成 ───────────────────────────────────────────────────────

export function buildSparklineModeConfig(
  config: LineChartConfig,
  isDark: boolean = true,
  scale: number = 1,
): EChartsOption {
  const { data, seriesStyle, coordinate, auxiliary } = config;
  
  const grids = coordinate.sparklineGrids ?? [];
  const seriesData = data.seriesData ?? [];
  
  return {
    grid: grids.map(g => ({
      left: g.left,
      top: g.top,
      width: g.width,
      height: g.height,
      borderWidth: 0,
      containLabel: false,
    })),
    xAxis: grids.map(() => ({
      type: "category" as const,
      show: false,
      data: data.xAxisData,
    })),
    yAxis: grids.map(() => ({
      type: "value" as const,
      show: false,
    })),
    // 逐系列显式配色（2026-10-30 家族化）：一个子图 = 一条系列 = 色板一格。
    // 不写 itemStyle —— 本图 symbol 恒 "none"（迷你图刻意不画拐点），写了就是一辈子画不出东西的死键。
    series: seriesData.map((oneSeries, i) => paintSeries({
      name: data.seriesNames?.[i] ?? i18n.t(`editor:LineChartConfigBuilder.t_4`, { p0: i + 1 }),
      type: "line",
      data: oneSeries,
      smooth: seriesStyle.smooth ?? false,
      symbol: "none",
      lineStyle: seriesStyle.lineStyle ?? { width: 1 },
      areaStyle: seriesStyle.areaStyle ?? false,
      xAxisIndex: i,
      yAxisIndex: i,
    } as Record<string, unknown>, seriesStyle, i, false)) as unknown as EChartsOption["series"],
    // 2026-10-29 按柱状图规格补齐：迷你图矩阵原返回裸 option（无标题/图例/提示/背景/动画），
    // 而面板已声明通用组 → 通用项在画布上是死的。现与另两种模式同一套通用块，
    // 缺省（面板未开）= 原行为：showTitle/showLegend 未开则不产出任何块。
    ...buildTitleBlock(auxiliary, isDark, scale),
    ...buildLegendBlock(auxiliary, data.seriesNames, isDark, scale),
    ...buildTooltipBlock(auxiliary, isDark, scale),
    ...buildThemeMotionBlock(auxiliary),
  };
}

// ─── 主配置生成函数 ───────────────────────────────────────────────────────────────

export function buildLineChartOption(
  config: LineChartConfig,
  isDark: boolean,
  scale: number
): EChartsOption {
  const mode = detectMode(config);
  
  switch (mode) {
    case "polar":
      return buildPolarModeConfig(config, isDark, scale);
    case "sparkline":
      return buildSparklineModeConfig(config, isDark, scale);
    case "normal":
      return buildNormalModeConfig(config, isDark, scale);
  }
}