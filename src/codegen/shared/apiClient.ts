/**
 * 共享 API 层 · 生成器（前后端分离）
 *
 * 让四种发布模板统一产出前端 API 骨架：
 *   - `.env`            环境配置（API 基地址、鉴权头/前缀），服务器地址不入代码
 *   - `src/api/http.*`  统一 http 客户端（拦截器：自动拼 base、注入 token、统一 JSON 与错误）
 *   - `src/api/index.*` 类型化业务接口入口
 *
 * 设计模式：Facade + 拦截器（Interceptor）+ 服务分层。
 * 运行期暴露 window.__wc_http，事件脚本（callApi）/ 表单提交 / 数据源统一走鉴权与相对路径。
 */

import { BUILTIN_BACKEND_DEPENDENT_TYPES } from "../../editor/data/backendRequirement";

/** .env 内容模板 */
export function buildEnvContent(): string {
  return [
    "# 环境变量 · 前端 API 配置（前后端分离：服务器地址不入代码）",
    "# API 基地址：相对路径走同源部署；可填 https://api.example.com 指向独立后端",
    "VITE_API_BASE_URL=",
    "",
    "# 鉴权头：注入 http 客户端（默认 Authorization Bearer）",
    "VITE_API_TOKEN_HEADER=Authorization",
    "VITE_API_TOKEN_PREFIX=Bearer ",
    "# 令牌存储位置与键名（localStorage / sessionStorage / memory）",
    "VITE_AUTH_STORAGE=localStorage",
    "VITE_AUTH_TOKEN_KEY=auth_token",
    "",
    "# 响应缓存 TTL（秒，0=不缓存；仅 GET 生效，内存缓存）",
    "VITE_API_CACHE_TTL=0",
    "",
    "# 凭证模式（omit / same-origin / include；跨域第三方 API 用 cookie 会话时填 include）",
    "VITE_API_CREDENTIALS=same-origin",
  ].join("\n");
}

/** Angular 标准环境文件（Angular CLI 不读 .env，环境配置走 src/environments/） */
export function buildAngularEnvironmentContent(): string {
  return [
    "/**",
    " * 环境配置 · web-craft 生成（Angular 标准模式：src/environments/）",
    " * Angular CLI 不加载 .env；改 base 地址请编辑此文件后重新构建。",
    " * 运行期 window.__WC_*（index.html 全局配置脚本）优先级低于此文件的显式非空值。",
    " */",
    "export const environment = {",
    "  production: true,",
    "  // API 基地址：留空走同源；或填 https://api.example.com 指向独立后端",
    "  apiBaseUrl: '',",
    "  // 鉴权头：注入 http 客户端（默认 Authorization Bearer）",
    "  tokenHeader: 'Authorization',",
    "  tokenPrefix: 'Bearer ',",
    "  // 令牌存储位置与键名（localStorage / sessionStorage / memory）",
    "  tokenStorage: 'localStorage',",
    "  tokenKey: 'auth_token',",
    "  // 响应缓存 TTL（秒，0=不缓存；仅 GET 生效，内存缓存）",
    "  cacheTtl: 0,",
    "  // 凭证模式（omit / same-origin / include；跨域第三方 API 用 cookie 会话时填 include）",
    "  credentials: 'same-origin',",
    "};",
    "",
  ].join("\n");
}

