import i18n from "../../core/i18n";
import type { ConfigField } from "../../types/editor";
import { TOGGLE_FONT_WEIGHT_DEFAULT, TOGGLE_FONT_WEIGHT_OPTIONS, TOGGLE_RADIUS_DEFAULT } from "../data/toggleStyle";

/** 接口字段显隐：未绑定全局源且处于 API 模式才暴露（与 isLocalApiHidden 同源语义） */
export const isLocalApiHiddenLocal = (c: Record<string, unknown>) =>
  Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api";

/** 可校验表单控件的共享校验配置片段（必填独立，这里是额外校验规则） */
export const validationSchema: ConfigField[] = [
  { key: "validateType", label: i18n.t("editor:shared.label_额外校验_1"), type: "select", group: i18n.t("editor:shared.group_校验_38"), options: [
    { label: i18n.t("editor:shared.label_无_2"), value: "none" },
    { label: i18n.t("editor:shared.label_邮箱_3"), value: "email" },
    { label: i18n.t("editor:shared.label_手机号_4"), value: "phone" },
    { label: i18n.t("editor:shared.label_数字_5"), value: "number" },
    { label: i18n.t("editor:shared.label_自定义正则_6"), value: "regex" },
  ], help: i18n.t("editor:shared.help_在必填之外附加格式校验_提交时统一拦_58") },
  { key: "validateMin", label: i18n.t("editor:shared.label_数值下限_7"), type: "number", group: i18n.t("editor:shared.group_校验_39"), placeholder: i18n.t("editor:shared.placeholder_如_0_32"),
    help: i18n.t("editor:shared.help_数字类型的取值下限_含等值_留空不限_59"), hidden: (c) => (c.validateType ?? "none") !== "number" },
  { key: "validateMax", label: i18n.t("editor:shared.label_数值上限_8"), type: "number", group: i18n.t("editor:shared.group_校验_40"), placeholder: i18n.t("editor:shared.placeholder_如_100_33"),
    help: i18n.t("editor:shared.help_数字类型的取值上限_含等值_留空不限_60"), hidden: (c) => (c.validateType ?? "none") !== "number" },
  { key: "validateRegex", label: i18n.t("editor:shared.label_正则表达式_9"), type: "text", group: i18n.t("editor:shared.group_校验_41"), hidden: (c) => (c.validateType ?? "none") !== "regex", placeholder: i18n.t("editor:shared.placeholder_如_a_z_3_34") },
  { key: "validateMessage", label: i18n.t("editor:shared.label_错误提示_10"), type: "text", group: i18n.t("editor:shared.group_校验_42"), placeholder: i18n.t("editor:shared.placeholder_留空使用默认提示_35"), help: i18n.t("editor:shared.help_优先级高于规则默认文案_61") },
  { key: "errorColor", label: i18n.t("editor:shared.label_错误颜色_11"), type: "color", group: i18n.t("editor:shared.group_校验_43"),
    help: i18n.t("editor:shared.help_校验失败时边框与提示文字的颜色_默认_62") },
];

/**
 * 选项型/开关型控件的校验片段（复选框、单选组共用）：这类控件取值只能是固定枚举
 * （复选框为 勾选/未勾选，单选组为预设的选项提交值），邮箱/手机号/数字/正则等格式类规则
 * 对枚举值毫无意义且极易配出"必然失败"的表单，故从共享 validationSchema 中只取
 * 「错误提示」与「错误颜色」，保持校验文案/配色的单一来源。
 */
export const choiceValidationSchema: ConfigField[] = validationSchema.filter(
  (f) => f.key === "validateMessage" || f.key === "errorColor",
);

// 基础开关（switch）合并表单能力后共用同一校验片段，禁止第二份实现

/**
 * 「居中 + 随拖动框等比缩放」的共享面板片段（本仓库全组件族的横切能力）。
 *
 * 拆成三个独立字段而不是一个数组：`align` 在部分组件里本来就有（沿用既有 key，
 * 不能出现两个同 key 的字段），按组件挑选组合即可，字面量仍只此一份。
 * 取值口径与 `editor/data/scaleFit.ts`（scaleStageCss / fitFactor）严格对应：
 * align → justifyContent，vAlign → alignItems，scaleFit → 是否挂缩放系数。
 */
export const scaleFitField: ConfigField = {
  key: "scaleFit",
  label: i18n.t("editor:shared.label_随拖动框等比缩放_12"),
  type: "toggle",
  group: i18n.t("editor:shared.group_布局_44"),
  help: i18n.t("editor:shared.help_开_内容按设计基准等比放大_缩小并居_63")
    + i18n.t("editor:shared.s_1"),
};

/**
 * 字段型控件的「文字随框缩放」开关 —— 与上面的 transform 缩放是两种机制：
 * 字段层铺满拖动框、边框环随框走（几何已自动「随框」），缺的是**排版密度**——
 * 框放大后字号不动，4K 大屏上「框大字小」。开启后字号（含派生的图标宽、行高）
 * 按「框相对注册表 defaultSize 的倍率」编译期等比缩放；不碰几何、默认关（零回归）。
 */
