import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { authEnabledField } from "../data/authMode";
import {
  scaleFitField,
  hAlignField,
  vAlignField,
  toggleAppearanceSchemaFields,
  choiceValidationSchema,
} from "../registerFormComponents";

export function registerSwitch(): void {
  // ─── 开关（控制型，IoT「看状态 + 发命令」；已合并表单开关 form-switch——
  //     fieldName 填写即参与表单容器提交，form-switch 面板隐藏保留注册供旧场景渲染）───
  componentRegistry.register({
    type: "switch",
    name: i18n.t("editor:switch.name_开关_65"),
    icon: "toggle_on",
    description: i18n.t("editor:switch.description_控制型开关_接口轮询回读真实开_关状_64"),
    category: "ccat_basic",
    version: "1.1.0",
    builtIn: true,
    enabled: true,
    // 全族不变式：defaultSize 恒等于 SWITCH_FIT.refW/refH（"拖进来即 1 倍"）
    defaultSize: { width: 200, height: 40 },
    minSize: { width: 80, height: 28 },
    defaultConfig: {
      label: i18n.t("editor:switch.label_设备电源_1"),
      checked: false,
      labelPlacement: "right",
      size: "medium",
      interactive: true,
      onValue: "",
      offValue: "",
      fieldName: "",
      required: false,
      validateMessage: "",
      errorColor: "#f44336",
      helperText: "",
      disabled: false,
      textColor: "#333333",
      accentColor: "#1976d2",
      fontSize: 14,
      scaleFit: true,
      align: "center",
      vAlign: "center",
      // —— 状态回读（progress 同款键与语义；属性面板「数据源」分组被网站编辑器过滤，
      //    实际配置入口是 API 配置面板的「切换为接口读取」）——
      dataMode: "static",
      apiUrl: "",
      apiPath: "",
      apiMethod: "GET",
      apiInterval: 0,
      apiDataPath: "",
      apiHeaders: "",
      apiBody: "",
      authEnabled: false, // 显式 false：三态 UI 表达不了"跟随全局"，defaultConfig 落明值防面板撒谎
    },
    events: [
      { id: "click", name: i18n.t("editor:switch.name_点击_66") },
      { id: "change", name: i18n.t("editor:switch.name_值变更_67") },
    ],
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/SwitchRenderer").then(m => ({ default: m.SwitchRenderer }))),
    configSchema: [
      // ── 状态回读（组件行为，属性栏直接可见可配）──
      { key: "dataMode", label: i18n.t("editor:switch.label_数据模式_2"), type: "select", group: i18n.t("editor:switch.group_状态回读_38"), defaultValue: "static",
        help: i18n.t("editor:switch.help_静态_固定状态_绑定接口_轮询接口回_68"),
        options: [
          { label: i18n.t("editor:switch.label_静态_3"), value: "static" },
          { label: i18n.t("editor:switch.label_绑定接口回读_4"), value: "api" },
        ] },
      { key: "interactive", label: i18n.t("editor:switch.label_可点击_5"), type: "toggle", group: i18n.t("editor:switch.group_状态回读_39"), defaultValue: true,
        help: i18n.t("editor:switch.help_开_点击翻转状态并派发_值变更_事件_69") },
      { key: "onValue", label: i18n.t("editor:switch.label_开_期望值_6"), type: "text", group: i18n.t("editor:switch.group_状态回读_40"), hidden: (c) => c.dataMode !== "api",
        placeholder: i18n.t("editor:switch.placeholder_如_running_1_true_35"), help: i18n.t("editor:switch.help_接口返回该值_不区分大小写_视为开_70") },
      { key: "offValue", label: i18n.t("editor:switch.label_关_期望值_7"), type: "text", group: i18n.t("editor:switch.group_状态回读_41"), hidden: (c) => c.dataMode !== "api",
        placeholder: i18n.t("editor:switch.placeholder_如_stopped_0_false_36"), help: i18n.t("editor:switch.help_接口返回该值视为关_留空用内置词表_71") },
      // ── 数据源（纯取数配置：网站编辑器属性栏过滤本分组，入口 = API 标签页「切换为接口读取」）──
      { key: "apiUrl", label: i18n.t("editor:switch.label_状态接口地址_8"), type: "text", group: i18n.t("editor:switch.group_数据源_42"), hidden: (c) => c.dataMode !== "api",
        placeholder: "https://…/api/device/power", help: i18n.t("editor:switch.help_完整地址直连_相对路径自动拼接全局_72") },
      { key: "apiPath", label: i18n.t("editor:switch.label_接口路径_9"), type: "text", group: i18n.t("editor:switch.group_数据源_43"), hidden: (c) => c.dataMode !== "api",
        placeholder: "device/power", help: i18n.t("editor:switch.help_与全局_baseUrl_拼接_填写完_73") },
      { key: "apiMethod", label: i18n.t("editor:switch.label_请求方式_10"), type: "select", group: i18n.t("editor:switch.group_数据源_44"), hidden: (c) => c.dataMode !== "api",
        options: [
          { label: "GET", value: "GET" },
          { label: "POST", value: "POST" },
        ] },
      { key: "apiHeaders", label: i18n.t("editor:switch.label_请求头_JSON_11"), type: "text", group: i18n.t("editor:switch.group_数据源_45"), hidden: (c) => c.dataMode !== "api",
        placeholder: '{"X-Org":"demo"}' },
      { key: "apiBody", label: i18n.t("editor:switch.label_请求体_JSON_12"), type: "text", group: i18n.t("editor:switch.group_数据源_46"), hidden: (c) => c.dataMode !== "api",
        placeholder: '{"id":1}' },
      { key: "apiInterval", label: i18n.t("editor:switch.label_轮询间隔_秒_13"), type: "number", group: i18n.t("editor:switch.group_数据源_47"), min: 0, defaultValue: 0,
        help: i18n.t("editor:switch.help_0_仅首次拉取_不轮询_74"), hidden: (c) => c.dataMode !== "api" },
      { key: "apiDataPath", label: i18n.t("editor:switch.label_取值路径_14"), type: "text", group: i18n.t("editor:switch.group_数据源_48"), hidden: (c) => c.dataMode !== "api",
        placeholder: "data.status / data", help: i18n.t("editor:switch.help_从响应取此路径的值判定开_关_留空取_75") },
      authEnabledField({ label: i18n.t("editor:switch.label_认证注入_15"), help: i18n.t("editor:switch.help_开启后自动从认证组件读取_Token_76"), hidden: (c) => c.dataMode !== "api" }),
      // ── 内容 ──
      { key: "label", label: i18n.t("editor:switch.label_标签文字_16"), type: "text", group: i18n.t("editor:switch.group_内容_49") },
      { key: "checked", label: i18n.t("editor:switch.label_默认状态为开_17"), type: "toggle", group: i18n.t("editor:switch.group_内容_50") },
      { key: "labelPlacement", label: i18n.t("editor:switch.label_标签位置_18"), type: "select", group: i18n.t("editor:switch.group_内容_51"),
        options: [
          { label: i18n.t("editor:switch.label_右侧_19"), value: "right" },
          { label: i18n.t("editor:switch.label_左侧_20"), value: "left" },
        ] },
      { key: "size", label: i18n.t("editor:switch.label_尺寸_21"), type: "select", group: i18n.t("editor:switch.group_内容_52"),
        options: [
          { label: i18n.t("editor:switch.label_中_22"), value: "medium" },
          { label: i18n.t("editor:switch.label_小_23"), value: "small" },
        ] },
      // ── 表单提交（form-switch 合并能力；fieldName 显式填写才参与，留空 = 纯控制开关）──
      { key: "fieldName", label: i18n.t("editor:switch.label_字段名_24"), type: "text", group: i18n.t("editor:switch.group_内容_53"), placeholder: i18n.t("editor:switch.placeholder_如_power_留空不参与提交_37"),
        help: i18n.t("editor:switch.help_填写后该开关参与表单容器提交_提交布_77") },
      { key: "required", label: i18n.t("editor:switch.label_必填_25"), type: "toggle", group: i18n.t("editor:switch.group_内容_54"), hidden: (c) => !c.fieldName,
        help: i18n.t("editor:switch.help_开启后必须打开开关才能提交_提交时统_78") },
      ...choiceValidationSchema.map((f) => ({ ...f, hidden: (c: Record<string, unknown>) => !c.fieldName || (f.key === "validateMessage" && c.required !== true) })),
      { key: "helperText", label: i18n.t("editor:switch.label_帮助文字_26"), type: "text", group: i18n.t("editor:switch.group_内容_55"),
        help: i18n.t("editor:switch.help_开关下方常驻说明文字_校验出错时让位_79") },
      { key: "disabled", label: i18n.t("editor:switch.label_禁用_27"), type: "toggle", group: i18n.t("editor:switch.group_内容_56"),
        help: i18n.t("editor:switch.help_灰显且不可点击_表单提交时跳过该字段_80") },
      // ── 样式 ──
      { key: "textColor", label: i18n.t("editor:switch.label_文字颜色_28"), type: "color", group: i18n.t("editor:switch.group_样式_57") },
      { key: "accentColor", label: i18n.t("editor:switch.label_开启颜色_29"), type: "color", group: i18n.t("editor:switch.group_样式_58"), help: i18n.t("editor:switch.help_开启时滑块与轨道的颜色_81") },
      { key: "fontSize", label: i18n.t("editor:switch.label_字号_30"), type: "number", min: 10, max: 30, group: i18n.t("editor:switch.group_样式_59") },
      { key: "trackOffColor", label: i18n.t("editor:switch.label_关闭轨道色_31"), type: "color", group: i18n.t("editor:switch.group_样式_60") },
      { key: "trackOffOpacity", label: i18n.t("editor:switch.label_关闭轨道透明度_32"), type: "slider", min: 0, max: 1, step: 0.05, group: i18n.t("editor:switch.group_样式_61") },
      { key: "trackOnOpacity", label: i18n.t("editor:switch.label_开启轨道透明度_33"), type: "slider", min: 0, max: 1, step: 0.05, group: i18n.t("editor:switch.group_样式_62") },
      { key: "thumbOffColor", label: i18n.t("editor:switch.label_关闭滑块色_34"), type: "color", group: i18n.t("editor:switch.group_样式_63") },
      ...toggleAppearanceSchemaFields,
      // ── 布局 ──
      scaleFitField,
      hAlignField,
      vAlignField,
    ],
  });
}
