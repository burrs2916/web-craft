import { describe, expect, it } from "vitest";

import {
  composite,
  contrast,
  ensureContrast,
  convergeRadius,
  extractTheme,
  fitTypeScale,
  onColor,
  parseColor,
  relativeLuminance,
  shade,
  snap8,
  themeToCssVars,
  toHex,
} from "../theme/deriveTheme";
import type { StyleSample } from "../types";

describe("颜色解析", () => {
  it("支持 hex 3/4/6/8、rgb/rgba、hsl、色名", () => {
    expect(toHex(parseColor("#fff")!)).toBe("#ffffff");
    expect(toHex(parseColor("#2f6bf6")!)).toBe("#2f6bf6");
    expect(toHex(parseColor("rgb(47, 107, 246)")!)).toBe("#2f6bf6");
    expect(parseColor("rgba(0,0,0,.5)")!.a).toBeCloseTo(0.5);
    expect(toHex(parseColor("#2f6bf6ff")!)).toBe("#2f6bf6");
    expect(toHex(parseColor("hsl(0, 100%, 50%)")!)).toBe("#ff0000");
    expect(toHex(parseColor("white")!)).toBe("#ffffff");
  });

  it("非法值返回 null，不抛异常", () => {
    expect(parseColor(undefined)).toBeNull();
    expect(parseColor("")).toBeNull();
    expect(parseColor("not-a-color")).toBeNull();
    expect(parseColor("#gg")).toBeNull();
  });

  it("半透明色按背景合成为实色", () => {
    const fg = parseColor("rgba(0, 0, 0, 0.5)")!;
    const bg = parseColor("#ffffff")!;
    const out = composite(fg, bg);
    expect(out.a).toBe(1);
    expect(out.r).toBe(128);
    expect(out.g).toBe(128);
    expect(out.b).toBe(128);
  });
});

describe("WCAG 对比度", () => {
  it("黑白对比度为 21，同色为 1", () => {
    const white = parseColor("#ffffff")!;
    const black = parseColor("#000000")!;
    expect(contrast(white, black)).toBeCloseTo(21, 0.01);
    expect(contrast(white, white)).toBeCloseTo(1, 0.001);
  });

  it("ensureContrast 把不合格前景推到目标阈值，且只动明度", () => {
    const bg = parseColor("#ffffff")!;
    const weak = parseColor("#b0b4bb")!; // 约 2.0:1
    expect(contrast(weak, bg)).toBeLessThan(3);
    const { color, ratio } = ensureContrast(weak, bg, 4.5);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(toHex(color).length).toBe(7);
    // 蓝色样本：修完必须变暗（底色亮 → 压暗前景），且仍在色相族内
    const blue = parseColor("#8fb2ff")!;
    const fixed = ensureContrast(blue, bg, 4.5).color;
    expect(relativeLuminance(fixed)).toBeLessThan(relativeLuminance(blue));
  });

  it("shade 只改明度、onColor 选出可读前景", () => {
    const brand = parseColor("#2f6bf6")!;
    expect(relativeLuminance(shade(brand, -0.1))).toBeLessThan(relativeLuminance(brand));
    expect(onColor(brand).r).toBe(255); // 深蓝上应放白
    expect(onColor(parseColor("#ffd54d")!).r).toBeLessThanOrEqual(20); // 亮黄上应放深灰
  });
});

describe("栅格与音阶", () => {
  it("snap8 吸附到 4 的倍数且不小于 4", () => {
    expect(snap8(13)).toBe(12);
    expect(snap8(17)).toBe(16);
    expect(snap8(22)).toBe(24);
    expect(snap8(1)).toBe(4);
  });

  it("convergeRadius 无数据时给安全默认，有数据时按分位收敛", () => {
    expect(convergeRadius([])).toEqual({ sm: 4, md: 8, lg: 16, pill: 999 });
    const r = convergeRadius([3, 4, 4, 6, 8, 8, 12, 24]);
    expect(r.sm).toBeLessThanOrEqual(r.md);
    expect(r.md).toBeLessThanOrEqual(r.lg);
    expect(r.pill).toBe(999);
  });

  it("fitTypeScale 产出单调音阶，空输入用兜底 base", () => {
    const empty = fitTypeScale([], 16);
    expect(empty.base).toBe(16);
    const s = empty.scale;
    expect(s.xs).toBeLessThan(s.sm);
    expect(s.sm).toBeLessThan(s.base);
    expect(s.base).toBeLessThan(s.lg);
    expect(s.lg).toBeLessThan(s.xl);
    expect(s["4xl"]).toBeLessThan(s["5xl"]);

    const fitted = fitTypeScale([
      { size: 16, weight: 500 },
      { size: 20, weight: 120 },
      { size: 24, weight: 90 },
      { size: 32, weight: 60 },
      { size: 48, weight: 30 },
      { size: 14, weight: 200 },
    ]);
    expect(fitted.base).toBe(16);
    expect(fitted.ratio).toBeGreaterThanOrEqual(1.125);
    expect(fitted.ratio).toBeLessThanOrEqual(1.5);
  });
});

