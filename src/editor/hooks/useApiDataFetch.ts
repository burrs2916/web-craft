/**
 * useApiDataFetch — 统一的数据获取 Hook
 *
 * 所有组件通过此 Hook 接入数据，支持：
 *   - 静态数据模式（dataMode: "static"）：直接返回 staticData，不发请求
 *   - API 动态数据模式（dataMode: "api"）：fetch + base URL 拼接 + 认证注入 + 轮询
 *
 * 认证逻辑：
 *   - authEnabled === true  → 始终注入认证 header
 *   - authEnabled === false → 始终不注入
 *   - authEnabled === null  → 跟随全局 apiConfig.authEnabled（默认 false）
 *
 * URL 拼接规则（与发布端 codegen `__wc_buildUrl` 严格一致）：
 *   - apiUrl 以 http:// 或 https:// 开头 → 直接使用（跳过 baseUrl 拼接）
 *   - apiUrl 有值但不以 http 开头 → 作为路径，与 baseUrl 拼接（baseUrl 为空则原样返回）
 *   - apiPath 有值 → 与 baseUrl 拼接（baseUrl 为空则原样返回）
 *   - apiUrl 与 apiPath 均为空 → 返回 baseUrl 本身（未配置则为空串）
 */

import i18n from "../../core/i18n";
import { useState, useEffect, useCallback, useRef } from "react";
import { useWebsiteAuthStore } from "../../store/websiteAuthStore";
import { useEditorStore } from "../../store/editorStore";
import { resolveEffectiveDataConfig, type EffectiveSourceShape } from "../../shared/resolveDataConfig";
import { applyResponseMapping, normalizeResponseMapping, getPathValue } from "../../shared/responseMapping";
import { appendPagingQuery } from "../data/paginationLink";
import type { SceneApiConfig, SceneStaticAuth } from "../../types/scene";
import { resolveActiveBaseUrl } from "../../types/scene";

/* ──────────────────────────────────────────────
 * 类型定义
 * ────────────────────────────────────────────── */
export interface ApiDataFetchConfig {
  /** 数据模式 */
  dataMode?: "static" | "api";
  /** 静态数据 */
  staticData?: unknown;
  /** API 路径，与全局 baseUrl 拼接 */
  apiPath?: string;
  /** 完整 URL（以 http 开头时跳过 baseUrl 拼接），优先级高于 apiPath */
  apiUrl?: string;
  /** 请求方法 */
  apiMethod?: "GET" | "POST";
  /** POST 请求体（JSON 字符串或对象） */
  apiBody?: unknown;
  /** 组件级额外 headers（JSON 字符串或对象） */
  apiHeaders?: unknown;
  /** 轮询间隔（秒），0 = 只拉取一次 */
  apiInterval?: number;
  /** 响应取值路径，如 "data.metrics.cpu" */
  apiDataPath?: string;
  /** 是否注入认证 header：true=启用, false=禁用, null=跟随全局 */
  authEnabled?: boolean | null;
  /** 绑定的全局数据源 id：非空时以该数据源配置覆盖本组件自带的 dataMode/staticData/api* */
  dataSourceId?: string;
  /** 数据源字段映射（绑定全局源时由 resolveEffectiveDataConfig 透传） */
  responseMapping?: import("../../shared/responseMapping").ResponseMappingItem[];
  /**
   * 服务端分页：翻页要重新请求时把页码交给本 hook —— 拼进 URL 的参数名与发布端
   * 同一个口径（editor/data/paginationLink 的 PAGE_QUERY_KEY/PAGE_SIZE_QUERY_KEY）。
   * 两个值**同时为 undefined** 时不参与依赖，避免老组件因为前端切页被无谓重取。
   */
  page?: number | null;
  pageSize?: number | null;
  /** 服务端分页查询参数名（缺省 = page/pageSize 老口径，与发布端 readPageParamKeys 同一份） */
  pageParam?: string;
  pageSizeParam?: string;
}