/** http 客户端源码（Fetch 封装 + 拦截器），lang 控制 TS/JS 语法，variant 控制配置来源 */
export function buildHttpClientSource(
  lang: "ts" | "js",
  variant: "vite" | "angular-env" = "vite",
): string {
  const ts = lang === "ts";

  // 配置解析：构建期配置（Vite .env / Angular environment）优先，运行期 window.__WC_* 兜底，最后默认值。
  // 注意：resolveUrl 只豁免绝对 URL（与事件层 callApi、数据层 __wc_buildUrl 行为一致），
  // 相对路径一律拼基地址——否则 .env 里配置的 base 对业务接口不生效。
  const configResolve = variant === "vite"
    ? [
        "const env = (typeof import.meta !== 'undefined' && (import.meta as any).env) || {};",
        "const cfg = {",
        "  base: env.VITE_API_BASE_URL || (typeof window !== 'undefined' && window.__WC_API_BASE) || '',",
        "  tokenHeader: env.VITE_API_TOKEN_HEADER || (typeof window !== 'undefined' && window.__WC_TOKEN_HEADER) || 'Authorization',",
        "  tokenPrefix: env.VITE_API_TOKEN_PREFIX !== undefined && env.VITE_API_TOKEN_PREFIX !== null && env.VITE_API_TOKEN_PREFIX !== '' ? env.VITE_API_TOKEN_PREFIX : ((typeof window !== 'undefined' && window.__WC_TOKEN_PREFIX !== undefined) ? window.__WC_TOKEN_PREFIX : 'Bearer '),",
        "  tokenStorage: env.VITE_AUTH_STORAGE || (typeof window !== 'undefined' && window.__WC_TOKEN_STORAGE) || 'localStorage',",
        "  tokenKey: env.VITE_AUTH_TOKEN_KEY || (typeof window !== 'undefined' && window.__WC_TOKEN_KEY) || 'auth_token',",
        "  cacheTtl: Number(env.VITE_API_CACHE_TTL !== undefined && env.VITE_API_CACHE_TTL !== '' ? env.VITE_API_CACHE_TTL : (typeof window !== 'undefined' ? window.__WC_CACHE_TTL : undefined)) || 0,",
        "  credentials: (env.VITE_API_CREDENTIALS || (typeof window !== 'undefined' && window.__WC_CREDENTIALS) || 'same-origin') as 'omit' | 'same-origin' | 'include',",
        "};",
      ]
    : [
        "const cfg = {",
        "  base: environment.apiBaseUrl || (typeof window !== 'undefined' && window.__WC_API_BASE) || '',",
        "  tokenHeader: environment.tokenHeader || (typeof window !== 'undefined' && window.__WC_TOKEN_HEADER) || 'Authorization',",
        "  tokenPrefix: environment.tokenPrefix || ((typeof window !== 'undefined' && window.__WC_TOKEN_PREFIX !== undefined) ? window.__WC_TOKEN_PREFIX : 'Bearer '),",
        "  tokenStorage: environment.tokenStorage || (typeof window !== 'undefined' && window.__WC_TOKEN_STORAGE) || 'localStorage',",
        "  tokenKey: environment.tokenKey || (typeof window !== 'undefined' && window.__WC_TOKEN_KEY) || 'auth_token',",
        "  cacheTtl: Number(environment.cacheTtl !== undefined ? environment.cacheTtl : (typeof window !== 'undefined' ? window.__WC_CACHE_TTL : undefined)) || 0,",
        "  credentials: (environment.credentials || (typeof window !== 'undefined' && window.__WC_CREDENTIALS) || 'same-origin') as 'omit' | 'same-origin' | 'include',",
        "};",
      ];

  const lines: string[] = [
    "/**",
    " * 统一 http 客户端 · web-craft 生成",
    " * 基于 Fetch，内置拦截器：相对路径拼基地址、自动注入鉴权头、JSON 序列化、统一错误。",
    variant === "vite"
      ? " * 配置来源：Vite .env（VITE_*）→ window.__WC_* 全局配置 → 默认值。"
      : " * 配置来源：src/environments/environment.ts → window.__WC_* 全局配置 → 默认值。",
    " * 暴露为 window.__wc_http，供事件/数据脚本走统一鉴权。",
    " */",
  ];
  if (variant === "angular-env") {
    lines.push("import { environment } from '../environments/environment';");
  }
  if (ts) {
    lines.push(
      "type ReqOptions = {",
      "  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';",
      "  params?: Record<string, string | number | boolean>;",
      "  data?: unknown;",
      "  headers?: Record<string, string>;",
      "  auth?: boolean;",
      "  responsePath?: string;",
      "  /** 凭证模式（跨域 cookie 会话）：缺省读全局配置（__WC_CREDENTIALS / .env） */",
      "  credentials?: 'omit' | 'same-origin' | 'include';",
      "  /** 响应缓存 TTL（秒）：仅 GET 生效，0=不缓存；缺省读全局配置 */",
      "  cacheTtl?: number;",
      "};",
      "type HttpResponse<T = unknown> = { ok: boolean; status: number; data: T };",
    );
  }
  // 函数签名：TS 变体带完整类型注解（产物需通过 tsc --strict），JS 变体保持无注解
  const sig = (tsSig: string, jsSig: string) => (ts ? tsSig : jsSig);
  const memoryCacheRead = ts
    ? "    else if (cfg.tokenStorage === 'memory') raw = (window as any).__webcraft_memory_cache?.[cfg.tokenKey];"
    : "    else if (cfg.tokenStorage === 'memory') raw = (window.__webcraft_memory_cache || {})[cfg.tokenKey];";

  lines.push(
    ...configResolve,
    "",
    // GET 响应内存缓存（TTL 语义见 request 内注释；仅页面会话内有效，不做持久化）
    sig(
      "const __wcRespCache: Record<string, { t: number; v: HttpResponse }> = {};",
      "var __wcRespCache = {};",
    ),
    "",
    sig("function resolveUrl(path: string, options: ReqOptions): string {", "function resolveUrl(path, options) {"),
    "  let url = path || '';",
    "  // 仅绝对 URL 豁免拼基地址；相对路径（含 /api/*）一律拼，保证 base 配置生效",
    "  if (!/^(https?:)?\\/\\//i.test(url)) {",
    "    url = cfg.base + (url.startsWith('/') ? '' : '/') + url;",
    "  }",
    "  if (options.params) {",
    "    const params = options.params;",
    "    const qs = Object.keys(params).map((k) => k + '=' + encodeURIComponent(String(params[k])));",
    "    url = url.indexOf('?') >= 0 ? url + '&' + qs.join('&') : url + '?' + qs.join('&');",
    "  }",
    "  return url;",
    "}",
    "",
    sig("function buildHeaders(options: ReqOptions): Record<string, string> {", "function buildHeaders(options) {"),
    "  const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});",
    "  if (options.auth !== false) {",
    "    // force = 组件显式 auth:true —— 无视全局开关强制注入（与编辑端 useAuth 三态同口径）",
    sig("    const token = getToken(options.auth === true);", "    var token = getToken(options.auth === true);"),
    "    if (token && token.header) headers[token.header] = token.value;",
    "  }",
    "  return headers;",
    "}",
    "",
    sig("function getToken(force?: boolean): { header: string; value: string } | null {", "function getToken(force) {"),
    "  if (typeof window === 'undefined') return null;",
    "  // 外部注入入口（编辑器或登录流可覆盖），避免与自身暴露的 window.__wc_getToken 递归",
    "  if (typeof window.__wc_externalGetToken === 'function') return window.__wc_externalGetToken();",
    "  let raw: string | null = null;",
    "  try {",
    "    if (cfg.tokenStorage === 'sessionStorage') raw = window.sessionStorage.getItem(cfg.tokenKey);",
    memoryCacheRead,
    "    else raw = window.localStorage.getItem(cfg.tokenKey);",
    "  } catch { return null; }",
    "  if (raw) return { header: cfg.tokenHeader, value: cfg.tokenPrefix + raw };",
    "  // 无登录会话时回落全局静态凭证（globalConfig 注入 __WC_STATIC_AUTH：Bearer/API Key）。",
    "  // 门控与编辑端 injectStaticAuthHeaders 同口径：跟随全局 __WC_AUTH_ENABLED（组件显式 auth:true 可强制），",
    "  // 开关关着时不发凭证 —— 否则编辑器不发、产物却发的跨端漂移（2026-12-22 复盘修复）。",
    sig(
      "  const authOn = force === true || (window as any).__WC_AUTH_ENABLED !== false;",
      "  var authOn = force === true || window.__WC_AUTH_ENABLED !== false;",
    ),
    sig("  const staticAuth = (window as any).__WC_STATIC_AUTH;", "  var staticAuth = window.__WC_STATIC_AUTH;"),
    "  if (authOn && staticAuth && staticAuth.value) return { header: staticAuth.header, value: (staticAuth.prefix || '') + staticAuth.value };",
    "  return null;",
    "}",
    "",
    sig("async function request(path: string, options: ReqOptions): Promise<HttpResponse> {", "async function request(path, options) {"),
    "  const method = (options.method || 'GET').toUpperCase();",
    // 响应缓存：GET + TTL > 0 时同 URL 直接复用内存响应（轮询取数减载）；调用方可逐请求覆盖
    sig("  const cacheTtl = Number(options.cacheTtl !== undefined ? options.cacheTtl : cfg.cacheTtl) || 0;", "  var cacheTtl = Number(options.cacheTtl !== undefined ? options.cacheTtl : cfg.cacheTtl) || 0;"),
    sig("  const cacheable = method === 'GET' && cacheTtl > 0;", "  var cacheable = method === 'GET' && cacheTtl > 0;"),
    sig("  let cacheKey = '';", "  var cacheKey = '';"),
    "  if (cacheable) {",
    "    cacheKey = method + ' ' + resolveUrl(path, options);",
    "    const hit = __wcRespCache[cacheKey];",
    "    if (hit && Date.now() - hit.t < cacheTtl * 1000) return hit.v;",
    "  }",
    ts ? "  const init: RequestInit = {" : "  const init = {",
    ts ? "    method: method as RequestInit['method']," : "    method: method,",
    "    headers: buildHeaders(options),",
    ts
      ? "    credentials: (options.credentials || cfg.credentials) as RequestInit['credentials'],"
      : "    credentials: options.credentials || cfg.credentials,",
    "  };",
    "  if (options.data && method !== 'GET') init.body = JSON.stringify(options.data);",
    // 失败重试：全局 __WC_RETRY（globalConfig 注入）；网络异常/超时/5xx/429 可重试，4xx 不重试
    sig(
      "  const retryCfg = (typeof window !== 'undefined' ? (window as any).__WC_RETRY : null) || { attempts: 0, backoffMs: 1000 };",
      "  var retryCfg = (typeof window !== 'undefined' ? window.__WC_RETRY : null) || { attempts: 0, backoffMs: 1000 };",
    ),
    "  const totalAttempts = 1 + Math.max(0, Math.min(3, Number(retryCfg.attempts) || 0));",
    "  const backoffMs = Math.max(100, Number(retryCfg.backoffMs) || 1000);",
    sig("  let lastFailure: unknown = null;", "  var lastFailure = null;"),
    "  for (let attempt = 0; attempt < totalAttempts; attempt++) {",
    "    if (attempt > 0) await new Promise((r) => setTimeout(r, backoffMs));",
    "    try {",
    "      const res = await fetch(resolveUrl(path, options), init);",
    "      if (!res.ok) {",
    "        if ((res.status >= 500 || res.status === 429) && attempt < totalAttempts - 1) {",
    "          lastFailure = new Error('HTTP ' + res.status);",
    "          continue;",
    "        }",
    "        throw new Error('HTTP ' + res.status);",
    "      }",
    sig("      let payload: any = null;", "      var payload = null;"),
    "      if (res.status !== 204) payload = await res.json().catch(() => res.text());",
    sig("      let extracted: any = payload;", "      var extracted = payload;"),
    "      if (options.responsePath && payload != null) {",
    "        const segs = String(options.responsePath).split('.');",
    "        for (const seg of segs) { if (extracted != null) extracted = extracted[seg]; }",
    "      }",
    "      const result = { ok: true, status: res.status, data: extracted };",
    "      if (cacheable) __wcRespCache[cacheKey] = { t: Date.now(), v: result };",
    "      return result;",
    "    } catch (e) {",
    "      lastFailure = e;",
    "      if (attempt >= totalAttempts - 1) throw e;",
    "    }",
    "  }",
    "  throw lastFailure instanceof Error ? lastFailure : new Error(String(lastFailure));",
    "}",
    "",
    "export const http = {",
    ts
      ? "  get: (path: string, opts?: ReqOptions) => request(path, Object.assign({}, opts, { method: 'GET' })),"
      : "  get: (path, opts) => request(path, Object.assign({}, opts, { method: 'GET' })),",
    ts
      ? "  post: (path: string, data?: unknown, opts?: ReqOptions) => request(path, Object.assign({}, opts, { method: 'POST', data })),"
      : "  post: (path, data, opts) => request(path, Object.assign({}, opts, { method: 'POST', data })),",
    ts
      ? "  put: (path: string, data?: unknown, opts?: ReqOptions) => request(path, Object.assign({}, opts, { method: 'PUT', data })),"
      : "  put: (path, data, opts) => request(path, Object.assign({}, opts, { method: 'PUT', data })),",
    ts
      ? "  del: (path: string, opts?: ReqOptions) => request(path, Object.assign({}, opts, { method: 'DELETE' })),"
      : "  del: (path, opts) => request(path, Object.assign({}, opts, { method: 'DELETE' })),",
    "  request: request",
    "};",
    "",
    "if (typeof window !== 'undefined') {",
    "  window.__wc_http = http;",
    "  window.__wc_getToken = getToken;",
    "  window.__wc_buildUrl = resolveUrl;",
    "}",
    "",
    "export default http;",
    "",
  );

  if (ts) {
    lines.push(
      "declare global {",
      "  interface Window {",
      "    __wc_http: typeof http;",
      "    __WC_API_BASE?: string;",
      "    __WC_TOKEN_HEADER?: string;",
      "    __WC_TOKEN_PREFIX?: string | undefined;",
      "    __WC_TOKEN_STORAGE?: string;",
      "    __WC_TOKEN_KEY?: string;",
      "    __WC_CACHE_TTL?: number;",
      "    __WC_CREDENTIALS?: 'omit' | 'same-origin' | 'include';",
      "    __WC_STATIC_AUTH?: { header: string; prefix: string; value: string } | null;",
      "    __WC_RETRY?: { attempts: number; backoffMs: number } | null;",
      "    __wc_getToken: (force?: boolean) => { header: string; value: string } | null;",
      "    __wc_buildUrl: (path: string, options?: any) => string;",
      "    __wc_externalGetToken?: () => { header: string; value: string } | null;",
      "  }",
      "}",
      "export {};",
    );
  }
  return lines.join("\n");
}

