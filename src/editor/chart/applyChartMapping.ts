/**
 * applyChartMapping — 图表接口数据映射（编辑端 / 发布端两端同构）
 *
 * 痛点：后端接口返回千奇百怪（{ data:{ list:[{date,sales},...] } }、{ rows:[...] }、
 * 甚至 number[][] 已结构化的）。柱状图/折线图只认 { categories: string[], values }。
 * 此前只有「零配置」路径——后端必须严格返 { categories, values } 才能用，否则用户束手无策。
 *
 * 本模块把「任意 JSON」收敛成图表契约：
 *   1. 类目路径  chartMapCategories（如 data.list[].date）→ 横轴标签
 *   2. 数值路径  chartMapValues（如 data.list[].sales，多系列逗号分隔）→ 各系列柱高
 *   3. 系列名称  chartMapSeriesName（可选，逗号分隔；留空自动取字段名）
 *
 * 设计铁律（与面板诚实性 / 老实例零回归一致）：
 *   - 全部可选；chartMapValues 为空 → hasChartMapping 返回 false → 调用方回落零配置路径，
 *     本函数返回空，不污染任何既有产物。
 *   - 仅在「接口模式且配置了映射」时由调用方激活：编辑端 useChartData、发布端 codegen 同一份逻辑，
 *     发布端用 APPLY_CHART_MAPPING_JS 内联（见底部），契约测试锁两端行为一致。
 *   - 路径语法：
 *       data.list[].sales  → 取 data.list 每个元素的 .sales（数组长度 = list 长度）
 *       data.cats          → 本身已是数组则原样返回（适合已结构化的字段）
 */

export interface ChartDataMap {
  /** X 轴类目字段路径；留空 → 自动用 1、2、3… 编号 */
  chartMapCategories?: string;
  /** 数值字段路径；一个或多个（逗号分隔 → 多系列）；为空 = 未配置映射 */
  chartMapValues?: string;
  /** 系列名称（逗号分隔，与数值字段一一对应）；留空 = 自动取字段名 */
  chartMapSeriesName?: string;
}

export interface ChartMappedData {
  categories: string[];
  values: number[] | number[][];
  seriesName: string[];
}

/** 是否真的配置了映射（数值字段是必填项，缺它等于没映射） */
export function hasChartMapping(map: ChartDataMap | undefined | null): boolean {
  return Boolean(map && map.chartMapValues && String(map.chartMapValues).trim());
}

