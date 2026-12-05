import i18n from "../core/i18n";
import { create } from "zustand";

/**
 * 网站认证状态管理（区别于 authStore.ts 后端配置型认证）
 *
 * v3+ 配置驱动架构：TokenConfig / ResponseMapping[] / HeaderConfig[] / AuthEndpoint[] /
 * parseExpireTime / resolveResponseError / encodeAuthBody 等。
 *
 * 本 Store 面向「认证组件」在编辑器预览中的运行时状态：
 * - login-form 组件调用 API 后，通过 extractAndCacheResponse 提取字段
 * - auth-guard 组件从此 Store 读取 isAuthenticated 决定是否渲染子内容
 * - user-profile 组件从此 Store 读取 user 信息
 * - logout-button 组件调用此 Store 的 logout()
 * - HttpAdapter 从此 Store 的 buildAuthHeaders() 获取注入 header
 *
 * 发布产物中：
 * - codegen 生成等价的 localStorage + CustomEvent 驱动的纯 JS 逻辑
 * - 不依赖 React/Zustand，而是用 window.__webcraftAuth__ 全局对象
 *
 * ── 2026-09-30 拆分 ──
 * 原单文件（1113 行）按职责拆为三块，本文件仅保留 Zustand store 本体：
 * - 类型 / 常量数据：        ./websiteAuth/types.ts
 * - 纯函数（无 store 状态）： ./websiteAuth/helpers.ts
 * - 本文件末尾 `export *` 再导出二者，所有外部 import 路径保持不变
 */

import type {
  WebsiteAuthMode,
  WebsiteAuthConfig,
  WebsiteAuthUser,
  WebsiteLoginResult,
  ResponseMapping,
  AuthEndpoint,
  TokenConfig,
} from "./websiteAuth/types";
import { DEFAULT_RESPONSE_VALIDATION, RESPONSE_MAPPING_TEMPLATES } from "./websiteAuth/types";
import {
  getNestedValue,
  checkExpired,
  getStorage,
  autoDetectResponseMappings,
  extractUserFromJwt,
} from "./websiteAuth/helpers";

// ═══════════════════════════════════════════════════════════════
// store 内部模块状态（不随拆分外移）
// ═══════════════════════════════════════════════════════════════

const memoryCache: Record<string, string> = {};

let refreshTimer: ReturnType<typeof setTimeout> | null = null;

// ═══════════════════════════════════════════════════════════════
// Store 接口
// ═══════════════════════════════════════════════════════════════

export interface WebsiteAuthState {
  token: string | null;
  refreshToken: string | null;
  user: WebsiteAuthUser | null;
  expiresAt: number;
  authMode: WebsiteAuthMode | null;
  isAuthenticated: boolean;
  isRefreshing: boolean;
  error: string | null;
  tokenExpiresIn: number | null;

  config: WebsiteAuthConfig;

  setLogin: (result: WebsiteLoginResult, mode: WebsiteAuthMode) => void;
  setToken: (token: string, expiresAt?: number) => void;
  setUser: (user: WebsiteAuthUser | null) => void;
  setRefreshing: (refreshing: boolean) => void;
  setError: (error: string | null) => void;
  logout: () => void;
  isTokenExpired: () => boolean;
  getAuthHeader: () => string | null;