/**
 * 静态站专用 http 客户端（非模块版，IIFE 暴露 window.__wc_http）
 * 无构建步骤、无 ES module，直接以 <script src="assets/js/http.js"> 加载。
 * 读取 window.__WC_* 全局配置（由 globalConfig 脚本注入），走统一鉴权 + 相对路径拼 base。
 */
export function buildStaticHttpClientSource(): string {
  return [
    `/*`,
    ` * 统一 http 客户端 · web-craft 生成（静态站版）`,
    ` * 拦截器：相对路径拼基地址、自动注入鉴权头、JSON 序列化、统一错误。`,
    ` * 配置源为全局 window.__WC_*（见 index.html <head> 的 globalConfig 脚本）。`,
    ` * 暴露 window.__wc_http.request，供事件/数据脚本 callApi 走统一鉴权。`,
    ` */`,
    `(function (global) {`,
    `  var BASE_URL = global.__WC_API_BASE || '';`,
    `  var CACHE_TTL = Number(global.__WC_CACHE_TTL) || 0;`,
    `  var CREDENTIALS = global.__WC_CREDENTIALS || 'same-origin';`,
    `  var __wcRespCache = {};`,
    ``,
    `  function buildHeaders(options) {`,
    `    var headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});`,
    `    if (options.auth !== false) {`,
    `      // force = 组件显式 auth:true —— 无视全局开关强制注入（与编辑端 useAuth 三态同口径）`,
    `      var token = getToken(options.auth === true);`,
    `      if (token && token.header) headers[token.header] = token.value;`,
    `    }`,
    `    return headers;`,
    `  }`,
    ``,
    `  function getToken(force) {`,
    `    // 外部注入入口（编辑器或登录流可覆盖），避免与自身暴露的 __wc_getToken 递归`,
    `    if (typeof global.__wc_externalGetToken === 'function') return global.__wc_externalGetToken();`,
    `    var storage = global.__WC_TOKEN_STORAGE || 'localStorage';`,
    `    var key = global.__WC_TOKEN_KEY || 'auth_token';`,
    `    var header = global.__WC_TOKEN_HEADER || 'Authorization';`,
    `    var pfx = global.__WC_TOKEN_PREFIX !== undefined ? global.__WC_TOKEN_PREFIX : 'Bearer ';`,
    `    var raw = null;`,
    `    try {`,
    `      if (storage === 'sessionStorage') raw = global.sessionStorage.getItem(key);`,
    `      else if (storage === 'memory') raw = (global.__webcraft_memory_cache || {})[key];`,
    `      else raw = global.localStorage.getItem(key);`,
    `    } catch (e) { return null; }`,
    `    if (raw) return { header: header, value: pfx + raw };`,
    `    // 无登录会话时回落全局静态凭证（globalConfig 注入 __WC_STATIC_AUTH：Bearer/API Key）。`,
    `    // 门控与编辑端 injectStaticAuthHeaders 同口径：跟随全局 __WC_AUTH_ENABLED（组件显式 auth:true 可强制），`,
    `    // 开关关着时不发凭证 —— 否则编辑器不发、产物却发的跨端漂移（2026-12-22 复盘修复）。`,
    `    var authOn = force === true || global.__WC_AUTH_ENABLED !== false;`,
    `    var sa = global.__WC_STATIC_AUTH;`,
    `    if (authOn && sa && sa.value) return { header: sa.header, value: (sa.prefix || '') + sa.value };`,
    `    return null;`,
    `  }`,
    ``,
    `  function resolveUrl(path, options) {`,
    `    var url = path || '';`,
    `    // 仅绝对 URL 豁免拼基地址；相对路径（含 /api/*）一律拼，与模块版行为一致`,
    `    if (!/^(https?:)?\\/\\//i.test(url)) {`,
    `      url = BASE_URL + (url.charAt(0) === '/' ? '' : '/') + url;`,
    `    }`,
    `    if (options.params) {`,
    `      var qs = Object.keys(options.params).map(function (k) {`,
    `        return k + '=' + encodeURIComponent(String(options.params[k]));`,
    `      });`,
    `      url = url.indexOf('?') >= 0 ? url + '&' + qs.join('&') : url + '?' + qs.join('&');`,
    `    }`,
    `    return url;`,
    `  }`,
    ``,
    `  async function request(path, options) {`,
    `    options = options || {};`,
    `    var method = (options.method || 'GET').toUpperCase();`,
    `    var cacheTtl = Number(options.cacheTtl !== undefined ? options.cacheTtl : CACHE_TTL) || 0;`,
    `    var cacheable = method === 'GET' && cacheTtl > 0;`,
    `    var cacheKey = '';`,
    `    if (cacheable) {`,
    `      cacheKey = method + ' ' + resolveUrl(path, options);`,
    `      var hit = __wcRespCache[cacheKey];`,
    `      if (hit && Date.now() - hit.t < cacheTtl * 1000) return hit.v;`,
    `    }`,
    `    var init = { method: method, headers: buildHeaders(options), credentials: options.credentials || CREDENTIALS };`,
    `    if (options.data && method !== 'GET') init.body = JSON.stringify(options.data);`,
    `    var retryCfg = global.__WC_RETRY || { attempts: 0, backoffMs: 1000 };`,
    `    var totalAttempts = 1 + Math.max(0, Math.min(3, Number(retryCfg.attempts) || 0));`,
    `    var backoffMs = Math.max(100, Number(retryCfg.backoffMs) || 1000);`,
    `    for (var attempt = 0; attempt < totalAttempts; attempt++) {`,
    `      if (attempt > 0) await new Promise(function (r) { setTimeout(r, backoffMs); });`,
    `      try {`,
    `        var res = await fetch(resolveUrl(path, options), init);`,
    `        if (!res.ok) {`,
    `          // 5xx/429 可重试；4xx 客户端错误不重试（重试治不好）`,
    `          if ((res.status >= 500 || res.status === 429) && attempt < totalAttempts - 1) continue;`,
    `          throw new Error('HTTP ' + res.status);`,
    `        }`,
    `        var payload = null;`,
    `        if (res.status !== 204) payload = await res.json().catch(function () { return res.text(); });`,
    `        var extracted = payload;`,
    `        if (options.responsePath && payload != null) {`,
    `          var segs = String(options.responsePath).split('.');`,
    `          for (var i = 0; i < segs.length; i++) { if (extracted != null) extracted = extracted[segs[i]]; }`,
    `        }`,
    `        var result = { ok: true, status: res.status, data: extracted };`,
    `        if (cacheable) __wcRespCache[cacheKey] = { t: Date.now(), v: result };`,
    `        return result;`,
    `      } catch (e) {`,
    `        if (attempt >= totalAttempts - 1) throw e;`,
    `      }`,
    `    }`,
    `    throw new Error('HTTP request failed');`,
    `  }`,
    ``,
    `  global.__wc_http = {`,
    `    get: function (path, opts) { return request(path, Object.assign({}, opts, { method: 'GET' })); },`,
    `    post: function (path, data, opts) { return request(path, Object.assign({}, opts, { method: 'POST', data: data })); },`,
    `    put: function (path, data, opts) { return request(path, Object.assign({}, opts, { method: 'PUT', data: data })); },`,
    `    del: function (path, opts) { return request(path, Object.assign({}, opts, { method: 'DELETE' })); },`,
    `    request: request`,
    `  };`,
    `  global.__wc_getToken = getToken;`,
    `  global.__wc_buildUrl = resolveUrl;`,
    `})(window);`,
    ``,
  ].join("\n");
}

