import { componentRegistry, lazy } from "../registryCore";
import { BAND_GRADIENT_DIRECTION_VALUES } from "../renderers/sectionBandShared";

/** 渐变方向：值表来自 sectionBandShared（单一真源），此处只贴中文标签 */
const DIRECTION_LABELS: Record<string, string> = {
  "to-right": "从左到右",
  "to-left": "从右到左",
  "to-bottom": "从上到下",
  "to-top": "从下到上",
  "to-right-bottom": "左上到右下",
  "to-left-bottom": "右上到左下",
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
    name: "通栏版式段",
    icon: "view_agenda",
    description:
      "内容站通栏区块骨架：色带背景 + 内容居中限宽 + 标题/引导语槽（标题可渐变字、色带可留空随主题令牌）",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 420 },
    minSize: { width: 640, height: 120 },
    defaultConfig: {
      title: "版块标题",
      lead: "一段引导语，说明这个版块讲什么。",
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
      { key: "title", label: "标题", type: "text", group: "内容", help: "留空 = 不渲染标题槽" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 12, max: 96, group: "内容" },
      { key: "lead", label: "引导语", type: "textarea", group: "内容", help: "留空 = 不渲染；换行按原样呈现" },
      { key: "leadFontSize", label: "引导语字号", type: "number", min: 10, max: 40, group: "内容" },
      // —— 标题渐变（契约键唯一语境 = 标题渐变字；词表照 text 先例逐字同名）——
      { key: "gradientEnabled", label: "标题渐变字", type: "toggle", group: "标题渐变" },
      { key: "gradientFrom", label: "渐变起始色", type: "color", group: "标题渐变", hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientTo", label: "渐变终止色", type: "color", group: "标题渐变", hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientDirection", label: "渐变方向", type: "select", group: "标题渐变", hidden: (c) => c.gradientEnabled !== true,
        options: GRADIENT_DIRECTION_OPTIONS },
      // —— 颜色（留空 = 随主题令牌联动；显式填色 = 钉死）——
      { key: "titleColor", label: "标题色", type: "color", group: "颜色",
        hidden: (c) => c.gradientEnabled === true,
        help: "留空随主题令牌 var(--wc-text-heading)；开启渐变字时本项不参与" },
      { key: "leadColor", label: "引导语色", type: "color", group: "颜色",
        help: "留空随主题令牌 var(--wc-text-body)" },
      // —— 背景 ——
      { key: "bgKind", label: "背景", type: "select", group: "背景",
        options: [
          { label: "无底（透出页面背景）", value: "none" },
          { label: "色带", value: "color" },
        ],
        help: "渐变底本刀不立词：等反推真机撞到局部渐变色带再裁词表（对账 r224）" },
      { key: "bgColor", label: "色带底色", type: "color", group: "背景", hidden: (c) => c.bgKind !== "color",
        help: "留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5)" },
      // —— 分隔线 ——
      { key: "dividerEnabled", label: "底部分隔线", type: "toggle", group: "分隔线" },
      { key: "dividerColor", label: "分隔线色", type: "color", group: "分隔线", hidden: (c) => c.dividerEnabled !== true,
        help: "留空随主题令牌 var(--wc-border)" },
      // —— 版式（裁决单一事实源 sectionBandShared）——
      { key: "align", label: "内容对齐", type: "select", group: "版式",
        options: [
          { label: "居中", value: "center" },
          { label: "左", value: "left" },
        ] },
      { key: "contentMaxWidth", label: "内容限宽", type: "number", min: 320, max: 3840, group: "版式",
        help: "band 通栏、内容居中限宽（参考站 860~1000px 惯例）" },
      { key: "paddingY", label: "上下内边距", type: "number", min: 0, max: 480, group: "版式" },
      { key: "paddingX", label: "左右内边距", type: "number", min: 0, max: 240, group: "版式" },
      { key: "radius", label: "色带圆角", type: "number", min: 0, max: 96, group: "版式",
        help: "0 = 直角通栏；>0 = 半透明面板感" },
    ],
  });
}
