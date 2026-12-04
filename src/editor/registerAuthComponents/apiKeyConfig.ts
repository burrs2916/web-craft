/**
 * 注册认证组件 · API Key 配置。
 * 从 registerAuthComponents.ts 迁出，仅做代码搬迁。
 */
import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { BUILTIN_BACKEND_DEPENDENT_TYPES } from "../data/backendRequirement";
import { withStaticSiteAuthGate } from "../renderers/staticSiteAuthGate";

export function registerAuthApiKeyConfig(): void {
  // ─── API Key 配置 ───
  componentRegistry.register({
    type: "auth-api-key-config",
    name: i18n.t("editor:apiKeyConfig.name_API_Key_配置_46"),
    icon: "admin_panel_settings",
    description: i18n.t("editor:apiKeyConfig.description_API_Key_输入组件_支持_he_45"),
    category: "ccat_auth",
    version: "2.0.0",
    backendRequirement: BUILTIN_BACKEND_DEPENDENT_TYPES["auth-api-key-config"],
    builtIn: true,
    enabled: true,
    defaultSize: { width: 300, height: 44 },
    minSize: { width: 200, height: 36 },
    defaultConfig: {
      headerName: "X-API-Key",
      position: "header",
      placeholder: i18n.t("editor:apiKeyConfig.placeholder_输入_API_Key_25"),
      buttonText: i18n.t("editor:apiKeyConfig.buttonText_保存_51"),
      // 认证联动
      syncWithLoginForm: true,
      tokenKey: "auth_token",
      tokenStorage: "localStorage",
      // 登录后行为
      redirectOnSuccess: "",
      redirectDelay: 1500,
      // UI 样式
      bgColor: "#ffffff",
      textColor: "#333333",
      borderColor: "#d0d0d8",
      buttonBgColor: "#1976d2",
      buttonTextColor: "#ffffff",
      variant: "contained",
      fontSize: 14,
      borderRadius: 8,
      fullWidth: true,
      showPasswordToggle: true,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/ApiKeyConfigRenderer").then(m => ({ default: withStaticSiteAuthGate(m.ApiKeyConfigRenderer) }))),
    configSchema: [
      // ─── API Key 配置 ───
      { key: "headerName", label: i18n.t("editor:apiKeyConfig.label_Header_名称_1"), type: "text", placeholder: "X-API-Key", group: i18n.t("editor:apiKeyConfig.group_API_Key_配置_26") },
        { key: "position", label: i18n.t("editor:apiKeyConfig.label_注入位置_2"), type: "select", group: i18n.t("editor:apiKeyConfig.group_API_Key_配置_27"),        options: [
          { label: "Header", value: "header" },
          { label: i18n.t("editor:apiKeyConfig.label_Query_参数_3"), value: "query" },
        ],
      },
      { key: "placeholder", label: i18n.t("editor:apiKeyConfig.label_输入框占位文字_4"), type: "text", group: i18n.t("editor:apiKeyConfig.group_API_Key_配置_28") },
      { key: "buttonText", label: i18n.t("editor:apiKeyConfig.label_按钮文字_5"), type: "text", group: i18n.t("editor:apiKeyConfig.group_API_Key_配置_29") },
      // ─── 认证联动 ───
      { key: "syncWithLoginForm", label: i18n.t("editor:apiKeyConfig.label_与登录组件同步配置_6"), type: "toggle", defaultValue: true, help: i18n.t("editor:apiKeyConfig.help_开启时自动跟随登录表单的_Token_47"), group: i18n.t("editor:apiKeyConfig.group_认证联动_30") },
      { key: "tokenKey", label: i18n.t("editor:apiKeyConfig.label_存储键名_7"), type: "text", placeholder: "auth_token", help: i18n.t("editor:apiKeyConfig.help_必须与登录组件的_Token_键名一_48"), hidden: (c) => c.syncWithLoginForm !== false, group: i18n.t("editor:apiKeyConfig.group_认证联动_31") },
        { key: "tokenStorage", label: i18n.t("editor:apiKeyConfig.label_存储方式_8"), type: "select", group: i18n.t("editor:apiKeyConfig.group_认证联动_32"),
        options: [
          { label: "localStorage", value: "localStorage" },
          { label: "sessionStorage", value: "sessionStorage" },
          { label: i18n.t("editor:apiKeyConfig.label_内存_刷新页面后清除_9"), value: "memory" },
        ],
        help: i18n.t("editor:apiKeyConfig.help_内存模式仅限单页应用_多页面站点请用_49"),
        hidden: (c) => c.syncWithLoginForm !== false,
      },
      // ─── 登录后行为 ───
      { key: "redirectOnSuccess", label: i18n.t("editor:apiKeyConfig.label_成功跳转地址_10"), type: "text", placeholder: "/dashboard", help: i18n.t("editor:apiKeyConfig.help_留空则不跳转_50"), group: i18n.t("editor:apiKeyConfig.group_登录后行为_33") },
      { key: "redirectDelay", label: i18n.t("editor:apiKeyConfig.label_跳转延迟_ms_11"), type: "slider", min: 0, max: 5000, step: 100, group: i18n.t("editor:apiKeyConfig.group_登录后行为_34") },
      // ─── UI 样式 ───
        { key: "variant", label: i18n.t("editor:apiKeyConfig.label_按钮样式_12"), type: "select", group: i18n.t("editor:apiKeyConfig.group_UI_样式_35"),        options: [
          { label: i18n.t("editor:apiKeyConfig.label_实心_13"), value: "contained" },
          { label: i18n.t("editor:apiKeyConfig.label_描边_14"), value: "outlined" },
          { label: i18n.t("editor:apiKeyConfig.label_文字_15"), value: "text" },
        ],
      },
      { key: "bgColor", label: i18n.t("editor:apiKeyConfig.label_背景色_16"), type: "color", group: i18n.t("editor:apiKeyConfig.group_UI_样式_36") },
      { key: "textColor", label: i18n.t("editor:apiKeyConfig.label_文字色_17"), type: "color", group: i18n.t("editor:apiKeyConfig.group_UI_样式_37") },
      { key: "borderColor", label: i18n.t("editor:apiKeyConfig.label_边框色_18"), type: "color", group: i18n.t("editor:apiKeyConfig.group_UI_样式_38") },
      { key: "buttonBgColor", label: i18n.t("editor:apiKeyConfig.label_按钮背景色_19"), type: "color", group: i18n.t("editor:apiKeyConfig.group_UI_样式_39") },
      { key: "buttonTextColor", label: i18n.t("editor:apiKeyConfig.label_按钮文字色_20"), type: "color", group: i18n.t("editor:apiKeyConfig.group_UI_样式_40") },
      { key: "fontSize", label: i18n.t("editor:apiKeyConfig.label_字体大小_21"), type: "slider", min: 10, max: 24, step: 1, group: i18n.t("editor:apiKeyConfig.group_UI_样式_41") },
      { key: "borderRadius", label: i18n.t("editor:apiKeyConfig.label_圆角_22"), type: "slider", min: 0, max: 20, step: 1, group: i18n.t("editor:apiKeyConfig.group_UI_样式_42") },
      { key: "fullWidth", label: i18n.t("editor:apiKeyConfig.label_撑满宽度_23"), type: "toggle", group: i18n.t("editor:apiKeyConfig.group_UI_样式_43") },
      { key: "showPasswordToggle", label: i18n.t("editor:apiKeyConfig.label_密码可见切换_24"), type: "toggle", group: i18n.t("editor:apiKeyConfig.group_UI_样式_44") },
    ],
  });
}
