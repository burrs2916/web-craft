import type { ComponentCodegenFn, CodegenContext } from "../types";
import { dataFetchParts } from "../dataLoader";
import { readAuthEnabled } from "../../editor/data/authMode";
import { resolveBoundData } from "../../editor/data/boundData";
import { APPLY_CHART_MAPPING_JS } from "../../editor/chart/applyChartMapping";
import { CHART_API_STATE_JS, CHART_API_STATE_STYLE_JS, CHART_API_STATE_TYPES } from "../../editor/chart/chartApiState";

/**
 * ECharts 系列组件 → HTML
 *
 * 覆盖 27 个 echart-* 注册类型（echart-bar / echart-line-stacked / echart-pie / …）。
 * 运行时方案（与编辑器端 useChartData 语义一致）：
 *   - 数据统一接入：dataMode(static|api)、staticData、apiUrl/apiPath/apiMethod/apiBody、
 *     apiHeaders、apiInterval、apiDataPath、authEnabled（__WC_* 全局变量由 engine 注入 <head>）
 *   - 数据合并约定：
 *       对象 → 字段级合并覆盖到 cfg；数组 → 写入 cfg.data；标量 → 写入 cfg.value
 *       staticData 非空时优先于组件静态字段；api 返回数据再覆盖 staticData
 *   - 特殊 dataMode（batch/stream/realtime 等编辑器实时语义）在发布环境按 static 处理
 *   - map / lines（航线图）在运行时通过 DataV geoJSON 注册地图，失败时提示而非白屏
 *
 * 布局：外层组件包装 div 已含绝对定位宽高，内层容器 100% 填充。
 */

/**
 * echarts 库加载策略（2026-10-26 定版）：
 * 1. 本地优先：codegenService 将 node_modules 同版本 echarts.min.js 写入产物 assets/，
 *    组件注入相对路径 <script src="./assets/echarts.min.js">（同步脚本，零网络等待）。
 *    此前用 jsdelivr CDN —— 编辑器端是 npm 本地打包而发布端赌外网，两端不同源；
 *    大陆网络下 CDN 失败/挂起 → 前 10 秒纯空白（柱状图发布空白根因）。
 * 2. CDN fallback 链：本地 asset 缺失（单文件拷走/子页路径升级遗漏）时按序降级
 *    （npmmirror → jsdelivr → unpkg），版本需与 package.json 的 echarts 大版本一致。
 * 3. 加载中占位 + ResizeObserver（修复多视图 display:none 下 0 尺寸 init 的空白）。
 */
const ECHARTS_LOCAL_SRC = "./assets/echarts.min.js";
const ECHARTS_CDN_CHAIN = [
  "https://registry.npmmirror.com/echarts/6.1.0/files/dist/echarts.min.js",
  "https://cdn.jsdelivr.net/npm/echarts@6/dist/echarts.min.js",
  "https://unpkg.com/echarts@6/dist/echarts.min.js",
];

/**
 * 编辑区 industrial-dark 主题镜像（源：src/editor/renderers/echarts/echartsCore.ts）。
 * 发布端运行时 echarts.registerTheme("industrial-dark") 用 —— 柱状图编辑区 init 传该主题，
 * 发布端不注册同款主题则色板/轴/tooltip 全部走 echarts 默认，两端视觉分裂。
 * 契约测试 echarts-parity.test.ts 锁本镜像与编辑区导出 deep-equal（源改这里必须跟）。
 */
export const INDUSTRIAL_DARK_THEME_MIRROR: Record<string, unknown> = {
  darkMode: true,
  color: ["#00c1de", "#1089E7", "#56D0E3", "#F8B448", "#8B78F6", "#F57474", "#73DDFF", "#516b91", "#59c4e6", "#93b7e3"],
  backgroundColor: "transparent",
  textStyle: { color: "#fff" },
  title: {
    textStyle: { color: "#fff", fontSize: 14, fontWeight: 600 },
    subtextStyle: { color: "rgba(255,255,255,0.45)" },
  },
  legend: {
    textStyle: { color: "rgba(255,255,255,0.7)" },
    pageTextStyle: { color: "rgba(255,255,255,0.5)" },
  },
  tooltip: {
    backgroundColor: "rgba(10,20,40,0.92)",
    borderColor: "rgba(0,193,222,0.35)",
    borderWidth: 1,
    padding: [8, 12],
    textStyle: { color: "#fff", fontSize: 12 },
    extraCssText: "box-shadow: 0 0 12px rgba(0,193,222,0.2);",
  },
  toolbox: { iconStyle: { borderColor: "rgba(0,193,222,0.6)" } },
  dataZoom: {
    borderColor: "rgba(0,193,222,0.2)",
    textStyle: { color: "rgba(255,255,255,0.5)" },
    handleStyle: { color: "#fff", borderColor: "rgba(0,193,222,0.4)" },
    dataBackground: {
      lineStyle: { color: "rgba(0,193,222,0.4)" },
      areaStyle: { color: "rgba(0,193,222,0.1)" },
    },
    selectedDataBackground: {
      lineStyle: { color: "#00c1de" },
      areaStyle: { color: "rgba(0,193,222,0.2)" },
    },
  },
  categoryAxis: {
    axisLine: { lineStyle: { color: "rgba(255,255,255,0.12)" } },
    axisTick: { lineStyle: { color: "rgba(255,255,255,0.12)" } },
    axisLabel: { color: "rgba(255,255,255,0.5)" },
    splitLine: { show: false },
  },
  valueAxis: {
    axisLine: { lineStyle: { color: "rgba(255,255,255,0.12)" } },
    axisTick: { lineStyle: { color: "rgba(255,255,255,0.12)" } },
    axisLabel: { color: "rgba(255,255,255,0.5)" },
    splitLine: { lineStyle: { color: "rgba(255,255,255,0.06)", type: "dashed" } },
  },
  line: { symbol: "circle", symbolSize: 6 },
  gauge: {
    title: { color: "rgba(255,255,255,0.6)" },
    axisLine: { lineStyle: { color: [[1, "rgba(255,255,255,0.08)"]] } },
    axisLabel: { color: "rgba(255,255,255,0.5)" },
    detail: { color: "#fff" },
  },
  candlestick: {
    itemStyle: {
      color: "#f64e56", color0: "#54ea92",
      borderColor: "#f64e56", borderColor0: "#54ea92",
    },
  },
  funnel: { itemStyle: { borderColor: "rgba(0,0,0,0.2)" } },
  radar: {
    axisName: { color: "rgba(255,255,255,0.6)" },
    axisLine: { lineStyle: { color: "rgba(255,255,255,0.12)" } },
    splitLine: { lineStyle: { color: "rgba(255,255,255,0.06)" } },
    splitArea: { areaStyle: { color: ["rgba(255,255,255,0.02)", "rgba(255,255,255,0.05)"] } },
  },
  treemap: {
    breadcrumb: { itemStyle: { color: "rgba(255,255,255,0.1)", textStyle: { color: "rgba(255,255,255,0.6)" } } },
  },
  sunburst: { itemStyle: { borderColor: "rgba(0,0,0,0.2)" } },
  map: {
    itemStyle: { borderColor: "rgba(0,193,222,0.3)", areaColor: "rgba(0,193,222,0.06)" },
    label: { color: "rgba(255,255,255,0.6)" },
    emphasis: { itemStyle: { areaColor: "rgba(0,193,222,0.2)" }, label: { color: "#fff" } },
  },
  geo: {
    itemStyle: { borderColor: "rgba(0,193,222,0.3)", areaColor: "rgba(0,193,222,0.06)" },
    emphasis: { itemStyle: { areaColor: "rgba(0,193,222,0.2)" }, label: { color: "#fff" } },
  },
};

/** echarts 库按 ctx（一次页面生成）去重注入 */
const injectedCtx = new WeakSet<CodegenContext>();

/** 序列化 API 字符串字段（数组/对象 → JSON 字符串，字符串原样） */
function jsonField(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v);
  } catch {
    return "";
  }
}

/**
 * 生成组件 runtime IIFE（注入到 ctx.pageScripts，页面底部统一 <script> 中执行）。
 * 注意：内部 JS 禁止出现反引号与 ${ 字面量（模板字符串冲突）。
 */
