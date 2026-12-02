/**
 * 主题推导契约：声明令牌优先 + 颜色数学的三个根因修复。
 *
 * 背景（实测根因，非推测）：
 * - 原站品牌色只以 `rgba(239,159,39,.1)` 底 / 渐变停点 / 半透明边框出现，
 *   实色采样里没有品牌实色，只有品牌底上的深色前景字 `#1a1406`（近黑）。
 *   旧口径让这个 on-brand 前景顶掉品牌位 → brand.primary = `#1a1406`（近黑）。
 * - 页面底色旧口径取"第一个中性簇"，近黑色 `#100e12` 的 HSL 饱和度只有 0.125 被判中性，
 *   把真正的 body 底色 `#100c06` 挤掉 → surface.background 取错。
 * - 文字层旧口径按亮度取"第二亮"，把强调色 `#fbbf24`（徽标字）当成正文 → text.body 取错。
 *
 * 修法分两层：
 * ① 采集端直采 `:root` 声明的 CSS 变量（原站写下的事实，优先于任何推导）；
 * ② 颜色数学兜底路径本身修对（无 CSS 变量的站点也得对）。
 */
import { describe, expect, it } from "vitest";
import { extractTheme } from "../theme/deriveTheme";
import { resolveDeclaredTokens } from "../theme/declaredTokens";
import type { StyleSample } from "../types";

/** 参考站（biosphere-static）`:root` 的真值声明 */
const REFERENCE_CSS_VARS: Record<string, string> = {
  "--primary": "#ef9f27",
  "--secondary": "#b86e12",
  "--background": "#100c06",
  "--surface": "#1a1611",
  "--text-primary": "#e5e7eb",
  "--text-secondary": "#9ca3af",
  "--text-muted": "#6b7280",
  "--border-color": "rgba(239, 159, 39, 0.22)",
};

/** 参考站实测采样（裁剪版：保留全部角色分布与权重口径） */
function sample(role: StyleSample["role"], color: string, weight: number, contextBg: string | null = null): StyleSample {
  return {
    role,
    color,
    contextBg,
    weight,
    fontSize: 16,
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    source: { selector: `body > div:nth-child(1) > ${role}`, viewUrl: "http://127.0.0.1:65245/en" },
  } as StyleSample;
}

const REFERENCE_SAMPLES: StyleSample[] = [
  // body 底色（role=background，面积最大）
  sample("background", "rgb(16, 12, 6)", 2391440),
  // header / footer 半透明底
  sample("sectionBackground", "rgba(15, 12, 6, 0.95)", 105968, "rgb(16, 12, 6)"),
  sample("sectionBackground", "rgba(15, 12, 6, 0.95)", 126016, "rgb(16, 12, 6)"),
  // main 的冷调叠加层（近黑，被旧口径误判"中性"）
  sample("sectionBackground", "rgba(15, 15, 30, 0.5)", 1032472, "rgb(16, 12, 6)"),
  // 卡片底（品牌色 10% 叠加）
  sample("cardBackground", "rgba(239, 159, 39, 0.1)", 4358, "rgba(15, 12, 6, 0.95)"),
  sample("cardBackground", "rgba(239, 159, 39, 0.1)", 1782, "rgba(15, 12, 6, 0.95)"),
  // 边框（品牌色半透明）
  sample("border", "rgba(239, 159, 39, 0.3)", 293, "rgba(239, 159, 39, 0.1)"),
  // 链接：含 on-brand 前景（琥珀底上的深字）与徽标字
  sample("link", "rgb(156, 163, 175)", 3743, "rgba(15, 12, 6, 0.95)"),
  sample("link", "rgb(229, 231, 235)", 4358, "rgba(239, 159, 39, 0.1)"),
  sample("link", "rgb(26, 20, 6)", 15423, "rgb(16, 12, 6)"),
  sample("link", "rgb(251, 191, 36)", 11960, "rgba(239, 159, 39, 0.1)"),
  // 按钮：主 CTA 的深色前景 + 徽标色
  sample("button", "rgb(26, 20, 6)", 825, "rgb(16, 12, 6)"),
  sample("button", "rgb(251, 191, 36)", 825, "rgba(239, 159, 39, 0.1)"),
  // 正文 / 标题
  sample("text", "rgb(107, 114, 128)", 27600, "rgba(15, 12, 6, 0.95)"),
  sample("text", "rgb(229, 231, 235)", 104246, "rgb(16, 12, 6)"),
  sample("text", "rgb(156, 163, 175)", 174480, "rgb(16, 12, 6)"),
  sample("text", "rgb(251, 191, 36)", 4851, "rgba(239, 159, 39, 0.1)"),
  sample("heading", "rgb(229, 231, 235)", 169696, "rgb(16, 12, 6)"),
];

