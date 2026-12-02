import { componentRegistry, lazy } from "../registryCore";
import { LOGO_MARQUEE_ITEM_LIMIT, LOGO_MARQUEE_DIRECTIONS } from "../renderers/logoMarqueeShared";

const DIRECTION_LABELS: Record<string, string> = {
  left: "向左",
  right: "向右",
};
const DIRECTION_OPTIONS = LOGO_MARQUEE_DIRECTIONS.map((v) => ({
  label: DIRECTION_LABELS[v] ?? v,
  value: v,
}));

/**
 * 品牌跑马灯（刀 G · r231 · 内容站桥接第七词，对账表区块层顺位 5）。
 *
 * 为什么是它（对账表 §4 裁决）：营销站「合作伙伴/客户 logo 带」高频，但 role 词表无
 * marquee 专席 ⇒ 现落 section 摊平成 section-band/container + image/text 碎片，
 * 逐枚摆不成带（无组标题槽、无色带、动画更无处表达）。本件一次吃掉「通栏色带 +
 * 标题/引导语 + logo 无缝循环带」的整块形态，版式与 band 族同尺同名（AI 已在
 * hero/section/footer/stat 上学过这套键，零新词汇负担）。
 *
 * 动画出码口径先例（词表第一枚「动画即终态组成部分」的件）：跑马灯不跑 = 没复现，
 * 与 countUp「终态静息」判据相反 ⇒ codegen 必出 @keyframes <style>（纯 CSS 无缝循环，
 * 零 JS 零 pageScripts；对账表 r231 裁决回写）。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项 `{ name, source, link, linkTarget }`：source 与 image 顶层键逐字同名
 *   （留空 = 文字 wordmark 形态，双空 = 整条诚实丢弃）；link/linkTarget 与
 *   image / hero-band ctaItems / feature-cards items 四方逐字同名，无链不出 <a>。
 * - 版式键 bgKind/bgColor/align/contentMaxWidth/paddingY/paddingX 与 band 族逐字同名
 *   （resolveBandLook 单源）；标题/引导语槽与 section-band/feature-cards/stat-band 同名。
 * - 渐变零携带 / BAND_CTA_HOVERS 词表零携带（刀 C 同判据，锁测有零命中判据）；
 *   pauseOnHover = 携链可达性必需（非 hover 装饰词汇，裁决见 shared 头注）。
 */
