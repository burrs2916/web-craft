/**
 * 统一的"数据加载脚本"生成器（发布端 codegen 用）。
 *
 * 编辑器渲染器走 React 的 useApiDataFetch；发布端是静态 HTML，必须生成一段内嵌脚本
 * 在浏览器里 fetch 后动态重渲染。本模块抽取 fetch 的公共骨架（URL 拼接、认证注入、
 * 请求头、路径取值、轮询），供各组件 codegen 复用，避免各处复制大段 JS。
 *
 * 两种使用方式：
 *  - dataLoaderScript()：标准场景 —— 立即执行 + 轮询，数据到达后执行 renderBody（作用域：data、el、escapeHtml）
 *  - dataFetchParts()：需要自定义渲染时机/调度时机的组件（如 echarts 需等图表库
 *    加载完成后再取数）—— 返回 vars/helpers/doFetch 三段源码，由调用方自行组装与调度
 *
 * 约定：生成的 JS 不含反引号与 ${ 字面量（可安全内嵌到外层模板字符串）。
 */

import { readAuthEnabled } from "../editor/data/authMode";
import { appendPagingQueryRuntime } from "../editor/data/paginationLink";

export interface DataLoaderOptions {
  /** 一段 JS 语句，用来获取要填充的容器元素，且该元素变量名必须是 el */
  container: string;
  apiUrl: string;
  apiPath?: string;
  apiMethod: string;
  apiHeaders?: string;
  /** POST/PUT/PATCH 请求体（JSON 字符串，按原文发送并自动补 Content-Type） */
  apiBody?: string;
  apiInterval: number;
  apiDataPath: string;
  authEnabled?: boolean | null;
  /** 渲染函数体（不含 function 包装、不含括号）。作用域：data、el、escapeHtml */
  renderBody: string;
  /** fetch 前执行的 JS 语句（如显示"加载中"），作用域：el */
  onFetchStart?: string;
  /** 响应非 ok / JSON 为空时执行的 JS 语句，作用域：el */
  onFetchFail?: string;
  /** 网络错误 / 解析异常时执行的 JS 语句，作用域：el */
  onFetchError?: string;
  /**
   * 服务端翻页取数：把运行时页码拼进查询参数，并暴露一个重取入口给分页器。
   * 不传 = 老行为（一次全量、前端切页），产物与改造前逐字一致。
   * pageExpr/pageSizeExpr 是**运行时表达式源码**（调用方是自家 codegen，非外部输入），
   * 取值失败不抛错、只是不带参数发出去。
   */
  paging?: {
    pageExpr: string;
    pageSizeExpr: string;
    /** 重取入口挂到 window 上的键名（另一段运行时脚本靠它翻页时重新请求） */
    refetchGlobal?: string;
    /** 服务端分页查询参数名（缺省 = page/pageSize 老口径，由表格 config 的 pagerPageParam/pagerPageSizeParam 覆盖） */
    pageKey?: string;
    sizeKey?: string;
  };
}

/** API 配置变量声明（apiUrl/apiPath/apiMethod/…/authEnabled/apiInterval） */
function apiConfigVars(o: {
  apiUrl: string;
  apiPath?: string;
  apiMethod: string;
  apiHeaders?: string;
  apiBody?: string;
  apiInterval: number;
  apiDataPath: string;
  authEnabled?: boolean | null;
  /** 仅在需要拼分页参数时给（与 dataLoaderScript().paging 同源） */
  paging?: { pageExpr: string; pageSizeExpr: string };
}): string {
  // 统一口径解析（历史配置里可能残留字符串 "true"/"false"，见 editor/data/fieldSelect.ts），
  // 再字面量化成 JS 布尔/ null —— 生成的运行时里只认真布尔，避免"编辑区当真值、发布端不认"的分叉。
  const authTri = readAuthEnabled(o.authEnabled);
  const authLiteral = authTri === null ? "null" : String(authTri);
  const apiInterval = Number(o.apiInterval) || 0;
  return `  var apiUrl = ${JSON.stringify(o.apiUrl)};
  var apiPath = ${JSON.stringify(o.apiPath ?? "")};
  var apiMethod = ${JSON.stringify(o.apiMethod)};
  var apiDataPath = ${JSON.stringify(o.apiDataPath)};
  var apiHeadersRaw = ${JSON.stringify(o.apiHeaders ?? "")};
  var apiBodyRaw = ${JSON.stringify(o.apiBody ?? "")};
  var authEnabled = ${authLiteral};
  var apiInterval = ${apiInterval};
  var WC_PAGE_EXPR = ${o.paging ? `function(){ return ${o.paging.pageExpr}; }` : "null"};
  var WC_PAGE_SIZE_EXPR = ${o.paging ? `function(){ return ${o.paging.pageSizeExpr}; }` : "null"};`;
}

