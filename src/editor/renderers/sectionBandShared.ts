/**
 * 内容站 band 族共用裁决（刀 B · r224 · 三处同构的单一事实源）。
 * hero-band / section-band 两件的外观裁决必须全部从这里取 —— 照 linkButtonShared /
 * tagShared 先例；parity 由测试锁（hero-section-band.test.ts）。
 *
 * 契约口径（需求稿 §三，逐字同名）：
 * - 链接 = `link` + `linkTarget(_self|_blank)`（照 image / link-button 先例），落 ctaItems 每项；
 *   嵌卡按钮外观直接复用 resolveLinkButtonLook（刀 107 单源），不造第二套按钮词汇。
 * - 渐变 = `gradientEnabled/gradientFrom/gradientTo/gradientDirection`（照 text 先例），
 *   两件的顶层**唯一渐变语境 = 标题渐变字**；渐变底 / 逐项 CTA 渐变 / sticky 字段
 *   本刀不立词（对账表裁决：等真机撞出证据再开，宁缺勿造）。
 * - ThemeSpec 令牌：色值留空 ⇒ 回落 `var(--wc-*, 兜底色)`（link-button customBg
 *   「留空用预设」同款先例；发布态无主题时由 CSS 原生兜底接管，诚实不断色）。
 */
import { getGradientDirection } from "./TextRenderer/keyframes";

// ───────────────────────── band 版式裁决 ─────────────────────────

export interface BandLook {
  /** CSS background 值（bgKind=none ⇒ transparent） */
  background: string;
  /** 文本/内容块的水平对齐（闭合枚举：非 left 即 center） */
  align: "left" | "center";
  /** 内容限宽（px），band 通栏而内容居中限宽 = 参考站 section 版式的根 */
  contentMaxWidth: number;
  paddingY: number;
  paddingX: number;
  /** 色带圆角（半透明面板感） */
  radius: number;
  /** 分隔线 CSS（border-bottom 值）；"" = 不画 */
  divider: string;
}

const clamp = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

/** band 族数字键的公共夹取（渲染/出码同尺；min/max 照 configSchema 声明） */
export function bandClamp(v: unknown, min: number, max: number, fallback: number): number {
  return clamp(v, min, max, fallback);
}

const colorOr = (v: unknown, fallbackVar: string): string => {
  const s = String(v ?? "").trim();
  return s || fallbackVar;
};

/** band 外壳公共 CSS（codegen 直出；渲染器同值走 sx —— 值单源、载体随端） */
export function bandShellCss(band: BandLook, opts: { verticalCenter: boolean }): string {
  return [
    "width:100%",
    "height:100%",
    "box-sizing:border-box",
    "overflow:hidden",
    `background:${band.background}`,
    band.radius > 0 ? `border-radius:${band.radius}px` : "",
    band.divider ? `border-bottom:${band.divider}` : "",
    "display:flex",
    opts.verticalCenter ? "align-items:center" : "align-items:flex-start",
  ]
    .filter(Boolean)
    .join(";");
}

/** 内容层（限宽 + padding + 纵排）公共 CSS */
export function bandInnerCss(band: BandLook): string {
  return [
    "width:100%",
    `max-width:${band.contentMaxWidth}px`,
    "margin:0 auto",
    `padding:${band.paddingY}px ${band.paddingX}px`,
    "box-sizing:border-box",
    "display:flex",
    "flex-direction:column",
    `align-items:${band.align === "center" ? "center" : "flex-start"}`,
    `text-align:${band.align}`,
    "gap:14px",
  ].join(";");
}

export function resolveBandLook(config: Record<string, unknown>): BandLook {
  const c = config ?? {};
  const bgKind = String(c.bgKind ?? "color") === "color" ? "color" : "none";
  return {
    background:
      bgKind === "color"
        ? colorOr(c.bgColor, "var(--wc-surface, #1c2128)")
        : "transparent",
    align: String(c.align ?? "center") === "left" ? "left" : "center",
    contentMaxWidth: clamp(c.contentMaxWidth, 320, 3840, 1000),
    paddingY: clamp(c.paddingY, 0, 480, 72),
    paddingX: clamp(c.paddingX, 0, 240, 48),
    radius: clamp(c.radius, 0, 96, 0),
    divider:
      c.dividerEnabled === true
        ? `1px solid ${colorOr(c.dividerColor, "var(--wc-border, rgba(255,255,255,0.14))")}`
        : "",
  };
}

// ───────────────────────── 标题渐变（契约键唯一语境） ─────────────────────────