/**
 * api 入口源码（类型化业务接口）
 *
 * 从编辑器真实数据源自动扫描生成：遍历 scene.views[].components[]，
 * 收集所有 dataMode="api" 的组件，去重 apiPath/apiUrl 后按路径语义分组。
 *
 * 无数据源时回退为极简骨架（只导出 http）。
 */
export function buildApiIndexSource(
  _lang: "ts" | "js" = "ts",
  scene?: unknown,
): string {
  const ts = _lang === "ts";
  const lines: string[] = [
    "/**",
    " * API 入口 · web-craft 生成",
    " * 三层分离：",
    " *   L1  Transport  — http（拦截器：拼 base/注入 token/JSON/错误）",
    " *   L2  业务接口  — 本文件（按模块导出函数）",
    " *   L3  消费层    — pages/*.vue / scripts/* 只调这里，不直接 fetch",
    " *",
    " * 新增业务接口在此按模块扩展（如 metricApi / chartApi）。",
    " * 基础 http 方法：http.get / http.post / http.put / http.del / http.request",
    " */",
    "",
  ];

  // ── 从 scene 扫描数据源 ──
  const endpoints = collectApiEndpoints(scene);

  if (endpoints.size === 0) {
    // 无数据源 → 回退极简骨架（不暴露假占位 userApi）。
    // 注意：不输出任何"未使用的类型/变量/import"（产物模板 build 跑 tsc，
    // noUnusedLocals 会直接报错 TS6133/TS6196 → npm run build 失败）
    lines.push(
      "// 当前场景无 API 数据源。http 客户端已就绪，需要业务接口时再引入：import http from './http'",
    );
  } else {
    // 有数据源时 http 才真正被使用（无使用 import 会触发 tsc TS6133）。
    // HttpFn 供下方 Parameters<HttpFn['get']>[1] 引用 — 只有此分支会用到，
    // 无数据源骨架绝不能输出它（否则 tsc noUnusedLocals 报 TS6196）。
    lines.push(
      "import http from './http';",
      "",
      ...(ts ? ["type HttpFn = typeof http;", ""] : []),
    );
    // 按首段路径分组，生成业务 API 对象
    const modules = groupEndpointsByModule(endpoints);
    for (const [moduleName, list] of Object.entries(modules)) {
      const ucName = toPascal(moduleName);
      lines.push(`export const ${ucName}Api = {`);
      for (const ep of list) {
        const fnName = ep.fnName;
        const pathArg = ep.requiresId
          ? ts
            ? `(id: string | number, opts?: Parameters<HttpFn['get']>[1])`
            : "(id, opts)"
          : ts
          ? `(opts?: Parameters<HttpFn['get']>[1])`
          : "(opts)";
        const pathExpr = ep.requiresId
          ? `'${ep.path}/' + id`
          : `'${ep.path}'`;
        const methodCall = (ep.method || "GET").toUpperCase() === "GET"
          ? `http.get(${pathExpr}${ep.requiresId ? ", undefined" : ""}, opts)`
          : `http.post(${pathExpr}, undefined, opts)`;
        lines.push(`  ${fnName}: ${pathArg} => ${methodCall},`);
      }
      lines.push("};", "");
    }
  }

  return lines.join("\n");
}

