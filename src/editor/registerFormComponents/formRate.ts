import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { RATE_ICON_OPTIONS, RATE_SIZE_OPTIONS } from "../data/rateStyle";
import { hAlignField, scaleFitField, vAlignField, validationSchema } from "./shared";

// ─── 评分 ───
export function registerFormRate(): void {
  componentRegistry.register({
    type: "form-rate",
    name: i18n.t("editor:formRate.name_评分_52"),
    icon: "star_rate",
    description: i18n.t("editor:formRate.description_评分_51"),
    category: "ccat_form",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 220, height: 40 },
    minSize: { width: 120, height: 28 },
    defaultConfig: {
      fieldName: "",
      label: "",
      labelPlacement: "none",
      value: 3,
      max: 5,
      allowHalf: false,
      required: false,
      helperText: "",
      icon: "star",
      color: "#FF9800",
      inactiveColor: "rgba(148,163,184,0.45)",
      size: "medium",
      customSize: 0,
      gap: 4,
      // 「居中 + 随拖动框等比缩放」：与表单组其他成员同一套三层骨架（默认居中，见 STAGE_ALIGN_DEFAULT）
      scaleFit: true,
      align: "center",
      vAlign: "center",
      showText: false,
      fontSize: 13,
      textColor: "#94A3B8",
      bgColor: "",
      paddingX: 0,
      paddingY: 0,
      borderRadius: 0,
      opacity: 1,
      disabled: false,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/RateRenderer").then(m => ({ default: m.RateRenderer }))),
    configSchema: [
      { key: "fieldName", label: i18n.t("editor:formRate.label_字段名_1"), type: "text", group: i18n.t("editor:formRate.group_内容_28"), placeholder: i18n.t("editor:formRate.placeholder_如_score_留空用标签_27"), help: i18n.t("editor:formRate.help_提交到接口时的字段_key_53") },
      { key: "label", label: i18n.t("editor:formRate.label_标签_2"), type: "text", group: i18n.t("editor:formRate.group_内容_29"), help: i18n.t("editor:formRate.help_仅当_标签位置_不为_无_时显示_也_54") },
      // 标签位置不暴露 → `label` 永远不显示（默认 none 且面板改不动）← P2-6/P2-1
      { key: "labelPlacement", label: i18n.t("editor:formRate.label_标签位置_3"), type: "select", group: i18n.t("editor:formRate.group_内容_30"), options: [
        { label: i18n.t("editor:formRate.label_无_4"), value: "none" },
        { label: i18n.t("editor:formRate.label_悬浮框内_5"), value: "inside" },
        { label: i18n.t("editor:formRate.label_上方_6"), value: "top" },
      ] },
      { key: "value", label: i18n.t("editor:formRate.label_默认分值_7"), type: "number", min: 0, max: 10, group: i18n.t("editor:formRate.group_内容_31"),
        help: i18n.t("editor:formRate.help_0_未评分_必填校验视为未填_超过_55") },
      { key: "max", label: i18n.t("editor:formRate.label_最大星数_8"), type: "number", min: 1, max: 10, group: i18n.t("editor:formRate.group_内容_32") },
      { key: "allowHalf", label: i18n.t("editor:formRate.label_允许半星_9"), type: "toggle", group: i18n.t("editor:formRate.group_内容_33"),
        help: i18n.t("editor:formRate.help_开启后_鼠标点星的左半格取半星_方向_56") },
      // 选项与口袋表同源（RATE_ICON_OPTIONS / RATE_SIZE_OPTIONS），面板不再各写一份字面量
      { key: "icon", label: i18n.t("editor:formRate.label_图标_10"), type: "select", group: i18n.t("editor:formRate.group_内容_34"), options: RATE_ICON_OPTIONS },
      { key: "showText", label: i18n.t("editor:formRate.label_显示文字_11"), type: "toggle", group: i18n.t("editor:formRate.group_内容_35"),
        help: i18n.t("editor:formRate.help_开启后在星条右侧显示分值文案_如_满_57") },
      { key: "required", label: i18n.t("editor:formRate.label_必填_12"), type: "toggle", group: i18n.t("editor:formRate.group_内容_36"), help: i18n.t("editor:formRate.help_必填_语义为必须给出评分_0_分视_58") },
      { key: "helperText", label: i18n.t("editor:formRate.label_帮助文字_13"), type: "text", group: i18n.t("editor:formRate.group_内容_37"), help: i18n.t("editor:formRate.help_控件下方常驻说明文字_校验出错时让位_59") },
      ...validationSchema,
      { key: "color", label: i18n.t("editor:formRate.label_激活颜色_14"), type: "color", group: i18n.t("editor:formRate.group_样式_38") },
      { key: "inactiveColor", label: i18n.t("editor:formRate.label_未激活颜色_15"), type: "color", group: i18n.t("editor:formRate.group_样式_39") },
      { key: "size", label: i18n.t("editor:formRate.label_尺寸_16"), type: "select", group: i18n.t("editor:formRate.group_样式_40"), options: RATE_SIZE_OPTIONS },
      { key: "customSize", label: i18n.t("editor:formRate.label_自定义大小_17"), type: "number", min: 0, max: 60, group: i18n.t("editor:formRate.group_样式_41"), help: i18n.t("editor:formRate.help_0_表示按尺寸档位_60") },
      { key: "gap", label: i18n.t("editor:formRate.label_间距_18"), type: "number", min: 0, max: 20, group: i18n.t("editor:formRate.group_样式_42") },
      // 「显示文字」未开时文字根本不渲染，字号/颜色改不动画面 → 与 showText 联动显隐 ← P2-2
      { key: "fontSize", label: i18n.t("editor:formRate.label_文字字号_19"), type: "number", min: 10, max: 24, group: i18n.t("editor:formRate.group_样式_43"),
        hidden: (c) => !c.showText, help: i18n.t("editor:formRate.help_分值文案的字号_开启_显示文字_后生_61") },
      { key: "textColor", label: i18n.t("editor:formRate.label_文字颜色_20"), type: "color", group: i18n.t("editor:formRate.group_样式_44"),
        hidden: (c) => !c.showText, help: i18n.t("editor:formRate.help_分值文案的颜色_开启_显示文字_后生_62") },
      // ── 居中 + 随拖动框等比缩放（与表单组其他成员同一份面板片段，勿另写字面量） ──
      scaleFitField,
      { ...hAlignField, help: i18n.t("editor:formRate.help_星条_自然尺寸_在拖动框内的水平位置_63") },
      vAlignField,
      // ── 外观：整条星条的底衬（随内容一起等比缩放，挂缩放内层） ──
      { key: "bgColor", label: i18n.t("editor:formRate.label_背景色_21"), type: "color", group: i18n.t("editor:formRate.group_外观_45"), help: i18n.t("editor:formRate.help_留空为透明_64") },
      { key: "paddingX", label: i18n.t("editor:formRate.label_左右内边距_22"), type: "number", min: 0, max: 60, group: i18n.t("editor:formRate.group_外观_46"),
        hidden: (c) => !c.bgColor, help: i18n.t("editor:formRate.help_有底色时给出左右留白_0_表示不额外_65") },
      { key: "paddingY", label: i18n.t("editor:formRate.label_上下内边距_23"), type: "number", min: 0, max: 60, group: i18n.t("editor:formRate.group_外观_47"),
        hidden: (c) => !c.bgColor, help: i18n.t("editor:formRate.help_有底色时给出上下留白_0_表示不额外_66") },
      { key: "borderRadius", label: i18n.t("editor:formRate.label_圆角_24"), type: "number", min: 0, max: 4, group: i18n.t("editor:formRate.group_外观_48"),
        hidden: (c) => !c.bgColor, help: i18n.t("editor:formRate.help_档位_10_px_4_约为胶囊形_67") },
      { key: "opacity", label: i18n.t("editor:formRate.label_不透明度_25"), type: "number", min: 0, max: 1, step: 0.05, group: i18n.t("editor:formRate.group_外观_49"),
        help: i18n.t("editor:formRate.help_0_完全透明_1_完全不透明_只读态_68") },
      { key: "disabled", label: i18n.t("editor:formRate.label_只读_26"), type: "toggle", group: i18n.t("editor:formRate.group_状态_50") },
    ],
  });
}
