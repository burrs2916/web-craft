import { componentRegistry, lazy } from "../registryCore";
import {
  FEATURE_CARD_ITEM_LIMIT,
  FEATURE_COLUMN_MODES,
} from "../renderers/featureCardsShared";
import { BAND_CTA_HOVERS } from "../renderers/sectionBandShared";
import { CARD_LINK_FIELDS } from "../data/cardLink";

/** 悬停词表 = BAND_CTA_HOVERS 真源（link-button 四值），此处只贴中文标签（feature-cards 同款） */
const HOVER_LABELS: Record<string, string> = {
  none: "无",
  lift: "上浮",
  glow: "辉光",
  liftGlow: "上浮+辉光",
};
const HOVER_OPTIONS = BAND_CTA_HOVERS.map((v) => ({
  label: HOVER_LABELS[v] ?? v,
  value: v,
}));
const COLUMN_MODE_LABELS: Record<string, string> = {
  auto: "自动适配（响应网格）",
  fixed: "固定列数",
};
const COLUMN_MODE_OPTIONS = FEATURE_COLUMN_MODES.map((v) => ({
  label: COLUMN_MODE_LABELS[v] ?? v,
  value: v,
}));

/**
 * 文章列表卡（刀 I · r233 · 内容站桥接第九词）。
 *
 * 为什么是它（对账表区块层顺位 9）：role=list 专席现裸承（list/table 无卡语义），
 * 博客/资讯页的文章卡阵列（标题+摘要+日期/标签+入口）被拆成 text 碎片堆。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项 `{ title, excerpt, date, tag, link, linkTarget }`：
 *   有链 ⇒ 整卡 <a> 可点（文章卡→详情页 = 站内导航的 DOM 终态稳定事实，feature-cards
 *   同判据）；无链 ⇒ 诚实 <div> 不造假 href。date 文字原文直出（不拆键、不 datetime 化）。
 * - **版式/卡片键与 feature-cards 逐字同名**（同一把尺：columnMode/columns/cardMinWidth/
 *   gap/cardBg/cardRadius/cardPadding/cardBorderColor/cardBorderWidth/cardHoverEffect +
 *   align/contentMaxWidth/paddingY/paddingX + 标题/引导语六槽），外观裁决复用
 *   featureCardsShared，零第二把尺；色带背景不归本件（刀 B 分工：section-band 地盘）。
 * - 本件不立：卡面图槽（预判契约 = 卡面文字槽 + 链接；媒体由 image 件单摆，r224/r229
 *   同判据）；多标签/胶囊形态（pill-badge 地盘）；作者/头像/分页（真机撞出再开）。
 */