/** 点路径 / [n] 下标取值（不动通配 []） */
function resolvePath(obj: unknown, path: string): unknown {
  if (!obj || !path) return undefined;
  const keys = path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .filter(Boolean);
  let cur: unknown = obj;
  for (const k of keys) {
    if (cur == null) return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

/**
 * 把一个路径解析成一组标量序列（类目标签或某系列数值）。
 *  - 通配：data.list[].sales → data.list 每元素取 .sales
 *  - 整体：data.cats（本身已是数组）→ 原样返回
 */
function resolveSeries(raw: unknown, path: string): unknown[] {
  if (!path) return [];
  const m = path.match(/^(.*?)\[\]\.?(.*)$/);
  if (m) {
    // 基路径为空（顶层数组，如 [].sales）→ 直接以 raw 作为数组根
    const basePath = m[1];
    const base = basePath ? resolvePath(raw, basePath) : raw;
    const leaf = m[2];
    if (!Array.isArray(base)) return [];
    if (leaf) return base.map((it) => resolvePath(it, leaf));
    return base as unknown[];
  }
  const v = resolvePath(raw, path);
  return Array.isArray(v) ? v : [];
}

/** 路径末段（去通配）作为系列名，如 data.list[].sales → sales */
function leafName(path: string): string {
  const noIdx = path.replace(/\[\]/g, ".").replace(/\.$/, "");
  const last = noIdx.split(".").filter(Boolean).pop() || noIdx;
  return last || path;
}

function toNum(v: unknown): number {
  if (typeof v === "number") return isNaN(v) ? 0 : v;
  const n = parseFloat(String(v));
  return isNaN(n) ? 0 : n;
}

export function applyChartMapping(raw: unknown, map: ChartDataMap): ChartMappedData {
  const valuePaths = String(map.chartMapValues ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const seriesVals: number[][] = valuePaths.map((p) => resolveSeries(raw, p).map(toNum));

  if (seriesVals.length === 0) {
    return { categories: [], values: [], seriesName: [] };
  }

  const len = seriesVals.reduce((m, s) => Math.max(m, s.length), 0);

  // 类目：有路径用路径，否则按长度补编号
  const catPath = String(map.chartMapCategories ?? "").trim();
  let categories: string[] = catPath
    ? resolveSeries(raw, catPath).map((v) => (v == null ? "" : String(v)))
    : [];
  if (categories.length < len) {
    const pad: string[] = [];
    for (let i = categories.length; i < len; i++) pad.push(`项${i + 1}`);
    categories = categories.concat(pad);
  } else if (categories.length > len) {
    categories = categories.slice(0, len);
  }

  // 系列名称：显式优先（需与系列数一致），否则取字段名（重名加序号）
  const explicit = String(map.chartMapSeriesName ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  let seriesName: string[];
  if (explicit.length === seriesVals.length) {
    seriesName = explicit;
  } else {
    const seen = new Map<string, number>();
    seriesName = valuePaths.map((p) => {
      const base = leafName(p);
      const c = seen.get(base) ?? 0;
      seen.set(base, c + 1);
      return c === 0 ? base : `${base}${c + 1}`;
    });
  }

  const values: number[] | number[][] = seriesVals.length === 1 ? seriesVals[0] : seriesVals;
  return { categories, values, seriesName };
}

/**
 * 发布端内联 JS 孪生（与上方 TS 函数行为严格一致，由契约测试锁死）。
 * codegen 仅在配置了映射时把本段注入运行时，老实例零字节变化。
 * 注意：ES5 风格、无箭头函数、无模板字符串，确保产物兼容。
 */
export const APPLY_CHART_MAPPING_JS = `
function applyChartMapping(raw, map) {
  function resolvePath(obj, path) {
    if (!obj || !path) return undefined;
    var keys = path.replace(/\\[(\\d+)\\]/g, ".$1").split(".").filter(Boolean);
    var cur = obj;
    for (var i = 0; i < keys.length; i++) {
      if (cur == null) return undefined;
      cur = cur[keys[i]];
    }
    return cur;
  }
  function resolveSeries(r, path) {
    if (!path) return [];
    var m = path.match(/^(.*?)\\[\\]\\.?(.+)?$/);
    if (m) {
      var basePath = m[1];
      var base = basePath ? resolvePath(r, basePath) : r;
      var leaf = m[2] || "";
      if (!Array.isArray(base)) return [];
      if (leaf) return base.map(function (it) { return resolvePath(it, leaf); });
      return base;
    }
    var v = resolvePath(r, path);
    return Array.isArray(v) ? v : [];
  }
  function leafName(path) {
    var noIdx = path.replace(/\\[\\]/g, ".").replace(/\\.$/, "");
    var parts = noIdx.split(".").filter(Boolean);
    var last = parts.length ? parts[parts.length - 1] : noIdx;
    return last || path;
  }
  function toNum(v) {
    if (typeof v === "number") return isNaN(v) ? 0 : v;
    var n = parseFloat(String(v));
    return isNaN(n) ? 0 : n;
  }
  var valuePaths = String(map.chartMapValues || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  var seriesVals = valuePaths.map(function (p) { return resolveSeries(raw, p).map(toNum); });
  if (seriesVals.length === 0) return { categories: [], values: [], seriesName: [] };
  var len = seriesVals.reduce(function (m, s) { return Math.max(m, s.length); }, 0);
  var catPath = String(map.chartMapCategories || "").trim();
  var categories = catPath ? resolveSeries(raw, catPath).map(function (v) { return v == null ? "" : String(v); }) : [];
  if (categories.length < len) {
    var pad = [];
    for (var ci = categories.length; ci < len; ci++) pad.push("项" + (ci + 1));
    categories = categories.concat(pad);
  } else if (categories.length > len) {
    categories = categories.slice(0, len);
  }
  var explicit = String(map.chartMapSeriesName || "").split(",").map(function (s) { return s.trim(); }).filter(Boolean);
  var seriesName;
  if (explicit.length === seriesVals.length) {
    seriesName = explicit;
  } else {
    var seen = {};
    seriesName = valuePaths.map(function (p) {
      var base = leafName(p);
      var c = seen[base] || 0;
      seen[base] = c + 1;
      return c === 0 ? base : (base + (c + 1));
    });
  }
  var values = seriesVals.length === 1 ? seriesVals[0] : seriesVals;
  return { categories: categories, values: values, seriesName: seriesName };
}
`;
