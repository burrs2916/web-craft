import { componentRegistry, lazy } from "../registryCore";
import {
  FEATURE_CARD_ITEM_LIMIT,
  FEATURE_COLUMN_MODES,
} from "../renderers/featureCardsShared";
import { BAND_CTA_HOVERS } from "../renderers/sectionBandShared";
import { CARD_LINK_FIELDS } from "../data/cardLink";

/** 悬停词表 = BAND_CTA_HOVERS 真源（link-button 四值），此处只贴中文标签 */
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
 * 内容卡网格（刀 C · r225 · 内容站桥接第四词）。
 *
 * 为什么是它（r220 设计单 #3 / 对账表区块层顺位 2）：role=feature-grid/pricing 现只有
 * list/container 薄承，参考站价值卡×3、ProjectCard 产品卡网格全被拆成 text 碎片堆。
 * 本件一次吃掉「数据驱动卡片网格 + 整卡可点」，hero-band 的 ctaItems 已把条目级
 * 链接契约跑通，items 是同一模式的网格版。
 *
 * 契约口径（逐字同名，需求稿 §三）：
 * - items 每项 `link/linkTarget(_self|_blank)`（照 image / hero-band ctaItems 先例）；
 *   有链 ⇒ 整卡 <a> 可点，无链 ⇒ 诚实 <div> 不造假 href。
 * - 本件不携渐变键（标题不做渐变字；四键唯一语境在 text/hero-band/section-band，
 *   此处携带只会制造第二套语境 ⇒ 违例，锁测试有 /gradient/ 零命中判据）。
 * - 色带背景不归本件（刀 B 分工：section-band 管色带版式）；卡片底/描边留空 ⇒ 主题令牌回落。
 * - 逐卡 badge/meta/accentColor/嵌 CTA 本刀不立词（对账表 r225 裁决：宁缺勿造，
 *   pill-badge 落档或真机撞出再开；整卡可点已承入口语义）。
 */
export function registerFeatureCards(): void {
  componentRegistry.register({
    type: "feature-cards",
    name: "内容卡网格",
    icon: "grid_view",
    description:
      "内容站特性/价值/定价卡网格：标题引导语槽 + 数据驱动卡片阵列（每卡 emoji 图标/标题/描述，整卡可点带链接/打开方式，无链不可点），auto-fit 响应网格或定列",
    category: "ccat_basic",
    version: "1.0.0",
    builtIn: true,
    enabled: true,
    defaultSize: { width: 1440, height: 520 },
    minSize: { width: 640, height: 200 },
    defaultConfig: {
      title: "我们能做什么",
      titleFontSize: 30,
      lead: "一句话说明这组卡片讲什么。",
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
        { icon: "⚡", title: "快速起步", desc: "模板与素材库让想法在几分钟内变成页面。", link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
        { icon: "🧩", title: "模块化区块", desc: "区块即积木：每块可独立编辑、复用与发布。", link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
        { icon: "🚀", title: "一键发布", desc: "生成静态产物，可部署到任意托管环境。", link: "", linkTarget: "_self", linkType: "url", sourceUrl: "" },
      ],
    },
    capabilities: {
      resizable: true, rotatable: false, draggable: true, connectable: false, embeddable: false,
    },
    renderer: lazy(() => import("../renderers/FeatureCardsRenderer").then(m => ({ default: m.FeatureCardsRenderer }))),
    configSchema: [
      // —— 内容（块标题/引导语照 section-band 同键同名；空槽诚实不渲染）——
      { key: "title", label: "标题", type: "text", group: "内容", help: "留空 = 不渲染标题槽" },
      { key: "titleFontSize", label: "标题字号", type: "number", min: 12, max: 96, group: "内容" },
      { key: "lead", label: "引导语", type: "textarea", group: "内容", help: "留空 = 不渲染；换行按原样呈现" },
      { key: "leadFontSize", label: "引导语字号", type: "number", min: 10, max: 40, group: "内容" },
      { key: "titleColor", label: "标题色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-heading)" },
      { key: "leadColor", label: "引导语色", type: "color", group: "内容",
        help: "留空随主题令牌 var(--wc-text-body)" },
      { key: "items", label: "卡片条目", type: "list-editor", group: "内容",
        itemLabelKey: "title", addItemLabel: "添加卡片", maxItems: FEATURE_CARD_ITEM_LIMIT,
        itemFields: [
          { key: "icon", label: "图标（emoji）", type: "text", defaultValue: "",
            help: "emoji 或单字符直接填入（如 🚀）；留空 = 不出图标槽" },
          { key: "title", label: "卡片标题", type: "text", defaultValue: "特性",
            help: "留空 = 该条整张卡不渲染（幽灵卡 = 假占位，诚实丢弃）" },
          { key: "desc", label: "描述", type: "textarea", defaultValue: "",
            help: "留空 = 不渲染描述槽；换行按原样呈现" },
          // Whole-card link: SAME four keys as card / container / link-button.
          // `hidden` receives the current item, so linkType/target/sourceUrl
          // fold away until a link is actually configured.
          ...CARD_LINK_FIELDS,
        ],
        help: "每卡 = icon+标题+描述，整卡可点（链接契约与 image/hero-band 逐字同名）；逐卡徽标/CTA 暂未开放（撞了再立词）" },
      // —— 网格 ——
      { key: "columnMode", label: "列模式", type: "select", group: "网格",
        options: COLUMN_MODE_OPTIONS,
        help: "自动适配 = 参考站 auto-fit minmax 响应网格（按卡最小宽折行）；固定列数 = 定价三列类惯例" },
      { key: "columns", label: "列数", type: "number", min: 1, max: 8, group: "网格",
        hidden: (c) => c.columnMode !== "fixed" },
      { key: "cardMinWidth", label: "卡最小宽", type: "number", min: 200, max: 640, group: "网格",
        hidden: (c) => c.columnMode !== "auto",
        help: "参考站 minmax(260px,1fr) 惯例；容器越宽列自动越多" },
      { key: "gap", label: "卡片间距", type: "number", min: 0, max: 64, group: "网格" },
      { key: "align", label: "标题对齐", type: "select", group: "网格",
        options: [
          { label: "居中", value: "center" },
          { label: "左", value: "left" },
        ],
        help: "标题/引导语位置（卡片内容随其继承）" },
      { key: "contentMaxWidth", label: "内容限宽", type: "number", min: 320, max: 3840, group: "网格",
        help: "与 section-band 同尺：通栏摆放、内容居中限宽" },
      { key: "paddingY", label: "上下内边距", type: "number", min: 0, max: 480, group: "网格" },
      { key: "paddingX", label: "左右内边距", type: "number", min: 0, max: 240, group: "网格" },
      // —— 卡片样式 ——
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
        help: "发布产物带 CSS 类规则（同 link-button 词表与出码口径）；编辑画布内不响应" },
    ],
  });
}
