import { componentRegistry, lazy } from "../registryCore";
import {
  BAND_CTA_VARIANTS,
  BAND_CTA_HOVERS,
  BAND_GRADIENT_DIRECTION_VALUES,
} from "../renderers/sectionBandShared";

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

/** CTA 风格词表 = link-button 先例逐字同名（值取 shared 真源，四风格同预设） */
const CTA_VARIANT_LABELS: Record<string, string> = {
  primary: "实心主色",
  secondary: "浅底强调",
  outline: "描边",
  ghost: "幽灵",
};
const CTA_VARIANT_OPTIONS = BAND_CTA_VARIANTS.map((v) => ({
  label: CTA_VARIANT_LABELS[v] ?? v,
  value: v,
}));
const CTA_HOVER_LABELS: Record<string, string> = {
  none: "无",
  lift: "上浮",
  glow: "辉光",
  liftGlow: "上浮+辉光",
};
const CTA_HOVER_OPTIONS = BAND_CTA_HOVERS.map((v) => ({
  label: CTA_HOVER_LABELS[v] ?? v,
  value: v,
}));

/**
 * 主视觉段（刀 B · r224 · 内容站桥接第三词，与 section-band 同轮配套）。
 *
 * 为什么是它（r220 设计单 #2）：role=hero 有专席但白名单只有 container/text/image，
 * 参考站首页 hero ≈ 40 行结构 + 详情页 60 行，全部拆成碎片堆。本件一次吃掉
 * badge 胶囊 → 渐变字大标题 → 副标题 → 描述 → CTA 按钮组 的五槽版式。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - ctaItems 每项携带 `link/linkTarget(_self|_blank)`（照 image/link-button 先例），
 *   外观逐条走 resolveLinkButtonLook（刀 107 单源）；无链诚实渲染不可点 span。
 * - 顶层渐变契约键 `gradientEnabled/From/To/Direction` 的唯一语境 = **标题渐变字**
 *   （参考站 hero 签名）；嵌卡 CTA 的逐项渐变、右图/底图槽本刀不立词
 *   （对账表 r224 裁决：等真机撞出证据再开，宁缺勿造）。
 */
