import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFieldsNoStatic } from "../dataSourceFields";
import { isLocalApiHiddenLocal, scaleFitField, hAlignField, vAlignField } from "./shared";

// ─── 标签 ───
export function registerFormLabel(): void {
  componentRegistry.register({
    type: "form-label",
    name: i18n.t("editor:formLabel.name_标签_45"),
    icon: "label",
    description: i18n.t("editor:formLabel.description_表单标签文字_43"),
    category: "ccat_form",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 32, height: 22 },
    minSize: { width: 20, height: 18 },
    defaultConfig: {
      text: i18n.t("editor:formLabel.text_标签_44"),
      suffix: "",
      required: false,
      textColor: "#333333",
      fontSize: 14,
      fontWeight: "normal",
      textDecoration: "none",
      lineHeight: 1.4375,
      letterSpacing: 0,
      align: "center",
      vAlign: "center",
      scaleFit: true,
      errorColor: "#f44336",
      bgColor: "",
      paddingX: 0,
      paddingY: 0,
      borderRadius: 0,
      opacity: 1,
      // 动态文案（认证 / 非认证同源）：与图片/音频/视频同一条取数骨架
      //
      // `authEnabled: false`：本组件默认「不注入 Token」（公开文案接口的常见形态）。
      // 注意它**不是**为绕开面板表达缺口而写的兜底 —— 现在本字段是真正的三态 select
      // （跟随站点全局 / 强制注入 / 不注入，见 data/authMode.ts），面板如实渲染这个 false；
      // 若哪天真要走「跟随全局」，把这里改成 null 即可，两端语义一致。
      dataSourceId: "",
      dataMode: "static",
      apiUrl: "",
      apiMethod: "GET",
      apiInterval: 0,
      apiDataPath: "",
      authEnabled: false,
      apiTextField: "",
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/FormLabelRenderer").then(m => ({ default: m.FormLabelRenderer }))),
    configSchema: [
      { key: "text", label: i18n.t("editor:formLabel.label_文字_1"), type: "text", group: i18n.t("editor:formLabel.group_内容_27"), placeholder: i18n.t("editor:formLabel.placeholder_留空则不显示文字_24"),
        help: i18n.t("editor:formLabel.help_接口模式下作为数据到达前的占位文案_46") },
      { key: "suffix", label: i18n.t("editor:formLabel.label_后缀文字_2"), type: "text", group: i18n.t("editor:formLabel.group_内容_28"), placeholder: i18n.t("editor:formLabel.placeholder_如_25"),
        help: i18n.t("editor:formLabel.help_排在必填星号之前_留空不显示_47") },
      { key: "required", label: i18n.t("editor:formLabel.label_必填标记_3"), type: "toggle", group: i18n.t("editor:formLabel.group_内容_29"), help: i18n.t("editor:formLabel.help_在文字后追加星号_48") },
      // ── 动态文案（与媒体组/表格组同一条取数骨架，支持认证与非认证两种接入） ──
      ...dataSourceSchemaFieldsNoStatic,
      { key: "apiTextField", label: i18n.t("editor:formLabel.label_文字取值字段_4"), type: "text", group: i18n.t("editor:formLabel.group_数据源_30"), hidden: isLocalApiHiddenLocal,
        placeholder: i18n.t("editor:formLabel.placeholder_如_data_name_26"), help: i18n.t("editor:formLabel.help_从接口响应中取该字段作为标签文字_留_49") },
      scaleFitField,
      // 标签是纯文字，"文字对齐"比通用的"水平对齐"更贴合（选项仍取自同一份受控枚举）
      { ...hAlignField, label: i18n.t("editor:formLabel.label_文字对齐_5"), help: i18n.t("editor:formLabel.help_文字_自然尺寸_在拖动框内的水平位置_50") },
      vAlignField,
      { key: "textColor", label: i18n.t("editor:formLabel.label_文字颜色_6"), type: "color", group: i18n.t("editor:formLabel.group_样式_31") },
      { key: "fontSize", label: i18n.t("editor:formLabel.label_字号_7"), type: "number", min: 10, max: 30, group: i18n.t("editor:formLabel.group_样式_32") },
      { key: "fontWeight", label: i18n.t("editor:formLabel.label_文字字重_8"), type: "select", group: i18n.t("editor:formLabel.group_样式_33"), options: [
        { label: i18n.t("editor:formLabel.label_常规_9"), value: "normal" },
        { label: i18n.t("editor:formLabel.label_中等_10"), value: "500" },
        { label: i18n.t("editor:formLabel.label_加粗_11"), value: "bold" },
      ] },
      { key: "lineHeight", label: i18n.t("editor:formLabel.label_行高_12"), type: "number", min: 1, max: 3, step: 0.05, group: i18n.t("editor:formLabel.group_样式_34"),
        help: i18n.t("editor:formLabel.help_倍数_默认_1_4375_对齐_MU_51") },
      { key: "letterSpacing", label: i18n.t("editor:formLabel.label_字间距_13"), type: "number", min: 0, max: 10, step: 0.5, group: i18n.t("editor:formLabel.group_样式_35"),
        help: i18n.t("editor:formLabel.help_单位_px_0_表示不调整间距_52") },
      { key: "textDecoration", label: i18n.t("editor:formLabel.label_文字装饰_14"), type: "select", group: i18n.t("editor:formLabel.group_样式_36"), options: [
        { label: i18n.t("editor:formLabel.label_无_15"), value: "none" },
        { label: i18n.t("editor:formLabel.label_下划线_16"), value: "underline" },
        { label: i18n.t("editor:formLabel.label_删除线_17"), value: "line-through" },
      ] },
      { key: "errorColor", label: i18n.t("editor:formLabel.label_必填星号色_18"), type: "color", group: i18n.t("editor:formLabel.group_样式_37"),
        hidden: (c) => c.required !== true, help: i18n.t("editor:formLabel.help_仅开启必填标记时生效_53") },
      // ── 外观：让标签能当「小节标题 / 胶囊标签」用（随内容一起等比缩放） ──
      { key: "bgColor", label: i18n.t("editor:formLabel.label_背景色_19"), type: "color", group: i18n.t("editor:formLabel.group_外观_38"), help: i18n.t("editor:formLabel.help_留空为透明_54") },
      { key: "paddingX", label: i18n.t("editor:formLabel.label_左右内边距_20"), type: "number", min: 0, max: 60, group: i18n.t("editor:formLabel.group_外观_39"),
        hidden: (c) => !c.bgColor, help: i18n.t("editor:formLabel.help_有底色时给出左右留白_0_表示不额外_55") },
      { key: "paddingY", label: i18n.t("editor:formLabel.label_上下内边距_21"), type: "number", min: 0, max: 60, group: i18n.t("editor:formLabel.group_外观_40"),
        hidden: (c) => !c.bgColor, help: i18n.t("editor:formLabel.help_有底色时给出上下留白_0_表示不额外_56") },
      { key: "borderRadius", label: i18n.t("editor:formLabel.label_圆角_22"), type: "number", min: 0, max: 4, group: i18n.t("editor:formLabel.group_外观_41"),
        hidden: (c) => !c.bgColor, help: i18n.t("editor:formLabel.help_档位_10_px_4_约为胶囊形_57") },
      { key: "opacity", label: i18n.t("editor:formLabel.label_不透明度_23"), type: "number", min: 0, max: 1, step: 0.05, group: i18n.t("editor:formLabel.group_外观_42"),
        help: i18n.t("editor:formLabel.help_0_完全透明_1_完全不透明_58") },
    ],
  });
}
