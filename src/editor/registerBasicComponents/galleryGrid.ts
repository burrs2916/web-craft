import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { GALLERY_ITEM_LIMIT } from "../renderers/galleryGridShared";

/**
 * 图片画廊网格（刀 J · r234 · 内容站桥接第十词，对账表区块层顺位 10）。
 *
 * 为什么是它（对账表 §4 裁决）：role=gallery **有专席**（mapper 天天产出、现 carousel/list
 * 薄承 = 图片墙摊平成 media/text 碎片），且条目级媒体契约路径已被 logo-marquee/testimonial-wall
 * 跑通（source 与 image 顶层逐字同名先例 ×2 ⇒ 三处同构成本已降一档）。v1 = 静态网格
 * （图格阵列 + 可选题注 + 可选整格入口）；**灯箱/预览交互不立造假件**（r228 口径：运行时
 * 交互非提案落地面，落库后走 canvas_ops event_bind 修复通道）。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项 `{ source, caption, link, linkTarget }`：source 与 image 顶层键逐字同名
 *   （媒体库路径 media/… 或完整 URL 原文直出）；source+caption 双空 ⇒ 整条诚实丢弃
 *   （幽灵图格防线）；有链 ⇒ 整格 <a> 可点（图格→详情页 = 图片墙 DOM 终态稳定事实），
 *   无链 ⇒ 诚实 <div> 不造假 href。
 * - 版式键 bgKind/bgColor/align/contentMaxWidth/paddingY/paddingX 与 band 族逐字同名
 *   （resolveBandLook 单源）；标题/引导语槽与 band 族同名同尺 ⇒ 顶层 schema 键集与
 *   testimonial-wall 逐字同名等值（锁测判据 = 谁偷加版式键当场红）。
 * - 列宽/列数/格距/格高/图注键零携带（常量单源）；渐变/hover/动画/星级零携带（宁缺勿造，
 *   裁决理由见 galleryGridShared 头注与对账表 r234 回写；锁测有零命中判据）。
 */
