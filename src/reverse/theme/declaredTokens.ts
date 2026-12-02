/**
 * 原站声明的 CSS 变量 → web-craft 主题令牌（纯函数，零依赖、零 DOM）。
 *
 * 为什么必须有这一层（颜色数学解决不了的硬边界）：
 * - 品牌色在原站常常**不以实色出现**：`.connect-link` 用 `rgba(239,159,39,.1)` 底 +
 *   `rgba(239,159,39,.3)` 边，标题用 `linear-gradient(135deg,#fcd34d,#ef9f27)`。
 *   实色采样里根本没有 `#ef9f27`，只有合成后的近黑棕 `#1a1406`（品牌底上的深色文字）。
 * - 颜色数学只能从"合成后的观感色"里猜，猜出来的是**观感色**不是**设计令牌**：
 *   实测 primary 被选成 `#1a1406`（近黑）、正文被选成 `#fbbf24`（强调色）。
 * - 而 `:root` 里声明的 `--primary: #ef9f27` 是原站自己写下的事实 —— 不需要猜。
 *
 * 口径纪律：
 * - 只认**精确变量名**（允许 `--color-` / `--theme-` / `--wc-` 前缀变体），
 *   不做"名字里含 primary 就当品牌色"的模糊匹配（`--primary-text-color` 之类会误伤）。
 * - 同一槽位多候选取 CORE_NAMES 顺序靠前者；同核心名多写法取字典序靠前者（确定性）。
 * - 值形状不像颜色的（如 `--shadow: 0 1px 2px ...`）一律不认，交给颜色数学回退。
 */
import type { Rgb } from "./deriveTheme";

/** 可被本层认领的主题令牌槽位 */
export type DeclaredSlot =
  | "brandPrimary"
  | "brandSecondary"
  | "surfaceBackground"
  | "surfaceSurface"
  | "textHeading"
  | "textBody"
  | "textMuted"
  | "border";

export interface DeclaredToken {
  /** 归一化后的值（色值已统一为实色/小写 hex，见 normalizeDeclaredColor） */
  value: string;
  /** 命中的变量名（原样，审计用） */
  varName: string;
}

export type DeclaredThemeTokens = Partial<Record<DeclaredSlot, DeclaredToken>>;

/**
 * 核心名 → 槽位。**数组顺序 = 优先级**（先到先得，后面的不再占位）。
 * 语义归并：`--text-secondary` / `--text-muted` / `--muted` 同属"辅助文字"槽。
 */
const CORE_NAMES: Array<{ slot: DeclaredSlot; names: string[] }> = [
  { slot: "brandPrimary", names: ["brand", "brand-color", "primary", "primary-color", "accent-color"] },
  { slot: "brandSecondary", names: ["secondary", "secondary-color"] },
  { slot: "surfaceBackground", names: ["background", "bg", "page-background", "background-color"] },
  { slot: "surfaceSurface", names: ["surface", "surface-color", "card", "panel"] },
  { slot: "textHeading", names: ["text-heading", "heading", "heading-color", "title-color"] },
  { slot: "textBody", names: ["text-primary", "text", "foreground", "body-color", "text-color"] },
  { slot: "textMuted", names: ["text-secondary", "text-muted", "muted", "muted-color", "secondary-text"] },
  { slot: "border", names: ["border", "border-color"] },
];

/** 允许剥离的命名空间前缀（同一核心名的常见写法变体） */
const NS_PREFIXES = ["color-", "theme-", "wc-", "ui-", "ds-"];

/** 颜色形状判据（不解析，只判"像不像颜色"；解析仍在 deriveTheme 侧） */
const COLOR_SHAPE = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([^()]*\))$/i;

/** 变量名 → 核心名：去 `--` 前缀 + 去命名空间前缀 */
function coreOf(varName: string): string {
  let core = varName.replace(/^--/, "").toLowerCase();
  for (const p of NS_PREFIXES) {
    if (core.startsWith(p)) {
      core = core.slice(p.length);
      break;
    }
  }
  return core;
}

/**
 * 从采集到的 `:root` 自定义属性里认领主题令牌。
 *
 * @param cssVars 采集端 `getComputedStyle(documentElement)` 枚举出的自定义属性
 */
export function resolveDeclaredTokens(cssVars?: Record<string, string> | null): DeclaredThemeTokens {
  const out: DeclaredThemeTokens = {};
  if (!cssVars || typeof cssVars !== "object") return out;

  // 变量名先按字典序定序，保证同核心名多写法时结果与采集顺序无关（确定性）
  const entries = Object.keys(cssVars)
    .map((k) => [k.trim().toLowerCase(), String(cssVars[k] ?? "").trim()] as const)
    .filter(([name]) => name.startsWith("--"))
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  for (const { slot, names } of CORE_NAMES) {
    if (out[slot]) continue;
    for (const name of names) {
      const hit = entries.find(([varName]) => {
        const core = coreOf(varName);
        return core === name || core === `${name}-color`;
      });
      if (!hit) continue;
      const value = hit[1];
      if (!value || !COLOR_SHAPE.test(value)) continue;
      out[slot] = { value, varName: hit[0] };
      break;
    }
  }
  return out;
}

/**
 * 把声明值规范化成可入主题的实色字符串：
 * - 十六进制 → 小写 6 位（`#abc` → `#aabbcc`）
 * - 带 alpha 的 rgb/rgba → 压到底色上（主题令牌是实色语义）
 * - hsl 原样（小写，交给 parseColor）
 */
export function normalizeDeclaredColor(value: string, bg?: Rgb): string | null {
  const v = String(value).trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(v)) {
    const h = v.slice(1);
    return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase();
  }
  const fn = v.match(/^rgba?\(([^)]*)\)$/i);
  if (fn) {
    const parts = fn[1].split(/[,/\s]+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 3) return null;
    const num = (s: string) => (s.endsWith("%") ? (parseFloat(s) / 100) * 255 : parseFloat(s));
    const [r, g, b] = parts.map(num);
    const a = parts.length >= 4 ? parseFloat(parts[3]) : 1;
    if ([r, g, b].some((n) => Number.isNaN(n))) return null;
    const cl = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
    if (a >= 1 || !bg) return `rgb(${cl(r)}, ${cl(g)}, ${cl(b)})`;
    const mix = (f: number, bgc: number) => Math.round(f * a + bgc * (1 - a));
    return `rgb(${mix(r, bg.r)}, ${mix(g, bg.g)}, ${mix(b, bg.b)})`;
  }
  if (/^hsla?\([^()]*\)$/i.test(v)) return v.toLowerCase();
  return null;
}
