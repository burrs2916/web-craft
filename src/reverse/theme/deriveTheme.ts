/**
 * 反推主题 —— 颜色数学与令牌推导（纯函数，零依赖、零 DOM、零 Tauri）
 *
 * 为什么先做这一层：
 * - 现状 codegen 里颜色是逐组件硬编码（navbar.ts:66-67、tabs.ts:27-31、card.ts:28-47），
 *   全站没有任何 token 层；反推若只把 hex 逐个塞进组件 config，用户改一处不变全站，
 *   "主题"就是假的。必须先有一层可从证据推导、可校验、可回放的 ThemeSpec。
 * - 这一层不触碰两端同构红线，可独立单测，是 S2（主题令牌层）的输入。
 * - 唯一运行时依赖是 `src/shared/themeVars.ts`（同为纯函数，令牌词表单一事实源）。
 */
import type {
  ExtractThemeOptions,
  PolishLevel,
  StyleSample,
  ThemeSpec,
  TypeScaleKey,
} from "../types";
import { sceneThemeVarEntries } from "../../shared/themeVars";
import type { SceneTheme } from "../../types/scene";
import { normalizeDeclaredColor, resolveDeclaredTokens } from "./declaredTokens";

export interface Rgb {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED_COLORS: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  red: "#ff0000",
  transparent: "rgba(0,0,0,0)",
};

/** 解析 hex / rgb() / rgba() / hsl() / 常用色名；失败返回 null */
export function parseColor(input: string | undefined | null): Rgb | null {
  if (!input) return null;
  const raw = String(input).trim().toLowerCase();
  if (!raw) return null;

  const named = NAMED_COLORS[raw];
  const value = named ?? raw;

  if (value.startsWith("#")) {
    const hex = value.slice(1);
    const expand = (s: string) => parseInt(s.length === 1 ? s + s : s, 16);
    if (hex.length === 3 || hex.length === 4) {
      return {
        r: expand(hex[0]),
        g: expand(hex[1]),
        b: expand(hex[2]),
        a: hex.length === 4 ? expand(hex[3]) / 255 : 1,
      };
    }
    if (hex.length === 6 || hex.length === 8) {
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
      };
    }
    return null;
  }

  // WebKit (WKWebView / Safari) serializes alpha colors from getComputedStyle as
  // `color(srgb 0.658824 0.333333 0.968627 / 0.12)`; Chrome writes rgba(). Both are
  // measured facts — without this branch every translucent decoration on a WebKit
  // capture (badges, icon plates, CTA strips) is silently treated as unparseable.
  const srgb = value.match(/^color\(\s*srgb\s+([^)]+)\)$/);
  if (srgb) {
    const parts = srgb[1].split(/[\s/]+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 3) return null;
    const chan = (s: string) => (s.endsWith("%") ? parseFloat(s) / 100 : parseFloat(s));
    const r = chan(parts[0]);
    const g = chan(parts[1]);
    const b = chan(parts[2]);
    const a = parts.length >= 4 ? chan(parts[3]) : 1;
    if ([r, g, b, a].some((n) => !Number.isFinite(n))) return null;
    return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255), a };
  }

  const fn = value.match(/^(rgba?)\(([^)]+)\)$/);
  if (fn) {
    const parts = fn[2]
      .split(/[,/\s]+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (parts.length < 3) return null;
    const num = (s: string, scale = 255) =>
      s.endsWith("%") ? (parseFloat(s) / 100) * scale : parseFloat(s);
    const [r, g, b] = parts;
    const a = parts.length >= 4 ? parseFloat(parts[3]) : 1;
    if ([r, g, b].some((p) => Number.isNaN(num(p)))) return null;
    return { r: num(r), g: num(g), b: num(b), a: Number.isNaN(a) ? 1 : a };
  }

  const hsl = value.match(/^hsla?\(([^)]+)\)$/);
  if (hsl) {
    const parts = hsl[1].split(/[,/\s]+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 3) return null;
    const h = parseFloat(parts[0]) / 360;
    const s = parseFloat(parts[1]) / 100;
    const l = parseFloat(parts[2]) / 100;
    const a = parts.length >= 4 ? parseFloat(parts[3]) : 1;
    const rgb = hslToRgb(h, s, l);
    return { ...rgb, a: Number.isNaN(a) ? 1 : a };
  }

  return null;
}

