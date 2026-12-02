/**
 * 文章列表卡共用裁决（刀 I · r233 · 三处同构的单一事实源）。
 * article-list-card 的画布渲染器与 codegen 的外观裁决必须全部从这里取 —— 照
 * featureCardsShared / testimonialWallShared 先例；parity 由测试锁（article-list-card.test.ts）。
 *
 * 契约口径（需求稿 §三，逐字同名）：
 * - **版式与卡片键全部复用 featureCardsShared**（resolveFeatureCardsLook /
 *   featureGridTemplateColumns / featureCardCss / FEATURE_CARD_* 常量）：本件与
 *   feature-cards 同属「数据驱动卡片网格」族，列模式/列数/卡最小宽/格距/卡底/圆角/
 *   内距/描边/悬停/限宽/padding/align 逐字同名同尺 ⇒ 零新键、零第二把尺。
 *   色带背景不归本件（刀 B 分工：section-band 地盘，feature-cards 同款纯内容件）。
 * - items 每项 `{ title, excerpt, date, tag, link, linkTarget }`：
 *   ① `title` = 卡标题（trim 后原文）；空 ⇒ 整条丢弃（幽灵卡防线 = 幽灵统计/幽灵证言
 *      同款 —— 无标题的文章卡是假卡，链接入口失去语义锚点）；
 *   ② `excerpt` = 摘要（trim 后原文，内部换行保留，发布态 pre-wrap 随原文）；空 ⇒ 不出该段；
 *   ③ `date` = 日期**文字原文直出**（"2026-11-03" / "3天前" 等终态形态多样 ⇒ 不拆
 *      年/月/日键 = stat value 同判据；不装 <time datetime> = 反推不产机器可读语义，
 *      造 datetime = 假造属性）；空 ⇒ 不出该段；
 *   ④ `tag` = 分类/标签**文字槽**（单条一段）；空 ⇒ 不出该段；胶囊描边/底色形态不立
 *      （pill-badge 地盘，r225「逐卡 badge 撞了再开」在本件的条目级兑现位）；
 *   ⑤ `link`/`linkTarget(_self|_blank)` = 与 image / hero-band ctaItems / feature-cards
 *      items / site-footer 链接**逐字同名**（第五方）；整卡可点 = 文章卡→详情页是站内
 *      导航的 DOM 终态稳定事实（feature-cards 同判据）；无链 ⇒ 诚实不可点。
 * - 格内恒左排（testimonial 同款族件恒定排向裁决：band align 只 govern 标题/引导语行，
 *   摘要长文阅读方向恒左）；meta 行恒尾置（tag→date 恒定序，版式键不立，撞了再开）。
 * - 本件**不立**：卡面图槽（对账表 r232 预判契约 = 卡面文字槽 + 链接；媒体由 image 件
 *   单摆承位，r224 hero 右图槽 / r229 footer logo 槽同判据）；多标签/作者/头像/分页
 *   （真机撞出再开）；逐段字号颜色键（常量单源）。
 */
import { BAND_TOKEN_COLORS } from "./sectionBandShared";
import { normalizeCardLink, type CardLinkType } from "../data/cardLink";

// ───────────────────────── 条目解析（items 双形态先例） ─────────────────────────

export interface ArticleListItem {
  /** 卡标题（空 ⇒ 整条丢弃 —— 幽灵卡防线） */
  title: string;
  /** 摘要（空 ⇒ 不出该段；内部换行保留） */
  excerpt: string;
  /** 日期文字原文（不装配、不 datetime 化）；空 ⇒ 不出该段 */
  date: string;
  /** 分类/标签文字（单段）；空 ⇒ 不出该段 */
  tag: string;
  /** 跳转链接（与 image/hero-band/feature-cards/footer 逐字同名）；空 ⇒ 整卡不可点 */
  link: string;
  /** 打开方式（闭合枚举 _self|_blank；越界落 _self） */
  linkTarget: "_self" | "_blank";
  /** Same four-key link contract as card / feature-cards / container. */
  linkType: CardLinkType;
  sourceUrl: string;
}

/**
 * items 解析：数组 | JSON 串双形态同解（parseFeatureCardItems / parseTestimonialWallItems 同款）。
 * 诚实口径：解析不出数组 ⇒ 空（宁可不画文章列表，不造假条目）；title 为空的条目 ⇒ 丢弃；
 * 各键取 trim 后原文（纯空白 = 无该段，不占假位；excerpt 内部换行保留）。
 */
export function parseArticleListItems(input: unknown): ArticleListItem[] {
  let arr: unknown[] | null = null;
  if (Array.isArray(input)) {
    arr = input;
  } else if (typeof input === "string" && input.trim().startsWith("[")) {
    try {
      const parsed = JSON.parse(input);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = null;
    }
  }
  if (!arr) return [];
  const out: ArticleListItem[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const title = String(item.title ?? "").trim();
    if (title === "") continue;
    const cl = normalizeCardLink(item);
    out.push({
      title,
      excerpt: String(item.excerpt ?? "").trim(),
      date: String(item.date ?? "").trim(),
      tag: String(item.tag ?? "").trim(),
      link: String(item.link ?? "").trim(),
      linkTarget: String(item.linkTarget ?? "_self") === "_blank" ? "_blank" : "_self",
      linkType: cl.linkType,
      sourceUrl: cl.sourceUrl,
    });
  }
  return out;
}

// ───────────────────────── meta 行常量（单源；逐段字号/颜色键不立，撞了再开） ─────────────────────────

/** meta 字号 = 12：与 testimonial role 行同尺（次级信息刻度，零新数值） */
export const ARTICLE_META_FONT_SIZE = 12;
/** meta 色 = 次要令牌（tag/date 都是元信息，取 muted 不取 body） */
export const ARTICLE_META_COLOR = BAND_TOKEN_COLORS.muted;
/** meta 行内 tag↔date 横排间隙 = 8：与 feature-cards 卡内纵隙同尺 */
export const ARTICLE_META_GAP = 8;

/**
 * meta 行 CSS（codegen 直出；渲染器同值走 sx —— 值单源、载体随端）。
 * tag/date 各自非空才出（见 codegen/渲染器）；两者全空 ⇒ 整行不出。
 */
export function articleMetaCss(): string {
  return [
    "display:flex",
    "flex-wrap:wrap",
    "align-items:center",
    `gap:${ARTICLE_META_GAP}px`,
    "min-width:0",
  ].join(";");
}