/** 渐变方向词表 = text.ts 先例逐字同名（枚举闭合；越界值诚实落回 to-right） */
export const BAND_GRADIENT_DIRECTION_VALUES = [
  "to-right",
  "to-left",
  "to-bottom",
  "to-top",
  "to-right-bottom",
  "to-left-bottom",
] as const;

export interface BandTitleGradient {
  enabled: boolean;
  /** 启用时的 linear-gradient(...) CSS；未启用 = ""（渲染/出码据此不写渐变声明） */
  css: string;
}

export function resolveBandTitleGradient(config: Record<string, unknown>): BandTitleGradient {
  const c = config ?? {};
  const enabled = c.gradientEnabled === true;
  if (!enabled) return { enabled: false, css: "" };
  const from = colorOr(c.gradientFrom, "#fbbf24");
  const to = colorOr(c.gradientTo, "#ef9f27");
  const raw = String(c.gradientDirection ?? "to-right");
  const dir = (BAND_GRADIENT_DIRECTION_VALUES as readonly string[]).includes(raw)
    ? getGradientDirection(raw)
    : getGradientDirection("to-right");
  return { enabled: true, css: `linear-gradient(${dir}, ${from}, ${to})` };
}

// ───────────────────────── CTA 条目（契约键落每项） ─────────────────────────

export const BAND_CTA_VARIANTS = ["primary", "secondary", "outline", "ghost"] as const;
export type BandCtaVariant = (typeof BAND_CTA_VARIANTS)[number];

export const BAND_CTA_HOVERS = ["none", "lift", "glow", "liftGlow"] as const;

export interface BandCtaItem {
  text: string;
  link: string;
  /**
   * 链接类型（2026-11-19 视图收口）：与 cardLink.ts 四键契约同词汇 ——
   * "page" = 站内切视图（发布端 resolveCardLink 解析成真实视图文件）；
   * 缺省/非法值归一 "url"，历史 config 行为逐字节一致。
   */
  linkType: "page" | "url" | "anchor";
  linkTarget: "_self" | "_blank";
  /** 反推溯源：目标视图未生成时发布端回退源站 URL */
  sourceUrl: string;
  variant: BandCtaVariant;
}

/**
 * ctaItems 解析（accordion parseItems 先例：数组 | JSON 串双形态都要认）。
 * 诚实口径：解析不出数组 ⇒ 空（宁可不画按钮组，不造假条目）；
 * 文本为空的条目 ⇒ 丢弃（幽灵按钮 = 假可点）。
 */
export function parseBandCtaItems(input: unknown): BandCtaItem[] {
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
  const out: BandCtaItem[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const text = String(item.text ?? "").trim();
    if (text === "") continue;
    const variantRaw = String(item.variant ?? "primary");
    const linkTypeRaw = String(item.linkType ?? "url");
    out.push({
      text,
      link: String(item.link ?? "").trim(),
      linkType: (["page", "url", "anchor"] as readonly string[]).includes(linkTypeRaw)
        ? (linkTypeRaw as "page" | "url" | "anchor")
        : "url",
      linkTarget: String(item.linkTarget ?? "_self") === "_blank" ? "_blank" : "_self",
      sourceUrl: String(item.sourceUrl ?? "").trim(),
      variant: (BAND_CTA_VARIANTS as readonly string[]).includes(variantRaw)
        ? (variantRaw as BandCtaVariant)
        : "primary",
    });
  }
  return out;
}

/** band 级 CTA 悬停词表（闭合枚举；默认 liftGlow = 内容站惯例，同 link-button 默认） */
export function resolveBandCtaHover(config: Record<string, unknown>): (typeof BAND_CTA_HOVERS)[number] {
  const v = String(config?.ctaHoverEffect ?? "liftGlow");
  return (BAND_CTA_HOVERS as readonly string[]).includes(v)
    ? (v as (typeof BAND_CTA_HOVERS)[number])
    : "liftGlow";
}

/** CTA 条目 → resolveLinkButtonLook 的输入（只带条目自身契约键，绝不误染 band 顶层标题渐变） */
export function bandCtaLookInput(item: BandCtaItem): Record<string, unknown> {
  return { variant: item.variant, link: item.link, linkType: item.linkType, linkTarget: item.linkTarget, sourceUrl: item.sourceUrl };
}

// ───────────────────────── 文字色（留空 = 令牌联动） ─────────────────────────

export const BAND_TOKEN_COLORS = {
  title: "var(--wc-text-heading, #f5f7fa)",
  body: "var(--wc-text-body, #d7dce3)",
  muted: "var(--wc-text-muted, #9aa3af)",
} as const;

export function bandTextColor(config: Record<string, unknown>, key: string, token: keyof typeof BAND_TOKEN_COLORS): string {
  return colorOr((config ?? {})[key], BAND_TOKEN_COLORS[token]);
}
