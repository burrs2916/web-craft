// 网站认证 Store 的纯函数（从 websiteAuthStore.ts 拆分）
// 无 store 内部状态，供 store 本体、HttpAdapter、codegen 发布产物共用，语义一致。

import i18n from "../../core/i18n";
import type {
  ResponseMapping,
  ResponseValidationConfig,
  ContentTypeChoice,
  EncodedAuthBody,
  WebsiteAuthUser,
  TokenStorage,
} from "./types";

/**
 * v4 响应映射模板：从 API 响应中自动识别常见 token 字段名
 * 支持：token/accessToken/access_token/jwt/id_token
 *       refreshToken/refresh_token
 *       expiresIn/expires_in/expiresTime/expiresAt
 *       user/userInfo/userInfo/profile
 */
const TOKEN_FIELD_CANDIDATES = [
  "token", "accessToken", "access_token", "jwt", "id_token", "authToken", "auth_token",
];
const REFRESH_TOKEN_CANDIDATES = [
  "refreshToken", "refresh_token",
];
const EXPIRES_FIELD_CANDIDATES = [
  "expiresIn", "expires_in", "expiresTime", "expiresAt", "expiry", "exp",
];
const USER_FIELD_CANDIDATES = [
  "user", "userInfo", "user_info", "profile", "currentUser", "data.user", "data.userInfo",
];

