/**
 * 图片画廊网格共用裁决（刀 J · r234 · 三处同构的单一事实源）。
 * gallery-grid 的画布渲染器与 codegen 的外观裁决必须全部从这里取 —— 照
 * linkButtonShared / sectionBandShared / statBandShared / logoMarqueeShared /
 * testimonialWallShared 先例；parity 由测试锁（gallery-grid.test.ts）。
 *
 * 契约口径（需求稿 §三，逐字同名）：
 * - 版式键与 band 族**逐字同名**：bgKind(none|color)/bgColor/align(left|center)/
 *   contentMaxWidth/paddingY/paddingX 直接复用 resolveBandLook（bandClamp 同尺）；
 *   标题/引导语槽键与 section-band / stat-band / logo-marquee / testimonial-wall 同名
 *   （title/titleFontSize/lead/leadFontSize/titleColor/leadColor，字号夹取同 12–96 / 10–40）。
 *   ⇒ 顶层 schema 键集与 testimonial-wall 逐字同名等值（锁测判据，零新版式键）。
 * - items 每项 `{ source, caption, link, linkTarget }`：
 *   ① `source` = 图格媒体路径键，与 image 顶层 `config.source` **逐字同名同口径**
 *      （logo-marquee/testimonial-wall 条目级先例 ×2：media/… 相对路径或完整 URL 原文直出；
 *      ItemFieldControl 无 file 型 ⇒ 条目级 text 录入，值口径不变）；
 *   ② `caption` = 图注文字（trim 后原文，单段）；空 ⇒ 不画图注行；
 *   ③ **source 与 caption 双空 ⇒ 整条丢弃**（幽灵图格防线 = 幽灵 logo 同款双空判据 ——
 *      无图又无图的说明的格是假格；source 空但有 caption ⇒ 保留只画图注行，
 *      logo-marquee「name 有值 source 空 ⇒ wordmark 保留」同判据的镜像：终态有什么画什么）；
 *   ④ `link/linkTarget(_self|_blank)` = 与 image / hero-band ctaItems / feature-cards items /
 *      site-footer links / logo-marquee items / article-list-card items **逐字同名**；
 *      整格可点 = 图格→详情/大图页是图片墙类站的 DOM 终态稳定事实（`<a><img></a>`，
 *      feature-cards/logo-marquee 同判据，与 testimonial「零携带」相反两面）；无链 ⇒ 诚实 div。
 * - **v1 = 静态网格**（对账表 r233 §4 裁决）：灯箱/预览/缩放 = 运行时交互，非提案落地面
 *   （r228 口径）⇒ 不立造假件，落库后走 canvas_ops `event_bind` 修复通道。
 * - 本件**不立**：列宽/列数/格距/格高/图注样式键（照 STAT/TESTIMONIAL 常量单源裁决，
 *   撞了再开）；渐变零携带（刀 C/F/G/H 同判据：标题不做渐变字，携带=造第二语境）；
 *   hover 零携带（BAND_CTA_HOVERS 是卡·钮词表，纯图格无卡面；logo-marquee 携链不携
 *   lift/glow 同款判据 ⇒ 零 <style>）；星级/评分/datetime/动画零携带。
 * - 格内恒左排不适用（图格=图像本身）；图注随图不居中（caption 恒左 = 画廊图注惯例，
 *   图内文字零元素 ⇒ 无排向争议）。
 */
import {
  bandClamp,
  resolveBandLook,
  BAND_TOKEN_COLORS,
  type BandLook,
} from "./sectionBandShared";

// ───────────────────────── 条目解析（items 双形态先例） ─────────────────────────

export const GALLERY_ITEM_LIMIT = 12;

export interface GalleryGridItem {
  /** 图格媒体路径（与 image config.source 同名同口径：原文直出）；空 ⇒ 不画图，只可留图注 */
  source: string;
  /** 图注文字（单段）；空 ⇒ 不画图注行；与 source 双空 ⇒ 整条丢弃（幽灵图格防线） */
  caption: string;
  /** 跳转链接（契约逐字同名）；空 ⇒ 整格不可点，诚实 div */
  link: string;
  /** 打开方式（闭合枚举 _self|_blank；越界落 _self） */
  linkTarget: "_self" | "_blank";
  /**
   * 链接类型（2026-11-19 视图收口）：与 cardLink.ts 四键契约同词汇；
   * "page" = 站内切视图（发布端 resolveCardLink 解析真实视图文件）；
   * 缺省/非法值归一 "url"，历史 config 行为逐字节一致。
   */
  linkType: "page" | "url" | "anchor";
  /** 反推溯源：目标视图未生成时发布端回退源站 URL */
  sourceUrl: string;
}

