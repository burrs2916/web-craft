import i18n from "../../../core/i18n";
import Box from "@mui/material/Box";
import ReactEChartsCore from "echarts-for-react/lib/core";
import { useRef, useEffect, useCallback, useState } from "react";
import { echarts, CHART_BOX_SX, calcFontScale } from "./echartsCore";
import type { ComponentRendererProps } from "../../../types/editor";
import type { LineChartConfig } from "./LineChartConfig";
import { buildLineChartOption } from "./LineChartConfigBuilder";
import { useDataSourceStore } from "../../../store/datasourceStore";
import { databaseApi } from "../../../services/tauri";
import { useChartData } from "./useChartData";
import { resolveChartApiOverlay, ChartApiOverlay } from "./chartApiEmptyState";
import { resolveLegacyPair } from "./chartLegacyPair";
import { applyAxisCfg } from "./chartAxisConfig";
import { applySeriesLabel } from "./chartLabelConfig";
import { detectMode } from "./LineChartConfigBuilder";
import { CHART_LABEL_CONTENTS } from "../../chart/chartCommonFields";

/**
 * 折线族 `seriesData` 的形态归一（2026-10-30 修「面板设置的系列颜色与编辑预览对不上」的第二条真根因）。
 *
 * 缺陷（实测，非推测）：编辑区 builder 直接 `data.seriesData.map((seriesData, i) => …)`，
 * 把「一个系列的 N 个数值」当成了「N 个系列」——单系列扁平形态 `[120,200,150,…]` 在画布上炸成
 * 7 条线，每条按 LINE_SERIES_PALETTE 换一色、名字自动补成「系列2…系列7」，而属性面板只有 1 个系列
 * 1 个色块、发布页也只有 1 条线。用户看到的就是「我配的系列颜色和预览完全对不上」。
 *
 * 同一份数据为什么会是扁平：`applyChartMapping`（接口/静态数据映射）在 name-value 形状下
 * 单列时写 `values: seriesVals[0]`（扁平），而折线图的数据回落正是 `seriesData ?? values`。
 * 历史单系列实例、以及任何手写「自定义配置」的用户同理命中。
 *
 * 判据不新造：与发布端各分支 `(sdRaw.length>0 && Array.isArray(sdRaw[0])) ? sdRaw : [sdRaw]`
 * （echart-line / -polar / -sparkline 三处）以及属性面板 `normalizeSeriesValues`、
 * 柱状图基准 `isMultiSeries` 逐字同一 —— 家族里只有折线编辑区漏了这一步。
 * 非数组（键没写过 = undefined）原样交回上层，缺省行为零变化；已是嵌套数组零变化。
 */
export function normalizeSeriesData(raw: unknown): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.length > 0 && Array.isArray(raw[0]) ? raw : [raw];
}

/**
 * 将 props.config 转换为 LineChartConfig
 * （2026-10-29 export：供两端同形契约测试锁映射层，见 echarts-parity.test.ts ⑫）
 */
