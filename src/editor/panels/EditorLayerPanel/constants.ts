/** 图层面板使用的常量：图层色板与混合模式选项。 */
import i18n from "../../../core/i18n";

export const LAYER_COLORS = [
  "#2196F3", "#4CAF50", "#FF9800", "#9C27B0",
  "#F44336", "#00BCD4", "#E91E63", "#8BC34A",
];

export const BLEND_MODES = [
  { label: i18n.t("editor:blendModes.normal"), value: "normal" },
  { label: i18n.t("editor:blendModes.multiply"), value: "multiply" },
  { label: i18n.t("editor:blendModes.screen"), value: "screen" },
  { label: i18n.t("editor:blendModes.overlay"), value: "overlay" },
  { label: i18n.t("editor:blendModes.darken"), value: "darken" },
  { label: i18n.t("editor:blendModes.lighten"), value: "lighten" },
  { label: i18n.t("editor:blendModes.color-dodge"), value: "color-dodge" },
  { label: i18n.t("editor:blendModes.color-burn"), value: "color-burn" },
  { label: i18n.t("editor:blendModes.hard-light"), value: "hard-light" },
  { label: i18n.t("editor:blendModes.soft-light"), value: "soft-light" },
  { label: i18n.t("editor:blendModes.difference"), value: "difference" },
  { label: i18n.t("editor:blendModes.exclusion"), value: "exclusion" },
];