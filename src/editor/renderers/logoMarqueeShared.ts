/**
 * 品牌跑马灯共用裁决（刀 G · r231 · 三处同构的单一事实源）。
 * logo-marquee 的画布渲染器与 codegen 的外观裁决必须全部从这里取 —— 照
 * linkButtonShared / sectionBandShared / featureCardsShared / siteFooterShared / statBandShared 先例；
 * parity 由测试锁（logo-marquee.test.ts）。
 *
 * 契约口径（需求稿 §三，逐字同名）：
 * - 版式键与 band 族**逐字同名**：bgKind(none|color)/bgColor/align(left|center)/
 *   contentMaxWidth/paddingY/paddingX 直接复用 resolveBandLook（bandClamp 同尺）；
 *   标题/引导语槽键与 section-band / feature-cards / stat-band 同名（title/titleFontSize/
 *   lead/leadFontSize/titleColor/leadColor，字号夹取同 12–96 / 10–40 两把尺）。
 * - items 每项 `{ name, source, link, linkTarget }`：
 *   ① `source` = 媒体路径键，与 image 顶层 `config.source` **逐字同名同口径**（原文直出，
 *      media/… 相对路径或完整 URL；ItemFieldControl 无 file 型 ⇒ 条目级取 text 录入，
 *      值口径不变）；留空 ⇒ 该条目落**文字 wordmark** 形态（合作墙纯文字 logo 是反推
 *      DOM 终态的稳定事实，不是降级）；
 *   ② `name` = 品牌名：wordmark 文本 + 有图时恒出 alt；**name 与 source 双空 ⇒ 整条丢弃**
 *      （幽灵 logo 防线 = 幽灵链/幽灵卡/幽灵统计同款）；
 *   ③ `link/linkTarget(_self|_blank)` 与 image / hero-band ctaItems / feature-cards items
 *      **四方逐字同名**；入口有生产者 = 合作墙 `<a><img></a>` 是营销站稳定形态（与
 *      stat-band「数字挂链无生产者 ⇒ 零携带」判据相反，故本件携带）；无链 ⇒ 诚实 span。
 * - **动画 = 本件终态的组成部分**（词表第一枚动画件，对账表 r231 口径）：跑马灯不跑
 *   = 没复现，与 countUp「终态静息」判据相反 ⇒ codegen 必出 @keyframes <style>（裁决：
 *   动画键 direction/duration/pauseOnHover 立词；动画载体 = 纯 CSS 无缝循环，零 JS 零
 *   pageScripts）。
 * - 本件**渐变零携带 / BAND_CTA_HOVERS 词表零携带**（宁缺勿造）：渐变四键唯一语境 =
 *   标题渐变字（本件标题不做渐变字，刀 C 同判据）；lift/glow 是卡·钮词汇，logo 无
 *   上浮语义；**pauseOnHover 不是 hover 装饰词表** —— 它是「携链件的可达性必需品」
 *   （不停下来链就点不到），与 lift/glow 语系不同，锁测两头钉。
 */
import {
  bandClamp,
  resolveBandLook,
  BAND_TOKEN_COLORS,
  type BandLook,
} from "./sectionBandShared";

// ───────────────────────── 条目解析（ctaItems/items 双形态先例） ─────────────────────────

export const LOGO_MARQUEE_ITEM_LIMIT = 12;

