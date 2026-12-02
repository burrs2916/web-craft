/**
 * 内容卡网格共用裁决（刀 C · r225 · 三处同构的单一事实源）。
 * feature-cards 的画布渲染器与 codegen 的外观裁决必须全部从这里取 —— 照
 * linkButtonShared / sectionBandShared 先例；parity 由测试锁（feature-cards.test.ts）。
 *
 * 契约口径（需求稿 §三，逐字同名）：
 * - items 每项携带 `link` + `linkTarget(_self|_blank)`（照 image / hero-band ctaItems 先例），
 *   有链 ⇒ 整卡可点 <a>，无链 ⇒ 诚实 <div> 不造假 href。
 * - 本件**不携渐变键**：顶层渐变四键的唯一语境是"标题渐变字"（text/hero-band/section-band
 *   先例），本件标题不做渐变 ⇒ 宁缺勿造，禁第二套渐变词汇（锁测试有 /gradient/ 零命中判据）。
 * - 悬停不立第二套词表：值域复用 BAND_CTA_HOVERS（link-button 四值），发布态类规则复用
 *   linkButtonHoverCss —— 卡悬停与钮悬停同源同尺。
 * - 色带/背景不归本件（刀 B 分工：section-band 管色带版式，本件是纯内容件，可独立摆也可
 *   落在 band 视觉区上）；卡片底/描边留空 ⇒ 主题令牌回落（band bgColor 同款先例）。
 * - 条目版式（参考站 .value-card / ProjectCard 实测）：icon(emoji 文字) + 标题 + 描述；
 *   逐卡 badge/meta/accentColor/嵌 CTA 本刀不立词（对账表 r225 裁决：pill-badge 落档或
 *   真机撞出再开，整卡可点已承入口语义）。
 */
import {
  bandClamp,
  BAND_CTA_HOVERS,
  BAND_TOKEN_COLORS,
} from "./sectionBandShared";
import { normalizeCardLink, type CardLinkType } from "../data/cardLink";

// ───────────────────────── 条目解析（ctaItems 双形态先例） ─────────────────────────

export const FEATURE_CARD_ITEM_LIMIT = 12;

export interface FeatureCardItem {
  icon: string;
  title: string;
  desc: string;
  link: string;
  linkTarget: "_self" | "_blank";
  /** Same four-key link contract as card / container / link-button. */
  linkType: CardLinkType;
  sourceUrl: string;
}

/**
 * items 解析：数组 | JSON 串双形态同解（accordion / parseBandCtaItems 先例）。
 * 诚实口径：解析不出数组 ⇒ 空；标题为空的条目 ⇒ 丢弃（幽灵卡 = 假可点/假占位）。
 */
export function parseFeatureCardItems(input: unknown): FeatureCardItem[] {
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
  const out: FeatureCardItem[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const title = String(item.title ?? "").trim();
    if (title === "") continue;
    const cl = normalizeCardLink(item);
    out.push({
      icon: String(item.icon ?? "").trim(),
      title,
      desc: String(item.desc ?? ""),
      link: String(item.link ?? "").trim(),
      linkTarget: String(item.linkTarget ?? "_self") === "_blank" ? "_blank" : "_self",
      linkType: cl.linkType,
      sourceUrl: cl.sourceUrl,
    });
  }
  return out;
}

// ───────────────────────── 网格/卡片裁决 ─────────────────────────

/** 列模式闭合枚举：auto = 参考站 auto-fit minmax 响应网格；fixed = 定列（pricing 三列惯例） */
export const FEATURE_COLUMN_MODES = ["auto", "fixed"] as const;
export type FeatureColumnMode = (typeof FEATURE_COLUMN_MODES)[number];

export interface FeatureCardsLook {
  /** 标题/引导语位置（照 band 口径：非 left 即 center） */
  align: "left" | "center";
  contentMaxWidth: number;
  paddingY: number;
  paddingX: number;
  columnMode: FeatureColumnMode;
  /** fixed 模式的列数（auto 模式不参与） */
  columns: number;
  /** auto 模式的卡最小宽（参考站 minmax(260px,1fr) 惯例） */
  cardMinWidth: number;
  gap: number;
  /** 卡片底 CSS（留空 ⇒ var(--wc-surface) 令牌回落） */
  cardBackground: string;
  cardRadius: number;
  cardPadding: number;
  /** 卡片描边 CSS 值；"none" = 不画（borderColor+borderWidth 单一词表，照 link-button） */
  cardBorder: string;
  /** 悬停词表 = BAND_CTA_HOVERS（不立第二套） */
  hover: (typeof BAND_CTA_HOVERS)[number];
}

