import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFieldsNoStatic } from "../dataSourceFields";
import type { ConfigField } from "../../types/editor";

// ─── 步骤条（水平/垂直）───
// 方向由组件类型锁定，不再暴露 direction 切换，避免用户混淆。
// 两个类型共用同一渲染器 StepsRenderer 与 codegen steps，仅 direction / 尺寸默认值不同。
const buildStepsConfigSchema = (): ConfigField[] => [
  // —— 数据 ——
  { key: "steps", label: i18n.t("editor:steps.label_步骤数据_1"), type: "list-editor", group: i18n.t("editor:steps.group_数据源_23"),
    itemLabelKey: "title",
    addItemLabel: i18n.t("editor:steps.addItemLabel_添加步骤_54"),
    hidden: (c) => (c.dataMode ?? "static") === "api",
    help: i18n.t("editor:steps.help_逐条添加步骤_填写标题和描述即可_切_50"),
    itemFields: [
      { key: "title", label: i18n.t("editor:steps.label_标题_2"), type: "text" },
      { key: "description", label: i18n.t("editor:steps.label_描述_3"), type: "text" },
    ] },
  { key: "current", label: i18n.t("editor:steps.label_当前步骤_4"), type: "number", min: 0, max: 50, group: i18n.t("editor:steps.group_数据源_24"),
    help: i18n.t("editor:steps.help_0_表示第一步正在进行_从_0_开始_51") },
  // —— 数据源（条目型专用字段组：静态=内容项，接口=API 响应驱动）——
  ...dataSourceSchemaFieldsNoStatic,
  // —— 布局 ——
  { key: "variant", label: i18n.t("editor:steps.label_样式_5"), type: "select", group: i18n.t("editor:steps.group_布局_25"),
    options: [
      { label: i18n.t("editor:steps.label_圆点_6"), value: "dot" },
      { label: i18n.t("editor:steps.label_数字_7"), value: "number" },
      { label: i18n.t("editor:steps.label_方形_8"), value: "square" },
    ] },
  { key: "showDescription", label: i18n.t("editor:steps.label_显示描述_9"), type: "toggle", group: i18n.t("editor:steps.group_布局_26") },
  { key: "showLastConnector", label: i18n.t("editor:steps.label_末尾连接线_10"), type: "toggle", group: i18n.t("editor:steps.group_布局_27"),
    help: i18n.t("editor:steps.help_在最后一步之后继续绘制连接线_形成闭_52") },
  { key: "stepSize", label: i18n.t("editor:steps.label_步骤点大小_11"), type: "number", min: 16, max: 56, group: i18n.t("editor:steps.group_布局_28") },
  { key: "gap", label: i18n.t("editor:steps.label_步骤间距_12"), type: "number", min: 0, max: 40, group: i18n.t("editor:steps.group_布局_29"),
    help: i18n.t("editor:steps.help_相邻步骤之间的距离_垂直模式下同时保_53") },
  // —— 颜色 ——
  { key: "activeColor", label: i18n.t("editor:steps.label_进行中颜色_13"), type: "color", group: i18n.t("editor:steps.group_颜色_30") },
  { key: "completedColor", label: i18n.t("editor:steps.label_已完成颜色_14"), type: "color", group: i18n.t("editor:steps.group_颜色_31") },
  { key: "pendingColor", label: i18n.t("editor:steps.label_未开始颜色_15"), type: "color", group: i18n.t("editor:steps.group_颜色_32") },
  { key: "activeBgColor", label: i18n.t("editor:steps.label_进行中背景_16"), type: "color", group: i18n.t("editor:steps.group_颜色_33") },
  { key: "completedBgColor", label: i18n.t("editor:steps.label_已完成背景_17"), type: "color", group: i18n.t("editor:steps.group_颜色_34") },
  { key: "connectorColor", label: i18n.t("editor:steps.label_连接线颜色_18"), type: "color", group: i18n.t("editor:steps.group_颜色_35") },
  // —— 文字 ——
  { key: "titleColor", label: i18n.t("editor:steps.label_标题颜色_19"), type: "color", group: i18n.t("editor:steps.group_文字_36") },
  { key: "titleFontSize", label: i18n.t("editor:steps.label_标题字号_20"), type: "number", min: 10, max: 24, group: i18n.t("editor:steps.group_文字_37") },
  { key: "descColor", label: i18n.t("editor:steps.label_描述颜色_21"), type: "color", group: i18n.t("editor:steps.group_文字_38") },
  { key: "descFontSize", label: i18n.t("editor:steps.label_描述字号_22"), type: "number", min: 10, max: 20, group: i18n.t("editor:steps.group_文字_39") },
];

const STEPS_DEFAULT_CONFIG = {
  steps: [
    { title: i18n.t("editor:steps.title_步骤一_40"), description: i18n.t("editor:steps.description_填写信息_43") },
    { title: i18n.t("editor:steps.title_步骤二_41"), description: i18n.t("editor:steps.description_确认信息_44") },
    { title: i18n.t("editor:steps.title_步骤三_42"), description: i18n.t("editor:steps.description_完成提交_45") },
  ],
  current: 1,
  variant: "dot",
  showDescription: true,
  showLastConnector: false,
  gap: 0,
  activeColor: "#FF9800",
  completedColor: "#4CAF50",
  pendingColor: "rgba(255,255,255,0.25)",
  activeBgColor: "rgba(255,152,0,0.15)",
  completedBgColor: "rgba(76,175,80,0.15)",
  connectorColor: "rgba(255,255,255,0.15)",
  titleColor: "rgba(255,255,255,0.85)",
  titleFontSize: 14,
  descColor: "rgba(255,255,255,0.45)",
  descFontSize: 12,
  stepSize: 28,
} as const;

export function registerSteps(): void {
  // ─── 水平步骤条 ───
  componentRegistry.register({
    type: "steps",
    name: i18n.t("editor:steps.name_水平步骤条_48"),
    icon: "view_timeline",
    description: i18n.t("editor:steps.description_水平流程步骤指示器_支持圆点_数字_46"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 480, height: 120 },
    minSize: { width: 200, height: 50 },
    defaultConfig: { ...STEPS_DEFAULT_CONFIG, direction: "horizontal" },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/StepsRenderer").then(m => ({ default: m.StepsRenderer }))),
    configSchema: buildStepsConfigSchema(),
  });
}

export function registerStepsVertical(): void {
  // ─── 垂直步骤条 ───
  componentRegistry.register({
    type: "steps-vertical",
    name: i18n.t("editor:steps.name_垂直步骤条_49"),
    icon: "vertical_align_center",
    description: i18n.t("editor:steps.description_垂直流程步骤指示器_支持圆点_数字_47"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 260, height: 340 },
    minSize: { width: 120, height: 180 },
    defaultConfig: { ...STEPS_DEFAULT_CONFIG, direction: "vertical", gap: 8 },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/StepsRenderer").then(m => ({ default: m.StepsRenderer }))),
    configSchema: buildStepsConfigSchema(),
  });
}
