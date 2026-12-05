import i18n from "../../core/i18n";
// 网站认证 Store 的类型与默认配置数据（从 websiteAuthStore.ts 拆分）
// 纯类型 / 常量，无运行时副作用，供 store 本体与 codegen 共用，保持单一事实来源。

export type WebsiteAuthMode = "session" | "jwt" | "basic" | "oauth" | "sso" | "api-key" | "oauth2";

export type TokenStorage = "localStorage" | "sessionStorage" | "memory";

export interface TokenConfig {
  storage: TokenStorage;
  key: string;
  header: string;
  prefix: string;
}

export interface RefreshConfig {
  enabled: boolean;
  threshold: number;
}

export interface ResponseMapping {
  sourcePath: string;
  targetKey: string;
  saveToCache: boolean;
  isExpirationTime?: boolean;
}

/**
 * v4 响应映射模板：预定义常见认证响应结构的字段映射
 * 选择模板后自动生成 responseMappings 数组，减少手工逐字段配置
 */
export interface ResponseMappingTemplate {
  id: string;
  label: string;
  description: string;
  mappings: ResponseMapping[];
}

export const RESPONSE_MAPPING_TEMPLATES: ResponseMappingTemplate[] = [
  {
    id: "standard-jwt",
    label: i18n.t("store:types.label_1"),
    description: i18n.t("store:types.description_2"),
    mappings: [
      { sourcePath: "token", targetKey: "auth_token", saveToCache: true },
      { sourcePath: "refreshToken", targetKey: "refreshToken", saveToCache: true },
      { sourcePath: "expiresIn", targetKey: "expiresIn", saveToCache: true, isExpirationTime: true },
      { sourcePath: "user", targetKey: "user", saveToCache: false },
    ],
  },
  {
    id: "nested-jwt",
    label: i18n.t("store:types.label_3"),
    description: i18n.t("store:types.description_4"),
    mappings: [
      { sourcePath: "data.token", targetKey: "auth_token", saveToCache: true },
      { sourcePath: "data.refreshToken", targetKey: "refreshToken", saveToCache: true },
      { sourcePath: "data.expiresIn", targetKey: "expiresIn", saveToCache: true, isExpirationTime: true },
      { sourcePath: "data.user", targetKey: "user", saveToCache: false },
    ],
  },
  {
    id: "oidc",
    label: "OIDC (access_token/refresh_token/expires_in)",
    description: i18n.t("store:types.description_5"),
    mappings: [
      { sourcePath: "access_token", targetKey: "auth_token", saveToCache: true },
      { sourcePath: "refresh_token", targetKey: "refreshToken", saveToCache: true },
      { sourcePath: "expires_in", targetKey: "expiresIn", saveToCache: true, isExpirationTime: true },
      { sourcePath: "user", targetKey: "user", saveToCache: false },
    ],
  },
  {
    id: "custom",
    label: i18n.t("store:types.label_6"),
    description: i18n.t("store:types.description_7"),
    mappings: [],
  },
];

export type EndpointType = "login" | "logout" | "refresh" | "userInfo" | "register" | "other";

export interface AuthEndpoint {
  id: string;
  name: string;
  path: string;
  method: string;
  responseMapping: ResponseMapping[];
  endpointType?: EndpointType;
  /** v7 请求内容类型："json" | "form" | "formData" | 自定义 MIME，空=默认 json（向后兼容） */
  contentType?: string;
}

export interface HeaderConfig {
  headerName: string;
  valueTemplate: string;
}

/**
 * v5 AuthParam：动态认证参数
 * 用户配置登录需要提交哪些参数，表单运行时按参数列表渲染输入框
 * 彻底替代硬编码的 username/password/captcha/sms/tenant 字段
 */
export interface AuthParam {
  id: string;
  key: string;          // 字段名，如 "username"、"password"、"client_id"、"tenant"
  label: string;        // 显示标签，如 "用户名"、"密码"
  value: string;        // 默认值（通常为空，用户运行时填写）
  location: "body" | "query" | "formData"; // 参数位置
  required: boolean;
  description?: string;
  isSecret?: boolean;   // 为 true 时渲染为 password 类型输入框
}

/**
 * v5 UserDisplayConfig：用户信息展示配置
 * 指定哪些缓存键映射到 avatar/name/email/tenant/role 等显示类型
 * 彻底替代 UserProfileRenderer 硬编码读取固定字段
 */
export type UserDisplayType = "none" | "avatar" | "name" | "email" | "tenant" | "role" | "custom";

export interface UserDisplayConfig {
  cacheKey: string;      // 从缓存读取的键名（storage key）
  objectPath?: string;   // 对象嵌套路径（如 "name" 或 "profile.email"），留空则回退到 cacheKey
  displayType: UserDisplayType;
  customLabel?: string;
}

/**
 * v5 推荐映射组（SUGGESTED_MAPPING_GROUPS）
 * 用户可一键添加整组常见字段映射，不必逐个手动配置
 */
