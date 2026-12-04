/**
 * 注册认证组件 · SSO 按钮。
 * 从 registerAuthComponents.ts 迁出，仅做代码搬迁。
 */
import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { BUILTIN_BACKEND_DEPENDENT_TYPES } from "../data/backendRequirement";
import { withStaticSiteAuthGate } from "../renderers/staticSiteAuthGate";

export function registerAuthSsoButton(): void {
  // ─── SSO 按钮 ───
  componentRegistry.register({
    type: "auth-sso-button",
    name: i18n.t("editor:ssoButton.name_SSO_登录_51"),
    icon: "domain",
    description: i18n.t("editor:ssoButton.description_SSO_单点登录按钮_支持_CAS_49"),
    category: "ccat_auth",
    version: "2.0.0",
    backendRequirement: BUILTIN_BACKEND_DEPENDENT_TYPES["auth-sso-button"],
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 40 },
    minSize: { width: 120, height: 28 },
    defaultConfig: {
      text: i18n.t("editor:ssoButton.text_SSO_登录_50"),
      ssoUrl: "",
      protocol: "oidc",
      // 回调与 Token 交换
      tokenEndpoint: "",
      userInfoEndpoint: "",
      redirectUri: "",
      // Token 存储与认证体系联动
      syncWithLoginForm: true,
      tokenKey: "auth_token",
      tokenStorage: "localStorage",
      tokenField: "access_token",
      refreshTokenField: "refresh_token",
      expiresInField: "expires_in",
      userField: "user",
      // 登录后行为
      redirectOnSuccess: "",
      redirectDelay: 1500,
      // UI 样式
      variant: "outlined",
      bgColor: "#1976d2",
      textColor: "#ffffff",
      borderColor: "#1976d2",
      fontSize: 14,
      borderRadius: 4,
      fullWidth: true,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/SSOButtonRenderer").then(m => ({ default: withStaticSiteAuthGate(m.SSOButtonRenderer) }))),
    configSchema: [
      // ─── SSO 配置 ───
      { key: "text", label: i18n.t("editor:ssoButton.label_按钮文字_1"), type: "text", group: i18n.t("editor:ssoButton.group_SSO_配置_27") },
      { key: "ssoUrl", label: i18n.t("editor:ssoButton.label_SSO_授权地址_2"), type: "text", placeholder: "https://sso.example.com/authorize", group: i18n.t("editor:ssoButton.group_SSO_配置_28") },
        { key: "protocol", label: i18n.t("editor:ssoButton.label_协议_3"), type: "select", group: i18n.t("editor:ssoButton.group_SSO_配置_29"),        options: [
          { label: "OIDC", value: "oidc" },
          { label: "CAS", value: "cas" },
          { label: "SAML", value: "saml" },
        ],
      },
      // ─── Token 交换 ───
      { key: "redirectUri", label: i18n.t("editor:ssoButton.label_回调地址_4"), type: "text", placeholder: "https://yoursite.com/callback", group: i18n.t("editor:ssoButton.group_Token_交换_30") },
      { key: "tokenEndpoint", label: i18n.t("editor:ssoButton.label_Token_端点_5"), type: "text", placeholder: "https://sso.example.com/token", help: i18n.t("editor:ssoButton.help_用授权码_token_换_acces_52"), group: i18n.t("editor:ssoButton.group_Token_交换_31") },
      { key: "userInfoEndpoint", label: i18n.t("editor:ssoButton.label_用户信息端点_6"), type: "text", placeholder: "https://sso.example.com/userinfo", help: i18n.t("editor:ssoButton.help_获取用户信息的_API_地址_可选_53"), group: i18n.t("editor:ssoButton.group_Token_交换_32") },
      { key: "tokenField", label: i18n.t("editor:ssoButton.label_响应_Token_字段_7"), type: "text", placeholder: "access_token", help: i18n.t("editor:ssoButton.help_Token_端点响应中凭证字段的路径_54"), group: i18n.t("editor:ssoButton.group_Token_交换_33") },
      { key: "refreshTokenField", label: i18n.t("editor:ssoButton.label_刷新令牌字段_8"), type: "text", placeholder: "refresh_token", help: i18n.t("editor:ssoButton.help_Token_端点响应中刷新令牌字段的_55"), group: i18n.t("editor:ssoButton.group_Token_交换_34") },
      { key: "expiresInField", label: i18n.t("editor:ssoButton.label_过期秒数字段_9"), type: "text", placeholder: "expires_in", help: i18n.t("editor:ssoButton.help_Token_端点响应中过期时间_秒_56"), group: i18n.t("editor:ssoButton.group_Token_交换_35") },
      { key: "userField", label: i18n.t("editor:ssoButton.label_响应_User_字段_10"), type: "text", placeholder: "user", help: i18n.t("editor:ssoButton.help_用户信息响应中用户对象的字段名_57"), group: i18n.t("editor:ssoButton.group_Token_交换_36") },
      // ─── 认证联动 ───
      { key: "syncWithLoginForm", label: i18n.t("editor:ssoButton.label_与登录组件同步配置_11"), type: "toggle", defaultValue: true, help: i18n.t("editor:ssoButton.help_开启时自动跟随登录表单的_Token_58"), group: i18n.t("editor:ssoButton.group_认证联动_37") },
      { key: "tokenKey", label: i18n.t("editor:ssoButton.label_存储键名_12"), type: "text", placeholder: "auth_token", help: i18n.t("editor:ssoButton.help_必须与登录组件的_Token_键名一_59"), hidden: (c) => c.syncWithLoginForm !== false, group: i18n.t("editor:ssoButton.group_认证联动_38") },
        { key: "tokenStorage", label: i18n.t("editor:ssoButton.label_存储方式_13"), type: "select", group: i18n.t("editor:ssoButton.group_认证联动_39"),
        options: [
          { label: "localStorage", value: "localStorage" },
          { label: "sessionStorage", value: "sessionStorage" },
          { label: i18n.t("editor:ssoButton.label_内存_刷新页面后清除_14"), value: "memory" },
        ],
        help: i18n.t("editor:ssoButton.help_内存模式仅限单页应用_多页面站点请用_60"),
        hidden: (c) => c.syncWithLoginForm !== false,
      },
      // ─── 登录后行为 ───
      { key: "redirectOnSuccess", label: i18n.t("editor:ssoButton.label_成功跳转地址_15"), type: "text", placeholder: "/dashboard", help: i18n.t("editor:ssoButton.help_留空则不跳转_61"), group: i18n.t("editor:ssoButton.group_登录后行为_40") },
      { key: "redirectDelay", label: i18n.t("editor:ssoButton.label_跳转延迟_ms_16"), type: "slider", min: 0, max: 5000, step: 100, group: i18n.t("editor:ssoButton.group_登录后行为_41") },
      // ─── UI 样式 ───
        { key: "variant", label: i18n.t("editor:ssoButton.label_样式_17"), type: "select", group: i18n.t("editor:ssoButton.group_UI_样式_42"),        options: [
          { label: i18n.t("editor:ssoButton.label_实心_18"), value: "contained" },
          { label: i18n.t("editor:ssoButton.label_描边_19"), value: "outlined" },
          { label: i18n.t("editor:ssoButton.label_文字_20"), value: "text" },
        ],
      },
      { key: "bgColor", label: i18n.t("editor:ssoButton.label_背景色_21"), type: "color", group: i18n.t("editor:ssoButton.group_UI_样式_43") },
      { key: "textColor", label: i18n.t("editor:ssoButton.label_文字色_22"), type: "color", group: i18n.t("editor:ssoButton.group_UI_样式_44") },
      { key: "borderColor", label: i18n.t("editor:ssoButton.label_边框色_23"), type: "color", group: i18n.t("editor:ssoButton.group_UI_样式_45"), hidden: (c) => c.variant === "text" },
      { key: "fontSize", label: i18n.t("editor:ssoButton.label_字体大小_24"), type: "slider", min: 10, max: 24, step: 1, group: i18n.t("editor:ssoButton.group_UI_样式_46") },
      { key: "borderRadius", label: i18n.t("editor:ssoButton.label_圆角_25"), type: "slider", min: 0, max: 20, step: 1, group: i18n.t("editor:ssoButton.group_UI_样式_47") },
      { key: "fullWidth", label: i18n.t("editor:ssoButton.label_撑满宽度_26"), type: "toggle", group: i18n.t("editor:ssoButton.group_UI_样式_48") },
    ],
  });
}
