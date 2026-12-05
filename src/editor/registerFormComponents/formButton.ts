import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { scaleFitField, hAlignField, vAlignField } from "./shared";

// ─── 按钮 ───
export function registerFormButton(): void {
  componentRegistry.register({
    type: "form-button",
    name: i18n.t("editor:formButton.name_按钮_52"),
    icon: "smart_button",
    description: i18n.t("editor:formButton.description_表单按钮_50"),
    category: "ccat_form",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 120, height: 40 },
    minSize: { width: 60, height: 28 },
    defaultConfig: {
      text: i18n.t("editor:formButton.text_提交_51"),
      variant: "contained",
      size: "medium",
      bgColor: "#1976d2",
      textColor: "#ffffff",
      fontSize: 14,
      fontWeight: 500,
      letterSpacing: 0,
      borderRadius: 4,
      borderColor: "",
      borderWidth: 1,
      shadow: "none",
      icon: "",
      iconPosition: "left",
      iconGap: 6,
      iconOnly: false,
      fullWidth: false,
      disabled: false,
      // 「居中 + 随拖动框等比缩放」：与表单组其他成员同一套三层骨架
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
    renderer: lazy(() => import("../renderers/FormButtonRenderer").then(m => ({ default: m.FormButtonRenderer }))),
    configSchema: [
      { key: "text", label: i18n.t("editor:formButton.label_按钮文字_1"), type: "text", group: i18n.t("editor:formButton.group_内容_31") },
      { key: "variant", label: i18n.t("editor:formButton.label_样式_2"), type: "select", options: [
        { label: i18n.t("editor:formButton.label_填充_3"), value: "contained" },
        { label: i18n.t("editor:formButton.label_描边_4"), value: "outlined" },
        { label: i18n.t("editor:formButton.label_文字_5"), value: "text" },
      ], group: i18n.t("editor:formButton.group_内容_32") },
      { key: "size", label: i18n.t("editor:formButton.label_尺寸_6"), type: "select", options: [
        { label: i18n.t("editor:formButton.label_小_7"), value: "small" },
        { label: i18n.t("editor:formButton.label_中_8"), value: "medium" },
        { label: i18n.t("editor:formButton.label_大_9"), value: "large" },
      ], group: i18n.t("editor:formButton.group_内容_33"),
        help: i18n.t("editor:formButton.help_控制按钮高度与左右内距_宽度由文字与_53") },
      { key: "fullWidth", label: i18n.t("editor:formButton.label_宽度撑满_10"), type: "toggle", group: i18n.t("editor:formButton.group_内容_34"),
        help: i18n.t("editor:formButton.help_开_按钮铺满拖动框_宽高都随框拉伸_54")
          + i18n.t("editor:formButton.s_1") },
      { key: "bgColor", label: i18n.t("editor:formButton.label_背景色_11"), type: "color", group: i18n.t("editor:formButton.group_样式_35") },
      { key: "textColor", label: i18n.t("editor:formButton.label_文字颜色_12"), type: "color", group: i18n.t("editor:formButton.group_样式_36") },
      { key: "fontSize", label: i18n.t("editor:formButton.label_字号_13"), type: "number", min: 10, max: 40, group: i18n.t("editor:formButton.group_样式_37") },
      { key: "fontWeight", label: i18n.t("editor:formButton.label_字重_14"), type: "number", min: 300, max: 900, step: 100, group: i18n.t("editor:formButton.group_样式_38") },
      { key: "letterSpacing", label: i18n.t("editor:formButton.label_字间距_15"), type: "number", min: 0, max: 10, group: i18n.t("editor:formButton.group_样式_39") },
      { key: "borderRadius", label: i18n.t("editor:formButton.label_圆角_16"), type: "number", min: 0, max: 40, group: i18n.t("editor:formButton.group_样式_40") },
      { key: "borderColor", label: i18n.t("editor:formButton.label_边框色_17"), type: "color", group: i18n.t("editor:formButton.group_样式_41"),
        hidden: (c) => !["outlined"].includes(c.variant as string) },
      { key: "borderWidth", label: i18n.t("editor:formButton.label_边框粗细_18"), type: "number", min: 1, max: 8, group: i18n.t("editor:formButton.group_样式_42"),
        hidden: (c) => !["outlined"].includes(c.variant as string) },
      { key: "shadow", label: i18n.t("editor:formButton.label_阴影_19"), type: "select", options: [
        { label: i18n.t("editor:formButton.label_无_20"), value: "none" },
        { label: i18n.t("editor:formButton.label_浅_21"), value: "soft" },
        { label: i18n.t("editor:formButton.label_中_22"), value: "medium" },
      ], group: i18n.t("editor:formButton.group_样式_43") },
      { key: "icon", label: i18n.t("editor:formButton.label_图标_23"), type: "icon-picker", group: i18n.t("editor:formButton.group_样式_44") },
      { key: "iconPosition", label: i18n.t("editor:formButton.label_图标位置_24"), type: "select", options: [
        { label: i18n.t("editor:formButton.label_文字左侧_25"), value: "left" },
        { label: i18n.t("editor:formButton.label_文字右侧_26"), value: "right" },
      ], group: i18n.t("editor:formButton.group_样式_45"),
        hidden: (c) => !c.icon },
      { key: "iconGap", label: i18n.t("editor:formButton.label_图标间距_27"), type: "number", min: 0, max: 20, group: i18n.t("editor:formButton.group_样式_46"),
        help: i18n.t("editor:formButton.help_图标与文字之间的距离_像素_55"),
        hidden: (c) => !c.icon || !!c.iconOnly },
      { key: "iconOnly", label: i18n.t("editor:formButton.label_纯图标按钮_28"), type: "toggle", group: i18n.t("editor:formButton.group_内容_47"),
        help: i18n.t("editor:formButton.help_仅显示图标_隐藏按钮文字_56"),
        hidden: (c) => !c.icon },
      { key: "__action", label: i18n.t("editor:formButton.label_点击行为_29"), type: "button-action", group: i18n.t("editor:formButton.group_功能_48"),
        help: i18n.t("editor:formButton.help_配置按钮点击后触发的行为_跳转_打开_57") },
      { key: "disabled", label: i18n.t("editor:formButton.label_禁用_30"), type: "toggle", group: i18n.t("editor:formButton.group_状态_49") },
      // 「宽度撑满」打开时按钮铺满拖动框、形状由框决定 → 对齐与缩放无意义，面板如实隐藏，
      // 避免出现"改了没反应"的控件（这三条只在自然尺寸模式下暴露）
      { ...scaleFitField, hidden: (c) => c.fullWidth === true },
      { ...hAlignField, hidden: (c) => c.fullWidth === true },
      { ...vAlignField, hidden: (c) => c.fullWidth === true },
    ],
  });
}
