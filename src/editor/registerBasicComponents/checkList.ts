import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { CHECK_ITEM_LIMIT } from "../renderers/checkListShared";

/**
 * 特性清单（刀 K · r235 · 内容站桥接第十一词，对账表区块层顺位 12）。
 *
 * 为什么是它（对账表 §4 裁决）：区块层剩余唯一「**有真机证据 + 低成本**」行 ——
 * r220 参考站解析实测 biosphere-static 项目详情页 `.feature-list` 命中（现形目标，
 * 非想象需求），list 变体 = 三处同构成本最低档。本件一次吃掉「通栏色带 + 标题/引导语 +
 * 字形条目阵列」整块形态（现落 feature-grid/list 角色被摊平成 text 碎片堆）。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项**单文字槽 `{ text }`**：前置字形（✓/✔/✅）是 text 的组成部分
 *   （参考站 DOM 终态实证 `<li>✓ 智能终端</li>`）；text 空 ⇒ 整条诚实丢弃（幽灵行防线）；
 *   icon/mark/done 键零立（双字形互撞 / 无生产者死键 / form-checkbox 输入化词表，
 *   裁决全文见 checkListShared 头注与对账表 r235 回写）。
 * - **链接 / 渐变 / hover / 动画 / 列与行面键零携带**（宁缺勿造，锁测有零命中判据）。
 * - 版式键 bgKind/bgColor/align/contentMaxWidth/paddingY/paddingX 与 band 族逐字同名
 *   （resolveBandLook 单源）；标题/引导语槽同名同尺 ⇒ 顶层 schema 键集与
 *   testimonial-wall 逐字同名等值（band 族第九次复用，锁测判据）。
 */
export function registerCheckList(): void {
  componentRegistry.register({
    type: "check-list",
    name: i18n.t("editor:checkList.name_特性清单_37"),
    icon: "checklist",
    description: i18n.t("editor:checkList.description_内容站特性清单_通栏色带_标题_引导_33"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 420 },
    minSize: { width: 640, height: 200 },
    defaultConfig: {
      title: i18n.t("editor:checkList.title_核心功能_32"),
      titleFontSize: 30,
      lead: "",
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      items: [
        { text: i18n.t("editor:checkList.text_多模式截屏_全屏_区域_长截图_34") },
        { text: i18n.t("editor:checkList.text_系统级_OCR_文字识别_35") },
        { text: i18n.t("editor:checkList.text_全局快捷键与历史记录_36") },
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
    renderer: lazy(() => import("../renderers/CheckListRenderer").then(m => ({ default: m.CheckListRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "title", label: i18n.t("editor:checkList.label_标题_1"), type: "text", group: i18n.t("editor:checkList.group_内容_19"), help: i18n.t("editor:checkList.help_留空_不渲染标题槽_38") },
      { key: "titleFontSize", label: i18n.t("editor:checkList.label_标题字号_2"), type: "number", min: 12, max: 96, group: i18n.t("editor:checkList.group_内容_20") },
      { key: "lead", label: i18n.t("editor:checkList.label_引导语_3"), type: "textarea", group: i18n.t("editor:checkList.group_内容_21"), help: i18n.t("editor:checkList.help_留空_不渲染_换行按原样呈现_39") },
      { key: "leadFontSize", label: i18n.t("editor:checkList.label_引导语字号_4"), type: "number", min: 10, max: 40, group: i18n.t("editor:checkList.group_内容_22") },
      { key: "titleColor", label: i18n.t("editor:checkList.label_标题色_5"), type: "color", group: i18n.t("editor:checkList.group_内容_23"),
        help: i18n.t("editor:checkList.help_留空随主题令牌_var_wc_tex_40") },
      { key: "leadColor", label: i18n.t("editor:checkList.label_引导语色_6"), type: "color", group: i18n.t("editor:checkList.group_内容_24"),
        help: i18n.t("editor:checkList.help_留空随主题令牌_var_wc_tex_41") },
      { key: "items", label: i18n.t("editor:checkList.label_清单条目_7"), type: "list-editor", group: i18n.t("editor:checkList.group_内容_25"),
        itemLabelKey: "text", addItemLabel: i18n.t("editor:checkList.addItemLabel_添加条目_48"), maxItems: CHECK_ITEM_LIMIT,
        itemFields: [
          { key: "text", label: i18n.t("editor:checkList.label_条目文字_8"), type: "text", defaultValue: "✓ 一条特性",
            help: i18n.t("editor:checkList.help_条目原文_换行按原样呈现_前置字形_42") },
        ],
        help: i18n.t("editor:checkList.help_每条_一行带描边条目_格内恒左排_宽_43") },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: i18n.t("editor:checkList.label_背景_9"), type: "select", group: i18n.t("editor:checkList.group_色带_26"),
        options: [
          { label: i18n.t("editor:checkList.label_无底_透出页面背景_10"), value: "none" },
          { label: i18n.t("editor:checkList.label_色带_11"), value: "color" },
        ],
        help: i18n.t("editor:checkList.help_渐变底不立词_刀_B_同判据_页面级_44") },
      { key: "bgColor", label: i18n.t("editor:checkList.label_色带底色_12"), type: "color", group: i18n.t("editor:checkList.group_色带_27"), hidden: (c) => c.bgKind !== "color",
        help: i18n.t("editor:checkList.help_留空随主题令牌_var_wc_sur_45") },
      // —— 版式（与 band 族同尺；align 只 govern 标题/引导语行，条目行恒左排）——
      { key: "align", label: i18n.t("editor:checkList.label_内容对齐_13"), type: "select", group: i18n.t("editor:checkList.group_版式_28"),
        options: [
          { label: i18n.t("editor:checkList.label_居中_14"), value: "center" },
          { label: i18n.t("editor:checkList.label_左_15"), value: "left" },
        ],
        help: i18n.t("editor:checkList.help_标题_引导语的水平位置_清单条目恒左_46") },
      { key: "contentMaxWidth", label: i18n.t("editor:checkList.label_内容限宽_16"), type: "number", min: 320, max: 3840, group: i18n.t("editor:checkList.group_版式_29"),
        help: i18n.t("editor:checkList.help_与_section_band_同尺_47") },
      { key: "paddingY", label: i18n.t("editor:checkList.label_上下内边距_17"), type: "number", min: 0, max: 480, group: i18n.t("editor:checkList.group_版式_30") },
      { key: "paddingX", label: i18n.t("editor:checkList.label_左右内边距_18"), type: "number", min: 0, max: 240, group: i18n.t("editor:checkList.group_版式_31") },
    ],
  });
}