export function convertPropsToConfig(config: Record<string, unknown>): LineChartConfig {
  return {
    data: {
      datasetSource: config.datasetSource as (string | number)[][] | undefined,
      datasetTransform: config.datasetTransform as Array<{ type: string; config: Record<string, unknown> }> | undefined,
      // 数据回落：优先读 line 旧键（xAxisData/seriesData/seriesNames），缺失时回落到 multiSeries 编辑器写出的
      // categories/values/seriesName，使「图表数据」可视化编辑器可驱动折线图，老实例零变化。
      // 形态归一只在这一处做（见 normalizeSeriesData）：四个分支（普通/极坐标/迷你图/数据集）共用同一份 config。
      seriesData: normalizeSeriesData(config.seriesData ?? config.values) as (number | [string, number])[][] | undefined,
      xAxisData: (config.xAxisData ?? config.categories) as string[] | undefined,
      seriesNames: (config.seriesNames ?? config.seriesName) as string[] | undefined,
    },
    axis: {
      xAxisType: config.xAxisType as "category" | "value" | "time" | "log" | undefined,
      yAxisType: config.yAxisType as "value" | "log" | "category" | undefined,
      xAxisName: config.xAxisName as string | undefined,
      yAxisName: config.yAxisName as string | undefined,
      yAxisMin: config.yAxisMin as number | undefined,
      yAxisMax: config.yAxisMax as number | undefined,
      xAxisFormat: config.xAxisFormat as string | undefined,
      yAxisFormat: config.yAxisFormat as string | undefined,
      // 旋转角两个键名同一能力：折线族历史用 xAxisLabelRotate，dataset 图按柱状图规格
      // 面板产出 axisLabelRotate（与发布端 applyAxisCfg 读的键名一致）→ 这里一并喂进 builder。
      xAxisLabelRotate: (config.xAxisLabelRotate ?? config.axisLabelRotate) as number | undefined,
      // 轴开关/标签色/分隔线（2026-10-29 面板补齐）：与柱状图同键，缺省 = 原行为
      showXAxis: config.showXAxis as boolean | undefined,
      showYAxis: config.showYAxis as boolean | undefined,
      catLabelColor: config.catLabelColor as string | undefined,
      valueLabelColor: config.valueLabelColor as string | undefined,
      showSplitLine: config.showSplitLine as boolean | undefined,
      secondYAxis: config.secondYAxisType ? {
        type: config.secondYAxisType as "value" | "log",
        name: config.secondYAxisName as string | undefined,
        position: config.secondYAxisPosition as "left" | "right" | undefined,
      } : undefined,
      xAxisBreaks: config.xAxisBreaks as Array<{ start: number; end: number; gap?: number }> | undefined,
      yAxisBreaks: config.yAxisBreaks as Array<{ start: number; end: number; gap?: number }> | undefined,
      yAxisCategoryData: config.yAxisCategoryData as string[] | undefined,
    },
    seriesStyle: {
      smooth: config.smooth as boolean | undefined,
      symbol: (config.showSymbol === false ? "none" : config.symbolType) as "none" | "circle" | "rect" | "triangle" | "diamond" | "pin" | "arrow" | undefined,
      symbolSize: config.symbolSize as number | undefined,
      lineStyle: {
        width: config.lineWidth as number | undefined,
        type: config.lineType as "solid" | "dashed" | "dotted" | undefined,
        color: config.lineColor as string | undefined,
      },
      areaStyle: config.areaStyle === true
        ? { opacity: config.areaOpacity != null ? Number(config.areaOpacity) : 0.25 }
        : (config.areaStyle ? (config.areaStyle as boolean | Record<string, unknown>) : false),
      stack: config.stack ? String(config.stack) : undefined,
      // 逐系列配色（2026-10-29 上线，2026-10-30 修洞）：面板 series-values 写回的字符串数组。
      // ⚠ 这里以前是 `.map(String)` —— 稀疏数组的洞（用户先给第 2 个系列配色就会造出洞，
      // 存进 JSON 是 [null,"#fff"]）被 String(null) 变成颜色字符串 "null"，非空 → 被当成合法颜色，
      // 于是第 1 条线在画布上变成黑/不可见，而面板色块显示的是色板色。改为按「未写」处理，
      // 真正的取色判据在 chartPalettes.resolveSeriesColor（与面板色块、发布端三处同一个口径）。
      seriesColors: Array.isArray(config.seriesColors) ? (config.seriesColors as unknown[]).map((c) => (c == null ? "" : String(c))) : undefined,
      step: config.step as "start" | "middle" | "end" | undefined,
      connectNulls: config.connectNulls as boolean | undefined,
      showEndLabel: config.showEndLabel as boolean | undefined,
    },
    coordinate: {
      polarEnable: config.polarEnable as boolean | undefined,
      // 极坐标半径环带（2026-10-29 P2 去 JSON 化）：历史 polarRadius 数组优先（老实例零变化），
      // 没写过才认 polarRadiusInner/Outer 两个数字键 —— 与发布端 echart-line-polar 分支同判据。
      // 此前这里只读老数组，导致新实例画布按 ["0%","75%"]、发布端按默认 [10,75] 异形。
      polarRadius: resolveLegacyPair({
        legacy: config.polarRadius, inner: config.polarRadiusInner, outer: config.polarRadiusOuter,
        defs: [0, 75], fallback: null,
      }) ?? undefined,
      sparklineGrids: config.sparklineGrids as Array<{ left: string; top: string; width: string; height: string }> | undefined,
    },
    auxiliary: {
      title: config.title as string | undefined,
      showTitle: config.showTitle as boolean | undefined,
      titlePosition: config.titlePosition as string | undefined,
      titleColor: config.titleColor as string | undefined,
      titleFontSize: config.titleFontSize as number | undefined,
      showLegend: config.showLegend as boolean | undefined,
      legendPosition: config.legendPosition as string | undefined,
      legendColor: config.legendColor as string | undefined,
      legendFontSize: config.legendFontSize as number | string | undefined,
      showTooltip: config.showTooltip as boolean | undefined,
      tooltipTrigger: config.tooltipTrigger as "axis" | "item" | undefined,
      showDataZoom: config.showDataZoom as boolean | undefined,
      dataZoomType: config.dataZoomType as "slider" | "inside" | undefined,
      // 2026-10-29 诚实性修复：面板「开启动画」写回的是 showAnimation，此前只认 JSON 逃生舱键
      // animation → 开关两端皆死。false（任一键）= 关动画；其余值 = 原行为（builder 仅对 false 反应）。
      backgroundColor: config.backgroundColor as string | undefined,
      animation: (config.showAnimation === false || config.animation === false ? false : undefined) as boolean | undefined,
      animationDuration: config.animationDuration as number | string | undefined,
      visualMapPieces: config.visualMapPieces as Array<{ lte?: number; gt?: number; color: string }> | undefined,
      markLines: config.markLines as Array<{ name?: string; yAxis?: number; xAxis?: string; type?: "min" | "max" | "average" }> | undefined,
      markPoints: config.markPoints as Array<{ name?: string; coord?: [number, number]; type?: "min" | "max" | "average" }> | undefined,
      confidenceBand: config.confidenceBand as { upperData: number[]; lowerData: number[]; color?: string } | undefined,
    },
    presetType: config.presetType as string | undefined,
  };
}

