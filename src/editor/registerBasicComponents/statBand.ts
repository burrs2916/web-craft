import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { STAT_ITEM_LIMIT } from "../renderers/statBandShared";

/**
 * 数据统计带（刀 F · r230 · 内容站桥接第六词，对账表区块层顺位 4）。
 *
 * 为什么是它（r220 设计单延伸 / 对账表 §4 裁决）：营销站"数字带"高频（客户数/在线率/
 * 响应时长一排大数字），但 role 词表无 stat 专席 ⇒ 现落 section 摊平成
 * section-band/container + text 碎片，metric 件逐枚摆不成带（无组标题槽、无色带、
 * 逐件配色各说各话）。本件一次吃掉「通栏色带 + 标题/引导语 + 数字阵列」的整块形态，
 * 版式与 band 族同尺同名（AI 已在 hero/section/footer 上学过这套键，零新词汇负担）。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项 `{ value, label }`：value = 数字**原文直出**（"99.9%" / "10W+" 自带单位
 *   量级，不拆 unit/prefix/suffix 二级装配）；空 value ⇒ 整条诚实丢弃（幽灵统计防线）；
 * - 版式键 bgKind/bgColor/align/contentMaxWidth/paddingY/paddingX 与 band 族逐字同名
 *   （resolveBandLook 单源）；标题/引导语槽与 section-band/feature-cards 同名；
 * - 链接 / 渐变 / hover / countUp 四套词表零携带（宁缺勿造，裁决理由见
 *   statBandShared 头注与对账表 r230 回写；锁测有 /gradient|hover|link|count/i 零命中判据）。
 */
export function registerStatBand(): void {
  componentRegistry.register({
    type: "stat-band",
    name: i18n.t("editor:statBand.name_数据统计带_39"),
    icon: "monitoring",
    description: i18n.t("editor:statBand.description_营销站数据统计带_通栏色带_标题_引_38"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 320 },
    minSize: { width: 640, height: 140 },
    defaultConfig: {
      title: i18n.t("editor:statBand.title_用数字说话_37"),
      titleFontSize: 30,
      lead: i18n.t("editor:statBand.lead_1"),
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      items: [
        { value: "120+", label: i18n.t("editor:statBand.label_服务客户_1") },
        { value: "99.9%", label: i18n.t("editor:statBand.label_在线可用性_2") },
        { value: "10W+", label: i18n.t("editor:statBand.label_累计请求_3") },
        { value: "24h", label: i18n.t("editor:statBand.label_响应承诺_4") },
      ],
      bgKind: "color",
      bgColor: "",
      align: "center",
      contentMaxWidth: 1000,
      paddingY: 56,
      paddingX: 48,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/StatBandRenderer").then(m => ({ default: m.StatBandRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "title", label: i18n.t("editor:statBand.label_标题_5"), type: "text", group: i18n.t("editor:statBand.group_内容_24"), help: i18n.t("editor:statBand.help_留空_不渲染标题槽_40") },
      { key: "titleFontSize", label: i18n.t("editor:statBand.label_标题字号_6"), type: "number", min: 12, max: 96, group: i18n.t("editor:statBand.group_内容_25") },
      { key: "lead", label: i18n.t("editor:statBand.label_引导语_7"), type: "textarea", group: i18n.t("editor:statBand.group_内容_26"), help: i18n.t("editor:statBand.help_留空_不渲染_换行按原样呈现_41") },
      { key: "leadFontSize", label: i18n.t("editor:statBand.label_引导语字号_8"), type: "number", min: 10, max: 40, group: i18n.t("editor:statBand.group_内容_27") },
      { key: "titleColor", label: i18n.t("editor:statBand.label_标题色_9"), type: "color", group: i18n.t("editor:statBand.group_内容_28"),
        help: i18n.t("editor:statBand.help_留空随主题令牌_var_wc_tex_42") },
      { key: "leadColor", label: i18n.t("editor:statBand.label_引导语色_10"), type: "color", group: i18n.t("editor:statBand.group_内容_29"),
        help: i18n.t("editor:statBand.help_留空随主题令牌_var_wc_tex_43") },
      { key: "items", label: i18n.t("editor:statBand.label_统计条目_11"), type: "list-editor", group: i18n.t("editor:statBand.group_内容_30"),
        itemLabelKey: "value", addItemLabel: i18n.t("editor:statBand.addItemLabel_添加统计_51"), maxItems: STAT_ITEM_LIMIT,
        itemFields: [
          { key: "value", label: i18n.t("editor:statBand.label_数字_12"), type: "text", defaultValue: "100+",
            help: i18n.t("editor:statBand.help_原文直出_如_99_9_10W_5M_44") },
          { key: "label", label: i18n.t("editor:statBand.label_标签_13"), type: "text", defaultValue: i18n.t("editor:statBand.defaultValue_2"),
            help: i18n.t("editor:statBand.help_数字下方的说明文字_留空_不渲染标签_45") },
        ],
        help: i18n.t("editor:statBand.help_每格_数字_标签_宽度自适应排带_窄_46") },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: i18n.t("editor:statBand.label_背景_14"), type: "select", group: i18n.t("editor:statBand.group_色带_31"),
        options: [
          { label: i18n.t("editor:statBand.label_无底_透出页面背景_15"), value: "none" },
          { label: i18n.t("editor:statBand.label_色带_16"), value: "color" },
        ],
        help: i18n.t("editor:statBand.help_渐变底不立词_刀_B_同判据_页面级_47") },
      { key: "bgColor", label: i18n.t("editor:statBand.label_色带底色_17"), type: "color", group: i18n.t("editor:statBand.group_色带_32"), hidden: (c) => c.bgKind !== "color",
        help: i18n.t("editor:statBand.help_留空随主题令牌_var_wc_sur_48") },
      // —— 版式（与 band 族同尺；align 只 govern 标题/引导语行，数字格内容恒居中）——
      { key: "align", label: i18n.t("editor:statBand.label_内容对齐_18"), type: "select", group: i18n.t("editor:statBand.group_版式_33"),
        options: [
          { label: i18n.t("editor:statBand.label_居中_19"), value: "center" },
          { label: i18n.t("editor:statBand.label_左_20"), value: "left" },
        ],
        help: i18n.t("editor:statBand.help_标题_引导语的水平位置_数字格内容恒_49") },
      { key: "contentMaxWidth", label: i18n.t("editor:statBand.label_内容限宽_21"), type: "number", min: 320, max: 3840, group: i18n.t("editor:statBand.group_版式_34"),
        help: i18n.t("editor:statBand.help_与_section_band_同尺_50") },
      { key: "paddingY", label: i18n.t("editor:statBand.label_上下内边距_22"), type: "number", min: 0, max: 480, group: i18n.t("editor:statBand.group_版式_35") },
      { key: "paddingX", label: i18n.t("editor:statBand.label_左右内边距_23"), type: "number", min: 0, max: 240, group: i18n.t("editor:statBand.group_版式_36") },
    ],
  });
}