export const fieldScaleFitField: ConfigField = {
  key: "scaleFit",
  label: i18n.t("editor:shared.label_文字随框缩放_13"),
  type: "toggle",
  group: i18n.t("editor:shared.group_布局_45"),
  help: i18n.t("editor:shared.help_开_字号随拖动框相对默认尺寸的倍率等_64")
    + i18n.t("editor:shared.s_2"),
};

export const hAlignField: ConfigField = {
  key: "align",
  label: i18n.t("editor:shared.label_水平对齐_14"),
  type: "select",
  group: i18n.t("editor:shared.group_布局_46"),
  options: [
    { label: i18n.t("editor:shared.label_左对齐_15"), value: "left" },
    { label: i18n.t("editor:shared.label_居中_16"), value: "center" },
    { label: i18n.t("editor:shared.label_右对齐_17"), value: "right" },
  ],
  help: i18n.t("editor:shared.help_内容_自然尺寸_在拖动框内的水平位置_65"),
};

export const vAlignField: ConfigField = {
  key: "vAlign",
  label: i18n.t("editor:shared.label_垂直对齐_18"),
  type: "select",
  group: i18n.t("editor:shared.group_布局_47"),
  options: [
    { label: i18n.t("editor:shared.label_顶部_19"), value: "top" },
    { label: i18n.t("editor:shared.label_居中_20"), value: "center" },
    { label: i18n.t("editor:shared.label_底部_21"), value: "bottom" },
  ],
  help: i18n.t("editor:shared.help_内容_自然尺寸_在拖动框内的垂直位置_66"),
};

/** 选项型控件的接口字段映射（与 form-select 同一套语义） */
export const choiceApiMappingFields: ConfigField[] = [
  { key: "apiValueField", label: i18n.t("editor:shared.label_选项值字段_22"), type: "text", group: i18n.t("editor:shared.group_数据源_48"), hidden: isLocalApiHiddenLocal,
    placeholder: i18n.t("editor:shared.placeholder_如_id_36"), help: i18n.t("editor:shared.help_接口返回对象的取值字段作为提交值_留_67") },
  { key: "apiLabelField", label: i18n.t("editor:shared.label_选项显示字段_23"), type: "text", group: i18n.t("editor:shared.group_数据源_49"), hidden: isLocalApiHiddenLocal,
    placeholder: i18n.t("editor:shared.placeholder_如_name_37"), help: i18n.t("editor:shared.help_接口返回对象的显示字段作为选项文字_68") },
];

/**
 * 开关 / 复选框共用的「外观层 + 标签排版」字段组。
 *
 * 外观层（底色/边框/圆角/内边距/不透明度）刻意挂在**缩放内层**，才能随拖动框一起等比缩放；
 * 取值口径唯一来源 `editor/data/toggleStyle.ts`（编辑区渲染器与发布端 codegen 同源），
 * 此处只负责把口径里的默认值与选项搬进面板 —— 面板里不得再写第二份默认值。
 */
export const toggleAppearanceSchemaFields: ConfigField[] = [
  { key: "bgColor", label: i18n.t("editor:shared.label_底色_24"), type: "color", group: i18n.t("editor:shared.group_外观_50"),
    help: i18n.t("editor:shared.help_留空为透明_底色挂在缩放内层_会随拖_69") },
  { key: "borderColor", label: i18n.t("editor:shared.label_边框色_25"), type: "color", group: i18n.t("editor:shared.group_外观_51"),
    help: i18n.t("editor:shared.help_留空无边框_配合下方圆角使用_70") },
  { key: "borderWidth", label: i18n.t("editor:shared.label_边框粗细_26"), type: "number", min: 0, max: 12, group: i18n.t("editor:shared.group_外观_52"),
    hidden: (c) => !c.borderColor },
  { key: "borderRadius", label: i18n.t("editor:shared.label_圆角_27"), type: "number", min: 0, max: 24, group: i18n.t("editor:shared.group_外观_53"),
    defaultValue: TOGGLE_RADIUS_DEFAULT,
    help: i18n.t("editor:shared.help_面板值_10_实际像素_与表单组其它_71") },
  { key: "paddingX", label: i18n.t("editor:shared.label_左右内边距_28"), type: "number", min: 0, max: 80, group: i18n.t("editor:shared.group_外观_54") },
  { key: "paddingY", label: i18n.t("editor:shared.label_上下内边距_29"), type: "number", min: 0, max: 80, group: i18n.t("editor:shared.group_外观_55") },
  { key: "opacity", label: i18n.t("editor:shared.label_不透明度_30"), type: "slider", min: 0, max: 1, step: 0.05, group: i18n.t("editor:shared.group_外观_56"),
    defaultValue: 1 },
  { key: "fontWeight", label: i18n.t("editor:shared.label_标签字重_31"), type: "select", group: i18n.t("editor:shared.group_样式_57"),
    options: TOGGLE_FONT_WEIGHT_OPTIONS.map((o) => ({ label: o.label, value: o.value })),
    defaultValue: TOGGLE_FONT_WEIGHT_DEFAULT },
];