export function registerArticleListCard(): void {
  componentRegistry.register({
    type: "article-list-card",
    name: "文章列表卡",
    icon: "article",
    description:
      "内容站博客/资讯文章列表：标题引导语槽 + 数据驱动文章卡阵列（每卡 标题/摘要/日期/标签，整卡可点带链接/打开方式，无链不可点），auto-fit 响应网格或定列",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 520 },
    minSize: { width: 640, height: 200 },
    defaultConfig: {
      title: "最新文章",
      titleFontSize: 30,
      lead: "资讯、教程与案例。",
      leadFontSize: 15,
      titleColor: "",
      leadColor: "",
      align: "center",
      contentMaxWidth: 1000,
      paddingY: 24,
      paddingX: 24,
      columnMode: "auto",
      columns: 3,
      cardMinWidth: 260,
      gap: 20,
      cardBg: "",
      cardRadius: 16,
      cardPadding: 20,
      cardBorderColor: "",
      cardBorderWidth: 1,
      cardHoverEffect: "liftGlow",
      items: [
        { title: "把网站复现成可编辑组件", excerpt: "从 DOM 终态到组件词表的映射思路与取舍。", date: "2026-11-01", tag: "产品", link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
        { title: "双轨推进的节奏", excerpt: "一次一刀：反推工作站与网站编辑如何互相供词。", date: "2026-10-28", tag: "工程", link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
        { title: "三处同构纪律", excerpt: "注册、画布、导出码共用一份外观裁决的实践记录。", date: "2026-10-20", tag: "工程", link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
      ],
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/ArticleListCardRenderer").then(m => ({ default: m.ArticleListCardRenderer }))),
    configSchema: [
      // —— 内容（块标题/引导语照 feature-cards/section-band 同键同名；空槽诚实不渲染）——
      { key: "title", label: "标题", type: "text", group: "内容", help: "留空 = 不渲染标题槽" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 12, max: 96, group: "内容" },
      { key: "lead", label: "引导语", type: "textarea", group: "内容", help: "留空 = 不渲染；换行按原样呈现" },
      { key: "leadFontSize", label: "引导语字号", type: "number", min: 10, max: 40, group: "内容" },
      { key: "titleColor", label: "标题色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-heading)" },
      { key: "leadColor", label: "引导语色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-body)" },
      { key: "items", label: "文章条目", type: "list-editor", group: "内容",
        itemLabelKey: "title", addItemLabel: "添加文章", maxItems: FEATURE_CARD_ITEM_LIMIT,
        itemFields: [
          { key: "title", label: "文章标题", type: "text", defaultValue: "文章标题",
            help: "留空 = 该条整张卡不渲染（幽灵卡 = 假入口，诚实丢弃）" },
          { key: "excerpt", label: "摘要", type: "textarea", defaultValue: "",
            help: "留空 = 不渲染摘要段；换行按原样呈现" },
          { key: "date", label: "日期", type: "text", defaultValue: "",
            help: "文字原文直出（如 2026-11-03 / 3天前）；留空 = 不显示" },
          { key: "tag", label: "标签", type: "text", defaultValue: "",
            help: "分类/标签文字（单段）；留空 = 不显示；胶囊形态暂未开放（撞了再立词）" },
          // Whole-card link: SAME four keys as card / feature-cards / container.
          ...CARD_LINK_FIELDS,
        ],
        help: "每卡 = 标题+摘要+标签/日期行，整卡可点（链接契约与 image/hero-band/feature-cards 逐字同名）；卡面图/多标签形态暂未开放（撞了再立词）" },
      // —— 网格（与 feature-cards 同键同名同尺）——
      { key: "columnMode", label: "列模式", type: "select", group: "网格",
        options: COLUMN_MODE_OPTIONS,
        help: "自动适配 = auto-fit minmax 响应网格（按卡最小宽折行）；固定列数 = 三列资讯墙类惯例" },
      { key: "columns", label: "列数", type: "number", min: 1, max: 8, group: "网格",
        hidden: (c) => c.columnMode !== "fixed" },
      { key: "cardMinWidth", label: "卡最小宽", type: "number", min: 200, max: 640, group: "网格",
        hidden: (c) => c.columnMode !== "auto",
        help: "与 feature-cards 同尺 minmax(260px,1fr)；容器越宽列自动越多" },
      { key: "gap", label: "卡片间距", type: "number", min: 0, max: 64, group: "网格" },
      { key: "align", label: "标题对齐", type: "select", group: "网格",
        options: [
          { label: "居中", value: "center" },
          { label: "左", value: "left" },
        ],
        help: "标题/引导语位置（卡内文字恒左排 = 长文阅读方向，testimonial 同款裁决）" },
      { key: "contentMaxWidth", label: "内容限宽", type: "number", min: 320, max: 3840, group: "网格",
        help: "与 section-band/feature-cards 同尺：通栏摆放、内容居中限宽" },
      { key: "paddingY", label: "上下内边距", type: "number", min: 0, max: 480, group: "网格" },
      { key: "paddingX", label: "左右内边距", type: "number", min: 0, max: 240, group: "网格" },
      // —— 卡片样式（与 feature-cards 同键同名同尺）——
      { key: "cardBg", label: "卡片底色", type: "color", group: "卡片样式",
        help: "留空随主题令牌 var(--wc-surface)；半透面板感可填 rgba(…,0.5)" },
      { key: "cardRadius", label: "卡片圆角", type: "number", min: 0, max: 48, group: "卡片样式" },
      { key: "cardPadding", label: "卡片内边距", type: "number", min: 0, max: 64, group: "卡片样式" },
      { key: "cardBorderColor", label: "卡片描边色", type: "color", group: "卡片样式",
        hidden: (c) => Number(c.cardBorderWidth ?? 1) <= 0,
        help: "留空随主题令牌 var(--wc-border)" },
      { key: "cardBorderWidth", label: "卡片描边宽", type: "number", min: 0, max: 8, group: "卡片样式",
        help: "0 = 不画描边" },
      { key: "cardHoverEffect", label: "卡片悬停", type: "select", group: "卡片样式",
        options: HOVER_OPTIONS,
        help: "发布产物带 CSS 类规则（同 feature-cards 词表与出码口径）；编辑画布内不响应" },
    ],
  });
}
