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
    name: "数据统计带",
    icon: "monitoring",
    description:
      "营销站数据统计带：通栏色带 + 标题/引导语槽 + 数字阵列（每格 = 数字原文 + 标签，空数字条目诚实不渲染；版式随主题令牌，与 section-band/site-footer 同尺同名）",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 320 },
    minSize: { width: 640, height: 140 },
    defaultConfig: {
      title: "用数字说话",
      titleFontSize: 30,
      lead: "一组关键数据，一眼建立信任。",
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      items: [
        { value: "120+", label: "服务客户" },
        { value: "99.9%", label: "在线可用性" },
        { value: "10W+", label: "累计请求" },
        { value: "24h", label: "响应承诺" },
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
      { key: "title", label: "标题", type: "text", group: "内容", help: "留空 = 不渲染标题槽" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 12, max: 96, group: "内容" },
      { key: "lead", label: "引导语", type: "textarea", group: "内容", help: "留空 = 不渲染；换行按原样呈现" },
      { key: "leadFontSize", label: "引导语字号", type: "number", min: 10, max: 40, group: "内容" },
      { key: "titleColor", label: "标题色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-heading)" },
      { key: "leadColor", label: "引导语色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-body)" },
      { key: "items", label: "统计条目", type: "list-editor", group: "内容",
        itemLabelKey: "value", addItemLabel: "添加统计", maxItems: STAT_ITEM_LIMIT,
        itemFields: [
          { key: "value", label: "数字", type: "text", defaultValue: "100+",
            help: "原文直出（如 99.9% / 10W+ / $5M，单位量级随原文）；留空 = 该条整格不渲染（幽灵统计 = 假数字，诚实丢弃）" },
          { key: "label", label: "标签", type: "text", defaultValue: "统计标签",
            help: "数字下方的说明文字；留空 = 不渲染标签行（数字仍在）" },
        ],
        help: "每格 = 数字 + 标签，宽度自适应排带（窄屏自动折行）；数字滚动动画暂未立词（countUp 属运行时动画面，撞了再开键）" },
      // —— 色带（键名与 band 族逐字同名；裁决复用 resolveBandLook）——
      { key: "bgKind", label: "背景", type: "select", group: "色带",
        options: [
          { label: "无底（透出页面背景）", value: "none" },
          { label: "色带", value: "color" },
        ],
        help: "渐变底不立词（刀 B 同判据：页面级渐变归主题背景层）" },
      { key: "bgColor", label: "色带底色", type: "color", group: "色带", hidden: (c) => c.bgKind !== "color",
        help: "留空随主题令牌 var(--wc-surface)；半透明面板感可填 rgba(…,0.5)" },
      // —— 版式（与 band 族同尺；align 只 govern 标题/引导语行，数字格内容恒居中）——
      { key: "align", label: "内容对齐", type: "select", group: "版式",
        options: [
          { label: "居中", value: "center" },
          { label: "左", value: "left" },
        ],
        help: "标题/引导语的水平位置；数字格内容恒居中（数据带惯例，随 shared 口径）" },
      { key: "contentMaxWidth", label: "内容限宽", type: "number", min: 320, max: 3840, group: "版式",
        help: "与 section-band 同尺：通栏摆放、内容居中限宽" },
      { key: "paddingY", label: "上下内边距", type: "number", min: 0, max: 480, group: "版式" },
      { key: "paddingX", label: "左右内边距", type: "number", min: 0, max: 240, group: "版式" },
    ],
  });
}