const colorOr = (v: unknown, fallbackVar: string): string => {
  const s = String(v ?? "").trim();
  return s || fallbackVar;
};

export function resolveFeatureCardsLook(config: Record<string, unknown>): FeatureCardsLook {
  const c = config ?? {};
  const modeRaw = String(c.columnMode ?? "auto");
  const columnMode: FeatureColumnMode = (FEATURE_COLUMN_MODES as readonly string[]).includes(modeRaw)
    ? (modeRaw as FeatureColumnMode)
    : "auto";
  const hoverRaw = String(c.cardHoverEffect ?? "liftGlow");
  const borderWidth = Number(c.cardBorderWidth ?? 1);
  return {
    align: String(c.align ?? "center") === "left" ? "left" : "center",
    contentMaxWidth: bandClamp(c.contentMaxWidth, 320, 3840, 1000),
    paddingY: bandClamp(c.paddingY, 0, 480, 24),
    paddingX: bandClamp(c.paddingX, 0, 240, 24),
    columnMode,
    columns: bandClamp(c.columns, 1, 8, 3),
    cardMinWidth: bandClamp(c.cardMinWidth, 200, 640, 260),
    gap: bandClamp(c.gap, 0, 64, 20),
    cardBackground: colorOr(c.cardBg, "var(--wc-surface, #1c2128)"),
    cardRadius: bandClamp(c.cardRadius, 0, 48, 16),
    cardPadding: bandClamp(c.cardPadding, 0, 64, 20),
    cardBorder:
      Number.isFinite(borderWidth) && borderWidth > 0
        ? `${Math.min(8, Math.max(0, borderWidth))}px solid ${colorOr(c.cardBorderColor, "var(--wc-border, rgba(255,255,255,0.14))")}`
        : "none",
    hover: (BAND_CTA_HOVERS as readonly string[]).includes(hoverRaw)
      ? (hoverRaw as FeatureCardsLook["hover"])
      : "liftGlow",
  };
}

/** 网格轨道值（grid-template-columns 的取值；auto=响应 minmax，fixed=定列） */
export function featureGridTemplateColumns(look: FeatureCardsLook): string {
  return look.columnMode === "fixed"
    ? `repeat(${look.columns},minmax(0,1fr))`
    : `repeat(auto-fit,minmax(${look.cardMinWidth}px,1fr))`;
}

/** 卡片本体公共 CSS（codegen 直出；渲染器同值走 sx —— 值单源、载体随端） */
export function featureCardCss(look: FeatureCardsLook): string {
  return [
    `background:${look.cardBackground}`,
    `border:${look.cardBorder}`,
    `border-radius:${look.cardRadius}px`,
    `padding:${look.cardPadding}px`,
    "box-sizing:border-box",
    "display:flex",
    "flex-direction:column",
    "gap:8px",
    "align-items:flex-start",
  ].join(";");
}

/** 外壳（占满组件盒；不画背景 —— 色带归 section-band） */
export function featureCardsShellCss(): string {
  return [
    "width:100%",
    "height:100%",
    "box-sizing:border-box",
    "overflow:hidden",
    "display:flex",
    "align-items:flex-start",
  ].join(";");
}

/** 内容层（限宽 + padding + 纵排：标题槽 → 引导语槽 → 网格） */
export function featureCardsInnerCss(look: FeatureCardsLook): string {
  return [
    "width:100%",
    `max-width:${look.contentMaxWidth}px`,
    "margin:0 auto",
    `padding:${look.paddingY}px ${look.paddingX}px`,
    "box-sizing:border-box",
    "display:flex",
    "flex-direction:column",
    `align-items:${look.align === "center" ? "center" : "flex-start"}`,
    `text-align:${look.align}`,
    "gap:18px",
  ].join(";");
}

// ───────────────────────── 卡内文字常量（单源；本刀不逐卡配字号，撞了再开键） ─────────────────────────

export const FEATURE_CARD_ICON_FONT_SIZE = 26;
export const FEATURE_CARD_TITLE_FONT_SIZE = 17;
export const FEATURE_CARD_DESC_FONT_SIZE = 13;

/** 卡内标题/描述色 = 主题令牌回落（不做逐卡颜色键，宁缺勿造） */
export const FEATURE_CARD_TITLE_COLOR = BAND_TOKEN_COLORS.title;
export const FEATURE_CARD_DESC_COLOR = BAND_TOKEN_COLORS.muted;
