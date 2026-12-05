/**
 * 注册认证组件 · 用户信息。
 * 从 registerAuthComponents.ts 迁出，仅做代码搬迁。
 */
import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { BUILTIN_BACKEND_DEPENDENT_TYPES } from "../data/backendRequirement";
import { withStaticSiteAuthGate } from "../renderers/staticSiteAuthGate";

export function registerAuthUserProfile(): void {
  // ─── 用户信息 ───
  componentRegistry.register({
    type: "auth-user-profile",
    name: i18n.t("editor:userProfile.name_用户信息_54"),
    icon: "account_circle",
    description: i18n.t("editor:userProfile.description_展示当前登录用户的头像_名称_角色等_53"),
    category: "ccat_auth",
    version: "1.0.0",
    backendRequirement: BUILTIN_BACKEND_DEPENDENT_TYPES["auth-user-profile"],
    builtIn: true,
    enabled: true,
    defaultSize: { width: 220, height: 50 },
    minSize: { width: 120, height: 36 },
    defaultConfig: {
      showAvatar: true,
      showName: true,
      showRole: false,
      showEmail: false,
      avatarSize: 40,
      fontSize: 14,
      nameField: "name",
      avatarField: "avatar",
      roleField: "role",
      emailField: "email",
      bgColor: "transparent",
      textColor: "#333333",
      avatarBgColor: "#1976d2",
      layout: "horizontal",
      placeholderName: i18n.t("editor:userProfile.placeholderName_1"),
      // v5: 动态展示配置（从缓存键映射到展示类型）
      userDisplayConfig: [],
      // 认证联动：与 login-form 的 tokenKey/tokenStorage 保持一致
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
    renderer: lazy(() => import("../renderers/UserProfileRenderer").then(m => ({ default: withStaticSiteAuthGate(m.UserProfileRenderer) }))),
    configSchema: [
      { key: "showAvatar", label: i18n.t("editor:userProfile.label_显示头像_1"), type: "toggle", hidden: (c) => !!(Array.isArray(c.userDisplayConfig) && c.userDisplayConfig.length > 0) , group: i18n.t("editor:userProfile.group_显示选项_34") },
      { key: "showName", label: i18n.t("editor:userProfile.label_显示名称_2"), type: "toggle", hidden: (c) => !!(Array.isArray(c.userDisplayConfig) && c.userDisplayConfig.length > 0) , group: i18n.t("editor:userProfile.group_显示选项_35") },
      { key: "showRole", label: i18n.t("editor:userProfile.label_显示角色_3"), type: "toggle", hidden: (c) => !!(Array.isArray(c.userDisplayConfig) && c.userDisplayConfig.length > 0) , group: i18n.t("editor:userProfile.group_显示选项_36") },
      { key: "showEmail", label: i18n.t("editor:userProfile.label_显示邮箱_4"), type: "toggle", hidden: (c) => !!(Array.isArray(c.userDisplayConfig) && c.userDisplayConfig.length > 0) , group: i18n.t("editor:userProfile.group_显示选项_37") },
        { key: "layout", label: i18n.t("editor:userProfile.label_布局方向_5"), type: "select", group: i18n.t("editor:userProfile.group_显示选项_38"),        options: [
          { label: i18n.t("editor:userProfile.label_水平_6"), value: "horizontal" },
          { label: i18n.t("editor:userProfile.label_垂直_7"), value: "vertical" },
        ],
      },
      { key: "nameField", label: i18n.t("editor:userProfile.label_名称字段_8"), type: "text", hidden: (c) => !!(Array.isArray(c.userDisplayConfig) && c.userDisplayConfig.length > 0) , group: i18n.t("editor:userProfile.group_字段映射_39") },
      { key: "avatarField", label: i18n.t("editor:userProfile.label_头像字段_9"), type: "text", hidden: (c) => !!(Array.isArray(c.userDisplayConfig) && c.userDisplayConfig.length > 0) , group: i18n.t("editor:userProfile.group_字段映射_40") },
      { key: "roleField", label: i18n.t("editor:userProfile.label_角色字段_10"), type: "text", hidden: (c) => !!(Array.isArray(c.userDisplayConfig) && c.userDisplayConfig.length > 0) || !c.showRole , group: i18n.t("editor:userProfile.group_字段映射_41") },
      { key: "emailField", label: i18n.t("editor:userProfile.label_邮箱字段_11"), type: "text", hidden: (c) => !!(Array.isArray(c.userDisplayConfig) && c.userDisplayConfig.length > 0) || !c.showEmail , group: i18n.t("editor:userProfile.group_字段映射_42") },
      // ── v5 动态展示配置 ──
        { key: "userDisplayConfig", label: i18n.t("editor:userProfile.label_展示字段映射_12"), type: "list-editor", group: i18n.t("editor:userProfile.group_动态展示配置_从缓存键映射_43"),        itemLabelKey: "cacheKey",
        addItemLabel: i18n.t("editor:userProfile.addItemLabel_添加映射_59"),
        help: i18n.t("editor:userProfile.help_多条_displayType_为_头_55"),
        itemFields: [
          { key: "cacheKey", label: i18n.t("editor:userProfile.label_存储键名_13"), type: "text", defaultValue: "" },
          { key: "objectPath", label: i18n.t("editor:userProfile.label_对象路径_14"), type: "text", defaultValue: "", placeholder: i18n.t("editor:userProfile.placeholder_如_name_或_profile_e_33") },
            { key: "displayType", label: i18n.t("editor:userProfile.label_展示类型_15"), type: "select", defaultValue: "name",            options: [
              { label: i18n.t("editor:userProfile.label_头像_16"), value: "avatar" },
              { label: i18n.t("editor:userProfile.label_名称_17"), value: "name" },
              { label: i18n.t("editor:userProfile.label_邮箱_18"), value: "email" },
              { label: i18n.t("editor:userProfile.label_角色_19"), value: "role" },
              { label: i18n.t("editor:userProfile.label_租户_20"), value: "tenant" },
              { label: i18n.t("editor:userProfile.label_自定义_21"), value: "custom" },
            ],
          },
          { key: "customLabel", label: i18n.t("editor:userProfile.label_自定义标签_22"), type: "text", defaultValue: "" },
        ],
      },
      // ── 认证联动 ──
      { key: "syncWithLoginForm", label: i18n.t("editor:userProfile.label_与登录组件同步配置_23"), type: "toggle", defaultValue: true, help: i18n.t("editor:userProfile.help_开启时自动跟随登录表单的_Token_56"), group: i18n.t("editor:userProfile.group_认证联动_44") },
      { key: "tokenKey", label: i18n.t("editor:userProfile.label_Token_键名_24"), type: "text", help: i18n.t("editor:userProfile.help_必须与登录组件的_Token_键名一_57"), hidden: (c) => c.syncWithLoginForm !== false, group: i18n.t("editor:userProfile.group_认证联动_45") },
        { key: "tokenStorage", label: i18n.t("editor:userProfile.label_存储方式_25"), type: "select", group: i18n.t("editor:userProfile.group_认证校验_46"),
        options: [
          { label: "localStorage", value: "localStorage" },
          { label: "sessionStorage", value: "sessionStorage" },
          { label: i18n.t("editor:userProfile.label_内存_刷新页面后清除_26"), value: "memory" },
        ],
        help: i18n.t("editor:userProfile.help_内存模式仅限单页应用_多页面站点请用_58"),
        hidden: (c) => c.syncWithLoginForm !== false,
      },
      { key: "avatarSize", label: i18n.t("editor:userProfile.label_头像大小_27"), type: "slider", min: 24, max: 80, step: 2 , group: i18n.t("editor:userProfile.group_UI_样式_47") },
      { key: "fontSize", label: i18n.t("editor:userProfile.label_字体大小_28"), type: "slider", min: 10, max: 24, step: 1 , group: i18n.t("editor:userProfile.group_UI_样式_48") },
      { key: "bgColor", label: i18n.t("editor:userProfile.label_背景色_29"), type: "color" , group: i18n.t("editor:userProfile.group_UI_样式_49") },
      { key: "textColor", label: i18n.t("editor:userProfile.label_文字颜色_30"), type: "color" , group: i18n.t("editor:userProfile.group_UI_样式_50") },
      { key: "avatarBgColor", label: i18n.t("editor:userProfile.label_头像底色_31"), type: "color" , group: i18n.t("editor:userProfile.group_UI_样式_51") },
      { key: "placeholderName", label: i18n.t("editor:userProfile.label_占位名称_32"), type: "text" , group: i18n.t("editor:userProfile.group_UI_样式_52") },
    ],
  });
}
