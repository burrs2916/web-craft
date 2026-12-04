/**
 * 注册认证组件 · OAuth 按钮。
 * 从 registerAuthComponents.ts 迁出，仅做代码搬迁。
 */
import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { BUILTIN_BACKEND_DEPENDENT_TYPES } from "../data/backendRequirement";
import { withStaticSiteAuthGate } from "../renderers/staticSiteAuthGate";

export function registerAuthOauthButton(): void {
  // ─── OAuth 按钮 ───
  componentRegistry.register({
    type: "auth-oauth-button",
    name: i18n.t("editor:oauthButton.name_OAuth_登录_44"),
    icon: "vpn_key",
    description: i18n.t("editor:oauthButton.description_OAuth_2_0_授权码模式登录按_42"),
    category: "ccat_auth",
    version: "1.0.0",
    backendRequirement: BUILTIN_BACKEND_DEPENDENT_TYPES["auth-oauth-button"],
    builtIn: true,
    enabled: true,
    defaultSize: { width: 200, height: 40 },
    minSize: { width: 120, height: 28 },
    defaultConfig: {
      text: i18n.t("editor:oauthButton.text_使用第三方登录_43"),
      authUrl: "",
      clientId: "",
      clientSecret: "",
      redirectUri: "",
      scope: "openid profile email",
      usePKCE: false,
      tokenEndpoint: "",
      userInfoEndpoint: "",
      tokenField: "access_token",
      refreshTokenField: "refresh_token",
      expiresInField: "expires_in",
      syncWithLoginForm: true,
      tokenKey: "auth_token",
      tokenStorage: "localStorage",
      variant: "outlined",
      bgColor: "#1976d2",
      textColor: "#ffffff",
      fontSize: 14,
      borderRadius: 4,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/OAuthButtonRenderer").then(m => ({ default: withStaticSiteAuthGate(m.OAuthButtonRenderer) }))),
    configSchema: [
      { key: "text", label: i18n.t("editor:oauthButton.label_按钮文字_1"), type: "text" , group: i18n.t("editor:oauthButton.group_OAuth_配置_22") },
      { key: "authUrl", label: i18n.t("editor:oauthButton.label_授权_URL_2"), type: "text", placeholder: "https://accounts.google.com/o/oauth2/v2/auth" , group: i18n.t("editor:oauthButton.group_OAuth_配置_23") },
      { key: "clientId", label: "Client ID", type: "text" , group: i18n.t("editor:oauthButton.group_OAuth_配置_24") },
      { key: "clientSecret", label: "Client Secret", type: "text", hidden: (c) => c.usePKCE === true, help: i18n.t("editor:oauthButton.help_PKCE_模式无需填写_标准授权码模_45") , group: i18n.t("editor:oauthButton.group_OAuth_配置_25") },
      { key: "redirectUri", label: i18n.t("editor:oauthButton.label_回调地址_3"), type: "text", placeholder: "https://yoursite.com/callback" , group: i18n.t("editor:oauthButton.group_OAuth_配置_26") },
      { key: "scope", label: "Scope", type: "text" , group: i18n.t("editor:oauthButton.group_OAuth_配置_27") },
      { key: "usePKCE", label: i18n.t("editor:oauthButton.label_启用_PKCE_4"), type: "toggle" , group: i18n.t("editor:oauthButton.group_OAuth_配置_28") },
      { key: "tokenEndpoint", label: i18n.t("editor:oauthButton.label_Token_端点_5"), type: "text", placeholder: "https://oauth2.googleapis.com/token", help: i18n.t("editor:oauthButton.help_用授权码换_access_token_46") , group: i18n.t("editor:oauthButton.group_Token_交换_29") },
      { key: "userInfoEndpoint", label: i18n.t("editor:oauthButton.label_用户信息端点_6"), type: "text", placeholder: "https://openidconnect.googleapis.com/v1/userinfo", help: i18n.t("editor:oauthButton.help_获取用户信息的_API_地址_可选_47") , group: i18n.t("editor:oauthButton.group_Token_交换_30") },
      { key: "tokenField", label: i18n.t("editor:oauthButton.label_Token_字段路径_7"), type: "text", placeholder: "access_token", help: i18n.t("editor:oauthButton.help_token_端点响应中凭证字段的路径_48") , group: i18n.t("editor:oauthButton.group_Token_交换_31") },
      { key: "refreshTokenField", label: i18n.t("editor:oauthButton.label_刷新令牌字段_8"), type: "text", placeholder: "refresh_token", help: i18n.t("editor:oauthButton.help_token_端点响应中刷新令牌字段的_49") , group: i18n.t("editor:oauthButton.group_Token_交换_32") },
      { key: "expiresInField", label: i18n.t("editor:oauthButton.label_过期秒数字段_9"), type: "text", placeholder: "expires_in", help: i18n.t("editor:oauthButton.help_token_端点响应中过期时间_秒_50") , group: i18n.t("editor:oauthButton.group_Token_交换_33") },
      { key: "syncWithLoginForm", label: i18n.t("editor:oauthButton.label_与登录组件同步配置_10"), type: "toggle", defaultValue: true, help: i18n.t("editor:oauthButton.help_开启时自动跟随登录表单的_Token_51"), group: i18n.t("editor:oauthButton.group_Token_交换_34") },
      { key: "tokenKey", label: i18n.t("editor:oauthButton.label_Token_键名_11"), type: "text", placeholder: "auth_token", help: i18n.t("editor:oauthButton.help_必须与登录组件的_Token_键名一_52"), hidden: (c) => c.syncWithLoginForm !== false, group: i18n.t("editor:oauthButton.group_Token_交换_35") },
        { key: "tokenStorage", label: i18n.t("editor:oauthButton.label_存储方式_12"), type: "select", group: i18n.t("editor:oauthButton.group_Token_交换_36"),
        options: [
          { label: "localStorage", value: "localStorage" },
          { label: "sessionStorage", value: "sessionStorage" },
          { label: i18n.t("editor:oauthButton.label_内存_刷新页面后清除_13"), value: "memory" },
        ],
        help: i18n.t("editor:oauthButton.help_内存模式仅限单页应用_多页面站点请用_53"),
        hidden: (c) => c.syncWithLoginForm !== false,
      },
        { key: "variant", label: i18n.t("editor:oauthButton.label_样式_14"), type: "select", group: i18n.t("editor:oauthButton.group_UI_样式_37"),        options: [
          { label: i18n.t("editor:oauthButton.label_实心_15"), value: "contained" },
          { label: i18n.t("editor:oauthButton.label_描边_16"), value: "outlined" },
          { label: i18n.t("editor:oauthButton.label_文字_17"), value: "text" },
        ],
      },
      { key: "bgColor", label: i18n.t("editor:oauthButton.label_背景色_18"), type: "color" , group: i18n.t("editor:oauthButton.group_UI_样式_38") },
      { key: "textColor", label: i18n.t("editor:oauthButton.label_文字色_19"), type: "color" , group: i18n.t("editor:oauthButton.group_UI_样式_39") },
      { key: "fontSize", label: i18n.t("editor:oauthButton.label_字体大小_20"), type: "slider", min: 10, max: 24, step: 1 , group: i18n.t("editor:oauthButton.group_UI_样式_40") },
      { key: "borderRadius", label: i18n.t("editor:oauthButton.label_圆角_21"), type: "slider", min: 0, max: 20, step: 1 , group: i18n.t("editor:oauthButton.group_UI_样式_41") },
    ],
  });
}
