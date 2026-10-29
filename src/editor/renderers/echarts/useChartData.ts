/**
 * useChartData — ECharts 组件统一数据适配 Hook
 *
 * 基于 useApiDataFetch 封装，为所有 ECharts 组件提供一致的统一数据层接入：
 *   - dataMode: "static"    → 静态模式。staticData 非空时作为图表数据集覆盖组件静态字段；
 *                             为空时完全保持原行为（向后兼容旧字段 categories/values/data 等）
 *   - dataMode: "api"       → API 模式。通过 useApiDataFetch 拉取数据，结果覆盖图表数据字段
 *
 * 接口数据映射（chartMap* 三键）与属性栏「接口数据映射」面板同源：
 *   面板预览用 applyChartMapping(raw, cur) 直接对**原始响应**（对象或顶层数组）做映射，
 *   本 hook 在「映射开启」时也直接对原始 apiData 调 applyChartMapping —— 保证
 *   「属性栏预览 = 编辑区画布 = 发布产物」三端一致（修掉旧实现里数组响应被塞进 data 键、
 *   而面板已能预览的两端分裂问题）。
 *
 * 返回结构（供画布渲染与状态反馈）：
 *   - config   合并后的 config：直接传给后续渲染逻辑，原组件字段读取无需改动
 *   - loading / error / blocked  接口取数状态，画布据此显示「加载中 / 失败 / 已停用」提示，
 *                解决「我设置了但不知道有没有生效」的盲区
 *
 * 特殊语义组件（LineChart 的 batch/stream、Gauge 的 realtime）不受影响：
 *   此处仅处理 "api" 与 "static" 两种 Mixin 数据模式，batch/stream/realtime 由各组件旧逻辑处理。
 */

import { useMemo } from "react";
import { useApiDataFetch, type ApiDataFetchConfig } from "../../hooks/useApiDataFetch";
import { useBoundDataConfig } from "../../hooks/useBoundData";
import { applyChartMapping, hasChartMapping, type ChartDataMap } from "../../chart/applyChartMapping";

