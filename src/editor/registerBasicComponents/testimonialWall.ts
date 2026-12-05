import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { TESTIMONIAL_ITEM_LIMIT } from "../renderers/testimonialWallShared";

/**
 * 证言墙（刀 H · r232 · 内容站桥接第八词，对账表区块层顺位 7）。
 *
 * 为什么是它（对账表 §4 裁决）：营销站「客户证言/评价墙」高频（引文 + 头像 + 署名阵列），
 * 但 role 词表无 testimonial 专席 ⇒ 现落 section 摊平成 band 壳 + avatar/text 碎片，
 * 逐枚摆不成墙（无组标题槽、无色带、署名与引文失配）。对标七库官方词表唯一近似 =
 * Arco Comment（评论区），区块形态各家皆无 ⇒ 本件按 band 族惯例自建。本件一次吃掉
 * 「通栏色带 + 标题/引导语 + 证言卡阵列」的整块形态，版式与 band 族同尺同名
 * （AI 已在 hero/section/footer/stat/marquee 上学过这套键，零新词汇负担）。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项 `{ text, name, role, source }`：text 空 ⇒ 整条诚实丢弃（幽灵证言防线）；
 *   source 与 image 顶层键逐字同名（留空 = 不画头像，不造首字母盘）；
 * - 版式键 bgKind/bgColor/align/contentMaxWidth/paddingY/paddingX 与 band 族逐字同名
 *   （resolveBandLook 单源）；标题/引导语槽与 section-band/stat-band/logo-marquee 同名；
 * - 链接 / 渐变 / hover / 星级 / 列与卡面键五套词表零携带（宁缺勿造，裁决理由见
 *   testimonialWallShared 头注与对账表 r232 回写；锁测有零命中判据）。
 */