/** 共享工具函数（getNestedValue/buildFetchUrl/buildFetchHeaders/escapeHtml） */
function apiFetchHelpers(paging?: { pageKey?: string; sizeKey?: string } | boolean): string {
  const pageKeys = paging && typeof paging === "object" ? paging : undefined;
  return `  function getNestedValue(obj, path) {
    if (!path || !obj) return obj;
    var parts = path.split(".");
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null) return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function buildFetchUrl() {
    var baseUrl = window.__WC_API_BASE || "";
    if (apiUrl && /^https?:\\/\\//i.test(apiUrl)) return apiUrl;
    if (apiUrl) return baseUrl ? baseUrl.replace(/\\/+$/, "") + (apiUrl.charAt(0) === "/" ? apiUrl : "/" + apiUrl) : apiUrl;
    if (apiPath) return baseUrl ? baseUrl.replace(/\\/+$/, "") + (apiPath.charAt(0) === "/" ? apiPath : "/" + apiPath) : apiPath;
    return baseUrl;
  }

  function buildFetchHeaders() {
    var headers = {};
    var defaultHeaders = window.__WC_DEFAULT_HEADERS || {};
    for (var k in defaultHeaders) { headers[k] = defaultHeaders[k]; }
    if (apiHeadersRaw) {
      try {
        var extra = JSON.parse(apiHeadersRaw);
        for (var k2 in extra) { headers[k2] = extra[k2]; }
      } catch(e) {}
    }
    var useAuth = authEnabled === null ? (window.__WC_AUTH_ENABLED || false) : authEnabled === true;
    if (useAuth) {
      var storage = window.__WC_TOKEN_STORAGE || "localStorage";
      var key = window.__WC_TOKEN_KEY || "auth_token";
      var hdr = window.__WC_TOKEN_HEADER || "Authorization";
      var prefix = window.__WC_TOKEN_PREFIX !== undefined ? window.__WC_TOKEN_PREFIX : "Bearer ";
      var token = null;
      if (storage === "localStorage") { try { token = localStorage.getItem(key); } catch(e) {} }
      else if (storage === "sessionStorage") { try { token = sessionStorage.getItem(key); } catch(e) {} }
      else if (storage === "memory") { token = (window.__webcraft_memory_cache || {})[key]; }
      if (token) headers[hdr] = prefix + token;
    }
    return headers;
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\\"/g,"&quot;");
  }
${pageKeys ? appendPagingQueryRuntime(pageKeys.pageKey, pageKeys.sizeKey) : ""}`;
}

