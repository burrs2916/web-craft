/**
 * 注册认证组件 · 路由守卫。
 * 从 registerAuthComponents.ts 迁出，仅做代码搬迁。
 */
import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { BUILTIN_BACKEND_DEPENDENT_TYPES } from "../data/backendRequirement";
import { withStaticSiteAuthGate } from "../renderers/staticSiteAuthGate";

export function registerAuthGuard(): void {
  // ─── 路由守卫 ───
  componentRegistry.register({
    type: "auth-guard",
    name: i18n.t("editor:guard.name_路由守卫_45"),
    icon: "shield",
    description: i18n.t("editor:guard.description_未登录时显示登录入口_已登录时渲染子_44"),
    category: "ccat_auth",
    version: "1.0.0",
    backendRequirement: BUILTIN_BACKEND_DEPENDENT_TYPES["auth-guard"],
    builtIn: true,
    enabled: true,
    defaultSize: { width: 400, height: 300 },
    minSize: { width: 200, height: 150 },
    defaultConfig: {
      fallbackText: i18n.t("editor:guard.fallbackText_1"),
      fallbackButtonText: i18n.t("editor:guard.fallbackButtonText_2"),
      loginRedirectUrl: "/login",
      showLoginButton: true,
      hideWhenAuthenticated: true,
      onUnauthenticatedAction: "none",
      loginFormId: "",
      autoRedirect: false,
      autoRedirectUrl: "/login",
      checkTokenExpiry: true,
      syncWithLoginForm: true,
      tokenKey: "auth_token",
      tokenStorage: "localStorage",
      bgColor: "#f5f5f5",
      textColor: "#666666",
      buttonBgColor: "#1976d2",
      buttonTextColor: "#ffffff",
      borderRadius: 8,
      fontSize: 14,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: true,
    },
    renderer: lazy(() => import("../renderers/AuthGuardRenderer").then(m => ({ default: withStaticSiteAuthGate(m.AuthGuardRenderer) }))),
    configSchema: [
      { key: "fallbackText", label: i18n.t("editor:guard.label_提示文字_1"), type: "text" , group: i18n.t("editor:guard.group_未登录内容_25") },
      { key: "showLoginButton", label: i18n.t("editor:guard.label_显示登录按钮_2"), type: "toggle" , group: i18n.t("editor:guard.group_未登录内容_26") },
      { key: "fallbackButtonText", label: i18n.t("editor:guard.label_按钮文字_3"), type: "text", hidden: (c) => !c.showLoginButton , group: i18n.t("editor:guard.group_未登录内容_27") },
      { key: "loginRedirectUrl", label: i18n.t("editor:guard.label_登录页地址_4"), type: "text", hidden: (c) => !c.showLoginButton , group: i18n.t("editor:guard.group_未登录内容_28") },
        { key: "onUnauthenticatedAction", label: i18n.t("editor:guard.label_未认证时动作_5"), type: "select", group: i18n.t("editor:guard.group_门禁行为_29"),        options: [
          { label: i18n.t("editor:guard.label_仅显示_fallback_默认_6"), value: "none" },
          { label: i18n.t("editor:guard.label_唤起页面上的登录表单_7"), value: "dispatchEvent" },
          { label: i18n.t("editor:guard.label_显示内嵌登录弹窗_8"), value: "showLoginDialog" },
        ],
        help: i18n.t("editor:guard.help_选择_唤起登录表单_时_未认证会_d_46"),
      },
      { key: "loginFormId", label: i18n.t("editor:guard.label_登录表单组件_9"), type: "select", placeholder: i18n.t("editor:guard.placeholder_选择登录表单组件_24"), help: i18n.t("editor:guard.help_目标_login_form_的组件_47"), hidden: (c) => (c.onUnauthenticatedAction as string) !== "dispatchEvent" && (c.onUnauthenticatedAction as string) !== "showLoginDialog" , group: i18n.t("editor:guard.group_门禁行为_30") },
      // ── 自动跳转 ──
      { key: "autoRedirect", label: i18n.t("editor:guard.label_未认证自动跳转_10"), type: "toggle", help: i18n.t("editor:guard.help_启用后_未认证时自动跳转到指定_UR_48") , group: i18n.t("editor:guard.group_门禁行为_31") },
      { key: "autoRedirectUrl", label: i18n.t("editor:guard.label_跳转地址_11"), type: "text", hidden: (c) => !c.autoRedirect , group: i18n.t("editor:guard.group_门禁行为_32") },
      // ── 认证校验 ──
      { key: "checkTokenExpiry", label: i18n.t("editor:guard.label_检查_token_过期_12"), type: "toggle", help: i18n.t("editor:guard.help_启用后_JWT_模式下检查_toke_49") , group: i18n.t("editor:guard.group_认证校验_33") },
      { key: "syncWithLoginForm", label: i18n.t("editor:guard.label_与登录组件同步配置_13"), type: "toggle", defaultValue: true, help: i18n.t("editor:guard.help_开启时自动跟随登录表单的_Token_50"), group: i18n.t("editor:guard.group_认证校验_34") },
      { key: "tokenKey", label: i18n.t("editor:guard.label_Token_键名_14"), type: "text", help: i18n.t("editor:guard.help_必须与登录组件的_Token_键名一_51"), hidden: (c) => c.syncWithLoginForm !== false, group: i18n.t("editor:guard.group_认证校验_35") },
        { key: "tokenStorage", label: i18n.t("editor:guard.label_存储方式_15"), type: "select", group: i18n.t("editor:guard.group_认证校验_36"),
        options: [
          { label: "localStorage", value: "localStorage" },
          { label: "sessionStorage", value: "sessionStorage" },
          { label: i18n.t("editor:guard.label_内存_刷新页面后清除_16"), value: "memory" },
        ],
        help: i18n.t("editor:guard.help_内存模式仅限单页应用_多页面站点请用_52"),
        hidden: (c) => c.syncWithLoginForm !== false,
      },
      { key: "bgColor", label: i18n.t("editor:guard.label_背景色_17"), type: "color" , group: i18n.t("editor:guard.group_UI_样式_37") },
      { key: "textColor", label: i18n.t("editor:guard.label_文字颜色_18"), type: "color" , group: i18n.t("editor:guard.group_UI_样式_38") },
      { key: "buttonBgColor", label: i18n.t("editor:guard.label_按钮背景色_19"), type: "color" , group: i18n.t("editor:guard.group_UI_样式_39") },
      { key: "buttonTextColor", label: i18n.t("editor:guard.label_按钮文字色_20"), type: "color" , group: i18n.t("editor:guard.group_UI_样式_40") },
      { key: "borderRadius", label: i18n.t("editor:guard.label_圆角_21"), type: "slider", min: 0, max: 20, step: 1 , group: i18n.t("editor:guard.group_UI_样式_41") },
      { key: "fontSize", label: i18n.t("editor:guard.label_字体大小_22"), type: "slider", min: 10, max: 24, step: 1 , group: i18n.t("editor:guard.group_UI_样式_42") },
      { key: "hideWhenAuthenticated", label: i18n.t("editor:guard.label_已认证时隐藏守卫_23"), type: "toggle" , group: i18n.t("editor:guard.group_行为_43") },
    ],
  });
}
