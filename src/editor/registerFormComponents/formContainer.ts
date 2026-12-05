import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";

// ─── 输出框 ───
export function registerFormContainer(): void {
  componentRegistry.register({
    type: "form-container",
    name: i18n.t("editor:formContainer.name_表单容器_92"),
    icon: "dynamic_form",
    description: i18n.t("editor:formContainer.description_表单容器_91"),
    category: "ccat_form",
    version: "1.0.0",
    // 不声明 backendRequirement：收集/校验/GET 跳转是纯前端语义，静态站可用。
    // "提交到后端"是可选配置（submitUrl），静态站的写提交在产物端做诚实告警降级。
    builtIn: true,
    enabled: true,
    defaultSize: { width: 320, height: 360 },
    minSize: { width: 200, height: 160 },
    defaultConfig: {
      submitMethod: "POST",
      submitUrl: "",
      authToken: false,
      afterAction: "none",
      afterWriteVar: "",
      afterRefreshSourceIds: [],
      afterEventId: "",
      redirectUrl: "",
      okMessage: i18n.t("editor:formContainer.okMessage_1"),
      errMessage: i18n.t("editor:formContainer.errMessage_2"),
      loadingHint: true,
      showHeader: false,
      title: "",
      subtitle: "",
      columns: 1,
      showSubmit: true,
      submitText: i18n.t("editor:formContainer.submitText_3"),
      submitWidthMode: "full",
      submitWidth: 180,
      submitAlign: "center",
      submitBgColor: "#1976d2",
      submitTextColor: "#ffffff",
      showReset: false,
      resetText: i18n.t("editor:formContainer.resetText_4"),
      resetVariant: "outlined",
      bgEnabled: true,
      bgColor: "rgba(255,255,255,0.04)",
      borderEnabled: true,
      borderColor: "#4c5b70",
      borderRadius: 6,
      paddingX: 16,
      paddingY: 12,
      fieldGap: 10,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: true,
    },
    renderer: lazy(() => import("../renderers/FormContainerRenderer").then(m => ({ default: m.FormContainerRenderer }))),
    configSchema: [
      // ── 表单字段（容器内子元素管理面板） ──
      { key: "__formFields", label: i18n.t("editor:formContainer.label_表单字段_1"), type: "form-fields", group: i18n.t("editor:formContainer.group_表单字段_57") },

      // ── 数据提交 ──
      { key: "submitMethod", label: i18n.t("editor:formContainer.label_提交方式_2"), type: "select", options: [
        { label: "POST(JSON)", value: "POST" },
        { label: i18n.t("editor:formContainer.label_GET_查询参数_3"), value: "GET" },
      ], group: i18n.t("editor:formContainer.group_数据提交_58") },
      { key: "submitUrl", label: i18n.t("editor:formContainer.label_提交地址_4"), type: "text", group: i18n.t("editor:formContainer.group_数据提交_59"), placeholder: "https://api.example.com/submit", help: i18n.t("editor:formContainer.help_留空则提交功能不生效_仅展示结构_93") },
      { key: "authToken", label: i18n.t("editor:formContainer.label_认证方式_5"), type: "select", group: i18n.t("editor:formContainer.group_数据提交_60"), options: [
        { label: i18n.t("editor:formContainer.label_跟随全局_6"), value: "follow" },
        { label: i18n.t("editor:formContainer.label_强制认证_7"), value: "enabled" },
        { label: i18n.t("editor:formContainer.label_公开访问_8"), value: "disabled" },
      ]},
      { key: "afterAction", label: i18n.t("editor:formContainer.label_成功后动作_9"), type: "select", options: [
        { label: i18n.t("editor:formContainer.label_无动作_10"), value: "none" },
        { label: i18n.t("editor:formContainer.label_跳转链接_11"), value: "redirect" },
        { label: i18n.t("editor:formContainer.label_成功提示_12"), value: "message" },
        { label: i18n.t("editor:formContainer.label_写入变量_13"), value: "writeVar" },
        { label: i18n.t("editor:formContainer.label_刷新组件_14"), value: "refresh" },
        { label: i18n.t("editor:formContainer.label_触发事件_15"), value: "event" },
      ], group: i18n.t("editor:formContainer.group_数据提交_61") },
      { key: "redirectUrl", label: i18n.t("editor:formContainer.label_跳转地址_16"), type: "text", group: i18n.t("editor:formContainer.group_数据提交_62"), hidden: (c) => (c.afterAction ?? "none") !== "redirect" },
      { key: "okMessage", label: i18n.t("editor:formContainer.label_成功提示_17"), type: "text", group: i18n.t("editor:formContainer.group_数据提交_63"), hidden: (c) => (c.afterAction ?? "none") !== "message" },
      { key: "afterWriteVar", label: i18n.t("editor:formContainer.label_写入变量名_18"), type: "text", group: i18n.t("editor:formContainer.group_数据提交_64"), hidden: (c) => (c.afterAction ?? "none") !== "writeVar", placeholder: i18n.t("editor:formContainer.placeholder_如_currentUser_54"), help: i18n.t("editor:formContainer.help_提交成功后把响应写入该场景变量_94") },
      { key: "afterRefreshSourceIds", label: i18n.t("editor:formContainer.label_刷新组件数据源_19"), type: "text", group: i18n.t("editor:formContainer.group_数据提交_65"), hidden: (c) => (c.afterAction ?? "none") !== "refresh", placeholder: i18n.t("editor:formContainer.placeholder_用逗号分隔多个数据源ID_55"), help: i18n.t("editor:formContainer.help_提交成功后重新拉取这些组件绑定的接口_95") },
      { key: "afterEventId", label: i18n.t("editor:formContainer.label_触发的事件ID_20"), type: "text", group: i18n.t("editor:formContainer.group_数据提交_66"), hidden: (c) => (c.afterAction ?? "none") !== "event", placeholder: i18n.t("editor:formContainer.placeholder_事件绑定ID_56"), help: i18n.t("editor:formContainer.help_提交成功后派发该事件绑定_96") },
      { key: "errMessage", label: i18n.t("editor:formContainer.label_失败提示_21"), type: "text", group: i18n.t("editor:formContainer.group_数据提交_67") },
      { key: "loadingHint", label: i18n.t("editor:formContainer.label_提交时加载态_22"), type: "toggle", group: i18n.t("editor:formContainer.group_数据提交_68"), help: i18n.t("editor:formContainer.help_提交期间按钮显示加载转圈并禁用_防止_97") },

      // ── 头部 ──
      { key: "showHeader", label: i18n.t("editor:formContainer.label_显示标题区_23"), type: "toggle", group: i18n.t("editor:formContainer.group_标题_69"), help: i18n.t("editor:formContainer.help_需同时填写标题或副标题后生效_98") },
      { key: "title", label: i18n.t("editor:formContainer.label_标题_24"), type: "text", group: i18n.t("editor:formContainer.group_标题_70"), hidden: (c) => (c.showHeader ?? false) !== true },
      { key: "subtitle", label: i18n.t("editor:formContainer.label_副标题_25"), type: "text", group: i18n.t("editor:formContainer.group_标题_71"), hidden: (c) => (c.showHeader ?? false) !== true },

      // ── 提交按钮 ──
      { key: "showSubmit", label: i18n.t("editor:formContainer.label_显示提交按钮_26"), type: "toggle", group: i18n.t("editor:formContainer.group_提交按钮_72") },
      { key: "submitText", label: i18n.t("editor:formContainer.label_按钮文字_27"), type: "text", group: i18n.t("editor:formContainer.group_提交按钮_73"), hidden: (c) => (c.showSubmit ?? true) === false },
      { key: "submitWidthMode", label: i18n.t("editor:formContainer.label_按钮宽度_28"), type: "select", group: i18n.t("editor:formContainer.group_提交按钮_74"), hidden: (c) => (c.showSubmit ?? true) === false, options: [
        { label: i18n.t("editor:formContainer.label_占满_29"), value: "full" },
        { label: i18n.t("editor:formContainer.label_固定宽度_30"), value: "fixed" },
        { label: i18n.t("editor:formContainer.label_自适应_31"), value: "auto" },
      ]},
      { key: "submitWidth", label: i18n.t("editor:formContainer.label_固定宽度_32"), type: "number", min: 40, max: 600, group: i18n.t("editor:formContainer.group_提交按钮_75"), hidden: (c) => (c.submitWidthMode ?? "full") !== "fixed" || (c.showSubmit ?? true) === false },
      { key: "submitAlign", label: i18n.t("editor:formContainer.label_按钮对齐_33"), type: "select", group: i18n.t("editor:formContainer.group_提交按钮_76"), hidden: (c) => (c.showSubmit ?? true) === false, options: [
        { label: i18n.t("editor:formContainer.label_居中_34"), value: "center" },
        { label: i18n.t("editor:formContainer.label_左对齐_35"), value: "left" },
        { label: i18n.t("editor:formContainer.label_右对齐_36"), value: "right" },
      ]},
      { key: "submitBgColor", label: i18n.t("editor:formContainer.label_按钮背景色_37"), type: "color", group: i18n.t("editor:formContainer.group_提交按钮_77"), hidden: (c) => (c.showSubmit ?? true) === false },
      { key: "submitTextColor", label: i18n.t("editor:formContainer.label_按钮文字色_38"), type: "color", group: i18n.t("editor:formContainer.group_提交按钮_78"), hidden: (c) => (c.showSubmit ?? true) === false },

      // ── 重置按钮 ──
      { key: "showReset", label: i18n.t("editor:formContainer.label_显示重置按钮_39"), type: "toggle", group: i18n.t("editor:formContainer.group_重置按钮_79") },
      { key: "resetText", label: i18n.t("editor:formContainer.label_重置文字_40"), type: "text", group: i18n.t("editor:formContainer.group_重置按钮_80"), hidden: (c) => (c.showReset ?? false) !== true },
      { key: "resetVariant", label: i18n.t("editor:formContainer.label_重置样式_41"), type: "select", group: i18n.t("editor:formContainer.group_重置按钮_81"), hidden: (c) => (c.showReset ?? false) !== true, options: [
        { label: i18n.t("editor:formContainer.label_描边_42"), value: "outlined" },
        { label: i18n.t("editor:formContainer.label_填充_43"), value: "contained" },
        { label: i18n.t("editor:formContainer.label_文字_44"), value: "text" },
      ]},

      // ── 布局 ──
      { key: "columns", label: i18n.t("editor:formContainer.label_列数_45"), type: "number", min: 1, max: 4, group: i18n.t("editor:formContainer.group_布局_82"), help: i18n.t("editor:formContainer.help_空态占位示意图的列数_发布端子控件按_99") },
      { key: "fieldGap", label: i18n.t("editor:formContainer.label_控件间距_46"), type: "number", min: 0, max: 60, group: i18n.t("editor:formContainer.group_布局_83") },
      { key: "paddingX", label: i18n.t("editor:formContainer.label_左右内边距_47"), type: "number", min: 0, max: 120, group: i18n.t("editor:formContainer.group_布局_84") },
      { key: "paddingY", label: i18n.t("editor:formContainer.label_上下内边距_48"), type: "number", min: 0, max: 120, group: i18n.t("editor:formContainer.group_布局_85") },

      // ── 外观 ──
      { key: "bgEnabled", label: i18n.t("editor:formContainer.label_背景_49"), type: "toggle", group: i18n.t("editor:formContainer.group_外观_86") },
      { key: "bgColor", label: i18n.t("editor:formContainer.label_背景色_50"), type: "color", group: i18n.t("editor:formContainer.group_外观_87"), hidden: (c) => (c.bgEnabled ?? true) !== true },
      { key: "borderEnabled", label: i18n.t("editor:formContainer.label_边框_51"), type: "toggle", group: i18n.t("editor:formContainer.group_外观_88") },
      { key: "borderColor", label: i18n.t("editor:formContainer.label_边框颜色_52"), type: "color", group: i18n.t("editor:formContainer.group_外观_89"), hidden: (c) => (c.borderEnabled ?? true) !== true },
      { key: "borderRadius", label: i18n.t("editor:formContainer.label_圆角_53"), type: "number", min: 0, max: 40, group: i18n.t("editor:formContainer.group_外观_90") },
    ],
  });
}