export function registerLogoMarquee(): void {
  componentRegistry.register({
    type: "logo-marquee",
    name: "品牌跑马灯",
    icon: "brand_metrics",
    description:
      "营销站客户/合作伙伴 logo 跑马灯：通栏色带 + 标题/引导语槽 + logo 无缝循环带（每格 = 品牌名 + 图片路径，无图落文字 wordmark，可点带链接/打开方式，无链不可点）；纯 CSS 动画，悬停可暂停",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 340 },
    minSize: { width: 640, height: 160 },
    defaultConfig: {
      title: "合作伙伴",
      titleFontSize: 30,
      lead: "",
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      items: [
        { name: "品牌 A", source: "", link: "", linkTarget: "_self" },
        { name: "品牌 B", source: "", link: "", linkTarget: "_self" },
        { name: "品牌 C", source: "", link: "", linkTarget: "_self" },
        { name: "品牌 D", source: "", link: "", linkTarget: "_self" },
        { name: "品牌 E", source: "", link: "", linkTarget: "_self" },
      ],
      direction: "left",
      duration: 30,
      gap: 48,
      logoHeight: 44,
      pauseOnHover: true,
      bgKind: "color",
      bgColor: "",
      align: "center",
      contentMaxWidth: 1000,
      paddingY: 48,
      paddingX: 48,
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/LogoMarqueeRenderer").then(m => ({ default: m.LogoMarqueeRenderer }))),
    configSchema: [
      // —— 内容（空槽诚实不渲染）——
      { key: "title", label: "标题", type: "text", group: "内容", help: "留空 = 不渲染标题槽" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 12, max: 96, group: "内容" },
      { key: "lead", label: "引导语", type: "textarea", group: "内容", help: "留空 = 不渲染；换行按原样呈现" },
      { key: "leadFontSize", label: "引导语字号", type: "number", min: 10, max: 40, group: "内容" },
      { key: "titleColor", label: "标题色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-heading)" },
      { key: "leadColor", label: "引导语色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-body)" },
      { key: "items", label: "品牌条目", type: "list-editor", group: "内容",
        itemLabelKey: "name", addItemLabel: "添加品牌", maxItems: LOGO_MARQUEE_ITEM_LIMIT,
        itemFields: [
          { key: "name", label: "品牌名", type: "text", defaultValue: "品牌",
            help: "无图时作为文字 wordmark 呈现；有图时作为 alt；与图片路径双空 = 该条整格不渲染（幽灵 logo = 假占位，诚实丢弃）" },
          { key: "source", label: "图片路径", type: "text", defaultValue: "",
            help: "与图片件 source 同口径：媒体库路径（media/…）或完整 URL；留空 = 该格落文字 wordmark" },
          { key: "link", label: "跳转链接", type: "text", defaultValue: "",
            help: "站内页填路径（如 /partners）；外链填完整地址；留空 = 该格不可点（诚实外观）" },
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
        ],
        help: "每格 = logo 图（或品牌名 wordmark），可点带链接（契约与 image/hero-band/feature-cards 逐字同名）；带尾自动接一份无缝循环，不占配置" },
      // —— 跑马灯动画（词表首枚动画件；纯 CSS 零 JS）——
      { key: "direction", label: "滚动方向", type: "select", group: "跑马灯",
        options: DIRECTION_OPTIONS,
        help: "右滚 = 同一份 @keyframes 倒放（animation-direction:reverse），零第二套动画" },
      { key: "duration", label: "循环时长（秒）", type: "number", min: 8, max: 120, group: "跑马灯",
        help: "走完一整份 logo 带的时长；越小越快，30 = 合作带惯例节奏" },
      { key: "gap", label: "logo 间距", type: "number", min: 0, max: 120, group: "跑马灯",
        help: "落格右外边距（无缝循环的数学前提：轨道总宽恰为两份拷贝）" },
      { key: "logoHeight", label: "logo 高度", type: "number", min: 16, max: 120, group: "跑马灯",
        help: "全带恒定高、宽按比例（合作墙单尺惯例）；wordmark 文字格不受影响" },
      { key: "pauseOnHover", label: "悬停暂停", type: "toggle", group: "跑马灯",
        help: "鼠标移入暂停（带链接时点得到的前提）；发布产物同款类规则" },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: "背景", type: "select", group: "色带",
        options: [
          { label: "无底（透出页面背景）", value: "none" },
          { label: "色带", value: "color" },
        ],
        help: "渐变底不立词（刀 B 同判据：页面级渐变归主题背景层）" },
      { key: "bgColor", label: "色带底色", type: "color", group: "色带", hidden: (c) => c.bgKind !== "color",
        help: "留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5)" },
      // —— 版式（与 band 族同尺；align 只 govern 标题/引导语行，跑马灯带恒满视口宽）——
      { key: "align", label: "内容对齐", type: "select", group: "版式",
        options: [
          { label: "居中", value: "center" },
          { label: "左", value: "left" },
        ],
        help: "标题/引导语的水平位置；跑马灯带随内容限宽满铺" },
      { key: "contentMaxWidth", label: "内容限宽", type: "number", min: 320, max: 3840, group: "版式",
        help: "与 section-band 同尺：通栏摆放、内容居中限宽（跑马灯视口在限宽内）" },
      { key: "paddingY", label: "上下内边距", type: "number", min: 0, max: 480, group: "版式" },
      { key: "paddingX", label: "左右内边距", type: "number", min: 0, max: 240, group: "版式" },
    ],
  });
}
