import type { ComponentCodegenFn, CodegenContext } from "../types";
import { dataFetchParts } from "../dataLoader";
import { normalizeResponseMapping, type ResponseMappingItem } from "../../shared/responseMapping";
import { readAuthEnabled } from "../../editor/data/authMode";
import { resolveBoundData } from "../../editor/data/boundData";
import { APPLY_CHART_MAPPING_JS, APPLY_CHART_SHAPE_JS, collectChartMap, hasChartMapping } from "../../editor/chart/applyChartMapping";
import { CHART_API_STATE_JS, CHART_API_STATE_STYLE_JS, CHART_API_STATE_TYPES, CHART_API_DATA_KEYS } from "../../editor/chart/chartApiState";
import { SENSOR_PRESETS } from "../../editor/chart/sensorPresets";

/**
 * ECharts 系列组件 → HTML
 *
 * 覆盖 28 个 echart-* 注册类型（echart-bar / echart-line / echart-line-stacked / echart-pie / …）。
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
  apiMapping?: ResponseMappingItem[];
  apiHeaders: string;
  apiBody: string;
  authEnabled: boolean | null;
  apiInterval: number;
  /** CDN fallback 链（编译期烘入；本地 asset 缺失时按序降级） */
  cdnChainJson: string;
  /**
   * 图表接口映射（后端任意 JSON → 该图数据契约）；未配置 = null，运行时零注入、老实例字节不变。
   * 2026-10-30：键集合改为 config 里全部 chartMap* 原样带走（含 chartMapShape 与各形状角色），
   * 与编辑区 useChartData 共用 collectChartMap 一份口径 —— 键名必须与运行时读取的完全同名，
   * 此前这里自创 {categories, values, seriesName} 短名，运行时读不到 → 发布端映射后空图。
   */
  chartMap: Record<string, string> | null;
  /**
   * API 空态（2026-10-29 两端同形修复）：组件意图是接口模式（raw cfg.dataMode==="api"，与编辑区
   * resolveChartApiOverlay 同判据）且类型在编辑区已有空态的清单内。true 才注入判定/叠加层孪生 JS，
   * 其余组件（静态模式、B 批未接清单的类型）运行时零注入、产物零字节。
   */
  apiStateOn: boolean;
  /** 本类型的空态数据键（来自 CHART_API_DATA_KEYS，编译期烘入，其他类型产物零字节） */
  apiDataKeysJson: string;
}): string {
  const {
    uid, type, configJson, apiMode,
    apiUrl, apiPath, apiMethod, apiDataPath, apiMapping, apiHeaders, apiBody, authEnabled, apiInterval,
    cdnChainJson, chartMap, apiStateOn, apiDataKeysJson,
  } = opts;

  // 仅当配置了映射时才把 applyChartMapping 注入运行时（老实例 chartMap 为 null → 整段不出现，字节零变化）。
  // 同源逻辑见 src/editor/chart/applyChartMapping.ts（契约测试锁两端一致）。
  const applyingMap = chartMap != null;
  // 形状层（2026-10-30）：只有真用了非 name-value 形状，才多注入那份形状装配器；
  // 既有 12 个类目-数值图表的产物字节不变（少注入 = 少风险）。
  const mapShape = applyingMap ? String(chartMap!.chartMapShape || "name-value") : "name-value";
  const shapeRuntime = mapShape !== "name-value" ? APPLY_CHART_SHAPE_JS : "";
  const chartMapRuntime = applyingMap
    ? shapeRuntime + APPLY_CHART_MAPPING_JS + `\n  var CHART_MAP = ${JSON.stringify(chartMap)};\n`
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
    apiMapping,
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

  // 发布端空态压制语句：仅 apiStateOn 组件注入（其余类型产物零字节）。
  // 生成的是源码语句（不是字符串字面量），故注释与语句间可直接放真实换行。
  const apiEmptySuppressJs = apiStateOn
    ? "\n        // API 空态（两端同形·通用压制）：接口没数据时按 CHART_API_DATA_KEYS 把本类型数据键归零，与编辑区 useChartApiView 同口径，示例兜底值不再冒充真实数据出图。\n        if (apiEmptyState) { var ekD = " + apiDataKeysJson + "; for (var eki = 0; eki < ekD.length; eki++) { var ekv = cfg[ekD[eki]]; cfg[ekD[eki]] = (ekv instanceof Array) ? [] : (typeof ekv === \"number\" ? 0 : (typeof ekv === \"string\" ? \"\" : undefined)); } }\n"
    : "";
  return `(function () {
  var uid = ${JSON.stringify(uid)};
  var container = document.getElementById(uid);
  if (!container) return;
  var type = ${JSON.stringify(type)};
  var cfg = ${configJson};
  var apiMode = ${apiMode};
  var apiDataKeys = ${apiDataKeysJson};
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

  // 自定义系列的 renderItem 兜底（与编辑区 CustomChartRenderer.defaultRenderItem 同款）：
  // 用户 option 走 JSON 存值，不可能带函数，缺 renderItem 时 ECharts 直接抛
  // "series.render is required"，因此在 option 合并完成后统一补一段简单柱状渲染。
  function fixCustomRenderItems(series) {
    if (!series || series.constructor !== Array) return;
    for (var fi = 0; fi < series.length; fi++) {
      var fs2 = series[fi];
      if (fs2 && fs2.type === "custom" && typeof fs2.renderItem !== "function") {
        fs2.renderItem = function (params, api) {
          var pos = api.coord([api.value(0), api.value(1)]);
          var h = Math.max(params.coordSys.y, params.coordSys.y + params.coordSys.height - pos[1]);
          return { type: "rect", shape: { x: pos[0] - 10, y: pos[1], width: 20, height: h }, style: { fill: "#00c1de" } };
        };
      }
    }
  }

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
    // 与编辑区 echartsCore.chartFontSizes 逐 key 同构（少一个键发布端就会在需要时退回写死字号 → 两端分叉）
    return {
      title: scaleFont(14, s2),
      legend: scaleFont(11, s2),
      axisLabel: scaleFont(11, s2),
      axisLabelSmall: scaleFont(10, s2),
      label: scaleFont(11, s2),
      gaugeTitle: scaleFont(10, s2),
      gaugeDetail: scaleFont(14, s2),
      tooltip: scaleFont(12, s2),
      subtitle: scaleFont(10, s2),
      bigNumber: scaleFont(20, s2),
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
  // 编辑区 useEchartOptions.SENSOR_PRESETS 同源注入（源：src/editor/chart/sensorPresets.ts）
  var SENSOR_PRESETS_P = ${JSON.stringify(SENSOR_PRESETS)};
  // 编辑区 createBarGradient
  function barGradient(c1, c2, horizontal) {
    return { type: "linear", x: 0, y: 0, x2: horizontal ? 1 : 0, y2: horizontal ? 0 : 1, colorStops: [{ offset: 0, color: c1 }, { offset: 1, color: c2 }] };
  }
  // 编辑区 PieChartRenderer：逐扇区工业色板（比柱状图多两色，源改这里必须跟）+ 标签格式化预设表
  var PIE_COLORS = ["#1089E7", "#F57474", "#56D0E3", "#F8B448", "#8B78F6", "#73DDFF", "#516b91"];
  // ⚠ 下面两处 value 里的换行必须写成「反斜杠 + n」双字符转义序：TS 模板字符串会先把单反斜杠
  //   的换行转义处理成真实换行符，直接落到产物 JS 里就会把字符串截断成语法错误（2026-10-29 踩坑）。
  var PIE_LABEL_FORMATTERS_P = {
    name: "{b}",
    name_percent: "{b}: {d}%",
    name_value: "{b}: {c}",
    name_value_percent: "{b} : {c}\\n({d}%)",
    value: "{c}",
    percent: "{d}%"
  };
  // 编辑区 echartsCore.THEME_COLORS（散点图默认填充色取 [0]）
  var THEME_COLORS_SC = ["#00c1de", "#1089E7", "#56D0E3", "#F8B448", "#8B78F6", "#F57474", "#73DDFF", "#516b91", "#59c4e6", "#93b7e3"];
  // 编辑区 chartPalettes.colorAt 的运行时孪生（2026-10-30）：只读「这一项自己写的颜色」。
  // 洞 / null / "null" / "undefined" 一律算未写 —— 面板先给第 2 个系列配色就会写出稀疏数组，
  // 存进 JSON 是 [null,"#fff"]，旧实现 toArr(...).map(String) 把那个洞变成颜色字符串 "null"，
  // 非空即被当成合法颜色 → 第 1 个系列在画布与发布页双双变黑，而面板色块显示的是色板色。
  function colorOwnC(colors, i) {
    if (!Array.isArray(colors)) return "";
    var v = colors[i];
    if (v == null) return "";
    var s = String(v);
    return (s === "null" || s === "undefined") ? "" : s;
  }
  // 编辑区 chartPalettes.resolveItemColor / resolveSeriesColor 的运行时孪生（逐数据项 + 逐系列共用）：
  // 取色优先级 自己写的色 > 全局色 > 调色板循环，三条都认「空 = 未写」—— 键缺位、数组比数据短、
  // 某项写成空串，一律落下一级，绝不产出 color:""（那会让扇区/阶段变透明，属改了没勾的东西）。
  // 判据逐字对齐 TS 本体，由 echart-item-colors.test.ts C 组、echart-series-colors.test.ts 真跑比对。
  // 折线族兄弟三图（极坐标 / 数据集 / 迷你图）专用的「没有逐系列色」常量（2026-10-30）：
  // 这三张图的面板没有逐系列配色入口，所以第 ① 档（系列自己写的色）对它们不存在 ——
  // 读 cfg.seriesColors 就是「无处可写却参与取色」的暗键。用空数组显式表达「这一档永远未写」，
  // 与编辑区 lineSeriesColor() 里那句 resolveSeriesColor(undefined, …) 同判据，
  // 由 echart-series-colors.test.ts F 组 ② 逐图锁死。
  var NO_SERIES_COLORS = [];
  function resolveItemColorC(colors, i, globalC, palette) {
    var own = colorOwnC(colors, i);
    if (own) return own;
    if (globalC) return String(globalC);
    return palette[((i % palette.length) + palette.length) % palette.length];
  }
  // 编辑区 ScatterChartRenderer.scatterNumOrText：能转数字用数字（数值轴定位），否则保留原文（类目轴）
  function scatterNumText(v) {
    if (typeof v === "number") return v;
    var t = String(v == null ? "" : v).replace(/^\\s+|\\s+$/g, "");
    if (t === "") return t;
    var n = Number(t);
    return isNaN(n) ? t : n;
  }
  // 编辑区 RadarChartRenderer：Math.round(opacity*255).toString(16).padStart(2,"0")
  function alphaHex(a) { var s = Math.round(toNum(a, 0) * 255).toString(16); return s.length < 2 ? "0" + s : s; }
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
  // 单系列图形的图例项名称 —— 编辑区 useEchartOptions.ts 的 LEGEND_NAME_BY_SERIES 镜像表。
  // 两端逐键相等由 echart-legend-real.test.ts 锁死（图例文字两端不一样 = 画布一个样、发布另一个样）。
  var LEGEND_NAME_TPL_C = {
    candlestick: "K线", boxplot: "箱线", effectScatter: "涟漪点", scatter: "数据点",
    gauge: "指标值", heatmap: "热力值", lines: "航线", map: "区域数值",
    parallel: "样本", sankey: "流量", sunburst: "层级", tree: "层级", treemap: "层级",
  };
  function nameSeriesForLegendC(opt) {
    var lg = opt.legend;
    if (!lg || typeof lg !== "object" || lg instanceof Array) { return; }
    if (lg.show === false) { return; }
    if (lg.data != null) { return; }
    var ls = (opt.series instanceof Array) ? opt.series : [opt.series];
    for (var i = 0; i < ls.length; i++) {
      var s = ls[i];
      if (!s || typeof s !== "object") { continue; }
      if (s.name) { continue; }
      var nm = LEGEND_NAME_TPL_C[String(s.type)];
      if (nm) { s.name = nm; }
    }
  }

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
      opt.tooltip = { trigger: cfg2.tooltipTrigger === "axis" ? "axis" : "item", backgroundColor: isDark2 ? "rgba(20,30,50,0.9)" : "rgba(255,255,255,0.95)", borderColor: isDark2 ? "rgba(0,193,222,0.3)" : "#ddd", textStyle: { color: isDark2 ? "#fff" : "#333", fontSize: f.tooltip } };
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
      // 图例样式两项与编辑区 useEchartOptions 同判据：非空才覆盖，缺省走原本写死值（老实例产物字节零变化）。
      var legendC = { type: "scroll", textStyle: { color: cfg2.legendColor ? String(cfg2.legendColor) : (isDark2 ? "rgba(255,255,255,0.7)" : "#666"), fontSize: cfg2.legendFontSize != null && cfg2.legendFontSize !== "" ? toNum(cfg2.legendFontSize, 11) : f.label } };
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
    // 图例项补名（编辑区 useEchartOptions.nameSeriesForLegend 的孪生，2026-10-30）：
    // ECharts 图例项来自 series.name，系列无名时 legend 对象在、画面上却没有图例项 → 面板的
    // 「显示图例」在 14 张单系列图上是假控件。三条门控与编辑区逐字同：无 legend 不动 /
    // 本图已给 legend.data 不动 / 系列已有 name 不覆盖。图例关着 → 一个键都不加（老实例零变化）。
    nameSeriesForLegendC(opt);
    if (cfg2.showDataZoom === true && !opt.dataZoom) {
      var dzT2 = cfg2.dataZoomType ? String(cfg2.dataZoomType) : "slider";
      var dzKinds2 = dzT2 === "both" ? ["inside", "slider"] : [dzT2];
      opt.dataZoom = dzKinds2.map(function (t) { return { type: t, xAxisIndex: 0 }; });
    }
    if (cfg2.backgroundColor) { opt.backgroundColor = cfg2.backgroundColor; }
    if (cfg2.showAnimation === false) { opt.animation = false; }
    if (cfg2.animationDuration != null && cfg2.animationDuration !== "") { opt.animationDuration = toNum(cfg2.animationDuration, 1000); }
    var custom = toObj(cfg2.option);
    if (custom) { deepMerge(opt, custom); }
    return opt;
  }

  // 编辑区 chartAxisConfig.ts 的 applyAxisCfg 孪生实现（2026-10-29 坐标系规格基座化）：
  // 把面板「坐标系」组（轴显隐 / 轴名 / 量程 / 标签色 / 旋转 / 分隔线）施加到分支已构造好的
  // xAxis/yAxis 上。三条口径与编辑区逐字对齐：① 缺省 = 原行为（undefined/空串不动画面）；
  // ② 只改不建（轴的基础样式仍由各分支自己决定）；③ 轴是数组或缺位则整体跳过（形态不适用）。
  function axisNumOr(v, d) { if (v == null || v === "") return d; var n = parseFloat(v); return isNaN(n) ? d : n; }
  function plainAxisA(a) { return a && typeof a === "object" && !(a instanceof Array) ? a : null; }
  function labelOfA(ax) { if (!ax.axisLabel || typeof ax.axisLabel !== "object" || ax.axisLabel instanceof Array) { ax.axisLabel = {}; } return ax.axisLabel; }
  function splitLineOfA(ax) { if (!ax.splitLine || typeof ax.splitLine !== "object" || ax.splitLine instanceof Array) { ax.splitLine = {}; } return ax.splitLine; }
  function applyAxisCfg(cfg3, opt, mode) {
    var xa = plainAxisA(opt.xAxis);
    var ya = plainAxisA(opt.yAxis);
    if (!xa && !ya) return opt;
    if (xa && cfg3.showXAxis === false) { xa.show = false; }
    if (ya && cfg3.showYAxis === false) { ya.show = false; }
    if (xa && cfg3.xAxisName) { xa.name = String(cfg3.xAxisName); }
    if (ya && cfg3.yAxisName) { ya.name = String(cfg3.yAxisName); }
    if (mode === "cat-value") {
      if (ya && axisNumOr(cfg3.yAxisMin, null) != null) { ya.min = axisNumOr(cfg3.yAxisMin, 0); }
      if (ya && axisNumOr(cfg3.yAxisMax, null) != null) { ya.max = axisNumOr(cfg3.yAxisMax, 0); }
    } else if (mode === "dual-value") {
      if (xa && axisNumOr(cfg3.xAxisMin, null) != null) { xa.min = axisNumOr(cfg3.xAxisMin, 0); }
      if (xa && axisNumOr(cfg3.xAxisMax, null) != null) { xa.max = axisNumOr(cfg3.xAxisMax, 0); }
      if (ya && axisNumOr(cfg3.yAxisMin, null) != null) { ya.min = axisNumOr(cfg3.yAxisMin, 0); }
      if (ya && axisNumOr(cfg3.yAxisMax, null) != null) { ya.max = axisNumOr(cfg3.yAxisMax, 0); }
    }
    var rotA = axisNumOr(cfg3.axisLabelRotate, null);
    if (mode === "dual-value") {
      if (xa && cfg3.xAxisLabelColor) { labelOfA(xa).color = String(cfg3.xAxisLabelColor); }
      if (ya && cfg3.yAxisLabelColor) { labelOfA(ya).color = String(cfg3.yAxisLabelColor); }
      if (xa && rotA != null && rotA !== 0) { labelOfA(xa).rotate = rotA; }
    } else {
      var catCA = cfg3.catLabelColor ? String(cfg3.catLabelColor) : "";
      if (xa && catCA) { labelOfA(xa).color = catCA; }
      if (mode === "dual-cat") {
        if (ya && catCA) { labelOfA(ya).color = catCA; }
        if (ya && rotA != null && rotA !== 0) { labelOfA(ya).rotate = rotA; }
      } else {
        if (ya && cfg3.valueLabelColor) { labelOfA(ya).color = String(cfg3.valueLabelColor); }
      }
      if (xa && rotA != null && rotA !== 0) { labelOfA(xa).rotate = rotA; }
    }
    if (mode === "dual-cat") {
      if (cfg3.showSplitLine === false) { if (xa) { splitLineOfA(xa).show = false; } if (ya) { splitLineOfA(ya).show = false; } }
      else if (cfg3.showSplitLine === true) { if (xa) { splitLineOfA(xa).show = true; } if (ya) { splitLineOfA(ya).show = true; } }
    } else {
      if (mode === "dual-value" && xa && cfg3.showSplitLine === false) { splitLineOfA(xa).show = false; }
      if (ya && cfg3.showSplitLine === false) { splitLineOfA(ya).show = false; }
    }
    return opt;
  }

${chartMapRuntime}
  // 编辑区 chartLabelConfig.ts 的 applySeriesLabel 孪生实现（2026-10-30 数值标签规格基座化）：
  // 把面板「数值标签」四项（显隐 / 位置 / 颜色 / 字号，扇形形态另加文字走向，多维数据项另加标签内容）
  // 施加到分支已构造好的 series 上。三条口径与编辑区逐字对齐：① 一个键都没写 → 对 series 一个键都不加
  // （连 label 对象都不建，老实例产物字节零变化）；② 只改不建（各图自己的缺省色 / 缩放字号 / 缺省位置不动）；
  // ③ silent 装饰系列跳过（双层外框条那一类本就不该出标签）。数值判据用 parseFloat 与编辑区同判据。
  function labNumS(v) { if (v == null || v === "") return null; var n = parseFloat(v); return isNaN(n) ? null : n; }
  function labelOfS(s) { if (!s.label || typeof s.label !== "object" || s.label instanceof Array) { s.label = {}; } return s.label; }
  // 「标签内容」档位 → ECharts 模板：编辑区 chartLabelConfig.LABEL_CONTENT_TEMPLATES 的镜像表
  // （echart-label-family F 条逐键比对，两端语义不许分叉）。档位值是语义标识，不是 ECharts 语法。
  var LABEL_CONTENT_TPL_C = { name: "{b}", value: "{c}", name_value: "{b}: {c}", dim0: "{@[0]}", dim1: "{@[1]}", dimY: "{@[y]}" };
  function dimYIndexC(s) {
    var enc = s.encode;
    if (enc && typeof enc === "object" && !(enc instanceof Array)) {
      var n = parseFloat(enc.y == null ? "" : enc.y);
      if (!isNaN(n) && n >= 0) { return n; }
    }
    return 1;
  }
  // 内容档门控与编辑区 resolveLabelContent 逐字同：没写内容但开了开关 → 落第一档（= 面板下拉缺省项）；
  // 档位外不上屏；模板表没这一档 → 不动 formatter。
  function labelContentTplC(s, contents) {
    var v = cfg.labelContent ? String(cfg.labelContent) : "";
    if (v === "") { if (cfg.showLabel !== true) { return null; } v = contents[0]; }
    if (contents.indexOf(v) < 0) { return null; }
    var tpl = LABEL_CONTENT_TPL_C[v];
    if (tpl == null) { return null; }
    return tpl === "{@[y]}" ? ("{@[" + dimYIndexC(s) + "]}") : tpl;
  }
  function hasSeriesLabelCfg(withRotate, contents) {
    return cfg.showLabel === true || cfg.showLabel === false || !!cfg.labelPosition || !!cfg.labelColor || cfg.labelFontSize != null || (withRotate === true && !!cfg.labelRotate) || (contents != null && !!cfg.labelContent);
  }
  // 直接闭包读本组件的 cfg（与各分支同款写法）：面板键名因此以 cfg.<key> 的字面量出现在这里，
  // echart-family-spec C 条的「发布端真消费」源码锁才抓得住「面板加了字段但没人读」的回流。
  function applySeriesLabel(ser, positions, withRotate, contents) {
    if (!hasSeriesLabelCfg(withRotate, contents)) return ser;
    var list = (ser instanceof Array) ? ser : [ser];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s || typeof s !== "object" || s.silent === true) continue;
      var lb = labelOfS(s);
      if (cfg.showLabel === true) { lb.show = true; } else if (cfg.showLabel === false) { lb.show = false; }
      if (cfg.labelPosition) {
        var pv = String(cfg.labelPosition);
        if (!positions || positions.indexOf(pv) >= 0) { lb.position = pv; }
      }
      if (cfg.labelColor) { lb.color = String(cfg.labelColor); }
      var fsL = labNumS(cfg.labelFontSize);
      if (fsL != null) { lb.fontSize = fsL; }
      if (withRotate === true && cfg.labelRotate) { lb.rotate = String(cfg.labelRotate); }
      if (contents && contents.length) {
        var tplC = labelContentTplC(s, contents);
        if (tplC != null) { lb.formatter = tplC; }
      }
    }
    return ser;
  }
  // 编辑区 chartLinkStyleConfig.ts 的 applyLinkStyle / applyBorderStyle / applyAxisStyleColors 孪生实现
  //（2026-10-30 「连线与节点配色」规格基座化，结构型 / 层级型 / 地理型图表补齐柱状图同款视觉样式）。
  // 三条口径与编辑区逐字对齐：① 声明在案的键一个都没写 → 对目标一个键都不加（连 lineStyle / itemStyle
  // 都不建，老实例产物字节零变化）；② 只改不建默认值（各分支按主题分叉的写死色、按 scale 缩放的线宽不动）；
  // ③ modes 门控该图 ECharts 真认的取色档位，统一色 lineColor 一旦写了就覆盖档位。
  // 档位值由调用分支以 cfg.<键> 字面量传入（动态取键会绕开 family-spec C 条的源码锁）。
  function styleNumLk(v) { if (v == null || v === "") return null; var n2 = parseFloat(v); return isNaN(n2) ? null : n2; }
  function subOfLk(host, name) { var cur = host[name]; if (cur && typeof cur === "object" && !(cur instanceof Array)) { return cur; } var next = {}; host[name] = next; return next; }
  function lkOpts(o) { return o && typeof o === "object" ? o : {}; }
  function hasLinkStyleCfgLk(o) {
    if (cfg.lineColor || styleNumLk(cfg.lineWidth) != null || styleNumLk(cfg.lineOpacity) != null) { return true; }
    if (o.curveness === true && styleNumLk(cfg.lineCurveness) != null) { return true; }
    if (o.nodeColor === true && cfg.nodeColor) { return true; }
    return !!o.mode;
  }
  function applyLinkStyleCfg(ser, opts) {
    var o = lkOpts(opts);
    if (!hasLinkStyleCfgLk(o)) { return ser; }
    var listLk = (ser instanceof Array) ? ser : [ser];
    for (var iLk = 0; iLk < listLk.length; iLk++) {
      var sLk = listLk[iLk];
      if (!sLk || typeof sLk !== "object" || sLk.silent === true) { continue; }
      var modeV = o.mode ? String(o.mode) : "";
      var colorV = cfg.lineColor ? String(cfg.lineColor) : "";
      if (colorV) { subOfLk(sLk, "lineStyle").color = colorV; }
      else if (modeV && (!o.modes || o.modes.indexOf(modeV) >= 0)) { subOfLk(sLk, "lineStyle").color = modeV; }
      var wLk = styleNumLk(cfg.lineWidth); if (wLk != null) { subOfLk(sLk, "lineStyle").width = wLk; }
      var opLk = styleNumLk(cfg.lineOpacity); if (opLk != null) { subOfLk(sLk, "lineStyle").opacity = opLk; }
      if (o.curveness === true) { var cvLk = styleNumLk(cfg.lineCurveness); if (cvLk != null) { subOfLk(sLk, "lineStyle").curveness = cvLk; } }
      if (o.nodeColor === true && cfg.nodeColor) {
        var itLk = subOfLk(sLk, "itemStyle");
        itLk.color = String(cfg.nodeColor);
        if (o.nodeColorBorder === true) { itLk.borderColor = String(cfg.nodeColor); }
      }
    }
    return ser;
  }
  function applyBorderStyleCfg(ser, host) {
    if (styleNumLk(cfg.borderWidth) == null && !cfg.borderColor) { return ser; }
    var hostBd = host ? host : "itemStyle";
    var listBd = (ser instanceof Array) ? ser : [ser];
    for (var iBd = 0; iBd < listBd.length; iBd++) {
      var sBd = listBd[iBd];
      if (!sBd || typeof sBd !== "object" || sBd.silent === true) { continue; }
      var wBd = styleNumLk(cfg.borderWidth); if (wBd != null) { subOfLk(sBd, hostBd).borderWidth = wBd; }
      if (cfg.borderColor) { subOfLk(sBd, hostBd).borderColor = String(cfg.borderColor); }
    }
    return ser;
  }
  // 平行坐标专属：维度轴样式三键落在 parallelAxisDefault 上（本图没有 xAxis/yAxis，不吃 applyAxisCfg）
  function applyAxisStyleColorsCfg(def) {
    if (!def || typeof def !== "object" || def instanceof Array) { return def; }
    if (cfg.axisLineColor) { subOfLk(subOfLk(def, "axisLine"), "lineStyle").color = String(cfg.axisLineColor); }
    if (cfg.axisLabelColor) { subOfLk(def, "axisLabel").color = String(cfg.axisLabelColor); }
    if (cfg.axisNameColor) { subOfLk(subOfLk(def, "name"), "textStyle").color = String(cfg.axisNameColor); }
    return def;
  }
  // 仪表盘族「文字与刻度」运行时孪生（2026-10-30，与编辑区 chartGaugeTextConfig.applyGaugeText 逐 key 同构）：
  // 仪表盘是全家唯一文字全部写死的一组（大读数 / 名称 / 刻度数字 / 分段线），本函数把柱状图定稿的
  // 「显隐 / 位置 / 颜色 / 字号」四项搬到 gauge 的 detail / title / axisLabel 三个文字对象上。
  // 三条口径与编辑区逐字对齐：① GAUGE_TEXT_KEYS 一个都没写 → 对 series 一个键都不加（老实例产物字节零变化）；
  // ② 只改不建默认值（各端按主题分叉的写死色、按 scale 缩放的字号与距离不动）；③ 刻度数字是三档
  //（""跟随风格 / on / off），档位外的脏值不上屏。数值判据同样用 parseFloat 与编辑区同判据。
  function styleNumTx(v) { if (v == null || v === "") return null; var n3 = parseFloat(v); return isNaN(n3) ? null : n3; }
  function styleBoolTx(v) { return v === true || v === false ? v : null; }
  function subOfTx(host, name) { var cur = host[name]; if (cur && typeof cur === "object" && !(cur instanceof Array)) { return cur; } var next = {}; host[name] = next; return next; }
  function hasGaugeTextCfgTx() {
    if (styleBoolTx(cfg.showDetail) != null || cfg.detailColor || styleNumTx(cfg.detailFontSize) != null || styleNumTx(cfg.detailOffsetY) != null) { return true; }
    if (styleBoolTx(cfg.showGaugeName) != null || cfg.gaugeNameColor || styleNumTx(cfg.gaugeNameFontSize) != null || styleNumTx(cfg.gaugeNameOffsetY) != null) { return true; }
    if (cfg.scaleLabelMode || cfg.scaleLabelColor || styleNumTx(cfg.scaleLabelFontSize) != null || styleNumTx(cfg.scaleLabelOffset) != null) { return true; }
    if (styleBoolTx(cfg.showScaleLine) != null || styleBoolTx(cfg.showScaleTick) != null) { return true; }
    return false;
  }
  function applyGaugeTextCfg(ser) {
    if (!hasGaugeTextCfgTx()) { return ser; }
    var listTx = (ser instanceof Array) ? ser : [ser];
    for (var iTx = 0; iTx < listTx.length; iTx++) {
      var sTx = listTx[iTx];
      if (!sTx || typeof sTx !== "object" || sTx instanceof Array || sTx.type !== "gauge") { continue; }
      var sdTx = styleBoolTx(cfg.showDetail);
      if (sdTx != null) { subOfTx(sTx, "detail").show = sdTx; }
      if (cfg.detailColor) { subOfTx(sTx, "detail").color = String(cfg.detailColor); }
      var dfsTx = styleNumTx(cfg.detailFontSize); if (dfsTx != null) { subOfTx(sTx, "detail").fontSize = dfsTx; }
      var doyTx = styleNumTx(cfg.detailOffsetY); if (doyTx != null) { subOfTx(sTx, "detail").offsetCenter = [0, doyTx + "%"]; }
      if (styleBoolTx(cfg.showGaugeName) === false) { subOfTx(sTx, "title").show = false; }
      if (cfg.gaugeNameColor) { subOfTx(sTx, "title").color = String(cfg.gaugeNameColor); }
      var gfsTx = styleNumTx(cfg.gaugeNameFontSize); if (gfsTx != null) { subOfTx(sTx, "title").fontSize = gfsTx; }
      var goyTx = styleNumTx(cfg.gaugeNameOffsetY); if (goyTx != null) { subOfTx(sTx, "title").offsetCenter = [0, goyTx + "%"]; }
      var mdTx = cfg.scaleLabelMode ? String(cfg.scaleLabelMode) : "";
      if (mdTx === "on") { subOfTx(sTx, "axisLabel").show = true; }
      else if (mdTx === "off") { subOfTx(sTx, "axisLabel").show = false; }
      if (cfg.scaleLabelColor) { subOfTx(sTx, "axisLabel").color = String(cfg.scaleLabelColor); }
      var afsTx = styleNumTx(cfg.scaleLabelFontSize); if (afsTx != null) { subOfTx(sTx, "axisLabel").fontSize = afsTx; }
      var adxTx = styleNumTx(cfg.scaleLabelOffset); if (adxTx != null) { subOfTx(sTx, "axisLabel").distance = adxTx; }
      var slTx = styleBoolTx(cfg.showScaleLine); if (slTx != null) { subOfTx(sTx, "splitLine").show = slTx; }
      var stTx = styleBoolTx(cfg.showScaleTick); if (stTx != null) { subOfTx(sTx, "axisTick").show = stTx; }
    }
    return ser;
  }
  // 「数值标注」运行时孪生（2026-10-30，与编辑区 chartAnnotationConfig.applySeriesAnnotation 逐 key 同构）：
  // 箱线 / K 线没有原生 series.label（SSR 实测锁 echart-label-ssr C 条），读数走 markPoint。
  // 直接闭包读 cfg.<key>（与 applySeriesLabel 同款写法），family-spec C 条的「发布端真消费」源码锁才抓得住。
  // 档位 dims / defaultDim / 缺省色 / 缺省字号由各分支传入（本图数据形态只有分支知道）；
  // 实测：symbol 用 "none" 会让整个 markPoint（含 label）不渲染，只能挂 0.5px 全透明锚点把字钉住。
  function applySeriesAnnotation(ser, dims, defaultDim, defColor, defSize) {
    if (cfg.showAnnotation !== true) return ser;
    var listA = (ser instanceof Array) ? ser : [ser];
    for (var iA = 0; iA < listA.length; iA++) {
      var sA = listA[iA];
      if (!sA || typeof sA !== "object" || sA.silent === true) continue;
      var dimA = cfg.annotationDim ? String(cfg.annotationDim) : defaultDim;
      if (dims[dimA] == null) { dimA = defaultDim; }
      var idxA = dims[dimA];
      var srcA = (sA.data instanceof Array) ? sA.data : [];
      var mpA = [];
      for (var jA = 0; jA < srcA.length; jA++) {
        var itA = srcA[jA];
        var arrA = null;
        if (itA instanceof Array) { arrA = itA; }
        else if (itA && typeof itA === "object" && itA.value instanceof Array) { arrA = itA.value; }
        if (!arrA) continue;
        var vA = arrA[idxA];
        var nA = (typeof vA === "number") ? vA : labNumS(vA);
        if (nA == null || !isFinite(nA)) continue;
        mpA.push({ coord: [jA, nA], value: nA });
      }
      var posA = cfg.annotationPosition ? String(cfg.annotationPosition) : "top";
      if (["top", "bottom", "left", "right", "inside"].indexOf(posA) < 0) { posA = "top"; }
      var fsA = labNumS(cfg.annotationFontSize);
      sA.markPoint = {
        silent: true, symbol: "rect", symbolSize: 0.5,
        itemStyle: { color: "transparent", borderWidth: 0 },
        label: {
          show: true, formatter: "{c}", position: posA,
          color: cfg.annotationColor ? String(cfg.annotationColor) : defColor,
          fontSize: fsA != null ? fsA : defSize,
        },
        data: mpA,
      };
    }
    return ser;
  }

  // 数据转换去 JSON 化的运行时孪生（2026-10-30，与编辑区 chartDatasetTransform.ts 逐字段等价，
  // 同批 fixture 两端真跑比对由 echart-dataset-transform 锁钉死）。比较语义镜像 ECharts 6.1
  // dataValueHelper 的 [FILTER_COMPARISON_RULE] / [SORT_COMPARISON_RULE]：
  // eq 先严格相等、类型不同且有一侧是数值再按 numericToNumber 比；序比较双方取数、非数值沉底；
  // 稳定排序。dataset transform 注册档只有 filter/sort 两种（install.js），两档全表单化 = 整套能力。
  function numericToNumberC(v) {
    if (typeof v === "number") return v;
    if (typeof v === "string") { var tN = v.trim(); if (tN !== "" && !isNaN(Number(tN))) return Number(tN); return NaN; }
    return NaN;
  }
  var FILTER_OP_ALIAS_C = { value: "eq", "=": "eq", "!=": "ne", "<>": "ne", ">": "gt", ">=": "gte", "<": "lt", "<=": "lte", reg: "reg" };
  var FILTER_NON_OP_C = { parser: 1, and: 1, or: 1, not: 1 };
  function isPlainObjC(v) { return v != null && typeof v === "object" && !(v instanceof Array); }
  function parseFilterCfgC(cf) {
    var ks = Object.keys(cf), i, k;
    for (i = 0; i < ks.length; i++) { k = ks[i]; if (FILTER_NON_OP_C[k]) return null; }
    var dimF = cf.dimension;
    if (typeof dimF !== "string" && typeof dimF !== "number") return null;
    var opF = null, valF = null;
    for (i = 0; i < ks.length; i++) {
      k = ks[i];
      if (k === "dimension" || k === "parser") continue;
      var mp = FILTER_OP_ALIAS_C[k];
      if (!mp) return null;
      if (opF !== null) return null;
      opF = mp; valF = cf[k];
    }
    if (opF === null) return null;
    return { kind: "filter", dimension: dimF, op: opF, value: valF };
  }
  function parseSortCfgC(cs) {
    var ksS = Object.keys(cs);
    for (var iS = 0; iS < ksS.length; iS++) if (ksS[iS] !== "dimension" && ksS[iS] !== "order") return null;
    var dimS = cs.dimension, ordS = cs.order;
    if (typeof dimS !== "string" && typeof dimS !== "number") return null;
    if (ordS !== "asc" && ordS !== "desc") return null;
    return { kind: "sort", dimension: dimS, order: ordS };
  }
  // 任一步骤表单表达不了 → { pre:false }：调用点保持旧透传（tr[0] 交 ECharts），老实例零变化
  function classifyTransformsC(trC) {
    var stepsC = [];
    for (var iC = 0; iC < trC.length; iC++) {
      var itC = trC[iC];
      if (!isPlainObjC(itC) || typeof itC.type !== "string") return { pre: false, steps: [] };
      var tyC = String(itC.type).replace(/^echarts:/, "");
      if (!isPlainObjC(itC.config)) return { pre: false, steps: [] };
      var stC = tyC === "filter" ? parseFilterCfgC(itC.config) : tyC === "sort" ? parseSortCfgC(itC.config) : null;
      if (!stC) return { pre: false, steps: [] };
      stepsC.push(stC);
    }
    return { pre: true, steps: stepsC };
  }
  function splitHeaderC(srcC) {
    var fr = srcC[0];
    if (fr instanceof Array && fr.length > 0) {
      var allStr = true;
      for (var hs = 0; hs < fr.length; hs++) if (typeof fr[hs] !== "string") { allStr = false; break; }
      if (allStr) return { header: fr, rows: srcC.slice(1) };
    }
    return { header: null, rows: srcC };
  }
  function dimIndexC(dims, hd) {
    if (typeof dims === "number") { var di = Math.trunc ? Math.trunc(dims) : parseInt(dims, 10); return di >= 0 ? di : -1; }
    var ds = String(dims);
    if (!ds) return -1;
    if (hd && hd.indexOf(ds) >= 0) return hd.indexOf(ds);
    var dn = numericToNumberC(ds);
    return !isNaN(dn) && dn >= 0 ? parseInt(dn, 10) : -1;
  }
  function cellOfC(row, idx, hd) {
    if (row instanceof Array) return row[idx];
    if (isPlainObjC(row)) {
      var nm = hd ? hd[idx] : null;
      if (nm != null && Object.prototype.hasOwnProperty.call(row, nm)) return row[nm];
      return row[String(idx)];
    }
    return undefined;
  }
  function eqMatchC(lv, rv) {
    var r = lv === rv;
    if (!r) {
      var lt = typeof lv, rt = typeof rv;
      if (lt !== rt && (lt === "number" || rt === "number")) r = numericToNumberC(lv) === numericToNumberC(rv);
    }
    return r;
  }
  function orderMatchC(lv, rv, opO) {
    var rvo = numericToNumberC(rv);
    if (isNaN(rvo)) return false;
    var lvo = numericToNumberC(lv);
    if (opO === "gt") return lvo > rvo;
    if (opO === "gte") return lvo >= rvo;
    if (opO === "lt") return lvo < rvo;
    return lvo <= rvo;
  }
  function regMatchC(lv, rv) {
    var re = null;
    if (typeof rv === "string") { try { re = new RegExp(rv); } catch (e) { re = null; } }
    else if (rv instanceof RegExp) re = rv;
    if (!re) return false;
    if (typeof lv === "string") return re.test(lv);
    if (typeof lv === "number") return re.test(String(lv));
    return false;
  }
  function passFilterC(st, val) {
    if (st.op === "eq") return eqMatchC(val, st.value);
    if (st.op === "ne") return !eqMatchC(val, st.value);
    if (st.op === "gt" || st.op === "gte" || st.op === "lt" || st.op === "lte") return orderMatchC(val, st.value, st.op);
    if (st.op === "reg") return regMatchC(val, st.value);
    return true;
  }
  function sortCompareC(v0, v1, isDesc) {
    var ltR = isDesc ? 1 : -1;
    var inc = isDesc ? -Infinity : Infinity;
    var f0 = numericToNumberC(v0), f1 = numericToNumberC(v1);
    var n0 = isNaN(f0), n1 = isNaN(f1);
    if (n0) f0 = inc;
    if (n1) f1 = inc;
    if (n0 && n1) {
      var s0 = typeof v0 === "string", s1 = typeof v1 === "string";
      if (s0) f0 = s1 ? v0 : 0;
      if (s1) f1 = s0 ? v1 : 0;
    }
    if (f0 < f1) return ltR;
    if (f0 > f1) return -ltR;
    return 0;
  }
  function applyStepsC(srcA, stepsA) {
    if (!(srcA instanceof Array) || !stepsA.length) return srcA;
    var rowsA = srcA;
    for (var iA2 = 0; iA2 < stepsA.length; iA2++) {
      var stA = stepsA[iA2];
      var spA = splitHeaderC(rowsA);
      var idxA = dimIndexC(stA.dimension, spA.header);
      if (idxA < 0) continue;
      var outA = [];
      if (stA.kind === "filter") {
        for (var jA = 0; jA < spA.rows.length; jA++) {
          if (passFilterC(stA, cellOfC(spA.rows[jA], idxA, spA.header))) outA.push(spA.rows[jA]);
        }
      } else {
        var decA = [];
        for (var jS = 0; jS < spA.rows.length; jS++) decA.push({ r: spA.rows[jS], i: jS, v: cellOfC(spA.rows[jS], idxA, spA.header) });
        decA.sort(function (a, b) { var c = sortCompareC(a.v, b.v, stA.order === "desc"); return c !== 0 ? c : a.i - b.i; });
        for (var jT = 0; jT < decA.length; jT++) outA.push(decA[jT].r);
      }
      rowsA = spA.header ? [spA.header].concat(outA) : outA;
    }
    return rowsA;
  }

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
${apiEmptySuppressJs}    switch (type) {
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
        // 逐系列配色（2026-10-30）：不再 .map(String)（那会把稀疏数组的洞变成颜色字符串 "null"），
        // 取色统一走 resolveItemColorC（= 编辑区 chartPalettes.resolveSeriesColor 的运行时孪生）
        var seriesColorsB = toArr(cfg.seriesColors);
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
          var colorB = resolveItemColorC(seriesColorsB, bi, cfg.barColor ? String(cfg.barColor) : "", INDUSTRIAL_COLORS);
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

      // 基础折线图与堆叠折线图共用同一条 normal 模式分支（2026-10-30）：这条管线从头到尾只由 cfg
      // 驱动，两图的差别只在各自的注册默认值（不堆叠 / 不填面积 / 拐点可见 vs 五条面积堆叠），
      // 面板键集亦同。用 fall-through 而不是复制一份，是为了杜绝「改了一处忘了另一处」的两端异形
      // （仪表盘三型同款写法；分支归属由 __test__/codegenBranchSlice.ts 认得 fall-through）。
      case "echart-line":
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
${apiStateOn && (type === "echart-line-stacked" || type === "echart-line") ? '        // API 空态（两端同形）：编辑区 apiOverlay 时清空 seriesData/xAxisData，发布端同款压制\n        if (apiEmptyState) { xd = []; sdL = []; }\n' : ""}
        var xAxisTypeL = cfg.xAxisType || "category";
        var yAxisTypeL = cfg.yAxisType || "value";
        var showDataZoomL = !!cfg.showDataZoom;
        var axisLineL = { color: isDarkL ? "#4a5568" : "#cbd5e0", width: 1 };
        var splitLineL = { color: isDarkL ? "#2d3748" : "#e2e8f0", type: "dashed" };
        var axisLabelL = { color: isDarkL ? "#a0aec0" : "#4a5568", fontSize: Math.round(12 * scL) };
        // 逐系列配色（2026-10-30 修「面板设置的系列颜色与编辑预览对不上」）：判据 = 编辑区
        // chartPalettes.resolveSeriesColor 的运行时孪生 resolveItemColorC —— 系列自己写的色 > 全局
        // lineColor > 家族色板 THEME_COLORS_SC(= 编辑区 LINE_SERIES_PALETTE)。三点与编辑区同步：
        // ① 缺省显式写家族色板（旧实现不写颜色 → 吃 init 主题自带的默认调色板，面板无从得知）；
        // ② 全局 lineColor 一并覆盖点色/面积色/图例色（旧实现只改线色，与面板说明不符）；
        // ③ 认 null/洞 为未写（旧实现 toArr(...).map(String) 会把稀疏洞变成颜色字符串 "null" → 该系列变黑）。
        var serColsL = toArr(cfg.seriesColors);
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
          var cL = resolveItemColorC(serColsL, i, cfg.lineColor ? String(cfg.lineColor) : "", THEME_COLORS_SC);
          // lineColor 写成数组只可能来自「自定义配置」JSON 逃生舱：那种写法交给 ECharts 自己按数据项
          // 解析（编辑区 buildNormalModeConfig 的 passthrough 同判据）。旧实现 String(["red","blue"])
          // 得到 "red,blue" 这种非法色 → 发布页那条线变黑，画布却是正常分色，属两端异形。
          var pasL = Object.prototype.toString.call(cfg.lineColor) === "[object Array]";
          var aBaseL = cfg.areaStyle === true ? { opacity: cfg.areaOpacity != null ? toNum(cfg.areaOpacity, 0.25) : 0.25 } : (cfg.areaStyle ? cfg.areaStyle : false);
          var areaValL = (!aBaseL || pasL) ? false : Object.assign({}, (typeof aBaseL === "object" ? aBaseL : { opacity: 0.25 }), { color: cL });
          return {
            name: namesL[i] != null ? String(namesL[i]) : "系列" + (i + 1),
            type: "line",
            data: arr,
            smooth: cfg.smooth === true,
            symbol: cfg.showSymbol === false ? "none" : (cfg.symbolType ? String(cfg.symbolType) : "circle"),
            // 缺省 6（= 编辑区 buildNormalModeConfig 的 symbolSize ?? 6）。旧实现缺省不写 →
            // 发布端吃 ECharts 出厂 4，面板开着「显示数据点」时画布 6px、发布页 4px（真机像素比对实测）。
            symbolSize: cfg.symbolSize != null && cfg.symbolSize !== "" ? toNum(cfg.symbolSize, 6) : 6,
            lineStyle: {
              width: cfg.lineWidth != null ? toNum(cfg.lineWidth, 2) : undefined,
              type: cfg.lineType != null ? String(cfg.lineType) : undefined,
              color: pasL ? cfg.lineColor : cL,
            },
            itemStyle: pasL ? undefined : { color: cL },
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
        // 数值标签四项（2026-10-30 基座化）：折线此前想在拐点显示数值只能写 JSON；数据项是单个数值
        // → ECharts 缺省 {c} 就是该点数值，内容确定。
        applySeriesLabel(seriesL, ["top", "bottom", "left", "right", "inside"]);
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
        // 提示框门控 = 编辑区 buildTooltipBlock 同判据「显式 false 才关」（2026-10-30 像素比对补案）：
        // 旧实现真值才开，老实例（无 showTooltip 键）画布有 tooltip、发布页没有 —— 两端异形。
        if (cfg.showTooltip !== false) {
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
          // 图例样式与编辑区 LineChartConfigBuilder.buildLegendBlock 同判据：非空才覆盖缺省值。
          // type: "scroll"（= 编辑区 buildLegendBlock 同款）：系列多时图例横向滚动而不是把画布挤扁
          var legendL = { show: true, data: namesL, type: "scroll", textStyle: { color: cfg.legendColor ? String(cfg.legendColor) : (isDarkL ? "rgba(255,255,255,0.7)" : "#4a5568"), fontSize: cfg.legendFontSize != null && cfg.legendFontSize !== "" ? toNum(cfg.legendFontSize, 11) : Math.round(11 * scL) } };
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
        // 背景色（「主题与动效 → 背景色」）：本分支是柱图定稿前手写出来的通用块，一直没接这一项 ——
        // 编辑区 buildThemeMotionBlock 认它（画布会变），发布端不认（发布页不变），属「面板承诺了、
        // 发布端不动」的假控件 + 两端异形。门控与编辑区逐字同判据（truthy 才写），缺省 = 产物零变化。
        if (cfg.backgroundColor) { optL.backgroundColor = String(cfg.backgroundColor); }
        // 自定义配置（JSON 逃生舱）：与柱状图 applyCommonOptions 同源 deepMerge
        var optCustomL = toObj(cfg.option);
        if (optCustomL) deepMerge(optL, optCustomL);
        return optL;
      }

      case "echart-line-polar": {
        // 2026-10-29 按柱状图规格补齐：本分支原是 legacy 构造（mkTitle/mkTooltip/mkLegend），
        // ① 通用组（标题五项/图例两项/提示框两项/背景/动画）不走 applyCommonOptions → 面板加了
        //    这些字段也是假控件；② 面板声明的 lineWidth/lineColor/lineType/showSymbol/symbolType/
        //    symbolSize/stack 发布端一概不读，而编辑区经 LineChartConfigBuilder.buildPolarModeConfig
        //    全部生效 → 画布与发布页面画面分裂。现按编辑区逐 key 同构，缺省 = 原行为。
        var fP = chartFonts(getScale());
        var sdRawP = (cfg.data != null && Array.isArray(cfg.data)) ? cfg.data : toArr(cfg.seriesData);
        var sdP = (sdRawP.length > 0 && Array.isArray(sdRawP[0])) ? sdRawP : [sdRawP];
        var namesP = toArr(cfg.seriesNames);
        var seriesP = sdP.map(function (arr, i) {
          var s = { type: "line", coordinateSystem: "polar", data: arr, name: namesP[i] != null ? String(namesP[i]) : "系列" + (i + 1), smooth: cfg.smooth === true };
          // 逐系列显式配色（2026-10-30 家族化）：与 normal 模式（基础/堆叠折线）同一个孪生判据
          // resolveItemColorC = 编辑区 chartPalettes.resolveSeriesColor：
          // 系列自己写的色 > 全局 lineColor > 家族色板 THEME_COLORS_SC(= LINE_SERIES_PALETTE)。
          // 旧实现只在 lineColor 非空时写 lineStyle.color，缺省不写 → 画成什么色取决于 init 主题，
          // 面板/注册侧声明的那张回落表从未被执行，且数据点永远是另一套色（线是用户选的、点是色板的）。
          var pasP = Object.prototype.toString.call(cfg.lineColor) === "[object Array]";
          var cP = resolveItemColorC(NO_SERIES_COLORS, i, cfg.lineColor ? String(cfg.lineColor) : "", THEME_COLORS_SC);
          var lsP = {};
          if (cfg.lineWidth != null && cfg.lineWidth !== "") lsP.width = toNum(cfg.lineWidth, 2);
          lsP.color = pasP ? cfg.lineColor : cP;
          if (cfg.lineType) lsP.type = String(cfg.lineType);
          // 缺省字段与编辑区 buildPolarModeConfig 同判据（2026-10-30 像素比对补案）：
          // symbol ?? circle、symbolSize ?? 6、areaStyle 缺省写 false（旧实现缺省不写 → 数据点 6px/4px 分裂）。
          if (cfg.showSymbol === false) s.symbol = "none";
          else {
            s.symbol = cfg.symbolType ? String(cfg.symbolType) : "circle";
            s.symbolSize = cfg.symbolSize != null && cfg.symbolSize !== "" ? toNum(cfg.symbolSize, 6) : 6;
          }
          if (Object.keys(lsP).length) s.lineStyle = lsP;
          if (!pasP) s.itemStyle = { color: cP };
          s.areaStyle = cfg.areaStyle ? (pasP ? { opacity: toNum(cfg.areaOpacity, 0.25) } : { opacity: toNum(cfg.areaOpacity, 0.25), color: cP }) : false;
          if (cfg.stack) s.stack = String(cfg.stack);
          if (cfg.step) s.step = String(cfg.step);
          return s;
        });
        // 极坐标两轴样式对齐编辑区 buildPolarModeConfig：两轴都是 value 轴（原 radiusAxis 写成
        // category，与编辑区不同 → 同一份 [角度,数值] 数据两端刻度语义不一致）。
        var axisLineP = { lineStyle: { color: dark ? "#4a5568" : "#cbd5e0", width: 1 } };
        var splitLineP = { lineStyle: { color: dark ? "#2d3748" : "#e2e8f0", type: "dashed" } };
        var axisLabelP = { color: dark ? "#a0aec0" : "#4a5568", fontSize: Math.round(12 * getScale()) };
        // 数值标签（2026-10-30 第二批，与编辑区 LineChartRenderer 的 polar 分支同位置同函数）：
        // 数据项是 [角度,数值] → 内容档第一档 dim1（半径方向数值）= 只开开关时 ECharts 自己打的数。
        applySeriesLabel(seriesP, ["top", "bottom", "left", "right", "inside"], null, ["dim1", "dim0"]);
        return applyCommonOptions(cfg, {
          polar: { center: ["50%", "50%"], radius: (function () { var lp = toArr(cfg.polarRadius); if (cfg.polarRadius && lp.length) { return lp; } var pi2 = cfg.polarRadiusInner != null && cfg.polarRadiusInner !== ""; var po2 = cfg.polarRadiusOuter != null && cfg.polarRadiusOuter !== ""; if (pi2 || po2) { return [((pi2) ? toNum(cfg.polarRadiusInner, 0) : 0) + "%", ((po2) ? toNum(cfg.polarRadiusOuter, 75) : 75) + "%"]; } return ["0%", "75%"]; })() },
          angleAxis: { type: "value", startAngle: 0, splitLine: splitLineP, axisLine: axisLineP, axisLabel: axisLabelP },
          radiusAxis: { type: "value", splitLine: splitLineP, axisLine: axisLineP, axisLabel: axisLabelP },
          series: seriesP,
          // 图例预置（= 编辑区 buildLegendBlock 同判据同值，2026-10-30 逐叶子锁补案）
          ...(cfg.showLegend === true ? { legend: (function () {
            var lpP = cfg.legendPosition ? String(cfg.legendPosition) : "";
            var lvP = "top"; var lhP = "center";
            if (lpP.indexOf("bottom") === 0) { lvP = "bottom"; }
            else if (lpP === "left" || lpP === "right") { lvP = "top"; lhP = lpP; }
            var lpSegP = lpP.split("-")[1];
            if (lpSegP === "left" || lpSegP === "right" || lpSegP === "center") { lhP = lpSegP; }
            // data = 编辑区 convertPropsToConfig 的同款回落：seriesNames ?? seriesName（原样传，不包装）
            var lgP = { show: true, data: cfg.seriesNames != null ? cfg.seriesNames : (cfg.seriesName != null ? cfg.seriesName : undefined), type: "scroll", textStyle: { color: cfg.legendColor ? String(cfg.legendColor) : (dark ? "rgba(255,255,255,0.7)" : "#4a5568"), fontSize: cfg.legendFontSize != null && cfg.legendFontSize !== "" ? toNum(cfg.legendFontSize, 11) : Math.round(11 * getScale()) } };
            if (lvP === "bottom") { lgP.bottom = 0; } else { lgP.top = 0; }
            if (lhP === "center") { lgP.left = "center"; }
            else if (lhP === "right") { lgP.right = 0; }
            else { lgP.left = 0; }
            var tpP = cfg.titlePosition ? String(cfg.titlePosition) : "";
            if (cfg.showTitle !== false && cfg.title && lvP === (tpP.indexOf("bottom") === 0 ? "bottom" : "top")) { delete lgP.left; lgP.right = 0; }
            return lgP;
          })() } : {}),
          // 提示框预置（= 编辑区 buildTooltipBlock 同判据同值，缺省 trigger=axis 而非 item）：
          // applyCommonOptions 的 !opt.tooltip 门控让位（2026-10-30 像素比对补案）。
          ...(cfg.showTooltip !== false ? {
            tooltip: {
              trigger: cfg.tooltipTrigger ? String(cfg.tooltipTrigger) : "axis",
              backgroundColor: dark ? "rgba(10,20,40,0.92)" : "rgba(255,255,255,0.95)",
              borderColor: dark ? "rgba(0,193,222,0.35)" : "#e2e8f0",
              textStyle: { color: dark ? "#fff" : "#333", fontSize: Math.round(12 * getScale()) },
            },
          } : {}),
        }, fP, dark);
      }

      case "echart-line-dataset": {
        // 2026-10-29 按柱状图规格补齐：同 line-polar —— 通用组改走 applyCommonOptions，
        // 并消费面板已声明的 lineColor/lineType/symbol 三件套；系列推断与编辑区
        // inferSeriesFromDataset 同规则（首行全字符串=表头，其后每个数值列一条线）。
        var fD = chartFonts(getScale());
        // 数据转换去 JSON 化（2026-10-30，与编辑区 chartDatasetTransform 同一对孪生判据）：
        // 表单可表达的步骤（filter/sort 全档位）先作用到二维表，再走「无 transform」推断路径 ——
        // 旧版一配 transform 发布端就退化成单条匿名系列（画布却是按原表头推断的多条线），两端异形；
        // 预应用后多条线/过滤/排序逐行同形。含表达不了的步骤（组合条件/parser/lookup…）
        // → 维持旧 tr[0] 透传路径，老实例产物零变化。缺省（无键/空数组）= 源表原样。
        var src0 = toArr(cfg.datasetSource);
        var tr = toArr(cfg.datasetTransform);
        var dsCls = classifyTransformsC(tr);
        var src = dsCls.pre ? applyStepsC(src0, dsCls.steps) : src0;
        var datasetArr = [{ source: src }];
        var seriesD;
        var t0 = dsCls.pre ? null : (tr.length ? toObj(tr[0]) : null);
        if (t0) {
          // 进阶透传档（组合条件/parser/lookup）：维持旧 dataset[1] 透传路径，本批有意不动
          //（面板已挂「进阶写法 · 原样透传」徽章；与编辑区的系列推断差异登记在案）。
          datasetArr.push({ transform: t0 });
          seriesD = [{ type: "line", datasetIndex: 1, smooth: cfg.smooth === true }];
        } else {
          var firstRowD = src[0];
          var isHdrD = Array.isArray(firstRowD) && firstRowD.every(function (c) { return typeof c === "string"; });
          var headersD = isHdrD ? firstRowD : [];
          var rowsD = isHdrD ? src.slice(1) : src;
          var numColsD = [];
          for (var colD = 1; colD < headersD.length; colD++) {
            var allNum = rowsD.length > 0 && rowsD.every(function (row) { return typeof row[colD] === "number"; });
            if (allNum) numColsD.push(colD);
          }
          // 推断路径与编辑区 inferSeriesFromDataset 逐字段同判据（2026-10-30 像素比对补案）：
          // symbol ?? circle、symbolSize ?? 6、areaStyle 缺省写 false、面积缺省透明度 0.25（旧 0.2 是拍脑袋值）。
          seriesD = numColsD.map(function (col) {
            return {
              name: headersD[col] ? String(headersD[col]) : "系列" + col, type: "line", datasetIndex: 0,
              seriesLayoutBy: "column", encode: { x: 0, y: col }, smooth: cfg.smooth === true,
              symbol: cfg.showSymbol === false ? "none" : (cfg.symbolType ? String(cfg.symbolType) : "circle"),
              symbolSize: cfg.symbolSize != null && cfg.symbolSize !== "" ? toNum(cfg.symbolSize, 6) : 6,
              areaStyle: cfg.areaStyle ? { opacity: toNum(cfg.areaOpacity, 0.25) } : false,
              stack: cfg.stack ? String(cfg.stack) : undefined,
              step: cfg.step ? String(cfg.step) : undefined,
            };
          });
          if (!seriesD.length) seriesD = [{ type: "line", datasetIndex: 0, smooth: cfg.smooth === true, encode: { x: 0, y: 1 } }];
        }
        seriesD.forEach(function (s, i) {
          // 逐系列显式配色（2026-10-30 家族化，与编辑区 inferSeriesFromDataset / datasetSeriesOrFallback
          // 的 paintSeries 同判据）：一条线 = 一个数值列 = 色板一格；全局 lineColor 管到线/点/面积，
          // 不再只改线色留数据点吃主题色。
          var pasD = Object.prototype.toString.call(cfg.lineColor) === "[object Array]";
          var cD = resolveItemColorC(NO_SERIES_COLORS, i, cfg.lineColor ? String(cfg.lineColor) : "", THEME_COLORS_SC);
          var lsD = {};
          if (cfg.lineWidth != null && cfg.lineWidth !== "") lsD.width = toNum(cfg.lineWidth, 2);
          lsD.color = pasD ? cfg.lineColor : cD;
          if (cfg.lineType) lsD.type = String(cfg.lineType);
          if (Object.keys(lsD).length) s.lineStyle = lsD;
          if (!pasD) s.itemStyle = { color: cD };
          if (!pasD && s.areaStyle && typeof s.areaStyle === "object") s.areaStyle = Object.assign({}, s.areaStyle, { color: cD });
          // 兜底系列（一条都推不出）按「显式才写」门控 —— 编辑区 datasetSeriesOrFallback 同判据；
          // 推断路径的系列已在上面写全 symbol/symbolSize/areaStyle，这里不覆盖。
          if (s.symbol === undefined && s.symbolSize === undefined) {
            if (cfg.showSymbol === false) s.symbol = "none";
            else {
              if (cfg.symbolType) s.symbol = String(cfg.symbolType);
              if (cfg.symbolSize != null && cfg.symbolSize !== "") s.symbolSize = toNum(cfg.symbolSize, 6);
            }
            if (cfg.areaStyle) s.areaStyle = { opacity: toNum(cfg.areaOpacity, 0.25) };
          }
        });
        // 轴/网格与编辑区 dataset 分支逐键同构（2026-10-30 像素比对补案）：旧实现用 mkGrid()/mkValueAxis()
        //（百分比网格 + containLabel + rgba 标签色），画布是 30/10/45/25 像素网格 + #a0aec0 标签 +
        // #2d3748 分隔线 —— 同一份表两端网格大小、文字色、分隔线色全分裂（真机像素直方图实测）。
        var scDs = getScale();
        var axisLineDs = { color: dark ? "#4a5568" : "#cbd5e0", width: 1 };
        var optDs = {
          grid: {
            left: Math.round(30 * scDs), right: Math.round(10 * scDs), top: Math.round(45 * scDs),
            bottom: cfg.showDataZoom ? "22%" : Math.round(25 * scDs),
            borderWidth: 1, borderColor: dark ? "#2d3748" : "#e2e8f0",
          },
          xAxis: {
            type: "category", boundaryGap: false,
            axisLine: { lineStyle: axisLineDs }, axisTick: { show: false },
            axisLabel: { color: dark ? "#a0aec0" : "#4a5568", fontSize: Math.round(12 * scDs) },
          },
          yAxis: {
            type: "value",
            axisLine: { show: false }, axisTick: { show: false },
            axisLabel: { color: dark ? "#a0aec0" : "#4a5568", fontSize: Math.round(10 * scDs) },
            splitLine: { lineStyle: { color: dark ? "#2d3748" : "#e2e8f0", type: "dashed" } },
          },
          dataset: dsCls.pre || !tr.length ? { source: src } : datasetArr,
          series: seriesD,
          // 图例预置（2026-10-30 逐叶子锁补案）：与编辑区 dataset 分支新挂的 buildLegendBlock 同判据同值。
          // 透传档（t0）不预置 —— 该档两端系列推断本就有意的差异（面板挂「原样透传」徽章）。
          ...(cfg.showLegend === true && !t0 ? { legend: (function () {
            var lpD = cfg.legendPosition ? String(cfg.legendPosition) : "";
            var lvD = "top"; var lhD = "center";
            if (lpD.indexOf("bottom") === 0) { lvD = "bottom"; }
            else if (lpD === "left" || lpD === "right") { lvD = "top"; lhD = lpD; }
            var lpSegD = lpD.split("-")[1];
            if (lpSegD === "left" || lpSegD === "right" || lpSegD === "center") { lhD = lpSegD; }
            var lgD = { show: true, data: seriesD.map(function (s) { return s.name != null ? String(s.name) : ""; }), type: "scroll", textStyle: { color: cfg.legendColor ? String(cfg.legendColor) : (dark ? "rgba(255,255,255,0.7)" : "#4a5568"), fontSize: cfg.legendFontSize != null && cfg.legendFontSize !== "" ? toNum(cfg.legendFontSize, 11) : Math.round(11 * scDs) } };
            if (lvD === "bottom") { lgD.bottom = 0; } else { lgD.top = 0; }
            if (lhD === "center") { lgD.left = "center"; }
            else if (lhD === "right") { lgD.right = 0; }
            else { lgD.left = 0; }
            var tpD = cfg.titlePosition ? String(cfg.titlePosition) : "";
            if (cfg.showTitle !== false && cfg.title && lvD === (tpD.indexOf("bottom") === 0 ? "bottom" : "top")) { delete lgD.left; lgD.right = 0; }
            return lgD;
          })() } : {}),
          // 提示框预置（= 编辑区 buildTooltipBlock 同判据同值）：applyCommonOptions 见 opt.tooltip 让位。
          ...(cfg.showTooltip !== false ? {
            tooltip: {
              trigger: cfg.tooltipTrigger ? String(cfg.tooltipTrigger) : "axis",
              backgroundColor: dark ? "rgba(10,20,40,0.92)" : "rgba(255,255,255,0.95)",
              borderColor: dark ? "rgba(0,193,222,0.35)" : "#e2e8f0",
              textStyle: { color: dark ? "#fff" : "#333", fontSize: Math.round(12 * scDs) },
            },
          } : {}),
        };
        applyAxisCfg(cfg, optDs, "cat-value");
        // 数值标签（2026-10-30 第二批，与编辑区 LineChartRenderer 的 dataset 分支同位置同函数）：
        // 一行多列 → 内容档 dimY「本列数值」按各系列自己的 encode.y 逐系列解析列号（与编辑区同规则），
        // 进阶 transform 那档没有 encode → 按 ECharts 缺省的第 1 维回落，两端同判据。
        applySeriesLabel(seriesD, ["top", "bottom", "left", "right", "inside"], null, ["dimY", "name"]);
        return applyCommonOptions(cfg, optDs, fD, dark);
      }

      case "echart-line-sparkline": {
        // 2026-10-29 按柱状图规格补齐：本分支此前只写死「一个 grid」，面板的「多图布局
        // sparklineGrids」发布端零引用 → 编辑区是 2×2 迷你图矩阵，发布出去只剩一张图。
        // 现与编辑区 buildSparklineModeConfig 同构：grid/xAxis/yAxis 按布局数组展开，
        // 第 i 条系列绑第 i 个子图；通用组（标题/图例/提示/背景/动画）走 applyCommonOptions。
        var fS = chartFonts(getScale());
        var xdS = toArr(cfg.xAxisData);
        var sdRawS = (cfg.data != null && Array.isArray(cfg.data)) ? cfg.data : toArr(cfg.seriesData);
        var sdS = (sdRawS.length > 0 && Array.isArray(sdRawS[0])) ? sdRawS : [sdRawS];
        var namesS = toArr(cfg.seriesNames);
        var gridsS = toArr(cfg.sparklineGrids);
        if (!gridsS.length) gridsS = [{ left: 0, top: 2, right: 0 }];
        var seriesS = sdS.map(function (arr, i) {
          var s = {
            type: "line", data: arr, name: namesS[i] != null ? String(namesS[i]) : "系列" + (i + 1),
            smooth: cfg.smooth === true, symbol: "none", xAxisIndex: i, yAxisIndex: i,
          };
          // 逐系列显式配色（2026-10-30 家族化）：一个子图 = 一条系列 = 色板一格（编辑区
          // buildSparklineModeConfig 的 paintSeries 同判据）。本图 symbol 恒 none ⇒ 两端都不写
          // itemStyle：写了一辈子画不出东西，属于面板/产物里的死键。
          var pasS = Object.prototype.toString.call(cfg.lineColor) === "[object Array]";
          var cS = resolveItemColorC(NO_SERIES_COLORS, i, cfg.lineColor ? String(cfg.lineColor) : "", THEME_COLORS_SC);
          var lsS = {};
          if (cfg.lineWidth != null && cfg.lineWidth !== "") lsS.width = toNum(cfg.lineWidth, 1);
          lsS.color = pasS ? cfg.lineColor : cS;
          if (cfg.lineType) lsS.type = String(cfg.lineType);
          if (Object.keys(lsS).length) s.lineStyle = lsS;
          // 缺省写 false（= 编辑区 areaStyle ?? false）；面积缺省透明度 0.25 与全族一致（旧 0.15 拍脑袋值）
          s.areaStyle = cfg.areaStyle ? (pasS ? { opacity: toNum(cfg.areaOpacity, 0.25) } : { opacity: toNum(cfg.areaOpacity, 0.25), color: cS }) : false;
          return s;
        });
        if (!seriesS.length) seriesS = [{ type: "line", data: [], symbol: "none", xAxisIndex: 0, yAxisIndex: 0 }];
        // 子图数 = max(布局数, 系列数)：系列多于布局时补空图，系列少于布局时空图照留（矩阵不缺位）
        var axisCountS = Math.max(gridsS.length, seriesS.length);
        var gridArrS = [];
        for (var gS = 0; gS < axisCountS; gS++) {
          var g0 = gridsS[gS] || gridsS[gridsS.length - 1];
          // right 不写：编辑区 buildSparklineModeConfig 只落 left/top/width/height（写了 0 与缺省虽同观感，
          // 但键集不同 → 逐字段比对会掩盖真实漂移；2026-10-30 像素比对补案）
          gridArrS.push({
            left: g0.left != null ? g0.left : 0, top: g0.top != null ? g0.top : 2,
            width: g0.width, height: g0.height,
            borderWidth: 0, containLabel: false,
          });
        }
        var xAxisArrS = []; var yAxisArrS = [];
        for (var aS = 0; aS < axisCountS; aS++) {
          xAxisArrS.push({ type: "category", show: false, data: xdS });
          yAxisArrS.push({ type: "value", show: false });
        }
        seriesS.forEach(function (s) { if (s.xAxisIndex >= axisCountS) { s.xAxisIndex = axisCountS - 1; s.yAxisIndex = axisCountS - 1; } });
        return applyCommonOptions(cfg, {
          grid: gridArrS,
          xAxis: xAxisArrS,
          yAxis: yAxisArrS,
          series: seriesS,
          // 图例预置（= 编辑区 buildLegendBlock 同判据同值，2026-10-30 逐叶子锁补案）
          ...(cfg.showLegend === true ? { legend: (function () {
            var lpS = cfg.legendPosition ? String(cfg.legendPosition) : "";
            var lvS = "top"; var lhS = "center";
            if (lpS.indexOf("bottom") === 0) { lvS = "bottom"; }
            else if (lpS === "left" || lpS === "right") { lvS = "top"; lhS = lpS; }
            var lpSegS = lpS.split("-")[1];
            if (lpSegS === "left" || lpSegS === "right" || lpSegS === "center") { lhS = lpSegS; }
            var lgS = { show: true, data: cfg.seriesNames != null ? cfg.seriesNames : (cfg.seriesName != null ? cfg.seriesName : undefined), type: "scroll", textStyle: { color: cfg.legendColor ? String(cfg.legendColor) : (dark ? "rgba(255,255,255,0.7)" : "#4a5568"), fontSize: cfg.legendFontSize != null && cfg.legendFontSize !== "" ? toNum(cfg.legendFontSize, 11) : Math.round(11 * getScale()) } };
            if (lvS === "bottom") { lgS.bottom = 0; } else { lgS.top = 0; }
            if (lhS === "center") { lgS.left = "center"; }
            else if (lhS === "right") { lgS.right = 0; }
            else { lgS.left = 0; }
            var tpS = cfg.titlePosition ? String(cfg.titlePosition) : "";
            if (cfg.showTitle !== false && cfg.title && lvS === (tpS.indexOf("bottom") === 0 ? "bottom" : "top")) { delete lgS.left; lgS.right = 0; }
            return lgS;
          })() } : {}),
          // 提示框预置（= 编辑区 buildTooltipBlock 同判据同值）：applyCommonOptions 让位
          ...(cfg.showTooltip !== false ? {
            tooltip: {
              trigger: cfg.tooltipTrigger ? String(cfg.tooltipTrigger) : "axis",
              backgroundColor: dark ? "rgba(10,20,40,0.92)" : "rgba(255,255,255,0.95)",
              borderColor: dark ? "rgba(0,193,222,0.35)" : "#e2e8f0",
              textStyle: { color: dark ? "#fff" : "#333", fontSize: Math.round(12 * getScale()) },
            },
          } : {}),
        }, fS, dark);
      }

      case "echart-pie": {
        // 2026-10-29 按柱状图规格全量化：与编辑区 PieChartRenderer 逐 key 同构。
        // 全部新键「缺省 = 原行为」门控（老实例仍带 radius/center/data 旧键 → 旧键优先，产物不变）。
        var isDarkP = cfg.theme !== "light";
        var scP = getScale();
        var fP = chartFonts(scP);
        var catsP = toArr(cfg.categories);
        var valsP = toArr(cfg.values);
        var legacyP = Array.isArray(cfg.data) ? cfg.data : null;
        var dataP = [];
        if (catsP.length > 0) {
          for (var pi = 0; pi < catsP.length; pi++) dataP.push({ name: String(catsP[pi] == null ? "" : catsP[pi]), value: toNum(valsP[pi], 0) });
        } else if (legacyP && legacyP.length > 0) {
          dataP = legacyP;
        } else if (cfg.data == null) {
          dataP = [{ name: "A", value: 1048 }, { name: "B", value: 735 }, { name: "C", value: 580 }, { name: "D", value: 484 }, { name: "E", value: 300 }];
        }
${apiStateOn && type === "echart-pie" ? '        // API 空态（两端同形）：编辑区 showApiEmpty 强制清空扇区数据，发布端同款压制\n        if (apiEmptyState) { dataP = []; }\n' : ""}        var roseP = (cfg.roseType === "radius" || cfg.roseType === "area") ? cfg.roseType : false;
        // 半径/圆心：历史 JSON 键优先，其次拆分键，最后原兜底
        var radiusP;
        if (cfg.radius != null) { radiusP = (typeof cfg.radius === "string" || Array.isArray(cfg.radius)) ? cfg.radius : ["0%", "70%"]; }
        else if ((cfg.radiusInner != null && cfg.radiusInner !== "") || (cfg.radiusOuter != null && cfg.radiusOuter !== "")) { radiusP = [(cfg.radiusInner != null && cfg.radiusInner !== "" ? toNum(cfg.radiusInner, 0) : 0) + "%", (cfg.radiusOuter != null && cfg.radiusOuter !== "" ? toNum(cfg.radiusOuter, 70) : 70) + "%"]; }
        else { radiusP = roseP ? ["20%", "65%"] : ["0%", "55%"]; }
        var centerP;
        if (cfg.center != null) { centerP = Array.isArray(cfg.center) ? cfg.center : ["50%", "50%"]; }
        else if ((cfg.centerX != null && cfg.centerX !== "") || (cfg.centerY != null && cfg.centerY !== "")) { centerP = [(cfg.centerX != null && cfg.centerX !== "" ? toNum(cfg.centerX, 50) : 50) + "%", (cfg.centerY != null && cfg.centerY !== "" ? toNum(cfg.centerY, 50) : 50) + "%"]; }
        else { centerP = ["50%", "60%"]; }
        var industrialP = cfg.pieStyle === "industrial";
        // 阴影：显式 shadowBlur 才接管，否则保留原「暗 10 / 亮 4」写死值
        var shadowP = (cfg.shadowBlur != null && cfg.shadowBlur !== "")
          ? { shadowColor: cfg.shadowColor ? String(cfg.shadowColor) : (isDarkP ? "rgba(0,193,222,0.2)" : "rgba(0,0,0,0.1)"), shadowBlur: toNum(cfg.shadowBlur, 0) }
          : (isDarkP ? { shadowColor: "rgba(0,193,222,0.2)", shadowBlur: 10 } : { shadowColor: "rgba(0,0,0,0.1)", shadowBlur: 4 });
        var showLabelP = cfg.showLabel !== false;
        var fmtP = PIE_LABEL_FORMATTERS_P[cfg.labelFormatter ? String(cfg.labelFormatter) : ""];
        // 兜底 formatter 与编辑区 PieChartRenderer 逐字同（\\n = 产物里的转义序，非真换行）
        if (fmtP == null) { fmtP = industrialP ? "{b} : {c}\\n({d}%)" : (roseP ? "{b}: {d}%" : "{b}\\n{d}%"); }
        var pieColorP = cfg.pieColor ? String(cfg.pieColor) : "";
        var sP = {
          type: "pie",
          radius: industrialP ? "55%" : radiusP,
          center: industrialP ? ["50%", "60%"] : centerP,
          roseType: roseP || undefined,
          selectedMode: industrialP ? "single" : (cfg.selectedMode === true ? "single" : undefined),
          label: { show: showLabelP, position: cfg.labelPosition ? String(cfg.labelPosition) : "outside", color: cfg.labelColor ? String(cfg.labelColor) : (isDarkP ? "rgba(255,255,255,0.8)" : "#333"), fontSize: cfg.labelFontSize != null && cfg.labelFontSize !== "" ? toNum(cfg.labelFontSize, 11) : fP.label, formatter: fmtP },
          labelLine: {
            show: cfg.showLabelLine != null ? cfg.showLabelLine === true : showLabelP,
            length: cfg.labelLineLength != null ? toNum(cfg.labelLineLength, 12) : Math.max(8, Math.round(12 * scP)),
            length2: cfg.labelLineLength2 != null ? toNum(cfg.labelLineLength2, 16) : Math.max(10, Math.round(16 * scP)),
            lineStyle: { color: cfg.labelLineColor ? String(cfg.labelLineColor) : (isDarkP ? "rgba(255,255,255,0.2)" : "#ccc"), width: 1 },
          },
          emphasis: { label: { show: true, fontSize: Math.max(10, Math.round(14 * scP)), fontWeight: "bold" }, itemStyle: { shadowBlur: 20, shadowColor: "rgba(0,193,222,0.4)" }, scaleSize: 8 },
          animationType: "scale",
          animationEasing: "elasticOut",
          data: dataP.map(function (d, i) {
            var o = (d && typeof d === "object") ? d : { name: String(d == null ? "" : d), value: toNum(d, 0) };
            return Object.assign({}, o, { itemStyle: { color: resolveItemColorC(cfg.itemColors, i, pieColorP, PIE_COLORS) } });
          }),
        };
        sP.itemStyle = Object.assign({
          borderRadius: toNum(cfg.borderRadius, 6),
          borderColor: cfg.borderColor ? String(cfg.borderColor) : (isDarkP ? "rgba(0,0,0,0.4)" : "#fff"),
          borderWidth: toNum(cfg.borderWidth, 2),
        }, shadowP);
        if (cfg.selectedOffset != null) { sP.selectedOffset = toNum(cfg.selectedOffset, 8); }
        if (cfg.startAngle != null) { sP.startAngle = toNum(cfg.startAngle, 90); }
        if (cfg.minAngle != null) { sP.minAngle = toNum(cfg.minAngle, 0); }
        if (cfg.padAngle != null) { sP.padAngle = toNum(cfg.padAngle, 0); }
        // 图例（饼图缺省底部居中，本分支自带，不走 applyCommonOptions 的缺省顶部居中）
        var lpP = cfg.legendPosition ? String(cfg.legendPosition) : "";
        // 与编辑区 resolveLegendPos 同解码：认 top-center 这类带段后缀的值，缺省底部居中
        var legendVP = lpP.indexOf("bottom") === 0 ? "bottom" : (lpP.indexOf("top") === 0 ? "top" : "bottom");
        var lpSegP = lpP.split("-")[1];
        var legendHP = (lpSegP === "left" || lpSegP === "right" || lpSegP === "center") ? lpSegP : ((lpP === "left" || lpP === "right") ? lpP : "center");
        var legendP = {
          show: cfg.showLegend !== false, type: "scroll",
          textStyle: { color: cfg.legendColor ? String(cfg.legendColor) : (isDarkP ? "rgba(255,255,255,0.7)" : "#666"), fontSize: cfg.legendFontSize != null && cfg.legendFontSize !== "" ? toNum(cfg.legendFontSize, 11) : fP.legend },
          itemWidth: Math.max(8, Math.round(10 * scP)),
          itemHeight: Math.max(8, Math.round(10 * scP)),
          itemGap: Math.max(6, Math.round(12 * scP)),
        };
        if (legendVP === "bottom") { legendP.bottom = 0; } else { legendP.top = 0; }
        if (legendHP === "center") { legendP.left = "center"; }
        else if (legendHP === "right") { legendP.right = 0; }
        else { legendP.left = 0; }
        // 与标题同边 → 图例推到对侧，避免文字重叠（与通用层同口径）
        if (cfg.showTitle !== false && cfg.title && legendVP === (String(cfg.titlePosition || "").indexOf("bottom") === 0 ? "bottom" : "top")) { delete legendP.left; legendP.right = 0; }
        return applyCommonOptions(cfg, { legend: legendP, series: [sP] }, fP, isDarkP);
      }

      case "echart-scatter": {
        // 2026-10-29 按柱状图规格全量化：与编辑区 ScatterChartRenderer 逐 key 同构。
        // 数据优先级：categories+values（可视化编辑 / 接口映射）> 历史 data > 内置示例。
        var isDarkSc = cfg.theme !== "light";
        var scSc = getScale();
        var fSc = chartFonts(scSc);
        var catsSc = toArr(cfg.categories);
        var valsSc = toArr(cfg.values);
        var dataSc = [];
        if (catsSc.length > 0) {
          for (var sci = 0; sci < catsSc.length; sci++) dataSc.push([scatterNumText(catsSc[sci]), scatterNumText(valsSc[sci])]);
        } else if (Array.isArray(cfg.data)) {
          dataSc = cfg.data;
        } else {
          dataSc = [[10, 8.04], [8, 6.95], [13, 7.58], [9, 8.81], [11, 8.33], [14, 9.96], [6, 7.24], [4, 4.26], [12, 10.84], [7, 4.82]];
        }
${apiStateOn && type === "echart-scatter" ? '        // API 空态（两端同形）：编辑区 showApiEmpty 强制清空散点，发布端同款压制\n        if (apiEmptyState) { dataSc = []; }\n' : ""}        var xAxisTypeSc = cfg.xAxisType ? String(cfg.xAxisType) : "value";
        var yAxisTypeSc = cfg.yAxisType ? String(cfg.yAxisType) : "value";
        var catDataSc = Array.isArray(cfg.xAxisData) ? cfg.xAxisData : undefined;
        var rotateSc = (cfg.axisLabelRotate != null && cfg.axisLabelRotate !== "" && toNum(cfg.axisLabelRotate, 0) !== 0) ? toNum(cfg.axisLabelRotate, 0) : undefined;
        var splitSc = {};
        if (cfg.showSplitLine === false) { splitSc.show = false; }
        splitSc.lineStyle = { color: isDarkSc ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" };
        var xAxisSc = {
          type: xAxisTypeSc,
          axisLine: { lineStyle: { color: isDarkSc ? "rgba(255,255,255,0.12)" : "#ccc" } },
          axisTick: { show: false },
          axisLabel: { color: cfg.xAxisLabelColor ? String(cfg.xAxisLabelColor) : (isDarkSc ? "rgba(255,255,255,0.5)" : "#666"), fontSize: fSc.axisLabel },
          splitLine: splitSc,
        };
        if (xAxisTypeSc === "category" && catDataSc) { xAxisSc.data = catDataSc; }
        if (cfg.xAxisName) { xAxisSc.name = String(cfg.xAxisName); }
        if (rotateSc != null) { xAxisSc.axisLabel.rotate = rotateSc; }
        if (cfg.xAxisMin != null && cfg.xAxisMin !== "") { xAxisSc.min = toNum(cfg.xAxisMin, 0); }
        if (cfg.xAxisMax != null && cfg.xAxisMax !== "") { xAxisSc.max = toNum(cfg.xAxisMax, 0); }
        if (cfg.showXAxis === false) { xAxisSc.show = false; }
        var yAxisSc = {
          type: yAxisTypeSc,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: cfg.yAxisLabelColor ? String(cfg.yAxisLabelColor) : (isDarkSc ? "rgba(255,255,255,0.4)" : "#999"), fontSize: fSc.axisLabelSmall },
          splitLine: splitSc,
        };
        if (yAxisTypeSc === "category" && catDataSc) { yAxisSc.data = catDataSc; }
        if (cfg.yAxisName) { yAxisSc.name = String(cfg.yAxisName); }
        if (rotateSc != null) { yAxisSc.axisLabel.rotate = rotateSc; }
        if (cfg.yAxisMin != null && cfg.yAxisMin !== "") { yAxisSc.min = toNum(cfg.yAxisMin, 0); }
        if (cfg.yAxisMax != null && cfg.yAxisMax !== "") { yAxisSc.max = toNum(cfg.yAxisMax, 0); }
        if (cfg.showYAxis === false) { yAxisSc.show = false; }
        var fillColorSc = cfg.itemColor ? String(cfg.itemColor) : THEME_COLORS_SC[0];
        var sSc = {
          name: cfg.seriesName ? String(cfg.seriesName) : "散点",
          type: "scatter",
          symbol: cfg.symbolType ? String(cfg.symbolType) : "circle",
          symbolSize: cfg.sizeFromValue === true
            ? (function (val) { return Math.max(1, (toNum(val && val[2], 0) * (cfg.bubbleFactor != null && cfg.bubbleFactor !== "" ? toNum(cfg.bubbleFactor, 1) : 1))); })
            : Math.max(4, Math.round(toNum(cfg.symbolSize, 10) * scSc)),
          data: dataSc,
          itemStyle: { color: fillColorSc },
          emphasis: { itemStyle: { shadowBlur: 16, shadowColor: fillColorSc, borderColor: "#fff", borderWidth: 2 }, scale: 1.5 },
        };
        if (cfg.itemOpacity != null && cfg.itemOpacity !== "") { sSc.itemStyle.opacity = toNum(cfg.itemOpacity, 1); }
        if (cfg.itemBorderWidth != null && cfg.itemBorderWidth !== "") { sSc.itemStyle.borderWidth = toNum(cfg.itemBorderWidth, 0); }
        if (cfg.itemBorderColor) { sSc.itemStyle.borderColor = String(cfg.itemBorderColor); }
        if (isDarkSc) { sSc.itemStyle.shadowColor = fillColorSc; sSc.itemStyle.shadowBlur = 8; }
        // 数值标签（2026-10-30 按柱状图规格接入，与编辑区 ScatterChartRenderer 同位置同函数）：
        // 数据项是 [x,y] 两元组 → 带「标签内容」档，第一档 dim1（纵坐标数值）= 只开开关时 ECharts
        // 自己打出来的那个数（SSR 实测）→ 面板下拉缺省项与画面同口径。
        applySeriesLabel([sSc], ["top", "bottom", "left", "right", "inside"], null, ["dim1", "dim0"]);
        return applyCommonOptions(cfg, {
          grid: { left: "8%", right: "5%", top: "15%", bottom: "12%", containLabel: true },
          xAxis: xAxisSc,
          yAxis: yAxisSc,
          series: [sSc],
        }, fSc, isDarkSc);
      }

      // 2026-10-29 修复「重复 case 吞分支」：此处曾有一份旧式构造（走 mk* 系列小工具，
      // 只认 symbolSize / showEffect / rippleBrushType 三项）。同一个 switch 里本类型的 case
      // 出现两次时 JS 只认第一个 → 下面那份与编辑区 EffectScatterChartRenderer 逐 key 同构的
      // parity 分支永远不可达，面板上的点形状 / 点颜色 / 涟漪倍数 / 涟漪周期 / 点名称
      // 以及通用组（标题·图例·提示·动画）在发布端全部改不动，画布预览与发布页面画面分裂。
      // 旧式那份已删，parity 分支为唯一实现。回归锁见 echart-pie-scatter-radar.test.ts。
      case "echart-radar": {
        // 2026-10-29 按柱状图规格全量化：与编辑区 RadarChartRenderer.buildRadarDataset 逐 key 同构。
        // 数据优先级：data(数组响应落点) > values > 历史 seriesData > 内置示例；
        // 指标名：categories > 历史 indicator[].name > 示例；上限：历史 indicator[].max > radarIndicatorMax > 100。
        var isDarkR = cfg.theme !== "light";
        var scR = getScale();
        var fR = chartFonts(scR);
        var legacyInd = Array.isArray(cfg.indicator) ? cfg.indicator : null;
        var legacySer = Array.isArray(cfg.seriesData) ? cfg.seriesData : null;
        var catsR = toArr(cfg.categories);
        var namesR = [];
        if (catsR.length > 0) { for (var rn1 = 0; rn1 < catsR.length; rn1++) namesR.push(String(catsR[rn1] == null ? "" : catsR[rn1])); }
        else if (legacyInd) { for (var rn2 = 0; rn2 < legacyInd.length; rn2++) namesR.push(String((legacyInd[rn2] || {}).name == null ? "" : (legacyInd[rn2] || {}).name)); }
        else { namesR = ["Sales", "Admin", "Tech", "Support", "Dev", "Marketing"]; }
        var defMaxR = (cfg.radarIndicatorMax != null && cfg.radarIndicatorMax !== "") ? toNum(cfg.radarIndicatorMax, 100) : 100;
        var maxesR = [];
        for (var mi = 0; mi < namesR.length; mi++) {
          var lm = legacyInd && legacyInd[mi] ? legacyInd[mi].max : null;
          maxesR.push((lm != null && !isNaN(Number(lm))) ? toNum(lm, defMaxR) : defMaxR);
        }
        var arrDataR = Array.isArray(cfg.data) ? cfg.data : null;
        var rawValsR = arrDataR != null ? arrDataR : (cfg.values != null && Array.isArray(cfg.values) ? cfg.values : null);
        var seriesValsR = [];
        if (rawValsR != null && rawValsR.length > 0) seriesValsR = Array.isArray(rawValsR[0]) ? rawValsR : [rawValsR];
        else if (legacySer) seriesValsR = legacySer.map(function (s) { return toArr(s && s.value).map(function (n) { return toNum(n, 0); }); });
        else seriesValsR = [[80, 70, 90, 60, 85, 75], [60, 80, 65, 90, 70, 85]];
        var sNamesR = [];
        if (Array.isArray(cfg.seriesName) && cfg.seriesName.length > 0) sNamesR = cfg.seriesName.map(String);
        else if (typeof cfg.seriesName === "string" && cfg.seriesName !== "") sNamesR = [String(cfg.seriesName)];
        else if (legacySer) sNamesR = legacySer.map(function (s) { return String((s || {}).name == null ? "" : (s || {}).name); });
        else sNamesR = ["预算", "实际"];
${apiStateOn && type === "echart-radar" ? '        // API 空态（两端同形）：编辑区 showApiEmpty 清空指标与系列，发布端同款压制\n        if (apiEmptyState) { namesR = []; maxesR = []; seriesValsR = []; }\n' : ""}
        var serColsR = toArr(cfg.seriesColors);
        var showAreaR = cfg.showArea !== false;
        var areaOpSetR = (cfg.areaOpacity != null && cfg.areaOpacity !== "");
        var areaOpR = areaOpSetR ? toNum(cfg.areaOpacity, 0.125) : (isDarkR ? 0.125 : 0.09);
        var symOnR = cfg.showSymbol !== false;
        var dataR = [];
        for (var si = 0; si < seriesValsR.length; si++) {
          var ovR = colorOwnC(serColsR, si) !== "";
          var cR = resolveItemColorC(serColsR, si, "", THEME_COLORS_SC);
          var oR = {
            value: seriesValsR[si],
            name: sNamesR[si] != null ? String(sNamesR[si]) : ("系列" + (si + 1)),
            symbol: symOnR ? (cfg.symbolType ? String(cfg.symbolType) : "circle") : "none",
            symbolSize: (cfg.symbolSize != null && cfg.symbolSize !== "") ? toNum(cfg.symbolSize, 5) : Math.max(3, Math.round(5 * scR)),
            lineStyle: { color: cR, width: (cfg.radarLineWidth != null && cfg.radarLineWidth !== "") ? toNum(cfg.radarLineWidth, 2) : Math.max(1, Math.round(2 * scR)), shadowColor: isDarkR ? cR : "transparent", shadowBlur: isDarkR ? 6 : 0 },
            itemStyle: { color: cR, borderWidth: Math.max(1, Math.round(2 * scR)), borderColor: isDarkR ? "rgba(0,0,0,0.3)" : "#fff" },
          };
          if (cfg.radarLineType) { oR.lineStyle.type = String(cfg.radarLineType); }
          if (showAreaR) { oR.areaStyle = { color: cR + ((areaOpSetR || ovR) ? alphaHex(areaOpR) : (isDarkR ? "20" : "15")) }; }
          dataR.push(oR);
        }
        var indicatorsR = [];
        for (var ii = 0; ii < namesR.length; ii++) indicatorsR.push({ name: namesR[ii], max: maxesR[ii] });
        var radarR = {
          indicator: indicatorsR,
          shape: cfg.radarShape === "circle" ? "circle" : "polygon",
          splitNumber: (cfg.splitNumber != null && cfg.splitNumber !== "") ? toNum(cfg.splitNumber, 5) : 5,
          center: [((cfg.centerX != null && cfg.centerX !== "") ? toNum(cfg.centerX, 50) : 50) + "%", ((cfg.centerY != null && cfg.centerY !== "") ? toNum(cfg.centerY, 48) : 48) + "%"],
          radius: (cfg.radarRadius != null && cfg.radarRadius !== "") ? toNum(cfg.radarRadius, 65) + "%" : "65%",
          axisName: { color: cfg.axisNameColor ? String(cfg.axisNameColor) : (isDarkR ? "rgba(255,255,255,0.6)" : "#666"), fontSize: (cfg.axisNameFontSize != null && cfg.axisNameFontSize !== "") ? toNum(cfg.axisNameFontSize, 11) : fR.label },
          splitLine: { show: cfg.showSplitLine !== false, lineStyle: { color: cfg.splitLineColor ? String(cfg.splitLineColor) : (isDarkR ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)") } },
          splitArea: { show: cfg.showSplitArea !== false, areaStyle: { color: isDarkR ? ["rgba(0,193,222,0.02)", "rgba(0,193,222,0.05)"] : ["rgba(0,0,0,0.02)", "rgba(0,0,0,0.04)"] } },
          axisLine: { show: cfg.showRadarAxisLine !== false, lineStyle: { color: cfg.radarAxisLineColor ? String(cfg.radarAxisLineColor) : (isDarkR ? "rgba(0,193,222,0.15)" : "rgba(0,0,0,0.12)") } },
        };
        if (cfg.axisNameGap != null && cfg.axisNameGap !== "") { radarR.axisName.gap = toNum(cfg.axisNameGap, 0); }
        if (cfg.startAngle != null && cfg.startAngle !== "") { radarR.startAngle = toNum(cfg.startAngle, 90); }
        // 图例：饼/雷达同族 —— 缺省底部居中（原写死 bottom:0），legendPosition 非空才二维定位
        // 图例样式与编辑区 RadarChartRenderer 自建图例同判据：非空才覆盖缺省值（雷达自建，通用层不覆写）。
        var legendR = { bottom: 0, show: cfg.showLegend !== false, data: sNamesR, textStyle: { color: cfg.legendColor ? String(cfg.legendColor) : (isDarkR ? "rgba(255,255,255,0.7)" : "#666"), fontSize: cfg.legendFontSize != null && cfg.legendFontSize !== "" ? toNum(cfg.legendFontSize, 11) : fR.legend } };
        var lrP = cfg.legendPosition ? String(cfg.legendPosition) : "";
        if (lrP !== "") {
          var lrBottom = lrP.indexOf("bottom") === 0;
          var lrSeg = lrP.split("-")[1];
          delete legendR.bottom;
          if (lrBottom) { legendR.bottom = 0; } else { legendR.top = 0; }
          if (lrSeg === "left") { legendR.left = 0; } else if (lrSeg === "right") { legendR.right = 0; } else { legendR.left = "center"; }
          if (lrBottom && String(cfg.titlePosition || "").indexOf("bottom") === 0 && cfg.showTitle !== false && cfg.title) { delete legendR.left; legendR.right = 0; }
        }
        // 数值标签（2026-10-30 按柱状图规格接入，与编辑区 RadarChartRenderer 同位置同函数）：
        // 雷达标签落在各指标顶点、ECharts 出厂就打该顶点单数值（SSR 实测）→ 不给内容档与位置档。
        var seriesR = [{ type: "radar", data: dataR, emphasis: { lineStyle: { width: Math.max(2, Math.round(3 * scR)) } } }];
        applySeriesLabel(seriesR);
        return applyCommonOptions(cfg, {
          legend: legendR,
          radar: radarR,
          series: seriesR,
        }, fR, isDarkR);
      }

      case "echart-gauge-basic":
      case "echart-gauge-progress":
      case "echart-gauge-percent": {
        // 仪表盘发布端此前是「另一套仪表盘」：单色灰环 + 写死 22px 数值 + 无锚点无分段色，
        // 与编辑区 GaugeChartRenderer（sprayv2 三色分段 / 工业-现代双风格 / 响应式字号 / 传感器预设）
        // 完全不同形。现整枝重写为编辑区的逐 key 镜像。
        var scG = getScale();
        var fG = chartFonts(scG);
        var presetG = SENSOR_PRESETS_P[cfg.sensorPreset ? String(cfg.sensorPreset) : ""];
        var minG = presetG ? presetG.min : toNum(cfg.min, 0);
        var maxG = presetG ? presetG.max : toNum(cfg.max, 100);
        var unitG = presetG ? presetG.unit : String(cfg.unit || "");
        var nameG = String(cfg.gaugeName || "");
        var styleG = cfg.gaugeStyle ? String(cfg.gaugeStyle) : "industrial";
        var isIndusG = styleG === "industrial";
        var stopsG = presetG ? presetG.colorStops : [[0.2, "#228b22"], [0.8, "#48b"], [1, "#ff4500"]];
        var pwG = toNum(cfg.progressWidth, 18);
        var wGauge = { colorStops: [{ offset: 0, color: "#228b22" }, { offset: 0.5, color: "#00c1de" }, { offset: 1, color: "#ff4500" }], type: "linear", x: 0, x2: 1, y: 0, y2: 0 };
        var seriesG = {
          type: "gauge",
          center: (function () { var lx = Array.isArray(cfg.center) ? cfg.center : null; if (lx) { return lx; } var sx = cfg.centerX != null && cfg.centerX !== ""; var sy = cfg.centerY != null && cfg.centerY !== ""; if (sx || sy) { return [((sx) ? toNum(cfg.centerX, 50) : 50) + "%", ((sy) ? toNum(cfg.centerY, 60) : 60) + "%"]; } return ["50%", "60%"]; })(),
          radius: cfg.radius ? String(cfg.radius) : "68%",
          startAngle: toNum(cfg.startAngle, 220),
          endAngle: toNum(cfg.endAngle, -40),
          min: minG, max: maxG,
          splitNumber: toNum(cfg.splitNumber, 10),
          axisLine: { lineStyle: { width: isIndusG ? Math.max(1, Math.round(2 * scG)) : pwG, color: stopsG, shadowColor: isIndusG ? "#fff" : "transparent", shadowBlur: isIndusG ? Math.round(10 * scG) : 0 } },
          axisTick: { splitNumber: 5, length: isIndusG ? Math.max(3, Math.round(6 * scG)) : 8, distance: isIndusG ? -Math.round(2 * scG) : -pwG, lineStyle: { color: "auto", width: 1 } },
          splitLine: { show: true, length: isIndusG ? Math.max(1, Math.round(2 * scG)) : 14, distance: isIndusG ? -Math.round(2 * scG) : -pwG, lineStyle: { width: Math.max(1, Math.round(2 * scG)), color: isIndusG ? "#fff" : "auto" } },
          axisLabel: { show: !isIndusG, distance: Math.round(8 * scG), color: dark ? "rgba(255,255,255,0.5)" : "#999", fontSize: fG.axisLabelSmall },
          pointer: { show: cfg.showPointer === false ? false : true, length: "60%", width: Math.max(1, Math.round(toNum(cfg.pointerWidth, 2) * scG)), itemStyle: { color: "auto" } },
          anchor: { show: cfg.showPointer === false ? false : true, size: isIndusG ? Math.max(4, Math.round(8 * scG)) : 14, showAbove: true, itemStyle: { borderWidth: isIndusG ? Math.max(1, Math.round(2 * scG)) : 4, borderColor: isIndusG ? "#fff" : "#00c1de" } },
          title: { show: nameG !== "", offsetCenter: [0, isIndusG ? "100%" : "80%"], fontSize: fG.gaugeTitle, fontWeight: isIndusG ? "bolder" : "normal", color: dark ? "#fff" : "#666" },
          detail: { valueAnimation: true, fontSize: fG.gaugeDetail, fontWeight: "bolder", offsetCenter: [0, isIndusG ? "0%" : "50%"], formatter: "{value}" + unitG, color: dark ? "#fff" : "#333" },
          data: [{ value: toNum(cfg.value, 68), name: nameG }],
        };
        // 进度环只在 modern 风格下出现（与编辑区同款门控：industrial 用分段色环表达量程）
        if (!isIndusG) {
          seriesG.progress = { show: cfg.showProgress === false ? false : true, width: pwG, itemStyle: { color: wGauge } };
        }
        // 文字与刻度（读数 / 名称 / 刻度数字 / 分段线）：与编辑区 GaugeChartRenderer 同位置同函数，
        // 键集与判据见运行时顶部 applyGaugeTextCfg —— 一个键都没写时对 seriesG 一个键都不加。
        applyGaugeTextCfg(seriesG);
        return applyCommonOptions(cfg, { series: [seriesG] }, fG, dark);
      }

      case "echart-heatmap": {
        var xdH = toArr(cfg.xAxisData);
        var ydH = toArr(cfg.yAxisData);
        var fHm = chartFonts(getScale());
        var dataH = toArr(cfg.data).map(function (d) {
          if (Array.isArray(d)) return d;
          if (d && typeof d === "object") return [d.x, d.y, d.value];
          return d;
        });
        // 标题/提示框/背景/动画/自定义 option 统一由 applyCommonOptions 产出（与编辑区 useEchartOptions 同构）。
        // 此处不再 mkTitle/mkTooltip —— 那两处写死样式正是「面板改了发布不变」的分裂源。
        var splitAreaHm = cfg.showSplitArea === false ? false : true;
        var axisCommonHm = { axisTick: { show: false }, splitArea: { show: splitAreaHm, areaStyle: { color: dark ? ["rgba(255,255,255,0.02)", "rgba(255,255,255,0.04)"] : ["rgba(0,0,0,0.02)", "rgba(0,0,0,0.04)"] } } };
        var optHm = {
          grid: { left: "12%", right: "15%", top: "10%", bottom: "12%" },
          xAxis: { type: "category", data: xdH, axisLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.12)" : "#ccc" } }, axisLabel: { color: dark ? "rgba(255,255,255,0.5)" : "#666", fontSize: fHm.axisLabel }, axisTick: axisCommonHm.axisTick, splitArea: axisCommonHm.splitArea },
          yAxis: { type: "category", data: ydH, axisLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.12)" : "#ccc" } }, axisLabel: { color: dark ? "rgba(255,255,255,0.5)" : "#666", fontSize: fHm.axisLabel }, axisTick: axisCommonHm.axisTick, splitArea: axisCommonHm.splitArea },
          visualMap: cfg.showVisualMap === false ? undefined : {
            min: toNum(cfg.min, 0), max: toNum(cfg.max, 100), calculable: cfg.visualMapCalculable === false ? false : true,
            orient: cfg.visualMapOrient === "horizontal" ? "horizontal" : "vertical",
            right: 8, top: "center", left: cfg.visualMapOrient === "horizontal" ? "center" : undefined, bottom: cfg.visualMapOrient === "horizontal" ? 4 : undefined,
            inRange: { color: cfg.visualMapColors ? String(cfg.visualMapColors).split(",").map(function (s2) { return s2.replace(/^\\s+|\\s+$/g, ""); }) : ["#313695", "#4575b4", "#74add1", "#abd9e9", "#e0f3f8", "#ffffbf", "#fee090", "#fdae61", "#f46d43", "#d73027", "#a50026"] },
            textStyle: { color: dark ? "rgba(255,255,255,0.6)" : "#666", fontSize: fHm.subtitle },
          },
          series: [{
            type: "heatmap", data: dataH,
            label: { show: cfg.showValueLabel === true ? true : false, color: cfg.cellLabelColor ? String(cfg.cellLabelColor) : (dark ? "rgba(255,255,255,0.7)" : "#333"), fontSize: cfg.cellLabelFontSize != null && cfg.cellLabelFontSize !== "" ? toNum(cfg.cellLabelFontSize, fHm.label) : fHm.label },
            itemStyle: { borderWidth: cfg.cellBorderWidth != null && cfg.cellBorderWidth !== "" ? toNum(cfg.cellBorderWidth, 0) : 0, borderColor: cfg.cellBorderColor ? String(cfg.cellBorderColor) : "transparent", borderRadius: cfg.cellBorderRadius != null && cfg.cellBorderRadius !== "" ? toNum(cfg.cellBorderRadius, 0) : 0 },
            emphasis: { itemStyle: { shadowBlur: 12, shadowColor: dark ? "rgba(0,193,222,0.4)" : "rgba(0,0,0,0.5)" } },
          }],
        };
        applyAxisCfg(cfg, optHm, "dual-cat");
        return applyCommonOptions(cfg, optHm, fHm, dark);
      }

      case "echart-treemap": {
        // 与编辑区 TreemapChartRenderer 同构：面包屑/标签/描边/层级样式 + 专属项（roam/gapWidth/borderWidth/visibleMin）。
        var fTm = chartFonts(getScale());
        var scaleTm = getScale();
        var optTm = {
          series: [{
            type: "treemap",
            data: toArr(cfg.data),
            roam: cfg.roam === true,
            nodeClick: cfg.nodeClick === false ? false : "link",
            breadcrumb: { show: cfg.breadcrumb === false ? false : true, itemStyle: { color: "rgba(0,193,222,0.6)", textStyle: { color: "#fff", fontSize: fTm.subtitle } } },
            label: { show: true, color: dark ? "#fff" : "#333", fontSize: fTm.label },
            visibleMin: cfg.visibleMin != null && cfg.visibleMin !== "" ? toNum(cfg.visibleMin, 0) : undefined,
            itemStyle: {
              borderColor: dark ? "rgba(0,0,0,0.3)" : "#fff",
              borderWidth: cfg.borderWidth != null && cfg.borderWidth !== "" ? toNum(cfg.borderWidth, 2) : 2,
              gapWidth: cfg.gapWidth != null && cfg.gapWidth !== "" ? toNum(cfg.gapWidth, 2) : 2,
              color: cfg.treemapColor ? String(cfg.treemapColor) : undefined,
            },
            levels: [{
              itemStyle: { borderColor: dark ? "rgba(0,0,0,0.5)" : "#fff", borderWidth: 0, gapWidth: 4 },
            }, {
              itemStyle: { borderColor: dark ? "rgba(0,193,222,0.2)" : "#ddd", borderWidth: 1, gapWidth: 2 },
            }],
          }],
        };
        // 数值标签四项（2026-10-30 基座化）：原分支只认 showLabel/labelColor，字号写死 → 面板该项会是假控件
        applySeriesLabel(optTm.series, ["top", "bottom", "left", "right", "inside"]);
        return applyCommonOptions(cfg, optTm, fTm, dark);
      }

      case "echart-sunburst": {
        var fSb = chartFonts(getScale());
        var scaleSb = getScale();
        var optSb = {
          series: [{
            type: "sunburst",
            data: toArr(cfg.data),
            radius: (function () { var lr = toArr(cfg.radius); if (cfg.radius && lr.length) { return lr; } var ri = cfg.radiusInner != null && cfg.radiusInner !== ""; var ro = cfg.radiusOuter != null && cfg.radiusOuter !== ""; if (ri || ro) { return [((ri) ? toNum(cfg.radiusInner, 10) : 10) + "%", ((ro) ? toNum(cfg.radiusOuter, 85) : 85) + "%"]; } return ["10%", "85%"]; })(),
            center: (function () { var lc = toArr(cfg.center); if (cfg.center && lc.length) { return lc; } var sx = cfg.centerX != null && cfg.centerX !== ""; var sy = cfg.centerY != null && cfg.centerY !== ""; if (sx || sy) { return [((sx) ? toNum(cfg.centerX, 50) : 50) + "%", ((sy) ? toNum(cfg.centerY, 50) : 50) + "%"]; } return undefined; })(),
            sort: cfg.sort || "desc",
            nodeClick: cfg.nodeClick === false ? false : true,
            minAngle: cfg.minAngle != null && cfg.minAngle !== "" ? toNum(cfg.minAngle, 0) : 0,
            emphasis: { focus: "ancestor" },
            levels: [{}, {
              r0: "15%", r: "40%",
              itemStyle: { borderWidth: Math.max(1, Math.round(2 * scaleSb)), borderColor: dark ? "rgba(0,0,0,0.3)" : "#fff" },
              label: { rotate: "tangential", fontSize: fSb.label, color: dark ? "#fff" : "#333" },
            }, {
              r0: "40%", r: "80%",
              label: { align: "right", fontSize: fSb.label, color: dark ? "rgba(255,255,255,0.8)" : "#333" },
              itemStyle: { borderWidth: Math.max(1, Math.round(1 * scaleSb)), borderColor: dark ? "rgba(0,0,0,0.2)" : "rgba(255,255,255,0.5)" },
            }],
          }],
        };
        // 数值标签（2026-10-30）：旭日图的层名写在 levels 上，只往 series 上套会被 levels 写死值盖掉
        // → 逐层施加，且只给真有 label 的层（levels[0] 是中心圆，造 label 会把根名糊在圆心）。
        applySeriesLabel(optSb.series[0].levels.filter(function (lv) { return lv && lv.label; }), null, true);
        // 层间描边两键（2026-10-30）：描边写在 levels 上（内圈 2×缩放 / 外圈 1×缩放），只往 series 上套
        // 会被 levels 写死值盖掉 → 与标签同一处置：逐层施加，且只给真有 itemStyle 的层。
        applyBorderStyleCfg(optSb.series[0].levels.filter(function (lv) { return lv && lv.itemStyle; }));
        return applyCommonOptions(cfg, optSb, fSb, dark);
      }

      case "echart-boxplot": {
        var fBx = chartFonts(getScale());
        var scaleBx = getScale();
        var outBx = toArr(cfg.outliers);
        // 异常值散点系列：编辑区一直有，发布端此前整个丢掉（发布后异常点凭空消失）。
        var boxColorBx = cfg.boxColor ? String(cfg.boxColor) : "rgba(0,193,222,0.25)";
        var seriesBx = [{
          name: "箱线", type: "boxplot", data: toArr(cfg.data),
          barWidth: cfg.boxWidth ? String(cfg.boxWidth) : undefined,
          barMaxWidth: cfg.boxMaxWidth != null && cfg.boxMaxWidth !== "" && toNum(cfg.boxMaxWidth, 0) > 0 ? toNum(cfg.boxMaxWidth, 0) : undefined,
          itemStyle: {
            // 上半箱体 color / 下半箱体 color0（ECharts 箱线语义）：color0 留空 = 与上半同色
            color: boxColorBx,
            color0: cfg.boxColor0 ? String(cfg.boxColor0) : boxColorBx,
            borderColor: cfg.boxBorderColor ? String(cfg.boxBorderColor) : "#00c1de",
            borderWidth: cfg.boxBorderWidth != null && cfg.boxBorderWidth !== "" ? toNum(cfg.boxBorderWidth, 2) : 2,
          },
        }];
        if (outBx.length > 0) {
          seriesBx.push({
            name: "异常值", type: "scatter", data: outBx, symbol: cfg.outlierSymbol ? String(cfg.outlierSymbol) : "circle", symbolSize: cfg.outlierSize != null && cfg.outlierSize !== "" ? toNum(cfg.outlierSize, Math.max(4, Math.round(8 * scaleBx))) : Math.max(4, Math.round(8 * scaleBx)),
            itemStyle: { color: cfg.outlierColor ? String(cfg.outlierColor) : "#F57474" },
          });
        }
        var optBx = {
          grid: { left: "8%", right: "5%", top: "15%", bottom: "12%", containLabel: true },
          xAxis: { type: "category", data: toArr(cfg.categories), axisLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.12)" : "#ccc" } }, axisTick: { show: false }, axisLabel: { color: dark ? "rgba(255,255,255,0.5)" : "#666", fontSize: fBx.axisLabel } },
          yAxis: { type: "value", axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: dark ? "rgba(255,255,255,0.4)" : "#999", fontSize: fBx.axisLabelSmall }, splitLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" } } },
          series: seriesBx,
        };
        // 数值标注（markPoint）：只钉主箱体系列（seriesBx[0]），异常值散点不标；
        // 档位表与编辑区 ANNOTATION_DIM_INDEX.box 三方对齐（echart-annotation.test.ts A 条锁）。
        applySeriesAnnotation(seriesBx[0], { median: 2, q1: 1, q3: 3, min: 0, max: 4 }, "median", dark ? "rgba(255,255,255,0.85)" : "#333", fBx.label);
        applyAxisCfg(cfg, optBx, "cat-value");
        return applyCommonOptions(cfg, optBx, fBx, dark);
      }

      case "echart-candlestick": {
        var fK = chartFonts(getScale());
        var scaleK = getScale();
        var dzK = cfg.showDataZoom === false ? false : true;
        // 缩放方式（2026-10-29 收进通用组）：缺省 both = 原行为（滑块 + 拖拽都挂）
        var dzTypeK = cfg.dataZoomType ? String(cfg.dataZoomType) : "both";
        var dzSliderK = dzK && dzTypeK !== "inside";
        var dzInsideK = dzK && dzTypeK !== "slider";
        // 涨/跌色：编辑区 #f64e56 / #54ea92，发布端此前写死另一组色 → 两端视觉分裂，现统一并开放可配。
        var riseC = cfg.riseColor ? String(cfg.riseColor) : "#f64e56";
        var fallC = cfg.fallColor ? String(cfg.fallColor) : "#54ea92";
        var optK = {
          grid: { left: "8%", right: "5%", top: "10%", bottom: dzSliderK ? "22%" : "10%", containLabel: true },
          xAxis: { type: "category", data: toArr(cfg.xAxisData), axisLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.12)" : "#ccc" } }, axisTick: { show: false }, axisLabel: { color: dark ? "rgba(255,255,255,0.5)" : "#666", fontSize: fK.axisLabel } },
          yAxis: { type: "value", scale: true, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: dark ? "rgba(255,255,255,0.4)" : "#999", fontSize: fK.axisLabelSmall }, splitLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" } } },
          series: [{
            type: "candlestick", data: toArr(cfg.data),
            barMaxWidth: cfg.barMaxWidth != null && cfg.barMaxWidth !== "" ? toNum(cfg.barMaxWidth, 0) || undefined : undefined,
            itemStyle: { color: cfg.hollowRise === true ? "none" : riseC, color0: fallC, borderColor: riseC, borderColor0: fallC },
            markLine: cfg.showAvgLine === true ? {
              silent: true, symbol: "none",
              lineStyle: { color: cfg.avgLineColor ? String(cfg.avgLineColor) : (dark ? "#F5B041" : "#e67e00"), type: "dashed", width: 1 },
              label: { formatter: "均价 {c}", color: cfg.avgLineColor ? String(cfg.avgLineColor) : (dark ? "#F5B041" : "#e67e00"), fontSize: fK.label },
              data: [{ type: "average", name: "均价" }],
            } : undefined,
          }],
        };
        // K 线自带滑块+拖拽双缩放（与编辑区同款），故不走 applyCommonOptions 的通用 dataZoom 分支
        if (dzK) {
          optK.dataZoom = [];
          if (dzInsideK) { optK.dataZoom.push({ type: "inside", start: 50, end: 100 }); }
          if (dzSliderK) { optK.dataZoom.push({ type: "slider", start: 50, end: 100, height: Math.max(12, Math.round(20 * scaleK)), bottom: 6, borderColor: dark ? "rgba(0,193,222,0.2)" : "#ddd", fillerColor: dark ? "rgba(0,193,222,0.15)" : "rgba(0,0,0,0.05)", textStyle: { fontSize: fK.subtitle } }); }
        }
        // 数值标注（markPoint）：ECharts 蜡烛系列没有原生 label，逐根读数走这条；
        // 档位表与编辑区 ANNOTATION_DIM_INDEX.candle 三方对齐（echart-annotation.test.ts A 条锁）。
        applySeriesAnnotation(optK.series[0], { close: 1, open: 0, low: 2, high: 3 }, "close", dark ? "rgba(255,255,255,0.85)" : "#333", fK.label);
        applyAxisCfg(cfg, optK, "cat-value");
        return applyCommonOptions(cfg, optK, fK, dark);
      }

      case "echart-funnel": {
        var fFn = chartFonts(getScale());
        // 2026-10-29 数据契约收敛（与编辑区 FunnelChartRenderer 逐行同构，饼图同门控）：
        // categories+values（成对编辑器 / 接口映射）> 历史 data > 内置示例；
        // 空态时 buildOption 入口的通用压制已把三键归零 → 走「显式清空」分支不回落示例。
        var catsFn = toArr(cfg.categories);
        var valsFn = toArr(cfg.values);
        var legacyFn = Array.isArray(cfg.data) ? cfg.data : null;
        var dataFn;
        if (catsFn.length > 0) {
          dataFn = [];
          for (var fni = 0; fni < catsFn.length; fni++) { dataFn.push({ name: String(catsFn[fni] == null ? "" : catsFn[fni]), value: toNum(valsFn[fni], 0) }); }
        } else if (legacyFn && legacyFn.length > 0) { dataFn = legacyFn; }
        else if (cfg.data != null || cfg.categories != null) { dataFn = []; }
        else { dataFn = [{ name: "展现", value: 100 }, { name: "点击", value: 80 }, { name: "访问", value: 60 }, { name: "咨询", value: 40 }, { name: "成交", value: 20 }]; }
        var optFn = {
          series: [{
            type: "funnel",
            data: dataFn.map(function (d2, i2) { var one = {}; for (var k in d2) { if (Object.prototype.hasOwnProperty.call(d2, k)) one[k] = d2[k]; } one.itemStyle = { color: resolveItemColorC(cfg.itemColors, i2, "", THEME_COLORS_SC) }; return one; }),
            sort: cfg.sort || "descending",
            orient: cfg.orient === "horizontal" ? "horizontal" : "vertical",
            funnelAlign: cfg.funnelAlign || "center",
            gap: cfg.gap != null && cfg.gap !== "" ? toNum(cfg.gap, 0) : 0,
            minSize: cfg.minSize ? String(cfg.minSize) : undefined,
            maxSize: cfg.maxSize ? String(cfg.maxSize) : undefined,
            left: "10%", top: 20, bottom: 40, width: "80%",
            label: { show: true, position: "inside", color: dark ? "#fff" : "#333", fontSize: fFn.label },
            itemStyle: { borderWidth: 2, borderColor: dark ? "rgba(0,0,0,0.3)" : "#fff" },
            emphasis: { label: { fontSize: Math.max(10, Math.round(14 * getScale())) } },
          }],
        };
        // 两端同形（2026-10-30）：编辑区 FunnelChartRenderer 在用户没表达过图例偏好时自建「底部图例」，
        // 而发布端只走通用层（其图例门槛是 showLegend === true）→ 画布有图例、发布后整条消失。
        // 与关系图分支同门控：面板动过显隐/位置就交回通用层，没动过则把原底部图例补回来。
        if (cfg.showLegend == null && cfg.legendPosition == null) {
          optFn.legend = { bottom: 0, textStyle: { color: cfg.legendColor ? String(cfg.legendColor) : (dark ? "rgba(255,255,255,0.7)" : "#666"), fontSize: cfg.legendFontSize != null && cfg.legendFontSize !== "" ? toNum(cfg.legendFontSize, 11) : fFn.legend } };
        }
        // 数值标签四项（2026-10-30）：档位含漏斗专属的 leftRight，字号此前写死 fFn.label
        applySeriesLabel(optFn.series, ["inside", "left", "right", "top", "bottom", "leftRight"]);
        // 阶段描边两键（2026-10-30，键名沿用饼图定稿口径）：两键都没写时上面的 borderWidth/borderColor 不动。
        applyBorderStyleCfg(optFn.series);
        return applyCommonOptions(cfg, optFn, fFn, dark);
      }

      case "echart-sankey": {
        var fSk = chartFonts(getScale());
        var optSk = {
          series: [{
            type: "sankey",
            data: toArr(cfg.nodes),
            links: toArr(cfg.links),
            orient: cfg.orient === "vertical" ? "vertical" : "horizontal",
            // 编辑区 draggable ?? true（缺省开）：发布端此前 === true（缺省关）→ 老实例两端一个能拖一个不能拖
            draggable: cfg.draggable === false ? false : true,
            nodeAlign: cfg.nodeAlign ? String(cfg.nodeAlign) : "justify",
            nodeWidth: (cfg.nodeWidth != null && cfg.nodeWidth !== "") ? toNum(cfg.nodeWidth, 20) : undefined,
            nodeGap: (cfg.nodeGap != null && cfg.nodeGap !== "") ? toNum(cfg.nodeGap, 8) : undefined,
            layoutIterations: (cfg.layoutIterations != null && cfg.layoutIterations !== "") ? toNum(cfg.layoutIterations, 32) : undefined,
            emphasis: { focus: "adjacency" },
            lineStyle: { color: "gradient", curveness: cfg.lineCurveness != null && cfg.lineCurveness !== "" ? toNum(cfg.lineCurveness, 0.5) : 0.5, opacity: dark ? 0.4 : 0.3 },
            itemStyle: { borderWidth: 1, borderColor: dark ? "rgba(0,193,222,0.3)" : "#ddd" },
            label: { show: true, position: "right", color: dark ? "rgba(255,255,255,0.8)" : "#333", fontSize: fSk.label },
          }],
        };
        // 数值标签四项（2026-10-30）：原分支只认 labelColor，显隐/位置/字号都没接
        applySeriesLabel(optSk.series, ["right", "left"]);
        // 连线配色（2026-10-30）：取色方式以 cfg.linkColorMode 字面量传入（动态取键会绕开源码锁）；
        // 曲率仍由上面原口径（cfg.lineCurveness → 0.5）决定，这里不重复消费。
        applyLinkStyleCfg(optSk.series, { mode: cfg.linkColorMode, modes: ["gradient", "source", "target"] });
        return applyCommonOptions(cfg, optSk, fSk, dark);
      }

      case "echart-graph": {
        var fGp = chartFonts(getScale());
        var scaleGp = getScale();
        var catsGp = toArr(cfg.categories);
        var nodesGp = toArr(cfg.nodes).map(function (n2) {
          var one = {};
          for (var k in n2) { if (Object.prototype.hasOwnProperty.call(n2, k)) one[k] = n2[k]; }
          one.symbolSize = Math.max(10, Math.round(toNum(n2.symbolSize, 30) * scaleGp));
          return one;
        });
        var layoutGp = cfg.layout ? String(cfg.layout) : "force";
        var optGp = {
          series: [{
            type: "graph",
            layout: layoutGp, data: nodesGp, links: toArr(cfg.links),
            categories: catsGp.length ? catsGp : undefined,
            roam: cfg.roam === false ? false : true,
            draggable: true,
            label: { show: true, position: "right", color: dark ? "#fff" : "#333", fontSize: fGp.label },
            lineStyle: { color: "source", curveness: cfg.lineCurveness != null && cfg.lineCurveness !== "" ? toNum(cfg.lineCurveness, 0.3) : 0.3, opacity: dark ? 0.5 : 0.4 },
            emphasis: { focus: "adjacency", lineStyle: { width: 4 } },
          }],
        };
        if (layoutGp === "force") {
          optGp.series[0].force = {
            repulsion: cfg.forceRepulsion != null && cfg.forceRepulsion !== "" ? toNum(cfg.forceRepulsion, Math.max(60, Math.round(120 * scaleGp))) : Math.max(60, Math.round(120 * scaleGp)),
            edgeLength: cfg.forceEdgeLength != null && cfg.forceEdgeLength !== "" ? toNum(cfg.forceEdgeLength, Math.max(40, Math.round(80 * scaleGp))) : Math.max(40, Math.round(80 * scaleGp)),
            gravity: cfg.forceGravity != null && cfg.forceGravity !== "" ? toNum(cfg.forceGravity, 0.1) : 0.1,
          };
        }
        // 图例：分类图例由本组件自带（数据来自 categories），用户未表达偏好时保持原「底部」位置；
        // 一旦面板显式设置 showLegend/legendPosition 就交给通用层，保证开关与位置真的可改。
        if (cfg.showLegend == null && cfg.legendPosition == null) {
          // 图例样式与编辑区 GraphChartRenderer 自建图例同判据：非空才覆盖缺省值。
          optGp.legend = { data: catsGp.map(function (c2) { return c2.name; }), bottom: 0, textStyle: { color: cfg.legendColor ? String(cfg.legendColor) : (dark ? "rgba(255,255,255,0.7)" : "#666"), fontSize: cfg.legendFontSize != null && cfg.legendFontSize !== "" ? toNum(cfg.legendFontSize, 11) : fGp.legend } };
        }
        // 数值标签四项（2026-10-30）：原分支有显隐/位置、颜色与字号写死
        applySeriesLabel(optGp.series, ["top", "bottom", "left", "right", "inside"]);
        // 连线配色（2026-10-30，与编辑区 GraphChartRenderer 同位置同函数）：档位只认 source/target
        //（关系图没有桑基的 gradient 档）；节点色由分类色板决定 → 本图不开 nodeColor。
        applyLinkStyleCfg(optGp.series, { mode: cfg.edgeColorMode, modes: ["source", "target"] });
        return applyCommonOptions(cfg, optGp, fGp, dark);
      }

      case "echart-tree": {
        var fTr = chartFonts(getScale());
        var scaleTr = getScale();
        var dataTr2 = cfg.data;
        // 编辑区把单个根对象包成 [data]，发布端此前直接 toArr(cfg.data) → 数据结构两端不同形
        var treeData = Array.isArray(dataTr2) ? dataTr2 : (dataTr2 && typeof dataTr2 === "object" ? [dataTr2] : []);
        // orient 面板值为 LR/RL/TB/BT（ECharts 原生四向）；旧版按 "horizontal" 判定导致 3/4 选项发布后失效
        var orientTr = ["LR", "RL", "TB", "BT"].indexOf(String(cfg.orient)) >= 0 ? String(cfg.orient) : "LR";
        var horizontalTr = orientTr === "LR" || orientTr === "RL";
        var optTre = {
          series: [{
            type: "tree", data: treeData, orient: orientTr,
            edgeShape: cfg.edgeShape || "curve",
            edgeForkPosition: cfg.edgeForkPosition ? String(cfg.edgeForkPosition) : "63%",
            initialTreeDepth: cfg.initialTreeDepth != null && cfg.initialTreeDepth !== "" ? toNum(cfg.initialTreeDepth, 2) : 2,
            roam: cfg.roam === false ? false : true,
            expandAndCollapse: cfg.expandAndCollapse === false ? false : true,
            symbolSize: cfg.symbolSize != null && cfg.symbolSize !== "" ? toNum(cfg.symbolSize, 0) || undefined : undefined,
            label: { show: true, position: horizontalTr ? "right" : "top", verticalAlign: "middle", fontSize: fTr.label, color: dark ? "rgba(255,255,255,0.8)" : "#333" },
            leaves: { label: { position: horizontalTr ? "left" : "bottom", fontSize: fTr.label, color: dark ? "rgba(255,255,255,0.8)" : "#333" } },
            lineStyle: { color: dark ? "rgba(0,193,222,0.3)" : "#aaa", width: Math.max(1, Math.round(1.5 * scaleTr)), curveness: 0.5 },
            itemStyle: { color: "#00c1de", borderColor: "#00c1de" },
            emphasis: { focus: "descendant" },
          }],
        };
        // 数值标签（2026-10-30）：同一份设定施加到「节点标签 + 叶子标签」两层，只改一层会出现
        // 「一半节点没变色」的假象。位置不给档位（落点由 orient 决定）。
        applySeriesLabel([optTre.series[0], optTre.series[0].leaves]);
        // 连线与节点配色（2026-10-30，与编辑区 TreeChartRenderer 同位置同函数）：三键都没写时
        // 上面构造的 lineStyle / itemStyle 一字不改（老实例产物字节零变化）。
        applyLinkStyleCfg(optTre.series, { curveness: true, nodeColor: true, nodeColorBorder: true });
        return applyCommonOptions(cfg, optTre, fTr, dark);
      }

      case "echart-themeriver": {
        var dataTR = toArr(cfg.data);
        var fTrv = chartFonts(getScale());
        var times = [];
        for (var i = 0; i < dataTR.length; i++) { if (dataTR[i] && dataTR[i].length > 0 && times.indexOf(String(dataTR[i][0])) === -1) times.push(String(dataTR[i][0])); }
        // 时间轴类型两端统一取面板 singleAxisType（缺省 time = 编辑区原行为；此前发布端写死 category）
        var satType = cfg.singleAxisType ? String(cfg.singleAxisType) : "time";
        var optTrv = {
          singleAxis: {
            type: satType, data: satType === "category" ? times : undefined, bottom: "12%",
            boundaryGap: cfg.boundaryGap != null && cfg.boundaryGap !== "" ? Boolean(cfg.boundaryGap) : false,
            axisLabel: { color: dark ? "rgba(255,255,255,0.5)" : "#999", fontSize: fTrv.axisLabelSmall, rotate: mkAxisLabelRotate(cfg.xAxisLabelRotate) },
            axisLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.12)" : "#ddd" } },
          },
          series: [{
            type: "themeRiver", data: dataTR,
            emphasis: { itemStyle: { shadowBlur: 20, shadowColor: dark ? "rgba(0,193,222,0.4)" : "rgba(0,0,0,0.5)" } },
            label: { show: false },
          }],
        };
        // 两端同形（2026-10-30）：编辑区在用户没表达图例偏好时自建「底部图例」（每条河流一名），
        // 发布端此前只走通用层 → 画布有图例、发布后消失。门控与漏斗/关系图一致。
        if (cfg.showLegend == null && cfg.legendPosition == null) {
          optTrv.legend = { bottom: 0, textStyle: { color: cfg.legendColor ? String(cfg.legendColor) : (dark ? "rgba(255,255,255,0.7)" : "#666"), fontSize: cfg.legendFontSize != null && cfg.legendFontSize !== "" ? toNum(cfg.legendFontSize, 11) : fTrv.legend } };
        }
        // 数值标签四项（2026-10-30）：原分支只认 showLabel；不给位置档位（河流带自己排布）
        applySeriesLabel(optTrv.series);
        return applyCommonOptions(cfg, optTrv, fTrv, dark);
      }

      case "echart-parallel": {
        var dataPa = toArr(cfg.data);
        var axesPa = toArr(cfg.parallelAxis);
        var fPa = chartFonts(getScale());
        var scalePa = getScale();
        if (!axesPa.length && dataPa.length && Array.isArray(dataPa[0])) {
          for (var j = 0; j < (dataPa[0].length || 1); j++) axesPa.push({ dim: j, name: "维度" + (j + 1) });
        }
        var optPa = {
          parallel: {
            left: "8%", right: "5%", top: Math.round(30 * scalePa), bottom: Math.round(30 * scalePa),
            parallelAxisDefault: {
              axisLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.12)" : "#ddd" } },
              axisLabel: { color: dark ? "rgba(255,255,255,0.5)" : "#999", fontSize: fPa.axisLabel },
              axisTick: { lineStyle: { color: dark ? "rgba(255,255,255,0.12)" : "#ddd" } },
              name: { textStyle: { color: dark ? "rgba(255,255,255,0.6)" : "#666", fontSize: fPa.axisLabelSmall } },
            },
          },
          series: [{
            type: "parallel", data: dataPa,
            lineStyle: { width: cfg.lineWidth != null && cfg.lineWidth !== "" ? toNum(cfg.lineWidth, Math.max(1, Math.round(2 * scalePa))) : Math.max(1, Math.round(2 * scalePa)), opacity: cfg.lineOpacity != null && cfg.lineOpacity !== "" ? toNum(cfg.lineOpacity, 0.6) : 0.6, color: cfg.lineColor ? String(cfg.lineColor) : "#00c1de" },
            emphasis: { lineStyle: { width: Math.max(2, Math.round(4 * scalePa)) } },
            smooth: cfg.smooth === false ? false : true,
          }],
          parallelAxis: axesPa,
        };
        // 维度轴样式三键（2026-10-30，与编辑区 ParallelChartRenderer 同位置同函数）：本图的轴是 N 根
        // 共用一套样式的 parallelAxisDefault，不是 xAxis/yAxis → 不吃 applyAxisCfg 那十项。
        applyAxisStyleColorsCfg(optPa.parallel.parallelAxisDefault);
        return applyCommonOptions(cfg, optPa, fPa, dark);
      }

      case "echart-map": {
        var mapName = cfg.mapName || "china";
        var fMp = chartFonts(getScale());
        var visualShow = cfg.visualMapShow === false ? false : true;
        // 2026-10-29 数据契约收敛（与编辑区 MapChartRenderer 逐行同构，饼图同门控）：
        // categories+values（区域名/数值成对编辑器 / 接口映射）> 历史 data > 内置示例。
        var catsMp = toArr(cfg.categories);
        var valsMp = toArr(cfg.values);
        var legacyMp = Array.isArray(cfg.data) ? cfg.data : null;
        var dataMp;
        if (catsMp.length > 0) {
          dataMp = [];
          for (var mpi = 0; mpi < catsMp.length; mpi++) { dataMp.push({ name: String(catsMp[mpi] == null ? "" : catsMp[mpi]), value: toNum(valsMp[mpi], 0) }); }
        } else if (legacyMp && legacyMp.length > 0) { dataMp = legacyMp; }
        else if (cfg.data != null || cfg.categories != null) { dataMp = []; }
        else { dataMp = [{ name: "北京", value: 200 }, { name: "上海", value: 180 }, { name: "广东", value: 150 }, { name: "四川", value: 120 }, { name: "浙江", value: 100 }]; }
        var optMp = {
          visualMap: visualShow ? {
            min: toNum(cfg.visualMapMin, 0), max: toNum(cfg.visualMapMax, 200),
            left: 10, bottom: 20, text: ["高", "低"], calculable: cfg.visualMapCalculable === false ? false : true,
            inRange: { color: cfg.visualMapColors ? String(cfg.visualMapColors).split(",").map(function (s2) { return s2.replace(/^\\s+|\\s+$/g, ""); }) : ["#50a3ba", "#eac736", "#d94e5d"] },
            textStyle: { color: dark ? "rgba(255,255,255,0.6)" : "#666", fontSize: fMp.subtitle },
          } : undefined,
          series: [{
            type: "map",
            map: mapName,
            roam: cfg.roam === false ? false : true,
            data: dataMp,
            label: { show: false, fontSize: fMp.label },
            itemStyle: {
              areaColor: cfg.areaColor ? String(cfg.areaColor) : (dark ? "rgba(0,193,222,0.06)" : "#eee"),
              borderColor: cfg.areaBorderColor ? String(cfg.areaBorderColor) : (dark ? "rgba(0,193,222,0.3)" : "#999"),
            },
            emphasis: { itemStyle: { areaColor: cfg.emphasisColor ? String(cfg.emphasisColor) : "rgba(0,193,222,0.2)" }, label: { show: true, color: "#fff", fontSize: fMp.label } },
          }],
        };
        // 数值标签（2026-10-30）：区域名的显隐/颜色/字号；缺省色交回地图主题（写死会改掉老实例观感）
        // 同日第二批补内容档：ECharts 地图缺省就写区域名（SSR 实测）→ 第一档 name = 原画面
        applySeriesLabel(optMp.series, null, null, ["name", "value", "name_value"]);
        return applyCommonOptions(cfg, optMp, fMp, dark);
      }

      case "echart-lines": {
        var mapL = cfg.mapName || "china";
        var ldL = (cfg.data != null && Array.isArray(cfg.data)) ? cfg.data : toArr(cfg.linesData);
        var pdL = toArr(cfg.pointsData);
        var scaleLn = getScale();
        var fLn = chartFonts(scaleLn);
        var effectOnLn = cfg.effectShow === false ? false : true;
        var lineColorLn = cfg.lineColor ? String(cfg.lineColor) : "#00c1de";
        // 2026-10-30 按柱状图「视觉样式组齐全」补齐（与编辑区 LinesChartRenderer 逐 key 同构）：
        // 端点色留空 = 同航线色；形状留空 = 不写 symbol（交回 ECharts 缺省圆点）。
        var pointColorLn = cfg.pointColor ? String(cfg.pointColor) : lineColorLn;
        var pointSymbolLn = cfg.pointSymbol ? String(cfg.pointSymbol) : "";
        var seriesLn = [
          {
            type: "lines", coordinateSystem: "geo", data: ldL,
            lineStyle: { color: lineColorLn, width: cfg.lineWidth != null && cfg.lineWidth !== "" ? toNum(cfg.lineWidth, Math.max(1, Math.round(1.5 * scaleLn))) : Math.max(1, Math.round(1.5 * scaleLn)), curveness: cfg.lineCurveness != null && cfg.lineCurveness !== "" ? toNum(cfg.lineCurveness, 0.3) : 0.3, opacity: cfg.lineOpacity != null && cfg.lineOpacity !== "" ? toNum(cfg.lineOpacity, dark ? 0.6 : 0.5) : (dark ? 0.6 : 0.5) },
          },
          {
            type: "scatter", coordinateSystem: "geo", data: pdL,
            symbolSize: cfg.pointSymbolSize != null && cfg.pointSymbolSize !== "" ? toNum(cfg.pointSymbolSize, Math.max(6, Math.round(10 * scaleLn))) : Math.max(6, Math.round(10 * scaleLn)),
            itemStyle: { color: pointColorLn },
            label: { show: cfg.showPointLabel === false ? false : true, position: "right", formatter: "{b}", color: dark ? "#fff" : "#333", fontSize: fLn.label },
          },
        ];
        // 节点标签四项（2026-10-30 按柱状图规格，与编辑区 LinesChartRenderer 同位置同函数）：
        // 显隐由上一行历史键 showPointLabel 决定（applySeriesLabel 不读 showLabel 就不碰 show）；
        // 位置/颜色/字号写了才覆盖，一个没写 = 写死值（老实例产物字节零变化）。航线系列不施加。
        applySeriesLabel(seriesLn[1], ["top", "bottom", "left", "right", "inside"]);
        if (effectOnLn) {
          seriesLn[0].effect = {
            show: true,
            period: cfg.effectPeriod != null && cfg.effectPeriod !== "" ? toNum(cfg.effectPeriod, 6) : 6,
            trailLength: cfg.effectTrail != null && cfg.effectTrail !== "" ? toNum(cfg.effectTrail, 0.5) : 0.5,
            symbol: cfg.effectSymbol ? String(cfg.effectSymbol) : "arrow",
            symbolSize: Math.max(4, Math.round(6 * scaleLn)), color: lineColorLn,
          };
        }
        if (pointSymbolLn) { seriesLn[1].symbol = pointSymbolLn; }
        var geoLn = {
          map: mapL, roam: cfg.roam === false ? false : true,
          label: { fontSize: fLn.label },
          itemStyle: {
            areaColor: cfg.areaColor ? String(cfg.areaColor) : (dark ? "rgba(0,193,222,0.06)" : "#eee"),
            borderColor: cfg.areaBorderColor ? String(cfg.areaBorderColor) : (dark ? "rgba(0,193,222,0.3)" : "#999"),
          },
          emphasis: { itemStyle: { areaColor: cfg.emphasisColor ? String(cfg.emphasisColor) : "rgba(0,193,222,0.2)" } },
        };
        // 两端异形修复（2026-10-30）：编辑区暗色主题下底图与端点各带一层辉光，发布端两个都没画 →
        // 同一实例画布发光、发布后不发光。按编辑区原值补齐（暗色才有，亮色主题产物零变化）。
        if (dark) {
          geoLn.itemStyle.shadowColor = "rgba(0,193,222,0.1)";
          geoLn.itemStyle.shadowBlur = Math.round(4 * scaleLn);
          seriesLn[1].itemStyle.shadowColor = pointColorLn;
          seriesLn[1].itemStyle.shadowBlur = Math.round(8 * scaleLn);
        }
        return applyCommonOptions(cfg, { geo: geoLn, series: seriesLn }, fLn, dark);
      }

      case "echart-effectscatter": {
        var fEs = chartFonts(getScale());
        var scaleEs = getScale();
        // 2026-10-29 数据契约收敛（与编辑区 EffectScatterChartRenderer 逐行同构，散点同门控）：
        // categories+values（X/Y 成对编辑器 / 接口映射）> 历史 data [{name,value:[x,y,z]}] > 内置示例；
        // 数值优先规则复用共享 scatterNumText（编辑区 scatterNumOrText 的镜像）。
        var catsEs = toArr(cfg.categories);
        var valsEs = toArr(cfg.values);
        var legacyEs = Array.isArray(cfg.data) ? cfg.data : null;
        var dataEs;
        if (catsEs.length > 0) {
          dataEs = [];
          for (var esi = 0; esi < catsEs.length; esi++) { dataEs.push([scatterNumText(catsEs[esi]), scatterNumText(valsEs[esi])]); }
        } else if (legacyEs && legacyEs.length > 0) { dataEs = legacyEs; }
        else if (cfg.data != null || cfg.categories != null) { dataEs = []; }
        else { dataEs = [[10, 20], [30, 40], [50, 60], [70, 30]]; }
        var nameEs = cfg.seriesName instanceof Array ? String(cfg.seriesName[0] || "") : (cfg.seriesName ? String(cfg.seriesName) : "");
        var optEs = {
          grid: { left: "8%", right: "5%", top: "15%", bottom: "12%", containLabel: true },
          xAxis: { type: "value", axisLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.12)" : "#ccc" } }, axisTick: { show: false }, axisLabel: { color: dark ? "rgba(255,255,255,0.4)" : "#999", fontSize: fEs.axisLabelSmall }, splitLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" } } },
          yAxis: { type: "value", axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: dark ? "rgba(255,255,255,0.4)" : "#999", fontSize: fEs.axisLabelSmall }, splitLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" } } },
          series: [{
            type: "effectScatter", data: dataEs,
            name: nameEs || undefined,
            symbolSize: Math.max(4, Math.round(toNum(cfg.symbolSize, 15) * scaleEs)),
            symbol: cfg.symbolType ? String(cfg.symbolType) : "circle",
            showEffectOn: cfg.showEffect === false ? "emphasis" : "render",
            rippleEffect: { brushType: cfg.rippleBrushType ? String(cfg.rippleBrushType) : "stroke", scale: toNum(cfg.rippleScale, 3), period: toNum(cfg.ripplePeriod, 4) },
            label: { show: true, formatter: "{b}", position: "right", color: dark ? "rgba(255,255,255,0.7)" : "#666", fontSize: fEs.label },
            itemStyle: { color: cfg.itemColor ? String(cfg.itemColor) : "#00c1de", shadowBlur: 10, shadowColor: dark ? "#00c1de80" : "rgba(0,193,222,0.3)" },
          }],
        };
        applyAxisCfg(cfg, optEs, "dual-value");
        // 数值标签四项（2026-10-30）：位置此前两端写死 right
        // 内容档第一档 name = 本图出厂写死的 {b}（点名称）→ 只开开关的画面一字不变
        applySeriesLabel(optEs.series, ["top", "bottom", "left", "right", "inside"], null, ["name", "dim1", "dim0"]);
        return applyCommonOptions(cfg, optEs, fEs, dark);
      }

      case "echart-pictorialbar": {
        var fPb = chartFonts(getScale());
        var scalePb = getScale();
        // 2026-10-29 数据契约收敛（与编辑区 PictorialBarChartRenderer 的「|| 示例」同口径）：
        // 键缺位（老实例/自定义配置）→ 内置示例；键在但为空（成对编辑器清空 / 接口空态压制）→ 真空。
        var catsPb = cfg.categories == null ? ["A", "B", "C", "D", "E"] : toArr(cfg.categories);
        var valsPb = cfg.values == null ? [60, 80, 45, 90, 70] : toArr(cfg.values);
        var maxPb = cfg.max != null && cfg.max !== "" ? toNum(cfg.max, 100) : 100;
        // 系列名（成对编辑器 / 接口映射产出可为数组，取首项）：缺省 = 原写死「数据」
        var namePb = cfg.seriesName instanceof Array ? String(cfg.seriesName[0] || "") : (cfg.seriesName ? String(cfg.seriesName) : "");
        if (!namePb) { namePb = "数据"; }
        var symPb = cfg.symbol ? String(cfg.symbol) : "rect";
        var symLegacyPb = cfg.symbolSize ? toArr(cfg.symbolSize) : null;
        // 图形尺寸（2026-10-29 去 JSON 化）：新两键优先 → 历史 symbolSize 数组回落 → 内置默认
        var symSizePb = [
          cfg.symbolSizeW != null && cfg.symbolSizeW !== "" ? toNum(cfg.symbolSizeW, 12) : (symLegacyPb ? toNum(symLegacyPb[0], 12) : 12),
          cfg.symbolSizeH != null && cfg.symbolSizeH !== "" ? toNum(cfg.symbolSizeH, 6) : (symLegacyPb ? toNum(symLegacyPb[1], 6) : 6),
        ];
        var scaledSymPb = [Math.max(4, Math.round(toNum(symSizePb[0], 12) * scalePb)), Math.max(2, Math.round(toNum(symSizePb[1], 6) * scalePb))];
        var seriesPb = [];
        // 背景底槽假柱：编辑区一直有（symbolBoundingData + z:-1），发布端此前整个缺失
        if (cfg.showBackground !== false) {
          seriesPb.push({
            name: "背景", type: "pictorialBar", symbol: symPb, symbolSize: scaledSymPb, symbolBoundingData: maxPb,
            itemStyle: { color: cfg.barBgColor ? String(cfg.barBgColor) : (dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)") },
            data: catsPb.map(function () { return maxPb; }), z: -1,
          });
        }
        seriesPb.push({
          name: namePb, type: "pictorialBar", symbol: symPb,
          symbolRepeat: cfg.symbolRepeat === false ? undefined : "fixed",
          symbolSize: scaledSymPb,
          symbolMargin: cfg.symbolMargin != null && cfg.symbolMargin !== "" ? toNum(cfg.symbolMargin, 2) : 2,
          symbolClip: cfg.symbolClip === false ? false : true,
          itemStyle: { color: cfg.barColor ? String(cfg.barColor) : "#00c1de" },
          data: valsPb,
          label: { show: cfg.showLabel === false ? false : true, position: cfg.labelPosition ? String(cfg.labelPosition) : "top", color: cfg.labelColor ? String(cfg.labelColor) : (dark ? "rgba(255,255,255,0.7)" : "#666"), fontSize: cfg.labelFontSize != null && cfg.labelFontSize !== "" ? toNum(cfg.labelFontSize, fPb.label) : fPb.label },
        });
        var optPb = {
          grid: { left: "8%", right: "5%", top: "15%", bottom: "12%", containLabel: true },
          xAxis: { type: "category", data: catsPb, axisLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.12)" : "#ccc" } }, axisTick: { show: false }, axisLabel: { color: dark ? "rgba(255,255,255,0.5)" : "#666", fontSize: fPb.axisLabel } },
          yAxis: { type: "value", max: maxPb, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: dark ? "rgba(255,255,255,0.4)" : "#999", fontSize: fPb.axisLabelSmall }, splitLine: { lineStyle: { color: dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)", type: "dashed" } } },
          series: seriesPb,
        };
        applyAxisCfg(cfg, optPb, "cat-value");
        return applyCommonOptions(cfg, optPb, fPb, dark);
      }

      case "echart-custom": {
        // 用户 JSON option 无法携带函数：custom series 缺 renderItem 时 ECharts 会抛
        // "series.render is required"，因此对纯 JSON 兜底一段简单柱状渲染（与编辑区
        // CustomChartRenderer.defaultRenderItem 同款）。
        var custom = toObj(cfg.option);
        if (!custom) {
          // 没写 option 时与编辑区同款兜底示例柱（此前发布端画一行「codegen 仅支持纯 JSON option」
          // 灰字，画布却是柱状图 —— 两端画面分裂；编辑区一直是这张示例柱）。
          custom = {
            xAxis: { type: "category", data: ["A", "B", "C", "D"] },
            yAxis: { type: "value" },
            series: [{ type: "custom", data: [120, 200, 150, 80] }],
          };
        }
        fixCustomRenderItems(custom.series);
        // 2026-10-29 按柱状图规格补齐：本分支此前直接 return 用户 option，通用组（标题/图例/
        // 提示框/背景/动画）在发布端一概不认，而编辑区 CustomChartRenderer 走 useEchartOptions
        // 全部生效 → 两端分裂。现统一走 applyCommonOptions：其 deepMerge 仍把用户 option 放在
        // 最后，用户自写的同名块依旧覆盖通用项（与编辑区合并同序）；renderItem 在合并后再兜一次。
        var optX = applyCommonOptions(cfg, custom, chartFonts(getScale()), dark);
        fixCustomRenderItems(optX.series);
        return optX;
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
        // init 主题分流（2026-10-26 两端对齐；2026-10-29 扩到饼/散点/雷达）：
        //  - 编辑区渲染器 init 传 "industrial-dark"（暗色时）的类型 → 发布端注册同款后传同值，
        //    否则两端色板/轴/tooltip 分裂（柱状图发布空白的同源问题）；
        //  - 堆叠折线图：编辑区不传主题 → 默认调色板；
        //  - 其余类型维持旧行为（内置 dark 主题），逐组件对齐时再收敛。
        var INDUSTRIAL_DARK_TYPES = ["echart-bar", "echart-pie", "echart-scatter", "echart-radar"];
        // 编辑区 LineChartRenderer 无主题 → 全折线族发布端同判据（2026-10-30 像素比对结案）
        var LINE_THEMELESS_TYPES = ["echart-line", "echart-line-stacked", "echart-line-polar", "echart-line-dataset", "echart-line-sparkline"];
        var initTheme = cfg.theme === "light" ? "" : "dark";
        var initOpts = {};
        if (INDUSTRIAL_DARK_TYPES.indexOf(type) >= 0) {
          if (cfg.theme !== "light") { initTheme = "industrial-dark"; ensureTheme(); }
          else { initTheme = ""; }
          // 编辑区 calcDevicePixelRatio：大画布保底高分屏渲染
          var baseDpr = (typeof window.devicePixelRatio === "number" && window.devicePixelRatio) || 1;
          var rr = container.getBoundingClientRect();
          var minDimD = Math.min(rr.width, rr.height);
          if (minDimD > 4000) { baseDpr = Math.max(baseDpr, 3); }
          else if (minDimD > 2000) { baseDpr = Math.max(baseDpr, 2); }
          initOpts.devicePixelRatio = Math.min(baseDpr, 4);
        } else if (LINE_THEMELESS_TYPES.indexOf(type) >= 0) {
          // 折线族全五兄弟（基础/堆叠/极坐标/数据集/迷你图）：编辑区共用 LineChartRenderer，
          // <ReactEChartsCore> 没有 theme prop ⇒ init 一律不传主题，发布端必须传空串。
          // 2026-10-30 真浏览器像素比对实测：分支此前只认 line/line-stacked 两个类型，
          // 极坐标/数据集/迷你图暗色实例发布后吃内置 dark 主题 —— 系列默认色、坐标文字色
          // 与画布整套分裂（正是用户报「设置的颜色和预览对不上」的同类缺陷）。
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

  // 图表接口映射：配置齐了才激活（name-value 看数值列，其余形状看必填角色）。
  // 键集合走 collectChartMap —— 与编辑区 useChartData 同一份收集口径，键名与运行时读取完全同名。
  // 未配置 → chartMap 为 null → 运行时零注入、老实例字节不变。
  // 注：不再用 isApi 门控。编辑区对「静态 JSON + 已配映射」同样会收敛（normalizeStatic），
  // 发布端此前只在接口模式注入 → 静态数据配了映射的实例两端异形；按映射本身判定才与编辑区一致。
  const collectedMap = collectChartMap(c) as Record<string, string>;
  const chartMap: Record<string, string> | null = hasChartMapping(collectedMap) ? collectedMap : null;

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
    apiMapping: normalizeResponseMapping(eff.responseMapping),
    apiHeaders,
    apiBody,
    authEnabled,
    apiInterval,
    cdnChainJson: JSON.stringify(ECHARTS_CDN_CHAIN),
    chartMap,
    // API 空态门控（2026-10-29）：与编辑区 overlay 触发同判据 —— 组件**自身** dataMode 意图 + 类型在清单。
    // （编辑区 gate 读的也是 raw cfg.dataMode；绑定源改写 dataMode 的场合两端一致地不叠加。）
    apiStateOn: String(c.dataMode ?? "") === "api" && CHART_API_STATE_TYPES.includes(component.type),
    apiDataKeysJson: JSON.stringify(CHART_API_DATA_KEYS[component.type] ?? []),
  });

  ctx.pageScripts.push(runtime);

  // 容器样式对齐编辑区 CHART_BOX_SX（所有图表渲染器统一外框：暗底 + 圆角 4px + 裁切）
  return `${libScript}<div id="${uid}" style="width:100%;height:100%;min-height:60px;background:rgba(0,0,0,0.15);border-radius:4px;overflow:hidden"></div>`;
};