/** 一个典型浅色营销页的采样（含 alpha、含对比度不足的次要文字） */
const LIGHT_SITE: StyleSample[] = [
  { weight: 9000, role: "background", color: "#ffffff", source: { selector: "body" } },
  { weight: 2000, role: "sectionBackground", color: "#f7f8fa", source: { selector: "section.alt" } },
  { weight: 1500, role: "cardBackground", color: "#ffffff", source: { selector: ".card" } },
  { weight: 6000, role: "text", color: "#1a1c22", fontSize: 16, fontFamily: "Inter, sans-serif" },
  { weight: 1200, role: "heading", color: "#0b0d12", fontSize: 40, fontFamily: "Poppins, sans-serif" },
  { weight: 2200, role: "text", color: "#b0b4bb", fontSize: 14 }, // 对比度不足，应被规整
  { weight: 800, role: "border", color: "#e6e8eb" },
  { weight: 900, role: "button", color: "#2f6bf6", borderRadiusPx: 8, paddingPx: [12, 24] },
  { weight: 300, role: "button", color: "rgba(47,107,246,0.9)", contextBg: "#ffffff", borderRadiusPx: 8 },
  { weight: 200, role: "link", color: "#2f6bf6" },
  { weight: 150, role: "accent", color: "#ff5c7c", borderRadiusPx: 6 },
];

describe("extractTheme（浅色站）", () => {
  const theme = extractTheme(LIGHT_SITE, { polish: "balanced" });

  it("判定为 light，并正确分出页面底 / 区块底 / 卡片底", () => {
    expect(theme.scheme).toBe("light");
    expect(theme.surface.background).toBe("#ffffff");
    expect(theme.surface.surfaceAlt).not.toBe(theme.surface.background);
  });

  it("品牌主色取按钮上的非中性色，且派生 hover/active/onPrimary", () => {
    expect(theme.brand.primary).toBe("#2f6bf6");
    expect(theme.brand.primaryHover).not.toBe(theme.brand.primary);
    expect(theme.brand.primaryActive).not.toBe(theme.brand.primaryHover);
    expect(theme.brand.onPrimary).toBe("#ffffff");
    expect(theme.stats.brandCoverage).toBeGreaterThan(0);
  });

  it("回归：半透明按钮色不得把品牌主色平均洗淡", () => {
    // rgba(47,107,246,.9) 合成后是 #376ff6，加权平均会得到 #336ff6（错）
    // 正确行为：同族聚成一类，代表色取权重最高的真值 #2f6bf6
    expect(theme.brand.primary).not.toBe("#336ff6");
    expect(theme.stats.distinctColors).toBeLessThan(LIGHT_SITE.length);
  });

  it("规整把对比度不足的次要文字顶到可读，并留下可审计记录", () => {
    const bg = parseColor(theme.surface.background)!;
    expect(contrast(parseColor(theme.text.muted)!, bg)).toBeGreaterThanOrEqual(3);
    expect(contrast(parseColor(theme.text.body)!, bg)).toBeGreaterThanOrEqual(4.5);
    const rules = theme.changes.map((c) => c.rule);
    expect(rules).toContain("wcag-contrast");
    const rec = theme.changes.find((c) => c.token === "text.muted")!;
    expect(rec.metricBefore).toBeLessThan(rec.metricAfter!);
  });

  it("raw 保留规整前的原值，可作对照档", () => {
    expect(theme.raw.text.muted).toBe("#b0b4bb");
    expect(theme.raw.text.muted).not.toBe(theme.text.muted);
  });

  it("字体来自采样权重", () => {
    expect(theme.type.fontSans).toContain("Inter");
  });

  it("fidelity 档不做任何改动", () => {
    const raw = extractTheme(LIGHT_SITE, { polish: "fidelity" });
    expect(raw.changes).toHaveLength(0);
    expect(raw.text.muted).toBe("#b0b4bb");
  });
});

describe("extractTheme（暗色站）", () => {
  const theme = extractTheme([
    { weight: 8000, role: "background", color: "#0f172a" },
    { weight: 1200, role: "sectionBackground", color: "#131c33" },
    { weight: 5000, role: "text", color: "#e2e8f0", fontSize: 16 },
    { weight: 900, role: "heading", color: "#f8fafc", fontSize: 44 },
    { weight: 700, role: "button", color: "#38bdf8" },
  ]);

  it("判定为 dark，且标题取最亮者（与浅色站方向相反）", () => {
    expect(theme.scheme).toBe("dark");
    expect(theme.text.heading).toBe("#f8fafc");
    expect(theme.text.body).toBe("#e2e8f0");
    expect(relativeLuminance(parseColor(theme.text.heading)!)).toBeGreaterThan(
      relativeLuminance(parseColor(theme.text.body)!),
    );
  });
});

describe("themeToCssVars", () => {
  it("输出 :root 块并覆盖 brand/surface/text/shape/type 全族令牌", () => {
    const css = themeToCssVars(extractTheme(LIGHT_SITE));
    expect(css.startsWith(":root {")).toBe(true);
    for (const token of [
      "--wc-primary",
      "--wc-bg",
      "--wc-surface-alt",
      "--wc-text-muted",
      "--wc-radius-md",
      "--wc-fs-base",
      "--wc-space-1",
      "--wc-shadow-2",
    ]) {
      expect(css).toContain(token);
    }
  });
});