export function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return {
    r: Math.round(hue(h + 1 / 3) * 255),
    g: Math.round(hue(h) * 255),
    b: Math.round(hue(h - 1 / 3) * 255),
  };
}

export function rgbToHsl(c: Rgb): { h: number; s: number; l: number } {
  const r = c.r / 255;
  const g = c.g / 255;
  const b = c.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return { h, s, l };
}

/** WCAG 相对亮度（sRGB → 线性） */
export function relativeLuminance(c: Rgb): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** WCAG 对比度 1–21 */
export function contrast(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/** 半透明色压到背景上得到实色（原站大量 rgba 必须合成，否则统计全乱） */
export function composite(fg: Rgb, bg: Rgb): Rgb {
  const a = Math.min(1, Math.max(0, fg.a));
  const mix = (f: number, b: number) => Math.round(f * a + b * (1 - a));
  return { r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b), a: 1 };
}

export function toHex(c: Rgb): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export function withAlpha(c: Rgb, a: number): string {
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${a})`;
}

export function isNeutral(c: Rgb, threshold = 0.15): boolean {
  return rgbToHsl(c).s <= threshold;
}

/** 色相环上的距离（0–0.5，单位为 1 圈） */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, 1 - d);
}

/**
 * 在保持色相/饱和的前提下微调明度，使 fg 对 bg 的对比度达到 target。
 * 这是"比原站更好看"的第一条硬规则：原站正文对比度不足时自动补足。
 */
export function ensureContrast(fg: Rgb, bg: Rgb, target: number): { color: Rgb; ratio: number } {
  const bgLum = relativeLuminance(bg);
  const hsl = rgbToHsl(fg);
  // 底色亮 → 压暗前景；底色暗 → 提亮前景
  const step = bgLum > 0.5 ? -0.01 : 0.01;
  let l = hsl.l;
  let best = fg;
  let bestRatio = contrast(fg, bg);
  for (let i = 0; i < 110 && bestRatio < target; i++) {
    l = Math.min(1, Math.max(0, l + step));
    const cand: Rgb = { ...hslToRgb(hsl.h, hsl.s, l), a: 1 };
    const ratio = contrast(cand, bg);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      best = cand;
    }
    if (l === 0 || l === 1) break;
  }
  return { color: best, ratio: bestRatio };
}

/** 由主色派生 hover / active（明度 ±，色相饱和不动，保证品牌一致性） */
export function shade(c: Rgb, deltaL: number): Rgb {
  const hsl = rgbToHsl(c);
  const l = clamp01(hsl.l + deltaL);
  return { ...hslToRgb(hsl.h, hsl.s, l), a: 1 };
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** on-color：主色之上放白还是放黑，取对比度更高者 */
export function onColor(c: Rgb): Rgb {
  const white: Rgb = { r: 255, g: 255, b: 255, a: 1 };
  const black: Rgb = { r: 17, g: 17, b: 17, a: 1 };
  return contrast(white, c) >= contrast(black, c) ? white : black;
}

/** 8pt 栅格吸附 */
export function snap8(v: number): number {
  return Math.max(4, Math.round(v / 4) * 4);
}

/** 圆角收敛到 4 档 */
export function convergeRadius(values: number[]): { sm: number; md: number; lg: number; pill: number } {
  const clean = values.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (clean.length === 0) return { sm: 4, md: 8, lg: 16, pill: 999 };
  const pick = (q: number) => {
    const idx = Math.min(clean.length - 1, Math.floor(q * clean.length));
    return Math.round(clean[idx]);
  };
  return { sm: pick(0.15), md: pick(0.5), lg: pick(0.85), pill: 999 };
}

const SCALE_RATIOS = [1.125, 1.2, 1.25, 1.333, 1.5];
/** 圆角梯子：反推产物只允许落在这几档，杜绝原站的圆角脏值 */
const RADIUS_LADDER = [0, 2, 4, 6, 8, 12, 16, 20, 24, 32];

/**
 * "品牌色之上的前景"判据：品牌色往往被用作**底色**，其上的文字是另一个颜色
 * （琥珀底上的深字 `#1a1406`）。这类色参与品牌选举会直接把品牌令牌顶掉，
 * 所以按明度极值剔除：暗色方案剔除近黑，亮色方案剔除近白。
 */
export function isOnBrandForeground(c: Rgb, scheme: "light" | "dark"): boolean {
  const l = rgbToHsl(c).l;
  return scheme === "dark" ? l < 0.15 : l > 0.95;
}