describe("resolveDeclaredTokens", () => {
  it("把 :root 声明映射到对应槽位", () => {
    const d = resolveDeclaredTokens(REFERENCE_CSS_VARS);
    expect(d.brandPrimary?.value).toBe("#ef9f27");
    expect(d.brandPrimary?.varName).toBe("--primary");
    expect(d.brandSecondary?.value).toBe("#b86e12");
    expect(d.surfaceBackground?.value).toBe("#100c06");
    expect(d.surfaceSurface?.value).toBe("#1a1611");
    expect(d.textBody?.value).toBe("#e5e7eb");
    expect(d.textMuted?.value).toBe("#9ca3af");
    expect(d.border?.value).toBe("rgba(239, 159, 39, 0.22)");
  });

  it("不吃非颜色值（阴影/间距等），留给颜色数学回退", () => {
    const d = resolveDeclaredTokens({
      "--primary": "#ef9f27",
      "--shadow": "0 1px 2px rgba(0,0,0,.1)",
      "--spacing": "8px",
    });
    expect(d.brandPrimary?.value).toBe("#ef9f27");
    expect(Object.keys(d)).toHaveLength(1);
  });

  it("不吃名字相近但语义不同的变量（防模糊匹配误伤）", () => {
    const d = resolveDeclaredTokens({
      "--primary-text-color": "#123456",
      "--border-radius": "8px",
    });
    expect(d.brandPrimary).toBeUndefined();
    expect(d.border).toBeUndefined();
  });

  it("允许 --color- / --theme- 前缀变体", () => {
    const d = resolveDeclaredTokens({ "--color-primary": "#ef9f27", "--theme-background": "#100c06" });
    expect(d.brandPrimary?.value).toBe("#ef9f27");
    expect(d.surfaceBackground?.value).toBe("#100c06");
  });
});

describe("extractTheme · 声明令牌优先", () => {
  const theme = extractTheme(REFERENCE_SAMPLES, { cssVars: REFERENCE_CSS_VARS, polish: "fidelity" });

  it("品牌色取原站声明值（不是观感合成色）", () => {
    expect(theme.brand.primary).toBe("#ef9f27");
    expect(theme.brand.link).toBe("#ef9f27");
    expect(theme.brand.secondary).toBe("#b86e12");
    expect(theme.provenance["brand.primary"]?.selector).toBe("--primary");
  });

  it("品牌主色之上的前景色是对的（琥珀底放深字）", () => {
    // #ef9f27 亮度中等 → 深字对比更高
    expect(theme.brand.onPrimary).not.toBe("#ffffff");
  });

  it("表面 / 文字令牌取原站声明值", () => {
    expect(theme.surface.background).toBe("#100c06");
    expect(theme.surface.surface).toBe("#1a1611");
    expect(theme.text.body).toBe("#e5e7eb");
    expect(theme.text.muted).toBe("#9ca3af");
    expect(theme.provenance["surface.background"]?.selector).toBe("--background");
  });

  it("半透明声明边框压到底色上（主题令牌是实色语义）", () => {
    // rgba(239,159,39,.22) 压到 #100c06 上 ≈ rgb(65,44,13)
    expect(theme.surface.border).toBe("#412c0d");
  });

  it("字体保留完整栈（跨平台不掉回 Times）", () => {
    expect(theme.type.fontSans).toContain("BlinkMacSystemFont");
  });
});

describe("extractTheme · 无声明时的颜色数学兜底", () => {
  const theme = extractTheme(REFERENCE_SAMPLES, { polish: "fidelity" });

  it("品牌色不得是 on-brand 深色前景（近黑）", () => {
    expect(theme.brand.primary).not.toBe("#1a1406");
    expect(theme.brand.primary).toBe("#fbbf24");
  });

  it("页面底色取 body 的 role=background，而不是近黑的'中性'簇", () => {
    expect(theme.surface.background).toBe("#100c06");
    expect(theme.surface.background).not.toBe("#100e12");
  });

  it("正文不得是强调色，辅助文字取最退后的一支", () => {
    expect(theme.text.heading).toBe("#e5e7eb");
    expect(theme.text.body).toBe("#9ca3af");
    expect(theme.text.muted).toBe("#6b7280");
  });

  it("整轮 polish 也不得篡改声明出来的令牌", () => {
    const polished = extractTheme(REFERENCE_SAMPLES, { cssVars: REFERENCE_CSS_VARS, polish: "balanced" });
    expect(polished.text.body).toBe("#e5e7eb");
    expect(polished.text.muted).toBe("#9ca3af");
  });
});
