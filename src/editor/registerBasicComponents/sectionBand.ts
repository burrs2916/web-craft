import i18n from "../../core/i18n";
import { componentRegistry, lazy } from "../registryCore";
import { BAND_GRADIENT_DIRECTION_VALUES } from "../renderers/sectionBandShared";

/** 渐变方向：值表来自 sectionBandShared（单一真源），此处只贴中文标签 */
const DIRECTION_LABELS: Record<string, string> = {
  "to-right": i18n.t("editor:sectionBand.s_1"),
  "to-left": i18n.t("editor:sectionBand.s_2"),
  "to-bottom": i18n.t("editor:sectionBand.s_3"),
  "to-top": i18n.t("editor:sectionBand.s_4"),
  "to-right-bottom": i18n.t("editor:sectionBand.s_5"),
  "to-left-bottom": i18n.t("editor:sectionBand.s_6"),
};
const GRADIENT_DIRECTION_OPTIONS = BAND_GRADIENT_DIRECTION_VALUES.map((v) => ({
  label: DIRECTION_LABELS[v] ?? v,
  value: v,
}));

/**
 * 通栏版式段（刀 B · r224 · 内容站桥接第二词，与 hero-band 同轮配套）。
 *
 * 为什么是它（r220 设计单 #4）：内容站骨架 = section-band × N 纵堆（通栏背景 +
 * 内容居中限宽 + 内建 title/lead 槽）；此前 role=section 只能落 container 壳 +
 * text 碎片堆，「通栏色带」无语义件 ⇒ AI 装配一眼拼凑感。
 *
 * 契约口径：
 * - 渐变契约键 gradientEnabled/From/To/Direction 的**唯一语境 = 标题渐变字**（照 text 先例，
 *   枚举与其逐字同名）；渐变底本刀不立词（对账表裁决，等真机撞出证据再开）。
 * - 色值留空 = 随主题令牌（var(--wc-*) 回落，link-button customBg 同款先例）。
 * - 版式裁决全部在 sectionBandShared（与 codegen 单一事实源）。
 */