/**
 * 从散乱字号里拟合一套模数音阶（modular scale）。
 * 做法：以观测到的最高权重字号为 base，逐个候选比率算与观测集合的量化误差，取误差最小者。
 * 这一步直接决定"排版是否立刻变专业"。
 */
export function fitTypeScale(
  observed: Array<{ size: number; weight: number }>,
  fallbackBase = 16,
): { base: number; ratio: number; scale: Record<TypeScaleKey, number> } {
  const total = observed.reduce((s, o) => s + o.weight, 0);
  if (total <= 0) {
    return { base: fallbackBase, ratio: 1.25, scale: buildScale(fallbackBase, 1.25) };
  }
  // base = 权重最高、且落在正文字号区间（14–20px）的观测值；找不到就退回权重最高者
  const byWeight = [...observed].sort((a, b) => b.weight - a.weight);
  const bodySample = byWeight.find((o) => o.size >= 14 && o.size <= 20) ?? byWeight[0];
  const base = Math.round(bodySample?.size ?? fallbackBase) || fallbackBase;

  let bestRatio = 1.25;
  let bestErr = Number.POSITIVE_INFINITY;
  for (const ratio of SCALE_RATIOS) {
    const scale = buildScale(base, ratio);
    const all = Object.values(scale);
    const err = observed.reduce((acc, o) => {
      const nearest = all.reduce((p, c) => (Math.abs(c - o.size) < Math.abs(p - o.size) ? c : p), all[0]);
      return acc + Math.abs(nearest - o.size) * o.weight;
    }, 0);
    if (err / total < bestErr) {
      bestErr = err / total;
      bestRatio = ratio;
    }
  }
  return { base, ratio: bestRatio, scale: buildScale(base, bestRatio) };
}

function buildScale(base: number, ratio: number): Record<TypeScaleKey, number> {
  const at = (n: number) => Math.round(base * Math.pow(ratio, n));
  return {
    xs: at(-2),
    sm: at(-1),
    base: at(0),
    lg: at(1),
    xl: at(2),
    "2xl": at(3),
    "3xl": at(4),
    "4xl": at(5),
    "5xl": at(6),
  };
}

// ── 主推导 ────────────────────────────────────────────────────

interface Cluster {
  color: Rgb;
  weight: number;
  count: number;
  selector?: string;
  /** 代表值的来源权重 —— 代表色取"簇内权重最高的实色"，不做平均 */
  bestWeight: number;
}

/**
 * 按 HSL 距离聚类（同色族合并，避免 #2f6bf6 / #2e6af5 被当成两色）。
 *
 * 代表色为什么不做加权平均：原站大量使用 `rgba(品牌色, .9)` 这类半透明写法，
 * 合成后会比真品牌色更浅；一旦平均就会把主色"洗淡"（实测 #2f6bf6 → #336ff6）。
 * 反推要的是**站方真正的那个色值**，所以让簇内权重最高的样本胜出，
 * 其他成员只参与频次与总权重统计。
 */
function clusterColors(items: Array<{ c: Rgb; w: number; selector?: string }>): Cluster[] {
  const out: Cluster[] = [];
  for (const it of items) {
    const hsl = rgbToHsl(it.c);
    const hit = out.find((cl) => {
      const ch = rgbToHsl(cl.color);
      return hueDistance(ch.h, hsl.h) < 0.03 && Math.abs(ch.l - hsl.l) < 0.06 && Math.abs(ch.s - hsl.s) < 0.12;
    });
    if (hit) {
      hit.weight += it.w;
      hit.count += 1;
      if (it.w > hit.bestWeight) {
        hit.bestWeight = it.w;
        hit.color = { ...it.c, a: 1 };
        if (it.selector) hit.selector = it.selector;
      }
    } else {
      out.push({
        color: { ...it.c, a: 1 },
        weight: it.w,
        count: 1,
        selector: it.selector,
        bestWeight: it.w,
      });
    }
  }
  return out.sort((a, b) => b.weight - a.weight);
}

/** 已把 rgba 合成为实色的采样 */
type ResolvedSample = StyleSample & { resolved: Rgb };

function roleSamples(samples: ResolvedSample[], roles: Array<StyleSample["role"]>): ResolvedSample[] {
  return samples.filter((s) => roles.includes(s.role));
}

