import i18n from "../core/i18n";
import { componentRegistry, lazy } from "./registryCore";
import { dataSourceSchemaFieldsNoStatic } from "./dataSourceFields";

/**
 * 注册外部嵌入组件（外部嵌入组件分类 ccat_embed）。
 *
 * 当前唯一成员：iframe（网页嵌入）。
 * 从媒体组（ccat_media）拆出，理由：iframe 承载的是网页/第三方内容容器，
 * 而非供直接消费的原生多媒体（图片/视频/音频），职责边界不同。
 */
export function registerEmbedComponents(): void {
  // ─── 网页嵌入（iframe，外部嵌入组） ───
  componentRegistry.register({
    type: "iframe",
    name: i18n.t("editor:registerEmbedComponents.name_网页嵌入_90"),
    icon: "web",
    description: i18n.t("editor:registerEmbedComponents.description_网页嵌入组件_嵌入外部网页_表单_地_89"),
    category: "ccat_embed",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 480, height: 320 },
    minSize: { width: 120, height: 80 },
    defaultConfig: {
      // —— 内容 ——
      src: "",
      title: "",
      ariaLabel: "",
      caption: "",
      emptyText: i18n.t("editor:registerEmbedComponents.emptyText_1"),
      // —— 链接 ——
      link: "",
      linkTarget: "_self",
      // —— 嵌入 ——
      allowFullscreen: false,
      loading: "lazy",
      referrerPolicy: "no-referrer-when-downgrade",
      sandbox: "",
      allow: "",
      autoHeight: false,
      loadTimeoutSec: 0,
      // —— 数据源（接口动态取嵌入地址） ——
      dataSourceId: "",
      dataMode: "static",
      apiUrl: "",
      apiMethod: "GET",
      apiInterval: 0,
      apiDataPath: "",
      authEnabled: false,
      apiSrcField: "",
      // —— 样式 ——
      bgColor: "transparent",
      borderWidth: 0,
      borderColor: "#d0d0d8",
      borderStyle: "solid",
      borderRadius: 0,
      boxShadow: "",
      opacity: 1,
      hoverScale: 1,
      hoverDuration: 0.3,
      captionColor: "rgba(255,255,255,0.92)",
      captionBg: "linear-gradient(transparent, rgba(0,0,0,0.62))",
      captionFontSize: 13,
      emptyBg: "",
      emptyColor: "",
      // —— P3-2 响应式缩放：容器级 transform:scale() 自适应嵌入页宽度 ——
      responsiveScale: false,
    },
    renderer: lazy(() => import("./renderers/IframeRenderer").then(m => ({ default: m.IframeRenderer }))),
    capabilities: {
      resizable: true,
      rotatable: false,
      draggable: true,
      connectable: false,
      embeddable: false,
    },
    configSchema: [
      // ─── 内容 ───
      { key: "src", label: i18n.t("editor:registerEmbedComponents.label_嵌入地址_1"), type: "text", group: i18n.t("editor:registerEmbedComponents.group_内容_57"), placeholder: i18n.t("editor:registerEmbedComponents.placeholder_如_https_example_co_49"),
        hidden: (c) => (c.dataMode ?? "static") === "api",
        help: i18n.t("editor:registerEmbedComponents.help_支持完整地址_相对路径_接口模式下由_91") },
      { key: "title", label: i18n.t("editor:registerEmbedComponents.label_无障碍标题_2"), type: "text", group: i18n.t("editor:registerEmbedComponents.group_内容_58"), placeholder: i18n.t("editor:registerEmbedComponents.placeholder_如_产品介绍表单_50"),
        help: i18n.t("editor:registerEmbedComponents.help_读屏软件朗读的嵌入内容说明_留空回退_92") },
      { key: "ariaLabel", label: i18n.t("editor:registerEmbedComponents.label_ARIA_标签_3"), type: "text", group: i18n.t("editor:registerEmbedComponents.group_内容_59"), placeholder: i18n.t("editor:registerEmbedComponents.placeholder_如_用户报名表单区域_51"),
        help: i18n.t("editor:registerEmbedComponents.help_辅助技术_读屏软件_朗读的精确标签_93") },
      { key: "caption", label: i18n.t("editor:registerEmbedComponents.label_题注_4"), type: "text", group: i18n.t("editor:registerEmbedComponents.group_内容_60"), placeholder: i18n.t("editor:registerEmbedComponents.placeholder_留空不显示_52"),
        help: i18n.t("editor:registerEmbedComponents.help_叠在嵌入内容底部的说明文字_94") },
      { key: "emptyText", label: i18n.t("editor:registerEmbedComponents.label_空态提示_5"), type: "text", group: i18n.t("editor:registerEmbedComponents.group_内容_61"), help: i18n.t("editor:registerEmbedComponents.help_未设置嵌入地址时显示_95") },
      // ─── 链接 ───
      { key: "link", label: i18n.t("editor:registerEmbedComponents.label_跳转链接_6"), type: "text", group: i18n.t("editor:registerEmbedComponents.group_链接_62"), placeholder: i18n.t("editor:registerEmbedComponents.placeholder_如_product_或_https_53"),
        help: i18n.t("editor:registerEmbedComponents.help_填写后_iframe_组件整体变为可_96") },
      { key: "linkTarget", label: i18n.t("editor:registerEmbedComponents.label_打开方式_7"), type: "select", group: i18n.t("editor:registerEmbedComponents.group_链接_63"), hidden: (c) => !String(c.link ?? "").trim(), options: [
        { label: i18n.t("editor:registerEmbedComponents.label_当前窗口_8"), value: "_self" },
        { label: i18n.t("editor:registerEmbedComponents.label_新窗口_9"), value: "_blank" },
      ] },
      // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
      { key: "linkType", label: i18n.t("editor:registerEmbedComponents.label_链接类型_10"), type: "select", group: i18n.t("editor:registerEmbedComponents.group_链接_64"), hidden: (c) => !String(c.link ?? "").trim(), options: [
        { label: i18n.t("editor:registerEmbedComponents.label_站内页面_切视图_11"), value: "page" },
        { label: i18n.t("editor:registerEmbedComponents.label_外部链接_12"), value: "url" },
        { label: i18n.t("editor:registerEmbedComponents.label_锚点滚动_13"), value: "anchor" },
      ] },
      { key: "sourceUrl", label: i18n.t("editor:registerEmbedComponents.label_源站_URL_14"), type: "text", group: i18n.t("editor:registerEmbedComponents.group_链接_65"), defaultValue: "", hidden: () => true,
        help: i18n.t("editor:registerEmbedComponents.help_反推溯源字段_面板恒隐藏_目标视图缺_97") },
      // ─── 嵌入 ───
      { key: "allowFullscreen", label: i18n.t("editor:registerEmbedComponents.label_允许全屏_15"), type: "toggle", group: i18n.t("editor:registerEmbedComponents.group_嵌入_66"),
        help: i18n.t("editor:registerEmbedComponents.help_嵌入内容可进入全屏_在线视频_地图_98") },
      { key: "loading", label: i18n.t("editor:registerEmbedComponents.label_加载方式_16"), type: "select", group: i18n.t("editor:registerEmbedComponents.group_嵌入_67"), options: [
        { label: i18n.t("editor:registerEmbedComponents.label_进入视口加载_懒加载_17"), value: "lazy" },
        { label: i18n.t("editor:registerEmbedComponents.label_立即加载_18"), value: "eager" },
      ], help: i18n.t("editor:registerEmbedComponents.help_懒加载减少首屏负担_需要立即生效的嵌_99") },
      { key: "sandbox", label: i18n.t("editor:registerEmbedComponents.label_沙箱策略_19"), type: "select", group: i18n.t("editor:registerEmbedComponents.group_嵌入_68"), options: [
        { label: i18n.t("editor:registerEmbedComponents.label_开放_无限制_20"), value: "" },
        { label: i18n.t("editor:registerEmbedComponents.label_锁定_脚本_同源_21"), value: "allow-scripts allow-same-origin" },
        { label: i18n.t("editor:registerEmbedComponents.label_交互_脚本_同源_表单_弹窗_22"), value: "allow-scripts allow-same-origin allow-forms allow-popups" },
      ], help: i18n.t("editor:registerEmbedComponents.help_限制嵌入内容的权限等级_开放_无限制_100") },
      { key: "allow", label: i18n.t("editor:registerEmbedComponents.label_功能权限_23"), type: "text", group: i18n.t("editor:registerEmbedComponents.group_嵌入_69"), placeholder: i18n.t("editor:registerEmbedComponents.placeholder_如_clipboard_write_54"),
        help: i18n.t("editor:registerEmbedComponents.help_透传_Feature_Policy_101") },
      { key: "autoHeight", label: i18n.t("editor:registerEmbedComponents.label_自适应高度_24"), type: "toggle", group: i18n.t("editor:registerEmbedComponents.group_嵌入_70"),
        help: i18n.t("editor:registerEmbedComponents.help_开启后嵌入页按内容实际高度自动撑开_102") },
      { key: "responsiveScale", label: i18n.t("editor:registerEmbedComponents.label_响应式缩放_25"), type: "toggle", group: i18n.t("editor:registerEmbedComponents.group_嵌入_71"),
        help: i18n.t("editor:registerEmbedComponents.help_开启后容器级_transform_s_103") },
      { key: "loadTimeoutSec", label: i18n.t("editor:registerEmbedComponents.label_加载超时_26"), type: "number", min: 0, max: 120, group: i18n.t("editor:registerEmbedComponents.group_嵌入_72"),
        help: i18n.t("editor:registerEmbedComponents.help_秒数_超过该时长仍未加载完成则显示_104") },
      { key: "referrerPolicy", label: i18n.t("editor:registerEmbedComponents.label_来源标识_27"), type: "select", group: i18n.t("editor:registerEmbedComponents.group_嵌入_73"), options: [
        { label: i18n.t("editor:registerEmbedComponents.label_同源完整引用_默认_28"), value: "no-referrer-when-downgrade" },
        { label: i18n.t("editor:registerEmbedComponents.label_不发送来源信息_29"), value: "no-referrer" },
        { label: i18n.t("editor:registerEmbedComponents.label_仅发送来源站点_30"), value: "origin" },
      ], help: i18n.t("editor:registerEmbedComponents.help_嵌入请求携带的来源信息_涉及隐私或防_105") },
      // ─── 数据源（接口动态取嵌入地址，与图片/视频/音频同构） ───
      ...dataSourceSchemaFieldsNoStatic,
      { key: "apiSrcField", label: i18n.t("editor:registerEmbedComponents.label_嵌入地址字段_31"), type: "text", group: i18n.t("editor:registerEmbedComponents.group_数据源_74"), placeholder: i18n.t("editor:registerEmbedComponents.placeholder_如_data_url_55"),
        hidden: (c) => Boolean(c.dataSourceId) || (c.dataMode ?? "static") !== "api",
        help: i18n.t("editor:registerEmbedComponents.help_从响应中取嵌入地址的字段_支持_da_106") },
      // ─── 样式 ——
      { key: "borderRadius", label: i18n.t("editor:registerEmbedComponents.label_圆角_32"), type: "number", min: 0, max: 40, group: i18n.t("editor:registerEmbedComponents.group_样式_75"),
        help: i18n.t("editor:registerEmbedComponents.help_面板值_主题圆角基数_10_与表单_107") },
      { key: "bgColor", label: i18n.t("editor:registerEmbedComponents.label_背景色_33"), type: "color", group: i18n.t("editor:registerEmbedComponents.group_样式_76"), help: i18n.t("editor:registerEmbedComponents.help_嵌入内容未铺满时露出的底色_108") },
      { key: "borderWidth", label: i18n.t("editor:registerEmbedComponents.label_边框粗细_34"), type: "number", min: 0, max: 20, group: i18n.t("editor:registerEmbedComponents.group_样式_77") },
      { key: "borderColor", label: i18n.t("editor:registerEmbedComponents.label_边框颜色_35"), type: "color", group: i18n.t("editor:registerEmbedComponents.group_样式_78"), hidden: (c) => !(Number(c.borderWidth) > 0) },
      { key: "borderStyle", label: i18n.t("editor:registerEmbedComponents.label_边框样式_36"), type: "select", group: i18n.t("editor:registerEmbedComponents.group_样式_79"), hidden: (c) => !(Number(c.borderWidth) > 0), options: [
        { label: i18n.t("editor:registerEmbedComponents.label_实线_37"), value: "solid" },
        { label: i18n.t("editor:registerEmbedComponents.label_虚线_38"), value: "dashed" },
        { label: i18n.t("editor:registerEmbedComponents.label_点线_39"), value: "dotted" },
      ] },
      { key: "boxShadow", label: i18n.t("editor:registerEmbedComponents.label_阴影_40"), type: "text", group: i18n.t("editor:registerEmbedComponents.group_样式_80"), placeholder: i18n.t("editor:registerEmbedComponents.placeholder_如_0_8px_24px_rgba_56"),
        help: i18n.t("editor:registerEmbedComponents.help_完整_CSS_box_shadow_109") },
      { key: "opacity", label: i18n.t("editor:registerEmbedComponents.label_不透明度_41"), type: "number", min: 0, max: 1, step: 0.05, group: i18n.t("editor:registerEmbedComponents.group_样式_81") },
      { key: "hoverScale", label: i18n.t("editor:registerEmbedComponents.label_悬浮放大倍数_42"), type: "number", min: 1, max: 2, step: 0.01, group: i18n.t("editor:registerEmbedComponents.group_样式_82"),
        help: i18n.t("editor:registerEmbedComponents.help_1_表示不放大_1_05_表示指针悬_110") },
      { key: "hoverDuration", label: i18n.t("editor:registerEmbedComponents.label_悬浮动画时长_43"), type: "number", min: 0, max: 3, step: 0.05, group: i18n.t("editor:registerEmbedComponents.group_样式_83"),
        hidden: (c) => !(Number(c.hoverScale) > 1), help: i18n.t("editor:registerEmbedComponents.help_秒_111") },
      { key: "captionFontSize", label: i18n.t("editor:registerEmbedComponents.label_题注字号_44"), type: "number", min: 8, max: 32, group: i18n.t("editor:registerEmbedComponents.group_样式_84"), hidden: (c) => !String(c.caption ?? "").trim() },
      { key: "captionColor", label: i18n.t("editor:registerEmbedComponents.label_题注文字色_45"), type: "color", group: i18n.t("editor:registerEmbedComponents.group_样式_85"), hidden: (c) => !String(c.caption ?? "").trim() },
      { key: "captionBg", label: i18n.t("editor:registerEmbedComponents.label_题注背景_46"), type: "text", group: i18n.t("editor:registerEmbedComponents.group_样式_86"), hidden: (c) => !String(c.caption ?? "").trim(),
        help: i18n.t("editor:registerEmbedComponents.help_任意_CSS_background_112") },
      { key: "emptyBg", label: i18n.t("editor:registerEmbedComponents.label_空态底色_47"), type: "color", group: i18n.t("editor:registerEmbedComponents.group_样式_87") },
      { key: "emptyColor", label: i18n.t("editor:registerEmbedComponents.label_空态文字色_48"), type: "color", group: i18n.t("editor:registerEmbedComponents.group_样式_88") },
    ],
  });
}