export function registerTestimonialWall(): void {
  componentRegistry.register({
    type: "testimonial-wall",
    name: i18n.t("editor:testimonialWall.name_客户证言墙_40"),
    icon: "format_quote",
    description: i18n.t("editor:testimonialWall.description_营销站客户证言墙_通栏色带_标题_引_36"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 420 },
    minSize: { width: 640, height: 200 },
    defaultConfig: {
      title: i18n.t("editor:testimonialWall.title_客户心声_35"),
      titleFontSize: 30,
      lead: "",
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      items: [
        {
          text: i18n.t("editor:testimonialWall.text_从接入到上线只用了一个下午_默认值和_37"),
          name: i18n.t("editor:testimonialWall.name_王工_41"),
          role: i18n.t("editor:testimonialWall.role_1"),
          source: "",
        },
        {
          text: i18n.t("editor:testimonialWall.text_数据带和页脚一次就搭出来了_省掉一整_38"),
          name: i18n.t("editor:testimonialWall.name_李小姐_42"),
          role: i18n.t("editor:testimonialWall.role_2"),
          source: "",
        },
        {
          text: i18n.t("editor:testimonialWall.text_遇到问题在对话里提一句就改好了_像随_39"),
          name: "Kevin",
          role: i18n.t("editor:testimonialWall.role_3"),
          source: "",
        },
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
    renderer: lazy(() => import("../renderers/TestimonialWallRenderer").then(m => ({ default: m.TestimonialWallRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "title", label: i18n.t("editor:testimonialWall.label_标题_1"), type: "text", group: i18n.t("editor:testimonialWall.group_内容_22"), help: i18n.t("editor:testimonialWall.help_留空_不渲染标题槽_43") },
      { key: "titleFontSize", label: i18n.t("editor:testimonialWall.label_标题字号_2"), type: "number", min: 12, max: 96, group: i18n.t("editor:testimonialWall.group_内容_23") },
      { key: "lead", label: i18n.t("editor:testimonialWall.label_引导语_3"), type: "textarea", group: i18n.t("editor:testimonialWall.group_内容_24"), help: i18n.t("editor:testimonialWall.help_留空_不渲染_换行按原样呈现_44") },
      { key: "leadFontSize", label: i18n.t("editor:testimonialWall.label_引导语字号_4"), type: "number", min: 10, max: 40, group: i18n.t("editor:testimonialWall.group_内容_25") },
      { key: "titleColor", label: i18n.t("editor:testimonialWall.label_标题色_5"), type: "color", group: i18n.t("editor:testimonialWall.group_内容_26"),
        help: i18n.t("editor:testimonialWall.help_留空随主题令牌_var_wc_tex_45") },
      { key: "leadColor", label: i18n.t("editor:testimonialWall.label_引导语色_6"), type: "color", group: i18n.t("editor:testimonialWall.group_内容_27"),
        help: i18n.t("editor:testimonialWall.help_留空随主题令牌_var_wc_tex_46") },
      { key: "items", label: i18n.t("editor:testimonialWall.label_证言条目_7"), type: "list-editor", group: i18n.t("editor:testimonialWall.group_内容_28"),
        itemLabelKey: "text", addItemLabel: i18n.t("editor:testimonialWall.addItemLabel_添加证言_56"), maxItems: TESTIMONIAL_ITEM_LIMIT,
        itemFields: [
          { key: "text", label: i18n.t("editor:testimonialWall.label_引文_8"), type: "text", defaultValue: i18n.t("editor:testimonialWall.defaultValue_4"),
            help: i18n.t("editor:testimonialWall.help_评价正文_换行按原样呈现_留空_该条_47") },
          { key: "name", label: i18n.t("editor:testimonialWall.label_姓名_9"), type: "text", defaultValue: i18n.t("editor:testimonialWall.defaultValue_5"),
            help: i18n.t("editor:testimonialWall.help_署名者姓名_引文下方_留空_不出姓名_48") },
          { key: "role", label: i18n.t("editor:testimonialWall.label_身份_10"), type: "text", defaultValue: "",
            help: i18n.t("editor:testimonialWall.help_署名者身份_职务_公司_如_某科技公_49") },
          { key: "source", label: i18n.t("editor:testimonialWall.label_头像路径_11"), type: "text", defaultValue: "",
            help: i18n.t("editor:testimonialWall.help_与图片件_source_同口径_媒体_50") },
        ],
        help: i18n.t("editor:testimonialWall.help_每卡_引文_头像_署名_格内恒左排_51") },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: i18n.t("editor:testimonialWall.label_背景_12"), type: "select", group: i18n.t("editor:testimonialWall.group_色带_29"),
        options: [
          { label: i18n.t("editor:testimonialWall.label_无底_透出页面背景_13"), value: "none" },
          { label: i18n.t("editor:testimonialWall.label_色带_14"), value: "color" },
        ],
        help: i18n.t("editor:testimonialWall.help_渐变底不立词_刀_B_同判据_页面级_52") },
      { key: "bgColor", label: i18n.t("editor:testimonialWall.label_色带底色_15"), type: "color", group: i18n.t("editor:testimonialWall.group_色带_30"), hidden: (c) => c.bgKind !== "color",
        help: i18n.t("editor:testimonialWall.help_留空随主题令牌_var_wc_sur_53") },
      // —— 版式（与 band 族同尺；align 只 govern 标题/引导语行，卡内恒左排）——
      { key: "align", label: i18n.t("editor:testimonialWall.label_内容对齐_16"), type: "select", group: i18n.t("editor:testimonialWall.group_版式_31"),
        options: [
          { label: i18n.t("editor:testimonialWall.label_居中_17"), value: "center" },
          { label: i18n.t("editor:testimonialWall.label_左_18"), value: "left" },
        ],
        help: i18n.t("editor:testimonialWall.help_标题_引导语的水平位置_证言卡内恒左_54") },
      { key: "contentMaxWidth", label: i18n.t("editor:testimonialWall.label_内容限宽_19"), type: "number", min: 320, max: 3840, group: i18n.t("editor:testimonialWall.group_版式_32"),
        help: i18n.t("editor:testimonialWall.help_与_section_band_同尺_55") },
      { key: "paddingY", label: i18n.t("editor:testimonialWall.label_上下内边距_20"), type: "number", min: 0, max: 480, group: i18n.t("editor:testimonialWall.group_版式_33") },
      { key: "paddingX", label: i18n.t("editor:testimonialWall.label_左右内边距_21"), type: "number", min: 0, max: 240, group: i18n.t("editor:testimonialWall.group_版式_34") },
    ],
  });
}