const FALLBACK_TEXT: Record<ThemeSpec["scheme"], Rgb> = {
  light: { r: 17, g: 20, b: 28, a: 1 },
  dark: { r: 240, g: 240, b: 245, a: 1 },
};

/**
 * 从采集证据推导主题令牌。
 *
 * @param level fidelity = 忠实原样（仅事实）；balanced/elevated = 叠加确定性美化规则
 */
export function extractTheme(samples: StyleSample[], opts: ExtractThemeOptions = {}): ThemeSpec {
  const threshold = opts.neutralSaturationThreshold ?? 0.15;
  const level: PolishLevel = opts.polish ?? "balanced";
  const changes: ThemeSpec["changes"] = [];

  const opaque: ResolvedSample[] = samples
    .map((s) => {
      const fg = parseColor(s.color);
      if (!fg) return null;
      const bg = parseColor(s.contextBg) ?? { r: 255, g: 255, b: 255, a: 1 };
      const c = fg.a < 1 ? composite(fg, bg) : { ...fg, a: 1 };
      return { ...s, resolved: c };
    })
    .filter((x): x is ResolvedSample => x !== null);

  const bgClusters = clusterColors(
    roleSamples(opaque, ["background", "sectionBackground", "cardBackground"]).map((s) => ({
      c: s.resolved,
      w: s.weight,
      selector: s.source?.selector,
    })),
  );
  // 页面底色 = "role=background 里权重最大的那个"（body 本身拿的就是这个角色）。
  // 老口径是"第一个中性簇" —— 近黑色（#100e12）的 HSL 饱和度只有 0.125，被判成中性，
  // 于是把真正的 body 底色（#100c06）挤掉，页面底色直接取错（实测近黑底 + 琥珀正文）。
  const bodyRoleClusters = clusterColors(
    roleSamples(opaque, ["background"]).map((s) => ({
      c: s.resolved,
      w: s.weight,
      selector: s.source?.selector,
    })),
  );
  const pageBg = bodyRoleClusters[0] ?? bgClusters.find((c) => isNeutral(c.color, threshold)) ?? bgClusters[0] ?? {
    color: { r: 255, g: 255, b: 255, a: 1 },
    weight: 0,
    count: 0,
  };
  const scheme: ThemeSpec["scheme"] = relativeLuminance(pageBg.color) > 0.45 ? "light" : "dark";

  // 品牌色：button / accent / link 里最重的非中性色（按钮权重加权，主 CTA 色优先浮出）
  const brandClusters = clusterColors(
    roleSamples(opaque, ["button", "accent", "link"]).map((s) => ({
      c: s.resolved,
      w: s.role === "button" ? s.weight * 1.4 : s.weight,
      selector: s.source?.selector,
    })),
  );
  const brandish = brandClusters.filter(
    (c) => !isNeutral(c.color, threshold) && !isOnBrandForeground(c.color, scheme),
  );
  const primary = brandish[0]?.color ?? { r: 47, g: 107, b: 246, a: 1 };
  const primaryHue = rgbToHsl(primary).h;
  const secondary =
    brandish.find((c) => c !== brandish[0] && hueDistance(rgbToHsl(c.color).h, primaryHue) > 0.08)?.color ??
    shade(primary, scheme === "dark" ? 0.12 : -0.12);
  const accentCandidate = brandish.find((c) => {
    const d = hueDistance(rgbToHsl(c.color).h, primaryHue);
    return d > 0.2 && d < 0.55;
  });
  const accent = accentCandidate?.color ?? shade(primary, scheme === "dark" ? 0.18 : -0.18);
  const linkCluster = clusterColors(
    roleSamples(opaque, ["link"]).map((s) => ({ c: s.resolved, w: s.weight })),
  );
  const link: Rgb =
    linkCluster[0] && !isNeutral(linkCluster[0].color, threshold) && !isOnBrandForeground(linkCluster[0].color, scheme)
      ? linkCluster[0].color
      : primary;

  // 文字层：标题取 heading 角色最重者；正文取 text 角色最重且**不是品牌/强调色**者；
  // 辅助文字取剩余里对比度最低者（最"退后"的一支）。
  // 老口径是"按亮度取第二亮"，会把强调色（#fbbf24 徽标字）当成正文色。
  const textClusters = clusterColors(
    roleSamples(opaque, ["text", "heading"]).map((s) => ({
      c: s.resolved,
      w: s.weight,
      selector: s.source?.selector,
    })),
  );
  const headingClusters = clusterColors(
    roleSamples(opaque, ["heading"]).map((s) => ({
      c: s.resolved,
      w: s.weight,
      selector: s.source?.selector,
    })),
  );
  const bodyTextClusters = clusterColors(
    roleSamples(opaque, ["text"]).map((s) => ({
      c: s.resolved,
      w: s.weight,
      selector: s.source?.selector,
    })),
  );
  const brandHues = brandish.map((c) => rgbToHsl(c.color).h);
  const isBrandHue = (c: Rgb) => {
    const hsl = rgbToHsl(c);
    // 低彩度的高亮文字（#e2e8f0 / #e5e7eb 这类白灰系）不是强调色 ——
    // 只看色相距离会把它们连同品牌色一起误杀（色相阈值 0.06 ≈ 21.6°，白灰系极易撞上）。
    if (hsl.s < 0.35) return false;
    return brandHues.some((bh) => hueDistance(bh, hsl.h) < 0.06);
  };
  const heading = headingClusters[0]?.color ?? textClusters[0]?.color ?? FALLBACK_TEXT[scheme];
  const bodyCandidates = bodyTextClusters.filter(
    (c) => !isBrandHue(c.color) && toHex(c.color) !== toHex(heading),
  );
  const body = bodyCandidates[0]?.color ?? heading;
  const mutedCandidates = textClusters.filter(
    (c) => toHex(c.color) !== toHex(heading) && toHex(c.color) !== toHex(body),
  );
  const muted =
    [...mutedCandidates].sort((a, b) => relativeLuminance(a.color) - relativeLuminance(b.color))[0]?.color ??
    shade(heading, scheme === "dark" ? 0.18 : -0.22);
  const inverse: Rgb = scheme === "dark" ? { r: 17, g: 20, b: 28, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };

  const borderClusters = clusterColors(
    roleSamples(opaque, ["border"]).map((s) => ({ c: s.resolved, w: s.weight })),
  );
  const border = borderClusters[0]?.color ?? shade(pageBg.color, scheme === "dark" ? 0.12 : -0.1);

  const bgHex = toHex(pageBg.color);
  const surfaceAlt =
    bgClusters.find((c) => toHex(c.color) !== bgHex)?.color ??
    shade(pageBg.color, scheme === "dark" ? 0.04 : -0.03);
  const altHex = toHex(surfaceAlt);
  const surface =
    bgClusters.find((c) => toHex(c.color) !== bgHex && toHex(c.color) !== altHex)?.color ??
    shade(pageBg.color, scheme === "dark" ? 0.06 : 0.02);

  const radius = convergeRadius(
    opaque.map((s) => s.borderRadiusPx).filter((v): v is number => typeof v === "number"),
  );
  const spaceValues = opaque.flatMap((s) => [...(s.paddingPx ?? []), ...(s.gapPx ?? [])]);
  const spaceBase = spaceValues.length ? snap8(spaceValues.sort((a, b) => a - b)[Math.floor(spaceValues.length * 0.35)]) : 8;
  const space = Array.from({ length: 10 }, (_, i) => spaceBase * (i + 1) * (i >= 6 ? 2 : 1));

  const fonts = clusterFonts(opaque);
  const typeObserved = opaque
    .filter((s) => typeof s.fontSize === "number")
    .map((s) => ({ size: s.fontSize as number, weight: s.weight }));
  const fitted = fitTypeScale(typeObserved, opts.baseFontSize ?? 16);
  const fontSize = { ...fitted.scale };

  const distinctColors = new Set(opaque.map((s) => toHex(s.resolved))).size;
  const totalWeight = opaque.reduce((acc, s) => acc + s.weight, 0);
  const brandCoverage =
    opaque.reduce((acc, s) => acc + (isNeutral(s.resolved, threshold) ? 0 : s.weight), 0) /
    Math.max(1, totalWeight);

  // ── 声明令牌覆盖（:root 自定义属性 = 原站自己写下的事实，优先于颜色数学）──
  // 覆盖后所有派生项（hover/active/onPrimary/link/borderStrong）都按**新主色**重算，
  // 否则会出现"主色是声明值、悬停色还是旧推导值"的半状态。
  const declared = resolveDeclaredTokens(opts.cssVars);
  const declBg = declared.surfaceBackground
    ? parseColor(normalizeDeclaredColor(declared.surfaceBackground.value) ?? "")
    : null;
  const bgFinal: Rgb = declBg ?? pageBg.color;
  const decl = (tok: { value: string } | undefined): Rgb | null => {
    if (!tok) return null;
    const norm = normalizeDeclaredColor(tok.value, bgFinal);
    if (!norm) return null;
    return parseColor(norm);
  };
  const dPrimary = decl(declared.brandPrimary);
  const dSecondary = decl(declared.brandSecondary);
  const dSurface = decl(declared.surfaceSurface);
  const dBorder = decl(declared.border);
  const dHeading = decl(declared.textHeading);
  const dBody = decl(declared.textBody);
  const dMuted = decl(declared.textMuted);

  const primaryF = dPrimary ?? primary;
  const secondaryF = dSecondary ?? secondary;
  const accentF = dPrimary ? shade(primaryF, scheme === "dark" ? 0.18 : -0.18) : accent;
  const linkF = dPrimary ? primaryF : link;
  const surfaceF = dSurface ?? surface;
  const surfaceAltF = surfaceAlt;
  const borderF = dBorder ?? border;
  const borderStrongF = shade(borderF, scheme === "dark" ? 0.1 : -0.12);
  const headingF = dHeading ?? heading;
  const bodyF = dBody ?? body;
  const mutedF = dMuted ?? muted;

  /** 被声明值覆盖的令牌路径 —— polish 不得再动它们（原样事实优先于美化规则） */
  const declaredPaths = new Set<string>();
  if (dPrimary) declaredPaths.add("brand.primary");
  if (dSecondary) declaredPaths.add("brand.secondary");
  if (declBg) declaredPaths.add("surface.background");
  if (dSurface) declaredPaths.add("surface.surface");
  if (dBorder) declaredPaths.add("surface.border");
  if (dHeading) declaredPaths.add("text.heading");
  if (dBody) declaredPaths.add("text.body");
  if (dMuted) declaredPaths.add("text.muted");

  const spec: ThemeSpec = {
    scheme,
    brand: {
      primary: toHex(primaryF),
      primaryHover: toHex(shade(primaryF, scheme === "dark" ? 0.08 : -0.07)),
      primaryActive: toHex(shade(primaryF, scheme === "dark" ? 0.14 : -0.13)),
      onPrimary: toHex(onColor(primaryF)),
      secondary: toHex(secondaryF),
      accent: toHex(accentF),
      link: toHex(linkF),
    },
    surface: {
      background: toHex(bgFinal),
      surface: toHex(surfaceF),
      surfaceAlt: toHex(surfaceAltF),
      border: toHex(borderF),
      borderStrong: toHex(borderStrongF),
    },
    text: {
      heading: toHex(headingF),
      body: toHex(bodyF),
      muted: toHex(mutedF),
      inverse: toHex(inverse),
    },
    shape: {
      radiusSm: radius.sm,
      radiusMd: radius.md,
      radiusLg: radius.lg,
      radiusPill: radius.pill,
      shadow1: "0 1px 2px rgba(16, 24, 40, 0.06), 0 1px 3px rgba(16, 24, 40, 0.10)",
      shadow2: "0 4px 12px rgba(16, 24, 40, 0.08), 0 2px 4px rgba(16, 24, 40, 0.06)",
      shadow3: "0 12px 32px rgba(16, 24, 40, 0.12), 0 4px 8px rgba(16, 24, 40, 0.08)",
      space,
    },
    type: {
      fontSans: fonts.sans,
      fontDisplay: fonts.display,
      fontSize,
      lineHeightTight: 1.25,
      lineHeightNormal: 1.6,
      lineHeightRelaxed: 1.8,
    },
    raw: {
      brand: {
        primary: toHex(primaryF),
        primaryHover: toHex(shade(primaryF, scheme === "dark" ? 0.08 : -0.07)),
        primaryActive: toHex(shade(primaryF, scheme === "dark" ? 0.14 : -0.13)),
        onPrimary: toHex(onColor(primaryF)),
        secondary: toHex(secondaryF),
        accent: toHex(accentF),
        link: toHex(linkF),
      },
      surface: {
        background: toHex(bgFinal),
        surface: toHex(surfaceF),
        surfaceAlt: toHex(surfaceAltF),
        border: toHex(borderF),
        borderStrong: toHex(borderStrongF),
      },
      text: { heading: toHex(headingF), body: toHex(bodyF), muted: toHex(mutedF), inverse: toHex(inverse) },
    },
    provenance: {
      "brand.primary": dPrimary
        ? { selector: declared.brandPrimary!.varName }
        : { selector: brandish[0]?.selector, weight: brandish[0]?.weight },
      "surface.background": declBg
        ? { selector: declared.surfaceBackground!.varName }
        : { selector: pageBg.selector, weight: pageBg.weight },
      "text.body": dBody
        ? { selector: declared.textBody!.varName }
        : { selector: bodyCandidates[0]?.selector, weight: bodyCandidates[0]?.weight },
    },
    changes,
    stats: { sampleCount: opaque.length, distinctColors, brandCoverage },
  };

  if (level !== "fidelity") applyPolishRules(spec, level, changes, declaredPaths);
  return spec;
}

