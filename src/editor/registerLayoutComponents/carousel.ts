import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { dataSourceSchemaFieldsNoStatic } from "../dataSourceFields";

export function registerCarousel(): void {
  // ─── 轮播 ───
  componentRegistry.register({
    type: "carousel",
    name: i18n.t("editor:carousel.name_轮播_47"),
    icon: "view_carousel",
    description: i18n.t("editor:carousel.description_幻灯片轮播组件_支持自动播放_左右箭_43"),
    category: "ccat_layout",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 600, height: 320 },
    minSize: { width: 280, height: 160 },
    defaultConfig: {
      slides: [
        { title: i18n.t("editor:carousel.title_轮播一_40"), description: i18n.t("editor:carousel.description_这是第一张幻灯片的内容描述_44"), imageUrl: "", bgColor: "rgba(255,152,0,0.15)", icon: "auto_awesome" },
        { title: i18n.t("editor:carousel.title_轮播二_41"), description: i18n.t("editor:carousel.description_这是第二张幻灯片的内容描述_45"), imageUrl: "", bgColor: "rgba(33,150,243,0.15)", icon: "speed" },
        { title: i18n.t("editor:carousel.title_轮播三_42"), description: i18n.t("editor:carousel.description_这是第三张幻灯片的内容描述_46"), imageUrl: "", bgColor: "rgba(76,175,80,0.15)", icon: "whatshot" },
      ],
      autoplay: true,
      interval: 4000,
      showArrows: true,
      showDots: true,
      transition: "slide",
      arrowColor: "rgba(255,255,255,0.8)",
      dotColor: "rgba(255,255,255,0.3)",
      dotActiveColor: "#ffffff",
      titleColor: "#ffffff",
      titleFontSize: 22,
      descColor: "rgba(255,255,255,0.7)",
      descFontSize: 14,
      borderRadius: 8,
      objectFit: "cover",
    },
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    renderer: lazy(() => import("../renderers/CarouselRenderer").then(m => ({ default: m.CarouselRenderer }))),
    configSchema: [
      // —— 数据 ——
      { key: "slides", label: i18n.t("editor:carousel.label_幻灯片数据_1"), type: "list-editor", group: i18n.t("editor:carousel.group_数据源_25"),
        itemLabelKey: "title",
        addItemLabel: i18n.t("editor:carousel.addItemLabel_添加幻灯片_49"),
        hidden: (c) => (c.dataMode ?? "static") === "api",
        help: i18n.t("editor:carousel.help_逐条添加幻灯片_填写标题_描述_图片_48"),
        itemFields: [
          { key: "title", label: i18n.t("editor:carousel.label_标题_2"), type: "text" },
          { key: "description", label: i18n.t("editor:carousel.label_描述_3"), type: "textarea" },
          { key: "imageUrl", label: i18n.t("editor:carousel.label_图片地址_4"), type: "text" },
          { key: "bgColor", label: i18n.t("editor:carousel.label_背景色_5"), type: "color" },
          { key: "icon", label: i18n.t("editor:carousel.label_图标_6"), type: "icon-picker" },
        ] },
      // —— 数据源（条目型专用字段组：静态=内容项，接口=API 响应驱动）——
      ...dataSourceSchemaFieldsNoStatic,
      // —— 行为 ——
      { key: "autoplay", label: i18n.t("editor:carousel.label_自动播放_7"), type: "toggle", group: i18n.t("editor:carousel.group_行为_26") },
      { key: "interval", label: i18n.t("editor:carousel.label_切换间隔_ms_8"), type: "number", min: 1000, max: 10000, step: 500, group: i18n.t("editor:carousel.group_行为_27"), hidden: (c) => !c.autoplay },
      { key: "showArrows", label: i18n.t("editor:carousel.label_显示箭头_9"), type: "toggle", group: i18n.t("editor:carousel.group_行为_28") },
      { key: "showDots", label: i18n.t("editor:carousel.label_显示指示点_10"), type: "toggle", group: i18n.t("editor:carousel.group_行为_29") },
      { key: "transition", label: i18n.t("editor:carousel.label_切换动画_11"), type: "select", group: i18n.t("editor:carousel.group_行为_30"),
        options: [
          { label: i18n.t("editor:carousel.label_滑动_12"), value: "slide" },
          { label: i18n.t("editor:carousel.label_淡入淡出_13"), value: "fade" },
        ] },
      // —— 颜色 ——
      { key: "arrowColor", label: i18n.t("editor:carousel.label_箭头颜色_14"), type: "color", group: i18n.t("editor:carousel.group_颜色_31") },
      { key: "dotColor", label: i18n.t("editor:carousel.label_指示点颜色_15"), type: "color", group: i18n.t("editor:carousel.group_颜色_32") },
      { key: "dotActiveColor", label: i18n.t("editor:carousel.label_激活点颜色_16"), type: "color", group: i18n.t("editor:carousel.group_颜色_33") },
      { key: "titleColor", label: i18n.t("editor:carousel.label_标题色_17"), type: "color", group: i18n.t("editor:carousel.group_颜色_34") },
      { key: "descColor", label: i18n.t("editor:carousel.label_描述色_18"), type: "color", group: i18n.t("editor:carousel.group_颜色_35") },
      // —— 字号 ——
      { key: "titleFontSize", label: i18n.t("editor:carousel.label_标题字号_19"), type: "number", min: 12, max: 48, group: i18n.t("editor:carousel.group_字号_36") },
      { key: "descFontSize", label: i18n.t("editor:carousel.label_描述字号_20"), type: "number", min: 10, max: 24, group: i18n.t("editor:carousel.group_字号_37") },
      // —— 布局 ——
      { key: "borderRadius", label: i18n.t("editor:carousel.label_圆角_21"), type: "number", min: 0, max: 30, group: i18n.t("editor:carousel.group_布局_38") },
      { key: "objectFit", label: i18n.t("editor:carousel.label_图片填充_22"), type: "select", group: i18n.t("editor:carousel.group_布局_39"),
        options: [
          { label: i18n.t("editor:carousel.label_覆盖_23"), value: "cover" },
          { label: i18n.t("editor:carousel.label_包含_24"), value: "contain" },
        ] },
    ],
  });
}
