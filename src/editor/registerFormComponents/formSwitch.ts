import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { choiceValidationSchema, scaleFitField, hAlignField, vAlignField, toggleAppearanceSchemaFields } from "./shared";

// ─── 开关 ───
// ⚠️ enabled:false：与基础开关（ccat_basic "switch"）合并——表单开关的能力（fieldName/必填/
// 帮助文字/禁用）已并入基础开关，组件面板与表单字段选择器不再展示本组件（getEnabled 过滤）。
// 注册/renderer/codegen 全部保留：旧场景已拖出的 form-switch 照常渲染与提交，零破坏。
export function registerFormSwitch(): void {
  componentRegistry.register({
    type: "form-switch",
    name: i18n.t("editor:formSwitch.name_开关_38"),
    icon: "toggle_on",
    description: i18n.t("editor:formSwitch.description_开关_37"),
    category: "ccat_form",
    version: "2.0.0",
    builtIn: true,
    enabled: false,
    defaultSize: { width: 200, height: 40 },
    minSize: { width: 80, height: 28 },
    defaultConfig: {
      fieldName: "",
      label: i18n.t("editor:formSwitch.label_启用通知_1"),
      checked: false,
      labelPlacement: "right",
      size: "medium",
      helperText: "",
      required: false,
      validateMessage: "",
      errorColor: "#f44336",
      disabled: false,
      textColor: "#333333",
      accentColor: "#1976d2",
      fontSize: 14,
      scaleFit: true,
      align: "center",
      vAlign: "center",
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/FormSwitchRenderer").then(m => ({ default: m.FormSwitchRenderer }))),
    configSchema: [
      { key: "fieldName", label: i18n.t("editor:formSwitch.label_字段名_2"), type: "text", group: i18n.t("editor:formSwitch.group_内容_22"), placeholder: i18n.t("editor:formSwitch.placeholder_如_notify_留空用标签_21"), help: i18n.t("editor:formSwitch.help_提交到接口时的字段_key_开关提交_39") },
      { key: "label", label: i18n.t("editor:formSwitch.label_标签文字_3"), type: "text", group: i18n.t("editor:formSwitch.group_内容_23") },
      { key: "checked", label: i18n.t("editor:formSwitch.label_默认开启_4"), type: "toggle", group: i18n.t("editor:formSwitch.group_内容_24") },
      { key: "labelPlacement", label: i18n.t("editor:formSwitch.label_标签位置_5"), type: "select", group: i18n.t("editor:formSwitch.group_内容_25"), options: [
        { label: i18n.t("editor:formSwitch.label_右侧_6"), value: "right" },
        { label: i18n.t("editor:formSwitch.label_左侧_7"), value: "left" },
      ] },
      { key: "size", label: i18n.t("editor:formSwitch.label_尺寸_8"), type: "select", group: i18n.t("editor:formSwitch.group_内容_26"), options: [
        { label: i18n.t("editor:formSwitch.label_中_9"), value: "medium" },
        { label: i18n.t("editor:formSwitch.label_小_10"), value: "small" },
      ] },
      { key: "helperText", label: i18n.t("editor:formSwitch.label_帮助文字_11"), type: "text", group: i18n.t("editor:formSwitch.group_内容_27"),
        help: i18n.t("editor:formSwitch.help_开关下方常驻说明文字_校验出错时让位_40") },
      // 与复选框同口径：取值恒为 开/关 枚举，邮箱/手机号/数字/正则永不成立 → 只暴露提示与配色
      { key: "required", label: i18n.t("editor:formSwitch.label_必填_12"), type: "toggle", group: i18n.t("editor:formSwitch.group_内容_28"),
        help: i18n.t("editor:formSwitch.help_开启后必须打开开关才能提交_提交时统_41") },
      ...choiceValidationSchema,
      scaleFitField,
      hAlignField,
      vAlignField,
      { key: "disabled", label: i18n.t("editor:formSwitch.label_禁用_13"), type: "toggle", group: i18n.t("editor:formSwitch.group_状态_29") },
      { key: "textColor", label: i18n.t("editor:formSwitch.label_文字颜色_14"), type: "color", group: i18n.t("editor:formSwitch.group_样式_30") },
      { key: "accentColor", label: i18n.t("editor:formSwitch.label_开启颜色_15"), type: "color", group: i18n.t("editor:formSwitch.group_样式_31"), help: i18n.t("editor:formSwitch.help_开启时滑块与轨道的颜色_42") },
      { key: "trackOffColor", label: i18n.t("editor:formSwitch.label_关闭轨道色_16"), type: "color", group: i18n.t("editor:formSwitch.group_样式_32") },
      { key: "trackOffOpacity", label: i18n.t("editor:formSwitch.label_关闭轨道透明度_17"), type: "slider", min: 0, max: 1, step: 0.05, group: i18n.t("editor:formSwitch.group_样式_33") },
      { key: "trackOnOpacity", label: i18n.t("editor:formSwitch.label_开启轨道透明度_18"), type: "slider", min: 0, max: 1, step: 0.05, group: i18n.t("editor:formSwitch.group_样式_34") },
      { key: "thumbOffColor", label: i18n.t("editor:formSwitch.label_关闭滑块色_19"), type: "color", group: i18n.t("editor:formSwitch.group_样式_35") },
      { key: "fontSize", label: i18n.t("editor:formSwitch.label_字号_20"), type: "number", min: 10, max: 30, group: i18n.t("editor:formSwitch.group_样式_36") },
      ...toggleAppearanceSchemaFields,
    ],
  });
}