export interface ApiDataFetchResult<T = unknown> {
  /** 当前数据值 */
  data: T | null;
  /** 是否正在加载 */
  loading: boolean;
  /** 错误信息 */
  error: string | null;
  /** 是否因站点静态模式被禁用（动态接口不发起请求） */
  blocked: boolean;
  /** 手动重新拉取 */
  refetch: () => void;
}

/* ──────────────────────────────────────────────
 * 工具函数
 * ────────────────────────────────────────────── */

/** 从嵌套对象按点号路径取值 */
function getNestedValue(obj: unknown, path: string): unknown {
  if (!path || !obj) return undefined;
  const parts = path.split(".");
  let cur: unknown = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

/** 是否是被主动取消/超时导致的中断（而非网络层失败） */
function isAbortError(err: unknown): boolean {
  return err instanceof DOMException ? err.name === "AbortError" : (err as { name?: string } | null)?.name === "AbortError";
}

/**
 * GET 响应内存缓存（编辑端预览）。
 * 语义与发布端 __wc_http 的 __wcRespCache 严格一致：全局 apiConfig.cacheTtl（秒）> 0 时，
 * TTL 内同 method+URL+body+auth 直接复用上次响应；手动 refetch 强制绕过并回写。
 * 仅页面会话内存态，不做持久化。
 */
const responseCache = new Map<string, { t: number; data: unknown }>();

/** 安全解析 JSON 字符串，失败时返回 fallback（对象原样返回，兼容 map-editor 存储的对象形态） */
export function safeParseJSON(value: unknown, fallback: unknown): unknown {
  if (value == null || value === "") return fallback;
  if (typeof value === "object") return value;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return value;
}

/**
 * 构建 URL：apiUrl 优先，其次 baseUrl + apiPath
 *
 * 与发布端 codegen 运行时 __wc_buildUrl 完全一致的拼接规则：
 *   - apiUrl 为完整 http(s) URL → 直接使用，跳过 baseUrl 拼接
 *   - apiUrl 为相对路径 → 与 baseUrl 拼接（baseUrl 未配置时原样返回）
 *   - apiPath 有值 → 与 baseUrl 拼接（baseUrl 未配置时原样返回）
 *   - apiUrl 与 apiPath 均为空 → 返回 baseUrl 本身（未配置则为空串）
 */
export function buildApiUrl(
  apiUrl: string,
  apiPath: string,
  baseUrl: string,
): string {
  // apiUrl 以 http 开头 → 完整 URL，直接用
  if (apiUrl && /^https?:\/\//i.test(apiUrl)) return apiUrl;
  // apiUrl 有值但不是 http 开头 → 作为路径与 baseUrl 拼接
  if (apiUrl) {
    return joinUrl(baseUrl, apiUrl);
  }
  // apiPath 有值 → 与 baseUrl 拼接
  if (apiPath) {
    return joinUrl(baseUrl, apiPath);
  }
  // 两者皆空 → baseUrl 即最终地址（apiUrl 为空时与 baseUrl 拼接的语义）
  return baseUrl || "";
}

/** 拼接 baseUrl + path，处理斜杠 */
function joinUrl(base: string, path: string): string {
  if (!base) return path;
  const cleanBase = base.replace(/\/+$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${cleanBase}${cleanPath}`;
}

/* ──────────────────────────────────────────────
 * 全局配置读取
 *
 * 从 editorStore 的 apiConfig 字段读取全局 API 配置。
 * useEditorStore 是 reactive 的——apiConfig 变化时 hook 会自动重新拉取。
 * ────────────────────────────────────────────── */
function useGlobalApiConfig(): SceneApiConfig {
  const apiConfig = useEditorStore((s) => s.apiConfig);
  return apiConfig ?? {
    baseUrl: "",
    authEnabled: false,
    defaultHeaders: {},
    timeout: 10000,
  };
}

/* ──────────────────────────────────────────────
 * 全局静态凭证注入（Bearer / API Key）—— 编辑画布与 probeApiData 共用
 *
 * 铺底语义：静态凭证先写入 headers，登录会话头（websiteAuthStore.buildAuthHeaders）
 * 随后可覆盖同名 header——登录流优先，静态凭证兜底无登录流的站点。
 * 与发布端 apiClient getToken() 的 __WC_STATIC_AUTH 兜底语义一致。
 * ────────────────────────────────────────────── */
export function injectStaticAuthHeaders(headers: Record<string, string>, auth?: SceneStaticAuth): void {
  if (!auth?.token) return;
  if (auth.mode === "apiKey") {
    headers[auth.headerName || "X-API-Key"] = auth.token;
  } else {
    headers["Authorization"] = `Bearer ${auth.token}`;
  }
}

/* ──────────────────────────────────────────────
 * 重试判定：网络异常 / 超时 / 5xx / 429 可重试；4xx 客户端错误不重试（重试也治不好）
 * ────────────────────────────────────────────── */
function isRetryableFailure(status?: number): boolean {
  return status === undefined || status >= 500 || status === 429;
}

/* ──────────────────────────────────────────────
 * 主 Hook
 * ────────────────────────────────────────────── */
export function useApiDataFetch<T = unknown>(
  config: ApiDataFetchConfig,
): ApiDataFetchResult<T> {
  // ── 全局数据源绑定：dataSourceId 非空时，以该数据源配置覆盖本组件自带的取数配置 ──
  // dataSources 来自 editorStore（reactive），数据源被编辑时绑定组件自动联动刷新。
  // 覆盖语义由共享函数 resolveEffectiveDataConfig 统一保证（与发布端 codegen 一致）。
  const dataSources = useEditorStore((s) => s.dataSources);
  const boundSourceId = String(config.dataSourceId ?? "");
  const boundSource = boundSourceId
    ? dataSources.find((d) => d.id === boundSourceId)
    : undefined;
  const effective: ApiDataFetchConfig = resolveEffectiveDataConfig(config, boundSource);

  const {
    dataMode = "static",
    staticData,
    apiPath = "",
    apiUrl = "",
    apiMethod = "GET",
    apiBody,
    apiHeaders,
    apiInterval = 0,
    apiDataPath = "",
    authEnabled = null,
    page,
    pageSize,
    pageParam,
    pageSizeParam,
  } = effective;

  // ── 认证 store ──
  const buildAuthHeaders = useWebsiteAuthStore((s) => s.buildAuthHeaders);

  // ── 全局 API 配置（reactive — apiConfig 变化时自动重拉） ──
  const globalConfig = useGlobalApiConfig();

  // ── 运行时状态 ──
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 静态模式下动态接口被停用
  const isStaticBlocked = dataMode === "api" && globalConfig.siteMode === "static";

  // ── 用于取消过期请求和清理定时器 ──
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // 代际令牌（2026-12-22 复盘修复）：每次 doFetch 自增。重试循环引入 attempt 级
  // controller 后，旧实现有两个洞：① attempt controller 覆写 abortRef，被新请求
  // 抢跑后旧循环的下一次 attempt 又把 abortRef 抢回自己名下；② 落态前不核对代际
  // —— 旧请求以"未被抢跑"的姿态把脏数据写回 state，覆盖新请求的新数据。
  // 现在：attempt controller 只服务本代超时；backoff 恢复后与所有落态前都核对代际。
  const genRef = useRef(0);

  // ── 静态模式：直接返回 staticData ──
  useEffect(() => {
    if (dataMode !== "static") return;
    setData(staticData as T);
    setLoading(false);
    setError(null);
  }, [dataMode, staticData]);

  // ── fetch 核心逻辑 ──
  // opts.force = true 时绕过响应缓存（手动 refetch / 登录态翻转），并在成功后回写缓存
  const doFetch = useCallback(async (opts?: { force?: boolean }) => {
    // 静态模式下禁止动态接口请求（孤儿 API 数据不拉取）
    if (isStaticBlocked) {
      setError(i18n.t("editor:useApiDataFetch.s_1"));
      setLoading(false);
      setData(null);
      return;
    }

    // 取消上一个请求的 in-flight attempt（其 catch 因代际不符静默退出）
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    const gen = ++genRef.current;

    // 读取全局配置（已通过 useGlobalApiConfig() reactive 获取）
    // 构建 URL（与发布端 __wc_buildUrl 同规则：完整 URL 直连 / 相对路径拼 baseUrl / 空则回退 baseUrl）
    // 服务端分页时追加 page/pageSize（与发布端 wcAppendPagingQuery 同源）
    // baseUrl 取激活环境优先（多环境切换/发布锁定同一 resolveActiveBaseUrl 口径）
    const effectiveBaseUrl = resolveActiveBaseUrl(globalConfig);
    const finalUrl = appendPagingQuery(buildApiUrl(apiUrl, apiPath, effectiveBaseUrl), page, pageSize, { page: pageParam, size: pageSizeParam });
    if (!finalUrl) {
      // 地址是从面板刚清掉的：必须复位 loading，否则表格会一直停在「加载中…」
      setError(i18n.t("editor:useApiDataFetch.s_2"));
      setLoading(false);
      return;
    }

    // 确定是否启用认证
    const useAuth = authEnabled === null ? globalConfig.authEnabled : authEnabled;

    // 构建 headers
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...globalConfig.defaultHeaders,
    };

    // 合并组件级额外 headers
    const extraHeaders = safeParseJSON(apiHeaders, {}) as Record<string, string>;
    if (extraHeaders && typeof extraHeaders === "object") {
      Object.assign(headers, extraHeaders);
    }

    // 注入认证 header：全局静态凭证先铺底，登录会话头可覆盖
    if (useAuth) {
      injectStaticAuthHeaders(headers, globalConfig.auth);
      try {
        const authHeaders = buildAuthHeaders(extraHeaders);
        Object.assign(headers, authHeaders);
      } catch (err) {
        console.warn("[useApiDataFetch] Failed to build auth headers:", err);
      }
    }

    // 构建 fetch 选项（signal 由循环内 attempt controller 提供——每次尝试独立超时）
    const fetchOptions: RequestInit = {
      method: apiMethod,
      headers,
    };

    // POST 请求体
    if (apiMethod === "POST" && apiBody) {
      const body = safeParseJSON(apiBody, apiBody);
      fetchOptions.body = typeof body === "string" ? body : JSON.stringify(body);
    }

    // ── 响应缓存（与发布端 __wc_http 同语义）：GET + TTL > 0 时 TTL 内直接复用 ──
    const cacheTtl = globalConfig.cacheTtl ?? 0;
    const bodyKey = apiMethod === "POST" ? JSON.stringify(safeParseJSON(apiBody, apiBody)) : "";
    // 静态凭证 token 进缓存键：同会话内换 token（全局配置窗口保存）后，TTL 内不许再命中旧凭证拉来的响应。
    // （登录会话 token 变更走 isAuthenticated 翻转 → force refetch 绕缓存，无需进键）
    const authKey = useAuth ? `|${globalConfig.auth?.token ?? ""}` : "";
    const cacheable = apiMethod === "GET" && cacheTtl > 0 && !opts?.force;
    const cacheKey = `${apiMethod} ${finalUrl} auth=${useAuth}${authKey} body=${bodyKey}`;
    if (cacheable) {
      const hit = responseCache.get(cacheKey);
      if (hit && Date.now() - hit.t < cacheTtl * 1000) {
        const hitExtracted = apiDataPath ? getNestedValue(hit.data, apiDataPath) : hit.data;
        setData(applyResponseMapping(hitExtracted, normalizeResponseMapping(effective.responseMapping)) as T);
        setLoading(false);
        setError(null);
        return;
      }
    }

    // 超时控制 + 失败重试：每次尝试独立超时；网络异常/超时/5xx/429 按全局 retry 配置重试
    const timeout = globalConfig.timeout;
    const retryCfg = globalConfig.retry;
    const totalAttempts = 1 + Math.max(0, Math.min(3, retryCfg?.attempts ?? 0));
    const backoffMs = Math.max(100, retryCfg?.backoffMs ?? 1000);

    setLoading(true);
    setError(null);

    for (let attempt = 0; attempt < totalAttempts; attempt++) {
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, backoffMs));
          // backoff 期间被新请求抢跑 → 本代作废，静默退出（不再起 attempt、不再覆写 abortRef）
          if (genRef.current !== gen) return;
        }
        const controller = new AbortController();
        abortRef.current = controller;
        const timeoutId = setTimeout(() => controller.abort(), timeout);
        try {
          const res = await fetch(finalUrl, { ...fetchOptions, signal: controller.signal });
          // 响应到达时本代已被抢跑 → 静默退出（禁止脏数据覆盖新请求的结果）
          if (genRef.current !== gen) return;

          if (!res.ok) {
            // 5xx/429 可重试；4xx 客户端错误立即报错
            if (isRetryableFailure(res.status) && attempt < totalAttempts - 1) continue;
            setError(`HTTP ${res.status}: ${res.statusText}`);
            setLoading(false);
            return;
          }

          const json = await res.json();
          if (genRef.current !== gen) return;
          // 命中缓存的请求回写原始响应（dataPath/映射在缓存外应用，映射改动即时生效）
          if (cacheable) {
            responseCache.set(cacheKey, { t: Date.now(), data: json });
          }
          const extracted = apiDataPath ? getNestedValue(json, apiDataPath) : json;
          // 全局数据源的字段映射：apiDataPath 提取后做别名追加（无映射恒等，零漂移）
          setData(applyResponseMapping(extracted, normalizeResponseMapping(effective.responseMapping)) as T);
          setLoading(false);
          return;
        } catch (err) {
          // 被新请求抢跑 → 无论 AbortError 还是网络错误都静默（本代已无落态资格）；
          // 其余 abort（典型是**本请求超时**）可重试或落地错误并复位 loading ——
          // 旧实现一律 `return`，超时后 loading 永久 true，表格就永远停在「加载中…」。
          if (genRef.current !== gen) return;
          if (attempt < totalAttempts - 1) continue;
          setError(isAbortError(err) ? i18n.t(`editor:useApiDataFetch.t_3`, { p0: timeout }) : err instanceof Error ? err.message : String(err));
          setLoading(false);
          return;
        } finally {
          clearTimeout(timeoutId);
        }
      }
  }, [
    apiUrl, apiPath, apiMethod, apiBody, apiHeaders, apiDataPath,
    authEnabled, buildAuthHeaders, globalConfig, isStaticBlocked,
    // 只有调用方显式传了页码才进依赖：否则前端切页的组件会被翻页反复重取
    config.page === undefined ? 0 : page,
    config.pageSize === undefined ? 0 : pageSize,
    // 参数名变了 URL 就变了 → 同样必须重取
    pageParam ?? "",
    pageSizeParam ?? "",
  ]);

  // ── API 模式：首次拉取 + 轮询 ──
  useEffect(() => {
    if (dataMode !== "api") return;

    // 首次立即拉取
    doFetch();

    // 定时轮询
    if (apiInterval > 0) {
      timerRef.current = setInterval(() => {
        doFetch();
      }, apiInterval * 1000);
    }

    // 清理
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, [dataMode, apiInterval, doFetch]);

  // ── 认证态翻转（登录/登出）→ 立即重取（与发布端 auth-state-change 监听一致） ──
  const isAuthenticated = useWebsiteAuthStore((s) => s.isAuthenticated);
  const prevAuthRef = useRef(isAuthenticated);
  useEffect(() => {
    if (prevAuthRef.current === isAuthenticated) return;
    prevAuthRef.current = isAuthenticated;
    if (dataMode === "api") doFetch({ force: true });
  }, [isAuthenticated, dataMode, doFetch]);

  // ── 手动 refetch（绕过响应缓存，与轮询自动刷新区分） ──
  const refetch = useCallback(() => {
    if (dataMode === "api") {
      doFetch({ force: true });
    }
  }, [dataMode, doFetch]);

  return { data, loading, error, blocked: isStaticBlocked, refetch };
}

/* ──────────────────────────────────────────────
 * 面板探针（probeApiData）
 *
 * 供属性面板「API 字段识别」类控件做一次性取数（非 hook），
 * 取数口径与上方 doFetch **严格同文件同规则**：
 *   resolveEffectiveDataConfig（全局数据源绑定覆盖）→ buildApiUrl
 *   → headers（Content-Type + 全局 defaultHeaders + 组件 apiHeaders）
 *   → auth 三态注入（buildAuthHeaders）→ apiDataPath 提取。
 * 上下文（globalConfig / buildAuthHeaders / dataSources）由调用方
 * 通过 store hook 显式传入，本函数保持纯净可测。
 * ────────────────────────────────────────────── */
export interface ProbeApiDataContext {
  globalConfig: SceneApiConfig;
  buildAuthHeaders: (extraHeaders?: Record<string, string>) => Record<string, string>;
  /** editorStore.dataSources（用于 dataSourceId 绑定覆盖解析） */
  dataSources: ReadonlyArray<EffectiveSourceShape & { id?: string }>;
}

export async function probeApiData(
  config: ApiDataFetchConfig,
  ctx: ProbeApiDataContext,
): Promise<{ data: unknown; error: string | null }> {
  const boundSourceId = String(config.dataSourceId ?? "");
  const boundSource = boundSourceId
    ? (ctx.dataSources.find((d) => String(d.id ?? "") === boundSourceId) as EffectiveSourceShape | undefined)
    : undefined;
  const effective = resolveEffectiveDataConfig(config, boundSource ?? null);

  const {
    apiPath = "",
    apiUrl = "",
    apiMethod = "GET",
    apiBody,
    apiHeaders,
    apiDataPath = "",
    authEnabled = null,
  } = effective;

  const finalUrl = buildApiUrl(apiUrl, apiPath, resolveActiveBaseUrl(ctx.globalConfig));
  if (!finalUrl) {
    return { data: null, error: i18n.t("editor:useApiDataFetch.error_4") };
  }
  if (!/^https?:\/\//i.test(finalUrl)) {
    return { data: null, error: i18n.t("editor:useApiDataFetch.error_5") };
  }

  const useAuth = authEnabled === null ? ctx.globalConfig.authEnabled : authEnabled;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...ctx.globalConfig.defaultHeaders,
  };
  const extraHeaders = safeParseJSON(apiHeaders, {}) as Record<string, string>;
  if (extraHeaders && typeof extraHeaders === "object") {
    Object.assign(headers, extraHeaders);
  }
  if (useAuth) {
    // 全局静态凭证先铺底，登录会话头可覆盖（与 doFetch 同口径）
    injectStaticAuthHeaders(headers, ctx.globalConfig.auth);
    try {
      Object.assign(headers, ctx.buildAuthHeaders(extraHeaders));
    } catch (err) {
      console.warn("[probeApiData] Failed to build auth headers:", err);
    }
  }

  const fetchOptions: RequestInit = { method: apiMethod, headers };
  if (apiMethod === "POST" && apiBody) {
    const body = safeParseJSON(apiBody, apiBody);
    fetchOptions.body = typeof body === "string" ? body : JSON.stringify(body);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), ctx.globalConfig.timeout);
  try {
    const res = await fetch(finalUrl, { ...fetchOptions, signal: controller.signal });
    if (!res.ok) {
      return { data: null, error: `HTTP ${res.status}: ${res.statusText}` };
    }
    const json = await res.json();
    const extracted = apiDataPath ? getPathValue(json, apiDataPath) : json;
    // 与 doFetch 同口径：apiDataPath 提取后应用数据源字段映射
    return { data: applyResponseMapping(extracted, normalizeResponseMapping(effective.responseMapping)), error: null };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return { data: null, error: i18n.t("editor:useApiDataFetch.error_6") };
    }
    return { data: null, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timeoutId);
  }
}
