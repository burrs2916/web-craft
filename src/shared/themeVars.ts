/**
 * 站点主题令牌 → CSS 变量的唯一词表（S2 主题接线，账本第十六轮）。
 *
 * 单一事实源契约（勿再回退）：
 * - 变量名表 + 取值序列化只在本文件定义一处；三个消费方全部复用——
 *   ① `src/reverse/theme/deriveTheme.ts#themeToCssVars`（反推导演物，:root 块）
 *   ② `src/codegen`（引擎直出 + 四脚手架发布链，buildSceneThemeCSS）
 *   ③ 编辑区画布（sceneThemeVarStyle，emotion sx 自定义属性）
 * - 结构校验宽松：残破/缺族的 theme 返回空串/空对象，宁可不注入，不产出半破 CSS。
 * - 值消毒：剪掉可越界字符（`< > { } ; ` " \` 反斜杠与控制符），
 *   防从库中回读的脏数据在 <style> / JS 字符串字面量里越狱。
 */
import type { SceneTheme } from "../types/scene";
import type { TypeScaleKey } from "../reverse/types";

const SCALE_KEYS: TypeScaleKey[] = ["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl"];

/** 可越出声明/规则/style 标签的值内危险字符（单引号保留：字体名 'Segoe UI' 合法且必要） */
const UNSAFE_VALUE_CHARS = /[<>{};`"\\\r\n\t]/g;

/** 消毒单个令牌值：越界字符剪除后 trim；数值原样放行 */
export function sanitizeThemeValue(v: string | number): string {
  return String(v).replace(UNSAFE_VALUE_CHARS, "").trim();
}

/**
 * 结构最小校验：只确认"能序列化出合法 CSS"的必要形状。
 * 不要求 raw/provenance/changes/stats —— SceneTheme 本就是审计字段的裁剪子集。
 */
export function isSceneTheme(value: unknown): value is SceneTheme {
  if (!value || typeof value !== "object") return false;
  const t = value as Record<string, any>;
  if (t.scheme !== "light" && t.scheme !== "dark") return false;
  const strMap = (m: unknown, keys: string[]) =>
    !!m && typeof m === "object" && keys.every((k) => typeof (m as any)[k] === "string");
  const numMap = (m: unknown, keys: string[]) =>
    !!m && typeof m === "object" && keys.every((k) => typeof (m as any)[k] === "number");
  if (!strMap(t.brand, ["primary", "primaryHover", "primaryActive", "onPrimary", "secondary", "accent", "link"])) return false;
  if (!strMap(t.surface, ["background", "surface", "surfaceAlt", "border", "borderStrong"])) return false;
  if (!strMap(t.text, ["heading", "body", "muted", "inverse"])) return false;
  if (!numMap(t.shape, ["radiusSm", "radiusMd", "radiusLg", "radiusPill"])) return false;
  if (!t.shape || typeof t.shape.space !== "object" || Array.isArray(t.shape.space) === false) return false;
  if (!t.type || typeof t.type !== "object" || !t.type.fontSize || typeof t.type.fontSize !== "object") return false;
  if (!SCALE_KEYS.every((k) => typeof (t.type.fontSize as any)[k] === "number")) return false;
  return true;
}

/**
 * 全量令牌 → `--wc-*: value` 条目（顺序即产物字节序，改动需同步孪生锁测试）。
 * 条目内不做 :root 包裹——由消费方决定挂载位置（style.css / <style> / sx）。
 */
export function sceneThemeVarEntries(theme: SceneTheme): string[] {
  const t = theme;
  return [
    `--wc-scheme: ${sanitizeThemeValue(t.scheme)}`,
    `--wc-primary: ${sanitizeThemeValue(t.brand.primary)}`,
    `--wc-primary-hover: ${sanitizeThemeValue(t.brand.primaryHover)}`,
    `--wc-primary-active: ${sanitizeThemeValue(t.brand.primaryActive)}`,
    `--wc-on-primary: ${sanitizeThemeValue(t.brand.onPrimary)}`,
    `--wc-secondary: ${sanitizeThemeValue(t.brand.secondary)}`,
    `--wc-accent: ${sanitizeThemeValue(t.brand.accent)}`,
    `--wc-link: ${sanitizeThemeValue(t.brand.link)}`,
    `--wc-bg: ${sanitizeThemeValue(t.surface.background)}`,
    `--wc-surface: ${sanitizeThemeValue(t.surface.surface)}`,
    `--wc-surface-alt: ${sanitizeThemeValue(t.surface.surfaceAlt)}`,
    `--wc-border: ${sanitizeThemeValue(t.surface.border)}`,
    `--wc-border-strong: ${sanitizeThemeValue(t.surface.borderStrong)}`,
    `--wc-text-heading: ${sanitizeThemeValue(t.text.heading)}`,
    `--wc-text-body: ${sanitizeThemeValue(t.text.body)}`,
    `--wc-text-muted: ${sanitizeThemeValue(t.text.muted)}`,
    `--wc-text-inverse: ${sanitizeThemeValue(t.text.inverse)}`,
    `--wc-radius-sm: ${t.shape.radiusSm}px`,
    `--wc-radius-md: ${t.shape.radiusMd}px`,
    `--wc-radius-lg: ${t.shape.radiusLg}px`,
    `--wc-radius-pill: ${t.shape.radiusPill}px`,
    `--wc-shadow-1: ${sanitizeThemeValue(t.shape.shadow1)}`,
    `--wc-shadow-2: ${sanitizeThemeValue(t.shape.shadow2)}`,
    `--wc-shadow-3: ${sanitizeThemeValue(t.shape.shadow3)}`,
    `--wc-font-sans: ${sanitizeThemeValue(t.type.fontSans)}`,
    `--wc-font-display: ${sanitizeThemeValue(t.type.fontDisplay)}`,
    ...SCALE_KEYS.map((k) => `--wc-fs-${k}: ${t.type.fontSize[k]}px`),
    `--wc-lh-tight: ${t.type.lineHeightTight}`,
    `--wc-lh-normal: ${t.type.lineHeightNormal}`,
    `--wc-lh-relaxed: ${t.type.lineHeightRelaxed}`,
    ...(t.shape.space as number[]).map((v, i) => `--wc-space-${i + 1}: ${v}px`),
  ];
}

/**
 * 站点主题 → `:root{--wc-*}` 样式块（产物链注入入口）。
 * 无主题/残破主题 → 空串（调用方据此跳过注入，老场景产物字节零变）。
 */
export function buildSceneThemeCSS(theme: SceneTheme | null | undefined): string {
  if (!isSceneTheme(theme)) return "";
  const entries = sceneThemeVarEntries(theme);
  return `:root {\n  ${entries.join(";\n  ")};\n}`;
}

/** 编辑区画布用：`--wc-* → 值` 的 style 对象（emotion sx 直放，自定义属性随 DOM 继承） */
export function sceneThemeVarStyle(theme: SceneTheme | null | undefined): Record<string, string> {
  if (!isSceneTheme(theme)) return {};
  const out: Record<string, string> = {};
  for (const line of sceneThemeVarEntries(theme)) {
    const idx = line.indexOf(": ");
    if (idx > 0) out[line.slice(0, idx)] = line.slice(idx + 2);
  }
  return out;
}
