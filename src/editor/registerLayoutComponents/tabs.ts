import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";

export function registerTabs(): void {
  // ─── Tabs 标签页 ───
  componentRegistry.register({
    type: "tabs",
    name: i18n.t("editor:tabs.name_标签页_51"),
    icon: "tab",
    description: i18n.t("editor:tabs.description_标签页组件_支持多标签切换内容_4种_50"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 480, height: 320 },
    minSize: { width: 120, height: 80 },
    defaultConfig: {
      // 标签（JSON 字符串，TabItem[] 序列化）
      tabs: '[{"id":"tab-0","label":"标签 1"},{"id":"tab-1","label":"标签 2"},{"id":"tab-2","label":"标签 3"}]',
      activeTabId: "tab-0",
      // 位置 & 形态
      tabPosition: "top",
      variant: "underline",
      tabSize: "medium",
      tabGap: 4,
      // 标签颜色
      tabBg: "transparent",
      tabColor: "rgba(255,255,255,0.7)",
      activeTabBg: "rgba(255,255,255,0.08)",
      activeTabColor: "#ffffff",
      indicatorColor: "#FF9800",
      indicatorWidth: 2,
      // 内容区
      contentBgEnabled: true,
      contentBg: "rgba(255,255,255,0.02)",
      contentBorderEnabled: true,
      contentBorderColor: "rgba(255,255,255,0.1)",
      contentBorderWidth: 1,
      contentPaddingX: 16,
      contentPaddingY: 16,
      contentRadius: 8,
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: true,
    },
    renderer: lazy(() => import("../renderers/TabsRenderer").then(m => ({ default: m.TabsRenderer }))),
    configSchema: [
      // —— 标签 ——
      { key: "tabs", label: i18n.t("editor:tabs.label_标签列表_1"), type: "tab-editor", group: i18n.t("editor:tabs.group_标签_31") },
      // —— 形态 ——
      { key: "tabPosition", label: i18n.t("editor:tabs.label_标签位置_2"), type: "select", options: [
        { label: i18n.t("editor:tabs.label_顶部_3"), value: "top" },
        { label: i18n.t("editor:tabs.label_底部_4"), value: "bottom" },
        { label: i18n.t("editor:tabs.label_左侧_5"), value: "left" },
        { label: i18n.t("editor:tabs.label_右侧_6"), value: "right" },
      ], group: i18n.t("editor:tabs.group_形态_32") },
      { key: "variant", label: i18n.t("editor:tabs.label_标签样式_7"), type: "select", options: [
        { label: i18n.t("editor:tabs.label_下划线_8"), value: "underline" },
        { label: i18n.t("editor:tabs.label_胶囊_9"), value: "pill" },
        { label: i18n.t("editor:tabs.label_卡片_10"), value: "card" },
        { label: i18n.t("editor:tabs.label_分段_11"), value: "segmented" },
      ], group: i18n.t("editor:tabs.group_形态_33") },
      { key: "tabSize", label: i18n.t("editor:tabs.label_标签尺寸_12"), type: "select", options: [
        { label: i18n.t("editor:tabs.label_小_13"), value: "small" },
        { label: i18n.t("editor:tabs.label_中_14"), value: "medium" },
        { label: i18n.t("editor:tabs.label_大_15"), value: "large" },
      ], group: i18n.t("editor:tabs.group_形态_34") },
      { key: "tabGap", label: i18n.t("editor:tabs.label_标签间距_16"), type: "number", min: 0, max: 20, group: i18n.t("editor:tabs.group_形态_35") },
      // —— 标签颜色 ——
      { key: "tabColor", label: i18n.t("editor:tabs.label_标签文字色_17"), type: "color", group: i18n.t("editor:tabs.group_标签颜色_36") },
      { key: "activeTabColor", label: i18n.t("editor:tabs.label_激活文字色_18"), type: "color", group: i18n.t("editor:tabs.group_标签颜色_37") },
      { key: "tabBg", label: i18n.t("editor:tabs.label_标签背景色_19"), type: "color", group: i18n.t("editor:tabs.group_标签颜色_38") },
      { key: "activeTabBg", label: i18n.t("editor:tabs.label_激活背景色_20"), type: "color", group: i18n.t("editor:tabs.group_标签颜色_39"),
        hidden: (c) => c.variant === "underline" },
      { key: "indicatorColor", label: i18n.t("editor:tabs.label_指示线_填充色_21"), type: "color", group: i18n.t("editor:tabs.group_标签颜色_40") },
      { key: "indicatorWidth", label: i18n.t("editor:tabs.label_指示线粗细_22"), type: "number", min: 1, max: 10, group: i18n.t("editor:tabs.group_标签颜色_41"),
        hidden: (c) => c.variant !== "underline" },
      // —— 内容区 ——
      { key: "contentBgEnabled", label: i18n.t("editor:tabs.label_内容背景_23"), type: "toggle", group: i18n.t("editor:tabs.group_内容区_42") },
      { key: "contentBg", label: i18n.t("editor:tabs.label_背景色_24"), type: "color", group: i18n.t("editor:tabs.group_内容区_43"), hidden: (c) => !c.contentBgEnabled },
      { key: "contentBorderEnabled", label: i18n.t("editor:tabs.label_内容边框_25"), type: "toggle", group: i18n.t("editor:tabs.group_内容区_44") },
      { key: "contentBorderColor", label: i18n.t("editor:tabs.label_边框颜色_26"), type: "color", group: i18n.t("editor:tabs.group_内容区_45"), hidden: (c) => !c.contentBorderEnabled },
      { key: "contentBorderWidth", label: i18n.t("editor:tabs.label_边框宽度_27"), type: "number", min: 0, max: 10, group: i18n.t("editor:tabs.group_内容区_46"), hidden: (c) => !c.contentBorderEnabled },
      { key: "contentPaddingX", label: i18n.t("editor:tabs.label_水平内边距_28"), type: "number", min: 0, max: 200, group: i18n.t("editor:tabs.group_内容区_47") },
      { key: "contentPaddingY", label: i18n.t("editor:tabs.label_垂直内边距_29"), type: "number", min: 0, max: 200, group: i18n.t("editor:tabs.group_内容区_48") },
      { key: "contentRadius", label: i18n.t("editor:tabs.label_圆角_30"), type: "number", min: 0, max: 50, group: i18n.t("editor:tabs.group_内容区_49") },
    ],
  });
}