/**
 * 确定性美化规则：只改可量化项，不改版式骨架、不加原站没有的元素。
 * `skip` 里是被原站声明值占住的令牌 —— 声明是事实，美化不得篡改。
 */
function applyPolishRules(spec: ThemeSpec, level: PolishLevel, changes: ThemeSpec["changes"], skip?: Set<string>) {
  const bg = parseColor(spec.surface.background)!;
  const targets: Array<[keyof ThemeSpec["text"], number]> =
    level === "elevated"
      ? [["heading", 8], ["body", 7], ["muted", 4.5]]
      : [["heading", 7], ["body", 4.5], ["muted", 3]];

  for (const [key, target] of targets) {
    if (skip?.has(`text.${key}`)) continue;
    const fg = parseColor(spec.text[key])!;
    const before = contrast(fg, bg);
    if (before < target) {
      const fixed = ensureContrast(fg, bg, target);
      const after = toHex(fixed.color);
      changes.push({
        token: `text.${key}`,
        rule: "wcag-contrast",
        before: spec.text[key],
        after,
        metricBefore: Number(before.toFixed(2)),
        metricAfter: Number(fixed.ratio.toFixed(2)),
      });
      spec.text[key] = after;
    }
  }

  // 正文行高：过小会显得廉价
  if (spec.type.lineHeightNormal < 1.5) spec.type.lineHeightNormal = 1.6;

  // 圆角去脏值：原站常见 3/5/7/13/17px 混用，吸附到同一把梯子上并保证 sm ≤ md ≤ lg
  const snapLadder = (v: number) =>
    RADIUS_LADDER.reduce(
      (prev, cur) => (Math.abs(cur - v) < Math.abs(prev - v) ? cur : prev),
      RADIUS_LADDER[0],
    );
  const rSm = snapLadder(spec.shape.radiusSm);
  const rMd = Math.max(rSm, snapLadder(spec.shape.radiusMd));
  const rLg = Math.max(rMd, snapLadder(spec.shape.radiusLg));
  if (rSm !== spec.shape.radiusSm || rMd !== spec.shape.radiusMd || rLg !== spec.shape.radiusLg) {
    changes.push({
      token: "shape.radius",
      rule: "radius-ladder",
      before: `${spec.shape.radiusSm}/${spec.shape.radiusMd}/${spec.shape.radiusLg}`,
      after: `${rSm}/${rMd}/${rLg}`,
    });
    spec.shape.radiusSm = rSm;
    spec.shape.radiusMd = rMd;
    spec.shape.radiusLg = rLg;
  }

  // 留白归一到 8pt 栅格（脏值 13/17/22 → 16/16/24）
  const snappedSpace = spec.shape.space.map((v) => snap8(v));
  if (snappedSpace.some((v, i) => v !== spec.shape.space[i])) {
    changes.push({
      token: "shape.space",
      rule: "8pt-grid",
      before: spec.shape.space.join("/"),
      after: snappedSpace.join("/"),
    });
    spec.shape.space = snappedSpace;
  }

  if (level === "elevated") {
    // 区块分层：surfaceAlt 拉大与 background 的明度差，分区更清楚
    const alt = parseColor(spec.surface.surfaceAlt)!;
    const gap = Math.abs(relativeLuminance(alt) - relativeLuminance(bg));
    if (gap < 0.05) {
      const nudged = toHex(shade(alt, spec.scheme === "dark" ? 0.06 : -0.05));
      changes.push({ token: "surface.surfaceAlt", rule: "section-separation", before: spec.surface.surfaceAlt, after: nudged });
      spec.surface.surfaceAlt = nudged;
    }
  }
}