/**
 * 业务 API 模块目录形态预留（L2 按域拆分）+ 数据模型类型集中地。
 *
 * 为什么 scaffold 就落这两个文件：接口一多，全堆在 index.ts 里再重构的成本
 * 远高于一开始就给目录 —— 「接口多起来往哪放、模型类型放哪」要有开箱即用的答案。
 *
 * 内容刻意保持"零使用"安全：只含注释样板与**导出的**类型（导出项不会触发
 * 产物模板 tsc noUnusedLocals 的 TS6133/TS6196，npm run build 不受影响）。
 */
export function buildApiModuleSkeleton(lang: "ts" | "js"): {
  modulePath: string; moduleContent: string; typesPath: string; typesContent: string;
} {
  const ts = lang === "ts";
  return {
    modulePath: ts ? "src/api/modules/example.ts" : "src/api/modules/example.js",
    moduleContent: [
      "/**",
      " * 业务接口模块样板 · web-craft 生成",
      " *",
      " * L2 按域拆分的目录约定：一个业务域一个文件（user.ts / order.ts / metric.ts ...），",
      " * 统一从 src/api/index.ts re-export，消费层（pages / scripts）只 import index。",
      " *",
      " * 样板（去掉注释即用）—— 全部走 L1 统一客户端，禁止直接 fetch：",
      " *",
      " *   import http from '../http';",
      " *",
      " *   export const exampleApi = {",
      " *     list:   (opts?: Record<string, unknown>) => http.get('/example/items', undefined, opts),",
      " *     detail: (id: string | number) => http.get('/example/items/' + id),",
      " *     create: (data: unknown) => http.post('/example/items', data),",
      " *   };",
      " */",
      "",
    ].join("\n"),
    typesPath: ts ? "src/types/index.ts" : "src/types/index.js",
    typesContent: [
      "/**",
      " * 数据模型类型集中地 · web-craft 生成",
      " *",
      " * 接口返回的业务对象类型统一定义在此（User / Order / Metric ...），",
      " * 供 src/api/** 与消费层共用；API 层函数用泛型把类型接到 http 上：",
      " *",
      " *   import type { User } from '../../types';",
      " *   http.get<User[]>('/users')",
      " *",
      " * 通用响应包络样板（按后端实际形状调整，或删除）：",
      " */",
      ...(ts
        ? [
            "",
            "export interface ApiResponse<T = unknown> {",
            "  code: number;",
            "  message: string;",
            "  data: T;",
            "}",
            "",
          ]
        : [
            "",
            "/** JS 项目无编译期类型：建议配 JSDoc @typedef 在此集中描述数据形状。 */",
            "",
          ]),
    ].join("\n"),
  };
}