function buildRuntime(opts: {
  uid: string;
  type: string;
  configJson: string;
  /** 是否真的走接口（编译期定的，运行时不再自己判 cfg.dataMode） */
  apiMode: boolean;
  apiUrl: string;
  apiPath: string;
  apiMethod: string;
  apiDataPath: string;
  apiHeaders: string;
  apiBody: string;
  authEnabled: boolean | null;
  apiInterval: number;
  /** CDN fallback 链（编译期烘入；本地 asset 缺失时按序降级） */
  cdnChainJson: string;
  /** 图表接口映射（后端任意 JSON → 图表契约）；未配置 = null，运行时零注入、老实例字节不变 */
  chartMap: { categories: string; values: string; seriesName: string } | null;
  /**
   * API 空态（2026-10-29 两端同形修复）：组件意图是接口模式（raw cfg.dataMode==="api"，与编辑区
   * resolveChartApiOverlay 同判据）且类型在编辑区已有空态的清单内。true 才注入判定/叠加层孪生 JS，
   * 其余组件（静态模式、B 批未接清单的类型）运行时零注入、产物零字节。
   */
  apiStateOn: boolean;
}): string {
  const {
    uid, type, configJson, apiMode,
    apiUrl, apiPath, apiMethod, apiDataPath, apiHeaders, apiBody, authEnabled, apiInterval,
    cdnChainJson, chartMap, apiStateOn,
  } = opts;

  // 仅当配置了映射时才把 applyChartMapping 注入运行时（老实例 chartMap 为 null → 整段不出现，字节零变化）。
  // 同源逻辑见 src/editor/chart/applyChartMapping.ts（契约测试锁两端一致）。
  const applyingMap = chartMap != null;
  const chartMapRuntime = applyingMap
    ? APPLY_CHART_MAPPING_JS + `\n  var CHART_MAP = ${JSON.stringify(chartMap)};\n`
    : "";
  // API 空态孪生（2026-10-29）：状态变量 + 判定/叠加层函数（共享源：editor/chart/chartApiState.ts）
  const apiStateRuntime = apiStateOn
    ? '  var apiHasData = false; var apiDataRaw = null; var apiLoading = ' + (apiMode ? "true" : "false") +
      '; var apiError = ""; var apiHttpStatus = ""; var apiEmptyState = false;\n'
      + CHART_API_STATE_JS + CHART_API_STATE_STYLE_JS
    : "";
  const stateOnData = apiStateOn ? 'apiHasData = true; apiDataRaw = data; apiLoading = false; apiError = ""; ' : "";
  const onDataStr = stateOnData + (applyingMap
    ? "var m = applyChartMapping(data, CHART_MAP); mergeChartData(m); render();"
    : "mergeChartData(data); render();");
  // 静态数据预合并：开启映射时先收敛再合并（与编辑端 useChartData 同口径）
  const staticMergeBlock = applyingMap
    ? `if (sd != null) { sd = applyChartMapping(sd, CHART_MAP); }\n    mergeChartData(sd);`
    : `mergeChartData(sd);`;

  // 统一取数骨架部件（与 dataLoaderScript 同源：URL 拼接/认证/请求头/请求体/取值路径）
  const fetchParts = dataFetchParts({
    apiUrl,
    apiPath,
    apiMethod,
    apiHeaders,
    apiBody,
    apiInterval,
    apiDataPath,
    authEnabled,
    onData: onDataStr,
    // 空态状态机（仅 apiStateOn 组件）：编辑区 useApiDataFetch 同款语义 ——
    // 每次发起（含轮询）置 loading；!res.ok 记「HTTP 状态: statusText」（与编辑区错误文案同口径）；
    // 2xx 空响应 = 无错误无数据（→ 暂无数据）；网络异常取 e.message。均立即重绘对齐画布反应式行为。
    ...(apiStateOn ? {
      onFetchStart: 'apiLoading = true; apiError = ""; apiHttpStatus = ""; render();',
      onFetchFail: 'apiLoading = false; apiError = apiHttpStatus !== "" ? ("HTTP " + apiHttpStatus) : ""; render();',
      onFetchError: 'apiLoading = false; apiError = (e && e.message) ? e.message : String(e); render();',
      statusVar: "apiHttpStatus",
    } : {}),
  });

  return `(function () {
  var uid = ${JSON.stringify(uid)};
  var container = document.getElementById(uid);
  if (!container) return;
  var type = ${JSON.stringify(type)};
  var cfg = ${configJson};
  var apiMode = ${apiMode};
${apiStateRuntime}${fetchParts.vars}
  var chart = null;

  var dark = cfg.theme !== "light";
  var PALETTE = ["#4E8CFF", "#58D68D", "#F5B041", "#E74C3C", "#AF7AC5", "#5DADE2", "#D35400", "#7DCEA0"];
  var textColor = dark ? "rgba(255,255,255,0.85)" : "#333";
  var subColor = dark ? "rgba(255,255,255,0.45)" : "#888";
  var splitColor = dark ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.08)";
  function getColor(i) { return PALETTE[((i % PALETTE.length) + PALETTE.length) % PALETTE.length]; }
  function toArr(v) {
    if (v == null) return [];
    if (Array.isArray(v)) return v;
    if (typeof v === "string") { try { var p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch (e) {} }
    return [];
  }
  function toObj(v) {
    if (v != null && typeof v === "object" && !Array.isArray(v)) return v;
    if (typeof v === "string") { try { var p = JSON.parse(v); return (p && typeof p === "object" && !Array.isArray(p)) ? p : null; } catch (e) {} }
    return null;
  }
  function toNum(v, d) { var n = parseFloat(v); return isNaN(n) ? d : n; }

  // ── 编辑区同源纯函数/常量（2026-10-26 图表两端视觉对齐）──
  // 源：src/editor/renderers/echarts/echartsCore.ts，改编辑区必须同步这里（契约测试锁）。
  function calcFontScale(w, h) {
    if (!w || !h || w <= 0 || h <= 0) return 1;
    var linear = Math.min(w, h) / 300;
    return Math.max(0.5, Math.min(8, Math.pow(linear, 0.75)));
  }
  function scaleFont(base, s2) {
    return Math.max(Math.max(8, Math.round(6 * s2)), Math.round(base * s2));
  }
  function chartFonts(s2) {
    return {
      title: scaleFont(14, s2),
      axisLabel: scaleFont(11, s2),
      axisLabelSmall: scaleFont(10, s2),
      label: scaleFont(11, s2),
      tooltip: scaleFont(12, s2),
    };
  }
  // 字体缩放基准 = 组件设计尺寸。zoom 适配后 rect.width = 设计×s，除回 __wcFitScale 还原；
  // fit 脚本尚未执行时 rect 本来就是设计值、__wcFitScale 未定义按 1，两种时序都得设计尺寸。
  var fontScale = -1;
  function getScale() {
    if (fontScale < 0) {
      var fitS = window.__wcFitScale || 1;
      var r = container.getBoundingClientRect();
      fontScale = calcFontScale(r.width / fitS, r.height / fitS);
    }
    return fontScale;
  }
  // 编辑区 BarChartRenderer 的 sprayv2 工业五色（柱状图系列色循环）
  var INDUSTRIAL_COLORS = ["#1089E7", "#F57474", "#56D0E3", "#F8B448", "#8B78F6"];
  function industrialColor(i) { return INDUSTRIAL_COLORS[((i % INDUSTRIAL_COLORS.length) + INDUSTRIAL_COLORS.length) % INDUSTRIAL_COLORS.length]; }
  // 编辑区 createBarGradient
  function barGradient(c1, c2, horizontal) {
    return { type: "linear", x: 0, y: 0, x2: horizontal ? 1 : 0, y2: horizontal ? 0 : 1, colorStops: [{ offset: 0, color: c1 }, { offset: 1, color: c2 }] };
  }
  // 编辑区 useEchartOptions 的 deepMerge（JSON 安全版，语义一致）
  function deepMerge(t, s2) {
    for (var k in s2) {
      if (!Object.prototype.hasOwnProperty.call(s2, k)) continue;
      if (s2[k] && typeof s2[k] === "object" && !Array.isArray(s2[k]) && t[k] && typeof t[k] === "object" && !Array.isArray(t[k])) { deepMerge(t[k], s2[k]); }
      else { t[k] = s2[k]; }
    }
  }
  // 编辑区 useEchartOptions 语义：标题门控（showTitle!==false && titleText）+ 缺省 tooltip
  // （trigger item / rgba(20,30,50,0.9)）+ backgroundColor + 自定义 option 深合并。
  // 仅 BarChartRenderer 走该合并；LineChartRenderer 不合并（标题/图例/tooltip 全由配置门控）。
  // 2026-10-27 属性栏全量化：标题位置/颜色/字号 + 图例 + tooltip 开关 + 数据缩放 + 动画，
  // 与编辑区 useEchartOptions 逐 key 同构；全部「缺省 = 原行为」门控（undefined 走原写死值）。
  function applyCommonOptions(cfg2, opt, f, isDark2) {
    // 标题位置解析（二维：垂直 上/下 × 水平 左/中/右；缺省顶部居中 = 原行为）
    var tp2 = cfg2.titlePosition ? String(cfg2.titlePosition) : "";
    var titleV2 = tp2.indexOf("bottom") === 0 ? "bottom" : "top";
    var tpSeg2 = tp2.split("-")[1];
    var titleH2 = (tpSeg2 === "left" || tpSeg2 === "right" || tpSeg2 === "center") ? tpSeg2 : "center";
    if (cfg2.showTitle !== false && cfg2.title) {
      var tObj = { text: String(cfg2.title), textStyle: { color: cfg2.titleColor ? String(cfg2.titleColor) : (isDark2 ? "#fff" : "#333"), fontSize: cfg2.titleFontSize != null && cfg2.titleFontSize !== "" ? toNum(cfg2.titleFontSize, 14) : f.title, fontWeight: 600 } };
      if (titleV2 === "bottom") { tObj.bottom = 8; } else { tObj.top = 8; }
      if (titleH2 === "center") { tObj.left = "center"; }
      else if (titleH2 === "right") { tObj.right = 0; }
      else { tObj.left = 0; }
      opt.title = tObj;
    }
    if (cfg2.showTooltip !== false && !opt.tooltip) {
      opt.tooltip = { trigger: "item", backgroundColor: isDark2 ? "rgba(20,30,50,0.9)" : "rgba(255,255,255,0.95)", borderColor: isDark2 ? "rgba(0,193,222,0.3)" : "#ddd", textStyle: { color: isDark2 ? "#fff" : "#333", fontSize: f.tooltip } };
    }
    var multiV = Array.isArray(cfg2.values) && Array.isArray(cfg2.values[0]);
    if ((cfg2.showLegend === true || (multiV && cfg2.showLegend !== false)) && !opt.legend) {
      var lp2 = cfg2.legendPosition ? String(cfg2.legendPosition) : "";
      var legendV2 = "top";
      var legendH2 = "center";
      if (lp2.indexOf("bottom") === 0) { legendV2 = "bottom"; }
      else if (lp2 === "left" || lp2 === "right") { legendV2 = "top"; legendH2 = lp2; }
      var lpSeg2 = lp2.split("-")[1];
      if (lpSeg2 === "left" || lpSeg2 === "right" || lpSeg2 === "center") { legendH2 = lpSeg2; }
      var legendC = { type: "scroll", textStyle: { color: isDark2 ? "rgba(255,255,255,0.7)" : "#666", fontSize: f.label } };
      if (legendV2 === "bottom") { legendC.bottom = 0; } else { legendC.top = 0; }
      if (legendH2 === "center") { legendC.left = "center"; }
      else if (legendH2 === "right") { legendC.right = 0; }
      else { legendC.left = 0; }
      // 与标题落在同一条垂直边时，图例水平推到对侧，避免文字重叠
      if (cfg2.showTitle !== false && cfg2.title && legendV2 === titleV2) {
        delete legendC.left;
        legendC.right = 0;
      }
      opt.legend = legendC;
    }
    if (cfg2.showDataZoom === true && !opt.dataZoom) {
      opt.dataZoom = [{ type: cfg2.dataZoomType ? String(cfg2.dataZoomType) : "slider", xAxisIndex: 0 }];
    }
    if (cfg2.backgroundColor) { opt.backgroundColor = cfg2.backgroundColor; }
    if (cfg2.showAnimation === false) { opt.animation = false; }
    if (cfg2.animationDuration != null && cfg2.animationDuration !== "") { opt.animationDuration = toNum(cfg2.animationDuration, 1000); }
    var custom = toObj(cfg2.option);
    if (custom) { deepMerge(opt, custom); }
    return opt;
  }

${chartMapRuntime}
  function mergeChartData(data) {
    if (data != null && typeof data === "object" && !Array.isArray(data)) {
      for (var k in data) { if (Object.prototype.hasOwnProperty.call(data, k)) cfg[k] = data[k]; }
    } else if (Array.isArray(data)) {
      cfg.data = data;
    } else {
      cfg.value = data;
    }
  }

  // ── staticData 预合并（与 useChartData 一致：非空即覆盖） ──
  var sd = cfg.staticData;
  if (sd != null && sd !== "") {
    if (typeof sd === "string") { try { sd = JSON.parse(sd); } catch (e) { sd = null; } }
    ${staticMergeBlock}
  }

  // ── 统一取数骨架（buildFetchUrl/buildFetchHeaders/doFetch，与 dataLoaderScript 同源）──
${fetchParts.helpers}
${fetchParts.doFetch}

  // ── 地图注册（map / lines 组件） ──
  function ensureMap(mapName, cb) {
    var name = mapName || "china";
    if (window.__wcMapLoaded && window.__wcMapLoaded[name]) { cb(); return; }
    var code = (name === "china" || name === "中国") ? "100000" : name;
    fetch("https://geo.datav.aliyun.com/areas_v3/bound/" + code + "_full.json")
      .then(function (r) { if (!r.ok) throw new Error("map fetch fail"); return r.json(); })
      .then(function (geo) {
        try { echarts.registerMap(name, geo); } catch (e) {}
        window.__wcMapLoaded = window.__wcMapLoaded || {};
        window.__wcMapLoaded[name] = 1;
        cb();
      })
      .catch(function () { cb(); });
  }

  // ── option 构建器 ──
  function mkTitle(text, show) {
    if (!text || show === false) return null;
    return { text: String(text), left: "center", top: 4, textStyle: { color: textColor, fontSize: 14, fontWeight: 600 } };
  }
  function mkTooltip(trigger) {
    return {
      trigger: trigger || "axis",
      axisPointer: { type: trigger === "item" ? "shadow" : "line" },
      backgroundColor: "rgba(0,0,0,0.72)",
      borderColor: "rgba(255,255,255,0.15)",
      textStyle: { color: "#fff", fontSize: 12 },
    };
  }
  function mkValueAxis() {
    return { type: "value", axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: subColor, fontSize: 11 }, splitLine: { lineStyle: { color: splitColor, type: "dashed" } } };
  }
  function mkCatAxis(d) {
    return { type: "category", data: d, axisLine: { lineStyle: { color: splitColor } }, axisTick: { show: false }, axisLabel: { color: subColor, fontSize: 11 } };
  }
  function mkGrid() {
    return { left: "6%", right: "5%", top: 34, bottom: 30, containLabel: true };
  }
  function mkLegend(show) {
    return { show: show !== false, top: 4, type: "scroll", textStyle: { color: subColor, fontSize: 11 } };
  }
  function mkDataZoom() {
    return [
      { type: "inside", start: 0, end: 100 },
      { type: "slider", height: 14, bottom: 6, textStyle: { color: subColor, fontSize: 10 } },
    ];
  }
  function mkAxisLabelRotate(v) { return v == null || v === "" ? 0 : toNum(v, 0); }

  function buildOption() {
    switch (type) {
      case "echart-bar": {
        // 对齐编辑区 BarChartRenderer 通用模式（industrial 横向预设属性面板不可达，不实现）。
        // 缺省值语义与编辑区一致：undefined → 内置示例数据，显式 [] 保持空（[] 为真值不走 || 兜底）。
        // 2026-10-27 属性栏全量化：柱宽复活/间距/堆叠/单色/背景条/标签三项/轴九项逐 key 对齐编辑区，
        // 全部「缺省 = 原行为」门控（老配置 → 与旧版相同的对象字面量）；模板内 ES5 风格用赋值突变。
        var cats = toArr(cfg.categories);
        if (!cats.length && cfg.categories == null) cats = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
        var vals = (cfg.data != null && Array.isArray(cfg.data)) ? cfg.data : toArr(cfg.values);
        if (!vals.length && cfg.values == null && cfg.data == null) vals = [120, 200, 150, 80, 70, 110, 130];
${apiStateOn && type === "echart-bar" ? '        // API 空态（两端同形）：编辑区 showApiEmpty 强制清空 categories/values，发布端同款压制\n        if (apiEmptyState) { cats = []; vals = []; }\n' : ""}        var horizontal = cfg.orientation === "horizontal";
        var isDarkB = cfg.theme !== "light";
        var fB = chartFonts(getScale());
        var radiusB = toNum(cfg.borderRadius, 4);
        var showLabelB = cfg.showLabel === true;
        var gradientB = cfg.gradient !== false;
        var showBorderB = cfg.showBorder === true;
        var borderWidthB = toNum(cfg.borderWidth, 14);
        var borderColorB = cfg.borderColor ? String(cfg.borderColor) : "#00c1de";
        var isMultiB = vals.length > 0 && Array.isArray(vals[0]);
        var sdB = isMultiB ? vals : [vals];
        var namesB = Array.isArray(cfg.seriesName)
          ? cfg.seriesName.map(String)
          : [cfg.seriesName ? String(cfg.seriesName) : "数据"];
        var seriesColorsB = toArr(cfg.seriesColors).map(String);
        // 布局方式（取代隐藏的「堆叠标识」文本）：分组并排 / 堆叠 / 百分比堆叠。
        // 缺省 undefined = 分组并排（与旧无 stack 行为一致）；遗留 cfg.stack 仍兼容视为堆叠。
        var layoutB = cfg.barLayout ? String(cfg.barLayout) : (cfg.stack ? "stacked" : "grouped");
        var isStackedB = layoutB === "stacked" || layoutB === "percent";
        var isPercentB = layoutB === "percent";
        // 百分比堆叠：按类目把各系列数值归一为 100（仅渲染层缩放，不改存值）
        var dispB = sdB;
        if (isPercentB) {
          var sumsB = sdB[0].map(function (_, ci) {
            var s = 0;
            for (var ki = 0; ki < sdB.length; ki++) s += toNum(sdB[ki][ci], 0);
            return s || 1;
          });
          dispB = sdB.map(function (d) { return d.map(function (v, ci) { return (toNum(v, 0) / sumsB[ci]) * 100; }); });
        }
        var nB = dispB.length;
        var barGapCfgB = cfg.barGap ? String(cfg.barGap) : "";
        var barCatGapCfgB = cfg.barCategoryGap ? String(cfg.barCategoryGap) : "";
        var barSizingB = function (n) {
          if (n <= 1) return { width: (cfg.barWidth ? String(cfg.barWidth) : "45%") };
          var catGapB = 20, bandUsableB = 100 - catGapB, gapRatioB = 0.25;
          var fitB = ((1 - gapRatioB) * bandUsableB) / n;
          var gapB = (gapRatioB * bandUsableB) / (n - 1);
          var capB = cfg.barWidth ? parseFloat(String(cfg.barWidth)) : 45;
          var effB = Math.min(capB, fitB);
          if (gapB < 1) gapB = 1;
          if (effB < 2) effB = 2;
          return { width: effB + "%", gap: gapB.toFixed(1) + "%", catGap: catGapB + "%" };
        };
        var barWidthValB, barGapValB, barCatGapValB;
        if (isStackedB) {
          barWidthValB = cfg.barWidth ? String(cfg.barWidth) : "45%";
        } else {
          var szB = barSizingB(nB);
          barWidthValB = szB.width; barGapValB = szB.gap; barCatGapValB = szB.catGap;
        }
        var seriesB = [];
        for (var bi = 0; bi < dispB.length; bi++) {
          var colorB = (seriesColorsB[bi] && seriesColorsB[bi] !== "") ? seriesColorsB[bi] : (cfg.barColor ? String(cfg.barColor) : industrialColor(bi));
          var sB = {
            name: namesB[bi] || ("系列" + (bi + 1)),
            type: "bar",
            data: dispB[bi],
            barWidth: barWidthValB,
            label: { show: showLabelB, position: cfg.labelPosition ? String(cfg.labelPosition) : (horizontal ? "right" : "top"), color: cfg.labelColor ? String(cfg.labelColor) : (isDarkB ? "rgba(255,255,255,0.7)" : "#666"), fontSize: cfg.labelFontSize != null && cfg.labelFontSize !== "" ? toNum(cfg.labelFontSize, 11) : fB.label },
            itemStyle: {
              borderRadius: horizontal ? [0, radiusB, radiusB, 0] : [radiusB, radiusB, 0, 0],
              color: gradientB ? barGradient(colorB, colorB + "33", horizontal) : colorB,
            },
            emphasis: { itemStyle: { shadowBlur: 12, shadowColor: colorB } },
          };
          if (barGapCfgB) sB.barGap = barGapCfgB; else if (barGapValB) sB.barGap = barGapValB;
          if (barCatGapCfgB) sB.barCategoryGap = barCatGapCfgB; else if (barCatGapValB) sB.barCategoryGap = barCatGapValB;
          if (isStackedB) { sB.stack = "total"; }
          if (cfg.showBackground === true) { sB.showBackground = true; sB.backgroundStyle = { color: cfg.barBgColor ? String(cfg.barBgColor) : (isDarkB ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)") }; }
          if (isDarkB && gradientB) { sB.itemStyle.shadowColor = colorB; sB.itemStyle.shadowBlur = 6; }
          seriesB.push(sB);
          if (showBorderB) {
            var arrB = dispB[bi];
            var maxB = 0;
            for (var bj = 0; bj < arrB.length; bj++) { var nbB = toNum(arrB[bj], 0); if (nbB > maxB) maxB = nbB; }
            seriesB.push({
              name: sB.name + "框",
              type: "bar",
              barGap: "-100%",
              barWidth: borderWidthB + "px",
              data: arrB.map(function () { return maxB * 1.2; }),
              itemStyle: { color: "none", borderColor: borderColorB, borderWidth: 2, borderRadius: horizontal ? [0, radiusB + 2, radiusB + 2, 0] : [radiusB + 2, radiusB + 2, 0, 0] },
              silent: true,
              tooltip: { show: false },
            });
          }
        }
        var axisCatB = {
          type: "category", data: cats,
          axisLine: { lineStyle: { color: isDarkB ? "rgba(255,255,255,0.12)" : "#ccc" } },
          axisTick: { show: false },
          axisLabel: { color: cfg.catLabelColor ? String(cfg.catLabelColor) : (cfg.axisLabelColor ? String(cfg.axisLabelColor) : (isDarkB ? "rgba(255,255,255,0.6)" : "#666")), fontSize: fB.axisLabel },
        };
        var axisValB = {
          type: "value",
          axisLine: { show: false }, axisTick: { show: false },
          axisLabel: { color: cfg.valueLabelColor ? String(cfg.valueLabelColor) : (cfg.axisLabelColor ? String(cfg.axisLabelColor) : (isDarkB ? "rgba(255,255,255,0.4)" : "#999")), fontSize: fB.axisLabelSmall },
          splitLine: { lineStyle: { color: isDarkB ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" } },
        };
        if (cfg.axisLabelRotate != null && cfg.axisLabelRotate !== "" && toNum(cfg.axisLabelRotate, 0) !== 0) { axisCatB.axisLabel.rotate = toNum(cfg.axisLabelRotate, 0); }
        if (cfg.showSplitLine === false) { axisValB.splitLine.show = false; }
        if (cfg.yAxisMin != null && cfg.yAxisMin !== "") { axisValB.min = toNum(cfg.yAxisMin, 0); }
        if (cfg.yAxisMax != null && cfg.yAxisMax !== "") { axisValB.max = toNum(cfg.yAxisMax, 0); }
        // 轴显隐/轴名按槽位（xAxis/yAxis）施加，与 orientation 解耦（编辑区同构）
        var xAxisB = horizontal ? axisValB : axisCatB;
        var yAxisB = horizontal ? axisCatB : axisValB;
        if (cfg.showXAxis === false) { xAxisB.show = false; }
        if (cfg.xAxisName) { xAxisB.name = String(cfg.xAxisName); }
        if (cfg.showYAxis === false) { yAxisB.show = false; }
        if (cfg.yAxisName) { yAxisB.name = String(cfg.yAxisName); }
        return applyCommonOptions(cfg, {
          grid: { left: "8%", right: "5%", top: showBorderB ? "12%" : "15%", bottom: "12%", containLabel: true },
          xAxis: xAxisB,
          yAxis: yAxisB,
          series: seriesB,
        }, fB, isDarkB);
      }

      case "echart-line-stacked": {
        // 对齐编辑区 LineChartRenderer → LineChartConfigBuilder.buildNormalModeConfig：
        //  - 标题/图例/tooltip 全由 cfg 门控（showLegend/showTooltip 未配置 → 一律不渲染，
        //    编辑区正是如此 —— 旧发布端恒显图例+tooltip 就是用户报的「预览多出一堆东西」）；
        //  - init 不传主题（编辑区 LineChartRenderer 无 theme prop，echarts 默认调色板）；
        //  - seriesStyle 字段透传 echarts（areaStyle 是布尔、lineStyle/symbolSize undefined 走默认）；
        //  - 类目标签旋转：编辑区 2026-10-29 修复死代码后两端同形生效（本分支 IIFE 消费 rotate）；
        //    xAxisFormat/yAxisFormat 编辑区仍不生效，本分支同样不消费（保持一致）。
        var isDarkL = cfg.theme !== "light";
        var scL = getScale();
        // 标题二维位置解码（与编辑端 buildTitleBlock / applyCommonOptions 同源）
        var tpL = cfg.titlePosition ? String(cfg.titlePosition) : "";
        var titleVL = tpL.indexOf("bottom") === 0 ? "bottom" : "top";
        var tpSegL = tpL.split("-")[1];
        var titleHL = (tpSegL === "left" || tpSegL === "right" || tpSegL === "center") ? tpSegL : "center";
        // 数据回落：优先 line 旧键（xAxisData/seriesData/seriesNames），缺失时回落 multiSeries 编辑器写出的
        // categories/values/seriesName，使「图表数据」可视化编辑器可驱动折线图，老实例零变化。
        var xd = toArr(cfg.xAxisData);
        if (!xd.length) xd = toArr(cfg.categories);
        var sdRaw = (cfg.data != null && Array.isArray(cfg.data)) ? cfg.data : toArr(cfg.seriesData);
        if (!sdRaw.length) sdRaw = toArr(cfg.values);
        var sdL = (sdRaw.length > 0 && Array.isArray(sdRaw[0])) ? sdRaw : [sdRaw];
        var namesL = toArr(cfg.seriesNames);
        if (!namesL.length) namesL = toArr(cfg.seriesName);
${apiStateOn && type === "echart-line-stacked" ? '        // API 空态（两端同形）：编辑区 apiOverlay 时清空 seriesData/xAxisData，发布端同款压制\n        if (apiEmptyState) { xd = []; sdL = []; }\n' : ""}
        var xAxisTypeL = cfg.xAxisType || "category";
        var yAxisTypeL = cfg.yAxisType || "value";
        var showDataZoomL = !!cfg.showDataZoom;
        var axisLineL = { color: isDarkL ? "#4a5568" : "#cbd5e0", width: 1 };
        var splitLineL = { color: isDarkL ? "#2d3748" : "#e2e8f0", type: "dashed" };
        var axisLabelL = { color: isDarkL ? "#a0aec0" : "#4a5568", fontSize: Math.round(12 * scL) };
        // 逐系列配色（2026-10-29）：回退链 seriesColors[i](非空) > lineColor > 默认调色板，
        // 与编辑区 buildNormalModeConfig 的 sc/baseLine/baseArea 完全镜像；无该键 = 原行为。
        var serColsL = toArr(cfg.seriesColors).map(String);
        // 百分比堆叠（2026-10-29）：stack="percent" → 按类目归一 100（仅渲染层缩放，不改存值），
        // 出图 stack 用 "total"；与编辑区 buildNormalModeConfig isPercent/catSums 逐字符同公式。
        var stackRawL = cfg.stack != null ? String(cfg.stack) : "";
        var isPercentL = stackRawL === "percent";
        var stackOutL = isPercentL ? "total" : (stackRawL !== "" ? stackRawL : undefined);
        var dispL = sdL;
        if (isPercentL) {
          var sumsL = (sdL[0] || []).map(function (_, ci) {
            var s = 0;
            for (var kiL = 0; kiL < sdL.length; kiL++) s += toNum(sdL[kiL][ci], 0);
            return s || 1;
          });
          dispL = sdL.map(function (d) { return d.map(function (v, ci) { return (toNum(v, 0) / sumsL[ci]) * 100; }); });
        }
        var seriesL = dispL.map(function (arr, i) {
          var cL = (serColsL[i] != null && serColsL[i] !== "") ? serColsL[i] : null;
          var aBaseL = cfg.areaStyle === true ? { opacity: cfg.areaOpacity != null ? toNum(cfg.areaOpacity, 0.25) : 0.25 } : (cfg.areaStyle ? cfg.areaStyle : false);
          var areaValL = !aBaseL ? false : (cL == null ? aBaseL : Object.assign({}, (typeof aBaseL === "object" ? aBaseL : { opacity: 0.25 }), { color: cL }));
          return {
            name: namesL[i] != null ? String(namesL[i]) : "系列" + (i + 1),
            type: "line",
            data: arr,
            smooth: cfg.smooth === true,
            symbol: cfg.showSymbol === false ? "none" : (cfg.symbolType ? String(cfg.symbolType) : "circle"),
            symbolSize: cfg.symbolSize != null ? toNum(cfg.symbolSize, 6) : undefined,
            lineStyle: {
              width: cfg.lineWidth != null ? toNum(cfg.lineWidth, 2) : undefined,
              type: cfg.lineType != null ? String(cfg.lineType) : undefined,
              color: cL != null ? cL : (cfg.lineColor ? String(cfg.lineColor) : undefined),
            },
            itemStyle: cL != null ? { color: cL } : undefined,
            areaStyle: areaValL,
            stack: stackOutL,
            step: cfg.step != null ? String(cfg.step) : undefined,
            connectNulls: cfg.connectNulls === true,
            xAxisIndex: 0,
            yAxisIndex: 0,
          };
        });
        var gridL = {
          left: Math.round(30 * scL), right: Math.round(10 * scL), top: Math.round(45 * scL),
          bottom: showDataZoomL ? "22%" : Math.round(25 * scL),
          borderWidth: 1,
          borderColor: isDarkL ? "#2d3748" : "#e2e8f0",
        };
        var xAxisL = [{
          type: xAxisTypeL,
          data: xAxisTypeL === "category" ? xd : undefined,
          name: cfg.xAxisName != null ? String(cfg.xAxisName) : undefined,
          nameLocation: "middle",
          nameGap: 30,
          nameTextStyle: { color: isDarkL ? "#a0aec0" : "#4a5568", fontSize: Math.round(11 * scL) },
          boundaryGap: false,
          axisLine: { lineStyle: axisLineL },
          axisTick: { show: false },
          axisLabel: (function () { var a = Object.assign({}, axisLabelL); if (cfg.catLabelColor) { a.color = String(cfg.catLabelColor); } if (cfg.xAxisLabelRotate != null) { a.rotate = toNum(cfg.xAxisLabelRotate, 0); } return a; })(),
        }];
        var yAxisL = [{
          type: yAxisTypeL,
          data: yAxisTypeL === "category" ? (cfg.yAxisCategoryData != null ? toArr(cfg.yAxisCategoryData) : xd) : undefined,
          name: cfg.yAxisName != null ? String(cfg.yAxisName) : undefined,
          nameLocation: "middle",
          nameGap: 40,
          nameTextStyle: { color: isDarkL ? "#a0aec0" : "#4a5568", fontSize: Math.round(11 * scL) },
          min: cfg.yAxisMin != null ? toNum(cfg.yAxisMin, 0) : undefined,
          max: cfg.yAxisMax != null ? toNum(cfg.yAxisMax, 0) : undefined,
          inverse: yAxisTypeL === "category",
          axisLine: { show: yAxisTypeL === "category" },
          axisTick: { show: yAxisTypeL === "category" },
          // 数值轴标签色覆盖（2026-10-29 面板补齐，编辑区 valLabelStyle 同门控）：缺省 = 主题默认
          axisLabel: { color: cfg.valueLabelColor ? String(cfg.valueLabelColor) : (isDarkL ? "#a0aec0" : "#4a5568"), fontSize: Math.round(10 * scL) },
          // 分隔线开关（showSplitLine === false 才关，编辑区同款三段门控）
          splitLine: { show: yAxisTypeL !== "category" && cfg.showSplitLine !== false, lineStyle: splitLineL },
        }];
        // 轴显隐（2026-10-29 面板补齐）：仅显式 false 隐藏，缺省/true = 原行为
        if (cfg.showXAxis === false) { xAxisL[0].show = false; }
        if (cfg.showYAxis === false) { yAxisL[0].show = false; }
        var optL = { grid: gridL, xAxis: xAxisL, yAxis: yAxisL, series: seriesL };
        // 标题（二维位置，与编辑端 buildTitleBlock / applyCommonOptions 同源；缺省顶部居中 = 原行为）
        if (cfg.showTitle !== false && cfg.title) {
          var tObjL = { text: String(cfg.title), textStyle: { color: cfg.titleColor ? String(cfg.titleColor) : (isDarkL ? "#fff" : "#333"), fontSize: cfg.titleFontSize != null && cfg.titleFontSize !== "" ? toNum(cfg.titleFontSize, 14) : 14, fontWeight: 600 } };
          if (titleVL === "bottom") { tObjL.bottom = 8; } else { tObjL.top = 8; }
          if (titleHL === "center") { tObjL.left = "center"; }
          else if (titleHL === "right") { tObjL.right = 0; }
          else { tObjL.left = 0; }
          optL.title = tObjL;
        }
        if (cfg.showTooltip) {
          optL.tooltip = {
            trigger: cfg.tooltipTrigger ? String(cfg.tooltipTrigger) : "axis",
            backgroundColor: isDarkL ? "rgba(10,20,40,0.92)" : "rgba(255,255,255,0.95)",
            borderColor: isDarkL ? "rgba(0,193,222,0.35)" : "#e2e8f0",
            textStyle: { color: isDarkL ? "#fff" : "#333", fontSize: Math.round(12 * scL) },
          };
        }
        if (cfg.showLegend) {
          var lpL = cfg.legendPosition ? String(cfg.legendPosition) : "";
          var lvL = "top"; var lhL = "center";
          if (lpL.indexOf("bottom") === 0) { lvL = "bottom"; }
          else if (lpL === "left" || lpL === "right") { lvL = "top"; lhL = lpL; }
          var lpSegL = lpL.split("-")[1];
          if (lpSegL === "left" || lpSegL === "right" || lpSegL === "center") { lhL = lpSegL; }
          var legendL = { show: true, data: namesL, textStyle: { color: isDarkL ? "rgba(255,255,255,0.7)" : "#4a5568", fontSize: Math.round(11 * scL) } };
          if (lvL === "bottom") { legendL.bottom = 0; } else { legendL.top = 0; }
          if (lhL === "center") { legendL.left = "center"; }
          else if (lhL === "right") { legendL.right = 0; }
          else { legendL.left = 0; }
          // 与标题落同一条垂直边时，图例水平推到对侧，避免文字重叠（镜像 applyCommonOptions）
          if (cfg.showTitle !== false && cfg.title && lvL === titleVL) { delete legendL.left; legendL.right = 0; }
          optL.legend = legendL;
        }
        if (showDataZoomL) { optL.dataZoom = [{ type: cfg.dataZoomType ? String(cfg.dataZoomType) : "slider", xAxisIndex: 0 }]; }
        // 2026-10-29 诚实性修复：面板写回 showAnimation，旧代码只认 JSON 逃生舱键 animation → 开关失效。
        // 编辑区 builder 已同步认 showAnimation===false（LineChartRenderer 映射），两端一致。
        if (cfg.animation === false || cfg.showAnimation === false) { optL.animation = false; }
        // 动画时长（2026-10-29 面板补齐）：非空生效，与 useEchartOptions 同门控；缺省 = 原行为
        if (cfg.animationDuration != null && cfg.animationDuration !== "") { optL.animationDuration = toNum(cfg.animationDuration, 1000); }
        // 自定义配置（JSON 逃生舱）：与柱状图 applyCommonOptions 同源 deepMerge
        var optCustomL = toObj(cfg.option);
        if (optCustomL) deepMerge(optL, optCustomL);
        return optL;
      }

      case "echart-line-polar": {
        var sdRawP = (cfg.data != null && Array.isArray(cfg.data)) ? cfg.data : toArr(cfg.seriesData);
        var sdP = (sdRawP.length > 0 && Array.isArray(sdRawP[0])) ? sdRawP : [sdRawP];
        var namesP = toArr(cfg.seriesNames);
        var seriesP = sdP.map(function (arr, i) {
          var s = { type: "line", coordinateSystem: "polar", data: arr, name: namesP[i] != null ? String(namesP[i]) : "系列" + (i + 1) };
          if (cfg.smooth === true) s.smooth = true;
          if (cfg.areaStyle) s.areaStyle = { opacity: toNum(cfg.areaOpacity, 0.2) };
          return s;
        });
        var optP = {
          title: mkTitle(cfg.title),
          tooltip: mkTooltip("item"),
          legend: mkLegend(namesP.length > 1),
          polar: cfg.polarRadius ? { radius: toArr(cfg.polarRadius) } : {},
          angleAxis: { type: "value", axisLabel: { color: subColor, fontSize: 10 } },
          radiusAxis: { type: "category", axisLabel: { color: subColor, fontSize: 10 }, axisLine: { lineStyle: { color: splitColor } } },
          series: seriesP,
        };
        var optCustomP = toObj(cfg.option);
        if (optCustomP) deepMerge(optP, optCustomP);
        return optP;
      }

      case "echart-line-dataset": {
        var src = toArr(cfg.datasetSource);
        var tr = toArr(cfg.datasetTransform);
        var dataset = [{ source: src }];
        var seriesD = [{ type: "line", smooth: cfg.smooth === true, encode: { x: 0, y: 1 } }];
        if (tr.length) {
          var t0 = toObj(tr[0]);
          if (t0) {
            dataset.push({ transform: t0 });
            seriesD = [{ type: "line", datasetIndex: 1, smooth: cfg.smooth === true }];
          }
        }
        var optD = {
          title: mkTitle(cfg.title),
          tooltip: mkTooltip("axis"),
          legend: { show: false },
          grid: mkGrid(),
          xAxis: { type: "category", axisLabel: { color: subColor, fontSize: 11 } },
          yAxis: mkValueAxis(),
          dataset: dataset,
          series: seriesD,
        };
        var optCustomD = toObj(cfg.option);
        if (optCustomD) deepMerge(optD, optCustomD);
        return optD;
      }

      case "echart-line-sparkline": {
        var xdS = toArr(cfg.xAxisData);
        var sdRawS = (cfg.data != null && Array.isArray(cfg.data)) ? cfg.data : toArr(cfg.seriesData);
        var sdS = (sdRawS.length > 0 && Array.isArray(sdRawS[0])) ? sdRawS : [sdRawS];
        var seriesS = sdS.map(function (arr) {
          return { type: "line", data: arr, smooth: true, symbol: "none", lineStyle: { width: 1 }, areaStyle: cfg.areaStyle ? { opacity: 0.15 } : undefined };
        });
        var optS = {
          grid: { left: 0, right: 0, top: 2, bottom: 0 },
          xAxis: { type: "category", data: xdS, show: false },
          yAxis: { type: "value", show: false },
          series: seriesS.length ? seriesS : [{ type: "line", data: [], symbol: "none" }],
        };
        var optCustomS = toObj(cfg.option);
        if (optCustomS) deepMerge(optS, optCustomS);
        return optS;
      }

      case "echart-pie": {
        var dataPie = toArr(cfg.data);
        var radiusPie = cfg.radius && typeof cfg.radius === "string" ? cfg.radius : (Array.isArray(cfg.radius) ? cfg.radius : ["0%", "70%"]);
        var sPie = {
          type: "pie",
          radius: radiusPie,
          center: Array.isArray(cfg.center) ? cfg.center : ["50%", "50%"],
          roseType: (cfg.roseType === "radius" || cfg.roseType === "area") ? cfg.roseType : undefined,
          label: { show: cfg.showLabel !== false, position: cfg.labelPosition || "outside", color: textColor, fontSize: 12 },
          labelLine: { show: cfg.showLabel !== false },
          data: dataPie,
        };
        return { title: mkTitle(cfg.title), tooltip: mkTooltip("item"), legend: mkLegend(true), series: [sPie] };
      }

      case "echart-scatter": {
        return {
          title: mkTitle(cfg.title),
          tooltip: mkTooltip("item"),
          grid: mkGrid(),
          xAxis: mkValueAxis(),
          yAxis: mkValueAxis(),
          series: [{ type: "scatter", name: cfg.seriesName ? String(cfg.seriesName) : "", data: toArr(cfg.data), symbolSize: toNum(cfg.symbolSize, 10) }],
        };
      }

      case "echart-effectscatter": {
        return {
          title: mkTitle(cfg.title),
          tooltip: mkTooltip("item"),
          grid: mkGrid(),
          xAxis: mkValueAxis(),
          yAxis: mkValueAxis(),
          series: [{
            type: cfg.showEffect === false ? "scatter" : "effectScatter",
            name: cfg.seriesName ? String(cfg.seriesName) : "",
            data: toArr(cfg.data),
            symbolSize: toNum(cfg.symbolSize, 8),
            rippleEffect: cfg.showEffect === false ? undefined : { brushType: cfg.rippleBrushType || "stroke" },
          }],
        };
      }

      case "echart-radar": {
        var ind = toArr(cfg.indicator);
        var sdR = (cfg.data != null && Array.isArray(cfg.data)) ? cfg.data : toArr(cfg.seriesData);
        var dataR = sdR.map(function (d) {
          var o = (typeof d === "object" && d !== null) ? d : { value: d };
          return { value: toArr(o.value), name: o.name != null ? String(o.name) : "" };
        });
        return {
          title: mkTitle(cfg.title),
          tooltip: { trigger: "item", backgroundColor: "rgba(0,0,0,0.72)", textStyle: { color: "#fff" } },
          legend: mkLegend(dataR.length > 1),
          radar: { indicator: ind.length ? ind : [{ name: "A", max: 100 }, { name: "B", max: 100 }, { name: "C", max: 100 }], radius: "65%", axisName: { color: subColor, fontSize: 11 } },
          series: [{ type: "radar", data: dataR.length ? dataR : [{ value: [], name: "" }] }],
        };
      }

      case "echart-gauge-basic":
      case "echart-gauge-progress":
      case "echart-gauge-percent": {
        var val = toNum(cfg.value, 0);
        var min = toNum(cfg.min, 0);
        var max = toNum(cfg.max, 100);
        var isPercent = type === "echart-gauge-percent";
        var gaugeTitle = String(cfg.gaugeName || "");
        var unitS = isPercent ? "%" : String(cfg.unit || "");
        var active = getColor(0);
        return {
          title: mkTitle(cfg.title),
          series: [{
            type: "gauge",
            startAngle: toNum(cfg.startAngle, 220),
            endAngle: toNum(cfg.endAngle, -40),
            min: min,
            max: max,
            splitNumber: toNum(cfg.splitNumber, 10),
            radius: cfg.radius || "80%",
            center: Array.isArray(cfg.center) ? cfg.center : ["50%", "60%"],
            axisLine: { lineStyle: { width: toNum(cfg.progressWidth, 16), color: [[1, dark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.1)"]] } },
            progress: cfg.showProgress === false ? { show: false } : { show: true, width: toNum(cfg.progressWidth, 16), itemStyle: { color: active } },
            pointer: { show: cfg.showPointer !== false, length: "62%", width: toNum(cfg.pointerWidth, 4), itemStyle: { color: active } },
            axisTick: { show: false },
            splitLine: { show: true, length: 8, lineStyle: { color: subColor, width: 1 } },
            axisLabel: { color: subColor, fontSize: 10, distance: 16 },
            detail: { valueAnimation: true, formatter: "{value}" + unitS, color: textColor, fontSize: 22, offsetCenter: [0, "45%"] },
            title: { show: gaugeTitle !== "", offsetCenter: [0, "72%"], color: subColor, fontSize: 12 },
            data: [{ value: val, name: gaugeTitle }],
          }],
        };
      }

      case "echart-heatmap": {
        var xdH = toArr(cfg.xAxisData);
        var ydH = toArr(cfg.yAxisData);
        var dataH = toArr(cfg.data).map(function (d) {
          if (Array.isArray(d)) return d;
          if (d && typeof d === "object") return [d.x, d.y, d.value];
          return d;
        });
        return {
          title: mkTitle(cfg.title),
          tooltip: { position: "top", backgroundColor: "rgba(0,0,0,0.72)", textStyle: { color: "#fff" } },
          grid: { left: "6%", right: "5%", top: 34, bottom: 44, containLabel: true },
          xAxis: mkCatAxis(xdH),
          yAxis: mkCatAxis(ydH),
          visualMap: { min: toNum(cfg.min, 0), max: toNum(cfg.max, 100), calculable: true, orient: "horizontal", left: "center", bottom: 4, textStyle: { color: subColor, fontSize: 10 } },
          series: [{ type: "heatmap", data: dataH, label: { show: false }, emphasis: { itemStyle: { shadowBlur: 6, shadowColor: "rgba(0,0,0,0.4)" } } }],
        };
      }

      case "echart-treemap": {
        return {
          title: mkTitle(cfg.title),
          tooltip: { formatter: function (info) { return info.name + ": " + info.value; }, backgroundColor: "rgba(0,0,0,0.72)", textStyle: { color: "#fff" } },
          series: [{ type: "treemap", data: toArr(cfg.data), breadcrumb: cfg.breadcrumb === false ? { show: false } : {}, label: { color: "#fff", fontSize: 11 } }],
        };
      }

      case "echart-sunburst": {
        return {
          title: mkTitle(cfg.title),
          tooltip: { backgroundColor: "rgba(0,0,0,0.72)", textStyle: { color: "#fff" } },
          series: [{
            type: "sunburst",
            data: toArr(cfg.data),
            radius: cfg.radius ? toArr(cfg.radius) : ["15%", "75%"],
            sort: cfg.sort || "desc",
            label: { color: "#fff", fontSize: 11 },
          }],
        };
      }

      case "echart-boxplot": {
        return {
          title: mkTitle(cfg.title),
          tooltip: mkTooltip("item"),
          grid: mkGrid(),
          xAxis: mkCatAxis(toArr(cfg.categories)),
          yAxis: mkValueAxis(),
          series: [{ type: "boxplot", data: toArr(cfg.data), itemStyle: { color: getColor(0), borderColor: getColor(1) } }],
        };
      }

      case "echart-candlestick": {
        return {
          title: mkTitle(cfg.title),
          tooltip: mkTooltip("axis"),
          grid: mkGrid(),
          xAxis: mkCatAxis(toArr(cfg.xAxisData)),
          yAxis: mkValueAxis(),
          dataZoom: cfg.showDataZoom ? mkDataZoom() : undefined,
          series: [{ type: "candlestick", data: toArr(cfg.data), itemStyle: { color: "#E74C3C", color0: "#58D68D", borderColor: "#E74C3C", borderColor0: "#58D68D" } }],
        };
      }

      case "echart-funnel": {
        return {
          title: mkTitle(cfg.title),
          tooltip: mkTooltip("item"),
          legend: mkLegend(true),
          series: [{
            type: "funnel",
            data: toArr(cfg.data),
            sort: cfg.sort || "descending",
            left: cfg.funnelAlign || "center",
            width: "70%",
            label: { show: true, color: textColor, fontSize: 11 },
          }],
        };
      }

      case "echart-sankey": {
        return {
          title: mkTitle(cfg.title),
          tooltip: { trigger: "item", triggerOn: "mousemove", backgroundColor: "rgba(0,0,0,0.72)", textStyle: { color: "#fff" } },
          series: [{
            type: "sankey",
            data: toArr(cfg.nodes),
            links: toArr(cfg.links),
            orient: cfg.orient === "vertical" ? "vertical" : "horizontal",
            draggable: cfg.draggable === true,
            nodeWidth: 14,
            nodeGap: 10,
            emphasis: { focus: "adjacency" },
            lineStyle: { color: "gradient", curveness: 0.5, opacity: 0.35 },
            label: { color: textColor, fontSize: 11 },
          }],
        };
      }

      case "echart-graph": {
        return {
          title: mkTitle(cfg.title),
          tooltip: { backgroundColor: "rgba(0,0,0,0.72)", textStyle: { color: "#fff" } },
          legend: mkLegend(false),
          series: [{
            type: "graph",
            layout: cfg.layout || "force",
            data: toArr(cfg.nodes),
            links: toArr(cfg.links),
            categories: toArr(cfg.categories).length ? toArr(cfg.categories) : undefined,
            roam: cfg.roam === true,
            label: { show: true, position: "right", color: textColor, fontSize: 10 },
            force: { repulsion: 120, edgeLength: 80 },
            lineStyle: { color: "source", curveness: 0.3 },
          }],
        };
      }

      case "echart-tree": {
        return {
          title: mkTitle(cfg.title),
          tooltip: { trigger: "item", triggerOn: "mousemove", backgroundColor: "rgba(0,0,0,0.72)", textStyle: { color: "#fff" } },
          series: [{
            type: "tree",
            data: toArr(cfg.data),
            orient: cfg.orient === "horizontal" ? "LR" : "TB",
            expandAndCollapse: cfg.expandAndCollapse !== false,
            initialTreeDepth: toNum(cfg.initialTreeDepth, 2),
            edgeShape: cfg.edgeShape || "curve",
            label: { color: textColor, fontSize: 11 },
            leaves: { label: { color: textColor, fontSize: 11 } },
          }],
        };
      }

      case "echart-themeriver": {
        var dataTR = toArr(cfg.data);
        var times = [];
        for (var i = 0; i < dataTR.length; i++) { if (dataTR[i] && dataTR[i].length > 0 && times.indexOf(String(dataTR[i][0])) === -1) times.push(String(dataTR[i][0])); }
        return {
          title: mkTitle(cfg.title),
          tooltip: { trigger: "item", backgroundColor: "rgba(0,0,0,0.72)", textStyle: { color: "#fff" } },
          singleAxis: { type: "category", data: times, bottom: "4%", height: "80%", axisLabel: { color: subColor, fontSize: 10, rotate: mkAxisLabelRotate(cfg.xAxisLabelRotate) }, axisLine: { lineStyle: { color: splitColor } } },
          series: [{ type: "themeRiver", data: dataTR, label: { show: false }, lineStyle: { width: 1 }, itemStyle: { opacity: 0.8, borderWidth: 1, borderColor: dark ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.5)" } }],
        };
      }

      case "echart-parallel": {
        var dataP = toArr(cfg.data);
        var axesP = toArr(cfg.parallelAxis);
        if (!axesP.length && dataP.length && Array.isArray(dataP[0])) {
          for (var j = 0; j < (dataP[0].length || 1); j++) axesP.push({ dim: j, name: "维度" + (j + 1) });
        }
        return {
          title: mkTitle(cfg.title),
          tooltip: { backgroundColor: "rgba(0,0,0,0.72)", textStyle: { color: "#fff" } },
          parallelAxis: axesP,
          parallel: { left: "6%", right: "6%", top: 30, bottom: 12, axisLabel: { color: subColor, fontSize: 10 }, axisLine: { lineStyle: { color: splitColor } } },
          series: [{ type: "parallel", data: dataP, lineStyle: { width: 1, opacity: 0.55 }, emphasis: { lineStyle: { width: 2 } } }],
        };
      }

      case "echart-map": {
        var mapName = cfg.mapName || "china";
        return {
          title: mkTitle(cfg.title),
          tooltip: { trigger: "item", formatter: function (p) { return (p.name || "") + ": " + (p.value != null ? p.value : "-"); }, backgroundColor: "rgba(0,0,0,0.72)", textStyle: { color: "#fff" } },
          visualMap: { min: toNum(cfg.visualMapMin, 0), max: toNum(cfg.visualMapMax, 100), left: 8, bottom: 8, calculable: true, textStyle: { color: subColor, fontSize: 10 } },
          series: [{
            type: "map",
            map: mapName,
            roam: cfg.roam === true,
            data: toArr(cfg.data),
            label: { show: false },
            itemStyle: { areaColor: dark ? "rgba(78,140,255,0.4)" : "rgba(78,140,255,0.25)", borderColor: dark ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.6)", borderWidth: 0.5 },
            emphasis: { label: { show: true, color: "#fff", fontSize: 11 }, itemStyle: { areaColor: "rgba(255,183,77,0.7)" } },
          }],
        };
      }

      case "echart-lines": {
        var mapL = cfg.mapName || "china";
        var ldL = (cfg.data != null && Array.isArray(cfg.data)) ? cfg.data : toArr(cfg.linesData);
        var pdL = toArr(cfg.pointsData);
        return {
          title: mkTitle(cfg.title),
          geo: {
            map: mapL,
            roam: true,
            label: { show: false },
            itemStyle: { areaColor: dark ? "rgba(78,140,255,0.2)" : "rgba(78,140,255,0.12)", borderColor: dark ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.6)", borderWidth: 0.5 },
          },
          series: [
            { type: "lines", coordinateSystem: "geo", zlevel: 2, effect: { show: cfg.effectShow === true, period: 4, trailLength: 0.2, symbol: "arrow", symbolSize: 6 }, lineStyle: { color: "#58D68D", width: 1, opacity: 0.7, curveness: 0.3 }, data: ldL },
            { type: "effectScatter", coordinateSystem: "geo", zlevel: 3, rippleEffect: { brushType: "stroke" }, symbolSize: 5, itemStyle: { color: "#58D68D" }, data: pdL },
          ],
        };
      }

      case "echart-pictorialbar": {
        return {
          title: mkTitle(cfg.title),
          tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, backgroundColor: "rgba(0,0,0,0.72)", textStyle: { color: "#fff" } },
          grid: mkGrid(),
          xAxis: mkCatAxis(toArr(cfg.categories)),
          yAxis: { type: "value", max: cfg.max != null ? toNum(cfg.max, 100) : undefined, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: subColor, fontSize: 11 }, splitLine: { lineStyle: { color: splitColor, type: "dashed" } } },
          series: [{
            type: "pictorialBar",
            data: toArr(cfg.values),
            symbol: cfg.symbol || "rect",
            symbolSize: cfg.symbolSize ? toArr(cfg.symbolSize) : [10, 18],
            symbolRepeat: cfg.symbolRepeat ? "fixed" : undefined,
            symbolMargin: toNum(cfg.symbolMargin, 2),
            itemStyle: { color: getColor(0) },
            label: { show: false },
          }],
        };
      }

      case "echart-custom": {
        var custom = toObj(cfg.option);
        if (custom) {
          // 用户 JSON option 无法携带函数，custom series 缺 renderItem 时
          // ECharts 会抛 "series.render is required"，兜底为简单柱状渲染
          if (custom.series && custom.series.constructor === Array) {
            for (var ci = 0; ci < custom.series.length; ci++) {
              var cs = custom.series[ci];
              if (cs && cs.type === "custom" && typeof cs.renderItem !== "function") {
                cs.renderItem = function (params, api) {
                  var pos = api.coord([api.value(0), api.value(1)]);
                  var height = Math.max(params.coordSys.y, params.coordSys.y + params.coordSys.height - pos[1]);
                  return {
                    type: "rect",
                    shape: { x: pos[0] - 10, y: pos[1], width: 20, height: height },
                    style: { fill: "#00c1de" }
                  };
                };
              }
            }
          }
          return custom;
        }
        return { title: { text: "自定义图表（codegen 仅支持纯 JSON option）", left: "center", top: "middle", textStyle: { color: subColor, fontSize: 13 } }, series: [] };
      }

      default:
        return { title: { text: type + "（暂不支持）", left: "center", top: "middle", textStyle: { color: subColor, fontSize: 13 } }, series: [] };
    }
  }

  // industrial-dark 主题注册（每页一次；柱状图 init 需要，编辑区 echartsCore 同款）
  function ensureTheme() {
    if (window.__wcIndustrialTheme) return;
    window.__wcIndustrialTheme = true;
    try { echarts.registerTheme("industrial-dark", ${JSON.stringify(INDUSTRIAL_DARK_THEME_MIRROR)}); } catch (e) {}
  }

  function render() {
    if (!window.echarts) return;
${apiStateOn ? `    var apiSt = resolveChartApiState(String(cfg.dataMode == null ? "static" : cfg.dataMode), apiMode, apiLoading, apiError,
      (window.__WC_SITE_MODE || "auto") === "static", apiHasData ? apiDataRaw : null,
      (function () { var s = cfg.staticData; return typeof s === "string" ? s.trim() !== "" : Boolean(s); })());
    apiEmptyState = apiSt != null;` : ""}
    if (!chart) {
      container.innerHTML = ""; // 清掉「加载中/失败」占位（init 只发生一次，此后勿清）
      try {
        // init 主题分流（2026-10-26 两端对齐）：
        //  - 柱状图：编辑区 BarChartRenderer 传 "industrial-dark"（暗色时）→ 发布端注册同款后传同值；
        //  - 堆叠折线图：编辑区 LineChartRenderer 不传主题 → 默认调色板（旧发布端传 "dark" 主题导致配色分裂）；
        //  - 其余类型维持旧行为（内置 dark 主题），逐组件对齐时再收敛。
        var initTheme = cfg.theme === "light" ? "" : "dark";
        var initOpts = {};
        if (type === "echart-bar") {
          if (cfg.theme !== "light") { initTheme = "industrial-dark"; ensureTheme(); }
          else { initTheme = ""; }
          // 编辑区 calcDevicePixelRatio：大画布保底高分屏渲染
          var baseDpr = (typeof window.devicePixelRatio === "number" && window.devicePixelRatio) || 1;
          var rr = container.getBoundingClientRect();
          var minDimD = Math.min(rr.width, rr.height);
          if (minDimD > 4000) { baseDpr = Math.max(baseDpr, 3); }
          else if (minDimD > 2000) { baseDpr = Math.max(baseDpr, 2); }
          initOpts.devicePixelRatio = Math.min(baseDpr, 4);
        } else if (type === "echart-line-stacked") {
          initTheme = "";
        }
        chart = echarts.init(container, initTheme, initOpts);
        // 容器尺寸变化时重排：修复多视图合并预览里 display:none 视图下
        // 0 尺寸 init 的空白（切视图后 ResizeObserver 触发 resize），顺带响应画布缩放
        if (typeof ResizeObserver !== "undefined") {
          var ro = new ResizeObserver(function () { if (chart) chart.resize(); });
          ro.observe(container);
        }
      } catch (e) {
        container.innerHTML = '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:' + subColor + ';font-size:12px">图表初始化失败</div>';
        return;
      }
    }
    try {
      var opt = buildOption();
      chart.setOption(opt, true);
    } catch (e) {
      container.innerHTML = '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:' + subColor + ';font-size:12px">图表数据格式错误</div>';
    }
${apiStateOn ? '    if (apiSt) { showChartApiState(apiSt); } else { clearChartApiState(); }\n' : ""}  }

  function scheduleFetch() {
    if (!apiMode || (!apiUrl && !apiPath)) return;
    doFetch();
    if (apiInterval > 0) setInterval(doFetch, apiInterval * 1000);
    // 登录/登出后认证态变化 → 立即重取（与统一骨架 dataLoaderScript 行为一致）
    window.addEventListener("auth-state-change", function() { doFetch(); });
  }

  function start() {
    if (type === "echart-map" || type === "echart-lines") {
      var mapName = cfg.mapName || "china";
      ensureMap(mapName, function () {
        render();
        scheduleFetch();
      });
      return;
    }
    render();
    scheduleFetch();
  }

  // ── echarts 库加载：本地 asset（同步 <script> 已在组件 HTML 中）→ CDN fallback 链 ──
  // 多组件共享 window.__wcEchartsChain（页面脚本同步执行，push 全部发生在异步 finish 之前）
  function showHint(text) {
    container.innerHTML = '<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:' + subColor + ';font-size:12px">' + text + '</div>';
  }
  // ── echarts 库加载：本地 asset（defer <script> 已在组件 HTML 中）→ CDN fallback 链 ──
  // defer 场景下 runtime 先于库脚本执行，window.echarts 此刻未就绪；挂 DOMContentLoaded
  // 等待库脚本执行完再判定，避免「加载中」占位闪烁（同步场景则直接就绪 start，无退化）。
  function bootChart() {
    if (typeof window.echarts !== "undefined") { start(); return; }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", bootChart, { once: true });
      return;
    }
    var CDNS = ${cdnChainJson};
    var doneL = false;
    function finishL() {
      if (doneL) return;
      doneL = true;
      var ch = window.__wcEchartsChain || [];
      for (var i = 0; i < ch.length; i++) { try { ch[i](); } catch (e) {} }
    }
    function tryLoad(i) {
      if (typeof window.echarts !== "undefined") { finishL(); return; }
      if (i >= CDNS.length) { showHint("图表库加载失败（assets/echarts.min.js 缺失且 CDN 不可达）"); return; }
      var s = document.createElement("script");
      s.src = CDNS[i];
      s.onload = function () { setTimeout(function () { if (typeof window.echarts !== "undefined") { finishL(); } else { tryLoad(i + 1); } }, 0); };
      s.onerror = function () { tryLoad(i + 1); };
      document.head.appendChild(s);
    }
    if (window.__wcEchartsChain) {
      window.__wcEchartsChain.push(start);
      if (!window.__wcEchartsChainBooted) {
        window.__wcEchartsChainBooted = true;
        showHint("图表加载中…");
        tryLoad(0);
      }
      return;
    }
    showHint("图表加载中…");
    window.__wcEchartsChain = [start];
    window.__wcEchartsChainBooted = true;
    // 本地 asset 是 defer <script src>：DOMContentLoaded 后要么已就绪、要么 404 onerror 已标记失败。
    // 轮询探「库已就绪」或「本地标签 onerror 已标记失败」（后者 0 延迟切 CDN），兜底 1.2s。
    var polls = 0;
    var pollT = setInterval(function () {
      if (typeof window.echarts !== "undefined") { clearInterval(pollT); finishL(); return; }
      if (window.__wcEchartsLibFailed || ++polls > 24) { clearInterval(pollT); tryLoad(0); }
    }, 50);
  }
  bootChart();

  window.addEventListener("resize", function () { if (chart) chart.resize(); });
})();`;
}