export function registerSectionBand(): void {
  componentRegistry.register({
    type: "section-band",
    name: i18n.t("editor:sectionBand.name_通栏版式段_45"),
    icon: "view_agenda",
    description: i18n.t("editor:sectionBand.description_内容站通栏区块骨架_色带背景_内容居_44"),
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 420 },
    minSize: { width: 640, height: 120 },
    defaultConfig: {
      title: i18n.t("editor:sectionBand.title_版块标题_43"),
      lead: i18n.t("editor:sectionBand.lead_7"),
      titleFontSize: 30,
      leadFontSize: 15,
      gradientEnabled: false,
      gradientFrom: "#fbbf24",
      gradientTo: "#ef9f27",
      gradientDirection: "to-right",
      titleColor: "",
      leadColor: "",
      bgKind: "color",
      bgColor: "",
      dividerEnabled: false,
      dividerColor: "",
      align: "center",
      contentMaxWidth: 1000,
      paddingY: 72,
      paddingX: 48,
      radius: 0,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/SectionBandRenderer").then(m => ({ default: m.SectionBandRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "title", label: i18n.t("editor:sectionBand.label_标题_1"), type: "text", group: i18n.t("editor:sectionBand.group_内容_24"), help: i18n.t("editor:sectionBand.help_留空_不渲染标题槽_46") },
      { key: "titleFontSize", label: i18n.t("editor:sectionBand.label_标题字号_2"), type: "number", min: 12, max: 96, group: i18n.t("editor:sectionBand.group_内容_25") },
      { key: "lead", label: i18n.t("editor:sectionBand.label_引导语_3"), type: "textarea", group: i18n.t("editor:sectionBand.group_内容_26"), help: i18n.t("editor:sectionBand.help_留空_不渲染_换行按原样呈现_47") },
      { key: "leadFontSize", label: i18n.t("editor:sectionBand.label_引导语字号_4"), type: "number", min: 10, max: 40, group: i18n.t("editor:sectionBand.group_内容_27") },
      // —— 标题渐变（契约键唯一语境 = 标题渐变字；词表照 text 先例逐字同名）——
      { key: "gradientEnabled", label: i18n.t("editor:sectionBand.label_标题渐变字_5"), type: "toggle", group: i18n.t("editor:sectionBand.group_标题渐变_28") },
      { key: "gradientFrom", label: i18n.t("editor:sectionBand.label_渐变起始色_6"), type: "color", group: i18n.t("editor:sectionBand.group_标题渐变_29"), hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientTo", label: i18n.t("editor:sectionBand.label_渐变终止色_7"), type: "color", group: i18n.t("editor:sectionBand.group_标题渐变_30"), hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientDirection", label: i18n.t("editor:sectionBand.label_渐变方向_8"), type: "select", group: i18n.t("editor:sectionBand.group_标题渐变_31"), hidden: (c) => c.gradientEnabled !== true,
        options: GRADIENT_DIRECTION_OPTIONS },
      // —— 颜色（留空 = 随主题令牌联动；显式填色 = 钉死）——
      { key: "titleColor", label: i18n.t("editor:sectionBand.label_标题色_9"), type: "color", group: i18n.t("editor:sectionBand.group_颜色_32"),
        hidden: (c) => c.gradientEnabled === true,
        help: i18n.t("editor:sectionBand.help_留空随主题令牌_var_wc_tex_48") },
      { key: "leadColor", label: i18n.t("editor:sectionBand.label_引导语色_10"), type: "color", group: i18n.t("editor:sectionBand.group_颜色_33"),
        help: i18n.t("editor:sectionBand.help_留空随主题令牌_var_wc_tex_49") },
      // —— 背景 ——
      { key: "bgKind", label: i18n.t("editor:sectionBand.label_背景_11"), type: "select", group: i18n.t("editor:sectionBand.group_背景_34"),
        options: [
          { label: i18n.t("editor:sectionBand.label_无底_透出页面背景_12"), value: "none" },
          { label: i18n.t("editor:sectionBand.label_色带_13"), value: "color" },
        ],
        help: i18n.t("editor:sectionBand.help_渐变底本刀不立词_等反推真机撞到局部_50") },
      { key: "bgColor", label: i18n.t("editor:sectionBand.label_色带底色_14"), type: "color", group: i18n.t("editor:sectionBand.group_背景_35"), hidden: (c) => c.bgKind !== "color",
        help: i18n.t("editor:sectionBand.help_留空随主题令牌_var_wc_sur_51") },
      // —— 分隔线 ——
      { key: "dividerEnabled", label: i18n.t("editor:sectionBand.label_底部分隔线_15"), type: "toggle", group: i18n.t("editor:sectionBand.group_分隔线_36") },
      { key: "dividerColor", label: i18n.t("editor:sectionBand.label_分隔线色_16"), type: "color", group: i18n.t("editor:sectionBand.group_分隔线_37"), hidden: (c) => c.dividerEnabled !== true,
        help: i18n.t("editor:sectionBand.help_留空随主题令牌_var_wc_bor_52") },
      // —— 版式（裁决单一事实源 sectionBandShared）——
      { key: "align", label: i18n.t("editor:sectionBand.label_内容对齐_17"), type: "select", group: i18n.t("editor:sectionBand.group_版式_38"),
        options: [
          { label: i18n.t("editor:sectionBand.label_居中_18"), value: "center" },
          { label: i18n.t("editor:sectionBand.label_左_19"), value: "left" },
        ] },
      { key: "contentMaxWidth", label: i18n.t("editor:sectionBand.label_内容限宽_20"), type: "number", min: 320, max: 3840, group: i18n.t("editor:sectionBand.group_版式_39"),
        help: i18n.t("editor:sectionBand.help_band_通栏_内容居中限宽_参考站_53") },
      { key: "paddingY", label: i18n.t("editor:sectionBand.label_上下内边距_21"), type: "number", min: 0, max: 480, group: i18n.t("editor:sectionBand.group_版式_40") },
      { key: "paddingX", label: i18n.t("editor:sectionBand.label_左右内边距_22"), type: "number", min: 0, max: 240, group: i18n.t("editor:sectionBand.group_版式_41") },
      { key: "radius", label: i18n.t("editor:sectionBand.label_色带圆角_23"), type: "number", min: 0, max: 96, group: i18n.t("editor:sectionBand.group_版式_42"),
        help: i18n.t("editor:sectionBand.help_0_直角通栏_0_半透明面板感_54") },
    ],
  });
}
