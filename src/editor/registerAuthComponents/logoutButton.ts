/**
 * 注册认证组件 · 退出登录按钮。
 * 从 registerAuthComponents.ts 迁出，仅做代码搬迁。
 */
import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { BUILTIN_BACKEND_DEPENDENT_TYPES } from "../data/backendRequirement";
import { withStaticSiteAuthGate } from "../renderers/staticSiteAuthGate";

export function registerAuthLogoutButton(): void {
  // ─── 退出登录按钮 ───
  componentRegistry.register({
    type: "auth-logout-button",
    name: i18n.t("editor:logoutButton.name_退出登录_37"),
    icon: "logout",
    description: i18n.t("editor:logoutButton.description_清除认证状态并跳转_可选调用后端_l_35"),
    category: "ccat_auth",
    version: "1.0.0",
    backendRequirement: BUILTIN_BACKEND_DEPENDENT_TYPES["auth-logout-button"],
    builtIn: true,
    enabled: true,
    defaultSize: { width: 120, height: 40 },
    minSize: { width: 80, height: 28 },
    defaultConfig: {
      text: i18n.t("editor:logoutButton.text_退出登录_36"),
      redirectUrl: "/login",
      variant: "contained",
      bgColor: "#f44336",
      textColor: "#ffffff",
      fontSize: 14,
      borderRadius: 4,
      confirmBeforeLogout: false,
      confirmText: i18n.t("editor:logoutButton.confirmText_1"),
      callLogoutApi: false,
      logoutApiUrl: "",
      logoutMethod: "POST",
      // v5 联动：Token 存储配置（必须与 login-form 的 tokenKey/tokenStorage 一致）
      syncWithLoginForm: true,
      tokenKey: "auth_token",
      tokenStorage: "localStorage",
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/LogoutButtonRenderer").then(m => ({ default: withStaticSiteAuthGate(m.LogoutButtonRenderer) }))),
    configSchema: [
      { key: "text", label: i18n.t("editor:logoutButton.label_按钮文字_1"), type: "text" , group: i18n.t("editor:logoutButton.group_基本配置_20") },
      { key: "redirectUrl", label: i18n.t("editor:logoutButton.label_跳转地址_2"), type: "text" , group: i18n.t("editor:logoutButton.group_基本配置_21") },
        { key: "variant", label: i18n.t("editor:logoutButton.label_样式_3"), type: "select", group: i18n.t("editor:logoutButton.group_基本配置_22"),        options: [
          { label: i18n.t("editor:logoutButton.label_实心_4"), value: "contained" },
          { label: i18n.t("editor:logoutButton.label_描边_5"), value: "outlined" },
          { label: i18n.t("editor:logoutButton.label_文字_6"), value: "text" },
        ],
      },
      { key: "bgColor", label: i18n.t("editor:logoutButton.label_背景色_7"), type: "color" , group: i18n.t("editor:logoutButton.group_UI_样式_23") },
      { key: "textColor", label: i18n.t("editor:logoutButton.label_文字色_8"), type: "color" , group: i18n.t("editor:logoutButton.group_UI_样式_24") },
      { key: "fontSize", label: i18n.t("editor:logoutButton.label_字体大小_9"), type: "slider", min: 10, max: 24, step: 1 , group: i18n.t("editor:logoutButton.group_UI_样式_25") },
      { key: "borderRadius", label: i18n.t("editor:logoutButton.label_圆角_10"), type: "slider", min: 0, max: 20, step: 1 , group: i18n.t("editor:logoutButton.group_UI_样式_26") },
      { key: "confirmBeforeLogout", label: i18n.t("editor:logoutButton.label_退出前确认_11"), type: "toggle" , group: i18n.t("editor:logoutButton.group_行为_27") },
      { key: "confirmText", label: i18n.t("editor:logoutButton.label_确认提示_12"), type: "text", hidden: (c) => !c.confirmBeforeLogout , group: i18n.t("editor:logoutButton.group_行为_28") },
      { key: "callLogoutApi", label: i18n.t("editor:logoutButton.label_调用后端退出_API_13"), type: "toggle" , group: i18n.t("editor:logoutButton.group_行为_29") },
      { key: "logoutApiUrl", label: i18n.t("editor:logoutButton.label_退出_API_地址_14"), type: "text", hidden: (c) => !c.callLogoutApi , group: i18n.t("editor:logoutButton.group_行为_30") },
        { key: "logoutMethod", label: i18n.t("editor:logoutButton.label_退出_API_方法_15"), type: "select", group: i18n.t("editor:logoutButton.group_行为_31"),        options: [
          { label: "POST", value: "POST" },
          { label: "GET", value: "GET" },
          { label: "DELETE", value: "DELETE" },
        ],
        hidden: (c) => !c.callLogoutApi,
      },
      { key: "syncWithLoginForm", label: i18n.t("editor:logoutButton.label_与登录组件同步配置_16"), type: "toggle", defaultValue: true, help: i18n.t("editor:logoutButton.help_开启时自动跟随登录表单的_Token_38"), group: i18n.t("editor:logoutButton.group_联动配置_32") },
      { key: "tokenKey", label: i18n.t("editor:logoutButton.label_Token_键名_17"), type: "text", placeholder: "auth_token", help: i18n.t("editor:logoutButton.help_必须与登录组件的_Token_键名一_39"), hidden: (c) => c.syncWithLoginForm !== false, group: i18n.t("editor:logoutButton.group_联动配置_33") },
        { key: "tokenStorage", label: i18n.t("editor:logoutButton.label_存储方式_18"), type: "select", group: i18n.t("editor:logoutButton.group_联动配置_34"),
        options: [
          { label: "localStorage", value: "localStorage" },
          { label: "sessionStorage", value: "sessionStorage" },
          { label: i18n.t("editor:logoutButton.label_内存_刷新页面后清除_19"), value: "memory" },
        ],
        help: i18n.t("editor:logoutButton.help_内存模式仅限单页应用_多页面站点请用_40"),
        hidden: (c) => c.syncWithLoginForm !== false,
      },
    ],
  });
}
