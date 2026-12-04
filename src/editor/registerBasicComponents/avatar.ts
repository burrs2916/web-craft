import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { authEnabledField } from "../data/authMode";

export function registerAvatar(): void {
  // ─── 头像 ───
  componentRegistry.register({
    type: "avatar",
    name: i18n.t("editor:avatar.name_头像_70"),
    icon: "account_circle",
    description: i18n.t("editor:avatar.description_身份头像组件_支持远程图片链接或_A_69"),
    category: "ccat_basic",
    version: "1.2.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 80, height: 80 },
    minSize: { width: 24, height: 24 },
    defaultConfig: {
      // —— 内容 ——
      name: "A",
      alt: "",
      // 旧 v1.0 字段兼容（读取时作为 name 的回退）
      text: "",
      // —— 数据来源（无侵入式） ——
      // direct = 直接使用远程图片链接；api = 调用 API 动态获取头像数据
      sourceMode: "direct",
      src: "",
      // 接入认证体系：开启后请求自动携带认证 Token（窗口级全局 token 配置优先）
      authEnabled: false,
      apiUrl: "",
      apiMethod: "GET",
      // 响应取值路径（getNested），如 data.user
      apiDataPath: "",
      // 勾选 API 返回数据中作为头像图片 / 名称的字段路径
      avatarField: "avatar",
      nameField: "name",
      // 旧 v1.1 字段兼容（读取时映射，UI 不再展示）
      bindMode: "none",
      syncWithLoginForm: true,
      tokenKey: "auth_token",
      tokenStorage: "localStorage",
      // —— 尺寸 ——
      // fill = 跟随组件框宽高（默认，响应式随容器生效）；fixed = 固定像素（旧行为）
      sizeMode: "fill",
      size: 48,
      shape: "circle",
      bgColor: "rgba(255,152,0,0.15)",
      textColor: "#FF9800",
      fontSize: 18,
      fontWeight: "600",
      borderEnabled: false,
      borderColor: "rgba(255,255,255,0.2)",
      borderWidth: 2,
      objectFit: "cover",
      // —— 徽章 ——
      // none = 不显示；static = 静态圆点；auth = 随登录状态（isAuthenticated）
      badgeMode: "none",
      showBadge: false,
      badgeColor: "#4CAF50",
      badgeSize: 12,
      badgePosition: "bottom-right",
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/AvatarRenderer").then(m => ({ default: m.AvatarRenderer }))),
    configSchema: [
      // —— 内容 ——
      { key: "name", label: i18n.t("editor:avatar.label_名称_1"), type: "text", group: i18n.t("editor:avatar.group_内容_46"),
        help: i18n.t("editor:avatar.help_兜底名称_无图片或_API_未返回时_71") },
      { key: "alt", label: i18n.t("editor:avatar.label_替代文字_2"), type: "text", group: i18n.t("editor:avatar.group_内容_47"),
        help: i18n.t("editor:avatar.help_无障碍描述_图片无法显示时展示_72") },
      // —— 数据来源（无侵入式） ——
      { key: "sourceMode", label: i18n.t("editor:avatar.label_数据来源_3"), type: "select", group: i18n.t("editor:avatar.group_数据源_48"),
        help: i18n.t("editor:avatar.help_直接图片_填写远程链接_API_数据_73"),
        options: [
          { label: i18n.t("editor:avatar.label_直接图片_4"), value: "direct" },
          { label: i18n.t("editor:avatar.label_API_数据_5"), value: "api" },
        ] },
      { key: "src", label: i18n.t("editor:avatar.label_远程图片链接_6"), type: "text", group: i18n.t("editor:avatar.group_数据源_49"),
        placeholder: "https://…/avatar.png",
        help: i18n.t("editor:avatar.help_直接模式_填写远程图片地址_完整链接_74"), hidden: (c) => c.sourceMode !== "direct" },
      { key: "apiUrl", label: i18n.t("editor:avatar.label_API_地址_7"), type: "text", group: i18n.t("editor:avatar.group_数据源_50"),
        placeholder: "https://…/api/user/profile",
        help: i18n.t("editor:avatar.help_API_模式_完整地址直连_相对路径_75"), hidden: (c) => c.sourceMode !== "api" },
      { key: "apiMethod", label: i18n.t("editor:avatar.label_请求方式_8"), type: "select", group: i18n.t("editor:avatar.group_数据源_51"),
        options: [
          { label: "GET", value: "GET" },
          { label: "POST", value: "POST" },
        ], hidden: (c) => c.sourceMode !== "api" },
      authEnabledField({ label: i18n.t("editor:avatar.label_认证注入_9"),
        help: i18n.t("editor:avatar.help_开启后请求自动携带认证_Token_76"), hidden: (c) => c.sourceMode !== "api" }),
      { key: "apiDataPath", label: i18n.t("editor:avatar.label_数据路径_10"), type: "text", group: i18n.t("editor:avatar.group_数据源_52"),
        placeholder: "data.user",
        help: i18n.t("editor:avatar.help_响应对象取值路径_留空取整个响应_77"), hidden: (c) => c.sourceMode !== "api" },
      // API 字段识别面板：拉取返回数据 → 自动识别 → 勾选写入 avatarField/nameField
      { key: "apiFieldPicker", label: i18n.t("editor:avatar.label_字段识别_11"), type: "api-field-picker", group: i18n.t("editor:avatar.group_数据源_53"),
        help: i18n.t("editor:avatar.help_获取字段后自动识别图片与名称字段_勾_78"),
        hidden: (c) => c.sourceMode !== "api" },
      // —— 形状与尺寸 ——
      { key: "sizeMode", label: i18n.t("editor:avatar.label_尺寸模式_12"), type: "select", group: i18n.t("editor:avatar.group_形状_54"),
        help: i18n.t("editor:avatar.help_铺满组件_头像随画布拖拽缩放_固定_79"),
        options: [
          { label: i18n.t("editor:avatar.label_铺满组件_推荐_13"), value: "fill" },
          { label: i18n.t("editor:avatar.label_固定大小_14"), value: "fixed" },
        ] },
      { key: "size", label: i18n.t("editor:avatar.label_大小_15"), type: "number", min: 24, max: 200, group: i18n.t("editor:avatar.group_形状_55"),
        hidden: (c) => c.sizeMode !== "fixed" },
      { key: "shape", label: i18n.t("editor:avatar.label_形状_16"), type: "select", group: i18n.t("editor:avatar.group_形状_56"),
        options: [
          { label: i18n.t("editor:avatar.label_圆形_17"), value: "circle" },
          { label: i18n.t("editor:avatar.label_方形_18"), value: "square" },
          { label: i18n.t("editor:avatar.label_圆角_19"), value: "rounded" },
        ] },
      // —— 颜色 ——
      { key: "bgColor", label: i18n.t("editor:avatar.label_背景色_20"), type: "color", group: i18n.t("editor:avatar.group_颜色_57") },
      { key: "textColor", label: i18n.t("editor:avatar.label_文字颜色_21"), type: "color", group: i18n.t("editor:avatar.group_颜色_58") },
      // —— 文字样式 ——
      { key: "fontSize", label: i18n.t("editor:avatar.label_文字字号_22"), type: "number", min: 10, max: 48, group: i18n.t("editor:avatar.group_文字_59") },
      { key: "fontWeight", label: i18n.t("editor:avatar.label_文字字重_23"), type: "select", group: i18n.t("editor:avatar.group_文字_60"),
        options: [
          { label: i18n.t("editor:avatar.label_常规_24"), value: "normal" },
          { label: i18n.t("editor:avatar.label_中等_25"), value: "500" },
          { label: i18n.t("editor:avatar.label_加粗_26"), value: "600" },
          { label: i18n.t("editor:avatar.label_更粗_27"), value: "bold" },
        ] },
      // —— 边框 ——
      { key: "borderEnabled", label: i18n.t("editor:avatar.label_边框_28"), type: "toggle", group: i18n.t("editor:avatar.group_边框_61") },
      { key: "borderColor", label: i18n.t("editor:avatar.label_边框颜色_29"), type: "color", group: i18n.t("editor:avatar.group_边框_62"), hidden: (c) => !c.borderEnabled },
      { key: "borderWidth", label: i18n.t("editor:avatar.label_边框宽度_30"), type: "number", min: 0, max: 10, group: i18n.t("editor:avatar.group_边框_63"), hidden: (c) => !c.borderEnabled },
      // —— 图片填充 ——
      { key: "objectFit", label: i18n.t("editor:avatar.label_图片填充_31"), type: "select", group: i18n.t("editor:avatar.group_图片_64"),
        options: [
          { label: i18n.t("editor:avatar.label_覆盖_32"), value: "cover" },
          { label: i18n.t("editor:avatar.label_包含_33"), value: "contain" },
          { label: i18n.t("editor:avatar.label_拉伸_34"), value: "fill" },
        ] },
      // —— 状态徽章 ——
      { key: "badgeMode", label: i18n.t("editor:avatar.label_徽章模式_35"), type: "select", group: i18n.t("editor:avatar.group_徽章_65"),
        options: [
          { label: i18n.t("editor:avatar.label_不显示_36"), value: "none" },
          { label: i18n.t("editor:avatar.label_静态圆点_37"), value: "static" },
          { label: i18n.t("editor:avatar.label_登录状态_38"), value: "auth" },
        ] },
      { key: "badgeColor", label: i18n.t("editor:avatar.label_徽章颜色_39"), type: "color", group: i18n.t("editor:avatar.group_徽章_66"), hidden: (c) => c.badgeMode === "none" },
      { key: "badgeSize", label: i18n.t("editor:avatar.label_徽章大小_40"), type: "number", min: 6, max: 24, group: i18n.t("editor:avatar.group_徽章_67"), hidden: (c) => c.badgeMode === "none" },
      { key: "badgePosition", label: i18n.t("editor:avatar.label_徽章位置_41"), type: "select", group: i18n.t("editor:avatar.group_徽章_68"), hidden: (c) => c.badgeMode === "none",
        options: [
          { label: i18n.t("editor:avatar.label_右上_42"), value: "top-right" },
          { label: i18n.t("editor:avatar.label_左上_43"), value: "top-left" },
          { label: i18n.t("editor:avatar.label_右下_44"), value: "bottom-right" },
          { label: i18n.t("editor:avatar.label_左下_45"), value: "bottom-left" },
        ] },
    ],
  });
}