/**
 * items 解析：数组 | JSON 串双形态同解（parseTestimonialWallItems / parseLogoMarqueeItems 同款）。
 * 诚实口径：解析不出数组 ⇒ 空（宁可不画图廊，不造假条目）；source+caption 双空 ⇒ 该条丢弃；
 * 各键取 trim 后原文（纯空白 = 无该元素，不占假位）。
 */
export function parseGalleryGridItems(input: unknown): GalleryGridItem[] {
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
  const out: GalleryGridItem[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const source = String(item.source ?? "").trim();
    const caption = String(item.caption ?? "").trim();
    if (source === "" && caption === "") continue;
    const linkTypeRaw = String(item.linkType ?? "url");
    out.push({
      source,
      caption,
      link: String(item.link ?? "").trim(),
      linkType: (["page", "url", "anchor"] as readonly string[]).includes(linkTypeRaw)
        ? (linkTypeRaw as "page" | "url" | "anchor")
        : "url",
      linkTarget: String(item.linkTarget ?? "_self") === "_blank" ? "_blank" : "_self",
      sourceUrl: String(item.sourceUrl ?? "").trim(),
    });
  }
  return out;
}

// ───────────────────────── 外观裁决（band 族复用，零第二把尺） ─────────────────────────

export interface GalleryGridLook {
  /** 色带/限宽/对齐/padding = resolveBandLook 原样复用（本件 schema 不暴露
   *  radius/divider ⇒ 恒 0/""，不参与出码；同 stat-band/testimonial-wall 口径） */
  band: BandLook;
  /** 标题字号（与 band 族同尺 12–96，默认 30） */
  titleFontSize: number;
  /** 引导语字号（同尺 10–40，默认 15） */
  leadFontSize: number;
}

export function resolveGalleryGridLook(config: Record<string, unknown>): GalleryGridLook {
  const c = config ?? {};
  return {
    band: resolveBandLook(c),
    titleFontSize: bandClamp(c.titleFontSize, 12, 96, 30),
    leadFontSize: bandClamp(c.leadFontSize, 10, 40, 15),
  };
}

// ───────────────────────── 网格/格常量与 CSS（单源；格键不立，撞了再开） ─────────────────────────

/** 图格轨道：响应折行优先（常量单源，本刀不立列宽/列数键，照 STAT/TESTIMONIAL 同款裁决；
 *  260/20 = 与 feature-cards cardMinWidth/gap 缺省同值 = 内容网格惯例尺，零新数值尺） */
export const GALLERY_COL_MIN_WIDTH = 260;
export const GALLERY_COL_GAP = 20;
export const GALLERY_COL_TRACK_CSS = `repeat(auto-fit,minmax(${GALLERY_COL_MIN_WIDTH}px,1fr))`;

/** 图 → 图注的纵排间隙（feature-cards 卡内纵隙 8 同尺 = 零新数值尺） */
export const GALLERY_CELL_INNER_GAP = 8;

/** 图格等高裁切恒比（营销站图片墙惯例 4/3；图高键不立，真机撞出异形再开 aspect 键） */
export const GALLERY_IMG_ASPECT_RATIO = "4/3";

/** 图格圆角（feature-cards/testimonial 卡圆角缺省 16 同值 = 零新数值尺；键不立） */
export const GALLERY_IMG_RADIUS = 16;

/** 图注字号/色 = 元信息刻度（12/muted = testimonial role·article meta 同尺同色，零新数值） */
export const GALLERY_CAPTION_FONT_SIZE = 12;
export const GALLERY_CAPTION_COLOR = BAND_TOKEN_COLORS.muted;

/**
 * 格容器 CSS（codegen 直出；渲染器同值走 sx —— 值单源、载体随端）。
 * 格 = 图（和图注）的容器本身：无底色无描边（图铺满格，加卡面词汇=目标站没有的视觉元素）。
 */
export function galleryCellCss(): string {
  return [
    "display:flex",
    "flex-direction:column",
    `gap:${GALLERY_CELL_INNER_GAP}px`,
    "min-width:0",
  ].join(";");
}

/** figure 容器 CSS（有图注时的语义壳：图+图注纵排；margin 归零随版式） */
export function galleryFigureCss(): string {
  return [
    "margin:0",
    "display:flex",
    "flex-direction:column",
    `gap:${GALLERY_CELL_INNER_GAP}px`,
    "min-width:0",
  ].join(";");
}

/** 图 CSS（恒比等高裁切 + 圆角；object-fit cover = 参考站图墙惯例） */
export function galleryImgCss(): string {
  return [
    "width:100%",
    "height:auto",
    `aspect-ratio:${GALLERY_IMG_ASPECT_RATIO}`,
    "object-fit:cover",
    "display:block",
    `border-radius:${GALLERY_IMG_RADIUS}px`,
  ].join(";");
}