/** doFetch 函数体（onData 为数据到达后的语句，作用域：data） */
function apiDoFetch(o: {
  onFetchStart?: string;
  onData: string;
  onFetchFail?: string;
  onFetchError?: string;
  /** 只有真要拼分页参数才生成那段代码：否则每个 loader 里都会挂一段永远走不到的死文本 */
  paging?: boolean;
  /**
   * 2026-10-29 图表 API 空态：非空 = 在 !res.ok 时把「状态码: statusText」写入该名字的变量，
   * 让 onFetchFail 能区分「HTTP 错误」（有状态码）与「响应体为空」（无状态码 → 暂无数据），
   * 文案与编辑区 useApiDataFetch 的 `HTTP 404: Not Found` 同口径。
   * 不传 = 输出与历史完全一致（其余调用方产物零字节）。
   */
  statusVar?: string;
}): string {
  return `  function doFetch() {
    // 站点静态模式守卫：不发起任何动态接口请求（纯净静态产物可离线）
    if ((window.__WC_SITE_MODE || "auto") === "static") { return; }
    var fullUrl = buildFetchUrl();
    if (!fullUrl) return;
${o.paging ? `    var pn = null, ps = null;
    try { pn = WC_PAGE_EXPR(); } catch(e) { pn = null; }
    try { ps = WC_PAGE_SIZE_EXPR(); } catch(e) { ps = null; }
    if (pn != null && ps != null) fullUrl = wcAppendPagingQuery(fullUrl, pn, ps);
` : ""}
    ${o.onFetchStart ?? ""}
    var headers = buildFetchHeaders();
    var body = null;
    if (apiBodyRaw && apiMethod !== "GET" && apiMethod !== "HEAD") {
      body = apiBodyRaw;
      if (headers["Content-Type"] === undefined) headers["Content-Type"] = "application/json";
    }
    fetch(fullUrl, { method: apiMethod, headers: headers, body: (apiMethod === "GET" || apiMethod === "HEAD") ? undefined : body })
      .then(function(res) { if (!res.ok) { ${o.statusVar ? `${o.statusVar} = res.status + ": " + (res.statusText || "");` : ""} return null; } return res.json(); })
      .then(function(json) {
        if (json == null) { ${o.onFetchFail ?? ""} return; }
        var data = apiDataPath ? getNestedValue(json, apiDataPath) : json;
        if (data != null) { ${o.onData} }
      })
      .catch(function(e) { ${o.onFetchError ?? ""} });
  }`;
}