function clusterFonts(samples: ResolvedSample[]) {
  const weights = new Map<string, number>();
  /** 首字体名 → 该簇内权重最高的样本的**完整字体栈** */
  const stacks = new Map<string, { stack: string; weight: number }>();
  for (const s of samples) {
    if (!s.fontFamily) continue;
    const first = s.fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "");
    if (!first || first === "inherit") continue;
    weights.set(first, (weights.get(first) ?? 0) + s.weight);
    const prev = stacks.get(first);
    if (!prev || prev.weight < s.weight) stacks.set(first, { stack: s.fontFamily, weight: s.weight });
  }
  const sorted = [...weights.entries()].sort((a, b) => b[1] - a[1]);
  const pick = (key: string | undefined, fallback: string) => {
    if (!key) return fallback;
    // 保留完整栈（`-apple-system, BlinkMacSystemFont, 'Segoe UI', ...`）——
    // 只留首字体会在 Windows 上掉回 Times New Roman，跨平台还原度直接崩。
    const stack = stacks.get(key)?.stack ?? key;
    return stack.includes(",") ? stack : stack.startsWith("'") ? stack : `'${stack}'`;
  };
  const sans = pick(sorted[0]?.[0], "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif");
  const display = sorted[1]?.[0] ? pick(sorted[1][0], sans) : sans;
  return { sans, display };
}