export const SUGGESTED_MAPPING_GROUPS = [
  {
    id: "token-group",
    label: i18n.t("store:types.label_8"),
    mappings: [
      { sourcePath: "", targetKey: "auth_token", saveToCache: true },
      { sourcePath: "", targetKey: "refreshToken", saveToCache: true },
      { sourcePath: "", targetKey: "expiresIn", saveToCache: true, isExpirationTime: true },
    ],
  },
  {
    id: "user-group",
    label: i18n.t("store:types.label_9"),
    mappings: [
      { sourcePath: "", targetKey: "userId", saveToCache: true },
      { sourcePath: "", targetKey: "username", saveToCache: true },
      { sourcePath: "", targetKey: "avatar", saveToCache: true },
    ],
  },
  {
    id: "tenant-group",
    label: i18n.t("store:types.label_10"),
    mappings: [
      { sourcePath: "", targetKey: "tenantId", saveToCache: true },
      { sourcePath: "", targetKey: "tenantName", saveToCache: true },
    ],
  },
] as const;

/**
 * v5 推荐请求头（SUGGESTED_HEADERS）
 * 用户可一键添加常见的 Header 配置
 */
export const SUGGESTED_HEADERS: Record<string, { headerName: string; valueTemplate: string; label: string; description: string }> = {
  authorization: {
    headerName: "Authorization",
    valueTemplate: "Bearer ${auth_token}",
    label: i18n.t("store:types.label_11"),
    description: i18n.t("store:types.description_12"),
  },
  tenantId: {
    headerName: "tenant-id",
    valueTemplate: "${tenantId}",
    label: i18n.t("store:types.label_13"),
    description: i18n.t("store:types.description_14"),
  },
  visitTenantId: {
    headerName: "visit-tenant-id",
    valueTemplate: "${visit_tenant_id}",
    label: i18n.t("store:types.label_15"),
    description: i18n.t("store:types.description_16"),
  },
  apiKey: {
    headerName: "X-API-Key",
    valueTemplate: "${api_key}",
    label: "API Key",
    description: i18n.t("store:types.description_17"),
  },
  contentType: {
    headerName: "Content-Type",
    valueTemplate: "application/json",
    label: i18n.t("store:types.label_18"),
    description: i18n.t("store:types.description_19"),
  },
};

export interface WebsiteAuthUser {
  id?: string;
  username?: string;
  email?: string;
  name?: string;
  displayName?: string;
  avatar?: string;
  role?: string;
  permissions?: string[];
  [key: string]: unknown;
}

export interface WebsiteLoginResult {
  token?: string;
  refreshToken?: string;
  expiresAt?: number;
  user?: WebsiteAuthUser;
  cookieBased?: boolean;
}

/**
 * v6 响应成败判断配置（通用化：不绑定任何特定后端的业务码/错误字段）
 *
 * 用于判定"业务成功/失败"。与 HTTP 传输层状态码(response.ok)相互独立——
 * 很多后端业务失败也返回 HTTP 200，错误信息放在某个业务字段里。
 *
 * - codePath:      业务码字段路径（点号分隔）。"" = 不检查外层业务码（宽松模式，
 *                  HTTP 200 即成功，兼容返回纯数据的后端）。默认关闭以保持零迁移。
 * - successCodes:  codePath 取值命中这些数字即成功。
 * - msgPath:       错误信息字段路径。
 * - msgFallback:   错误信息缺失时的兜底文案。
 *
 * 判断结果：业务失败 → 返回错误文案；成功或未识别（无业务码字段）→ 返回 null。
 */
export interface ResponseValidationConfig {
  codePath: string;
  successCodes: number[];
  msgPath: string;
  msgFallback: string;
}

export const DEFAULT_RESPONSE_VALIDATION: ResponseValidationConfig = {
  codePath: "",
  successCodes: [0, 200],
  msgPath: "msg",
  msgFallback: i18n.t("store:types.msgFallback_20"),
};

export interface WebsiteAuthConfig {
  token: TokenConfig;
  refresh: RefreshConfig;
  headerConfigs: HeaderConfig[];
  endpoints: AuthEndpoint[];
  responseMappings: ResponseMapping[];
  /** v6 响应成败判断配置 */
  validation: ResponseValidationConfig;
  /** v5 动态认证参数：登录表单运行时按此列表渲染输入框 */
  authParams: AuthParam[];
  /** v5 用户信息展示配置：指定哪些缓存键映射到哪种显示类型 */
  userDisplayConfig: UserDisplayConfig[];
}

/**
 * v7 请求内容类型配置（通用化：不绑定 JSON）
 *
 * 按端点/请求配置请求体的编码方式，默认 JSON 零迁移。
 * 输入支持简述关键字与完整 MIME：
 *   "" / "json" / "application/json"                 → JSON 编码
 *   "form" / "application/x-www-form-urlencoded"     → URLSearchParams 编码
 *   "formData" / "multipart/form-data"               → FormData（浏览器自动 boundary）
 *   其它字符串                                        → 自定义 MIME
 */
export type ContentTypeChoice =
  | "json"
  | "form"
  | "formData"
  | "custom";

/**
 * 按内容类型编码认证请求体的产物
 */
export interface EncodedAuthBody {
  /** 需合并的附加请求头（含 Content-Type 时以它为准） */
  headers: Record<string, string>;
  /** 编码后的请求体 */
  body: string | FormData | undefined;
  /** 是否需要移除 Content-Type（multipart/form-data，浏览器自动设置 boundary） */
  forceNoContentType: boolean;
}