export function registerHeroBand(): void {
  componentRegistry.register({
    type: "hero-band",
    name: "主视觉段",
    icon: "public",
    description:
      "内容站首屏主视觉：徽章胶囊 + 渐变字标题 + 副标题 + 描述 + CTA 按钮组（每钮带链接/打开方式，无链不可点），通栏色带可透出页面背景",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 560 },
    minSize: { width: 640, height: 240 },
    defaultConfig: {
      badgeText: "",
      title: "把创意做成产品",
      titleFontSize: 48,
      subtitleFontSize: 20,
      subtitle: "一句话讲清这个产品是什么",
      description: "两到三行描述：给谁用、解决什么、凭什么不一样。",
      descriptionFontSize: 15,
      gradientEnabled: false,
      gradientFrom: "#fbbf24",
      gradientTo: "#ef9f27",
      gradientDirection: "to-right",
      titleColor: "",
      subtitleColor: "",
      descriptionColor: "",
      ctaItems: [
        { text: "开始了解", link: "", linkTarget: "_self", variant: "primary" },
        { text: "查看项目", link: "", linkTarget: "_self", variant: "outline" },
      ],
      ctaGap: 16,
      ctaHoverEffect: "liftGlow",
      bgKind: "none",
      bgColor: "",
      align: "center",
      contentMaxWidth: 1120,
      paddingY: 96,
      paddingX: 48,
      radius: 0,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/HeroBandRenderer").then(m => ({ default: m.HeroBandRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "badgeText", label: "徽章文字", type: "text", group: "内容",
        placeholder: "如 🚀 新项目", help: "标题上方的小胶囊（emoji 直接打进文字即可）；留空 = 不渲染" },
      { key: "title", label: "主标题", type: "text", group: "内容", help: "留空 = 不渲染标题槽" },
      { key: "titleFontSize", label: "主标题字号", type: "number", min: 16, max: 120, group: "内容" },
      { key: "subtitle", label: "副标题", type: "text", group: "内容", help: "留空 = 不渲染" },
      { key: "subtitleFontSize", label: "副标题字号", type: "number", min: 12, max: 64, group: "内容" },
      { key: "description", label: "描述", type: "textarea", group: "内容", help: "留空 = 不渲染；换行按原样呈现" },
      { key: "descriptionFontSize", label: "描述字号", type: "number", min: 10, max: 40, group: "内容" },
      // —— 标题渐变（契约键唯一语境 = 标题渐变字；词表照 text 先例逐字同名）——
      { key: "gradientEnabled", label: "标题渐变字", type: "toggle", group: "标题渐变" },
      { key: "gradientFrom", label: "渐变起始色", type: "color", group: "标题渐变", hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientTo", label: "渐变终止色", type: "color", group: "标题渐变", hidden: (c) => c.gradientEnabled !== true },
      { key: "gradientDirection", label: "渐变方向", type: "select", group: "标题渐变", hidden: (c) => c.gradientEnabled !== true,
        options: GRADIENT_DIRECTION_OPTIONS },
      // —— 链接（CTA 组 = 内嵌 link-button，契约键落每项）——
      { key: "ctaItems", label: "CTA 按钮组", type: "list-editor", group: "链接",
        itemLabelKey: "text", addItemLabel: "添加按钮", maxItems: 4,
        itemFields: [
          { key: "text", label: "按钮文字", type: "text", defaultValue: "按钮" },
          { key: "link", label: "跳转链接", type: "text", defaultValue: "",
            help: "站内页填路径（如 /projects）；外链填完整地址；留空 = 该钮不可点（诚实外观）" },
          { key: "linkTarget", label: "打开方式", type: "select", defaultValue: "_self",
            options: [
              { label: "当前页", value: "_self" },
              { label: "新窗口", value: "_blank" },
            ] },
          // 视图收口（2026-11-19）：站内页面=切视图，与 cardLink 四键契约同词汇
          { key: "linkType", label: "链接类型", type: "select", defaultValue: "url", options: [
            { label: "站内页面（切视图）", value: "page" },
            { label: "外部链接", value: "url" },
            { label: "锚点滚动", value: "anchor" },
          ] },
          { key: "sourceUrl", label: "源站 URL", type: "text", defaultValue: "", hidden: () => true,
            help: "反推溯源字段（面板恒隐藏）：目标视图缺失时发布端回退到此真实地址" },
          { key: "variant", label: "风格", type: "select", defaultValue: "primary",
            options: CTA_VARIANT_OPTIONS },
        ],
        help: "每钮 = 一枚内嵌 link-button（外观共用刀 107 裁决，链接契约逐字同名）；渐变底暂未开放，需要时改用独立 link-button 件" },
      { key: "ctaGap", label: "按钮间距", type: "number", min: 0, max: 64, group: "链接" },
      { key: "ctaHoverEffect", label: "按钮悬停", type: "select", group: "链接",
        options: CTA_HOVER_OPTIONS,
        help: "发布产物带 CSS 类规则（同 link-button 口径）；编辑画布内不响应" },
      // —— 颜色（留空 = 随主题令牌联动）——
      { key: "titleColor", label: "主标题色", type: "color", group: "颜色",
        hidden: (c) => c.gradientEnabled === true,
        help: "留空随主题令牌 var(--wc-text-heading)；开启渐变字时本项不参与" },
      { key: "subtitleColor", label: "副标题色", type: "color", group: "颜色",
        help: "留空随主题令牌 var(--wc-text-body)" },
      { key: "descriptionColor", label: "描述色", type: "color", group: "颜色",
        help: "留空随主题令牌 var(--wc-text-muted)" },
      // —— 背景 ——
      { key: "bgKind", label: "背景", type: "select", group: "背景",
        options: [
          { label: "无底（透出页面背景）", value: "none" },
          { label: "色带", value: "color" },
        ],
        help: "参考站 hero 常直接坐在页面级深色渐变底上（主题背景层负责），band 本身默认无底" },
      { key: "bgColor", label: "色带底色", type: "color", group: "背景", hidden: (c) => c.bgKind !== "color",
        help: "留空随主题令牌 var(--wc-surface)" },
      // —— 版式（裁决单一事实源 sectionBandShared）——
      { key: "align", label: "内容对齐", type: "select", group: "版式",
        options: [
          { label: "居中", value: "center" },
          { label: "左", value: "left" },
        ] },
      { key: "contentMaxWidth", label: "内容限宽", type: "number", min: 320, max: 3840, group: "版式" },
      { key: "paddingY", label: "上下内边距", type: "number", min: 0, max: 480, group: "版式" },
      { key: "paddingX", label: "左右内边距", type: "number", min: 0, max: 240, group: "版式" },
      { key: "radius", label: "色带圆角", type: "number", min: 0, max: 96, group: "版式" },
    ],
  });
}