// ── 辅助：扫描 scene 里的 API 端点 ──
export function collectApiEndpoints(scene: unknown): Set<{ path: string; method: string; fnName: string; requiresId: boolean }> {
  const set = new Set<{ path: string; method: string; fnName: string; requiresId: boolean }>();
  if (!scene || typeof scene !== "object") return set;
  const s = scene as any;

  const views: any[] = Array.isArray(s.views) ? s.views : [];
  const sourceDescs = new Map<string, { apiPath?: string; apiUrl?: string; apiMethod?: string }>();

  // 先扫全局 dataSources（SceneDataSource 扁平结构 + 旧 type 字段兼容）
  const globalSources: any[] = Array.isArray(s.dataSources) ? s.dataSources : [];
  for (const ds of globalSources) {
    if (!ds) continue;
    const isApi = ds.dataMode === "api" || ds.type === "api";
    if (!isApi) continue;
    // 扁平结构：ds.apiUrl / ds.apiPath / ds.apiMethod；嵌套结构：ds.config.apiUrl ...
    const cfg = ds.config ?? {};
    sourceDescs.set(String(ds.id), {
      apiPath: ds.apiPath ?? cfg.apiPath ?? ds.path,
      apiUrl: ds.apiUrl ?? cfg.apiUrl ?? ds.url,
      apiMethod: ds.apiMethod ?? cfg.apiMethod ?? ds.method ?? "GET",
    });
  }

  for (const v of views) {
    const comps: any[] = Array.isArray(v?.components) ? v.components : [];
    for (const c of comps) {
      const cfg = (c?.config ?? {}) as Record<string, unknown>;
      const apiUrl = String(cfg.apiUrl ?? "");
      const apiPath = String(cfg.apiPath ?? "");
      const apiMethod = String(cfg.apiMethod ?? "GET");

      // 组件 dataSourceId 命中全局源 → 用全局源
      const dsId = cfg.dataSourceId != null ? String(cfg.dataSourceId) : "";
      const ds = sourceDescs.get(dsId);

      let finalPath = ds?.apiPath || apiPath || apiUrl;
      const finalMethod = ds?.apiMethod || apiMethod;

      // 只收相对路径（绝对 URL 不拼 base，也不需要生成函数）
      if (!finalPath || /^https?:\/\//i.test(finalPath)) continue;
      if (!finalPath.startsWith("/")) finalPath = "/" + finalPath;

      // 去尾斜杠、去 .json
      finalPath = finalPath.replace(/\/+$/, "").replace(/\.json$/, "");
      if (!finalPath) continue;

      // 推断函数名（路径最后一段）
      const segs = finalPath.split("/").filter(Boolean);
      const lastSeg = segs[segs.length - 1] ?? "data";
      const fnBase = lastSeg.replace(/[^a-zA-Z0-9]/g, "_").replace(/^[0-9]/, "_");
      const requiresId = /\/:[a-zA-Z]+$/.test(finalPath) || /\/\{id\}$/.test(finalPath);
      const cleanPath = finalPath.replace(/\/:[a-zA-Z]+$/, "/{id}").replace(/\/\{id\}$/, "/{id}");
      const fnName = (finalMethod.toUpperCase() === "GET" ? "get" : finalMethod.toLowerCase()) + "_" + fnBase;

      set.add({ path: cleanPath, method: finalMethod, fnName, requiresId });
    }
  }

  return set;
}

// ── 辅助：按首段路径分组成模块 ──
function groupEndpointsByModule(
  endpoints: Set<{ path: string; method: string; fnName: string; requiresId: boolean }>,
): Record<string, { path: string; method: string; fnName: string; requiresId: boolean }[]> {
  const groups: Record<string, { path: string; method: string; fnName: string; requiresId: boolean }[]> = {};
  for (const ep of endpoints) {
    const firstSeg = ep.path.split("/").filter(Boolean)[0] ?? "data";
    (groups[firstSeg] ||= []).push(ep);
  }
  return groups;
}

function toPascal(s: string): string {
  return s
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join("") || "Api";
}

/**
 * 根据 scene 内容自动推断站点运行模式
 *
 * 逻辑：扫全局 dataSources、所有组件的 dataMode、后端依赖组件（backendRequirement 声明表）
 * 与表单提交配置。
 *   - 有任何 API 数据源 → "dynamic"（需要后端 API）
 *   - 有任何后端依赖组件（auth-guard / auth-login-form，见
 *     editor/data/backendRequirement.BUILTIN_BACKEND_DEPENDENT_TYPES）→ "dynamic"（组件联动需要后端）
 *   - 有任何组件配置了提交地址（form-container 的 submitUrl）→ "dynamic"（提交动作需要后端；
 *     未配提交地址的表单容器是纯前端收集/校验，不据此推断）
 *   - 全部是静态数据 → "static"（纯离线产物）
 *
 * 调用时机：codegen 生成 scaffold 时，当用户 siteMode 为 "auto"（默认）使用此推断。
 */
export function inferSiteMode(scene: unknown): "static" | "dynamic" {
  const s = scene as any;
  if (!s || typeof s !== "object") return "static";

  // 1. 全局 dataSources 有 api 类型 → dynamic
  const globalSources: any[] = Array.isArray(s.dataSources) ? s.dataSources : [];
  for (const ds of globalSources) {
    if (ds && (ds.dataMode === "api" || ds.type === "api")) return "dynamic";
  }

  // 2. 组件 dataMode="api" 或绑了 api 数据源 → dynamic
  const views: any[] = Array.isArray(s.views) ? s.views : [];
  const apiSourceIds = new Set(
    globalSources
      .filter((ds) => ds && (ds.dataMode === "api" || ds.type === "api"))
      .map((ds) => String(ds.id)),
  );

  // 2b. 全局组件（挂在 SceneDSL.globalComponents 上的组件，如全局导航）也算 ——
  // 漏扫会让「编辑器判定动态 / codegen 判定静态」两条路给出不同答案（闭环裂缝）。
  const allComps: any[] = [...(Array.isArray(s.globalComponents) ? s.globalComponents : [])];
  for (const v of views) {
    const comps: any[] = Array.isArray(v?.components) ? v.components : [];
    allComps.push(...comps);
  }

  for (const c of allComps) {
    const cfg = (c?.config ?? {}) as Record<string, unknown>;
    const dataMode = String(cfg.dataMode ?? "static");
    if (dataMode === "api") return "dynamic";
    const dsId = cfg.dataSourceId != null ? String(cfg.dataSourceId) : "";
    if (dsId && apiSourceIds.has(dsId)) return "dynamic";
    // 2c. 后端依赖组件（认证联动）：组件语义离了后端不成立，auto 站据此推断为 dynamic
    //（BUILTIN_BACKEND_DEPENDENT_TYPES 为单一真源，注册处声明与推断共用一张表）
    if (c?.type && c.type in BUILTIN_BACKEND_DEPENDENT_TYPES) return "dynamic";
    // 2d. 表单提交配置（submitUrl）是可选的后端依赖：配了才算 API 站点证据；
    // 未配提交地址的表单容器（纯收集/校验/GET 跳转）不推断
    const submitUrl = typeof cfg.submitUrl === "string" ? cfg.submitUrl.trim() : "";
    if (submitUrl) return "dynamic";
  }

  return "static";
}