/** 判断是否为可用于字段级合并的图表数据集（对象且非数组、非 null） */
function isDatasetObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** 安全解析 JSON 字符串，失败时返回原值 */
function tryParse(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

export interface UseChartDataResult {
  /** 合并后的 config：直接传给后续渲染逻辑即可，原组件字段读取无需改动 */
  config: Record<string, unknown>;
  /** 接口取数加载中 */
  loading: boolean;
  /** 接口取数错误（含「站点静态模式已停用接口」等可达性提示） */
  error: string | null;
  /** 是否因站点静态模式被禁用（动态接口不发起请求） */
  blocked: boolean;
  /** 当前是否真的走接口取数（供画布状态条判定） */
  isApi: boolean;
  /** 接口原始返回数据（未映射前的本体）；null 表示尚未取到任何接口数据。
   *  渲染器据此判断「API 模式但无真实数据」→ 显示居中空态，而不是回落假示例数据。 */
  apiData: unknown;
}

/**
 * ECharts 组件统一数据适配
 *
 * @param config 组件原始 config（含 Mixin 注入的 dataMode/staticData/apiPath 等字段）
 * @returns { config, loading, error, blocked, isApi }
 */
export function useChartData(
  config: Record<string, unknown>,
): UseChartDataResult {
  // 判「是否真的走接口」与取数字段都走共享层：绑定全局数据源时取数由那个源接管。
  // 此前这里只读裸 config，图表组件在属性栏选了数据源后画布纹丝不动（面板给了入口、画布不认账）。
  const { dsId, isApi, effective } = useBoundDataConfig(config);
  const eff = effective as Record<string, unknown>;

  // 统一数据层只处理 Mixin 两种模式；batch/stream/realtime 由组件旧逻辑自行消费
  // （它们的模式由各渲染器自己按**覆盖后**的模式判，与这里互不干扰）
  const mixinMode: "static" | "api" = isApi ? "api" : "static";

  // 仅当 Mixin 模式为 api 时才真正拉取；static / 特殊模式返回 data=null，不触发网络请求
  const apiConfig: ApiDataFetchConfig = mixinMode === "api"
    ? {
        dataMode: "api",
        dataSourceId: dsId,
        apiPath: eff.apiPath as string | undefined,
        apiUrl: eff.apiUrl as string | undefined,
        apiMethod: (eff.apiMethod as "GET" | "POST" | undefined) ?? "GET",
        apiBody: eff.apiBody,
        apiHeaders: eff.apiHeaders,
        apiInterval: eff.apiInterval as number | undefined,
        apiDataPath: eff.apiDataPath as string | undefined,
        authEnabled: eff.authEnabled as boolean | null | undefined,
      }
    : { dataMode: "static", staticData: null };

  const { data: apiData, loading, error, blocked } = useApiDataFetch(apiConfig);

  // 图表接口映射配置（chartMap* 三键）：仅当数值字段配置时才激活，
  // 否则 hasChartMapping 为 false → 回落零配置字段级合并（老实例/非图表组件零变化）。
  const chartMap: ChartDataMap = {
    chartMapCategories: config.chartMapCategories as string | undefined,
    chartMapValues: config.chartMapValues as string | undefined,
    chartMapSeriesName: config.chartMapSeriesName as string | undefined,
  };
  const mapOn = hasChartMapping(chartMap);

  // 把「静态 JSON / 接口返回」收敛成图表契约。
  // 关键：映射开启时直接对原始响应（对象或顶层数组）调 applyChartMapping，
  // 与属性栏预览（applyChartMapping(raw, cur)）同源 —— 编辑器预览 = 画布 = 发布 三端一致。
  const merged = useMemo(() => {
    // ── 1. staticData 覆盖（static 与 api 模式共用：staticData 非空时优先）──
    let base = config;
    const staticData = config.staticData;
    if (staticData != null && staticData !== "") {
      const parsed = tryParse(staticData);
      base = { ...base, ...normalizeStatic(parsed, chartMap, mapOn) };
    }

    // ── 2. API 数据覆盖（api 模式且有数据时，优先于 staticData）──
    if (mixinMode === "api" && apiData != null) {
      base = { ...base, ...normalizeApi(apiData, chartMap, mapOn) };
    }

    return base;
  }, [config, mixinMode, apiData, mapOn, chartMap]);

  return { config: merged, loading, error, blocked, isApi, apiData };
}

/**
 * 静态数据收敛：与接口端 normalizeApi 同源的分支逻辑。
 *   - 映射开启 + 对象 → applyChartMapping 收敛成 { categories, values, seriesName }
 *   - 对象（无映射）  → 字段级合并
 *   - 数组           → 放入 data（适配 Pie/Funnel/Scatter/Heatmap 等消费 data 的组件）
 *   - 标量           → 放入 value（适配 Gauge 等按数值取数的组件）
 */
function normalizeStatic(parsed: unknown, chartMap: ChartDataMap, mapOn: boolean): Record<string, unknown> {
  if (mapOn && isDatasetObject(parsed)) {
    return applyChartMapping(parsed, chartMap) as unknown as Record<string, unknown>;
  }
  if (isDatasetObject(parsed)) {
    return parsed as Record<string, unknown>;
  }
  if (Array.isArray(parsed)) {
    return { data: parsed };
  }
  return { value: parsed };
}

/**
 * 接口返回收敛：映射开启时直接对原始响应（对象或顶层数组）调 applyChartMapping，
 * 与属性栏预览（applyChartMapping(raw, cur)）逐字节同源；否则回落零配置分支。
 */
function normalizeApi(raw: unknown, chartMap: ChartDataMap, mapOn: boolean): Record<string, unknown> {
  if (mapOn) {
    return applyChartMapping(raw, chartMap) as unknown as Record<string, unknown>;
  }
  if (isDatasetObject(raw)) {
    return raw as Record<string, unknown>;
  }
  if (Array.isArray(raw)) {
    return { data: raw };
  }
  return { value: raw };
}
