import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import {
  bindVisibilitySchemaFields,
} from "../dataSourceFields";

export function registerSpin(): void {
  componentRegistry.register({
    type: "spin",
    name: i18n.t("editor:spin.name_加载动画_37"),
    icon: "progress_activity",
    description: i18n.t("editor:spin.description_加载中动画_支持圆环_点阵_条形变体_36"),
    category: "ccat_basic",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 80, height: 80 },
    defaultConfig: {
      visibilityMode: "always",
      bindUrl: "",
      bindMethod: "GET",
      bindHeaders: "",
      bindBody: "",
      bindInterval: 0,
      bindAuthEnabled: null,
      hideOnError: false,
      variant: "circle",
      size: "medium",
      customSize: 0,
      color: "#2196F3",
      speed: 1,
      strokeWidth: 3,
      gradientEnabled: false,
      gradientFrom: "#0D9488",
      gradientTo: "#0EA5E9",
      tip: "",
      tipPosition: "bottom",
      tipFontSize: 13,
      tipColor: "rgba(255,255,255,0.5)",
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/SpinRenderer").then((m) => ({ default: m.SpinRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:spin.name_点击_38") }],
    actions: [],
    configSchema: [
      ...bindVisibilitySchemaFields,
      // ── 内容 ──
      { key: "variant", label: i18n.t("editor:spin.label_变体_1"), type: "select", group: i18n.t("editor:spin.group_内容_23"),
        options: [
          { label: i18n.t("editor:spin.label_圆环_2"), value: "circle" },
          { label: i18n.t("editor:spin.label_点阵_3"), value: "dots" },
          { label: i18n.t("editor:spin.label_条形_4"), value: "bars" },
        ],
      },
      { key: "tip", label: i18n.t("editor:spin.label_提示文字_5"), type: "text", group: i18n.t("editor:spin.group_内容_24"), placeholder: i18n.t("editor:spin.placeholder_加载中_22") },
      { key: "tipPosition", label: i18n.t("editor:spin.label_文字位置_6"), type: "select", group: i18n.t("editor:spin.group_内容_25"),
        options: [
          { label: i18n.t("editor:spin.label_下方_7"), value: "bottom" },
          { label: i18n.t("editor:spin.label_右侧_8"), value: "right" },
        ],
        hidden: (c) => !c.tip },
      { key: "tipFontSize", label: i18n.t("editor:spin.label_文字字号_9"), type: "number", group: i18n.t("editor:spin.group_内容_26"), min: 8, defaultValue: 13, hidden: (c) => !c.tip },
      { key: "tipColor", label: i18n.t("editor:spin.label_文字颜色_10"), type: "color", group: i18n.t("editor:spin.group_内容_27"), hidden: (c) => !c.tip },
      // ── 样式 ──
      { key: "size", label: i18n.t("editor:spin.label_尺寸_11"), type: "select", group: i18n.t("editor:spin.group_样式_28"),
        options: [
          { label: i18n.t("editor:spin.label_小_12"), value: "small" },
          { label: i18n.t("editor:spin.label_中_13"), value: "medium" },
          { label: i18n.t("editor:spin.label_大_14"), value: "large" },
        ],
      },
      { key: "customSize", label: i18n.t("editor:spin.label_自定义尺寸_px_15"), type: "number", group: i18n.t("editor:spin.group_样式_29"), min: 0, help: i18n.t("editor:spin.help_0_跟随尺寸档位_39") },
      { key: "color", label: i18n.t("editor:spin.label_颜色_16"), type: "color", group: i18n.t("editor:spin.group_样式_30"), defaultValue: "#2196F3" },
      { key: "speed", label: i18n.t("editor:spin.label_速度_秒_圈_17"), type: "number", group: i18n.t("editor:spin.group_样式_31"), min: 0.2, step: 0.1, defaultValue: 1 },
      { key: "strokeWidth", label: i18n.t("editor:spin.label_描边宽_px_18"), type: "number", group: i18n.t("editor:spin.group_样式_32"), min: 1, defaultValue: 3, hidden: (c) => c.variant !== "circle" },
      { key: "gradientEnabled", label: i18n.t("editor:spin.label_渐变_19"), type: "toggle", group: i18n.t("editor:spin.group_样式_33"), hidden: (c) => c.variant !== "circle" },
      { key: "gradientFrom", label: i18n.t("editor:spin.label_渐变起点色_20"), type: "color", group: i18n.t("editor:spin.group_样式_34"), hidden: (c) => c.variant !== "circle" || c.gradientEnabled !== true },
      { key: "gradientTo", label: i18n.t("editor:spin.label_渐变终点色_21"), type: "color", group: i18n.t("editor:spin.group_样式_35"), hidden: (c) => c.variant !== "circle" || c.gradientEnabled !== true },
    ],
  });
}