  setConfig: (config: Partial<Omit<WebsiteAuthConfig, 'token'>> & { token?: Partial<TokenConfig> }) => void;
  applyMappingTemplate: (templateId: string) => void;
  autoDetectAndApplyMappings: (data: Record<string, unknown>) => ResponseMapping[];
  getToken: () => string | null;
  getRefreshToken: () => string | null;
  clearAllTokens: () => void;
  getCachedValue: (key: string) => string | null;
  setCachedValue: (key: string, value: string) => void;
  clearCachedValue: (key: string) => void;
  clearAllCachedValues: () => void;
  buildAuthHeaders: (extraHeaders?: Record<string, string>) => Record<string, string>;
  extractAndCacheResponse: (responseData: Record<string, unknown>, mappings?: ResponseMapping[]) => void;
  startRefreshTimer: (expiresIn: number) => void;
  stopRefreshTimer: () => void;
  findExpirationTimeMapping: () => { targetKey: string; expiresInStr: string | null } | null;
  /** v5 端点 URL 构建，支持 ${cacheKey} 路径插值 */
  getEndpointUrl: (endpoint: AuthEndpoint) => string;
  /** v5 动态计算可用于用户信息展示的缓存键列表 */
  getUserProfileCandidateKeys: () => string[];
  /** v5 按端点类型提取并缓存响应（使用端点自身的 responseMapping） */
  extractAndCacheByEndpoint: (endpoint: AuthEndpoint, responseData: Record<string, unknown>) => void;
  /** A-P0：编辑器启动恢复登录态（从 storage 读回 token/user/过期时间）；cookie 会话型无法本地恢复 */
  restoreSession: () => boolean;
}

// ═══════════════════════════════════════════════════════════════
// 默认配置
// ═══════════════════════════════════════════════════════════════

const defaultConfig: WebsiteAuthConfig = {
  token: {
    storage: "localStorage",
    key: "auth_token",
    header: "Authorization",
    prefix: "Bearer ",
  },
  refresh: {
    enabled: false,
    threshold: 30,
  },
  headerConfigs: [],
  endpoints: [],
  validation: { ...DEFAULT_RESPONSE_VALIDATION },
  responseMappings: [
    { sourcePath: "token", targetKey: "auth_token", saveToCache: true },
    { sourcePath: "refreshToken", targetKey: "refreshToken", saveToCache: true },
    { sourcePath: "expiresIn", targetKey: "expiresIn", saveToCache: true, isExpirationTime: true },
    { sourcePath: "user", targetKey: "user", saveToCache: false },
  ],
  authParams: [
    { id: "param_username", key: "username", label: i18n.t("store:websiteAuthStore.label_1"), value: "", location: "body", required: true, isSecret: false },
    { id: "param_password", key: "password", label: i18n.t("store:websiteAuthStore.label_2"), value: "", location: "body", required: true, isSecret: true },
  ],
  userDisplayConfig: [
    { cacheKey: "username", displayType: "name" },
    { cacheKey: "avatar", displayType: "avatar" },
    { cacheKey: "email", displayType: "email" },
  ],
};

// ═══════════════════════════════════════════════════════════════
// Store 实现
// ═══════════════════════════════════════════════════════════════

