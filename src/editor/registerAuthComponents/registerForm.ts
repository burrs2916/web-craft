/**
 * 注册认证组件 · 注册表单。
 * 从 registerAuthComponents.ts 迁出，仅做代码搬迁。
 */
import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { BUILTIN_BACKEND_DEPENDENT_TYPES } from "../data/backendRequirement";
import { withStaticSiteAuthGate } from "../renderers/staticSiteAuthGate";

export function registerAuthRegisterForm(): void {
  // ─── 注册表单 ───
  componentRegistry.register({
    type: "auth-register-form",
    name: i18n.t("editor:registerForm.name_注册表单_75"),
    icon: "person_add",
    description: i18n.t("editor:registerForm.description_用户自助注册表单_字段完全可配置_注_74"),
    category: "ccat_auth",
    version: "3.0.0",
    backendRequirement: BUILTIN_BACKEND_DEPENDENT_TYPES["auth-register-form"],
    builtIn: true,
    enabled: true,
    defaultSize: { width: 360, height: 380 },
    minSize: { width: 280, height: 280 },
    defaultConfig: {
      apiUrl: "",
      method: "POST",
      title: i18n.t("editor:registerForm.title_注册_73"),
      buttonText: i18n.t("editor:registerForm.buttonText_注册_85"),
      bgColor: "#ffffff",
      textColor: "#333333",
      borderColor: "#e0e0e0",
      borderRadius: 8,
      fontSize: 14,
      // 非侵入式：字段列表完全由用户定义，不再硬编码 username/password/email
      fields: [
        { name: "username", label: i18n.t("editor:registerForm.label_用户名_1"), type: "text", required: true, placeholder: i18n.t("editor:registerForm.placeholder_请输入用户名_41"), minLength: "3" , group: i18n.t("editor:registerForm.group_UI_样式_45") },
        { name: "password", label: i18n.t("editor:registerForm.label_密码_2"), type: "password", required: true, placeholder: i18n.t("editor:registerForm.placeholder_请输入密码_42"), minLength: "6", showToggle: true , group: i18n.t("editor:registerForm.group_UI_样式_46") },
        { name: "confirmPassword", label: i18n.t("editor:registerForm.label_确认密码_3"), type: "password", required: true, placeholder: i18n.t("editor:registerForm.placeholder_请再次输入密码_43"), minLength: "0", showToggle: true , group: i18n.t("editor:registerForm.group_UI_样式_47") },
        { name: "email", label: i18n.t("editor:registerForm.label_邮箱_4"), type: "email", required: false, placeholder: i18n.t("editor:registerForm.placeholder_请输入邮箱_44"), minLength: "0" , group: i18n.t("editor:registerForm.group_UI_样式_48") },
      ],
      // 按钮颜色可配
      buttonBgColor: "#1976d2",
      buttonTextColor: "#ffffff",
      // 响应字段映射
      tokenField: "token",
      refreshTokenField: "refreshToken",
      expiresInField: "expiresIn",
      userField: "user",
      autoLoginAfterRegister: false,
      syncWithLoginForm: true,
      tokenKey: "auth_token",
      tokenStorage: "localStorage",
      // 注册后行为
      successText: i18n.t("editor:registerForm.successText_1"),
      redirectUrl: "/login",
      redirectDelay: 1500,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/RegisterFormRenderer").then(m => ({ default: withStaticSiteAuthGate(m.RegisterFormRenderer) }))),
    configSchema: [
      // ─── API 配置 ───
      { key: "apiUrl", label: i18n.t("editor:registerForm.label_API_地址_5"), type: "text", placeholder: "https://api.example.com/register", group: i18n.t("editor:registerForm.group_API_配置_49") },
        { key: "method", label: i18n.t("editor:registerForm.label_请求方法_6"), type: "select", group: i18n.t("editor:registerForm.group_API_配置_50"),        options: [
          { label: "POST", value: "POST" },
          { label: "PUT", value: "PUT" },
        ],
      },
      // ─── 表单配置 ───
      { key: "title", label: i18n.t("editor:registerForm.label_标题_7"), type: "text", group: i18n.t("editor:registerForm.group_表单配置_51") },
      { key: "buttonText", label: i18n.t("editor:registerForm.label_按钮文字_8"), type: "text", group: i18n.t("editor:registerForm.group_表单配置_52") },
        { key: "fields", label: i18n.t("editor:registerForm.label_表单字段_9"), type: "list-editor", group: i18n.t("editor:registerForm.group_表单配置_53"),        itemLabelKey: "label",
        addItemLabel: i18n.t("editor:registerForm.addItemLabel_添加字段_84"),
        itemFields: [
          { key: "name", label: i18n.t("editor:registerForm.label_字段名_10"), type: "text", defaultValue: "", help: i18n.t("editor:registerForm.help_提交到_API_的键名_76") },
          { key: "label", label: i18n.t("editor:registerForm.label_标签_11"), type: "text", defaultValue: "" },
            { key: "type", label: i18n.t("editor:registerForm.label_类型_12"), type: "select", defaultValue: "text",            options: [
              { label: i18n.t("editor:registerForm.label_文本_13"), value: "text" },
              { label: i18n.t("editor:registerForm.label_密码_14"), value: "password" },
              { label: i18n.t("editor:registerForm.label_邮箱_15"), value: "email" },
              { label: i18n.t("editor:registerForm.label_数字_16"), value: "number" },
            ],
          },
          { key: "required", label: i18n.t("editor:registerForm.label_必填_17"), type: "toggle", defaultValue: false },
          { key: "placeholder", label: i18n.t("editor:registerForm.label_占位提示_18"), type: "text", defaultValue: "" },
          { key: "minLength", label: i18n.t("editor:registerForm.label_最小长度_19"), type: "text", defaultValue: "0", help: i18n.t("editor:registerForm.help_0_表示不限制_77") },
          { key: "showToggle", label: i18n.t("editor:registerForm.label_密码可见切换_20"), type: "toggle", defaultValue: false, help: i18n.t("editor:registerForm.help_仅密码类型有效_78") },
        ],
      },
      // ─── UI 样式 ───
      { key: "bgColor", label: i18n.t("editor:registerForm.label_背景色_21"), type: "color", group: i18n.t("editor:registerForm.group_UI_样式_54") },
      { key: "textColor", label: i18n.t("editor:registerForm.label_文字颜色_22"), type: "color", group: i18n.t("editor:registerForm.group_UI_样式_55") },
      { key: "borderColor", label: i18n.t("editor:registerForm.label_边框颜色_23"), type: "color", group: i18n.t("editor:registerForm.group_UI_样式_56") },
      { key: "borderRadius", label: i18n.t("editor:registerForm.label_圆角_24"), type: "slider", min: 0, max: 20, step: 1, group: i18n.t("editor:registerForm.group_UI_样式_57") },
      { key: "fontSize", label: i18n.t("editor:registerForm.label_字体大小_25"), type: "slider", min: 10, max: 24, step: 1, group: i18n.t("editor:registerForm.group_UI_样式_58") },
      // ─── 注册后行为 ───
      { key: "successText", label: i18n.t("editor:registerForm.label_成功提示_26"), type: "text", group: i18n.t("editor:registerForm.group_注册后行为_59") },
      { key: "redirectUrl", label: i18n.t("editor:registerForm.label_跳转地址_27"), type: "text", group: i18n.t("editor:registerForm.group_注册后行为_60") },
      { key: "autoLoginAfterRegister", label: i18n.t("editor:registerForm.label_注册后自动登录_28"), type: "toggle", group: i18n.t("editor:registerForm.group_注册后行为_61"), help: i18n.t("editor:registerForm.help_开启后从注册响应提取_token_并_79") },
      { key: "autoLoginMode", label: i18n.t("editor:registerForm.label_自动登录模式_29"), type: "select", group: i18n.t("editor:registerForm.group_注册后行为_62"), options: [{ label: "JWT", value: "jwt" }, { label: "Session", value: "session" }, { label: "OAuth2", value: "oauth2" }, { label: "SSO", value: "sso" }, { label: "API Key", value: "api-key" }], help: i18n.t("editor:registerForm.help_注册后写入___webcraft_a_80"), hidden: (c) => !c.autoLoginAfterRegister },
      { key: "tokenField", label: i18n.t("editor:registerForm.label_Token_字段名_30"), type: "text", group: i18n.t("editor:registerForm.group_注册后行为_63"), placeholder: "token", hidden: (c) => !c.autoLoginAfterRegister },
      { key: "refreshTokenField", label: i18n.t("editor:registerForm.label_RefreshToken_字段名_31"), type: "text", group: i18n.t("editor:registerForm.group_注册后行为_64"), placeholder: "refreshToken", hidden: (c) => !c.autoLoginAfterRegister },
      { key: "expiresInField", label: i18n.t("editor:registerForm.label_ExpiresIn_字段名_32"), type: "text", group: i18n.t("editor:registerForm.group_注册后行为_65"), placeholder: "expiresIn", hidden: (c) => !c.autoLoginAfterRegister },
      { key: "userField", label: i18n.t("editor:registerForm.label_User_字段名_33"), type: "text", group: i18n.t("editor:registerForm.group_注册后行为_66"), placeholder: "user", hidden: (c) => !c.autoLoginAfterRegister },
      { key: "syncWithLoginForm", label: i18n.t("editor:registerForm.label_与登录组件同步配置_34"), type: "toggle", defaultValue: true, help: i18n.t("editor:registerForm.help_开启时自动跟随登录表单的_Token_81"), group: i18n.t("editor:registerForm.group_注册后行为_67") },
      { key: "tokenKey", label: i18n.t("editor:registerForm.label_Token_存储键名_35"), type: "text", group: i18n.t("editor:registerForm.group_注册后行为_68"), placeholder: "auth_token", hidden: (c) => !c.autoLoginAfterRegister || c.syncWithLoginForm !== false, help: i18n.t("editor:registerForm.help_必须与登录组件的_Token_键名一_82") },
        { key: "tokenStorage", label: i18n.t("editor:registerForm.label_存储方式_36"), type: "select", group: i18n.t("editor:registerForm.group_注册后行为_69"),
        options: [
          { label: "localStorage", value: "localStorage" },
          { label: "sessionStorage", value: "sessionStorage" },
          { label: i18n.t("editor:registerForm.label_内存_刷新页面后清除_37"), value: "memory" },
        ],
        help: i18n.t("editor:registerForm.help_内存模式仅限单页应用_多页面站点请用_83"),
        hidden: (c) => !c.autoLoginAfterRegister || c.syncWithLoginForm !== false,
      },
      // ─── 高级选项 ───
      { key: "buttonBgColor", label: i18n.t("editor:registerForm.label_按钮背景色_38"), type: "color", group: i18n.t("editor:registerForm.group_高级_70") },
      { key: "buttonTextColor", label: i18n.t("editor:registerForm.label_按钮文字色_39"), type: "color", group: i18n.t("editor:registerForm.group_高级_71") },
      { key: "redirectDelay", label: i18n.t("editor:registerForm.label_跳转延迟_ms_40"), type: "slider", min: 0, max: 5000, step: 100, group: i18n.t("editor:registerForm.group_高级_72") },
    ],
  });
}