export function registerGalleryGrid(): void {
  componentRegistry.register({
    type: "gallery-grid",
    name: i18n.t("editor:galleryGrid.name_图片画廊网格_44"),
    icon: "photo_library",
    description: i18n.t("editor:galleryGrid.description_内容站图片画廊_通栏色带_标题_引导_43"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 520 },
    minSize: { width: 640, height: 200 },
    defaultConfig: {
      title: i18n.t("editor:galleryGrid.title_图片精选_42"),
      titleFontSize: 30,
      lead: "",
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      items: [
        { source: "", caption: i18n.t("editor:galleryGrid.caption_1"), link: "", linkTarget: "_self" },
        { source: "", caption: i18n.t("editor:galleryGrid.caption_2"), link: "", linkTarget: "_self" },
        { source: "", caption: i18n.t("editor:galleryGrid.caption_3"), link: "", linkTarget: "_self" },
      ],
      bgKind: "color",
      bgColor: "",
      align: "center",
      contentMaxWidth: 1000,
      paddingY: 64,
      paddingX: 48,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/GalleryGridRenderer").then(m => ({ default: m.GalleryGridRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "title", label: i18n.t("editor:galleryGrid.label_标题_1"), type: "text", group: i18n.t("editor:galleryGrid.group_内容_29"), help: i18n.t("editor:galleryGrid.help_留空_不渲染标题槽_45") },
      { key: "titleFontSize", label: i18n.t("editor:galleryGrid.label_标题字号_2"), type: "number", min: 12, max: 96, group: i18n.t("editor:galleryGrid.group_内容_30") },
      { key: "lead", label: i18n.t("editor:galleryGrid.label_引导语_3"), type: "textarea", group: i18n.t("editor:galleryGrid.group_内容_31"), help: i18n.t("editor:galleryGrid.help_留空_不渲染_换行按原样呈现_46") },
      { key: "leadFontSize", label: i18n.t("editor:galleryGrid.label_引导语字号_4"), type: "number", min: 10, max: 40, group: i18n.t("editor:galleryGrid.group_内容_32") },
      { key: "titleColor", label: i18n.t("editor:galleryGrid.label_标题色_5"), type: "color", group: i18n.t("editor:galleryGrid.group_内容_33"),
        help: i18n.t("editor:galleryGrid.help_留空随主题令牌_var_wc_tex_47") },
      { key: "leadColor", label: i18n.t("editor:galleryGrid.label_引导语色_6"), type: "color", group: i18n.t("editor:galleryGrid.group_内容_34"),
        help: i18n.t("editor:galleryGrid.help_留空随主题令牌_var_wc_tex_48") },
      { key: "items", label: i18n.t("editor:galleryGrid.label_图片条目_7"), type: "list-editor", group: i18n.t("editor:galleryGrid.group_内容_35"),
        itemLabelKey: "caption", addItemLabel: i18n.t("editor:galleryGrid.addItemLabel_添加图片_58"), maxItems: GALLERY_ITEM_LIMIT,
        itemFields: [
          { key: "source", label: i18n.t("editor:galleryGrid.label_图片路径_8"), type: "text", defaultValue: "",
            help: i18n.t("editor:galleryGrid.help_与图片件_source_同口径_媒体_49") },
          { key: "caption", label: i18n.t("editor:galleryGrid.label_图注_9"), type: "text", defaultValue: "",
            help: i18n.t("editor:galleryGrid.help_图下说明文字_figcaption_50") },
          { key: "link", label: i18n.t("editor:galleryGrid.label_跳转链接_10"), type: "text", defaultValue: "",
            help: i18n.t("editor:galleryGrid.help_整格可点_图格_详情页_大图页_站内_51") },
          { key: "linkTarget", label: i18n.t("editor:galleryGrid.label_打开方式_11"), type: "select", defaultValue: "_self",
            options: [
              { label: i18n.t("editor:galleryGrid.label_当前页_12"), value: "_self" },
              { label: i18n.t("editor:galleryGrid.label_新窗口_13"), value: "_blank" },
            ] },
          // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
          { key: "linkType", label: i18n.t("editor:galleryGrid.label_链接类型_14"), type: "select", defaultValue: "url", options: [
            { label: i18n.t("editor:galleryGrid.label_站内页面_切视图_15"), value: "page" },
            { label: i18n.t("editor:galleryGrid.label_外部链接_16"), value: "url" },
            { label: i18n.t("editor:galleryGrid.label_锚点滚动_17"), value: "anchor" },
          ] },
          { key: "sourceUrl", label: i18n.t("editor:galleryGrid.label_源站_URL_18"), type: "text", defaultValue: "", hidden: () => true,
            help: i18n.t("editor:galleryGrid.help_反推溯源字段_面板恒隐藏_目标视图缺_52") },
        ],
        help: i18n.t("editor:galleryGrid.help_每格_图片_图注_整格可带入口_链接_53") },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: i18n.t("editor:galleryGrid.label_背景_19"), type: "select", group: i18n.t("editor:galleryGrid.group_色带_36"),
        options: [
          { label: i18n.t("editor:galleryGrid.label_无底_透出页面背景_20"), value: "none" },
          { label: i18n.t("editor:galleryGrid.label_色带_21"), value: "color" },
        ],
        help: i18n.t("editor:galleryGrid.help_渐变底不立词_刀_B_同判据_页面级_54") },
      { key: "bgColor", label: i18n.t("editor:galleryGrid.label_色带底色_22"), type: "color", group: i18n.t("editor:galleryGrid.group_色带_37"), hidden: (c) => c.bgKind !== "color",
        help: i18n.t("editor:galleryGrid.help_留空随主题令牌_var_wc_sur_55") },
      // —— 版式（与 band 族同尺；align 只 govern 标题/引导语行）——
      { key: "align", label: i18n.t("editor:galleryGrid.label_内容对齐_23"), type: "select", group: i18n.t("editor:galleryGrid.group_版式_38"),
        options: [
          { label: i18n.t("editor:galleryGrid.label_居中_24"), value: "center" },
          { label: i18n.t("editor:galleryGrid.label_左_25"), value: "left" },
        ],
        help: i18n.t("editor:galleryGrid.help_标题_引导语的水平位置_图格阵列恒满_56") },
      { key: "contentMaxWidth", label: i18n.t("editor:galleryGrid.label_内容限宽_26"), type: "number", min: 320, max: 3840, group: i18n.t("editor:galleryGrid.group_版式_39"),
        help: i18n.t("editor:galleryGrid.help_与_section_band_同尺_57") },
      { key: "paddingY", label: i18n.t("editor:galleryGrid.label_上下内边距_27"), type: "number", min: 0, max: 480, group: i18n.t("editor:galleryGrid.group_版式_40") },
      { key: "paddingX", label: i18n.t("editor:galleryGrid.label_左右内边距_28"), type: "number", min: 0, max: 240, group: i18n.t("editor:galleryGrid.group_版式_41") },
    ],
  });
}