export interface LogoMarqueeItem {
  /** 品牌名：wordmark 文本 + alt（与 source 双空 ⇒ 整条丢弃，幽灵 logo 防线） */
  name: string;
  /** 媒体路径（与 image config.source 同名同口径：原文直出）；空 ⇒ wordmark 形态 */
  source: string;
  /** 跳转链接（契约逐字同名）；空 ⇒ 不可点，诚实 span */
  link: string;
  /** 打开方式（闭合枚举：越界落 _self，同 feature-cards/site-footer 口径） */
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
 * items 解析：数组 | JSON 串双形态同解（parseStatBandItems / parseFeatureCardItems 同款）。
 * 诚实口径：解析不出数组 ⇒ 空（宁可不画跑马灯，不造假条目）；
 * name+source 双空 ⇒ 该条丢弃（幽灵 logo）；name/source/link 取 trim 后原文。
 */
export function parseLogoMarqueeItems(input: unknown): LogoMarqueeItem[] {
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
  const out: LogoMarqueeItem[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const name = String(item.name ?? "").trim();
    const source = String(item.source ?? "").trim();
    if (name === "" && source === "") continue;
    const linkTypeRaw = String(item.linkType ?? "url");
    out.push({
      name,
      source,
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

/** 滚动方向（闭合枚举；右 = animation-direction:reverse，同一份 keyframes 零第二套动画） */
export const LOGO_MARQUEE_DIRECTIONS = ["left", "right"] as const;
export type LogoMarqueeDirection = (typeof LOGO_MARQUEE_DIRECTIONS)[number];

export interface LogoMarqueeLook {
  /** 色带/限宽/对齐/padding = resolveBandLook 原样复用（本件 schema 不暴露
   *  radius/divider ⇒ 恒 0/""，不参与出码；同 stat-band/site-footer 口径） */
  band: BandLook;
  /** 标题字号（与 band 族同尺 12–96，默认 30） */
  titleFontSize: number;
  /** 引导语字号（同尺 10–40，默认 15） */
  leadFontSize: number;
  direction: LogoMarqueeDirection;
  /** 一次完整循环的时长（秒；8–120，默认 30 = 营销站合作带惯例节奏） */
  duration: number;
  /** logo 间距（0–120，默认 48；落格 margin-right，见 logoMarqueeCellCss 的无缝数学） */
  gap: number;
  /** logo 恒定高度 px（16–120，默认 44；宽度按比例 = 合作墙单尺惯例） */
  logoHeight: number;
  /** 悬停暂停（默认 true：携链件的可达性必需品，非 hover 装饰词表，见头注裁决） */
  pauseOnHover: boolean;
}

export function resolveLogoMarqueeLook(config: Record<string, unknown>): LogoMarqueeLook {
  const c = config ?? {};
  const dirRaw = String(c.direction ?? "left");
  return {
    band: resolveBandLook(c),
    titleFontSize: bandClamp(c.titleFontSize, 12, 96, 30),
    leadFontSize: bandClamp(c.leadFontSize, 10, 40, 15),
    direction: (LOGO_MARQUEE_DIRECTIONS as readonly string[]).includes(dirRaw)
      ? (dirRaw as LogoMarqueeDirection)
      : "left",
    duration: bandClamp(c.duration, 8, 120, 30),
    gap: bandClamp(c.gap, 0, 120, 48),
    logoHeight: bandClamp(c.logoHeight, 16, 120, 44),
    pauseOnHover: c.pauseOnHover !== false,
  };
}

// ───────────────────────── 动画单源（词表第一枚动画件的出码口径先例） ─────────────────────────

/** 视口层公共 CSS（overflow 裁切 = 跑马灯的地平线） */
export const LOGO_MARQUEE_VIEWPORT_CSS = "width:100%;overflow:hidden";

/** 固定全局类名/keyframes 名：规则内容逐实例字节相同 ⇒ 重复出码/重复挂 <style> 无害
 *  （text.ts 固定名 textFadeIn 族、SpinRenderer SPIN_KEYFRAMES 常量同款先例），
 *  不需要 per-uid 命名，画布多实例共存也不互扰。 */
export const LOGO_MARQUEE_VIEWPORT_CLASS = "wc-logo-marquee";
export const LOGO_MARQUEE_TRACK_CLASS = "wc-logo-marquee-track";
export const LOGO_MARQUEE_KEYFRAMES_NAME = "wcLogoMarqueeScroll";

/**
 * 动画样式表（codegen 与画布 <style> 同一函数单源）。
 * -50% 的无缝前提 = track 总宽恰为两份拷贝：格距走 margin-right（不走 track gap），
 * 见 logoMarqueeCellCss；两份拷贝等宽 ⇒ -50% 恰移过一整份，循环零跳点。
 */
export function logoMarqueeStyleCss(look: LogoMarqueeLook): string {
  const kf = `@keyframes ${LOGO_MARQUEE_KEYFRAMES_NAME}{from{transform:translateX(0)}to{transform:translateX(-50%)}}`;
  const pause = look.pauseOnHover
    ? `.${LOGO_MARQUEE_VIEWPORT_CLASS}:hover .${LOGO_MARQUEE_TRACK_CLASS}{animation-play-state:paused}`
    : "";
  return kf + pause;
}

/** animation 简写的**值部分**（单源：codegen 拼 `animation:<此值>`，画布 sx 直取此值 ——
 *  keyframes 名/时长/方向只此一处，两端不可能漂移） */
export function logoMarqueeAnimationValue(look: LogoMarqueeLook): string {
  return `${LOGO_MARQUEE_KEYFRAMES_NAME} ${look.duration}s linear infinite ${look.direction === "right" ? "reverse" : "normal"}`;
}

/** 轨道 CSS（inline 直出；animation 简写带 direction，right = 同一份 keyframes 倒放） */
export function logoMarqueeTrackCss(look: LogoMarqueeLook): string {
  return [
    "display:flex",
    "align-items:center",
    "width:max-content",
    `animation:${logoMarqueeAnimationValue(look)}`,
  ].join(";");
}

/**
 * 格 CSS（inline 直出）。**gap 落格 margin-right，轨道不许有 gap**：
 * track gap 会让两拷贝衔接缝与 -50% 位移差半格距（循环跳点）—— 数学前提，回潮即坏，
 * 锁测有「track 零 gap:」判据。
 */
export function logoMarqueeCellCss(look: LogoMarqueeLook): string {
  return ["flex-shrink:0", "display:inline-flex", "align-items:center", `margin-right:${look.gap}px`].join(
    ";",
  );
}

/** logo 图恒定高度、按比例宽（合作墙单尺；逐图尺寸键不立，撞了再开） */
export function logoMarqueeImgCss(look: LogoMarqueeLook): string {
  return `height:${look.logoHeight}px;width:auto;display:block`;
}

// ───────────────────────── wordmark 文字常量（单源；逐格颜色/字号键不立，撞了再开） ─────────────────────────

export const LOGO_MARQUEE_TEXT_FONT_SIZE = 15;
export const LOGO_MARQUEE_TEXT_FONT_WEIGHT = 600;
/** wordmark 色 = 主题 muted 令牌（合作墙惯例低强调；不做逐格配色键，宁缺勿造） */
export const LOGO_MARQUEE_TEXT_COLOR = BAND_TOKEN_COLORS.muted;