export function dataLoaderScript(o: DataLoaderOptions): string {
  return `<script>
(function(){
  ${o.container}
  if (!el) return;
${apiConfigVars(o)}
${apiFetchHelpers(o.paging)}

  function render(data, json) {
    ${o.renderBody}
  }

${apiDoFetch({ onFetchStart: o.onFetchStart, onData: "render(data, json);", onFetchFail: o.onFetchFail, onFetchError: o.onFetchError, paging: !!o.paging })}

  doFetch();
  if (apiInterval > 0) {
    setInterval(doFetch, apiInterval * 1000);
  }
${o.paging?.refetchGlobal ? `  // 服务端翻页：把重取入口挂到 window，供另一段分页脚本翻页时调用\n  window[${JSON.stringify(o.paging.refetchGlobal)}] = doFetch;\n` : ""}
  // 登录/登出后认证态变化 → 立即重取（先渲染后登录的页面也能带上 Token）
  window.addEventListener("auth-state-change", function() { doFetch(); });
})();
</script>`;
}

export interface DataFetchPartsOptions {
  apiUrl: string;
  apiPath?: string;
  apiMethod: string;
  apiHeaders?: string;
  apiBody?: string;
  apiInterval: number;
  apiDataPath: string;
  authEnabled?: boolean | null;
  /** 数据到达后的语句体（作用域：data；可调用调用方自己的渲染函数） */
  onData: string;
  /** 服务端翻页取数（同 dataLoaderScript.paging，只有传了才会拼分页参数） */
  paging?: { pageExpr: string; pageSizeExpr: string; pageKey?: string; sizeKey?: string };
  /** 请求发起时的语句体（2026-10-29 图表 API 空态：置 loading 态重绘；不传 = 原输出） */
  onFetchStart?: string;
  /** 非 2xx / 响应体为空时的语句体（可结合 statusVar 区分 HTTP 错误与空响应） */
  onFetchFail?: string;
  /** 网络/解析异常时的语句体（作用域：e） */
  onFetchError?: string;
  /** 见 apiDoFetch.statusVar：!res.ok 时把状态文本写进该变量 */
  statusVar?: string;
}

/**
 * 统一取数骨架的部件版：供需要自定义渲染/调度时机的组件（如 echarts）复用，
 * 与 dataLoaderScript 输出完全同源（同一份 URL/认证/请求头/请求体逻辑）。
 * 调用方负责自行调用 doFetch() 与轮询调度。
 */
export function dataFetchParts(o: DataFetchPartsOptions): {
  vars: string;
  helpers: string;
  doFetch: string;
} {
  return {
    vars: apiConfigVars(o),
    helpers: apiFetchHelpers(o.paging),
    doFetch: apiDoFetch({
      onData: o.onData, paging: !!o.paging,
      onFetchStart: o.onFetchStart, onFetchFail: o.onFetchFail, onFetchError: o.onFetchError, statusVar: o.statusVar,
    }),
  };
}

export interface BindVisibilityOptions {
  /** 获取宿主元素的 JS 语句（赋值给变量 host），如 var host = document.getElementById("x") */
  hostExpr: string;
  /** loaded：接口成功返回即隐藏；empty：按判空规则显隐 */
  mode: "loaded" | "empty";
  bindUrl: string;
  bindMethod: string;
  bindHeaders?: string;
  bindBody?: string;
  bindInterval: number;
  bindAuthEnabled?: boolean | null;
  /** empty 模式专用 */
  bindDataPath?: string;
  emptyWhen?: string;
  showWhenEmpty?: boolean;
  hideOnError: boolean;
}

/**
 * 数据感知显隐脚本（骨架屏 / 加载动画 / 空态占位共用）：
 * 轮询探测接口并切换 host.style.display。取数逻辑与 dataLoaderScript 同源
 * （URL 拼接 / 全局默认请求头 / 认证注入 / POST 请求体 / 数据路径取值）。
 * 失败（非 2xx / 网络错误 / 解析失败）时按 hideOnError 决定显隐。
 */
export function bindVisibilityScript(o: BindVisibilityOptions): string {
  const onData = o.mode === "loaded" ? 'host.style.display="none";' : "applyEmpty(data);";
  const emptyFn = o.mode === "loaded" ? "" : `  function isEmpty(v,m){if(m==="emptyArray")return Array.isArray(v)&&v.length===0;if(m==="zero")return Number(v)===0;if(m==="falsy")return !v;if(v===undefined||v===null||v==="")return true;if(Array.isArray(v))return v.length===0;if(typeof v==="object")return Object.keys(v).length===0;return false;}
  function applyEmpty(v){var e=isEmpty(v,${JSON.stringify(o.emptyWhen ?? "emptyValue")});host.style.display=(e===${String(o.showWhenEmpty ?? true)})?"":"none";}`;
  const onFail = `host.style.display=${o.hideOnError ? '"none"' : '""'};`;
  return `<script>
(function(){
  ${o.hostExpr}
  if (!host) return;
${apiConfigVars({
    apiUrl: o.bindUrl,
    apiMethod: o.bindMethod,
    apiHeaders: o.bindHeaders,
    apiBody: o.bindBody,
    apiInterval: o.bindInterval,
    apiDataPath: o.bindDataPath ?? "",
    authEnabled: o.bindAuthEnabled,
  })}
${apiFetchHelpers(false)}
${emptyFn}
${apiDoFetch({ onData, onFetchFail: onFail, onFetchError: onFail })}
  doFetch();
  if (apiInterval > 0) {
    setInterval(doFetch, apiInterval * 1000);
  }
  // 登录/登出后认证态变化 → 立即重新探测
  window.addEventListener("auth-state-change", function() { doFetch(); });
})();
</script>`;
}
