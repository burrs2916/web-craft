/**
 * 注册认证组件 · 登录表单。
 * 从 registerAuthComponents.ts 迁出，仅做代码搬迁。
 */
import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { BUILTIN_BACKEND_DEPENDENT_TYPES } from "../data/backendRequirement";
import { getAllAuthPresets } from "./presets";
import { withStaticSiteAuthGate } from "../renderers/staticSiteAuthGate";

export function registerLoginForm(): void {
  // ─── 登录表单 ───
  componentRegistry.register({
    type: "auth-login-form",
    name: i18n.t("editor:loginForm.name_登录表单_384"),
    icon: "login",
    description: i18n.t("editor:loginForm.description_支持_Session_JWT_Bas_383"),
    category: "ccat_auth",
    version: "2.0.0",
    backendRequirement: BUILTIN_BACKEND_DEPENDENT_TYPES["auth-login-form"],
    builtIn: true,
    enabled: true,
    defaultSize: { width: 380, height: 420 },
    minSize: { width: 280, height: 300 },
    defaultConfig: {
      // ── 预设模板（v3） ──
      authPreset: "custom",
      showAdvanced: false,
      savePresetName: "",

      // ── 端点编排（v4 统一管理 login/logout/refresh/userInfo/register） ──
      endpoints: [
        {
          id: "ep_login",
          name: i18n.t("editor:loginForm.name_登录_385"),
          endpointType: "login",
          path: "",
          method: "POST",
        },
        {
          id: "ep_refresh",
          name: i18n.t("editor:loginForm.name_刷新令牌_386"),
          endpointType: "refresh",
          path: "",
          method: "POST",
        },
        {
          id: "ep_logout",
          name: i18n.t("editor:loginForm.name_登出_387"),
          endpointType: "logout",
          path: "",
          method: "POST",
        },
        {
          id: "ep_userinfo",
          name: i18n.t("editor:loginForm.name_获取用户信息_388"),
          endpointType: "userInfo",
          path: "",
          method: "GET",
        },
      ],

      // ── API 配置（向后兼容，从 endpoints 中派生） ──
      authMode: "jwt",
      apiUrl: "",
      method: "POST",
      tokenField: "token",
      refreshTokenField: "refreshToken",
      expiresInField: "expiresIn",
      userField: "user",

      // ── Token 存储配置（配置驱动 v3） ──
      tokenStorage: "localStorage",
      tokenKey: "auth_token",
      tokenHeader: "Authorization",
      tokenPrefix: "Bearer ",

      // ── 响应字段映射（配置驱动 v3） ──
      mappingTemplate: "standard-jwt",
      responseMappings: [
        { sourcePath: "token", targetKey: "auth_token", saveToCache: true },
        { sourcePath: "refreshToken", targetKey: "refreshToken", saveToCache: true },
        { sourcePath: "expiresIn", targetKey: "expiresIn", saveToCache: true, isExpirationTime: true },
        { sourcePath: "user", targetKey: "user", saveToCache: false },
      ],

      // ── 响应成败判断（v6 通用化；留空=不检查业务码，HTTP 200 即成功） ──
      codeField: "",
      successCodes: [0, 200],
      msgField: "msg",
      msgFallback: i18n.t("editor:loginForm.msgFallback_请求失败_1"),

      // ── 自定义 Header 配置（多租户等，配置驱动 v3） ──
      headerConfigs: [],

      // ── v5 动态认证参数（配置驱动，替代硬编码表单字段） ──
      useDynamicParams: false,
      authParams: [],

      // ── Token 刷新配置（配置驱动 v3） ──
      refreshEnabled: false,
      refreshThreshold: 30,
      refreshEndpointPath: "",
      refreshEndpointMethod: "POST",

      // ── 容器样式 ──
      containerBgColor: "#ffffff",
      containerBorderColor: "#e0e0e0",
      containerBorderRadius: 12,
      containerPadding: 32,
      containerShadow: "none",
      fieldGap: 16,
      initiallyHidden: false,

      // ── 标题 ──
      showTitle: true,
      titleText: i18n.t("editor:loginForm.titleText_登录_2"),
      titleFontSize: 22,
      titleColor: "#1a1a2e",
      titleFontWeight: 700,
      titleAlign: "center",
      titleMarginBottom: 4,

      // ── 副标题 ──
      showSubtitle: false,
      subtitleText: i18n.t("editor:loginForm.subtitleText_请输入您的账号信息_3"),
      subtitleFontSize: 13,
      subtitleColor: "#999999",
      subtitleAlign: "center",

      // ── 用户名输入框 ──
      usernameLabel: i18n.t("editor:loginForm.usernameLabel_用户名_4"),
      usernamePlaceholder: i18n.t("editor:loginForm.usernamePlaceholder_请输入用户名_5"),
      usernameBgColor: "#f5f5f5",
      usernameTextColor: "#333333",
      usernameBorderColor: "#d0d0d8",
      usernameFocusColor: "#1976d2",
      usernameBorderRadius: 8,
      usernameHeight: 42,
      usernameFontSize: 14,
      usernameLabelColor: "#666666",

      // ── 密码输入框 ──
      passwordLabel: i18n.t("editor:loginForm.passwordLabel_密码_6"),
      passwordPlaceholder: i18n.t("editor:loginForm.passwordPlaceholder_请输入密码_7"),
      passwordBgColor: "#f5f5f5",
      passwordTextColor: "#333333",
      passwordBorderColor: "#d0d0d8",
      passwordFocusColor: "#1976d2",
      passwordBorderRadius: 8,
      passwordHeight: 42,
      passwordFontSize: 14,
      passwordLabelColor: "#666666",
      passwordShowToggle: true,

      // ── 登录按钮 ──
      buttonText: i18n.t("editor:loginForm.buttonText_登录_8"),
      buttonBgColor: "#1976d2",
      buttonTextColor: "#ffffff",
      buttonFontSize: 15,
      buttonBorderRadius: 8,
      buttonHeight: 44,
      buttonHoverColor: "#1565c0",
      buttonFullWidth: true,

      // ── 记住我 ──
      showRemember: false,
      rememberLabel: i18n.t("editor:loginForm.rememberLabel_记住我_9"),
      rememberFontSize: 13,
      rememberColor: "#666666",
      rememberAccentColor: "#1976d2",

      // ── 忘记密码 ──
      showForgot: false,
      forgotText: i18n.t("editor:loginForm.forgotText_忘记密码_10"),
      forgotUrl: "",
      forgotLinkColor: "#1976d2",
      forgotFontSize: 13,

      // ── 错误提示 ──
      errorBgColor: "#fff3f3",
      errorTextColor: "#f44336",
      errorBorderRadius: 8,

      // ═══ 多租户（v5） ═══
      showTenantField: false,
      tenantLabel: i18n.t("editor:loginForm.tenantLabel_租户ID_11"),
      tenantPlaceholder: i18n.t("editor:loginForm.tenantPlaceholder_请输入租户ID_12"),
      tenantRequired: false,
      tenantHeaderName: "tenant-id",
      tenantDefaultValue: "",
      // 租户样式复用用户名输入框样式
      tenantBgColor: "#f5f5f5",
      tenantTextColor: "#333333",
      tenantBorderColor: "#d0d0d8",
      tenantFocusColor: "#1976d2",
      tenantBorderRadius: 8,
      tenantHeight: 42,
      tenantFontSize: 14,
      tenantLabelColor: "#666666",

      // ═══ 验证码（v5） ═══
      showCaptcha: false,
      captchaType: "image",
      captchaLabel: i18n.t("editor:loginForm.captchaLabel_图形验证码_13"),
      captchaPlaceholder: i18n.t("editor:loginForm.captchaPlaceholder_请输入验证码_14"),
      captchaEndpoint: "",
      captchaWidth: 120,
      captchaHeight: 40,
      captchaBgColor: "#f5f5f5",
      captchaTextColor: "#333333",
      captchaBorderColor: "#d0d0d8",
      captchaBorderRadius: 8,
      captchaFontSize: 14,
      captchaRefreshColor: "#1976d2",

      // ═══ 短信登录（v5） ═══
      loginType: "password",
      smsLabel: i18n.t("editor:loginForm.smsLabel_手机号_15"),
      smsPlaceholder: i18n.t("editor:loginForm.smsPlaceholder_请输入手机号_16"),
      smsCodeLabel: i18n.t("editor:loginForm.smsCodeLabel_验证码_17"),
      smsCodePlaceholder: i18n.t("editor:loginForm.smsCodePlaceholder_请输入验证码_18"),
      smsCodeLength: 6,
      smsButtonText: i18n.t("editor:loginForm.smsButtonText_获取验证码_19"),
      smsEndpoint: "",
      smsCooldown: 60,
      smsBgColor: "#f5f5f5",
      smsTextColor: "#333333",
      smsBorderColor: "#d0d0d8",
      smsBorderRadius: 8,
      smsHeight: 42,
      smsFontSize: 14,
      smsLabelColor: "#666666",
      smsCodeBgColor: "#f5f5f5",
      smsCodeTextColor: "#333333",
      smsCodeBorderColor: "#d0d0d8",
      smsCodeBorderRadius: 8,
      smsCodeHeight: 42,
      smsCodeFontSize: 14,
      smsCodeLabelColor: "#666666",
      smsButtonBgColor: "#1976d2",
      smsButtonTextColor: "#ffffff",
      smsButtonFontSize: 13,
      smsButtonBorderRadius: 8,
      smsButtonHoverColor: "#1565c0",

      // ═══ 社交登录（v5） ═══
      showSocialLogin: false,
      socialLoginTitle: i18n.t("editor:loginForm.socialLoginTitle_其他登录方式_20"),
      socialLoginTitleColor: "#999999",
      socialLoginTitleFontSize: 12,
      socialLoginGap: 12,
      socialLoginBgColor: "#f8f8f8",
      socialLoginBorderRadius: 20,
      socialLoginBorder: "1px solid #e0e0e0",
      socialLoginSize: 40,
      socialLoginLayout: "row",
      socialButtons: [
        { id: "wechat", label: i18n.t("editor:loginForm.label_微信_1"), icon: "wechat", authUrl: "", bgColor: "#07c160", textColor: "#ffffff" },
        { id: "github", label: "GitHub", icon: "github", authUrl: "", bgColor: "#333333", textColor: "#ffffff" },
        { id: "google", label: "Google", icon: "google", authUrl: "", bgColor: "#ffffff", textColor: "#333333" },
      ],
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/LoginFormRenderer").then(m => ({ default: withStaticSiteAuthGate(m.LoginFormRenderer) }))),
    configSchema: [
      // ═══════════════════════════════════════════════════════════
      // 第一层：基本配置（始终可见，最少必填）
      // ═══════════════════════════════════════════════════════════
        { key: "authPreset", label: i18n.t("editor:loginForm.label_认证预设_2"), type: "select", group: i18n.t("editor:loginForm.group_快速开始_226"),        options: Object.entries(getAllAuthPresets()).map(([value, p]) => ({
          label: p.label,
          value,
        })),
        help: i18n.t("editor:loginForm.help_选择匹配你后端的预设_所有配置自动填_389"),
      },
        { key: "authMode", label: i18n.t("editor:loginForm.label_认证模式_3"), type: "select", group: i18n.t("editor:loginForm.group_快速开始_227"),        options: [
          { label: "JWT", value: "jwt" },
          { label: "OAuth2 (Token)", value: "oauth2" },
          { label: "Session-Cookie", value: "session" },
          { label: "Basic Auth", value: "basic" },
        ],
        help: i18n.t("editor:loginForm.help_JWT_最通用_OAuth2_用于_390"),
      },
      { key: "apiUrl", label: i18n.t("editor:loginForm.label_登录_API_地址_4"), type: "text", placeholder: i18n.t("editor:loginForm.placeholder_https_api_example_222"), help: i18n.t("editor:loginForm.help_登录接口的完整_URL_或相对路径_391"), group: i18n.t("editor:loginForm.group_快速开始_228") },
      { key: "method", label: i18n.t("editor:loginForm.label_请求方法_5"), type: "select", options: [{ label: "POST", value: "POST" }, { label: "GET", value: "GET" }], help: i18n.t("editor:loginForm.help_绝大多数登录接口用_POST_392") , group: i18n.t("editor:loginForm.group_快速开始_229") },
      { key: "savePresetName", label: i18n.t("editor:loginForm.label_预设名称_6"), type: "text", placeholder: "my-backend", help: i18n.t("editor:loginForm.help_将当前配置保存为自定义预设_下次可直_393") , group: i18n.t("editor:loginForm.group_快速开始_230") },
        { key: "_savePresetAction", label: i18n.t("editor:loginForm.label_保存为自定义预设_7"), type: "action", group: i18n.t("editor:loginForm.group_快速开始_231"),        action: "saveAuthPreset",
        buttonLabel: i18n.t("editor:loginForm.buttonLabel_保存预设_21"),
        help: i18n.t("editor:loginForm.help_将当前所有认证配置保存为自定义预设_394"),
      },

      // ═══════════════════════════════════════════════════════════
      // 第二层：高级配置（选「自定义」预设或需微调时可见）
      // ═══════════════════════════════════════════════════════════
      { key: "showAdvanced", label: i18n.t("editor:loginForm.label_展开高级选项_8"), type: "toggle", help: i18n.t("editor:loginForm.help_自定义预设_手动配置端点_映射_To_395") , group: i18n.t("editor:loginForm.group_高级_232") },

      // ── 端点编排（高级） ──
        { key: "endpoints", label: i18n.t("editor:loginForm.label_API_端点列表_9"), type: "list-editor", group: i18n.t("editor:loginForm.group_端点配置_233"),        itemLabelKey: "name",
        addItemLabel: i18n.t("editor:loginForm.addItemLabel_添加端点_429"),
        itemFields: [
          { key: "id", label: "ID", type: "text", defaultValue: "" },
          { key: "name", label: i18n.t("editor:loginForm.label_名称_10"), type: "text", defaultValue: "" },
            { key: "endpointType", label: i18n.t("editor:loginForm.label_类型_11"), type: "select", defaultValue: "login",            options: [
              { label: i18n.t("editor:loginForm.label_登录_12"), value: "login" },
              { label: i18n.t("editor:loginForm.label_登出_13"), value: "logout" },
              { label: i18n.t("editor:loginForm.label_刷新_14"), value: "refresh" },
              { label: i18n.t("editor:loginForm.label_用户信息_15"), value: "userInfo" },
              { label: i18n.t("editor:loginForm.label_注册_16"), value: "register" },
              { label: i18n.t("editor:loginForm.label_其他_17"), value: "other" },
            ],
          },
          { key: "dataSourceId", label: i18n.t("editor:loginForm.label_接口定义_18"), type: "select", defaultValue: "", optionsSource: "apiDataSources",
            help: i18n.t("editor:loginForm.help_引用_API_Tab_接口定义_处已_396"),
          },
          { key: "path", label: i18n.t("editor:loginForm.label_路径_19"), type: "text", defaultValue: "", help: i18n.t("editor:loginForm.help_未引用接口定义时手填_完整_URL_397") },
            { key: "method", label: i18n.t("editor:loginForm.label_方法_20"), type: "select", defaultValue: "POST",            options: [
              { label: "GET", value: "GET" },
              { label: "POST", value: "POST" },
              { label: "PUT", value: "PUT" },
              { label: "PATCH", value: "PATCH" },
              { label: "DELETE", value: "DELETE" },
            ],
          },
            { key: "contentType", label: i18n.t("editor:loginForm.label_请求体类型_21"), type: "select", defaultValue: "",            options: [
              { label: i18n.t("editor:loginForm.label_JSON_默认_22"), value: "" },
              { label: i18n.t("editor:loginForm.label_表单_x_www_form_urle_23"), value: "form" },
              { label: i18n.t("editor:loginForm.label_多部分_multipart_form_24"), value: "formData" },
            ],
            help: i18n.t("editor:loginForm.help_按端点配置请求体的编码方式_默认_J_398"),
          },
        ],
        hidden: (c) => !c.showAdvanced,
      },

      // ── 响应映射（高级） ──
        { key: "mappingTemplate", label: i18n.t("editor:loginForm.label_映射模板_25"), type: "select", group: i18n.t("editor:loginForm.group_响应字段映射_234"),        options: [
          { label: i18n.t("editor:loginForm.label_标准_JWT_token_refre_26"), value: "standard-jwt" },
          { label: i18n.t("editor:loginForm.label_嵌套_JWT_data_token_27"), value: "nested-jwt" },
          { label: "OIDC (access_token/refresh_token/expires_in)", value: "oidc" },
          { label: i18n.t("editor:loginForm.label_自定义_28"), value: "custom" },
        ],
        help: i18n.t("editor:loginForm.help_选择匹配后端响应结构的模板_自动生成_399"),
        hidden: (c) => !c.showAdvanced || (c.authMode as string) === "session" || (c.authMode as string) === "basic",
      },
        { key: "responseMappings", label: i18n.t("editor:loginForm.label_字段映射_29"), type: "list-editor", group: i18n.t("editor:loginForm.group_响应字段映射_235"),        itemLabelKey: "sourcePath",
        addItemLabel: i18n.t("editor:loginForm.addItemLabel_添加映射_430"),
        itemFields: [
          { key: "sourcePath", label: i18n.t("editor:loginForm.label_响应路径_30"), type: "text", defaultValue: "" },
          { key: "targetKey", label: i18n.t("editor:loginForm.label_缓存键_31"), type: "text", defaultValue: "" },
          { key: "saveToCache", label: i18n.t("editor:loginForm.label_存缓存_32"), type: "toggle", defaultValue: true },
          { key: "isExpirationTime", label: i18n.t("editor:loginForm.label_过期时间_33"), type: "toggle", defaultValue: false },
        ],
        hidden: (c) => !c.showAdvanced || (c.authMode as string) === "session" || (c.authMode as string) === "basic",
      },
      { key: "tokenField", label: i18n.t("editor:loginForm.label_Token_字段路径_34"), type: "text", placeholder: "token / data.token / access_token", help: i18n.t("editor:loginForm.help_从登录响应中提取_token_的路径_400"), hidden: (c) => !c.showAdvanced || (c.authMode as string) === "session" || (c.authMode as string) === "basic" , group: i18n.t("editor:loginForm.group_响应字段映射_236") },
      { key: "refreshTokenField", label: i18n.t("editor:loginForm.label_RefreshToken_字段_35"), type: "text", placeholder: "refreshToken / refresh_token", help: i18n.t("editor:loginForm.help_留空时自动探测_401"), hidden: (c) => !c.showAdvanced || (c.authMode as string) === "session" || (c.authMode as string) === "basic" , group: i18n.t("editor:loginForm.group_响应字段映射_237") },
      { key: "expiresInField", label: i18n.t("editor:loginForm.label_过期时间字段_36"), type: "text", placeholder: "expiresIn / expires_in / expiresTime", help: i18n.t("editor:loginForm.help_留空时自动探测_402"), hidden: (c) => !c.showAdvanced || (c.authMode as string) === "session" || (c.authMode as string) === "basic" , group: i18n.t("editor:loginForm.group_响应字段映射_238") },
      { key: "userField", label: i18n.t("editor:loginForm.label_User_字段路径_37"), type: "text", placeholder: "user / data.user / userInfo", help: i18n.t("editor:loginForm.help_留空时自动探测_403"), hidden: (c) => !c.showAdvanced || (c.authMode as string) === "session" || (c.authMode as string) === "basic" , group: i18n.t("editor:loginForm.group_响应字段映射_239") },

      // ── 响应成败判断（v6，通用化：不绑定任何特定后端的业务码） ──
      { key: "codeField", label: i18n.t("editor:loginForm.label_业务码字段路径_38"), type: "text", placeholder: i18n.t("editor:loginForm.placeholder_code_data_code_留空_223"), help: i18n.t("editor:loginForm.help_很多后端业务失败也返回_HTTP_2_404"), hidden: (c) => !c.showAdvanced , group: i18n.t("editor:loginForm.group_响应成败判断_240") },
      { key: "successCodes", label: i18n.t("editor:loginForm.label_成功业务码_39"), type: "text", placeholder: "0,200", help: i18n.t("editor:loginForm.help_逗号分隔的数字_业务码命中即为成功_405"), hidden: (c) => !c.showAdvanced , group: i18n.t("editor:loginForm.group_响应成败判断_241") },
      { key: "msgField", label: i18n.t("editor:loginForm.label_错误信息字段路径_40"), type: "text", placeholder: "msg / message / data.msg", help: i18n.t("editor:loginForm.help_业务失败时从哪个字段取错误提示_406"), hidden: (c) => !c.showAdvanced , group: i18n.t("editor:loginForm.group_响应成败判断_242") },
      { key: "msgFallback", label: i18n.t("editor:loginForm.label_兜底错误文案_41"), type: "text", placeholder: i18n.t("editor:loginForm.placeholder_请求失败_224"), help: i18n.t("editor:loginForm.help_错误信息字段为空时的默认提示_407"), hidden: (c) => !c.showAdvanced , group: i18n.t("editor:loginForm.group_响应成败判断_243") },

      // ── Token 存储配置（高级） ──
        { key: "tokenStorage", label: i18n.t("editor:loginForm.label_存储方式_42"), type: "select", group: i18n.t("editor:loginForm.group_Token_存储配置_244"),        options: [
          { label: i18n.t("editor:loginForm.label_localStorage_推荐_关闭_43"), value: "localStorage" },
          { label: i18n.t("editor:loginForm.label_sessionStorage_关闭标_44"), value: "sessionStorage" },
          { label: i18n.t("editor:loginForm.label_内存_刷新页面后清除_45"), value: "memory" },
        ],
        hidden: (c) => !c.showAdvanced,
      },
      { key: "tokenKey", label: i18n.t("editor:loginForm.label_Token_键名_46"), type: "text", placeholder: "auth_token", help: i18n.t("editor:loginForm.help_存储到_localStorage_s_408"), hidden: (c) => !c.showAdvanced , group: i18n.t("editor:loginForm.group_Token_存储配置_245") },
      { key: "tokenHeader", label: i18n.t("editor:loginForm.label_Header_名称_47"), type: "text", placeholder: "Authorization", help: i18n.t("editor:loginForm.help_注入请求头的名称_如_Authori_409"), hidden: (c) => !c.showAdvanced , group: i18n.t("editor:loginForm.group_Token_存储配置_246") },
      { key: "tokenPrefix", label: i18n.t("editor:loginForm.label_Token_前缀_48"), type: "text", placeholder: "Bearer ", help: i18n.t("editor:loginForm.help_Token_前缀_如_Bearer_410"), hidden: (c) => !c.showAdvanced , group: i18n.t("editor:loginForm.group_Token_存储配置_247") },

      // ── Token 刷新配置（高级） ──
      { key: "refreshEnabled", label: i18n.t("editor:loginForm.label_启用自动刷新_49"), type: "toggle", help: i18n.t("editor:loginForm.help_Token_过期前自动刷新_避免用户_411"), hidden: (c) => !c.showAdvanced , group: i18n.t("editor:loginForm.group_Token_刷新配置_248") },
      { key: "refreshThreshold", label: i18n.t("editor:loginForm.label_提前刷新秒数_50"), type: "slider", min: 5, max: 300, step: 5, help: i18n.t("editor:loginForm.help_Token_过期前多少秒触发刷新_建_412"), hidden: (c) => !c.showAdvanced || !c.refreshEnabled , group: i18n.t("editor:loginForm.group_Token_刷新配置_249") },
      { key: "refreshEndpointPath", label: i18n.t("editor:loginForm.label_刷新端点路径_51"), type: "text", placeholder: i18n.t("editor:loginForm.placeholder_api_refresh_token_225"), help: i18n.t("editor:loginForm.help_刷新_Token_的_API_路径_413"), hidden: (c) => !c.showAdvanced || !c.refreshEnabled , group: i18n.t("editor:loginForm.group_Token_刷新配置_250") },
        { key: "refreshEndpointMethod", label: i18n.t("editor:loginForm.label_刷新请求方法_52"), type: "select", group: i18n.t("editor:loginForm.group_Token_刷新配置_251"),        options: [
          { label: i18n.t("editor:loginForm.label_POST_Token_放_body_53"), value: "POST" },
          { label: i18n.t("editor:loginForm.label_GET_Token_放_query_54"), value: "GET" },
        ],
        help: i18n.t("editor:loginForm.help_POST_把_refreshToke_414"),
        hidden: (c) => !c.showAdvanced || !c.refreshEnabled,
      },

      // ── 自定义 Header 配置（高级，多租户等） ──
        { key: "headerConfigs", label: i18n.t("editor:loginForm.label_自定义_Header_列表_55"), type: "list-editor", group: i18n.t("editor:loginForm.group_自定义请求头_多租户等_252"),        itemLabelKey: "headerName",
        addItemLabel: i18n.t("editor:loginForm.addItemLabel_添加_Header_431"),
        itemFields: [
          { key: "headerName", label: i18n.t("editor:loginForm.label_Header_名称_56"), type: "text", defaultValue: "" },
          { key: "valueTemplate", label: i18n.t("editor:loginForm.label_值模板_57"), type: "text", defaultValue: "", },
        ],
        hidden: (c) => !c.showAdvanced,
      },

      // ── 动态表单参数（v5，配置驱动，替代硬编码字段） ──
      { key: "useDynamicParams", label: i18n.t("editor:loginForm.label_启用动态参数模式_58"), type: "toggle", help: i18n.t("editor:loginForm.help_启用后从_authParams_列表_415"), hidden: (c) => !c.showAdvanced , group: i18n.t("editor:loginForm.group_动态表单参数_253") },
        { key: "authParams", label: i18n.t("editor:loginForm.label_认证参数列表_59"), type: "list-editor", group: i18n.t("editor:loginForm.group_动态表单参数_254"),        itemLabelKey: "label",
        addItemLabel: i18n.t("editor:loginForm.addItemLabel_添加参数_432"),
        itemFields: [
          { key: "id", label: "ID", type: "text", defaultValue: "" },
          { key: "key", label: i18n.t("editor:loginForm.label_参数名_60"), type: "text", defaultValue: "" },
          { key: "label", label: i18n.t("editor:loginForm.label_标签_61"), type: "text", defaultValue: "" },
            { key: "location", label: i18n.t("editor:loginForm.label_位置_62"), type: "select", defaultValue: "body",            options: [
              { label: "Body", value: "body" },
              { label: "Query", value: "query" },
              { label: "FormData", value: "formData" },
            ],
          },
          { key: "required", label: i18n.t("editor:loginForm.label_必填_63"), type: "toggle", defaultValue: false },
          { key: "isSecret", label: i18n.t("editor:loginForm.label_密码_64"), type: "toggle", defaultValue: false },
        ],
        hidden: (c) => !c.showAdvanced || !c.useDynamicParams,
      },

      // ── 用户信息展示配置已迁移到 auth-user-profile 组件 ──

      // ═══════════════════════════════════════════════════════════
      // 第三层：UI 样式（始终可见，但默认折叠到开关）
      // ═══════════════════════════════════════════════════════════
      { key: "initiallyHidden", label: i18n.t("editor:loginForm.label_初始隐藏_65"), type: "toggle", help: i18n.t("editor:loginForm.help_启用后表单初始不可见_需由_auth_416") , group: i18n.t("editor:loginForm.group_容器样式_255") },
      { key: "containerBgColor", label: i18n.t("editor:loginForm.label_背景色_66"), type: "color" , group: i18n.t("editor:loginForm.group_容器样式_256") },
      { key: "containerBorderColor", label: i18n.t("editor:loginForm.label_边框颜色_67"), type: "color" , group: i18n.t("editor:loginForm.group_容器样式_257") },
      { key: "containerBorderRadius", label: i18n.t("editor:loginForm.label_圆角_68"), type: "slider", min: 0, max: 30, step: 1 , group: i18n.t("editor:loginForm.group_容器样式_258") },
      { key: "containerPadding", label: i18n.t("editor:loginForm.label_内边距_69"), type: "slider", min: 0, max: 60, step: 2 , group: i18n.t("editor:loginForm.group_容器样式_259") },
      { key: "fieldGap", label: i18n.t("editor:loginForm.label_字段间距_70"), type: "slider", min: 4, max: 32, step: 2 , group: i18n.t("editor:loginForm.group_容器样式_260") },
        { key: "containerShadow", label: i18n.t("editor:loginForm.label_阴影_71"), type: "select", group: i18n.t("editor:loginForm.group_容器样式_261"),        options: [
          { label: i18n.t("editor:loginForm.label_无_72"), value: "none" },
          { label: i18n.t("editor:loginForm.label_小_73"), value: "0 2px 8px rgba(0,0,0,0.08)" },
          { label: i18n.t("editor:loginForm.label_中_74"), value: "0 4px 16px rgba(0,0,0,0.12)" },
          { label: i18n.t("editor:loginForm.label_大_75"), value: "0 8px 32px rgba(0,0,0,0.16)" },
        ],
      },

      // ═══ 标题 ═══
      { key: "showTitle", label: i18n.t("editor:loginForm.label_显示标题_76"), type: "toggle" , group: i18n.t("editor:loginForm.group_标题_262") },
      { key: "titleText", label: i18n.t("editor:loginForm.label_标题文字_77"), type: "text", hidden: (c) => !c.showTitle , group: i18n.t("editor:loginForm.group_标题_263") },
      { key: "titleFontSize", label: i18n.t("editor:loginForm.label_字体大小_78"), type: "slider", min: 14, max: 36, step: 1, hidden: (c) => !c.showTitle , group: i18n.t("editor:loginForm.group_标题_264") },
      { key: "titleColor", label: i18n.t("editor:loginForm.label_文字颜色_79"), type: "color", hidden: (c) => !c.showTitle , group: i18n.t("editor:loginForm.group_标题_265") },
        { key: "titleFontWeight", label: i18n.t("editor:loginForm.label_字重_80"), type: "select", group: i18n.t("editor:loginForm.group_标题_266"),        options: [{ label: i18n.t("editor:loginForm.label_常规_81"), value: 400 }, { label: i18n.t("editor:loginForm.label_中等_82"), value: 500 }, { label: i18n.t("editor:loginForm.label_粗体_83"), value: 600 }, { label: i18n.t("editor:loginForm.label_特粗_84"), value: 700 }],
        hidden: (c) => !c.showTitle,
      },
        { key: "titleAlign", label: i18n.t("editor:loginForm.label_对齐_85"), type: "select", group: i18n.t("editor:loginForm.group_标题_267"),        options: [{ label: i18n.t("editor:loginForm.label_左_86"), value: "left" }, { label: i18n.t("editor:loginForm.label_中_87"), value: "center" }, { label: i18n.t("editor:loginForm.label_右_88"), value: "right" }],
        hidden: (c) => !c.showTitle,
      },
      { key: "titleMarginBottom", label: i18n.t("editor:loginForm.label_下边距_89"), type: "slider", min: 0, max: 24, step: 1, hidden: (c) => !c.showTitle , group: i18n.t("editor:loginForm.group_标题_268") },

      // ═══ 副标题 ═══
      { key: "showSubtitle", label: i18n.t("editor:loginForm.label_显示副标题_90"), type: "toggle" , group: i18n.t("editor:loginForm.group_副标题_269") },
      { key: "subtitleText", label: i18n.t("editor:loginForm.label_副标题文字_91"), type: "text", hidden: (c) => !c.showSubtitle , group: i18n.t("editor:loginForm.group_副标题_270") },
      { key: "subtitleFontSize", label: i18n.t("editor:loginForm.label_字体大小_92"), type: "slider", min: 10, max: 20, step: 1, hidden: (c) => !c.showSubtitle , group: i18n.t("editor:loginForm.group_副标题_271") },
      { key: "subtitleColor", label: i18n.t("editor:loginForm.label_文字颜色_93"), type: "color", hidden: (c) => !c.showSubtitle , group: i18n.t("editor:loginForm.group_副标题_272") },
        { key: "subtitleAlign", label: i18n.t("editor:loginForm.label_对齐_94"), type: "select", group: i18n.t("editor:loginForm.group_副标题_273"),        options: [{ label: i18n.t("editor:loginForm.label_左_95"), value: "left" }, { label: i18n.t("editor:loginForm.label_中_96"), value: "center" }, { label: i18n.t("editor:loginForm.label_右_97"), value: "right" }],
        hidden: (c) => !c.showSubtitle,
      },

      // ═══ 用户名输入框 ═══
      { key: "usernameLabel", label: i18n.t("editor:loginForm.label_标签文字_98"), type: "text" , group: i18n.t("editor:loginForm.group_用户名输入框_274") },
      { key: "usernamePlaceholder", label: i18n.t("editor:loginForm.label_占位提示_99"), type: "text" , group: i18n.t("editor:loginForm.group_用户名输入框_275") },
      { key: "usernameBgColor", label: i18n.t("editor:loginForm.label_背景色_100"), type: "color" , group: i18n.t("editor:loginForm.group_用户名输入框_276") },
      { key: "usernameTextColor", label: i18n.t("editor:loginForm.label_文字颜色_101"), type: "color" , group: i18n.t("editor:loginForm.group_用户名输入框_277") },
      { key: "usernameBorderColor", label: i18n.t("editor:loginForm.label_边框颜色_102"), type: "color" , group: i18n.t("editor:loginForm.group_用户名输入框_278") },
      { key: "usernameFocusColor", label: i18n.t("editor:loginForm.label_聚焦边框色_103"), type: "color" , group: i18n.t("editor:loginForm.group_用户名输入框_279") },
      { key: "usernameBorderRadius", label: i18n.t("editor:loginForm.label_圆角_104"), type: "slider", min: 0, max: 20, step: 1 , group: i18n.t("editor:loginForm.group_用户名输入框_280") },
      { key: "usernameHeight", label: i18n.t("editor:loginForm.label_高度_105"), type: "slider", min: 32, max: 60, step: 1 , group: i18n.t("editor:loginForm.group_用户名输入框_281") },
      { key: "usernameFontSize", label: i18n.t("editor:loginForm.label_字体大小_106"), type: "slider", min: 10, max: 20, step: 1 , group: i18n.t("editor:loginForm.group_用户名输入框_282") },
      { key: "usernameLabelColor", label: i18n.t("editor:loginForm.label_标签颜色_107"), type: "color" , group: i18n.t("editor:loginForm.group_用户名输入框_283") },

      // ═══ 密码输入框 ═══
      { key: "passwordLabel", label: i18n.t("editor:loginForm.label_标签文字_108"), type: "text" , group: i18n.t("editor:loginForm.group_密码输入框_284") },
      { key: "passwordPlaceholder", label: i18n.t("editor:loginForm.label_占位提示_109"), type: "text" , group: i18n.t("editor:loginForm.group_密码输入框_285") },
      { key: "passwordBgColor", label: i18n.t("editor:loginForm.label_背景色_110"), type: "color" , group: i18n.t("editor:loginForm.group_密码输入框_286") },
      { key: "passwordTextColor", label: i18n.t("editor:loginForm.label_文字颜色_111"), type: "color" , group: i18n.t("editor:loginForm.group_密码输入框_287") },
      { key: "passwordBorderColor", label: i18n.t("editor:loginForm.label_边框颜色_112"), type: "color" , group: i18n.t("editor:loginForm.group_密码输入框_288") },
      { key: "passwordFocusColor", label: i18n.t("editor:loginForm.label_聚焦边框色_113"), type: "color" , group: i18n.t("editor:loginForm.group_密码输入框_289") },
      { key: "passwordBorderRadius", label: i18n.t("editor:loginForm.label_圆角_114"), type: "slider", min: 0, max: 20, step: 1 , group: i18n.t("editor:loginForm.group_密码输入框_290") },
      { key: "passwordHeight", label: i18n.t("editor:loginForm.label_高度_115"), type: "slider", min: 32, max: 60, step: 1 , group: i18n.t("editor:loginForm.group_密码输入框_291") },
      { key: "passwordFontSize", label: i18n.t("editor:loginForm.label_字体大小_116"), type: "slider", min: 10, max: 20, step: 1 , group: i18n.t("editor:loginForm.group_密码输入框_292") },
      { key: "passwordLabelColor", label: i18n.t("editor:loginForm.label_标签颜色_117"), type: "color" , group: i18n.t("editor:loginForm.group_密码输入框_293") },
      { key: "passwordShowToggle", label: i18n.t("editor:loginForm.label_显示_隐藏密码切换_118"), type: "toggle" , group: i18n.t("editor:loginForm.group_密码输入框_294") },

      // ═══ 登录按钮 ═══
      { key: "buttonText", label: i18n.t("editor:loginForm.label_按钮文字_119"), type: "text" , group: i18n.t("editor:loginForm.group_登录按钮_295") },
      { key: "buttonBgColor", label: i18n.t("editor:loginForm.label_背景色_120"), type: "color" , group: i18n.t("editor:loginForm.group_登录按钮_296") },
      { key: "buttonTextColor", label: i18n.t("editor:loginForm.label_文字颜色_121"), type: "color" , group: i18n.t("editor:loginForm.group_登录按钮_297") },
      { key: "buttonHoverColor", label: i18n.t("editor:loginForm.label_悬停背景色_122"), type: "color" , group: i18n.t("editor:loginForm.group_登录按钮_298") },
      { key: "buttonFontSize", label: i18n.t("editor:loginForm.label_字体大小_123"), type: "slider", min: 10, max: 22, step: 1 , group: i18n.t("editor:loginForm.group_登录按钮_299") },
      { key: "buttonBorderRadius", label: i18n.t("editor:loginForm.label_圆角_124"), type: "slider", min: 0, max: 30, step: 1 , group: i18n.t("editor:loginForm.group_登录按钮_300") },
      { key: "buttonHeight", label: i18n.t("editor:loginForm.label_高度_125"), type: "slider", min: 32, max: 60, step: 1 , group: i18n.t("editor:loginForm.group_登录按钮_301") },
      { key: "buttonFullWidth", label: i18n.t("editor:loginForm.label_撑满宽度_126"), type: "toggle" , group: i18n.t("editor:loginForm.group_登录按钮_302") },

      // ═══ 记住我 ═══
      { key: "showRemember", label: i18n.t("editor:loginForm.label_显示记住我_127"), type: "toggle" , group: i18n.t("editor:loginForm.group_记住我_303") },
      { key: "rememberLabel", label: i18n.t("editor:loginForm.label_标签文字_128"), type: "text", hidden: (c) => !c.showRemember , group: i18n.t("editor:loginForm.group_记住我_304") },
      { key: "rememberFontSize", label: i18n.t("editor:loginForm.label_字体大小_129"), type: "slider", min: 10, max: 18, step: 1, hidden: (c) => !c.showRemember , group: i18n.t("editor:loginForm.group_记住我_305") },
      { key: "rememberColor", label: i18n.t("editor:loginForm.label_文字颜色_130"), type: "color", hidden: (c) => !c.showRemember , group: i18n.t("editor:loginForm.group_记住我_306") },
      { key: "rememberAccentColor", label: i18n.t("editor:loginForm.label_勾选色_131"), type: "color", hidden: (c) => !c.showRemember , group: i18n.t("editor:loginForm.group_记住我_307") },

      // ═══ 忘记密码 ═══
      { key: "showForgot", label: i18n.t("editor:loginForm.label_显示忘记密码_132"), type: "toggle" , group: i18n.t("editor:loginForm.group_忘记密码_308") },
      { key: "forgotText", label: i18n.t("editor:loginForm.label_链接文字_133"), type: "text", hidden: (c) => !c.showForgot , group: i18n.t("editor:loginForm.group_忘记密码_309") },
      { key: "forgotUrl", label: i18n.t("editor:loginForm.label_链接地址_134"), type: "text", hidden: (c) => !c.showForgot , group: i18n.t("editor:loginForm.group_忘记密码_310") },
      { key: "forgotLinkColor", label: i18n.t("editor:loginForm.label_链接颜色_135"), type: "color", hidden: (c) => !c.showForgot , group: i18n.t("editor:loginForm.group_忘记密码_311") },
      { key: "forgotFontSize", label: i18n.t("editor:loginForm.label_字体大小_136"), type: "slider", min: 10, max: 18, step: 1, hidden: (c) => !c.showForgot , group: i18n.t("editor:loginForm.group_忘记密码_312") },

      // ═══ 错误提示 ═══
      { key: "errorBgColor", label: i18n.t("editor:loginForm.label_背景色_137"), type: "color" , group: i18n.t("editor:loginForm.group_错误提示_313") },
      { key: "errorTextColor", label: i18n.t("editor:loginForm.label_文字颜色_138"), type: "color" , group: i18n.t("editor:loginForm.group_错误提示_314") },
      { key: "errorBorderRadius", label: i18n.t("editor:loginForm.label_圆角_139"), type: "slider", min: 0, max: 20, step: 1 , group: i18n.t("editor:loginForm.group_错误提示_315") },

      // ═══════════════════════════════════════════════════════════
      // v5 功能增强区
      // ═══════════════════════════════════════════════════════════

      // ═══ 多租户输入框 ═══
      { key: "showTenantField", label: i18n.t("editor:loginForm.label_显示租户输入框_140"), type: "toggle", help: i18n.t("editor:loginForm.help_多租户系统使用_租户值通过_Head_417") , group: i18n.t("editor:loginForm.group_多租户_316") },
      { key: "tenantLabel", label: i18n.t("editor:loginForm.label_标签文字_141"), type: "text", hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_317") },
      { key: "tenantPlaceholder", label: i18n.t("editor:loginForm.label_占位提示_142"), type: "text", hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_318") },
      { key: "tenantRequired", label: i18n.t("editor:loginForm.label_必填_143"), type: "toggle", hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_319") },
      { key: "tenantHeaderName", label: i18n.t("editor:loginForm.label_Header_名称_144"), type: "text", placeholder: "tenant-id", help: i18n.t("editor:loginForm.help_租户值注入的请求头名称_418"), hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_320") },
      { key: "tenantDefaultValue", label: i18n.t("editor:loginForm.label_默认值_145"), type: "text", help: i18n.t("editor:loginForm.help_预设的租户ID_用户不填时使用此值_419"), hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_321") },
      { key: "tenantBgColor", label: i18n.t("editor:loginForm.label_背景色_146"), type: "color", hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_322") },
      { key: "tenantTextColor", label: i18n.t("editor:loginForm.label_文字颜色_147"), type: "color", hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_323") },
      { key: "tenantBorderColor", label: i18n.t("editor:loginForm.label_边框颜色_148"), type: "color", hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_324") },
      { key: "tenantFocusColor", label: i18n.t("editor:loginForm.label_聚焦边框色_149"), type: "color", hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_325") },
      { key: "tenantBorderRadius", label: i18n.t("editor:loginForm.label_圆角_150"), type: "slider", min: 0, max: 20, step: 1, hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_326") },
      { key: "tenantHeight", label: i18n.t("editor:loginForm.label_高度_151"), type: "slider", min: 32, max: 60, step: 1, hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_327") },
      { key: "tenantFontSize", label: i18n.t("editor:loginForm.label_字体大小_152"), type: "slider", min: 10, max: 20, step: 1, hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_328") },
      { key: "tenantLabelColor", label: i18n.t("editor:loginForm.label_标签颜色_153"), type: "color", hidden: (c) => !c.showTenantField , group: i18n.t("editor:loginForm.group_多租户_329") },

      // ═══ 验证码 ═══
      { key: "showCaptcha", label: i18n.t("editor:loginForm.label_显示验证码_154"), type: "toggle", help: i18n.t("editor:loginForm.help_图形验证码_滑块验证码或点选验证码_420") , group: i18n.t("editor:loginForm.group_验证码_330") },
        { key: "captchaType", label: i18n.t("editor:loginForm.label_验证码类型_155"), type: "select", group: i18n.t("editor:loginForm.group_验证码_331"),        options: [
          { label: i18n.t("editor:loginForm.label_图形验证码_输入文字_156"), value: "image" },
          { label: i18n.t("editor:loginForm.label_滑块验证码_拖动滑块_157"), value: "slider" },
          { label: i18n.t("editor:loginForm.label_点选验证码_点击文字_158"), value: "click" },
        ],
        hidden: (c) => !c.showCaptcha,
      },
      { key: "captchaLabel", label: i18n.t("editor:loginForm.label_标签文字_159"), type: "text", hidden: (c) => !c.showCaptcha , group: i18n.t("editor:loginForm.group_验证码_332") },
      { key: "captchaPlaceholder", label: i18n.t("editor:loginForm.label_占位提示_160"), type: "text", hidden: (c) => !c.showCaptcha || (c.captchaType as string) !== "image" , group: i18n.t("editor:loginForm.group_验证码_333") },
      { key: "captchaEndpoint", label: i18n.t("editor:loginForm.label_验证码图片_API_161"), type: "text", placeholder: "/api/captcha/image", help: i18n.t("editor:loginForm.help_获取验证码图片的接口地址_返回图片或_421"), hidden: (c) => !c.showCaptcha , group: i18n.t("editor:loginForm.group_验证码_334") },
      { key: "captchaDataSourceId", label: i18n.t("editor:loginForm.label_接口定义引用_162"), type: "select", optionsSource: "apiDataSources", hidden: (c) => !c.showCaptcha, group: i18n.t("editor:loginForm.group_验证码_335"), help: i18n.t("editor:loginForm.help_引用_API_Tab_定义的接口_相_422") },
      { key: "captchaWidth", label: i18n.t("editor:loginForm.label_图片宽度_163"), type: "slider", min: 60, max: 200, step: 5, hidden: (c) => !c.showCaptcha , group: i18n.t("editor:loginForm.group_验证码_336") },
      { key: "captchaHeight", label: i18n.t("editor:loginForm.label_图片高度_164"), type: "slider", min: 30, max: 80, step: 2, hidden: (c) => !c.showCaptcha , group: i18n.t("editor:loginForm.group_验证码_337") },
      { key: "captchaBgColor", label: i18n.t("editor:loginForm.label_输入框背景色_165"), type: "color", hidden: (c) => !c.showCaptcha || (c.captchaType as string) !== "image" , group: i18n.t("editor:loginForm.group_验证码_338") },
      { key: "captchaTextColor", label: i18n.t("editor:loginForm.label_输入框文字色_166"), type: "color", hidden: (c) => !c.showCaptcha || (c.captchaType as string) !== "image" , group: i18n.t("editor:loginForm.group_验证码_339") },
      { key: "captchaBorderColor", label: i18n.t("editor:loginForm.label_输入框边框色_167"), type: "color", hidden: (c) => !c.showCaptcha || (c.captchaType as string) !== "image" , group: i18n.t("editor:loginForm.group_验证码_340") },
      { key: "captchaBorderRadius", label: i18n.t("editor:loginForm.label_圆角_168"), type: "slider", min: 0, max: 20, step: 1, hidden: (c) => !c.showCaptcha , group: i18n.t("editor:loginForm.group_验证码_341") },
      { key: "captchaFontSize", label: i18n.t("editor:loginForm.label_字体大小_169"), type: "slider", min: 10, max: 20, step: 1, hidden: (c) => !c.showCaptcha || (c.captchaType as string) !== "image" , group: i18n.t("editor:loginForm.group_验证码_342") },
      { key: "captchaRefreshColor", label: i18n.t("editor:loginForm.label_刷新按钮色_170"), type: "color", hidden: (c) => !c.showCaptcha , group: i18n.t("editor:loginForm.group_验证码_343") },

      // ═══ 短信登录 ═══
        { key: "loginType", label: i18n.t("editor:loginForm.label_登录方式_171"), type: "select", group: i18n.t("editor:loginForm.group_短信登录_344"),        options: [
          { label: i18n.t("editor:loginForm.label_账号密码_172"), value: "password" },
          { label: i18n.t("editor:loginForm.label_手机验证码_173"), value: "sms" },
          { label: i18n.t("editor:loginForm.label_两者都支持_Tab_切换_174"), value: "both" },
        ],
        help: i18n.t("editor:loginForm.help_选择_两者都支持_会在表单顶部显示切_423"),
      },
      { key: "smsLabel", label: i18n.t("editor:loginForm.label_手机号标签_175"), type: "text", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_345") },
      { key: "smsPlaceholder", label: i18n.t("editor:loginForm.label_手机号占位提示_176"), type: "text", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_346") },
      { key: "smsCodeLabel", label: i18n.t("editor:loginForm.label_验证码标签_177"), type: "text", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_347") },
      { key: "smsCodePlaceholder", label: i18n.t("editor:loginForm.label_验证码占位提示_178"), type: "text", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_348") },
      { key: "smsCodeLength", label: i18n.t("editor:loginForm.label_验证码长度_179"), type: "slider", min: 4, max: 8, step: 1, hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_349") },
      { key: "smsButtonText", label: i18n.t("editor:loginForm.label_发送按钮文字_180"), type: "text", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_350") },
      { key: "smsEndpoint", label: i18n.t("editor:loginForm.label_发送验证码_API_181"), type: "text", placeholder: "/api/sms/send", help: i18n.t("editor:loginForm.help_发送短信验证码的接口地址_建议改用上_424"), hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_351") },
      { key: "smsDataSourceId", label: i18n.t("editor:loginForm.label_接口定义引用_182"), type: "select", optionsSource: "apiDataSources", hidden: (c) => (c.loginType as string) === "password", group: i18n.t("editor:loginForm.group_短信登录_352"), help: i18n.t("editor:loginForm.help_引用_API_Tab_定义的接口_选_425") },
      { key: "smsCooldown", label: i18n.t("editor:loginForm.label_冷却秒数_183"), type: "slider", min: 10, max: 120, step: 5, help: i18n.t("editor:loginForm.help_发送后倒计时秒数_426"), hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_353") },
      { key: "smsBgColor", label: i18n.t("editor:loginForm.label_手机号背景色_184"), type: "color", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_354") },
      { key: "smsTextColor", label: i18n.t("editor:loginForm.label_手机号文字色_185"), type: "color", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_355") },
      { key: "smsBorderColor", label: i18n.t("editor:loginForm.label_手机号边框色_186"), type: "color", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_356") },
      { key: "smsBorderRadius", label: i18n.t("editor:loginForm.label_手机号圆角_187"), type: "slider", min: 0, max: 20, step: 1, hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_357") },
      { key: "smsHeight", label: i18n.t("editor:loginForm.label_手机号高度_188"), type: "slider", min: 32, max: 60, step: 1, hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_358") },
      { key: "smsFontSize", label: i18n.t("editor:loginForm.label_手机号字体_189"), type: "slider", min: 10, max: 20, step: 1, hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_359") },
      { key: "smsLabelColor", label: i18n.t("editor:loginForm.label_手机号标签色_190"), type: "color", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_360") },
      { key: "smsCodeBgColor", label: i18n.t("editor:loginForm.label_验证码背景色_191"), type: "color", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_361") },
      { key: "smsCodeTextColor", label: i18n.t("editor:loginForm.label_验证码文字色_192"), type: "color", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_362") },
      { key: "smsCodeBorderColor", label: i18n.t("editor:loginForm.label_验证码边框色_193"), type: "color", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_363") },
      { key: "smsCodeBorderRadius", label: i18n.t("editor:loginForm.label_验证码圆角_194"), type: "slider", min: 0, max: 20, step: 1, hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_364") },
      { key: "smsCodeHeight", label: i18n.t("editor:loginForm.label_验证码高度_195"), type: "slider", min: 32, max: 60, step: 1, hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_365") },
      { key: "smsCodeFontSize", label: i18n.t("editor:loginForm.label_验证码字体_196"), type: "slider", min: 10, max: 20, step: 1, hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_366") },
      { key: "smsCodeLabelColor", label: i18n.t("editor:loginForm.label_验证码标签色_197"), type: "color", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_367") },
      { key: "smsButtonBgColor", label: i18n.t("editor:loginForm.label_发送按钮背景色_198"), type: "color", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_368") },
      { key: "smsButtonTextColor", label: i18n.t("editor:loginForm.label_发送按钮文字色_199"), type: "color", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_369") },
      { key: "smsButtonFontSize", label: i18n.t("editor:loginForm.label_发送按钮字体_200"), type: "slider", min: 10, max: 18, step: 1, hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_370") },
      { key: "smsButtonBorderRadius", label: i18n.t("editor:loginForm.label_发送按钮圆角_201"), type: "slider", min: 0, max: 20, step: 1, hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_371") },
      { key: "smsButtonHoverColor", label: i18n.t("editor:loginForm.label_发送按钮悬停色_202"), type: "color", hidden: (c) => (c.loginType as string) === "password" , group: i18n.t("editor:loginForm.group_短信登录_372") },

      // ═══ 社交登录 ═══
      { key: "showSocialLogin", label: i18n.t("editor:loginForm.label_显示社交登录_203"), type: "toggle", help: i18n.t("editor:loginForm.help_显示第三方登录按钮_微信_GitHu_427") , group: i18n.t("editor:loginForm.group_社交登录_373") },
      { key: "socialLoginTitle", label: i18n.t("editor:loginForm.label_标题文字_204"), type: "text", hidden: (c) => !c.showSocialLogin , group: i18n.t("editor:loginForm.group_社交登录_374") },
      { key: "socialLoginTitleColor", label: i18n.t("editor:loginForm.label_标题颜色_205"), type: "color", hidden: (c) => !c.showSocialLogin , group: i18n.t("editor:loginForm.group_社交登录_375") },
      { key: "socialLoginTitleFontSize", label: i18n.t("editor:loginForm.label_标题字体_206"), type: "slider", min: 10, max: 18, step: 1, hidden: (c) => !c.showSocialLogin , group: i18n.t("editor:loginForm.group_社交登录_376") },
      { key: "socialLoginGap", label: i18n.t("editor:loginForm.label_按钮间距_207"), type: "slider", min: 4, max: 24, step: 2, hidden: (c) => !c.showSocialLogin , group: i18n.t("editor:loginForm.group_社交登录_377") },
      { key: "socialLoginBgColor", label: i18n.t("editor:loginForm.label_按钮背景色_208"), type: "color", help: i18n.t("editor:loginForm.help_自定义社交按钮的默认背景色_可被单独_428"), hidden: (c) => !c.showSocialLogin , group: i18n.t("editor:loginForm.group_社交登录_378") },
      { key: "socialLoginBorderRadius", label: i18n.t("editor:loginForm.label_按钮圆角_209"), type: "slider", min: 0, max: 30, step: 1, hidden: (c) => !c.showSocialLogin , group: i18n.t("editor:loginForm.group_社交登录_379") },
      { key: "socialLoginSize", label: i18n.t("editor:loginForm.label_按钮大小_210"), type: "slider", min: 28, max: 56, step: 2, hidden: (c) => !c.showSocialLogin , group: i18n.t("editor:loginForm.group_社交登录_380") },
        { key: "socialLoginLayout", label: i18n.t("editor:loginForm.label_布局方式_211"), type: "select", group: i18n.t("editor:loginForm.group_社交登录_381"),        options: [{ label: i18n.t("editor:loginForm.label_横排_212"), value: "row" }, { label: i18n.t("editor:loginForm.label_网格_213"), value: "grid" }],
        hidden: (c) => !c.showSocialLogin,
      },
        { key: "socialButtons", label: i18n.t("editor:loginForm.label_社交按钮列表_214"), type: "list-editor", group: i18n.t("editor:loginForm.group_社交登录_382"),        itemLabelKey: "label",
        addItemLabel: i18n.t("editor:loginForm.addItemLabel_添加按钮_433"),
        itemFields: [
          { key: "id", label: "ID", type: "text", defaultValue: "" },
          { key: "label", label: i18n.t("editor:loginForm.label_标签_215"), type: "text", defaultValue: "" },
            { key: "icon", label: i18n.t("editor:loginForm.label_图标_216"), type: "select", defaultValue: "github",            options: [
              { label: "GitHub", value: "github" },
              { label: "Google", value: "google" },
              { label: i18n.t("editor:loginForm.label_微信_217"), value: "wechat" },
              { label: "QQ", value: "qq" },
              { label: i18n.t("editor:loginForm.label_微博_218"), value: "weibo" },
              { label: "Apple", value: "apple" },
            ],
          },
          { key: "authUrl", label: i18n.t("editor:loginForm.label_OAuth_地址_219"), type: "text", defaultValue: "" },
          { key: "bgColor", label: i18n.t("editor:loginForm.label_背景色_220"), type: "text", defaultValue: "#333333" },
          { key: "textColor", label: i18n.t("editor:loginForm.label_文字色_221"), type: "text", defaultValue: "#ffffff" },
        ],
        hidden: (c) => !c.showSocialLogin,
      },
    ],
  });
}