/**
 * 从单一品牌色生成可运维的起手主题（面板"从品牌色生成"入口；纯确定性）。
 * - hover/active：同色相明度 ±（品牌一致，shade 既有定案）；onPrimary 走对比度判定；
 * - accent：色相 +150° 补色、饱和度保底 0.6，避免与主色打架也避免灰糊；
 * - 表面/文字/形状/字族：中性缺省档（light scheme），面板可逐令牌再调；
 * - 非法色值返回 null（面板据此报"色值不合法"，不造半破主题）。
 */
export function createStarterTheme(primary: string): SceneTheme | null {
  const brand = parseColor(primary);
  if (!brand) return null;
  const hsl = rgbToHsl(brand);
  const accent = { ...hslToRgb((hsl.h + 150) % 360, Math.max(hsl.s, 0.6), 0.55), a: 1 };
  return {
    scheme: "light",
    brand: {
      primary: toHex(brand),
      primaryHover: toHex(shade(brand, 0.06)),
      primaryActive: toHex(shade(brand, -0.08)),
      onPrimary: toHex(onColor(brand)),
      secondary: "#f5f7fb",
      accent: toHex(accent),
      link: toHex(brand),
    },
    surface: {
      background: "#ffffff",
      surface: "#ffffff",
      surfaceAlt: "#f6f8fb",
      border: "#e5e9f0",
      borderStrong: "#c9d2e0",
    },
    text: { heading: "#101828", body: "#344054", muted: "#667085", inverse: "#ffffff" },
    shape: {
      radiusSm: 4, radiusMd: 8, radiusLg: 12, radiusPill: 999,
      shadow1: "0 1px 2px rgba(16,24,40,0.06)",
      shadow2: "0 2px 8px rgba(16,24,40,0.08)",
      shadow3: "0 8px 24px rgba(16,24,40,0.12)",
      space: [4, 8, 12, 16, 24, 32, 48, 64],
    },
    type: {
      fontSans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      fontDisplay: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      fontSize: { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, "2xl": 24, "3xl": 30, "4xl": 36, "5xl": 48 },
      lineHeightTight: 1.2, lineHeightNormal: 1.5, lineHeightRelaxed: 1.7,
    },
  };
}

/**
 * 把主题令牌序列化成 :root CSS 变量块。
 * S2 接线定案（第十六轮）：词表唯一事实源在 `src/shared/themeVars.ts`，
 * 本函数只做 :root 包裹（与产物链/编辑区共表，字节序一致，勿再回退出第二份）。
 * 参数收 SceneTheme（ThemeSpec 的结构子集）：全量 ThemeSpec 可直接传入。
 */
export function themeToCssVars(theme: SceneTheme): string {
  const entries = sceneThemeVarEntries(theme);
  return `:root {\n  ${entries.join(";\n  ")};\n}`;
}
