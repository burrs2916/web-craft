import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import {
  bindVisibilitySchemaFields,
} from "../dataSourceFields";

export function registerSkeleton(): void {
  componentRegistry.register({
    type: "skeleton",
    name: i18n.t("editor:skeleton.name_骨架屏_36"),
    icon: "view_agenda",
    description: i18n.t("editor:skeleton.description_内容加载占位_支持预设模板与自定义行_35"),
    category: "ccat_basic",
    version: "2.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 320, height: 200 },
    defaultConfig: {
      visibilityMode: "always",
      bindUrl: "",
      bindMethod: "GET",
      bindHeaders: "",
      bindBody: "",
      bindInterval: 0,
      bindAuthEnabled: null,
      hideOnError: false,
      preset: "custom",
      layout: "simple",
      rows: [],
      baseColor: "rgba(255,255,255,0.08)",
      highlightColor: "rgba(255,255,255,0.15)",
      animation: "wave",
      animationDuration: 1500,
      gap: 10,
      paddingX: 16,
      paddingY: 16,
      borderRadius: 4,
      bgColor: "transparent",
      avatarSize: 40,
      avatarGap: 12,
    },
    capabilities: { resizable: true, rotatable: false, draggable: true, connectable: true, embeddable: false },
    renderer: lazy(() => import("../renderers/SkeletonRenderer").then((m) => ({ default: m.SkeletonRenderer }))),
    events: [{ id: "click", name: i18n.t("editor:skeleton.name_点击_37") }],
    actions: [],
    configSchema: [
      ...bindVisibilitySchemaFields,
      // ── 骨架内容 ──
      { key: "preset", label: i18n.t("editor:skeleton.label_预设模板_1"), type: "text", group: i18n.t("editor:skeleton.group_内容_21"), help: i18n.t("editor:skeleton.help_如_card_custom_为手动配_38") },
      { key: "layout", label: i18n.t("editor:skeleton.label_布局_2"), type: "select", group: i18n.t("editor:skeleton.group_内容_22"),
        options: [
          { label: i18n.t("editor:skeleton.label_简洁_3"), value: "simple" },
          { label: i18n.t("editor:skeleton.label_卡片_4"), value: "card" },
        ],
      },
      { key: "rows", label: i18n.t("editor:skeleton.label_行配置_5"), type: "list-editor", group: i18n.t("editor:skeleton.group_内容_23"), itemLabelKey: "label", addItemLabel: i18n.t("editor:skeleton.addItemLabel_添加行_40"), maxItems: 12,
        itemFields: [{ key: "label", label: i18n.t("editor:skeleton.label_标签_6"), type: "text" }] },
      // ── 样式 ──
      { key: "baseColor", label: i18n.t("editor:skeleton.label_底色_7"), type: "color", group: i18n.t("editor:skeleton.group_样式_24") },
      { key: "highlightColor", label: i18n.t("editor:skeleton.label_高亮色_8"), type: "color", group: i18n.t("editor:skeleton.group_样式_25") },
      { key: "animation", label: i18n.t("editor:skeleton.label_动画_9"), type: "select", group: i18n.t("editor:skeleton.group_样式_26"),
        options: [
          { label: i18n.t("editor:skeleton.label_无_10"), value: "none" },
          { label: i18n.t("editor:skeleton.label_波浪_11"), value: "wave" },
          { label: i18n.t("editor:skeleton.label_闪烁_12"), value: "pulse" },
        ],
      },
      { key: "animationDuration", label: i18n.t("editor:skeleton.label_动画时长_ms_13"), type: "number", group: i18n.t("editor:skeleton.group_样式_27"), min: 200, defaultValue: 1500 },
      { key: "gap", label: i18n.t("editor:skeleton.label_间距_px_14"), type: "number", group: i18n.t("editor:skeleton.group_样式_28"), min: 0, defaultValue: 10 },
      { key: "paddingX", label: i18n.t("editor:skeleton.label_内边距X_15"), type: "number", group: i18n.t("editor:skeleton.group_样式_29"), min: 0, defaultValue: 16 },
      { key: "paddingY", label: i18n.t("editor:skeleton.label_内边距Y_16"), type: "number", group: i18n.t("editor:skeleton.group_样式_30"), min: 0, defaultValue: 16 },
      { key: "borderRadius", label: i18n.t("editor:skeleton.label_圆角_px_17"), type: "number", group: i18n.t("editor:skeleton.group_样式_31"), min: 0, defaultValue: 4 },
      { key: "bgColor", label: i18n.t("editor:skeleton.label_背景色_18"), type: "color", group: i18n.t("editor:skeleton.group_样式_32"), defaultValue: "transparent" },
      { key: "avatarSize", label: i18n.t("editor:skeleton.label_头像尺寸_19"), type: "number", group: i18n.t("editor:skeleton.group_样式_33"), min: 0, defaultValue: 40, help: i18n.t("editor:skeleton.help_布局含头像时生效_39") },
      { key: "avatarGap", label: i18n.t("editor:skeleton.label_头像间距_20"), type: "number", group: i18n.t("editor:skeleton.group_样式_34"), min: 0, defaultValue: 12 },
    ],
  });
}
