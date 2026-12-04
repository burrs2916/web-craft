import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFieldsNoStatic } from "../dataSourceFields";
import { parseOptionItems, diagnoseOptionItems, diagnoseSelectedIndex } from "../data/optionItems";
import { choiceValidationSchema, scaleFitField, hAlignField, vAlignField, choiceApiMappingFields } from "./shared";

// ─── 单选组 ───
export function registerFormRadio(): void {
  componentRegistry.register({
    type: "form-radio",
    name: i18n.t("editor:formRadio.name_单选组_43"),
    icon: "radio_button_checked",
    description: i18n.t("editor:formRadio.description_单选按钮组_42"),
    category: "ccat_form",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 280, height: 100 },
    minSize: { width: 120, height: 60 },
    defaultConfig: {
      fieldName: "",
      label: i18n.t("editor:formRadio.label_性别_1"),
      items: [
        { label: i18n.t("editor:formRadio.label_男_2"), value: "男" },
        { label: i18n.t("editor:formRadio.label_女_3"), value: "女" },
      ],
      selectedIndex: 0,
      direction: "vertical",
      labelPlacement: "top",
      size: "small",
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
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/FormRadioRenderer").then(m => ({ default: m.FormRadioRenderer }))),
    configSchema: [
      { key: "fieldName", label: i18n.t("editor:formRadio.label_字段名_4"), type: "text", group: i18n.t("editor:formRadio.group_内容_29"), placeholder: i18n.t("editor:formRadio.placeholder_如_gender_留空用组标签_26"), help: i18n.t("editor:formRadio.help_提交到接口时的字段_key_44") },
      { key: "label", label: i18n.t("editor:formRadio.label_组标签_5"), type: "text", group: i18n.t("editor:formRadio.group_内容_30") },
      { key: "items", label: i18n.t("editor:formRadio.label_选项列表_6"), type: "list-editor", group: i18n.t("editor:formRadio.group_内容_31"),
        itemLabelKey: "label", addItemLabel: i18n.t("editor:formRadio.addItemLabel_添加选项_48"),
        hidden: (c) => (c.dataMode ?? "static") === "api",
        help: i18n.t("editor:formRadio.help_逐条添加选项_显示名_提交值_图标_45"),
        diagnose: (c) => diagnoseOptionItems(c.items ?? c.options),
        // 旧 options 文本（每行一个选项）自动迁移进面板，避免"面板无选项、画布仍有旧数据"
        legacyKey: "options",
        legacyParse: (raw) => parseOptionItems(raw),
        itemFields: [
          { key: "label", label: i18n.t("editor:formRadio.label_显示名_7"), type: "text", placeholder: i18n.t("editor:formRadio.placeholder_如_男_27") },
          { key: "value", label: i18n.t("editor:formRadio.label_提交值_8"), type: "text", placeholder: i18n.t("editor:formRadio.placeholder_如_male_留空则同显示名_28") },
          { key: "icon", label: i18n.t("editor:formRadio.label_图标_9"), type: "icon-picker" },
        ] },
      { key: "selectedIndex", label: i18n.t("editor:formRadio.label_默认选中索引_10"), type: "number", min: 0, max: 50, group: i18n.t("editor:formRadio.group_内容_32"),
        help: i18n.t("editor:formRadio.help_对应选项列表中的第_N_项_0_起_46"),
        diagnose: (c) => diagnoseSelectedIndex(c, parseOptionItems(c.items ?? c.options), "radio") },
      { key: "direction", label: i18n.t("editor:formRadio.label_排列方向_11"), type: "select", group: i18n.t("editor:formRadio.group_内容_33"), options: [
        { label: i18n.t("editor:formRadio.label_垂直_12"), value: "vertical" },
        { label: i18n.t("editor:formRadio.label_水平_13"), value: "horizontal" },
      ] },
      { key: "labelPlacement", label: i18n.t("editor:formRadio.label_标签位置_14"), type: "select", group: i18n.t("editor:formRadio.group_内容_34"), options: [
        { label: i18n.t("editor:formRadio.label_上方_15"), value: "top" },
        { label: i18n.t("editor:formRadio.label_左侧_16"), value: "left" },
      ] },
      { key: "helperText", label: i18n.t("editor:formRadio.label_帮助文字_17"), type: "text", group: i18n.t("editor:formRadio.group_内容_35"),
        help: i18n.t("editor:formRadio.help_选项组下方常驻说明文字_校验出错时让_47") },
      { key: "required", label: i18n.t("editor:formRadio.label_必填_18"), type: "toggle", group: i18n.t("editor:formRadio.group_内容_36") },
      ...dataSourceSchemaFieldsNoStatic,
      ...choiceApiMappingFields,
      ...choiceValidationSchema,
      scaleFitField,
      hAlignField,
      vAlignField,
      { key: "disabled", label: i18n.t("editor:formRadio.label_禁用_19"), type: "toggle", group: i18n.t("editor:formRadio.group_状态_37") },
      { key: "size", label: i18n.t("editor:formRadio.label_尺寸_20"), type: "select", group: i18n.t("editor:formRadio.group_样式_38"), options: [
        { label: i18n.t("editor:formRadio.label_小_21"), value: "small" },
        { label: i18n.t("editor:formRadio.label_中_22"), value: "medium" },
      ] },
      { key: "textColor", label: i18n.t("editor:formRadio.label_文字颜色_23"), type: "color", group: i18n.t("editor:formRadio.group_样式_39") },
      { key: "accentColor", label: i18n.t("editor:formRadio.label_强调色_24"), type: "color", group: i18n.t("editor:formRadio.group_样式_40") },
      { key: "fontSize", label: i18n.t("editor:formRadio.label_字号_25"), type: "number", min: 10, max: 30, group: i18n.t("editor:formRadio.group_样式_41") },
    ],
  });
}