/**
 * Dataset 折线图的「坐标系」组门控（2026-10-29 P3，与柱状图/箱线/K 线同一份 applyAxisCfg）。
 *
 * 只作用于 dataset 模式：那条分支是「一对轴」（单对象 xAxis/yAxis），共享函数按对象轴加键；
 * 普通折线是多轴数组，共享函数整体跳过、仍由 builder 内部门控负责 → 折线本体画面零变化。
 * 发布端 echart-line-dataset 分支在同一位置调同名运行时函数（applyAxisCfg(cfg, optDs, "cat-value")），
 * 两端逐 key 同语义。导出成独立函数是为了让契约测试能跑「真管线」，而不是只在测试里重抄一遍判据。
 */
export function applyDatasetAxisCfg(config: Record<string, unknown>, option: Record<string, unknown>): void {
  if (config.datasetSource) applyAxisCfg(config, option, "cat-value");
}

/**
 * 从嵌套对象中按路径取值
 */
function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(/[.[\]]/).filter(Boolean);
  let current: unknown = obj;
  for (const part of parts) {
    if (current && typeof current === "object") {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

/**
 * 折线图渲染器 — 使用新架构（3种模式分离）
 * 支持3种数据模式：static（静态）、batch（批量拉取）、stream（实时流式）
 */
export function LineChartRenderer({ config, width, height }: ComponentRendererProps) {
  const { config: mergedCfg, loading, error, isApi, blocked, apiData } = useChartData(config);
  config = mergedCfg;
  const isDark = (config.theme as string) !== "light";
  const scale = calcFontScale(width, height);

  const dataMode = (config.dataMode as string) ?? "static";
  // API 模式空态：与柱状图同款居中提示，抑制「无数据就画示例折线」的误导。
  const hasStaticData = typeof config.staticData === "string" ? config.staticData.trim() !== "" : Boolean(config.staticData);
  const apiOverlay = resolveChartApiOverlay({ dataMode, isApi, loading, error, blocked, apiData, hasStaticData });
  const liveData = config.data as Record<string, unknown> | undefined;
  const dataField = config.dataField as string | undefined;
  const windowSize = (config.windowSize as number) ?? 100;

  // 数据库查询相关配置
  const dataSourceId = config.dataSourceId as string | undefined;
  const dbTable = config.dbTable as string | undefined;
  const dbColumn = config.dbColumn as string | undefined;
  const dbTimeColumn = config.dbTimeColumn as string | undefined;
  const dbLimit = (config.dbLimit as number) ?? 100;

  // 流式模式：用 ref 维护滑动窗口 buffer
  const bufferRef = useRef<{ times: string[]; values: number[] }>({ times: [], values: [] });

  // 数据库批量查询结果
  const [dbQueryResult, setDbQueryResult] = useState<{ times: string[]; values: number[] } | null>(null);

  // 获取数据源连接配置
  const dataSources = useDataSourceStore((s) => s.dataSources);
  const ds = dataSources.find((d) => d.id === dataSourceId);
  const dbConfig = ds?.connection?.database;

  // 批量拉取模式：自动执行 SQL 查询
  useEffect(() => {
    if (dataMode !== "batch" || !dbConfig || !dbTable || !dbColumn) {
      setDbQueryResult(null);
      return;
    }

    let cancelled = false;

    // 构建 SQL 查询
    const timeCol = dbTimeColumn || dbColumn;
    const sql = `SELECT \`${timeCol}\`, \`${dbColumn}\` FROM \`${dbTable}\` ORDER BY \`${timeCol}\` DESC LIMIT ${dbLimit}`;
    console.log(i18n.t("editor:LineChartRenderer.s_1"), sql);

    databaseApi.executeQuery(dbConfig, sql)
      .then((result) => {
        if (cancelled) return;
        console.log(i18n.t("editor:LineChartRenderer.s_2"), result.success, 'rows:', result.rows?.length ?? 0);
        if (!result.success || !result.rows || result.rows.length === 0) return;
        // 反转（DESC → ASC，最旧在前）
        const rows = [...result.rows].reverse();
        const times = rows.map((row) => {
          const v = row[timeCol];
          return v !== null && v !== undefined ? String(v) : "";
        });
        const values = rows.map((row) => {
          const v = row[dbColumn];
          return typeof v === "number" ? v : parseFloat(String(v)) || 0;
        });
        console.log(i18n.t("editor:LineChartRenderer.s_3"), times.length, i18n.t("editor:LineChartRenderer.s_4"), { time: times[0], value: values[0] });
        if (!cancelled) setDbQueryResult({ times, values });
      })
      .catch((err) => {
        console.warn(i18n.t("editor:LineChartRenderer.s_5"), err);
        if (!cancelled) setDbQueryResult(null);
      });

    return () => { cancelled = true; };
  }, [dataMode, dbConfig?.dbType, dbConfig?.host, dbConfig?.port, dbConfig?.database, dbTable, dbColumn, dbTimeColumn, dbLimit]);

  // 转换配置
  const rawConfig = { ...config as Record<string, unknown> };

  // API 模式且无真实数据：清空示例兜底，交给居中空态提示，避免画布出现假折线误导。
  // 三个数据入口都得清（2026-10-30）：seriesData/xAxisData 是折线族的直填数据，
  // values/categories 是「图表数据」编辑器的回落键，datasetSource 是数据集折线图那张
  // 带表头的二维表 —— 此前漏清 datasetSource，于是空态提示下面仍画着示例表推出来的线，
  // 而发布端压制的是同一个键 → 清与不清就是两端异形。键清单与 CHART_API_DATA_KEYS 同源。
  if (apiOverlay) {
    rawConfig.seriesData = [];
    rawConfig.xAxisData = [];
    rawConfig.values = [];
    rawConfig.categories = [];
    rawConfig.datasetSource = [];
  }

  if (dataMode === "batch" && dbQueryResult) {
    // ─── 批量拉取模式：使用数据库查询结果 ───
    if (dbTimeColumn) {
      // 时间轴模式：seriesData 用 [[time, value], ...] 格式，xAxis 不设 data
      rawConfig.seriesData = [dbQueryResult.times.map((t, i) => [t, dbQueryResult.values[i]])];
      rawConfig.xAxisType = "time";
      rawConfig.xAxisData = undefined;
    } else {
      // 类目轴模式：seriesData 用 [value, ...]，xAxisData 用类目
      rawConfig.seriesData = [dbQueryResult.values];
      rawConfig.xAxisData = dbQueryResult.times;
      rawConfig.xAxisType = "category";
    }
  } else if (dataMode === "batch" && liveData && dataField) {
    // ─── 批量拉取模式（非数据库）：从 dataCache 取数组数据 ───
    const fieldValue = getNestedValue(liveData, dataField);
    if (Array.isArray(fieldValue)) {
      rawConfig.seriesData = [fieldValue as number[]];
      rawConfig.xAxisData = Array.from({ length: fieldValue.length }, (_, i) => `${i + 1}`);
      if (fieldValue.length > 0 && typeof fieldValue[0] === "object" && fieldValue[0] !== null) {
        const values = (fieldValue as Array<Record<string, unknown>>).map(item => {
          const v = item.value ?? item.v ?? Object.values(item)[0];
          return typeof v === "number" ? v : 0;
        });
        const times = (fieldValue as Array<Record<string, unknown>>).map((item, i) =>
          (item.time ?? item.timestamp ?? item.t ?? `${i + 1}`) as string
        );
        rawConfig.seriesData = [values];
        rawConfig.xAxisData = times;
      }
    }
  } else if (dataMode === "stream" && liveData && dataField) {
    // ─── 实时流式模式：累积单点到滑动窗口 ───
    const fieldValue = getNestedValue(liveData, dataField);
    const now = new Date();
    const timeLabel = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")}`;

    if (typeof fieldValue === "number") {
      const buffer = bufferRef.current;
      buffer.values.push(fieldValue);
      buffer.times.push(timeLabel);
      while (buffer.values.length > windowSize) {
        buffer.values.shift();
        buffer.times.shift();
      }
      rawConfig.seriesData = [[...buffer.values]];
      rawConfig.xAxisData = [...buffer.times];
    } else if (Array.isArray(fieldValue)) {
      rawConfig.seriesData = [fieldValue as number[]];
      rawConfig.xAxisData = Array.from({ length: fieldValue.length }, (_, i) => `${i + 1}`);
    }
  }

  // 转换配置
  const chartConfig = convertPropsToConfig(rawConfig);
  
  // 生成 ECharts option
  const option = buildLineChartOption(chartConfig, isDark, scale);
  applyDatasetAxisCfg(config, option as unknown as Record<string, unknown>);
  // 数值标签（2026-10-30 基座化 + 同日第二批补齐极坐标 / 数据集两兄弟）：
  // 同一个渲染器服务四张图，各图的数据项形态不同 → 档位不同，且必须与发布端各分支的调用严格同门控
  //（不留「画布认、发布不认」的缝）：
  //  · 堆叠折线 normal：数据项就是单个数值 → 四项（无内容档）
  //  · 极坐标折线：数据项是 [角度,数值] → 四项 + 内容档（缺省落半径方向那个数）
  //  · 数据集折线：一行多列 → 四项 + 内容档（「本列数值」按各系列自己的 encode.y 逐系列解析）
  //  · 迷你图矩阵：多图刻意无标签 → 面板不提供、这里也不消费
  const labelMode = detectMode(chartConfig);
  const labelPointPositions = ["top", "bottom", "left", "right", "inside"];
  if (labelMode === "polar") {
    applySeriesLabel(config as Record<string, unknown>, (option as unknown as Record<string, unknown>).series,
      { positions: labelPointPositions, contents: CHART_LABEL_CONTENTS.polarPoint.map((c) => c.value) });
  } else if (labelMode === "normal" && chartConfig.data?.datasetSource) {
    applySeriesLabel(config as Record<string, unknown>, (option as unknown as Record<string, unknown>).series,
      { positions: labelPointPositions, contents: CHART_LABEL_CONTENTS.datasetColumn.map((c) => c.value) });
  } else if (labelMode === "normal") {
    applySeriesLabel(config as Record<string, unknown>, (option as unknown as Record<string, unknown>).series,
      { positions: labelPointPositions });
  }
  
  // 点击添加拐点（特殊预设）
  const chartRef = useRef<ReactEChartsCore>(null);
  const handleClickAddPoints = useCallback((params: Record<string, unknown>) => {
    if (chartConfig.presetType !== "clickAddPoints") return;
    const chartInstance = chartRef.current?.getEchartsInstance();
    if (!chartInstance) return;
    
    // 动态添加数据点
    const option = chartInstance.getOption() as Record<string, unknown>;
    const series = option.series as Array<Record<string, unknown>>;
    if (series && series[0]?.data && params.dataIndex !== undefined) {
      const data = series[0].data as unknown[];
      const newData = [...data, { value: params.value, symbol: "circle", symbolSize: 10 }];
      chartInstance.setOption({ series: [{ data: newData }] });
    }
  }, [chartConfig.presetType]);
  
  useEffect(() => {
    if (chartConfig.presetType === "clickAddPoints") {
      const chartInstance = chartRef.current?.getEchartsInstance();
      if (chartInstance) {
        chartInstance.on("click", handleClickAddPoints);
      }
    }
  }, [chartConfig.presetType, handleClickAddPoints]);
  
  return (
    <Box sx={{ ...CHART_BOX_SX, position: "relative" }}>
      <ReactEChartsCore
        ref={chartRef}
        echarts={echarts}
        option={option}
        style={{ width: "100%", height: "100%" }}
        notMerge={true}
        lazyUpdate={true}
      />
      {apiOverlay && <ChartApiOverlay state={apiOverlay} />}
    </Box>
  );
}