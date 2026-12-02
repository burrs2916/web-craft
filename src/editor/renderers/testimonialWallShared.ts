/**
 * 证言墙共用裁决（刀 H · r232 · 三处同构的单一事实源）。
 * testimonial-wall 的画布渲染器与 codegen 的外观裁决必须全部从这里取 —— 照
 * linkButtonShared / sectionBandShared / featureCardsShared / siteFooterShared /
 * statBandShared / logoMarqueeShared 先例；parity 由测试锁（testimonial-wall.test.ts）。
 *
 * 契约口径（需求稿 §三，逐字同名）：
 * - 版式键与 band 族**逐字同名**：bgKind(none|color)/bgColor/align(left|center)/
 *   contentMaxWidth/paddingY/paddingX 直接复用 resolveBandLook（bandClamp 同尺）；
 *   标题/引导语槽键与 section-band / stat-band / logo-marquee 同名（title/titleFontSize/
 *   lead/leadFontSize/titleColor/leadColor，字号夹取同 12–96 / 10–40 两把尺）。
 * - items 每项 `{ text, name, role, source }`：
 *   ① `text` = 引文正文（trim 后原文；发布态 pre-wrap 随原文换行）；空 ⇒ 整条丢弃
 *      （幽灵证言防线 = 幽灵统计/幽灵卡/幽灵链同款 —— 空引文的卡是假卡）；
 *   ② `name`/`role` = 署名者姓名/身份职务，空 ⇒ 不出该子行；
 *   ③ `source` = 头像媒体路径键，与 image 顶层 `config.source` **逐字同名同口径**
 *      （logo-marquee 条目级先例：media/… 相对路径或完整 URL 原文直出；
 *      ItemFieldControl 无 file 型 ⇒ 条目级 text 录入，值口径不变）；
 *      空 ⇒ 诚实不画头像，**不造首字母盘**（首字母 = 目标站没有的视觉元素）。
 * - 本件**链接零携带 / 渐变零携带 / hover 零携带 / 星级零携带 / 列与卡面键零携带**
 *   （宁缺勿造）：
 *   ①证言条目挂链不是反推 DOM 终态的稳定事实（对账表 r231 §4 预判、本刀按证据复核），
 *     立 link 契约 = 造没有生产者的词；入口场景由 section-band/feature-cards 承位；
 *   ②渐变四键唯一语境 = 标题渐变字（text/hero-band/section-band 先例），本件标题不做
 *     渐变字（刀 C/F/G 同判据，锁有 /gradient/i 零命中判据）；
 *   ③BAND_CTA_HOVERS 是卡·钮上浮词表；本件零链接 ⇒ 零可点语义 ⇒ 零 hover 语义；
 *   ④星级评分 = form-rate 的数值刻度词表（1–5 值域），条目内嵌 rating = 造第二套评分
 *     词汇；且反推终态里星标多为 icon font/SVG，文字终态不可靠 ⇒ 真机撞出再连
 *     form-rate 一起裁（stat-band countUp 同款「键无上游生产者」判据）；
 *   ⑤列宽/列数/格距/卡底色键不立（照 STAT_COL_TRACK_CSS / FOOTER_COL_TRACK_CSS 同款
 *     裁决：常量单源，撞了再开）；卡面**描边不铺底** —— --wc-surface-alt 在册但无默认
 *     色板可兜底，铺它 = 逼造第二回落色；透明面 + var(--wc-border) 描边在任何色带上
 *     都读得清（dividerColor/cardBorderColor 同款令牌串，零新颜色词汇）。
 * - 格内恒左排 = 长文阅读方向惯例（band align 只 govern 标题/引导语行；
 *   stat 格恒中 / footer 列恒左 / testimonial 卡恒左 = 族件各立一条恒定排向的裁决延续）。
 */
import {
  bandClamp,
  resolveBandLook,
  BAND_TOKEN_COLORS,
  type BandLook,
} from "./sectionBandShared";

// ───────────────────────── 条目解析（ctaItems/items 双形态先例） ─────────────────────────

export const TESTIMONIAL_ITEM_LIMIT = 8;

export interface TestimonialWallItem {
  /** 引文正文（空 ⇒ 整条丢弃 —— 幽灵证言 = 假卡，诚实防线） */
  text: string;
  /** 署名者姓名（空 ⇒ 不出姓名行；有头像时作 alt） */
  name: string;
  /** 署名者身份/职务（空 ⇒ 不出身份行） */
  role: string;
  /** 头像媒体路径（与 image config.source 同名同口径：原文直出）；空 ⇒ 不画头像 */
  source: string;
}

/**
 * items 解析：数组 | JSON 串双形态同解（parseStatBandItems / parseLogoMarqueeItems 同款）。
 * 诚实口径：解析不出数组 ⇒ 空（宁可不画证言墙，不造假条目）；text 为空的条目 ⇒ 丢弃；
 * 各键取 trim 后原文（纯空白 = 无该子行，不占假位）。
 */