export const useWebsiteAuthStore = create<WebsiteAuthState>((set, get) => ({
  token: null,
  refreshToken: null,
  user: null,
  expiresAt: 0,
  authMode: null,
  isAuthenticated: false,
  isRefreshing: false,
  error: null,
  tokenExpiresIn: null,
  config: defaultConfig,

  setConfig: (partial) => {
    set((state) => ({
      config: {
        token: { ...state.config.token, ...partial.token },
        refresh: { ...state.config.refresh, ...partial.refresh },
        headerConfigs: partial.headerConfigs ?? state.config.headerConfigs,
        endpoints: partial.endpoints ?? state.config.endpoints,
        validation: { ...state.config.validation, ...(partial.validation ?? {}) },
        responseMappings: partial.responseMappings ?? state.config.responseMappings,
        authParams: partial.authParams ?? state.config.authParams,
        userDisplayConfig: partial.userDisplayConfig ?? state.config.userDisplayConfig,
      },
    }));
  },

  applyMappingTemplate: (templateId) => {
    const tpl = RESPONSE_MAPPING_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    set((state) => ({
      config: {
        ...state.config,
        responseMappings: tpl.mappings.length > 0 ? tpl.mappings : state.config.responseMappings,
      },
    }));
  },

  autoDetectAndApplyMappings: (data) => {
    const detected = autoDetectResponseMappings(data);
    if (detected.length > 0) {
      set((state) => ({
        config: {
          ...state.config,
          responseMappings: detected,
        },
      }));
    }
    return detected;
  },

  setLogin: (result, mode) => {
    const token = result.token ?? null;
    const refreshToken = result.refreshToken ?? null;
    const expiresAt = result.expiresAt ?? 0;
    const user = result.user ?? null;
    const authenticated = !!token || !!result.cookieBased;

    set({
      token,
      refreshToken,
      user,
      expiresAt,
      authMode: mode,
      isAuthenticated: authenticated,
      isRefreshing: false,
      error: null,
    });

    const { config } = get();
    if (token) {
      get().setCachedValue(config.token.key, token);
    }
    if (refreshToken) {
      get().setCachedValue("refreshToken", refreshToken);
    }
    if (expiresAt) {
      get().setCachedValue("__webcraft_auth_expires_at", String(expiresAt));
    }
    // A-P0：user 落缓存（__webcraft_ 前缀，clearAllCachedValues 会一并清除），供刷新后恢复
    if (user) {
      get().setCachedValue("__webcraft_auth_user", JSON.stringify(user));
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("auth-state-change", {
          detail: { token, user, isAuthenticated: authenticated, authMode: mode },
        }),
      );
    }

    if (expiresAt && config.refresh.enabled) {
      const expiresIn = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
      if (expiresIn > 0) {
        get().startRefreshTimer(expiresIn);
      }
    }
  },

  setToken: (token, expiresAt) => {
    const prevExpiresAt = get().expiresAt;
    set({ token, expiresAt: expiresAt ?? prevExpiresAt, isRefreshing: false });

    const { config } = get();
    get().setCachedValue(config.token.key, token);

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("auth-token", { detail: { token } }));
    }
  },

  setUser: (user) => {
    set({ user });
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("auth-state-change", {
          detail: { user, isAuthenticated: get().isAuthenticated },
        }),
      );
    }
  },

  setRefreshing: (refreshing) => set({ isRefreshing: refreshing }),
  setError: (error) => set({ error }),

  logout: () => {
    get().stopRefreshTimer();
    get().clearAllCachedValues();

    set({
      token: null,
      refreshToken: null,
      user: null,
      expiresAt: 0,
      authMode: null,
      isAuthenticated: false,
      isRefreshing: false,
      error: null,
      tokenExpiresIn: null,
    });

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("auth-state-change", {
          detail: { isAuthenticated: false, token: null, user: null },
        }),
      );
    }
  },

  isTokenExpired: () => {
    const { expiresAt } = get();
    return checkExpired(expiresAt);
  },

  getAuthHeader: () => {
    const { token, authMode, config } = get();
    if (!token) return null;
    if (authMode === "basic") return `Basic ${token}`;
    return `${config.token.prefix}${token}`;
  },

  getToken: () => {
    const { config } = get();
    const tokenKey = config.token.key || "auth_token";
    if (memoryCache[tokenKey] !== undefined) return memoryCache[tokenKey];
    const storage = getStorage(config.token.storage);
    return storage?.getItem(tokenKey) ?? null;
  },

  getRefreshToken: () => {
    const { config } = get();
    const refreshKey = "refreshToken";
    if (memoryCache[refreshKey] !== undefined) return memoryCache[refreshKey];
    const storage = getStorage(config.token.storage);
    return storage?.getItem(refreshKey) ?? null;
  },

  clearAllTokens: () => {
    get().clearAllCachedValues();
  },

  getCachedValue: (key) => {
    if (memoryCache[key] !== undefined) return memoryCache[key];
    const { config } = get();
    const storage = getStorage(config.token.storage);
    if (!storage) return null;
    const value = storage.getItem(key);
    if (value !== null) memoryCache[key] = value;
    return value;
  },

  setCachedValue: (key, value) => {
    const { config } = get();
    memoryCache[key] = value;
    const storage = getStorage(config.token.storage);
    storage?.setItem(key, value);
  },

  clearCachedValue: (key) => {
    delete memoryCache[key];
    const { config } = get();
    const storage = getStorage(config.token.storage);
    storage?.removeItem(key);
  },

  clearAllCachedValues: () => {
    const { config } = get();
    const storage = getStorage(config.token.storage);
    // v5: 完全动态清除，遍历所有内存缓存键
    Object.keys(memoryCache).forEach((key) => {
      delete memoryCache[key];
      storage?.removeItem(key);
    });
    // P2-14: 扫描 storage 中所有以 __webcraft_ 为前缀的键（codegen 写入但可能未在 memoryCache 中）
    if (storage) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && key.startsWith("__webcraft_")) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((key) => {
        delete memoryCache[key];
        storage.removeItem(key);
      });
    }
    // P2-14: 同时清除配置的 tokenKey（可能不以 __webcraft_ 为前缀）
    if (config.token.key) {
      delete memoryCache[config.token.key];
      storage?.removeItem(config.token.key);
    }
  },

  buildAuthHeaders: (extraHeaders) => {
    const { config } = get();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...extraHeaders,
    };

    const tokenKey = config.token.key || "auth_token";
    const accessToken = get().getCachedValue(tokenKey);
    const tokenHeaderName = config.token.header || "Authorization";

    config.headerConfigs.forEach((hc) => {
      if (hc.headerName === tokenHeaderName) return;
      let value = hc.valueTemplate;
      const matches = value.match(/\$\{([^}]+)\}/g);
      if (matches) {
        matches.forEach((match) => {
          const cacheKey = match.slice(2, -1);
          const cachedValue = get().getCachedValue(cacheKey);
          if (cachedValue) {
            value = value.replace(match, cachedValue);
          }
        });
      }
      headers[hc.headerName] = value;
    });

    if (accessToken) {
      const prefix = config.token.prefix ?? "Bearer ";
      headers[tokenHeaderName] = prefix + accessToken;
    }

    return headers;
  },

  extractAndCacheResponse: (responseData, mappings) => {
    const { config } = get();
    const effectiveMappings = mappings ?? config.responseMappings;
    effectiveMappings.forEach((mapping) => {
      if (mapping.saveToCache) {
        const value = getNestedValue(responseData, mapping.sourcePath);
        if (value !== undefined && value !== null) {
          get().setCachedValue(mapping.targetKey, String(value));
        }
      }
    });
  },

  findExpirationTimeMapping: () => {
    const { config } = get();
    const expMapping = config.responseMappings.find((m) => m.isExpirationTime);
    if (!expMapping) return null;
    const expiresInStr = get().getCachedValue(expMapping.targetKey);
    return { targetKey: expMapping.targetKey, expiresInStr };
  },

  startRefreshTimer: (expiresIn) => {
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer);
      refreshTimer = null;
    }

    const { config } = get();
    const threshold = config.refresh.threshold ?? 30;

    if (expiresIn <= 0) return;

    set({ tokenExpiresIn: expiresIn });

    let delayMs = (expiresIn - threshold) * 1000;
    if (delayMs <= 0) delayMs = 1000;

    refreshTimer = setTimeout(() => {
      const state = get();
      if (state.config.endpoints.length > 0) {
        const refreshEndpoint = state.config.endpoints.find(
          (e) => e.endpointType === "refresh",
        );
        if (refreshEndpoint) {
          state.setRefreshing(true);
        }
      }
    }, delayMs);
  },

  stopRefreshTimer: () => {
    if (refreshTimer !== null) {
      clearTimeout(refreshTimer);
      refreshTimer = null;
    }
    set({ tokenExpiresIn: null, isRefreshing: false });
  },

  // ─── v5 完全配置驱动方法 ───

  getEndpointUrl: (endpoint) => {
    let finalPath = endpoint.path || "";

    // 支持 ${cacheKey} 占位符动态替换
    const matches = finalPath.match(/\$\{([^}]+)\}/g);
    if (matches) {
      matches.forEach((match) => {
        const cacheKey = match.slice(2, -1);
        const cachedValue = get().getCachedValue(cacheKey);
        if (cachedValue) {
          finalPath = finalPath.replace(match, cachedValue);
        }
      });
    }

    return finalPath;
  },

  getUserProfileCandidateKeys: () => {
    const s = get();
    const tokenKey = s.config.token.key || "auth_token";
    const keys = new Set<string>();

    // 从所有端点的 responseMapping 中提取 saveToCache=true 的 targetKey
    (Array.isArray(s.config.endpoints) ? s.config.endpoints : []).forEach((endpoint) => {
      (Array.isArray(endpoint.responseMapping) ? endpoint.responseMapping : []).forEach((mapping) => {
        if (!mapping.targetKey) return;
        if (!mapping.saveToCache) return;
        if (mapping.isExpirationTime) return;
        if (mapping.targetKey === tokenKey) return;
        keys.add(mapping.targetKey);
      });
    });

    // 从全局 responseMappings 中也提取
    (Array.isArray(s.config.responseMappings) ? s.config.responseMappings : []).forEach((mapping) => {
      if (!mapping.targetKey) return;
      if (!mapping.saveToCache) return;
      if (mapping.isExpirationTime) return;
      if (mapping.targetKey === tokenKey) return;
      keys.add(mapping.targetKey);
    });

    // 已配置的 userDisplayConfig 中的 cacheKey 始终保留
    (Array.isArray(s.config.userDisplayConfig) ? s.config.userDisplayConfig : []).forEach((c) => {
      if (c.cacheKey) keys.add(c.cacheKey);
    });

    return Array.from(keys).sort();
  },

  extractAndCacheByEndpoint: (endpoint, responseData) => {
    const mappings = Array.isArray(endpoint.responseMapping) && endpoint.responseMapping.length > 0
      ? endpoint.responseMapping
      : get().config.responseMappings;

    mappings.forEach((mapping) => {
      if (mapping.saveToCache) {
        const value = getNestedValue(responseData, mapping.sourcePath);
        if (value !== undefined && value !== null) {
          get().setCachedValue(mapping.targetKey, String(value));
        }
      }
    });
  },

  // ─── A-P0：编辑器启动恢复登录态 ───

  restoreSession: () => {
    const { config } = get();
    const tokenKey = config.token.key || "auth_token";
    const token = get().getCachedValue(tokenKey);
    if (!token) return false;

    const expiresAtStr = get().getCachedValue("__webcraft_auth_expires_at");
    const expiresAt = expiresAtStr ? Number(expiresAtStr) : 0;
    if (expiresAt && checkExpired(expiresAt)) {
      // 已过期：清缓存，按未登录处理（不静默带过期 token）
      get().clearAllCachedValues();
      return false;
    }

    // user 恢复：优先 storage 缓存（setLogin 落盘），否则 JWT 解码（不验签，仅展示用）
    let user: WebsiteAuthUser | null = null;
    const userStr = get().getCachedValue("__webcraft_auth_user");
    if (userStr) {
      try { user = JSON.parse(userStr) as WebsiteAuthUser; } catch { user = null; }
    }
    if (!user) user = extractUserFromJwt(token);

    set({
      token,
      refreshToken: get().getRefreshToken(),
      user,
      expiresAt,
      isAuthenticated: true,
    });

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("auth-state-change", {
          detail: { token, user, isAuthenticated: true, authMode: get().authMode },
        }),
      );
    }

    if (expiresAt && config.refresh.enabled) {
      const expiresIn = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
      if (expiresIn > 0) {
        get().startRefreshTimer(expiresIn);
      }
    }
    return true;
  },
}));

// 模块加载即恢复一次（编辑器刷新后不再丢登录态）。
// 非 DOM 环境（vitest/SSR）getStorage 返回 null → getCachedValue 走空 memoryCache → 安全返回 false。
// cookie 会话型（cookieBased，无本地 token）无法恢复，属后端会话语义，超出本次范围。
if (typeof window !== "undefined") {
  try {
    useWebsiteAuthStore.getState().restoreSession();
  } catch {
    /* 恢复失败按未登录处理，不阻塞启动 */
  }
}

/** 非 React 上下文获取认证状态（供 HttpAdapter 等使用） */
export function getWebsiteAuthState(): WebsiteAuthState {
  return useWebsiteAuthStore.getState();
}

// ═══════════════════════════════════════════════════════════════
// 再导出：类型 / 常量 / 纯函数，保持所有外部 import 路径不变
// ═══════════════════════════════════════════════════════════════

export * from "./websiteAuth/types";
export * from "./websiteAuth/helpers";
