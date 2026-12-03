/**
 * 后端依赖组件 × siteMode 闸门（声明制）。
 *
 * 组件在注册时用 `ComponentDefinition.backendRequirement` 声明对后端 API 的依赖
 * （缺省 = 纯前端组件）。站点 `siteMode=static` 时这类组件三重受限：
 * 1. 组件面板置灰并拦截拖入（本模块供面板与画布落点共用）；
 * 2. Agent `component_add` 拒收（executor.ts，错误码 `WC_SITE_MODE_COMPONENT_BLOCKED`）；
 * 3. 发布/预览产物降级渲染（codegen 端）。
 */
import i18n from "../../core/i18n";

/** 组件面板置灰时的提示文案（一条一职责：拖入拦截与 Agent 报错共用同义表述） */
export const SITE_MODE_STATIC_BLOCK_TEXT = i18n.t("editor:backendRequirement.s_1");

/**
 * 静态站认证组件降级说明条文案（ccat_auth 各组件 codegen 共用，一字不差 → 契约测试锚点）。
 * login-form 沿用既有专属文案（登录功能已停用），不换词。
 */
export const STATIC_SITE_AUTH_DEGRADE_TEXT = i18n.t("editor:backendRequirement.s_2");

/** 组件是否声明了后端依赖（未声明 = none = 纯前端组件） */
export function isBackendDependentDefinition(
  def: { backendRequirement?: ComponentBackendRequirement } | undefined,
): boolean {
  return !!def?.backendRequirement;
}

/** 组件在给定站点模式下是否被禁用（当前仅 static 站拦截） */
export function isComponentBlockedBySiteMode(
  def: { backendRequirement?: ComponentBackendRequirement } | undefined,
  siteMode: string | undefined,
): boolean {
  return !!def?.backendRequirement && siteMode === "static";
}

/** 供非类型模块（如 executor）引用的类型别名 */
export type ComponentBackendRequirement =
  | "auth"
  | "submit-endpoint"
  | "api-data";

/**
 * 内置后端依赖组件的声明表（单一真源）：
 * - 组件注册处（registerAuthComponents 等）从本表取 `backendRequirement` 值；
 * - codegen 端 `inferSiteMode` 扫描组件类型时也引用本表 —— auto 站含这些组件即推断为 dynamic
 *   （组件面板/执行器闸门走注册表声明的 def.backendRequirement，对未来的插件组件同样生效）。
 *
 * 裁决口径：
 * - **认证组件组（ccat_auth）整组声明**：登录/注册/守卫/登出/会话/令牌的语义离了后端
 *   都不成立，静态站整组禁用（面板置灰 + 拖入拦截 + Agent 拒收 + 产物降级），没有例外。
 *   契约测试 auth-group-backend-requirement.test.ts 锁"整组声明"，新增认证组件漏声明即红灯；
 * - **表单容器不在此表**：收集/校验/GET 跳转是纯前端语义，静态站可用；
 *   其"提交到后端"是可选配置（submitUrl），依赖降级到行为层 —— 产物端
 *   codegen/components/form/container.ts 对静态站的写提交做诚实告警。
 */
export const BUILTIN_BACKEND_DEPENDENT_TYPES: Readonly<Record<string, ComponentBackendRequirement>> = {
  "auth-guard": "auth",
  "auth-login-form": "auth",
  "auth-register-form": "auth",
  "auth-logout-button": "auth",
  "auth-oauth-button": "auth",
  "auth-sso-button": "auth",
  "auth-user-profile": "auth",
  "auth-api-key-config": "auth",
};