export function parseTestimonialWallItems(input: unknown): TestimonialWallItem[] {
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
  const out: TestimonialWallItem[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const text = String(item.text ?? "").trim();
    if (text === "") continue;
    out.push({
      text,
      name: String(item.name ?? "").trim(),
      role: String(item.role ?? "").trim(),
      source: String(item.source ?? "").trim(),
    });
  }
  return out;
}

// ───────────────────────── 外观裁决（band 族复用，零第二把尺） ─────────────────────────

export interface TestimonialWallLook {
  /** 色带/限宽/对齐/padding = resolveBandLook 原样复用（本件 schema 不暴露
   *  radius/divider ⇒ 恒 0/""，不参与出码；同 stat-band/logo-marquee 口径） */
  band: BandLook;
  /** 标题字号（与 band 族同尺 12–96，默认 30） */
  titleFontSize: number;
  /** 引导语字号（同尺 10–40，默认 15） */
  leadFontSize: number;
}

export function resolveTestimonialWallLook(config: Record<string, unknown>): TestimonialWallLook {
  const c = config ?? {};
  return {
    band: resolveBandLook(c),
    titleFontSize: bandClamp(c.titleFontSize, 12, 96, 30),
    leadFontSize: bandClamp(c.leadFontSize, 10, 40, 15),
  };
}

/** 证言卡轨道：响应折行优先（常量单源，本刀不立列宽/列数键，照 STAT/FOOTER 同款裁决；
 *  260/20 = 与 feature-cards cardMinWidth/gap 缺省同值 = 内容卡网格惯例尺，零新数值） */
export const TESTIMONIAL_COL_MIN_WIDTH = 260;
export const TESTIMONIAL_COL_GAP = 20;
export const TESTIMONIAL_COL_TRACK_CSS = `repeat(auto-fit,minmax(${TESTIMONIAL_COL_MIN_WIDTH}px,1fr))`;

// ───────────────────────── 卡内常量与 CSS（单源；卡底色/圆角/内距键不立，撞了再开） ─────────────────────────

export const TESTIMONIAL_CARD_PADDING = 20;
export const TESTIMONIAL_CARD_RADIUS = 16;
/** 引文 → 署名行的纵排间隙 */
export const TESTIMONIAL_CARD_INNER_GAP = 12;
/** 卡面 = 描边不铺底（裁决见头注⑤：零新颜色词汇，dividerColor/cardBorderColor 同款令牌串） */
export const TESTIMONIAL_CARD_BORDER = "1px solid var(--wc-border, rgba(255,255,255,0.14))";

export const TESTIMONIAL_QUOTE_FONT_SIZE = 15;
/** 引文色 = 正文令牌（证言是内容不是标题，取 body 不取 heading） */
export const TESTIMONIAL_QUOTE_COLOR = BAND_TOKEN_COLORS.body;

export const TESTIMONIAL_NAME_FONT_SIZE = 13;
export const TESTIMONIAL_NAME_FONT_WEIGHT = 600;
export const TESTIMONIAL_NAME_COLOR = BAND_TOKEN_COLORS.title;
export const TESTIMONIAL_ROLE_FONT_SIZE = 12;
export const TESTIMONIAL_ROLE_COLOR = BAND_TOKEN_COLORS.muted;
/** 姓名/身份两行的行距 */
export const TESTIMONIAL_NAME_ROLE_GAP = 2;

/** 头像恒正圆单尺（逐条尺寸键不立，logo-marquee logoHeight 同判据的 v1 常量版） */
export const TESTIMONIAL_AVATAR_SIZE = 40;
/** 头像 ↔ 署名文字列的横排间隙 */
export const TESTIMONIAL_AUTHOR_GAP = 12;

/**
 * 证言卡 CSS（codegen 直出；渲染器同值走 sx —— 值单源、载体随端）。
 * 格内恒左排（长文阅读方向）；band align 只 govern 标题/引导语行（族件恒定排向裁决）。
 */
export function testimonialCardCss(): string {
  return [
    `border:${TESTIMONIAL_CARD_BORDER}`,
    `border-radius:${TESTIMONIAL_CARD_RADIUS}px`,
    `padding:${TESTIMONIAL_CARD_PADDING}px`,
    "box-sizing:border-box",
    "display:flex",
    "flex-direction:column",
    `gap:${TESTIMONIAL_CARD_INNER_GAP}px`,
    "align-items:flex-start",
    "text-align:left",
    "min-width:0",
  ].join(";");
}

/** 署名行 CSS（头像 + 文字列；子元素各自非空才出，见 codegen/渲染器） */
export function testimonialAuthorCss(): string {
  return [
    "display:flex",
    "align-items:center",
    `gap:${TESTIMONIAL_AUTHOR_GAP}px`,
    "min-width:0",
    "max-width:100%",
  ].join(";");
}

/** 头像 CSS（正圆裁切、恒等宽高） */
export function testimonialAvatarCss(): string {
  return [
    `width:${TESTIMONIAL_AVATAR_SIZE}px`,
    `height:${TESTIMONIAL_AVATAR_SIZE}px`,
    "border-radius:50%",
    "object-fit:cover",
    "display:block",
    "flex-shrink:0",
  ].join(";");
}
