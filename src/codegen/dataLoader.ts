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
import { RESPONSE_MAPPING_RUNTIME_JS, type ResponseMappingItem } from "../shared/responseMapping";

/** 数据源字段映射 → 运行时字面量（无映射 = null，产物零漂移） */
function mappingLiteral(m?: ResponseMappingItem[]): string {
  return JSON.stringify(m && m.length > 0 ? m : null);
}

/** 有映射时才内联同语义运行时函数（__wcApplyMapping），无映射产物逐字节不变 */
function mappingRuntime(m?: ResponseMappingItem[]): string {
  return m && m.length > 0 ? `${RESPONSE_MAPPING_RUNTIME_JS}\n` : "";
}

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
  /** 数据源字段映射（全局数据源 responseMapping 透传；无 = 老行为零漂移） */
  apiMapping?: ResponseMappingItem[];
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
  /** 数据源字段映射（仅在需要时内联运行时函数） */
  apiMapping?: ResponseMappingItem[];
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
  var apiMapping = ${mappingLiteral(o.apiMapping)};
${mappingRuntime(o.apiMapping)}  var WC_PAGE_EXPR = ${o.paging ? `function(){ return ${o.paging.pageExpr}; }` : "null"};
  var WC_PAGE_SIZE_EXPR = ${o.paging ? `function(){ return ${o.paging.pageSizeExpr}; }` : "null"};`;
}

/**
 * 共享工具函数（精简版）：escapeHtml + 分页拼接（如果有）。
 *
 * URL 拼接 / 认证注入 / 请求头 / fetch / responsePath 抽取 —— 全部交给
 * L1 传输层 window.__wc_http.request() 处理（三层分离架构的统一入口）。
 * 之前散在各 loader 里的 buildFetchUrl / buildFetchHeaders / getNestedValue
 * 已删除，http.ts 内部实现是唯一真源。
 */
function apiFetchHelpers(paging?: { pageKey?: string; sizeKey?: string } | boolean): string {
  const pageKeys = paging && typeof paging === "object" ? paging : undefined;
  return `  function escapeHtml(s) {
    return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\\"/g,"&quot;");
  }
  // 降级分支（window.__wc_http 未就绪，如沙箱 eval / 老页面）专用点路径取值。
  // L1 重构曾把本函数整体删掉，但降级分支仍在引用 → ReferenceError → 数据永不落地
  // （tree-draggable/tree-async/echarts/cascader 行为测试实证）。正常路径的抽取
  // 仍由 http.ts resolveResponsePath() 单源承担，这里只是降级兜底，不是第二事实源。
  function getNestedValue(obj, path) {
    if (!path || obj == null) return undefined;
    var parts = path.split(".");
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null) return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }
${pageKeys ? appendPagingQueryRuntime(pageKeys.pageKey, pageKeys.sizeKey) : ""}`;
}

/**
 * doFetch 函数体（onData 为数据到达后的语句，作用域：data）。
 *
 * 三层分离架构：window.__wc_http.request(path, opts) 是唯一传输入口。
 * - URL 拼接（绝对 URL 豁免 / 相对路径拼 baseUrl）→ http.ts resolveUrl()
 * - 认证注入（token 三态：authEnabled 三态 + window.__WC_AUTH_ENABLED 全局兜底）→ http.ts buildHeaders() + getToken()
 * - 请求头合并（全局默认 + 组件自定义）→ http.ts buildHeaders()
 * - 分页参数 → http.ts params 选项自动拼 query string
 * - responsePath 响应抽取 → http.ts resolveResponsePath()
 *
 * 站点静态模式守卫和 auth-state-change 监听仍在调用方（dataLoaderScript），
 * 因为 http.ts 是纯传输层、不感知业务语义。
 */
function apiDoFetch(o: {
  onFetchStart?: string;
  onData: string;
  onFetchFail?: string;
  onFetchError?: string;
  /** 分页：传完整对象才能拿到 pageKey/sizeKey 内联进生成字符串 */
  paging?: { pageKey?: string; sizeKey?: string } | boolean;
  statusVar?: string;
}): string {
  const isPaging = !!o.paging;
  const pageKey = typeof o.paging === "object" ? o.paging?.pageKey ?? "page" : "page";
  const sizeKey = typeof o.paging === "object" ? o.paging?.sizeKey ?? "pageSize" : "pageSize";
  return `  function doFetch() {
    // 站点静态模式守卫：不发起任何动态接口请求（纯净静态产物可离线）
    if ((window.__WC_SITE_MODE || "auto") === "static") { return; }
    // http.js 在 dataLoaderScript 之前加载——window.__wc_http 应已就绪
    // 若未就绪（沙箱 eval 场景），降级到内联 fetch 保持测试 fetchStub 注入兼容
    var __http = window.__wc_http;
    if (!__http || typeof __http.request !== "function") {
      var __bu = window.__WC_API_BASE || "";
      var __fu = (apiUrl && /^https?:\\/\\//i.test(apiUrl)) ? apiUrl : (apiUrl ? (__bu ? __bu.replace(/\\/+$/, "") + (apiUrl.charAt(0) === "/" ? "" : "/") + apiUrl : apiUrl) : apiPath);
      var __hdrs = {};
      var __dh = window.__WC_DEFAULT_HEADERS || {}; for (var __dk in __dh) __hdrs[__dk] = __dh[__dk];
      if (apiHeadersRaw) { try { var __ex = JSON.parse(apiHeadersRaw); for (var __k2 in __ex) __hdrs[__k2] = __ex[__k2]; } catch(__e2){} }
      var __useA = authEnabled === null ? (window.__WC_AUTH_ENABLED || false) : (authEnabled === true);
      if (__useA) {
        var __sk = window.__WC_TOKEN_STORAGE || "localStorage";
        var __tk = null;
        try { __tk = __sk === "localStorage" ? localStorage.getItem(window.__WC_TOKEN_KEY || "auth_token") : (__sk === "sessionStorage" ? sessionStorage.getItem(window.__WC_TOKEN_KEY || "auth_token") : (window.__webcraft_memory_cache || {})[window.__WC_TOKEN_KEY || "auth_token"]); } catch(__e3){}
        if (__tk) __hdrs[window.__WC_TOKEN_HEADER || "Authorization"] = (window.__WC_TOKEN_PREFIX !== undefined ? window.__WC_TOKEN_PREFIX : "Bearer ") + __tk;
      }
      var __body = (apiBodyRaw && apiMethod !== "GET" && apiMethod !== "HEAD") ? apiBodyRaw : undefined;
      if (__body) __hdrs["Content-Type"] = "application/json";
${isPaging ? `      var __pn2 = null, __ps2 = null; try { __pn2 = WC_PAGE_EXPR(); __ps2 = WC_PAGE_SIZE_EXPR(); } catch(__e4){}
      if (__pn2 != null && __ps2 != null) {
        var __psIdx = __fu.indexOf("?");
        var __psJoin = __psIdx >= 0 ? "&" : "?";
        __fu = __fu + __psJoin + ${JSON.stringify(pageKey)} + "=" + encodeURIComponent(String(__pn2)) + "&" + ${JSON.stringify(sizeKey)} + "=" + encodeURIComponent(String(__ps2));
      }` : ""}
      ${o.onFetchStart ?? ""}
      fetch(__fu, { method: apiMethod, headers: __hdrs, body: __body }).then(function(__r) { if (!__r.ok) { ${o.statusVar ? `${o.statusVar} = __r.status + ": " + (__r.statusText || "");` : ""} return null; } return __r.json().catch(function(){ return __r.text(); }); }).then(function(__json) { if (__json == null) { ${o.onFetchFail ?? ""} return; } var __d = apiDataPath ? getNestedValue(__json, apiDataPath) : __json; if (apiMapping) { __d = __wcApplyMapping(__d, apiMapping); } if (__d == null) { ${o.onFetchFail ?? ""} return; } var data = __d, json = __json; ${o.onData.replace(/\$\{data\}/g, "__d")} }).catch(function(e) { ${o.statusVar ? `if (!${o.statusVar}) { var __em = String(e.message || e).match(/HTTP (\\d+)/); ${o.statusVar} = __em ? __em[1] + ': ' + String(e.message || e).replace(/^HTTP \\d+\\s*/, '').trim() : ''; }` : ""} ${o.onFetchError ?? ""} });
      return;
    }
    // http.request 分支：path 计算 + 分页参数
    var path = apiUrl && /^https?:\\/\\//i.test(apiUrl) ? apiUrl : (apiUrl || apiPath);
    if (!path) return;
${isPaging ? `    var __httpParams = null;
    try {
      var __pn = WC_PAGE_EXPR(); var __ps = WC_PAGE_SIZE_EXPR();
      if (__pn != null && __ps != null) {
        __httpParams = {};
        __httpParams[${JSON.stringify(pageKey)}] = __pn; __httpParams[${JSON.stringify(sizeKey)}] = __ps;
      }
    } catch(e) { __httpParams = null; }
` : `    var __httpParams = null;\n`}
    ${o.onFetchStart ?? ""}
    window.__wc_http.request(path, {
      method: apiMethod,
      data: (apiBodyRaw && apiMethod !== "GET" && apiMethod !== "HEAD") ? apiBodyRaw : undefined,
      headers: apiHeadersRaw ? apiHeadersRaw : undefined,
      auth: authEnabled === null ? undefined : authEnabled,
      responsePath: apiDataPath || undefined,
      params: __httpParams,
    }).then(function(res) {
      var data = res.data;
      // 数据源字段映射：别名追加（无映射恒等，零漂移）——与编辑端 useApiDataFetch 同语义
      if (apiMapping) { data = __wcApplyMapping(data, apiMapping); }
      // renderBody 的 json 形参：L1 只回抽取后的 data，无独立原始体 → 兜底同源
      var json = data;
      if (data == null) { ${o.onFetchFail ?? ""} return; }
      if (data != null) { ${o.onData} }
    }).catch(function(e) {
      ${o.statusVar ? `var __em = String(e.message || e); var __emM = __em.match(/HTTP (\\d+)/); ${o.statusVar} = __emM ? __emM[1] + ': ' + __em.replace(/^HTTP \\d+\\s*/, '').trim() : '';` : ""}
      ${o.onFetchError ?? ""}
    });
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

${apiDoFetch({ onFetchStart: o.onFetchStart, onData: "render(data, json);", onFetchFail: o.onFetchFail, onFetchError: o.onFetchError, paging: o.paging })}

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
  /** 数据源字段映射（同 dataLoaderScript.apiMapping） */
  apiMapping?: ResponseMappingItem[];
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
      onData: o.onData, paging: o.paging,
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