export function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  const keys = path.split(".");
  let current: unknown = obj;
  for (const key of keys) {
    if (current === null || current === undefined) return undefined;
    if (typeof current === "object") {
      current = (current as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }
  return current;
}

export function checkExpired(expiresAt: number): boolean {
  if (!expiresAt || expiresAt === 0) return false;
  return Date.now() >= expiresAt;
}

/**
 * 智能识别过期时间格式并转换为距离过期的秒数
 * 支持格式：相对秒数(7200) / 绝对时间戳秒级 / 毫秒级 / ISO日期字符串
 */
export function parseExpireTime(value: string | number): number {
  if (typeof value === "number") {
    if (value > 1000000000000) {
      const expiresAtSeconds = Math.floor(value / 1000);
      const nowSeconds = Math.floor(Date.now() / 1000);
      return Math.max(0, expiresAtSeconds - nowSeconds);
    }
    return Math.max(0, value);
  }
  if (typeof value === "string") {
    const numValue = Number(value);
    if (!isNaN(numValue)) {
      if (numValue > 1000000000000) {
        const expiresAtSeconds = Math.floor(numValue / 1000);
        const nowSeconds = Math.floor(Date.now() / 1000);
        return Math.max(0, expiresAtSeconds - nowSeconds);
      }
      return Math.max(0, numValue);
    }
    const date = new Date(value);
    if (!isNaN(date.getTime())) {
      const expiresAtSeconds = Math.floor(date.getTime() / 1000);
      const nowSeconds = Math.floor(Date.now() / 1000);
      return Math.max(0, expiresAtSeconds - nowSeconds);
    }
  }
  return 0;
}

export function getStorage(storage: TokenStorage): Storage | null {
  if (typeof window === "undefined") return null;
  switch (storage) {
    case "localStorage":
      return window.localStorage;
    case "sessionStorage":
      return window.sessionStorage;
    case "memory":
      return null;
    default:
      return null;
  }
}

/**
 * 纯函数：按 ResponseValidationConfig 判定响应是否为"业务失败"，成功返回 null。
 * 分享给编辑器运行时(HttpAdapter)与发布产物(codegen 生成的页面 JS)使用，语义一致。
 */
export function resolveResponseError(
  data: unknown,
  validation: ResponseValidationConfig | undefined,
): string | null {
  if (!validation || !validation.codePath) return null; // 未配置业务码检查 → 视为成功
  const obj = data as Record<string, unknown>;
  if (obj === null || typeof obj !== "object") return null;
  const code = getNestedValue(obj, validation.codePath);
  // 响应里没有业务码字段 → 视为成功（宽松；后续自动探测可增强）
  if (code === undefined || code === null) return null;
  const numeric = Number(code);
  if (!isNaN(numeric) && (validation.successCodes ?? [0, 200]).includes(numeric)) return null;
  const msg = getNestedValue(obj, validation.msgPath);
  const message = msg !== undefined && msg !== null ? String(msg) : "";
  return message || validation.msgFallback || i18n.t("store:helpers.s_1");
}

export function autoDetectResponseMappings(data: Record<string, unknown>): ResponseMapping[] {
  const mappings: ResponseMapping[] = [];

  // 探测 token
  for (const path of TOKEN_FIELD_CANDIDATES) {
    const val = getNestedValue(data, path);
    if (typeof val === "string" && val.length > 10) {
      mappings.push({ sourcePath: path, targetKey: "auth_token", saveToCache: true });
      break;
    }
  }

  // 探测 refreshToken
  for (const path of REFRESH_TOKEN_CANDIDATES) {
    const val = getNestedValue(data, path);
    if (typeof val === "string" && val.length > 5) {
      mappings.push({ sourcePath: path, targetKey: "refreshToken", saveToCache: true });
      break;
    }
  }

  // 探测过期时间
  for (const path of EXPIRES_FIELD_CANDIDATES) {
    const val = getNestedValue(data, path);
    if (val !== undefined && val !== null) {
      mappings.push({ sourcePath: path, targetKey: "expiresIn", saveToCache: true, isExpirationTime: true });
      break;
    }
  }

  // 探测 user
  for (const path of USER_FIELD_CANDIDATES) {
    const val = getNestedValue(data, path);
    if (val !== undefined && val !== null && typeof val === "object") {
      mappings.push({ sourcePath: path, targetKey: "user", saveToCache: false });
      break;
    }
  }

  return mappings;
}

export function resolveContentTypeChoice(contentType?: string): ContentTypeChoice {
  const ct = (contentType ?? "").trim().toLowerCase();
  if (ct === "form" || ct === "application/x-www-form-urlencoded") return "form";
  if (ct === "formdata" || ct === "multipart/form-data" || ct === "multipart") return "formData";
  if (ct === "" || ct === "json" || ct === "application/json") return "json";
  return "custom";
}

/**
 * v7 按内容类型编码认证请求体
 * 统一 bodyParams(JSON 语义) 与 formDataParts(任意追加字段) 的编码逻辑，
 * 编辑器运行时(LoginFormRenderer / HttpAdapter)与发布产物(codegen)共用同一套语义。
 *
 * @param bodyParams      JSON body 字段
 * @param formDataParts   追加的表单字段
 * @param contentType     端点配置的内容类型（resolveContentTypeChoice 可解析的输入）
 * @param defaultType     未配置时的兜底（默认 json）
 */
export function encodeAuthBody(
  bodyParams: Record<string, unknown>,
  formDataParts: Array<{ key: string; value: string }>,
  contentType?: string,
  defaultType?: ContentTypeChoice,
): EncodedAuthBody {
  const kind = contentType
    ? resolveContentTypeChoice(contentType)
    : (defaultType ?? "json");

  // form：显式表单编码
  if (kind === "form") {
    const sp = new URLSearchParams();
    Object.entries(bodyParams).forEach(([k, v]) => sp.append(k, v == null ? "" : String(v)));
    formDataParts.forEach(({ key, value }) => sp.append(key, value));
    return {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: sp.toString(),
      forceNoContentType: false,
    };
  }

  // formData：多部分表单，浏览器自动 boundary
  if (kind === "formData") {
    const fd = new FormData();
    Object.entries(bodyParams).forEach(([k, v]) => fd.append(k, v == null ? "" : String(v)));
    formDataParts.forEach(({ key, value }) => fd.append(key, value));
    return { headers: {}, body: fd, forceNoContentType: true };
  }

  // 默认 JSON（兼容旧行为：纯 formData 用 FormData，否则打平为 JSON body）
  if (formDataParts.length > 0 && Object.keys(bodyParams).length === 0) {
    const fd = new FormData();
    formDataParts.forEach(({ key, value }) => fd.append(key, value));
    return { headers: {}, body: fd, forceNoContentType: true };
  }
  const merged: Record<string, unknown> = { ...bodyParams };
  formDataParts.forEach(({ key, value }) => { merged[key] = value; });
  return {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(merged),
    forceNoContentType: false,
  };
}

/** JWT payload 解码（不验签，仅解码 payload） */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const payload = parts[1];
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const jsonStr = atob(base64);
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

/** 从 JWT payload 提取用户信息 */
export function extractUserFromJwt(token: string): WebsiteAuthUser {
  const payload = decodeJwtPayload(token);
  if (!payload) return {};
  return {
    id: payload.sub as string | undefined,
    username: (payload.username as string) || (payload.preferred_username as string) || undefined,
    email: payload.email as string | undefined,
    name: payload.name as string | undefined,
    avatar: payload.avatar as string | undefined,
    role: payload.role as string | undefined,
    permissions: Array.isArray(payload.permissions) ? (payload.permissions as string[]) : undefined,
  };
}