/**
 * ECharts 组件 codegen — 27 个 echart-* 类型共用本函数
 */
export const echartsCodegen: ComponentCodegenFn = (component, ctx) => {
  const c = component.config;

  const uid = `ech-${Math.random().toString(36).slice(2, 9)}`;

  // echarts 库经组件 HTML 注入（每页一次）：本地 asset 优先，data-wc-echarts-lib 供
  // codegenService 检测「该场景需要写入库文件」；onerror 即时置标记，runtime 轮询
  // 探到后 0 延迟切 CDN（本地 asset 是同步标签，404 的 onerror 异步触发）
  let libScript = "";
  if (!injectedCtx.has(ctx)) {
    injectedCtx.add(ctx);
    libScript = `<script defer src="${ECHARTS_LOCAL_SRC}" data-wc-echarts-lib onerror="window.__wcEchartsLibFailed=true"></script>`;
  }

  // 数据源配置（与 useChartData / dataLoaderScript 骨架一致；authEnabled 传布尔字面量）。
  // 判据与取数字段都读**覆盖后**的配置：绑定全局数据源时这 25 个图表全族的取数由那个源接管
  // （与编辑区 useChartData 同一个 resolveBoundData）。此前只看组件自带 dataMode/address，
  // 面板上选了数据源，图表纹丝不动 —— 面板给出入口、产物不认账。
  const bound = resolveBoundData(c as Record<string, unknown>, ctx.globalDataSources);
  const eff = bound.effective;
  const isApi = bound.isApi;
  const apiUrl = isApi ? String(eff.apiUrl ?? "") : "";
  const apiPath = isApi ? String(eff.apiPath ?? "") : "";
  const apiMethod = isApi ? String(eff.apiMethod ?? "GET") : "GET";
  const apiDataPath = isApi ? String(eff.apiDataPath ?? "") : "";
  const apiHeaders = isApi ? jsonField(eff.apiHeaders) : "";
  const apiBody = isApi ? jsonField(eff.apiBody) : "";
  const authEnabled = readAuthEnabled(eff.authEnabled);
  const apiInterval = isApi ? Number(eff.apiInterval ?? 0) : 0;

  const configJson = JSON.stringify(c ?? {}).replace(/</g, "\\u003c");

  // 图表接口映射：仅当配置了数值字段路径（chartMapValues）才激活。
  // 与编辑端 useChartData 同源：把后端任意 JSON 收敛成 { categories, values, seriesName }。
  // 未配置 → chartMap 为 null → 运行时零注入、老实例字节不变。
  const chartMapValues = isApi ? String(c.chartMapValues ?? "") : "";
  const chartMap =
    chartMapValues.trim().length > 0
      ? {
          categories: String(c.chartMapCategories ?? ""),
          values: chartMapValues,
          seriesName: String(c.chartMapSeriesName ?? ""),
        }
      : null;

  const runtime = buildRuntime({
    uid,
    type: component.type,
    configJson,
    // apiMode 由编译期定死并显式下发：运行时只能看到组件自带的 cfg.dataMode，
    // 绑定全局数据源时源把模式改写了，运行时却还照读空的 → 取数骨架整段不执行。
    apiMode: isApi,
    apiUrl,
    apiPath,
    apiMethod,
    apiDataPath,
    apiHeaders,
    apiBody,
    authEnabled,
    apiInterval,
    cdnChainJson: JSON.stringify(ECHARTS_CDN_CHAIN),
    chartMap,
    // API 空态门控（2026-10-29）：与编辑区 overlay 触发同判据 —— 组件**自身** dataMode 意图 + 类型在清单。
    // （编辑区 gate 读的也是 raw cfg.dataMode；绑定源改写 dataMode 的场合两端一致地不叠加。）
    apiStateOn: String(c.dataMode ?? "") === "api" && CHART_API_STATE_TYPES.includes(component.type),
  });

  ctx.pageScripts.push(runtime);

  // 容器样式对齐编辑区 CHART_BOX_SX（所有图表渲染器统一外框：暗底 + 圆角 4px + 裁切）
  return `${libScript}<div id="${uid}" style="width:100%;height:100%;min-height:60px;background:rgba(0,0,0,0.15);border-radius:4px;overflow:hidden"></div>`;
};